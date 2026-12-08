// ===== USERS / DRIVERS PAGE =====
Pages.users = {
    _statusFilter: 'ativos',

    async render() {
        const [users, trucks] = await Promise.all([db.getAll('users'), db.getAll('trucks')]);
        const drivers = users.filter(u => u.role === 'motorista');
        const admins = users.filter(u => u.role === 'admin');
        const viewers = users.filter(u => u.role === 'visualizador');

        const filter = this._statusFilter;
        const visibleUsers = users.filter(u => {
            if (u.role !== 'motorista') return true;
            if (filter === 'ativos') return u.ativo !== false;
            if (filter === 'inativos') return u.ativo === false;
            return true;
        });

        if (App.currentPage !== 'users') return; // trocou de tela enquanto carregava: não desenhar por cima
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row">
                <div><h1 class="page-title">👥 Usuários</h1><p class="page-subtitle">${users.length} usuários — ${drivers.length} motoristas, ${admins.length} admins, ${viewers.length} visualizadores</p></div>
                ${App.userRole === 'admin' ? `<button class="btn btn-primary" onclick="Pages.users.showForm()">＋ Novo Usuário</button>` : ''}
            </div></div>
            <div class="page-body">
                <div class="filter-bar">
                    <div class="form-group"><label class="form-label">Motoristas</label><select class="form-control" id="filter-users-status" onchange="Pages.users.onFilterChange()">
                        <option value="ativos" ${filter === 'ativos' ? 'selected' : ''}>Ativos</option>
                        <option value="inativos" ${filter === 'inativos' ? 'selected' : ''}>Inativos</option>
                        <option value="todos" ${filter === 'todos' ? 'selected' : ''}>Todos</option>
                    </select></div>
                </div>
                ${users.length === 0 ? '<div class="empty-state"><div class="empty-icon">👥</div><h3>Nenhum usuário cadastrado</h3><p>Adicione motoristas, visualizadores e administradores.</p><button class="btn btn-primary btn-lg" onclick="Pages.users.showForm()">＋ Adicionar Usuário</button></div>' :
                `<div class="table-container"><table class="data-table"><thead><tr><th>Nome</th><th>Função</th><th>Login</th><th>Caminhão</th><th>Telefone</th><th>Salário Fixo</th><th></th></tr></thead><tbody>${visibleUsers.map(u => {
                    const truck = trucks.find(t => t.id === u.truckId);
                    const roleColors = { admin: 'badge-info', motorista: 'badge-success', visualizador: 'badge-warning' };
                    const roleLabels = { admin: '🛡️ Admin', motorista: '🚛 Motorista', visualizador: '👁️ Visualizador' };
                    const isInactiveDriver = u.role === 'motorista' && u.ativo === false;
                    return `<tr${isInactiveDriver ? ' style="opacity:0.6"' : ''}>
                            <td class="font-bold">${Utils.esc(u.nome) || '—'}</td>
                            <td><span class="badge ${roleColors[u.role] || 'badge-info'}">${roleLabels[u.role] || u.role}</span> ${isInactiveDriver ? '<span class="badge badge-danger" title="Motorista inativo">Inativo</span>' : ''}</td>
                            <td>${u.temLogin ? '<span class="badge badge-success" title="' + (Utils.esc(u.authEmail) || '') + '">🔐 Sim</span>' : '<span class="text-muted">—</span>'}</td>
                            <td class="font-mono">${truck ? truck.placa : '<span class="text-muted">—</span>'}</td>
                            <td>${Utils.esc(u.telefone) || '—'}</td>
                            <td>${u.role === 'motorista' ? Utils.formatCurrency(u.salarioFixo || 0) : '—'}</td>
                            <td>
                                ${App.userRole === 'admin' ? `<button class="btn btn-icon btn-secondary btn-sm" onclick="Pages.users.showForm(${u.id})">✏️</button>` : ''}
                                ${u.role === 'motorista' ? `<button class="btn btn-icon btn-secondary btn-sm" onclick="App.navigate('driver-closing',${u.id})" title="Fechamento">📊</button>` : ''}
                                ${App.userRole === 'admin' && u.role === 'motorista' ? `<button class="btn btn-icon btn-secondary btn-sm" onclick="Pages.users.toggleAtivo(${u.id})" title="${isInactiveDriver ? 'Reativar' : 'Inativar'}">${isInactiveDriver ? '♻️' : '🚫'}</button>` : ''}
                                ${App.userRole === 'admin' ? `<button class="btn btn-icon btn-sm" style="color:var(--accent-danger)" onclick="Pages.users.remove(${u.id})">🗑️</button>` : ''}
                            </td>
                        </tr>`;
                }).join('')}</tbody></table></div>`}
            </div>`;
    },

    onFilterChange() {
        this._statusFilter = document.getElementById('filter-users-status').value;
        this.render();
    },

    async toggleAtivo(id) {
        const user = await db.getById('users', id);
        if (!user) return;
        const novoStatus = user.ativo === false;
        if (!confirm(novoStatus ? `Reativar ${user.nome}?` : `Inativar ${user.nome}? Ele deixará de aparecer para novos fretes e fechamentos, mas o histórico é mantido.`)) return;
        await db.update('users', { id, ativo: novoStatus });
        Utils.showToast(novoStatus ? 'Motorista reativado' : 'Motorista inativado', 'success');
        this.render();
    },

    async showForm(id) {
        const trucks = await db.getAll('trucks');
        let user = null;
        if (id) user = await db.getById('users', id);
        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = id ? 'Editar Usuário' : 'Novo Usuário';
        modal.querySelector('.modal-body').innerHTML = `
            <div class="form-group"><label class="form-label">Nome Completo *</label><input type="text" class="form-control" id="f-nome" value="${Utils.esc(user?.nome) || ''}"></div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Função *</label><select class="form-control" id="f-role" onchange="Pages.users.toggleDriverFields()">
                    <option value="motorista" ${user?.role === 'motorista' || !user ? 'selected' : ''}>🚛 Motorista</option>
                    <option value="admin" ${user?.role === 'admin' ? 'selected' : ''}>🛡️ Administrador</option>
                    <option value="visualizador" ${user?.role === 'visualizador' ? 'selected' : ''}>👁️ Visualizador</option>
                </select></div>
                <div class="form-group"><label class="form-label">Telefone</label><input type="text" class="form-control" id="f-telefone" value="${Utils.esc(user?.telefone) || ''}" placeholder="(11) 99999-9999"></div>
            </div>
            <div id="driver-fields">
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Caminhão Associado</label><select class="form-control" id="f-truckId">
                        <option value="">— Nenhum —</option>
                        ${trucks.map(t => `<option value="${t.id}" ${user?.truckId === t.id ? 'selected' : ''}>${t.placa} — ${Utils.esc(t.modelo) || ''}</option>`).join('')}
                    </select></div>
                    <div class="form-group"><label class="form-label">Salário Fixo Mensal</label><input type="number" step="0.01" class="form-control" id="f-salarioFixo" value="${user?.salarioFixo || ''}" placeholder="0.00"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label class="form-label">% Comissão KM Carregado</label><input type="number" step="0.1" class="form-control" id="f-comKmCarregado" value="${user?.comKmCarregado ?? ''}" placeholder="Usar padrão do sistema"></div>
                    <div class="form-group"><label class="form-label">% Comissão KM Vazio</label><input type="number" step="0.1" class="form-control" id="f-comKmVazio" value="${user?.comKmVazio ?? ''}" placeholder="Usar padrão do sistema"></div>
                </div>
                <p class="text-muted" style="font-size:0.75rem;margin-top:-8px">Deixe em branco para usar % padrão das Configurações.</p>
                <div class="form-row">
                    <div class="form-group"><label class="form-label">R$/KM Carregado (comissão do motorista)</label><input type="number" step="0.01" class="form-control" id="f-valorKmCarregado" value="${user?.valorKmCarregado ?? ''}" placeholder="Usar taxa da placa/padrão"></div>
                    <div class="form-group"><label class="form-label">R$/KM Vazio (comissão do motorista)</label><input type="number" step="0.01" class="form-control" id="f-valorKmVazio" value="${user?.valorKmVazio ?? ''}" placeholder="Usar taxa da placa/padrão"></div>
                </div>
                <p class="text-muted" style="font-size:0.75rem;margin-top:-8px">Só afeta o cálculo da comissão deste motorista. O km e o valor do frete continuam sendo lançados normalmente na tela de Fretes, usando a taxa da placa. Deixe em branco para a comissão continuar usando a taxa da placa/padrão.</p>
            </div>
            <div class="form-group"><label class="form-label">Observações</label><input type="text" class="form-control" id="f-obs" value="${Utils.esc(user?.obs) || ''}"></div>
            <hr style="border-color:#333;margin:16px 0">
            <div class="form-group" style="display:flex;align-items:center;gap:12px">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
                    <input type="checkbox" id="f-temLogin" ${user?.temLogin ? 'checked' : ''} onchange="Pages.users.toggleLoginFields()">
                    <span class="form-label" style="margin:0">🔐 Este usuário terá acesso ao sistema (login)</span>
                </label>
            </div>
            <div id="login-fields" style="display:none">
                <div class="form-row">
                    <div class="form-group"><label class="form-label">E-mail de acesso *</label><input type="email" class="form-control" id="f-authEmail" value="${Utils.esc(user?.authEmail) || ''}" placeholder="email@exemplo.com"></div>
                    ${!id ? '<div class="form-group"><label class="form-label">Senha inicial *</label><input type="password" class="form-control" id="f-authPassword" placeholder="Mín. 6 caracteres"></div>' : ''}
                </div>
                <p class="text-muted" style="font-size:0.75rem;margin-top:-8px">${id && user?.temLogin ? '⚠️ Para alterar a senha, o usuário deve usar "Esqueci minha senha".' : 'Uma conta será criada para este usuário acessar o sistema.'}</p>
            </div>`;
        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.users.save(${id || 'null'})">Salvar</button>`;
        App.openModal();
        this.toggleDriverFields();
        this.toggleLoginFields();
    },

    toggleDriverFields() {
        const role = document.getElementById('f-role')?.value;
        const fields = document.getElementById('driver-fields');
        if (fields) fields.style.display = role === 'motorista' ? 'block' : 'none';
    },

    toggleLoginFields() {
        const checked = document.getElementById('f-temLogin')?.checked;
        const fields = document.getElementById('login-fields');
        if (fields) fields.style.display = checked ? 'block' : 'none';
    },

    async save(id) {
        const nome = document.getElementById('f-nome').value.trim();
        if (!nome) { Utils.showToast('Informe o nome', 'warning'); return; }
        const role = document.getElementById('f-role').value;
        const temLogin = document.getElementById('f-temLogin')?.checked || false;
        const authEmail = document.getElementById('f-authEmail')?.value?.trim() || '';
        const authPassword = document.getElementById('f-authPassword')?.value || '';

        // Validate login fields
        if (temLogin && !id) {
            if (!authEmail) { Utils.showToast('Informe o e-mail de acesso', 'warning'); return; }
            if (!authPassword || authPassword.length < 6) { Utils.showToast('Senha deve ter no mínimo 6 caracteres', 'warning'); return; }
        }

        const data = {
            nome, role, temLogin,
            authEmail: temLogin ? authEmail : null,
            telefone: document.getElementById('f-telefone').value.trim(),
            truckId: parseInt(document.getElementById('f-truckId').value) || null,
            salarioFixo: parseFloat(document.getElementById('f-salarioFixo').value) || 0,
            comKmCarregado: document.getElementById('f-comKmCarregado').value !== '' ? parseFloat(document.getElementById('f-comKmCarregado').value) : null,
            comKmVazio: document.getElementById('f-comKmVazio').value !== '' ? parseFloat(document.getElementById('f-comKmVazio').value) : null,
            valorKmCarregado: document.getElementById('f-valorKmCarregado').value !== '' ? parseFloat(document.getElementById('f-valorKmCarregado').value) : null,
            valorKmVazio: document.getElementById('f-valorKmVazio').value !== '' ? parseFloat(document.getElementById('f-valorKmVazio').value) : null,
            obs: document.getElementById('f-obs').value.trim()
        };
        if (role !== 'motorista') { data.truckId = null; data.salarioFixo = 0; data.comKmCarregado = null; data.comKmVazio = null; data.valorKmCarregado = null; data.valorKmVazio = null; }

        try {
            // If temLogin is true and this is a NEW user, create auth account via signUp
            if (temLogin && !id && authEmail && authPassword) {
                // Store current session so we can restore it after signUp
                const { data: currentSession } = await supabase.auth.getSession();

                const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
                    email: authEmail,
                    password: authPassword
                });

                if (signUpError) {
                    if (signUpError.message.includes('already registered')) {
                        Utils.showToast('⚠️ E-mail já existe no Auth. Vinculando ao novo usuário.', 'warning');
                    } else {
                        Utils.showToast('Erro ao criar conta: ' + signUpError.message, 'error');
                        return;
                    }
                }

                // signUp may auto-login the new user, which would log out the admin
                // Restore admin session if that happened
                if (currentSession?.session) {
                    await supabase.auth.setSession({
                        access_token: currentSession.session.access_token,
                        refresh_token: currentSession.session.refresh_token
                    });
                }




                Utils.showToast('✅ Conta de acesso criada com sucesso!', 'success');
            }

            if (id) { data.id = id; await db.update('users', data); Utils.showToast('Usuário atualizado!', 'success'); }
            else { await db.add('users', data); Utils.showToast('Usuário cadastrado!', 'success'); }
            App.closeModal(); this.render();
        } catch (e) {
            console.error('Save user error:', e);
            Utils.showToast('Erro ao salvar: ' + (e.message || e), 'error');
        }
    },

    async remove(id) {
        if (!confirm('Excluir este usuário?')) return;
        await db.delete('users', id); Utils.showToast('Excluído', 'success'); this.render();
    }
};

// ===== DRIVER CLOSING PAGE =====
Pages.driverClosing = {
    userId: null,
    _salarioIntegral: true,
    _diasTrabalhados: null,
    _diasNoMes: null,
    _salarioFixoBase: 0,
    _includeMediaPremio: true,
    _excludedFreightIds: new Set(),

    async render(userId) {
        this.userId = userId;
        this._salarioIntegral = true;
        this._diasTrabalhados = null;
        this._diasNoMes = null;
        this._salarioFixoBase = 0;
        this._includeMediaPremio = true;
        this._excludedFreightIds = new Set();
        const [users, trucks] = await Promise.all([db.getAll('users'), db.getAll('trucks')]);
        const drivers = users.filter(u => u.role === 'motorista' && (u.ativo !== false || u.id === userId));
        const hoje = new Date();
        const primeiroDia = Utils.isoDate(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
        const ultimoDia = Utils.isoDate(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0));

        if (App.currentPage !== 'driver-closing') return; // trocou de tela enquanto carregava: não desenhar por cima
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row">
                <div><h1 class="page-title">💼 Fechamento do Motorista</h1><p class="page-subtitle">Comissões, despesas, prêmios e pagamento</p></div>
            </div></div>
            <div class="page-body">
                <div class="filter-bar">
                    <div class="form-group"><label class="form-label">Motorista</label><select class="form-control" id="dc-driver" onchange="Pages.driverClosing.onFilterChange()">
                        <option value="">Selecione</option>
                        ${drivers.map(d => { const trk = trucks.find(t => t.id === d.truckId); return `<option value="${d.id}" ${d.id === userId ? 'selected' : ''}>${Utils.esc(d.nome)} ${trk ? '(' + trk.placa + ')' : ''}</option>`; }).join('')}
                    </select></div>
                    <div class="form-group"><label class="form-label">Data Início</label><input type="date" class="form-control" id="dc-data-inicio" value="${primeiroDia}" onchange="Pages.driverClosing.onFilterChange()"></div>
                    <div class="form-group"><label class="form-label">Data Fim</label><input type="date" class="form-control" id="dc-data-fim" value="${ultimoDia}" onchange="Pages.driverClosing.onFilterChange()"></div>
                    <div class="form-group">
                        <label class="form-label">Salário Fixo</label>
                        <button id="dc-salario-integral-btn" class="btn dc-toggle-integral active" onclick="Pages.driverClosing.toggleSalarioIntegral()">✅ Salário Integral</button>
                    </div>
                </div>

                <div id="dc-proporcional-panel" class="dc-proporcional-panel" style="display:none">
                    <span class="dc-proporcional-title">📅 Cálculo Proporcional de Salário</span>
                    <div style="display:flex;gap:16px;align-items:flex-end;flex-wrap:wrap">
                        <div class="form-group" style="margin:0">
                            <label class="form-label">Total de dias do mês</label>
                            <input type="number" min="1" max="31" class="form-control" id="dc-dias-mes" value="30" style="width:90px" oninput="Pages.driverClosing.updatePreviewProporcional()">
                        </div>
                        <div class="form-group" style="margin:0">
                            <label class="form-label">Dias trabalhados</label>
                            <input type="number" min="1" max="31" class="form-control" id="dc-dias-trabalhados" value="30" style="width:90px" oninput="Pages.driverClosing.updatePreviewProporcional()">
                        </div>
                        <div class="form-group" style="margin:0;flex:1;min-width:180px">
                            <label class="form-label">Salário proporcional</label>
                            <div id="dc-proporcional-preview" class="dc-proporcional-preview">—</div>
                        </div>
                        <div style="display:flex;gap:8px;padding-bottom:1px">
                            <button class="btn btn-primary btn-sm" onclick="Pages.driverClosing.confirmarProporcional()">Confirmar</button>
                            <button class="btn btn-secondary btn-sm" onclick="Pages.driverClosing.cancelarProporcional()">Cancelar</button>
                        </div>
                    </div>
                </div>

                <!-- Management Section (Always visible if driver selected) -->
                <div id="dc-management-section" style="display:none; margin-bottom: 20px;">
                    <div class="row">
                        <!-- Expenses Column -->
                        <div class="col-md-4" style="flex:1; margin-right:10px">
                            <div class="card">
                                <div class="card-header" style="background:var(--bg-secondary);padding:10px 15px">
                                    <h4 style="font-size:0.9rem;margin:0">📝 Despesas (Reembolso)</h4>
                                    <button class="btn btn-secondary btn-sm" style="padding:2px 8px;font-size:0.8rem" onclick="Pages.driverClosing.showExpenseForm()">＋</button>
                                </div>
                                <div id="dc-expenses-list" class="card-body" style="padding:0;max-height:200px;overflow-y:auto"></div>
                            </div>
                        </div>
                        <!-- Bonuses Column -->
                        <div class="col-md-4" style="flex:1; margin-right:10px">
                            <div class="card">
                                <div class="card-header" style="background:var(--bg-secondary);padding:10px 15px">
                                    <h4 style="font-size:0.9rem;margin:0">🏆 Prêmios / Bônus</h4>
                                    <button class="btn btn-secondary btn-sm" style="padding:2px 8px;font-size:0.8rem" onclick="Pages.driverClosing.showBonusForm()">＋</button>
                                </div>
                                <div id="dc-bonuses-list" class="card-body" style="padding:0;max-height:200px;overflow-y:auto"></div>
                            </div>
                        </div>
                        <!-- Discounts Column -->
                        <div class="col-md-4" style="flex:1">
                            <div class="card">
                                <div class="card-header" style="background:var(--bg-secondary);padding:10px 15px">
                                    <h4 style="font-size:0.9rem;margin:0;color:var(--accent-danger)">💸 Vales / Adiantamentos</h4>
                                    <button class="btn btn-secondary btn-sm" style="padding:2px 8px;font-size:0.8rem" onclick="Pages.driverClosing.showDiscountForm()">＋</button>
                                </div>
                                <div id="dc-discounts-list" class="card-body" style="padding:0;max-height:200px;overflow-y:auto"></div>
                            </div>
                        </div>
                    </div>
                    
                    <div id="dc-fines-box"></div>

                    <div style="text-align:center; margin-top: 20px;">
                        <button class="btn btn-primary btn-lg" onclick="Pages.driverClosing.generate()">📊 Gerar Relatório de Fechamento</button>
                    </div>
                </div>

                <!-- Saved Closings Section -->
                <div id="dc-saved-section" style="display:none; margin-bottom:20px">
                    <div class="card">
                        <div class="card-header" style="background:var(--bg-secondary);padding:10px 15px">
                            <h4 style="font-size:0.9rem;margin:0">📋 Fechamentos Salvos</h4>
                        </div>
                        <div id="dc-saved-closings" class="card-body" style="padding:0"></div>
                    </div>
                </div>

                <div id="driver-closing-result"></div>
            </div>`;

        if (userId) {
            this.onFilterChange();
        }
    },

    async onFilterChange() {
        this.userId = parseInt(document.getElementById('dc-driver').value) || null;
        if (!this.userId) {
            document.getElementById('dc-management-section').style.display = 'none';
            document.getElementById('driver-closing-result').innerHTML = '';
            return;
        }

        const dataInicio = document.getElementById('dc-data-inicio').value;
        const dataFim = document.getElementById('dc-data-fim').value;

        // Calculate period length and update proportional panel if open
        const startD = new Date(dataInicio + 'T00:00:00');
        const endD = new Date(dataFim + 'T00:00:00');
        const diasIntervalo = Math.round((endD - startD) / (1000 * 60 * 60 * 24)) + 1;

        if (!this._salarioIntegral) {
            const diasMesInput = document.getElementById('dc-dias-mes');
            const diasTrabInput = document.getElementById('dc-dias-trabalhados');
            if (diasMesInput) { diasMesInput.value = diasIntervalo; diasMesInput.max = diasIntervalo; }
            if (diasTrabInput) { diasTrabInput.max = diasIntervalo; if (parseInt(diasTrabInput.value) > diasIntervalo) diasTrabInput.value = diasIntervalo; }
            this.updatePreviewProporcional();
        }

        // Fetch driver salary base for preview calculations
        const userForPreview = await db.getById('users', this.userId);
        const commConfigForPreview = await db.getCommissionConfig();
        this._salarioFixoBase = userForPreview?.salarioFixo || commConfigForPreview.salarioFixo || 0;

        // Show management section and saved closings
        document.getElementById('dc-management-section').style.display = 'block';
        document.getElementById('dc-saved-section').style.display = 'block';

        // Hide previous closing result until generated again
        document.getElementById('driver-closing-result').innerHTML = '';

        await this.loadManagementData(this.userId, dataInicio, dataFim);
        await this.renderSavedClosings(this.userId);
    },

    toggleSalarioIntegral() {
        const btn = document.getElementById('dc-salario-integral-btn');
        const panel = document.getElementById('dc-proporcional-panel');
        if (!btn || !panel) return;

        if (!this._salarioIntegral) {
            // Currently proportional → switch back to integral
            this._salarioIntegral = true;
            this._diasTrabalhados = null;
            this._diasNoMes = null;
            btn.className = 'btn dc-toggle-integral active';
            btn.textContent = '✅ Salário Integral';
            panel.style.display = 'none';
        } else {
            // Currently integral → open proportional panel
            this._salarioIntegral = false;
            btn.className = 'btn dc-toggle-integral';
            btn.textContent = '📅 Proporcional';
            panel.style.display = 'block';

            const dataInicio = document.getElementById('dc-data-inicio')?.value;
            const dataFim = document.getElementById('dc-data-fim')?.value;
            if (dataInicio && dataFim) {
                const startD = new Date(dataInicio + 'T00:00:00');
                const endD = new Date(dataFim + 'T00:00:00');
                const diasIntervalo = Math.round((endD - startD) / (1000 * 60 * 60 * 24)) + 1;
                document.getElementById('dc-dias-mes').value = diasIntervalo;
                document.getElementById('dc-dias-trabalhados').value = diasIntervalo;
            }
            this.updatePreviewProporcional();
        }
    },

    updatePreviewProporcional() {
        const diasMes = parseInt(document.getElementById('dc-dias-mes')?.value) || 0;
        const diasTrab = parseInt(document.getElementById('dc-dias-trabalhados')?.value) || 0;
        const preview = document.getElementById('dc-proporcional-preview');
        if (!preview) return;

        if (!diasMes || !diasTrab || diasMes <= 0) { preview.innerHTML = '—'; return; }

        const base = this._salarioFixoBase || 0;
        const proporcional = base * (diasTrab / diasMes);
        preview.innerHTML = `<strong style="color:var(--accent-primary);font-size:1.05rem">${Utils.formatCurrency(proporcional)}</strong>&nbsp;<span class="text-muted">(${diasTrab}/${diasMes} × ${Utils.formatCurrency(base)})</span>`;
    },

    confirmarProporcional() {
        const diasMes = parseInt(document.getElementById('dc-dias-mes')?.value) || 0;
        const diasTrab = parseInt(document.getElementById('dc-dias-trabalhados')?.value) || 0;
        if (!diasMes || !diasTrab || diasMes <= 0 || diasTrab <= 0) {
            Utils.showToast('Informe os dias corretamente', 'warning'); return;
        }
        if (diasTrab > diasMes) {
            Utils.showToast('Dias trabalhados não pode ser maior que o total do mês', 'warning'); return;
        }

        this._salarioIntegral = false;
        this._diasTrabalhados = diasTrab;
        this._diasNoMes = diasMes;

        const btn = document.getElementById('dc-salario-integral-btn');
        if (btn) {
            btn.className = 'btn dc-toggle-integral proporcional';
            btn.textContent = `📅 ${diasTrab}/${diasMes} dias`;
        }
        document.getElementById('dc-proporcional-panel').style.display = 'none';
    },

    cancelarProporcional() {
        this._salarioIntegral = true;
        this._diasTrabalhados = null;
        this._diasNoMes = null;

        const btn = document.getElementById('dc-salario-integral-btn');
        if (btn) {
            btn.className = 'btn dc-toggle-integral active';
            btn.textContent = '✅ Salário Integral';
        }
        document.getElementById('dc-proporcional-panel').style.display = 'none';
    },

    async saveClosing() {
        const c = this._lastClosing;
        if (!c) { Utils.showToast('Gere o fechamento primeiro', 'warning'); return; }

        const existing = await db.getExistingDriverClosing(c.userId, c.dataInicio, c.dataFim);
        if (existing) {
            const ok = confirm(`Já existe um fechamento salvo para ${c.userName} no período ${Utils.formatDate(c.dataInicio)} a ${Utils.formatDate(c.dataFim)}.\n\nDeseja substituir?`);
            if (!ok) return;
        }

        try {
            const result = await db.saveDriverClosing({ ...c, snapshot: this._buildSnapshot(c) });
            Utils.showToast(result.replaced ? 'Fechamento atualizado!' : 'Fechamento salvo!', 'success');
            await this.renderSavedClosings(c.userId);
        } catch(e) {
            console.error('Erro ao salvar fechamento:', e);
            Utils.showToast('Erro ao salvar: ' + e.message, 'error');
        }
    },

    async renderSavedClosings(driverId) {
        const container = document.getElementById('dc-saved-closings');
        if (!container) return;

        const saved = await db.getDriverClosingsByDriver(driverId);
        if (!saved.length) {
            container.innerHTML = '<div style="padding:14px;text-align:center;color:#aaa;font-size:0.85rem">Nenhum fechamento salvo para este motorista.</div>';
            return;
        }

        container.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:0.83rem">
            <thead><tr style="border-bottom:1px solid var(--border-color)">
                <th style="padding:8px 12px;text-align:left;color:var(--text-muted);font-weight:600;font-size:0.75rem;text-transform:uppercase;white-space:nowrap">Período</th>
                <th style="padding:8px 12px;text-align:right;color:var(--text-muted);font-weight:600;font-size:0.75rem;text-transform:uppercase;white-space:nowrap">Total a Pagar</th>
                <th style="padding:8px 12px;text-align:right;color:var(--text-muted);font-weight:600;font-size:0.75rem;text-transform:uppercase;white-space:nowrap">Custo s/ Vales</th>
                <th style="padding:8px 12px;text-align:left;color:var(--text-muted);font-weight:600;font-size:0.75rem;text-transform:uppercase;white-space:nowrap">Salvo em</th>
                <th style="padding:8px 12px;width:70px"></th>
            </tr></thead>
            <tbody>
                ${saved.map(s => `<tr style="border-bottom:1px solid var(--border-color)">
                    <td style="padding:9px 12px;white-space:nowrap">${Utils.formatDate(s.dataInicio)} a ${Utils.formatDate(s.dataFim)}</td>
                    <td style="padding:9px 12px;text-align:right;font-weight:700;color:var(--accent-success)">${Utils.formatCurrency(s.totalPagar)}</td>
                    <td style="padding:9px 12px;text-align:right;font-weight:700">${Utils.formatCurrency(s.totalSemVales)}</td>
                    <td style="padding:9px 12px;color:var(--text-muted);white-space:nowrap">${new Date(s.created_at).toLocaleDateString('pt-BR')}</td>
                    <td style="padding:9px 12px;text-align:right;white-space:nowrap">
                        <button class="btn-icon" onclick="Pages.driverClosing.exportSavedPDF(${s.id})" title="Exportar PDF" style="font-size:14px;margin-right:4px">📄</button>
                        <button class="btn-icon" onclick="Pages.driverClosing.deleteSavedClosing(${s.id}, ${driverId})" title="Excluir" style="color:var(--accent-danger);font-size:14px">🗑️</button>
                    </td>
                </tr>`).join('')}
            </tbody>
        </table>`;
    },

    async deleteSavedClosing(id, driverId) {
        if (!confirm('Excluir este fechamento salvo?')) return;
        try {
            await db.delete('driverClosings', id);
            await this.renderSavedClosings(driverId);
            Utils.showToast('Fechamento excluído', 'info');
        } catch(e) {
            Utils.showToast('Erro ao excluir: ' + e.message, 'error');
        }
    },

    // Comissão do motorista em um frete — mesma conta do fechamento:
    // por km = km × taxa R$/km × % ; valor fechado = comissão fechada (ou o valor do frete).
    // Snapshot antigo (sem modalidade/comissão) com frete fechado no período: não dá pra saber → null.
    _freightCommission(f, c) {
        if (f.comissao !== undefined && f.comissao !== null) return f.comissao;
        if (f.modalidade === 'fechado') return f.comissaoFechado ?? f.valorFrete ?? 0;
        if (f.modalidade === undefined && (c.qtdFreteFechado || 0) > 0) return null;
        if (!c.commRates) return null;
        const carregado = f.tipo === 'carregado';
        const taxa = carregado ? c.commRates.carregado : c.commRates.vazio;
        const pct = carregado ? c.pctCarregado : c.pctVazio;
        return (f.km || 0) * (taxa || 0) * ((pct || 0) / 100);
    },

    // Cópia exata do que aparece no PDF, já sem os itens desmarcados — guardada no fechamento salvo
    _buildSnapshot(c) {
        const keep = (items, excluded) => (items || []).filter(i => !(excluded || []).includes(i.id));
        const pick = (f) => f ? { data: f.data, km: f.km, litros: f.litros } : null;
        return {
            userId: c.userId, userName: c.userName, placa: c.placa || null,
            dataInicio: c.dataInicio, dataFim: c.dataFim,
            salarioFixo: c.salarioFixo, salarioFixoBase: c.salarioFixoBase,
            diasTrabalhados: c.diasTrabalhados, diasNoMes: c.diasNoMes,
            kmCarregado: c.kmCarregado, kmVazio: c.kmVazio,
            commRates: c.commRates, commRatesIsCustom: c.commRatesIsCustom,
            pctCarregado: c.pctCarregado, pctVazio: c.pctVazio,
            comissaoCarregado: c.comissaoCarregado, comissaoVazio: c.comissaoVazio,
            totalComissaoFechado: c.totalComissaoFechado, kmFreteFechado: c.kmFreteFechado, qtdFreteFechado: c.qtdFreteFechado,
            totalLitros: c.totalLitros, mediaKmL: c.mediaKmL,
            premioMedia: c.premioMedia, faixaAtingida: c.faixaAtingida || null,
            premioMediaIncluido: c.premioMediaIncluido !== false,
            mediaFuelStart: pick(c.mediaFuelStart), mediaFuelEnd: pick(c.mediaFuelEnd),
            freights: keep(c.freights, c.excludedFreightIds).map(f => ({ id: f.id, data: f.data, origem: f.origem, destino: f.destino, km: f.km, tipo: f.tipo, valorFrete: f.valorFrete, desconto: f.desconto || 0, descontoObs: f.descontoObs || '', modalidade: f.modalidade || null, comissao: this._freightCommission(f, c) })),
            bonuses: keep(c.bonuses, c.excludedBonusIds).map(b => ({ id: b.id, data: b.data, descricao: b.descricao, valor: b.valor })),
            expenses: keep(c.expenses, c.excludedExpenseIds).map(e => ({ id: e.id, data: e.data, descricao: e.descricao, valor: e.valor })),
            discounts: keep(c.discounts, c.excludedDiscountIds).map(d => ({ id: d.id, data: d.data, descricao: d.descricao, valor: d.valor })),
            totalPagar: c.totalPagar
        };
    },

    async exportSavedPDF(savedId) {
        const saved = await db.getById('driverClosings', savedId);
        if (!saved) { Utils.showToast('Fechamento não encontrado', 'warning'); return; }

        // Fechamento salvo com snapshot: reexporta exatamente o que foi salvo, sem recalcular
        if (saved.snapshot) {
            // Snapshots antigos não guardavam o desconto do frete (MIRO): busca no frete
            const semDesc = (saved.snapshot.freights || []).filter(f => f.id && !('desconto' in f));
            if (semDesc.length) {
                try {
                    const atuais = await Promise.all(semDesc.map(f => db.getById('freights', f.id).catch(() => null)));
                    semDesc.forEach((f, i) => { const a = atuais[i]; f.desconto = a?.desconto || 0; f.descontoObs = a?.descontoObs || ''; });
                } catch (e) { /* sem desconto, segue com o bruto */ }
            }
            this.exportPDF(saved.snapshot);
            return;
        }

        // Fechamentos antigos (antes da migration 011): recalcula a partir do período
        Utils.showToast('Gerando PDF...', 'info');
        try {
            const closingData = await db.generateDriverClosingByDateRange(
                saved.driverId, saved.dataInicio, saved.dataFim,
                saved.diasTrabalhados, saved.diasNoMes
            );
            if (!closingData) { Utils.showToast('Erro ao carregar dados do fechamento', 'error'); return; }

            // Respect the "incluir prêmio de média" choice saved with this fechamento
            const includeMedia = saved.premioMediaIncluido !== false;
            closingData.premioMediaIncluido = includeMedia;
            if (!includeMedia) closingData.totalPagar -= (closingData.premioMedia || 0);

            this.exportPDF(closingData);
        } catch(e) {
            Utils.showToast('Erro ao gerar PDF: ' + e.message, 'error');
        }
    },

    async loadManagementData(userId, dataInicio, dataFim) {
        const expenses = await db.getDataByUserAndDateRange('driverExpenses', userId, dataInicio, dataFim);
        const bonuses = await db.getDataByUserAndDateRange('driverBonuses', userId, dataInicio, dataFim);
        const discounts = await db.getDataByUserAndDateRange('driverDiscounts', userId, dataInicio, dataFim);

        // Render Expenses
        const expHtml = expenses.length ? `<table class="table-sm" style="width:100%">
            ${expenses.map(e => `<tr style="border-bottom:1px solid #eee">
                <td style="padding:8px"><div style="font-weight:600">${Utils.esc(e.descricao)}</div><div style="font-size:0.75rem;color:#888">${Utils.formatDate(e.data)}</div></td>
                <td class="text-right" style="padding:8px"><div style="font-weight:600">${Utils.formatCurrency(e.valor)}</div></td>
                <td style="width:56px;white-space:nowrap"><button class="btn-icon" style="font-size:12px" title="Editar" onclick="Pages.driverClosing.showExpenseForm(${e.id})">✏️</button><button class="btn-icon" style="color:red;font-size:12px" title="Excluir" onclick="Pages.driverClosing.removeExpense(${e.id})">🗑️</button></td>
            </tr>`).join('')}
        </table>` : '<div style="padding:15px;text-align:center;color:#aaa;font-size:0.85rem">Nenhuma despesa</div>';
        document.getElementById('dc-expenses-list').innerHTML = expHtml;

        // Render Bonuses
        const bonHtml = bonuses.length ? `<table class="table-sm" style="width:100%">
            ${bonuses.map(e => `<tr style="border-bottom:1px solid #eee">
                <td style="padding:8px"><div style="font-weight:600">${Utils.esc(e.descricao)}</div><div style="font-size:0.75rem;color:#888">${Utils.formatDate(e.data)}</div></td>
                <td class="text-right" style="padding:8px"><div style="font-weight:600;color:green">${Utils.formatCurrency(e.valor)}</div></td>
                <td style="width:56px;white-space:nowrap"><button class="btn-icon" style="font-size:12px" title="Editar" onclick="Pages.driverClosing.showBonusForm(${e.id})">✏️</button><button class="btn-icon" style="color:red;font-size:12px" title="Excluir" onclick="Pages.driverClosing.removeBonus(${e.id})">🗑️</button></td>
            </tr>`).join('')}
        </table>` : '<div style="padding:15px;text-align:center;color:#aaa;font-size:0.85rem">Nenhum bônus</div>';
        document.getElementById('dc-bonuses-list').innerHTML = bonHtml;

        // Render Discounts
        const discHtml = discounts.length ? `<table class="table-sm" style="width:100%">
            ${discounts.map(e => `<tr style="border-bottom:1px solid #eee">
                <td style="padding:8px"><div style="font-weight:600">${Utils.esc(e.descricao)}</div><div style="font-size:0.75rem;color:#888">${Utils.formatDate(e.data)}</div></td>
                <td class="text-right" style="padding:8px"><div style="font-weight:600;color:red">-${Utils.formatCurrency(e.valor)}</div></td>
                <td style="width:56px;white-space:nowrap"><button class="btn-icon" style="font-size:12px" title="Editar" onclick="Pages.driverClosing.showDiscountForm(${e.id})">✏️</button><button class="btn-icon" style="color:red;font-size:12px" title="Excluir" onclick="Pages.driverClosing.removeDiscount(${e.id})">🗑️</button></td>
            </tr>`).join('')}
        </table>` : '<div style="padding:15px;text-align:center;color:#aaa;font-size:0.85rem">Nenhum vale</div>';
        document.getElementById('dc-discounts-list').innerHTML = discHtml;

        // Multas pendentes em que ele estava no cavalo na data
        if (Pages.fines?.renderDriverBox) await Pages.fines.renderDriverBox(userId, dataInicio, dataFim);
    },

    async generate(preserveSelection = false) {
        const userId = parseInt(document.getElementById('dc-driver').value);
        if (!userId) { Utils.showToast('Selecione um motorista', 'warning'); return; }
        const dataInicio = document.getElementById('dc-data-inicio').value;
        const dataFim = document.getElementById('dc-data-fim').value;

        const startD = new Date(dataInicio + 'T00:00:00');
        const endD = new Date(dataFim + 'T00:00:00');
        const diasIntervalo = Math.round((endD - startD) / (1000 * 60 * 60 * 24)) + 1;

        let diasTrabalhados, diasNoMesOverride;
        if (this._salarioIntegral) {
            diasTrabalhados = diasIntervalo;
            diasNoMesOverride = null;
        } else {
            diasTrabalhados = this._diasTrabalhados || diasIntervalo;
            diasNoMesOverride = this._diasNoMes || null;
        }

        const closingData = await db.generateDriverClosingByDateRange(userId, dataInicio, dataFim, diasTrabalhados, diasNoMesOverride);
        if (!closingData) { document.getElementById('driver-closing-result').innerHTML = '<div class="empty-state"><h3>Motorista não encontrado</h3></div>'; return; }

        // Keep the checkbox selection when regenerating the same fechamento (e.g. after adding a vale)
        const prev = this._lastClosing;
        const samePeriod = preserveSelection && prev && prev.userId === closingData.userId
            && prev.dataInicio === closingData.dataInicio && prev.dataFim === closingData.dataFim;
        if (!samePeriod || !this._excludedFreightIds) this._excludedFreightIds = new Set();
        if (!samePeriod || !this._excludedItems) this._excludedItems = { expenses: new Set(), bonuses: new Set(), discounts: new Set() };

        Object.assign(closingData, this._computeTotals(closingData, this._excludedFreightIds));
        closingData.excludedFreightIds = [...this._excludedFreightIds];
        closingData.premioMediaIncluido = this._includeMediaPremio;

        this._lastClosing = closingData; // Store for PDF

        const {
            user, placa, salarioFixo, salarioFixoBase, diasTrabalhados: dias, diasNoMes,
            kmCarregado, kmVazio, totalKmCarregado, totalKmVazio, valorKmCarregado, valorKmVazio, pctCarregado, pctVazio,
            comissaoCarregado, comissaoVazio, totalComissaoKm,
            totalFreteFechado, totalComissaoFechado, kmFreteFechado, qtdFreteFechado, fixedFreights,
            mediaKmL, totalLitros, premioMedia, faixasPremioMedia, faixaAtingida,
            expenses, bonuses, discounts,
            totalExpenses, totalBonuses, totalDiscounts,
            totalPagar, freights, fuelings, fuelingsForMedia, rates, ratesIsCustom, commRates, commRatesIsCustom
        } = closingData;


        const ratesLabel = ratesIsCustom ? `\ud83d\ude9b Taxa da placa (frete): ${Utils.formatCurrency(rates.carregado)}/km (C) | ${Utils.formatCurrency(rates.vazio)}/km (V)` : `\u2699\ufe0f Taxa padr\u00e3o (frete): ${Utils.formatCurrency(rates.carregado)}/km (C) | ${Utils.formatCurrency(rates.vazio)}/km (V)`;
        const commRatesLabel = commRatesIsCustom ? `\ud83d\udc64 Taxa do motorista (comiss\u00e3o): ${Utils.formatCurrency(commRates.carregado)}/km (C) | ${Utils.formatCurrency(commRates.vazio)}/km (V)` : `\u2699\ufe0f Comiss\u00e3o usando taxa da placa/padr\u00e3o (motorista sem taxa pr\u00f3pria cadastrada)`;

        const routesTable = this._buildRoutesTableHtml(freights, this._excludedFreightIds);
        const composicaoHtml = this._buildComposicaoHtml(closingData);
        const summaryHtml = this._buildSummaryHtml(closingData);

        document.getElementById('driver-closing-result').innerHTML = `
            <div class="card animate-in" style="border-top: 4px solid var(--accent-primary)">
                <div class="card-header">
                    <h3>\ud83d\udccb ${closingData.userName} \u2014 ${Utils.formatDate(closingData.dataInicio)} a ${Utils.formatDate(closingData.dataFim)}</h3>
                    <div class="btn-group">
                        <button class="btn btn-primary btn-sm" onclick="Pages.driverClosing.exportPDF()">📄 Exportar PDF</button>
                        <button class="btn btn-secondary btn-sm" onclick="Pages.driverClosing.saveClosing()">💾 Salvar Fechamento</button>
                    </div>
                </div>
                <div class="card-body">
                    <div style="margin-bottom:8px;color:var(--text-secondary);font-size:0.82rem">
                        Caminh\u00e3o: <strong class="font-mono">${placa || 'Nenhum'}</strong> \u2014 ${freights.length} fretes no per\u00edodo
                        <br><span style="font-size:0.75rem">${ratesLabel}</span>
                        <br><span style="font-size:0.75rem">${commRatesLabel}</span>
                    </div>

                    <h4 style="margin:16px 0 10px;font-size:0.85rem;color:var(--accent-primary)">\ud83d\udcb0 COMPOSI\u00c7\u00c3O DO PAGAMENTO</h4>
                    ${composicaoHtml}


                    ${routesTable}

                    ${(() => {
                const allF = Utils.fuelAnchors(fuelingsForMedia || fuelings || []); return allF.length > 0 ? `
                    <div class="card mt-3" style="border:2px solid var(--accent-success);background:rgba(34,197,94,0.03)">
                        <div class="card-header"><h3>\u26fd C\u00e1lculo da M\u00e9dia km/L</h3></div>
                        <div class="card-body">
                            <p class="text-muted" style="font-size:0.8rem;margin-bottom:10px">Selecione a abastecida <strong>inicial</strong> e <strong>final</strong> para calcular a m\u00e9dia. F\u00f3rmula: <code>(KM final \u2212 KM inicial) / (Total litros \u2212 Litros da abastecida inicial)</code></p>
                            <div class="form-row">
                                <div class="form-group" style="flex:1">
                                    <label class="form-label" style="font-weight:700;color:var(--accent-warning)">\ud83c\udfc1 Abastecida Inicial</label>
                                    <select class="form-control" id="media-fuel-start" onchange="Pages.driverClosing.recalcMedia()">
                                        ${allF.map((f, i, arr) => '<option value="' + f.id + '"' + (i === Utils.fuelStartIndex(arr, closingData.dataInicio) ? ' selected' : '') + '>' + (f._prevMonth ? '[M\u00eas ant.] ' : '') + Utils.formatDate(f.data) + ' \u2014 ' + Utils.formatNumber(f.km) + ' km \u2014 ' + Utils.formatNumber(f.litros, 1) + 'L' + (Utils.esc(f.posto) ? ' \u2014 ' + Utils.esc(f.posto) : '') + '</option>').join('')}
                                    </select>
                                </div>
                                <div class="form-group" style="flex:1">
                                    <label class="form-label" style="font-weight:700;color:var(--accent-primary)">\ud83c\udfc1 Abastecida Final</label>
                                    <select class="form-control" id="media-fuel-end" onchange="Pages.driverClosing.recalcMedia()">
                                        ${allF.map((f, i, arr) => '<option value="' + f.id + '"' + (i === arr.length - 1 ? ' selected' : '') + '>' + (f._prevMonth ? '[M\u00eas ant.] ' : '') + Utils.formatDate(f.data) + ' \u2014 ' + Utils.formatNumber(f.km) + ' km \u2014 ' + Utils.formatNumber(f.litros, 1) + 'L' + (Utils.esc(f.posto) ? ' \u2014 ' + Utils.esc(f.posto) : '') + '</option>').join('')}
                                    </select>
                                </div>
                            </div>
                            <div id="media-calc-result" class="mt-2" style="padding:12px;background:var(--bg-secondary);border-radius:var(--radius-md);font-weight:600"></div>
                        </div>
                    </div>` : '';
            })()}

                    ${summaryHtml}
                </div>
            </div>`;

        // Trigger initial media calculation with selectors
        if (Utils.fuelAnchors(fuelingsForMedia || fuelings || []).length > 0) this.recalcMedia();
    },

    _computeTotals(c, excludedIds) {
        const included = (c.freights || []).filter(f => !excludedIds.has(f.id));
        const rateFreights = included.filter(f => f.modalidade !== 'fechado');
        const fixedFreights = included.filter(f => f.modalidade === 'fechado');

        const kmCarregado = rateFreights.filter(f => f.tipo === 'carregado').reduce((s, f) => s + (f.km || 0), 0);
        const kmVazio = rateFreights.filter(f => f.tipo === 'vazio').reduce((s, f) => s + (f.km || 0), 0);
        const totalKmCarregado = included.filter(f => f.tipo === 'carregado').reduce((s, f) => s + (f.km || 0), 0);
        const totalKmVazio = included.filter(f => f.tipo === 'vazio').reduce((s, f) => s + (f.km || 0), 0);

        const valorKmCarregado = kmCarregado * c.commRates.carregado;
        const valorKmVazio = kmVazio * c.commRates.vazio;
        const comissaoCarregado = valorKmCarregado * (c.pctCarregado / 100);
        const comissaoVazio = valorKmVazio * (c.pctVazio / 100);
        const totalComissaoKm = comissaoCarregado + comissaoVazio;

        const totalComissaoFechado = fixedFreights.reduce((s, f) => s + (f.comissaoFechado ?? f.valorFrete ?? 0), 0);
        const kmFreteFechado = fixedFreights.reduce((s, f) => s + (f.km || 0), 0);
        const qtdFreteFechado = fixedFreights.length;

        // Despesas / prêmios / vales desmarcados (ex.: vale já descontado no mês anterior) ficam fora do total
        const ex = this._excludedItems || {};
        const sumIncluded = (items, set) => (items || []).filter(i => !(set && set.has(i.id))).reduce((s, i) => s + (i.valor || 0), 0);
        const totalExpenses = sumIncluded(c.expenses, ex.expenses);
        const totalBonuses = sumIncluded(c.bonuses, ex.bonuses);
        const totalDiscounts = sumIncluded(c.discounts, ex.discounts);

        const premioMedia = this._includeMediaPremio ? (c.premioMedia || 0) : 0;
        const totalPagar = (c.salarioFixo || 0) + totalComissaoKm + totalComissaoFechado + premioMedia + totalExpenses + totalBonuses - totalDiscounts;

        return {
            kmCarregado, kmVazio, totalKmCarregado, totalKmVazio, valorKmCarregado, valorKmVazio,
            comissaoCarregado, comissaoVazio, totalComissaoKm,
            totalComissaoFechado, kmFreteFechado, qtdFreteFechado,
            totalExpenses, totalBonuses, totalDiscounts,
            excludedExpenseIds: [...(ex.expenses || [])],
            excludedBonusIds: [...(ex.bonuses || [])],
            excludedDiscountIds: [...(ex.discounts || [])],
            totalPagar
        };
    },

    _buildComposicaoHtml(c) {
        const faixasHtml = c.faixasPremioMedia.length > 0 ? c.faixasPremioMedia.slice().sort((a, b) => a.minMedia - b.minMedia).map(f => {
            const atingiu = c.mediaKmL >= f.minMedia;
            const isAtual = c.faixaAtingida && f.minMedia === c.faixaAtingida.minMedia && f.premio === c.faixaAtingida.premio;
            return `<tr>
                <td style="padding-left:24px">${atingiu ? '\u2705' : '\u274c'} Faixa ${f.minMedia} km/L \u2014 ${isAtual ? '<strong>PR\u00caMIO APLICADO</strong>' : (atingiu ? 'Atingida' : 'N\u00e3o atingida')}</td>
                <td class="text-right font-bold ${isAtual ? 'text-success' : 'text-muted'}">${Utils.formatCurrency(f.premio)}</td>
            </tr>`;
        }).join('') : '<tr><td style="padding-left:24px" class="text-muted">Nenhuma faixa de pr\u00eamio configurada</td><td></td></tr>';

        return `<div class="table-container" style="margin-bottom:16px" id="dc-composicao-wrap">
            <table class="data-table">
                <thead><tr><th>Descri\u00e7\u00e3o</th><th class="text-right">Valor</th></tr></thead>
                <tbody>
                    ${c.salarioFixo > 0 ? `<tr><td>Sal\u00e1rio Fixo${c.diasTrabalhados < c.diasNoMes ? ' <small class="text-muted">(' + c.diasTrabalhados + '/' + c.diasNoMes + ' dias — proporcional de ' + Utils.formatCurrency(c.salarioFixoBase) + ')</small>' : ''}</td><td class="text-right font-bold">${Utils.formatCurrency(c.salarioFixo)}</td></tr>` : ''}
                    ${c.comissaoCarregado > 0 ? `<tr><td>Comiss\u00e3o KM Carregado \u2014 ${Utils.formatNumber(c.kmCarregado)} km \u00d7 ${Utils.formatCurrency(c.commRates.carregado)}/km \u00d7 ${c.pctCarregado}%</td><td class="text-right font-bold text-success">${Utils.formatCurrency(c.comissaoCarregado)}</td></tr>` : ''}
                    ${c.comissaoVazio > 0 ? `<tr><td>Comiss\u00e3o KM Vazio \u2014 ${Utils.formatNumber(c.kmVazio)} km \u00d7 ${Utils.formatCurrency(c.commRates.vazio)}/km \u00d7 ${c.pctVazio}%</td><td class="text-right font-bold text-success">${Utils.formatCurrency(c.comissaoVazio)}</td></tr>` : ''}
                    ${(c.qtdFreteFechado || 0) > 0 ? `<tr style="background:rgba(99,102,241,0.05)"><td>\ud83d\udd12 Fretes Valor Fechado (${c.qtdFreteFechado}x \u2014 ${Utils.formatNumber(c.kmFreteFechado)} km) \u2014 Comiss\u00e3o</td><td class="text-right font-bold text-success">${Utils.formatCurrency(c.totalComissaoFechado)}</td></tr>` : ''}
                    ${(c.faixasPremioMedia.length > 0 && Utils.fuelAnchors(c.fuelingsForMedia || c.fuelings || []).length >= 2) ? `<tr style="background:rgba(34,197,94,0.05)">
                        <td>
                            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:2px">
                                <input type="checkbox" id="dc-include-media" ${this._includeMediaPremio ? 'checked' : ''} onchange="Pages.driverClosing.toggleIncludeMedia()">
                                <strong>\ud83c\udfc6 Pr\u00eamio M\u00e9dia km/L</strong>
                            </label>
                            <span style="margin-left:24px">\u2014 M\u00e9dia atual: <strong>${c.mediaKmL.toFixed(2)} km/L</strong></span>
                            ${!this._includeMediaPremio ? '<br><small class="text-muted" style="margin-left:24px">N\u00e3o inclu\u00eddo neste acerto</small>' : ''}
                        </td>
                        <td class="text-right font-bold ${this._includeMediaPremio ? 'text-success' : 'text-muted'}" style="${!this._includeMediaPremio ? 'text-decoration:line-through' : ''}">${Utils.formatCurrency(c.premioMedia)}</td>
                    </tr>` : ''}
                    ${faixasHtml}
                    ${c.bonuses.map(b => this._buildItemRowHtml('bonuses', b, `\ud83c\udf81 ${Utils.esc(b.descricao) || 'B\u00f4nus'}`, Utils.formatCurrency(b.valor), 'text-success')).join('')}
                    ${c.expenses.map(e => this._buildItemRowHtml('expenses', e, `\ud83d\udccb Reembolso: ${Utils.esc(e.descricao) || 'Despesa'}`, Utils.formatCurrency(e.valor), 'text-info')).join('')}
                    ${c.discounts.map(d => this._buildItemRowHtml('discounts', d, `\ud83d\udcb8 ${Utils.esc(d.descricao) || 'Vale'}`, '-' + Utils.formatCurrency(d.valor), 'text-danger')).join('')}
                </tbody>
                <tfoot><tr style="background:rgba(99,102,241,0.1)"><td class="font-bold" style="font-size:1.05rem">TOTAL A PAGAR</td><td class="text-right font-bold ${c.totalPagar >= 0 ? 'text-success' : 'text-danger'}" style="font-size:1.2rem">${Utils.formatCurrency(c.totalPagar)}</td></tr></tfoot>
            </table>
        </div>`;
    },

    _buildItemRowHtml(kind, item, label, valorFmt, colorClass) {
        const set = this._excludedItems && this._excludedItems[kind];
        const checked = !(set && set.has(item.id));
        return `<tr${checked ? '' : ' style="opacity:0.55"'}>
            <td>
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0">
                    <input type="checkbox" class="dc-item-check" data-kind="${kind}" data-id="${item.id}" ${checked ? 'checked' : ''} onchange="Pages.driverClosing.recalcFromSelection()">
                    <span${kind === 'discounts' ? ' style="color:var(--accent-danger)"' : ''}>${label} <small class="text-muted">(${Utils.formatDate(item.data)})</small></span>
                </label>
                ${checked ? '' : '<small class="text-muted" style="margin-left:24px">Não incluído neste acerto</small>'}
            </td>
            <td class="text-right font-bold ${checked ? colorClass : 'text-muted'}" style="${checked ? '' : 'text-decoration:line-through'}">${valorFmt}</td>
        </tr>`;
    },

    _buildRoutesTableHtml(freights, excludedIds) {
        if (!freights.length) return '<div class="text-muted text-center p-3">Nenhum frete registrado no per\u00edodo.</div>';
        const allChecked = freights.every(f => !excludedIds.has(f.id));
        return `
            <div class="table-container" style="margin-top:20px;border:1px solid var(--border-color);border-radius:var(--radius-md)" id="dc-routes-wrap">
                <table class="data-table">
                    <thead><tr><th colspan="6" style="background:var(--bg-secondary);text-align:center">DETALHAMENTO DE ROTAS / FRETES</th></tr>
                    <tr><th style="width:36px;text-align:center"><input type="checkbox" id="dc-select-all-freights" ${allChecked ? 'checked' : ''} onchange="Pages.driverClosing.toggleAllFreights(this.checked)" title="Marcar/desmarcar todos"></th><th>Data</th><th>Origem \u279c Destino</th><th>KM</th><th>Tipo</th><th>Valor do Frete</th></tr></thead>
                    <tbody>${freights.map(f => {
                        const checked = !excludedIds.has(f.id);
                        return `
                        <tr${checked ? '' : ' style="opacity:0.5"'}>
                            <td style="text-align:center"><input type="checkbox" class="dc-freight-check" data-id="${f.id}" ${checked ? 'checked' : ''} onchange="Pages.driverClosing.recalcFromSelection()"></td>
                            <td>${Utils.formatDate(f.data)}</td>
                            <td>${Utils.esc(f.origem)} \u279c ${Utils.esc(f.destino)}</td>
                            <td>${Utils.formatNumber(f.km)}</td>
                            <td>${f.tipo === 'carregado' ? '<span class="badge badge-success">Carregado</span>' : '<span class="badge badge-warning">Vazio</span>'}</td>
                            <td class="font-bold">${Utils.formatCurrency(f.valorFrete)}</td>
                        </tr>`;
                    }).join('')}
                    </tbody>
                </table>
                <div class="text-muted" style="padding:8px 12px;font-size:0.75rem">Desmarque um frete j\u00e1 pago ao motorista fora deste fechamento para exclu\u00ed-lo do c\u00e1lculo e do relat\u00f3rio.</div>
            </div>`;
    },

    _buildSummaryHtml(c) {
        return `<div class="closing-summary" style="margin-top:20px" id="dc-summary-wrap">
            <div class="closing-item"><div class="closing-label">KM Carregado</div><div class="closing-value">${Utils.formatNumber(c.totalKmCarregado)}</div></div>
            <div class="closing-item"><div class="closing-label">KM Vazio</div><div class="closing-value">${Utils.formatNumber(c.totalKmVazio)}</div></div>
            <div class="closing-item"><div class="closing-label">Total Litros</div><div class="closing-value" id="closing-total-litros">${Utils.formatNumber(c.totalLitros, 1)}</div></div>
            <div class="closing-item"><div class="closing-label">M\u00e9dia km/L</div><div class="closing-value" id="closing-media-kml">${c.mediaKmL.toFixed(2)}</div></div>
        </div>`;
    },

    toggleAllFreights(checked) {
        document.querySelectorAll('.dc-freight-check').forEach(cb => {
            cb.checked = checked;
            const row = cb.closest('tr');
            if (row) row.style.opacity = checked ? '1' : '0.5';
        });
        this.recalcFromSelection();
    },

    recalcFromSelection() {
        const closing = this._lastClosing;
        if (!closing) return;

        const excluded = new Set();
        document.querySelectorAll('.dc-freight-check').forEach(cb => {
            const row = cb.closest('tr');
            if (!cb.checked) {
                excluded.add(parseInt(cb.dataset.id));
                if (row) row.style.opacity = '0.5';
            } else if (row) {
                row.style.opacity = '1';
            }
        });
        this._excludedFreightIds = excluded;

        const excludedItems = { expenses: new Set(), bonuses: new Set(), discounts: new Set() };
        document.querySelectorAll('.dc-item-check').forEach(cb => {
            if (!cb.checked) excludedItems[cb.dataset.kind].add(parseInt(cb.dataset.id));
        });
        this._excludedItems = excludedItems;

        Object.assign(closing, this._computeTotals(closing, excluded));
        closing.excludedFreightIds = [...excluded];

        const wrap = document.getElementById('dc-composicao-wrap');
        if (wrap) wrap.outerHTML = this._buildComposicaoHtml(closing);

        const summaryWrap = document.getElementById('dc-summary-wrap');
        if (summaryWrap) summaryWrap.outerHTML = this._buildSummaryHtml(closing);

        const selectAll = document.getElementById('dc-select-all-freights');
        if (selectAll) selectAll.checked = excluded.size === 0;
    },

    recalcMedia() {
        const closing = this._lastClosing;
        if (!closing) return;

        const startId = parseInt(document.getElementById('media-fuel-start')?.value);
        const endId = parseInt(document.getElementById('media-fuel-end')?.value);

        const allFuelData = closing.fuelingsForMedia || closing.fuelings || [];
        const allSorted = Utils.fuelSorted(allFuelData);
        const fuelings = Utils.fuelAnchors(allFuelData);
        const startFuel = fuelings.find(f => f.id === startId);
        const endFuel = fuelings.find(f => f.id === endId);

        const resultEl = document.getElementById('media-calc-result');
        if (!startFuel || !endFuel) {
            if (resultEl) resultEl.innerHTML = '<span class="text-muted">Selecione ambas as abastecidas.</span>';
            return;
        }

        if (endFuel.km <= startFuel.km) {
            if (resultEl) resultEl.innerHTML = '<span style="color:var(--accent-danger)">\u26a0\ufe0f A abastecida final deve ter KM maior que a inicial.</span>';
            return;
        }

        // Litros somados sobre a linha do tempo completa (inclui abastecidas sem km no meio do intervalo)
        const litrosRange = Utils.fuelRangeLitros(allSorted, startFuel, endFuel);
        const qtdAbastecidas = allSorted.slice(allSorted.indexOf(startFuel) + 1, allSorted.indexOf(endFuel) + 1).length;
        const kmDiff = endFuel.km - startFuel.km;
        const media = litrosRange > 0 ? kmDiff / litrosRange : 0;

        // Recalculate premio
        const { premio, faixaAtingida } = db.calcPremioMedia(media, closing.faixasPremioMedia || []);

        // Update totalPagar (only add/remove the premio from the total if it's included in the acerto)
        const oldPremio = closing.premioMedia || 0;
        const baseTotalPagar = closing.totalPagar - (this._includeMediaPremio ? oldPremio : 0);
        const newTotalPagar = baseTotalPagar + (this._includeMediaPremio ? premio : 0);

        // Update stored closing for PDF
        closing.mediaKmL = parseFloat(media.toFixed(2));
        closing.totalKm = kmDiff;
        closing.totalLitros = litrosRange;
        closing.premioMedia = premio;
        closing.faixaAtingida = faixaAtingida;
        closing.totalPagar = newTotalPagar;
        closing.mediaFuelStart = startFuel;
        closing.mediaFuelEnd = endFuel;
        closing.premioMediaIncluido = this._includeMediaPremio;

        // Update UI
        if (resultEl) {
            resultEl.innerHTML = '<div style="display:flex;gap:20px;flex-wrap:wrap;align-items:center">' +
                '<div>\ud83d\udccf KM: <strong>' + Utils.formatNumber(kmDiff) + '</strong> <span class="text-muted">(' + Utils.formatNumber(endFuel.km) + ' \u2212 ' + Utils.formatNumber(startFuel.km) + ')</span></div>' +
                '<div>\u26fd Litros: <strong>' + Utils.formatNumber(litrosRange, 1) + '</strong> <span class="text-muted">(' + qtdAbastecidas + ' abastecidas)</span></div>' +
                '<div style="font-size:1.2rem;color:var(--accent-success)">\ud83d\udcca M\u00e9dia: <strong>' + media.toFixed(2) + ' km/L</strong></div>' +
                '<div>\ud83c\udfc6 Pr\u00eamio: <strong class="' + (premio > 0 ? 'text-success' : 'text-muted') + '">' + Utils.formatCurrency(premio) + '</strong></div>' +
                '</div>';
        }

        // Update summary cards
        const litrosEl = document.getElementById('closing-total-litros');
        const mediaEl = document.getElementById('closing-media-kml');
        if (litrosEl) litrosEl.textContent = Utils.formatNumber(litrosRange, 1);
        if (mediaEl) mediaEl.textContent = media.toFixed(2);

        // Update premio row in payment table
        const tableRows = document.querySelectorAll('.data-table tr');
        tableRows.forEach(row => {
            if (row.innerHTML.includes('Pr\u00eamio M\u00e9dia km/L') || row.innerHTML.includes('Prêmio Média km/L')) {
                const cells = row.querySelectorAll('td');
                if (cells.length >= 2) {
                    const noteHtml = !this._includeMediaPremio ? '<br><small class="text-muted" style="margin-left:24px">N\u00e3o inclu\u00eddo neste acerto</small>' : '';
                    cells[0].innerHTML = '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:2px"><input type="checkbox" id="dc-include-media" ' + (this._includeMediaPremio ? 'checked' : '') + ' onchange="Pages.driverClosing.toggleIncludeMedia()"><strong>\ud83c\udfc6 Pr\u00eamio M\u00e9dia km/L</strong></label><span style="margin-left:24px">\u2014 M\u00e9dia atual: <strong>' + media.toFixed(2) + ' km/L</strong></span>' + noteHtml;
                    cells[1].innerHTML = Utils.formatCurrency(premio);
                    cells[1].className = 'text-right font-bold ' + (this._includeMediaPremio ? 'text-success' : 'text-muted');
                    cells[1].style.textDecoration = this._includeMediaPremio ? 'none' : 'line-through';
                }
            }
        });

        // Update faixas checkmarks
        (closing.faixasPremioMedia || []).forEach(f => {
            tableRows.forEach(row => {
                if (row.innerHTML.includes('Faixa ' + f.minMedia + ' km/L')) {
                    const atingiu = media >= f.minMedia;
                    const isAtual = faixaAtingida && f.minMedia === faixaAtingida.minMedia && f.premio === faixaAtingida.premio;
                    const cells = row.querySelectorAll('td');
                    if (cells.length >= 2) {
                        cells[0].innerHTML = (atingiu ? '\u2705' : '\u274c') + ' Faixa ' + f.minMedia + ' km/L \u2014 ' + (isAtual ? '<strong>PR\u00caMIO APLICADO</strong>' : (atingiu ? 'Atingida' : 'N\u00e3o atingida'));
                        cells[0].style.paddingLeft = '24px';
                        cells[1].className = 'text-right font-bold ' + (isAtual ? 'text-success' : 'text-muted');
                    }
                }
            });
        });

        // Update total a pagar
        const footerRows = document.querySelectorAll('.data-table tfoot tr');
        footerRows.forEach(row => {
            if (row.innerHTML.includes('TOTAL A PAGAR')) {
                const cells = row.querySelectorAll('td');
                if (cells.length >= 2) {
                    cells[1].innerHTML = Utils.formatCurrency(newTotalPagar);
                    cells[1].className = 'text-right font-bold ' + (newTotalPagar >= 0 ? 'text-success' : 'text-danger');
                }
            }
        });
    },

    toggleIncludeMedia() {
        const closing = this._lastClosing;
        if (!closing) return;

        const checkbox = document.getElementById('dc-include-media');
        const checked = checkbox ? checkbox.checked : true;
        const premio = closing.premioMedia || 0;

        closing.totalPagar = checked ? closing.totalPagar + premio : closing.totalPagar - premio;
        closing.premioMediaIncluido = checked;
        this._includeMediaPremio = checked;

        // Update premio row (note + strikethrough) — keep the checkbox in the DOM in sync
        const tableRows = document.querySelectorAll('.data-table tr');
        tableRows.forEach(row => {
            if (row.innerHTML.includes('Prêmio Média km/L') || row.innerHTML.includes('Prêmio Média km/L')) {
                const cells = row.querySelectorAll('td');
                if (cells.length >= 2) {
                    const noteEl = cells[0].querySelector('small');
                    const label = cells[0].querySelector('label');
                    if (label && !noteEl && !checked) {
                        label.insertAdjacentHTML('afterend', '<br><small class="text-muted" style="margin-left:24px">Não incluído neste acerto</small>');
                    } else if (noteEl && checked) {
                        noteEl.previousSibling?.remove(); // the <br>
                        noteEl.remove();
                    }
                    cells[1].className = 'text-right font-bold ' + (checked ? 'text-success' : 'text-muted');
                    cells[1].style.textDecoration = checked ? 'none' : 'line-through';
                }
            }
        });

        // Update total a pagar
        const footerRows = document.querySelectorAll('.data-table tfoot tr');
        footerRows.forEach(row => {
            if (row.innerHTML.includes('TOTAL A PAGAR')) {
                const cells = row.querySelectorAll('td');
                if (cells.length >= 2) {
                    cells[1].innerHTML = Utils.formatCurrency(closing.totalPagar);
                    cells[1].className = 'text-right font-bold ' + (closing.totalPagar >= 0 ? 'text-success' : 'text-danger');
                }
            }
        });
    },

    async showExpenseForm(id) {
        const userId = parseInt(document.getElementById('dc-driver')?.value) || this.userId;
        if (!userId) { Utils.showToast('Selecione um motorista', 'warning'); return; }
        let item = null;
        if (id) item = await db.getById('driverExpenses', id);
        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = id ? 'Editar Despesa' : 'Nova Despesa Reembolsável';
        modal.querySelector('.modal-body').innerHTML = `
            <div class="form-group"><label class="form-label">Descrição *</label><input type="text" class="form-control" id="f-descricao" value="${Utils.esc(item?.descricao) || ''}" placeholder="Pedágio, alimentação, etc."></div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Data</label><input type="date" class="form-control" id="f-data" value="${item?.data || Utils.isoDate()}"></div>
                <div class="form-group"><label class="form-label">Valor *</label><input type="number" step="0.01" class="form-control" id="f-valor" value="${item?.valor || ''}"></div>
            </div>
            <div class="form-group"><label class="form-label">Comprovante / Obs</label><input type="text" class="form-control" id="f-obs" value="${Utils.esc(item?.obs) || ''}"></div>`;
        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.driverClosing.saveExpense(${id || 'null'},${userId})">Salvar</button>`;
        App.openModal();
    },

    async saveExpense(id, userId) {
        const data = { userId, descricao: document.getElementById('f-descricao').value.trim(), data: document.getElementById('f-data').value, valor: parseFloat(document.getElementById('f-valor').value) || 0, obs: document.getElementById('f-obs').value.trim() };
        if (!data.descricao) { Utils.showToast('Informe a descrição', 'warning'); return; }
        try {
            if (id) { data.id = id; await db.update('driverExpenses', data); } else { await db.add('driverExpenses', data); }
            Utils.showToast('Despesa salva!', 'success'); App.closeModal(); this.refreshData(userId);
        } catch (e) { Utils.showToast('Erro', 'error'); }
    },

    async removeExpense(id) { if (!confirm('Remover esta despesa?')) return; await db.delete('driverExpenses', id); this.refreshData(this.userId); },

    async showBonusForm(id) {
        const userId = parseInt(document.getElementById('dc-driver')?.value) || this.userId;
        if (!userId) { Utils.showToast('Selecione um motorista', 'warning'); return; }
        let item = null;
        if (id) item = await db.getById('driverBonuses', id);
        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = id ? 'Editar Bônus' : 'Novo Prêmio / Bônus';
        modal.querySelector('.modal-body').innerHTML = `
            <div class="form-group"><label class="form-label">Descrição *</label><input type="text" class="form-control" id="f-descricao" value="${Utils.esc(item?.descricao) || ''}" placeholder="Bônus por entrega, prêmio especial, etc."></div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Data</label><input type="date" class="form-control" id="f-data" value="${item?.data || Utils.isoDate()}"></div>
                <div class="form-group"><label class="form-label">Valor *</label><input type="number" step="0.01" class="form-control" id="f-valor" value="${item?.valor || ''}"></div>
            </div>`;
        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.driverClosing.saveBonus(${id || 'null'},${userId})">Salvar</button>`;
        App.openModal();
    },

    async saveBonus(id, userId) {
        const data = { userId, descricao: document.getElementById('f-descricao').value.trim(), data: document.getElementById('f-data').value, valor: parseFloat(document.getElementById('f-valor').value) || 0 };
        if (!data.descricao) { Utils.showToast('Informe a descrição', 'warning'); return; }
        try {
            if (id) { data.id = id; await db.update('driverBonuses', data); } else { await db.add('driverBonuses', data); }
            Utils.showToast('Prêmio salvo!', 'success'); App.closeModal(); this.refreshData(userId);
        } catch (e) { Utils.showToast('Erro', 'error'); }
    },

    async removeBonus(id) { if (!confirm('Remover este bônus?')) return; await db.delete('driverBonuses', id); this.refreshData(this.userId); },

    async showDiscountForm(id) {
        const userId = parseInt(document.getElementById('dc-driver')?.value) || this.userId;
        if (!userId) { Utils.showToast('Selecione um motorista', 'warning'); return; }
        let item = null;
        if (id) item = await db.getById('driverDiscounts', id);
        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = id ? 'Editar Vale / Desconto' : 'Novo Vale / Desconto';
        modal.querySelector('.modal-body').innerHTML = `
            <div class="form-group"><label class="form-label">Descrição *</label><input type="text" class="form-control" id="f-descricao" value="${Utils.esc(item?.descricao) || ''}" placeholder="Vale, Adiantamento, Multa, etc."></div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Data</label><input type="date" class="form-control" id="f-data" value="${item?.data || Utils.isoDate()}"></div>
                <div class="form-group"><label class="form-label">Valor *</label><input type="number" step="0.01" class="form-control" id="f-valor" value="${item?.valor || ''}"></div>
            </div>`;
        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.driverClosing.saveDiscount(${id || 'null'},${userId})">Salvar</button>`;
        App.openModal();
    },

    async saveDiscount(id, userId) {
        const data = { userId, descricao: document.getElementById('f-descricao').value.trim(), data: document.getElementById('f-data').value, valor: parseFloat(document.getElementById('f-valor').value) || 0 };
        if (!data.descricao) { Utils.showToast('Informe a descrição', 'warning'); return; }
        try {
            if (id) { data.id = id; await db.update('driverDiscounts', data); } else { await db.add('driverDiscounts', data); }
            Utils.showToast('Vale/Desconto salvo!', 'success'); App.closeModal(); this.refreshData(userId);
        } catch (e) { Utils.showToast('Erro', 'error'); }
    },

    async removeDiscount(id) { if (!confirm('Remover este vale/desconto? Se for de uma multa, ela volta a ficar pendente.')) return; await db.delete('driverDiscounts', id); await Pages.fines.onDiscountRemoved(id); this.refreshData(this.userId); },

    // Refresh only the management lists content, or also generate report if visible
    async refreshData(userId) {
        const dataInicio = document.getElementById('dc-data-inicio').value;
        const dataFim = document.getElementById('dc-data-fim').value;
        await this.loadManagementData(userId, dataInicio, dataFim);
        // If result is already showing, regenerate it too to keep numbers consistent
        if (document.getElementById('driver-closing-result').innerHTML !== '') {
            this.generate(true);
        }
    },

    // ===== PDF EXPORT =====
    exportPDF(closing) {
        const c = closing || this._lastClosing;
        const includeMedia = c ? c.premioMediaIncluido !== false : true;
        if (!c) { Utils.showToast('Gere o fechamento primeiro', 'warning'); return; }

        const excludedIds = c.excludedFreightIds || [];
        const pdfFreights = (c.freights || []).filter(f => !excludedIds.includes(f.id));
        const pdfBonuses = (c.bonuses || []).filter(b => !(c.excludedBonusIds || []).includes(b.id));
        const pdfExpenses = (c.expenses || []).filter(e => !(c.excludedExpenseIds || []).includes(e.id));
        const pdfDiscounts = (c.discounts || []).filter(d => !(c.excludedDiscountIds || []).includes(d.id));

        const printWindow = window.open('', '_blank');
        printWindow.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Fechamento ${c.userName} — ${Utils.formatDate(c.dataInicio)} a ${Utils.formatDate(c.dataFim)}</title>
        <style>
            * { margin:0; padding:0; box-sizing:border-box; }
            body { font-family: 'Segoe UI', Arial, sans-serif; padding:32px; color:#1a1a2e; font-size:12px; line-height:1.4; }
            .header { text-align:center; margin-bottom:24px; border-bottom:3px solid #6366f1; padding-bottom:16px; }
            .header h1 { font-size:20px; color:#6366f1; margin-bottom:4px; }
            .header h2 { font-size:14px; font-weight:400; color:#555; }
            .info-row { display:flex; justify-content:space-between; margin-bottom:16px; padding:10px 14px; background:#f5f5ff; border-radius:6px; }
            .info-row .label { color:#888; font-size:11px; text-transform:uppercase; letter-spacing:0.05em; }
            .info-row .value { font-weight:700; font-size:14px; }
            table { width:100%; border-collapse:collapse; margin-bottom:16px; }
            th { background:#6366f1; color:#fff; padding:8px 10px; text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:0.05em; }
            td { padding:8px 10px; border-bottom:1px solid #eee; }
            tr:nth-child(even) { background:#fafafa; }
            .text-right { text-align:right; }
            .total-row { background:#f0efff !important; font-weight:700; font-size:14px; }
            .total-row td { border-top:2px solid #6366f1; padding:12px; }
            .footer { margin-top:32px; display:flex; justify-content:space-between; padding-top:40px; }
            .signature-line { border-top:1px solid #333; width:200px; text-align:center; padding-top:6px; font-size:11px; color:#666; }
            .summary { display:flex; gap:16px; margin-bottom:20px; }
            .summary-item { flex:1; text-align:center; padding:10px; background:#f5f5ff; border-radius:6px; }
            .summary-item .sval { font-size:16px; font-weight:700; color:#6366f1; }
            .summary-item .slabel { font-size:10px; color:#888; text-transform:uppercase; }
            .section-title { font-size:13px; font-weight:700; color:#6366f1; margin:20px 0 8px; border-bottom:1px solid #ddd; padding-bottom:4px; }
            @media print {
                body { padding:20px; }
                .no-print { display:none; }
            }
        </style></head><body>
            <button class="no-print" onclick="window.print()" style="position:fixed;top:10px;right:10px;background:#6366f1;color:#fff;border:none;padding:10px 24px;border-radius:8px;font-size:14px;cursor:pointer;font-weight:600">🖨️ Imprimir / Salvar PDF</button>

            <div class="header">
                <h1>FECHAMENTO DO MOTORISTA</h1>
                <h2>${Utils.formatDate(c.dataInicio)} a ${Utils.formatDate(c.dataFim)}</h2>
            </div>

            <div class="info-row">
                <div><div class="label">Motorista</div><div class="value">${c.userName}</div></div>
                <div><div class="label">Caminhão</div><div class="value">${c.placa || '—'}</div></div>
                <div><div class="label">Fretes no Período</div><div class="value">${pdfFreights.length}</div></div>
                <div><div class="label">Gerado em</div><div class="value">${new Date().toLocaleDateString('pt-BR')}</div></div>
            </div>

            <div class="summary">
                <div class="summary-item"><div class="slabel">KM Carregado</div><div class="sval">${Utils.formatNumber(pdfFreights.filter(f => f.tipo === 'carregado').reduce((s, f) => s + (f.km || 0), 0))}</div></div>
                <div class="summary-item"><div class="slabel">KM Vazio</div><div class="sval">${Utils.formatNumber(pdfFreights.filter(f => f.tipo !== 'carregado').reduce((s, f) => s + (f.km || 0), 0))}</div></div>
                <div class="summary-item"><div class="slabel">Total Litros</div><div class="sval">${Utils.formatNumber(c.totalLitros, 1)}</div></div>
                <div class="summary-item"><div class="slabel">Média km/L</div><div class="sval">${c.mediaKmL}</div>${c.mediaFuelStart && c.mediaFuelEnd ? `<div style="font-size:10px;color:#888;margin-top:2px">Abastecidas: ${Utils.formatDate(c.mediaFuelStart.data)} a ${Utils.formatDate(c.mediaFuelEnd.data)}</div>` : ''}</div>
            </div>

            <div class="section-title">COMPOSIÇÃO DO PAGAMENTO</div>
            <table>
                <thead><tr><th>Descrição</th><th class="text-right">Valor</th></tr></thead>
                <tbody>
                    ${c.salarioFixo > 0 ? `<tr><td>Salário Fixo${c.diasTrabalhados < c.diasNoMes ? ` <small style="color:#888">(${c.diasTrabalhados}/${c.diasNoMes} dias — proporcional de ${Utils.formatCurrency(c.salarioFixoBase)})</small>` : ''}</td><td class="text-right">${Utils.formatCurrency(c.salarioFixo)}</td></tr>` : ''}
                    ${c.comissaoCarregado > 0 ? `<tr><td>Comissão KM Carregado — ${Utils.formatNumber(c.kmCarregado)} km × ${Utils.formatCurrency(c.commRates.carregado)}/km × ${c.pctCarregado}%${c.commRatesIsCustom ? ' (taxa própria do motorista)' : ' (taxa da placa/padrão)'}</td><td class="text-right">${Utils.formatCurrency(c.comissaoCarregado)}</td></tr>` : ''}
                    ${c.comissaoVazio > 0 ? `<tr><td>Comissão KM Vazio — ${Utils.formatNumber(c.kmVazio)} km × ${Utils.formatCurrency(c.commRates.vazio)}/km × ${c.pctVazio}%${c.commRatesIsCustom ? ' (taxa própria do motorista)' : ' (taxa da placa/padrão)'}</td><td class="text-right">${Utils.formatCurrency(c.comissaoVazio)}</td></tr>` : ''}
                    ${(c.qtdFreteFechado || 0) > 0 ? `<tr style="background:#f0f0ff"><td>🔒 Fretes Valor Fechado (${c.qtdFreteFechado}x — ${Utils.formatNumber(c.kmFreteFechado)} km) — Comissão</td><td class="text-right"><strong>${Utils.formatCurrency(c.totalComissaoFechado)}</strong></td></tr>` : ''}
                    ${c.premioMedia > 0 ? `<tr style="background:#f0fff0"><td><strong>Prêmio Média km/L</strong> — Média atual: <strong>${c.mediaKmL} km/L</strong>${c.mediaFuelStart && c.mediaFuelEnd ? `<br><small style="color:#888">Abastecidas consideradas: ${Utils.formatDate(c.mediaFuelStart.data)} a ${Utils.formatDate(c.mediaFuelEnd.data)}</small>` : ''}${includeMedia === false ? '<br><small style="color:#b91c1c">Não incluído neste acerto</small>' : ''}</td><td class="text-right" style="${includeMedia === false ? 'text-decoration:line-through;color:#999' : ''}"><strong>${Utils.formatCurrency(c.premioMedia)}</strong></td></tr>` : ''}
                    ${c.faixaAtingida && includeMedia !== false ? `<tr><td style="padding-left:24px;color:#666">✅ Faixa ${c.faixaAtingida.minMedia} km/L — <strong>APLICADO</strong></td><td class="text-right" style="font-size:11px">${Utils.formatCurrency(c.faixaAtingida.premio)}</td></tr>` : ''}
                    ${pdfBonuses.map(b => `<tr><td>Prêmio: ${Utils.esc(b.descricao)} (${Utils.formatDate(b.data)})</td><td class="text-right">${Utils.formatCurrency(b.valor)}</td></tr>`).join('')}
                    ${pdfExpenses.map(e => `<tr><td>Reembolso: ${Utils.esc(e.descricao)} (${Utils.formatDate(e.data)})</td><td class="text-right">${Utils.formatCurrency(e.valor)}</td></tr>`).join('')}
                    ${pdfDiscounts.map(d => `<tr style="color:#b91c1c"><td>${Utils.esc(d.descricao) || 'Vale'} (${Utils.formatDate(d.data)})</td><td class="text-right">-${Utils.formatCurrency(d.valor)}</td></tr>`).join('')}
                    <tr class="total-row"><td>TOTAL A PAGAR</td><td class="text-right">${Utils.formatCurrency(c.totalPagar)}</td></tr>
                </tbody>
            </table>

            <div class="section-title">DETALHAMENTO DE ROTAS REALIZADAS</div>
            <table>
                <thead><tr><th>Data</th><th>Origem / Destino</th><th>KM</th><th>Tipo</th><th class="text-right">Valor Frete</th><th class="text-right">Comissão</th></tr></thead>
                <tbody>
                    ${pdfFreights.map(f => {
                        const com = this._freightCommission(f, c);
                        return `<tr>
                        <td>${Utils.formatDate(f.data)}</td>
                        <td>${Utils.esc(f.origem)} <span style="color:#aaa">➝</span> ${Utils.esc(f.destino)}</td>
                        <td>${Utils.formatNumber(f.km)}</td>
                        <td>${f.tipo === 'carregado' ? 'Carregado' : 'Vazio'}${f.modalidade === 'fechado' ? ' 🔒' : ''}</td>
                        <td class="text-right">${(f.desconto || 0) > 0 ? `${Utils.formatCurrency((f.valorFrete || 0) - f.desconto)}<br><small style="color:#888">bruto ${Utils.formatCurrency(f.valorFrete)} − desc. ${Utils.formatCurrency(f.desconto)}${f.descontoObs ? ' ' + Utils.esc(f.descontoObs) : ''}</small>` : Utils.formatCurrency(f.valorFrete)}</td>
                        <td class="text-right">${com === null ? '—' : Utils.formatCurrency(com)}</td>
                    </tr>`;
                    }).join('')}
                    ${pdfFreights.length ? (() => {
                        const coms = pdfFreights.map(f => this._freightCommission(f, c));
                        const totCom = coms.every(v => v !== null) ? coms.reduce((s, v) => s + v, 0) : null;
                        return `<tr class="total-row"><td colspan="4">TOTAL</td><td class="text-right">${Utils.formatCurrency(pdfFreights.reduce((s, f) => s + (f.valorFrete || 0) - (f.desconto || 0), 0))}</td><td class="text-right">${totCom === null ? '—' : Utils.formatCurrency(totCom)}</td></tr>`;
                    })() : ''}
                </tbody>
            </table>

            <div class="footer">
                <div class="signature-line">Empresa</div>
                <div class="signature-line">${c.userName}</div>
            </div>
        </body></html>`);
        printWindow.document.close();
    }
};
