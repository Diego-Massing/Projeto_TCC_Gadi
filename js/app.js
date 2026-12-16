// ===== MONTHLY CLOSING PAGE =====
// Resumo dos fechamentos de caminhão JÁ SALVOS (no detalhe de cada placa). Não recalcula nada:
// o fechamento salvo é o oficial (período, média e fechamentos de motorista escolhidos na hora).
Pages.monthlyClosing = {
    _saved: [],
    _trucks: [],
    _mes: null,
    _ano: null,

    async render() {
        const [trucks, { data: saved, error }] = await Promise.all([
            db.getAll('trucks'),
            supabase.from('truck_closings').select('id, "truckId", placa, "driverName", "dataInicio", "dataFim", "totalFretes", "totalAbastecimento", "totalMultas", "totalDespesas", "totalDespesasFixas", "totalSalarioMotorista", saldo, "mediaConsumo", "totalKm", created_at')
        ]);
        if (error) { Utils.showToast('Erro ao carregar fechamentos: ' + error.message, 'error'); return; }
        this._trucks = trucks;
        this._saved = saved || [];
        // Abre no mês do fechamento salvo mais recente (ou no mês atual, se não houver nenhum)
        if (!this._mes) {
            const ultimo = this._saved.map(c => c.dataFim).sort().pop();
            const cur = Utils.getCurrentMonth();
            this._mes = ultimo ? parseInt(ultimo.slice(5, 7)) : cur.mes;
            this._ano = ultimo ? parseInt(ultimo.slice(0, 4)) : cur.ano;
        }
        if (App.currentPage !== 'closing') return; // trocou de tela enquanto carregava: não desenhar por cima
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row">
                <div><h1 class="page-title">📊 Fechamento Mensal</h1><p class="page-subtitle">Resumo dos fechamentos salvos no detalhe de cada caminhão</p></div>
            </div></div>
            <div class="page-body">
                <div class="filter-bar">
                    <div class="form-group"><label class="form-label">Mês</label><select class="form-control" id="cl-mes" onchange="Pages.monthlyClosing.onFilter()">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === this._mes ? 'selected' : ''}>${Utils.getMonthName(i + 1)}</option>`).join('')}</select></div>
                    <div class="form-group"><label class="form-label">Ano</label><input type="number" class="form-control" id="cl-ano" value="${this._ano}" style="width:100px" onchange="Pages.monthlyClosing.onFilter()"></div>
                </div>
                <div id="closing-results"></div>
            </div>`;
        this.renderResults();
    },

    onFilter() {
        this._mes = parseInt(document.getElementById('cl-mes').value);
        this._ano = parseInt(document.getElementById('cl-ano').value);
        this.renderResults();
    },

    renderResults() {
        const el = document.getElementById('closing-results');
        if (!el) return;
        const mm = `${this._ano}-${String(this._mes).padStart(2, '0')}`;
        const ini = `${mm}-01`, fim = `${mm}-${String(new Date(this._ano, this._mes, 0).getDate()).padStart(2, '0')}`;
        // Fechamentos cujo período cai (mesmo que em parte) dentro do mês escolhido
        const list = this._saved.filter(c => c.dataInicio <= fim && c.dataFim >= ini)
            .sort((a, b) => (a.placa || '').localeCompare(b.placa || '', 'pt-BR', { numeric: true }) || a.dataInicio.localeCompare(b.dataInicio));
        const comFechamento = new Set(list.map(c => c.truckId));
        const faltando = this._trucks.filter(t => !comFechamento.has(t.id));
        const outras = c => (c.totalDespesas || 0) + (c.totalMultas || 0) + (c.totalDespesasFixas || 0);
        const soma = k => list.reduce((s, c) => s + (typeof k === 'function' ? k(c) : (c[k] || 0)), 0);
        const totalCustos = soma('totalAbastecimento') + soma(outras) + soma('totalSalarioMotorista');
        const saldo = soma('saldo');
        const fc = Utils.formatCurrency, esc = Utils.esc;
        const periodo = c => (c.dataInicio === ini && c.dataFim === fim) ? 'mês todo' : `${Utils.formatDate(c.dataInicio)} a ${Utils.formatDate(c.dataFim)}`;

        el.innerHTML = `
            ${list.length ? `<div class="closing-summary animate-in mb-3">
                <div class="closing-item"><div class="closing-label">Total Fretes</div><div class="closing-value text-success">${fc(soma('totalFretes'))}</div></div>
                <div class="closing-item"><div class="closing-label">Total Custos</div><div class="closing-value text-danger">${fc(totalCustos)}</div></div>
                <div class="closing-item ${saldo >= 0 ? 'positive' : 'negative'}"><div class="closing-label">Saldo Total</div><div class="closing-value">${fc(saldo)}</div></div>
            </div>` : ''}
            ${faltando.length ? `<div class="card mb-3" style="border-left:4px solid var(--accent-warning)"><div class="card-body" style="padding:12px 16px">
                ⚠️ <strong>${faltando.length} ${faltando.length === 1 ? 'placa sem fechamento salvo' : 'placas sem fechamento salvo'}</strong> em ${Utils.getMonthName(this._mes)}/${this._ano}:
                ${faltando.map(t => `<a href="#" class="font-mono" style="margin-left:6px" onclick="App.navigate('truck-detail',${t.id});return false">${esc(t.placa)}</a>`).join(' ')}
                <div class="text-muted" style="font-size:.8rem;margin-top:4px">O fechamento é gerado e salvo no detalhe do caminhão (clique na placa).</div>
            </div></div>` : ''}
            ${list.length ? `<div class="table-container"><table class="data-table"><thead><tr>
                <th>Placa</th><th>Motorista</th><th>Período</th><th>Fretes</th><th>Abast.</th><th>Out. Desp.</th><th>Motorista</th><th>Saldo</th><th>KM</th><th>Média</th><th>Salvo em</th><th></th>
            </tr></thead><tbody>${list.map(c => `<tr>
                <td class="font-mono font-bold" style="cursor:pointer" onclick="App.navigate('truck-detail',${c.truckId})">${esc(c.placa)}</td>
                <td>${esc(c.driverName) || '—'}</td>
                <td style="white-space:nowrap">${periodo(c)}</td>
                <td class="text-success">${fc(c.totalFretes)}</td>
                <td class="text-danger">${fc(c.totalAbastecimento)}</td>
                <td class="text-danger">${fc(outras(c))}</td>
                <td class="text-danger">${fc(c.totalSalarioMotorista)}</td>
                <td class="font-bold ${c.saldo >= 0 ? 'text-success' : 'text-danger'}">${fc(c.saldo)}</td>
                <td>${c.totalKm ? Utils.formatNumber(c.totalKm) : '—'}</td>
                <td>${c.mediaConsumo ? Number(c.mediaConsumo).toFixed(2) : '—'}</td>
                <td class="text-muted" style="white-space:nowrap">${new Date(c.created_at).toLocaleDateString('pt-BR')}</td>
                <td><button class="btn-icon" onclick="Pages.truckDetail.exportSavedTruckPDF(${c.id})" title="Exportar PDF" style="font-size:14px">📄</button></td>
            </tr>`).join('')}</tbody></table></div>`
            : `<div class="empty-state"><div class="empty-icon">📊</div><h3>Nenhum fechamento salvo em ${Utils.getMonthName(this._mes)}/${this._ano}</h3><p class="text-muted">Gere e salve o fechamento no detalhe de cada caminhão.</p></div>`}`;
    }
};

// ===== MAIN APP ROUTER =====
const App = {
    currentPage: 'dashboard',
    currentParam: null,
    isRegistering: false,
    initialized: false,
    userRole: 'admin',      // admin | visualizador | motorista
    userTruckId: null,      // truck assigned to driver
    userAppId: null,         // app_users record id
    userEmail: null,
    _navSetup: false,

    async init() {
        try {
            if (typeof supabase === 'undefined' || !supabase) {
                throw new Error('Supabase não configurado. Verifique js/supabase-config.js');
            }

            // Listen for future auth changes (sign-out, password recovery, token refresh)
            supabase.auth.onAuthStateChange(async (event, session) => {
                console.log('Auth event:', event);
                if (event === 'PASSWORD_RECOVERY') {
                    const newPassword = prompt('Digite sua nova senha (mínimo 6 caracteres):');
                    if (newPassword && newPassword.length >= 6) {
                        const { error } = await supabase.auth.updateUser({ password: newPassword });
                        alert(error ? 'Erro: ' + error.message : 'Senha alterada com sucesso!');
                    } else if (newPassword) {
                        alert('A senha deve ter no mínimo 6 caracteres.');
                    }
                } else if (event === 'SIGNED_IN' && session && !this.initialized) {
                    // This fires after login (not on refresh in some SDK versions)
                    await this._doInit(session);
                } else if (event === 'SIGNED_OUT') {
                    document.getElementById('login-screen').classList.remove('hidden');
                    this.initialized = false;
                }
            });

            // Check existing session immediately
            const { data, error } = await supabase.auth.getSession();
            if (error) throw error;

            if (data?.session && !this.initialized) {
                // Already logged in — init immediately
                await this._doInit(data.session);
            } else if (!data?.session) {
                // No session — show login
                document.getElementById('login-screen').classList.remove('hidden');
                this.setupNavigation();
            }

        } catch (e) {
            console.error('App Init Error:', e);
            const el = document.getElementById('page-content');
            if (el) el.innerHTML = `
                <div class="text-center text-danger" style="padding:60px 20px">
                    <div style="font-size:3rem;margin-bottom:16px">⚠️</div>
                    <h3>Erro ao iniciar sistema</h3>
                    <p>${e.message}</p>
                    <button class="btn btn-primary mt-3" onclick="location.reload()">🔄 Tentar novamente</button>
                </div>`;
        }
    },

    async _doInit(session) {
        if (this.initialized) return; // guard against double-init
        try {
            db.setUserId(session.user.id);
            this.userEmail = session.user.email;
            document.getElementById('login-screen').classList.add('hidden');

            await db.init();
            await this.loadCurrentUser(session.user.id);
            try { await MapsService.loadApiKey(); } catch(e) { console.warn('MapsService skipped:', e); }
            this.setupNavigation();
            this.applyRoleRestrictions();
            this.initialized = true;
            this.navigate(this.userRole === 'motorista' ? 'fuelings' : 'dashboard');

            let resizeTimeout;
            window.addEventListener('resize', () => {
                clearTimeout(resizeTimeout);
                resizeTimeout = setTimeout(() => {
                    if (App.currentPage === 'dashboard' && Pages.dashboard.drawCharts) {
                        Pages.dashboard.applyDashboardFilter();
                    }
                }, 300);
            });
            console.log('App initialized successfully');
        } catch (e) {
            console.error('Init error:', e);
            document.getElementById('page-content').innerHTML = `
                <div class="text-center text-danger" style="padding:60px 20px">
                    <div style="font-size:3rem;margin-bottom:16px">⚠️</div>
                    <h3>Erro ao carregar dados</h3>
                    <p>${e.message}</p>
                    <button class="btn btn-primary mt-3" onclick="location.reload()">🔄 Tentar novamente</button>
                </div>`;
        }
    },

    // Load current user profile from app_users (auth_uid = conta de login; o banco usa a
    // mesma ligação nas regras de acesso). Sem cadastro ativo = sem acesso.
    async loadCurrentUser(uid) {
        // O id vem da sessão já carregada (economiza uma ida ao servidor de login na abertura).
        // Seguro: o banco confere o token de verdade em cada consulta (auth.uid() nas regras).
        if (!uid) uid = (await supabase.auth.getUser()).data.user?.id;
        const { data: match, error } = await supabase.from('app_users')
            .select('id, nome, role, "truckId", ativo').eq('auth_uid', uid).maybeSingle();
        if (error) throw error;
        if (!match || match.ativo === false) {
            const aviso = 'Esta conta não tem acesso ao sistema. Peça a um administrador para liberar o seu usuário.';
            await supabase.auth.signOut();
            const msg = document.getElementById('login-message');
            if (msg) { msg.style.color = '#ef4444'; msg.innerText = aviso; }
            throw new Error(aviso);
        }
        this.userRole = match.role;
        this.userTruckId = match.truckId || null;
        this.userAppId = match.id;
        console.log(`RBAC: Logged in as ${match.nome} (${this.userRole})${this.userTruckId ? ', truck=' + this.userTruckId : ''}`);
    },

    // Filter sidebar and UI based on role
    applyRoleRestrictions() {
        const role = this.userRole;
        document.querySelectorAll('.nav-item[data-roles]').forEach(item => {
            const allowed = item.dataset.roles.split(',');
            if (allowed.includes(role)) {
                item.style.display = '';
            } else {
                item.style.display = 'none';
            }
        });
        // Hide empty nav sections (where all items are hidden)
        document.querySelectorAll('.nav-section').forEach(section => {
            const visibleItems = section.querySelectorAll('.nav-item:not([style*="display: none"])');
            section.style.display = visibleItems.length > 0 ? '' : 'none';
        });
    },

    // Check if current user can access a page
    canAccess(page) {
        const access = {
            admin: ['dashboard', 'trucks', 'truck-detail', 'fuelings', 'truck-expenses', 'freights', 'fines', 'users', 'driver-closing', 'closing', 'import', 'settings', 'tires-analytics', 'miro', 'km-report', 'medias', 'nfe', 'nfe-despesas', 'freight-suggest', 'jornada'],
            visualizador: ['dashboard', 'trucks', 'truck-detail', 'fuelings', 'truck-expenses', 'freights', 'fines', 'users', 'driver-closing', 'closing', 'tires-analytics', 'miro', 'km-report', 'medias', 'freight-suggest', 'jornada'],
            motorista: ['fuelings', 'freights']
        };
        return (access[this.userRole] || access.admin).includes(page);
    },

    setupNavigation() {
        // Prevent duplicate event listeners on re-init (e.g. after login)
        if (this._navSetup) return;
        this._navSetup = true;

        document.querySelectorAll('.nav-item[data-page]').forEach(item => {
            item.addEventListener('click', () => {
                const page = item.dataset.page;
                const param = item.dataset.param;
                this.navigate(page, param ? parseInt(param) : null);
                // Close mobile sidebar
                document.querySelector('.sidebar')?.classList.remove('open');
            });
        });
        // Mobile menu toggle
        document.getElementById('mobile-toggle')?.addEventListener('click', () => {
            document.querySelector('.sidebar')?.classList.toggle('open');
        });
        // Modal: clicking outside no longer closes (prevent accidental data loss)
    },

    async navigate(page, param) {
        // Block unauthorized pages
        if (!this.canAccess(page)) {
            Utils.showToast('Sem permissão para acessar esta página', 'warning');
            return;
        }
        this.currentPage = page;
        this.currentParam = param;
        // Update active nav
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        const activeNav = document.querySelector(`.nav-item[data-page="${page}"]`);
        if (activeNav) activeNav.classList.add('active');

        switch (page) {
            case 'dashboard': await Pages.dashboard.render(); break;
            case 'trucks': await Pages.trucks.render(); break;
            case 'truck-detail': await Pages.truckDetail.render(param); break;
            case 'fuelings': await Pages.fuelings.render(); break;
            case 'truck-expenses': await Pages.truckExpenses.render(); break;
            case 'freights': await Pages.freights.render(); break;
            case 'freight-suggest': await Pages.freightSuggest.render(); break;
            case 'miro': await Pages.miro.render(); break;
            case 'fines': await Pages.fines.render(); break;
            case 'users': await Pages.users.render(); break;
            case 'driver-closing': await Pages.driverClosing.render(param); break;
            case 'closing': await Pages.monthlyClosing.render(); break;
            case 'tires-analytics': await Pages.tiresAnalytics.render(); break;
            case 'km-report': await Pages.kmReport.render(); break;
            case 'medias': await Pages.medias.render(); break;
            case 'jornada': await Pages.jornada.render(); break;
            case 'nfe': await Pages.nfe.render(); break;
            case 'nfe-despesas': await Pages.nfeDespesas.render(); break;
            case 'import': await Pages.dataImport.render(); break;
            case 'settings': await Pages.settings.render(); break;
            default: await Pages.dashboard.render();
        }
    },

    async refreshCurrentPage() {
        await this.navigate(this.currentPage, this.currentParam);
    },

    openModal() {
        document.getElementById('modal-overlay')?.classList.add('active');
    },

    closeModal() {
        document.getElementById('modal-overlay')?.classList.remove('active');
    },

    // ===== AUTHENTICATION =====

    toggleLoginMode() {
        this.isRegistering = !this.isRegistering;
        const formTitle = document.getElementById('login-title');
        const btnText = document.getElementById('login-btn-text');
        const modeText = document.getElementById('login-mode-text');
        const link = document.querySelector('.login-link');

        if (this.isRegistering) {
            formTitle.innerText = 'Criar Nova Conta';
            btnText.innerText = 'Cadastrar';
            modeText.innerText = 'Já tem conta?';
            link.innerText = 'Fazer login';
        } else {
            formTitle.innerText = 'Acessar Frota Control';
            btnText.innerText = 'Entrar';
            modeText.innerText = 'Não tem conta?';
            link.innerText = 'Criar conta';
        }
        document.getElementById('login-message').innerText = '';
    },

    async handleLogin(e) {
        e.preventDefault();
        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        const msg = document.getElementById('login-message');
        const btn = document.getElementById('login-btn-text');

        msg.innerText = '';
        btn.disabled = true;
        btn.innerText = 'Aguarde...';

        try {
            if (this.isRegistering) {
                // Register
                const { data, error } = await supabase.auth.signUp({ email, password });
                if (error) throw error;
                msg.style.color = '#10b981';
                if (data.session) {
                    // Auto-login happened, onAuthStateChange will handle init
                    msg.innerText = 'Conta criada! Entrando...';
                } else {
                    msg.innerText = 'Conta criada! Verifique seu email para confirmar.';
                }
            } else {
                // Login — onAuthStateChange will automatically handle init
                const { data, error } = await supabase.auth.signInWithPassword({ email, password });
                if (error) throw error;
                // onAuthStateChange SIGNED_IN event will fire and init the app
            }
        } catch (error) {
            msg.style.color = '#ef4444';
            msg.innerText = error.message.includes('Invalid login') ? 'Credenciais inválidas' : error.message;
        } finally {
            btn.disabled = false;
            btn.innerText = this.isRegistering ? 'Cadastrar' : 'Entrar';
        }
    },

    async handleLogout() {
        if (confirm('Tem certeza que deseja sair?')) {
            await supabase.auth.signOut();
            window.location.reload();
        }
    },

    showForgotPassword() {
        this._forgotMode = true;
        document.getElementById('password').style.display = 'none';
        document.getElementById('password').removeAttribute('required');
        document.getElementById('login-title').innerText = 'Recuperar Senha';
        document.getElementById('login-btn-text').innerText = 'Enviar link de redefinição';
        document.getElementById('login-form').onsubmit = (e) => App.handleResetPassword(e);
        document.getElementById('forgot-password-link').innerText = 'Voltar ao login';
        document.getElementById('forgot-password-link').onclick = () => App.showLoginForm();
        document.getElementById('login-message').innerText = '';
    },

    showLoginForm() {
        this._forgotMode = false;
        document.getElementById('password').style.display = '';
        document.getElementById('password').setAttribute('required', '');
        document.getElementById('login-title').innerText = 'Acessar Frota Control';
        document.getElementById('login-btn-text').innerText = 'Entrar';
        document.getElementById('login-form').onsubmit = (e) => App.handleLogin(e);
        document.getElementById('forgot-password-link').innerText = 'Esqueci minha senha';
        document.getElementById('forgot-password-link').onclick = () => App.showForgotPassword();
        document.getElementById('login-message').innerText = '';
    },

    async handleResetPassword(e) {
        e.preventDefault();
        const email = document.getElementById('email').value;
        const msg = document.getElementById('login-message');
        const btn = document.getElementById('login-btn-text');

        msg.innerText = '';
        btn.disabled = true;
        btn.innerText = 'Enviando...';

        try {
            const redirectUrl = window.location.origin + window.location.pathname;
            const { error } = await supabase.auth.resetPasswordForEmail(email, {
                redirectTo: redirectUrl
            });
            if (error) throw error;
            msg.style.color = '#10b981';
            msg.innerText = 'Link de redefinição enviado! Verifique seu e-mail (inclusive lixo eletrônico).';
        } catch (error) {
            msg.style.color = '#ef4444';
            msg.innerText = error.message || 'Erro ao enviar link. Verifique o e-mail.';
        } finally {
            btn.disabled = false;
            btn.innerText = 'Enviar link de redefinição';
        }
    }
};

// ===== STARTUP =====
document.addEventListener('DOMContentLoaded', () => App.init());

// Bloqueia alteração de inputs numéricos pelo scroll do mouse
document.addEventListener('wheel', () => {
    if (document.activeElement?.type === 'number') document.activeElement.blur();
}, { passive: true });
