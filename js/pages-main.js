// ===== PAGES MODULE - Dashboard, Trucks =====

const Pages = {};

// ===== DASHBOARD =====
Pages.dashboard = {
    async render() {
        // Tudo em paralelo (antes eram ~24 consultas em fila, uma por caminhão nas despesas fixas)
        const [trucks, fuelings, freights, fines, truckExpenses, maintenancePlans, driverClosings, fixedRows] = await Promise.all([
            db.getAll('trucks'), db.getAll('fuelings'), db.getAll('freights'), db.getAll('fines'),
            db.getAll('truckExpenses'), db.getAll('maintenancePlans'), db.getAll('driverClosings'),
            supabase.from('settings').select('key, value').like('key', 'truckFixedExpenses_%').then(r => r.data || [])
        ]);
        const { mes, ano } = Utils.getCurrentMonth();

        const fixedByKey = Object.fromEntries(fixedRows.map(r => [r.key, r.value]));
        const fixedExpensesMap = {};
        for (const t of trucks) {
            const fe = fixedByKey[`truckFixedExpenses_${t.id}`] || [];
            fixedExpensesMap[t.id] = fe.reduce((s, e) => s + (e.valor || 0), 0);
        }
        this._allData = { trucks, fuelings, freights, fines, truckExpenses, maintenancePlans, fixedExpensesMap, driverClosings };

        if (App.currentPage !== 'dashboard') return; // trocou de tela enquanto carregava: não desenhar por cima
        document.getElementById('page-content').innerHTML = `
            <div class="page-header">
                <div class="page-header-row">
                    <div>
                        <h1 class="page-title">Dashboard</h1>
                        <p class="page-subtitle">Vis\u00e3o geral da frota</p>
                    </div>
                </div>
            </div>
            <div class="page-body">
                <div class="filter-bar" style="margin-bottom:16px">
                    <div class="form-group"><label class="form-label">Placa</label><select class="form-control" id="dash-truck" onchange="Pages.dashboard.applyDashboardFilter()"><option value="">Todas</option>${trucks.map(t => '<option value="' + t.id + '">' + t.placa + '</option>').join('')}</select></div>
                    <div class="form-group"><label class="form-label">M\u00eas</label><select class="form-control" id="dash-mes" onchange="Pages.dashboard.applyDashboardFilter()">${Array.from({ length: 12 }, (_, i) => '<option value="' + (i + 1) + '"' + (i + 1 === mes ? ' selected' : '') + '>' + Utils.getMonthName(i + 1) + '</option>').join('')}</select></div>
                    <div class="form-group"><label class="form-label">Ano</label><input type="number" class="form-control" id="dash-ano" value="${ano}" style="width:100px" onchange="Pages.dashboard.applyDashboardFilter()"></div>
                </div>
                <div id="dash-qbox"></div>
                <div id="dash-nfe"></div>
                <div id="dash-alerts"></div>
                <div id="dash-content"></div>
            </div>`;

        this.applyDashboardFilter();
        this.renderNfeNotice();
        this.renderQboxReminder();
    },

    // Lembrete de fim de mês (dia 25 até dia 5): pedir pro Claude revisar as despesas que a QBOX
    // descontou no detalhado do mês anterior (pasta "Resumos - Detalhado" no Drive). "Já revisei" esconde até o próximo ciclo.
    qboxRefMonth(hoje = new Date()) {
        const d = hoje.getDate();
        if (d > 5 && d < 25) return null;
        const inicioCiclo = d >= 25 ? new Date(hoje.getFullYear(), hoje.getMonth(), 1) : new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
        const ref = new Date(inicioCiclo.getFullYear(), inicioCiclo.getMonth() - 1, 1);
        return { key: `lembreteQbox_${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}`, nome: Utils.getMonthName(ref.getMonth() + 1).toLowerCase(), ano: ref.getFullYear() };
    },

    async renderQboxReminder() {
        const el = document.getElementById('dash-qbox');
        if (!el || App.userRole !== 'admin') return;
        const ref = this.qboxRefMonth();
        if (!ref || await db.getSetting(ref.key)) { el.innerHTML = ''; return; }
        el.innerHTML = `
            <div class="card mb-3" style="border:1px solid var(--accent-warning); background:rgba(245, 158, 11, 0.06)">
                <div class="card-body" style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap">
                    <div><strong style="color:var(--accent-warning)">📋 Revisar as despesas da QBOX de ${ref.nome}/${ref.ano}</strong>
                        <div class="text-muted" style="font-size:.85rem">Pede pro Claude: "revisa o detalhado de ${ref.nome} da QBOX no Drive e vê as despesas que faltam lançar" (manutenção, pedágio, licenciamento, seguros, multas).</div></div>
                    <button class="btn btn-secondary btn-sm" onclick="Pages.dashboard.doneQboxReminder('${ref.key}')">✅ Já revisei</button>
                </div>
            </div>`;
    },

    async doneQboxReminder(key) {
        await db.setSetting(key, { feitoEm: Utils.isoDate() });
        document.getElementById('dash-qbox').innerHTML = '';
    },

    // Aviso de NF-e que chegaram por e-mail e ainda não foram conferidas (só admin).
    async renderNfeNotice() {
        if (App.userRole !== 'admin') return;
        const contar = cat => supabase.from('nfe_inbox').select('id', { count: 'exact', head: true }).eq('categoria', cat).eq('status', 'pendente');
        const extras = supabase.from('nfe_inbox').select('id', { count: 'exact', head: true }).eq('categoria', 'combustivel').eq('extraStatus', 'pendente');
        const [comb, desp, ext] = await Promise.all([contar('combustivel'), contar('despesa'), extras]);
        const el = document.getElementById('dash-nfe');
        if (!el) return;
        const aviso = (n, texto, sub, page, botao) => !n ? '' : `
            <div class="card mb-3" style="border:1px solid var(--accent-info); background:rgba(59, 130, 246, 0.05)">
                <div class="card-body" style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap">
                    <div><strong style="color:var(--accent-info)">🧾 ${n} nota${n > 1 ? 's' : ''} de ${texto} para conferir</strong>
                        <div class="text-muted" style="font-size:.85rem">${sub}</div></div>
                    <button class="btn btn-primary btn-sm" onclick="App.navigate('${page}')">${botao}</button>
                </div>
            </div>`;
        el.innerHTML = aviso(comb.error ? 0 : comb.count, 'abastecimento', 'Chegaram por e-mail do posto e ainda não foram aprovadas nem ignoradas.', 'nfe', 'Conferir notas')
            + aviso((desp.error ? 0 : desp.count) + (ext.error ? 0 : ext.count), 'despesa (pneu, peças, oficina, loja do posto)', 'Chegaram por e-mail dos fornecedores e ainda não foram lançadas nem ignoradas.', 'nfe-despesas', 'Conferir despesas');
    },

    applyDashboardFilter() {
        const { trucks, fuelings, freights, fines, truckExpenses, maintenancePlans, fixedExpensesMap, driverClosings } = this._allData;
        const truckId = document.getElementById('dash-truck').value;
        const mes = parseInt(document.getElementById('dash-mes').value);
        const ano = parseInt(document.getElementById('dash-ano').value);

        let fFuel = fuelings;
        let fFreight = freights;
        let fFines = fines;
        let fExpenses = truckExpenses || [];

        if (truckId) {
            const tid = parseInt(truckId);
            fFuel = fFuel.filter(f => f.truckId === tid);
            fFreight = fFreight.filter(f => f.truckId === tid);
            fFines = fFines.filter(f => f.truckId === tid);
            fExpenses = fExpenses.filter(f => f.truckId === tid);
        }

        // Render Global Alerts
        this.renderGlobalAlerts(trucks, maintenancePlans || [], truckId);

        const filteredTrucks = truckId ? trucks.filter(t => t.id === parseInt(truckId)) : trucks;
        const totalFixedMonth = (fixedExpensesMap ? filteredTrucks.reduce((s, t) => s + (fixedExpensesMap[t.id] || 0), 0) : 0);
        const fClosings = (driverClosings || []).filter(dc => !truckId || dc.truckId === parseInt(truckId));
        this._filtered = { fFuel, fFreight, fFines, fExpenses, fClosings, totalFixedMonth };

        const tot = this.monthTotals(mes, ano);
        const totalFreightMonth = tot.fretes;
        const totalFuelMonth = tot.combustivel;
        const saldo = tot.fretes - tot.despesas;
        const truckLabel = truckId ? trucks.find(t => t.id === parseInt(truckId))?.placa || '' : 'Toda a frota';

        document.getElementById('dash-content').innerHTML = `
                <div class="stats-grid animate-in">
                    <div class="stat-card" style="--stat-accent: var(--gradient-primary)">
                        <div class="stat-icon">\ud83d\ude9b</div>
                        <div class="stat-value">${truckId ? truckLabel : trucks.length}</div>
                        <div class="stat-label">${truckId ? 'Placa Selecionada' : 'Caminh\u00f5es Cadastrados'}</div>
                    </div>
                    <div class="stat-card" style="--stat-accent: var(--gradient-success)">
                        <div class="stat-icon">\ud83d\udcb0</div>
                        <div class="stat-value">${Utils.formatCurrency(totalFreightMonth)}</div>
                        <div class="stat-label">Receita de Fretes (${Utils.getMonthName(mes).substring(0, 3)})</div>
                    </div>
                    <div class="stat-card" style="--stat-accent: var(--gradient-danger)">
                        <div class="stat-icon">\u26fd</div>
                        <div class="stat-value">${Utils.formatCurrency(totalFuelMonth)}</div>
                        <div class="stat-label">Abastecimentos (${Utils.getMonthName(mes).substring(0, 3)})</div>
                    </div>
                    <div class="stat-card" style="--stat-accent: ${saldo >= 0 ? 'var(--gradient-success)' : 'var(--gradient-danger)'}">
                        <div class="stat-icon">${saldo >= 0 ? '\ud83d\udcc8' : '\ud83d\udcc9'}</div>
                        <div class="stat-value ${saldo >= 0 ? 'text-success' : 'text-danger'}">${Utils.formatCurrency(saldo)}</div>
                        <div class="stat-label">Saldo ${Utils.getMonthName(mes).substring(0, 3)}/${ano}</div>
                    </div>
                </div>
                <div class="charts-grid">
                    <div class="card"><div class="card-header"><h3>Receita vs Despesas (6 meses)</h3></div><div class="card-body chart-container"><canvas id="chart-revenue"></canvas></div></div>
                    <div class="card"><div class="card-header"><h3>Distribui\u00e7\u00e3o de Gastos</h3></div><div class="card-body chart-container"><canvas id="chart-expenses"></canvas></div></div>
                </div>
                <div class="charts-grid">
                    <div class="card"><div class="card-header"><h3>Top Caminh\u00f5es por Frete</h3></div><div class="card-body chart-container"><canvas id="chart-top-trucks"></canvas></div></div>
                    <div class="card"><div class="card-header"><h3>Multas Pendentes</h3></div><div class="card-body">${this.renderFinesList(fFines, trucks)}</div></div>
                </div>`;

        this.drawCharts(trucks, mes, ano);
    },

    // Totais de um mês com o filtro de placa atual. Mesma conta para os cards, as barras e a rosca.
    // Salário: fechamento de motorista entra no mês de referência do período (01/10–05/11 → outubro).
    // Despesas fixas: valor mensal do cadastro atual de cada caminhão.
    monthTotals(mes, ano) {
        const { fFuel, fFreight, fFines, fExpenses, fClosings, totalFixedMonth } = this._filtered;
        const sum = (arr, field) => arr.reduce((s, x) => s + (Number(x[field]) || 0), 0);
        const inM = arr => arr.filter(x => Utils.inMonth(x.data, mes, ano));
        const expMonth = inM(fExpenses);
        const porTipo = {};
        expMonth.forEach(e => { const tipo = e.tipo || 'Outros'; porTipo[tipo] = (porTipo[tipo] || 0) + (Number(e.valor) || 0); });
        const salarios = fClosings.filter(dc => {
            const r = Utils.refMonth(dc.dataInicio, dc.dataFim);
            return r && r.mes === mes && r.ano === ano;
        });
        const t = {
            fretes: sum(inM(fFreight), 'valorFrete') - sum(inM(fFreight), 'desconto'), // líquido (desconto MIRO), igual ao fechamento
            combustivel: sum(inM(fFuel), 'valorTotal'),
            multas: sum(inM(fFines).filter(f => f.status === 'nao_cobrar'), 'valor'), // cobradas do motorista não são custo
            despesasPorTipo: porTipo,
            despesasCaminhao: sum(expMonth, 'valor'),
            fixas: totalFixedMonth,
            salarios: sum(salarios, 'totalSemVales')
        };
        t.despesas = t.combustivel + t.multas + t.despesasCaminhao + t.fixas + t.salarios;
        return t;
    },

    renderGlobalAlerts(trucks, plans, selectedTruckId) {
        if (App.userRole === 'motorista') return; // Hide from drivers

        let targetPlans = plans;
        if (selectedTruckId) targetPlans = targetPlans.filter(p => p.truckId === parseInt(selectedTruckId));

        const alerts = [];
        targetPlans.forEach(p => {
            const truck = trucks.find(t => t.id === p.truckId);
            if (!truck) return;
            const truckKm = truck.kmAtual || 0;
            const nextKm = p.lastKm + p.kmInterval;
            const diff = nextKm - truckKm;
            const progress = ((truckKm - p.lastKm) / p.kmInterval) * 100;

            if (progress >= 90) {
                alerts.push({
                    placa: truck.placa,
                    truckId: truck.id,
                    item: p.item,
                    type: progress >= 100 ? 'danger' : 'warning',
                    msg: progress >= 100 ? `Vencida há ${Math.abs(diff)} KM` : `Faltam ${diff} KM`
                });
            }
        });

        const alertsContainer = document.getElementById('dash-alerts');
        if (alerts.length === 0) {
            alertsContainer.innerHTML = '';
            return;
        }

        alertsContainer.innerHTML = `
            <div class="card mb-3" style="border:1px solid var(--accent-warning); background:rgba(245, 158, 11, 0.05)">
                <div class="card-header"><h3 style="color:var(--accent-warning)">⚠️ Alertas de Manutenção Preventiva</h3></div>
                <div class="card-body">
                    <div style="display:flex; flex-direction:column; gap:8px;">
                        ${alerts.map(a => `
                            <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; background:var(--bg-card); border-left:4px solid var(--accent-${a.type}); border-radius:4px;">
                                <div><strong style="font-family:monospace; margin-right:8px">${a.placa}</strong> ${a.item}</div>
                                <div style="display:flex; align-items:center; gap:12px;">
                                    <span style="color:var(--accent-${a.type}); font-size:0.9rem; font-weight:600">${a.msg}</span>
                                    <button class="btn btn-sm btn-secondary" onclick="App.navigate('truck-detail', ${a.truckId})">Ver Caminhão</button>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            </div>`;
    },

    renderFinesList(fines, trucks) {
        const pending = fines.filter(f => (f.status || 'pendente') === 'pendente').sort((a, b) => (b.data || '').localeCompare(a.data || '')).slice(0, 5);
        if (pending.length === 0) return '<div class="empty-state"><div class="empty-icon">✅</div><h3>Nenhuma multa pendente</h3></div>';
        return `<div style="display:flex;flex-direction:column;gap:10px">${pending.map(f => {
            const truck = trucks.find(t => t.id === f.truckId);
            return `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:var(--bg-input);border-radius:var(--radius-md)">
                <div><span class="font-mono font-bold">${truck?.placa || '—'}</span> <span class="text-muted" style="margin-left:8px">${Utils.formatDate(f.data)}</span><br><small class="text-muted">${Utils.esc(f.descricao) || ''}</small></div>
                <span class="text-danger font-bold">${Utils.formatCurrency(f.valor)}</span>
            </div>`;
        }).join('')}</div>`;
    },

    drawCharts(trucks, baseMes, baseAno) {
        const { fFreight: freights } = this._filtered;
        // Receita vs Despesas — 6 meses até o mês escolhido; despesas = tudo que entra no saldo
        const refDate = new Date(baseAno, baseMes - 1, 1);
        const months = [];
        for (let i = 5; i >= 0; i--) {
            const d = new Date(refDate.getFullYear(), refDate.getMonth() - i, 1);
            const m = d.getMonth() + 1, y = d.getFullYear();
            const t = this.monthTotals(m, y);
            // Mês sem movimento nenhum não ganha despesa fixa (antes do sistema começar a ser usado)
            const semMovimento = !t.fretes && !t.combustivel && !t.despesasCaminhao && !t.multas && !t.salarios;
            months.push({
                label: Utils.getMonthName(m).substring(0, 3),
                values: [t.fretes, semMovimento ? 0 : t.despesas]
            });
        }
        ChartEngine.drawBarChart('chart-revenue', months, { legend: ['Fretes', 'Despesas (todas)'], colors: ['#10b981', '#ef4444'] });

        // Distribuição de gastos do mês escolhido
        const tot = this.monthTotals(baseMes, baseAno);
        const expSlices = Object.entries(tot.despesasPorTipo).map(([tipo, val]) => ({ label: tipo, value: val }));

        const donutData = [
            { label: 'Combust\u00edvel', value: tot.combustivel },
            { label: 'Multas', value: tot.multas },
            ...expSlices,
            { label: 'Desp. Fixas', value: tot.fixas },
            { label: 'Sal. Motoristas', value: tot.salarios }
        ].filter(d => d.value > 0);
        const totalGastos = donutData.reduce((s, d) => s + d.value, 0);
        const donutColors = ['#f59e0b', '#ef4444', '#8b5cf6', '#3b82f6', '#06b6d4', '#84cc16', '#ec4899', '#14b8a6'];
        ChartEngine.drawDonutChart('chart-expenses', donutData, { donut: true, centerText: Utils.formatCurrency(totalGastos), centerSubtext: 'Total Gastos', colors: donutColors });

        // Top trucks by freight — filtered by selected month
        const freightMonth = freights.filter(f => Utils.inMonth(f.data, baseMes, baseAno));
        const truckFreight = {};
        freightMonth.forEach(f => { truckFreight[f.truckId] = (truckFreight[f.truckId] || 0) + (f.valorFrete || 0) - (f.desconto || 0); });
        const topTrucks = Object.entries(truckFreight).map(([tid, val]) => {
            const t = trucks.find(tt => tt.id === parseInt(tid));
            return { label: t?.placa || tid, value: val };
        }).sort((a, b) => b.value - a.value).slice(0, 6);
        ChartEngine.drawBarChart('chart-top-trucks', topTrucks, { colors: ['#6366f1'] });
    }
};

// ===== TRUCKS =====
Pages.trucks = {
    // Motorista do caminhão = usuário(s) motorista ativo(s) vinculado(s) em Usuários (app_users.truckId).
    // Não usa mais o texto livre trucks.motorista, pra não precisar cadastrar em dois lugares.
    async driverNames() {
        const users = await db.getAll('users');
        const map = {};
        users.filter(u => u.role === 'motorista' && u.ativo !== false && u.truckId).forEach(u => {
            (map[u.truckId] = map[u.truckId] || []).push(u.nome);
        });
        return map;
    },

    async render() {
        const [trucks, drivers, fuelings, freights] = await Promise.all([
            db.getAll('trucks'), this.driverNames(), db.getAll('fuelings'), db.getAll('freights')]);

        if (App.currentPage !== 'trucks') return; // trocou de tela enquanto carregava: não desenhar por cima
        document.getElementById('page-content').innerHTML = `
            <div class="page-header">
                <div class="page-header-row">
                    <div><h1 class="page-title">Caminhões</h1><p class="page-subtitle">${trucks.length} veículos cadastrados</p></div>
                    <button class="btn btn-primary" onclick="Pages.trucks.showForm()">＋ Novo Caminhão</button>
                </div>
            </div>
            <div class="page-body">
                ${trucks.length === 0 ? '<div class="empty-state"><div class="empty-icon">🚛</div><h3>Nenhum caminhão cadastrado</h3><p>Adicione seu primeiro caminhão para começar.</p><button class="btn btn-primary btn-lg" onclick="Pages.trucks.showForm()">＋ Adicionar Caminhão</button></div>' :
                `<div class="trucks-grid animate-in">${trucks.map(t => {
                    const tFuel = fuelings.filter(f => f.truckId === t.id);
                    const tFreight = freights.filter(f => f.truckId === t.id);
                    const totalFuel = tFuel.reduce((s, f) => s + (f.valorTotal || 0), 0);
                    const totalFreight = tFreight.reduce((s, f) => s + (f.valorFrete || 0) - (f.desconto || 0), 0);
                    return `<div class="truck-card" onclick="App.navigate('truck-detail',${t.id})">
                        <div style="display:flex;justify-content:space-between;align-items:start">
                            <div><div class="truck-placa">${t.placa}</div><div class="truck-info">${Utils.esc(t.modelo) || ''} ${t.ano || ''} — ${(drivers[t.id] || []).join(', ') || 'Sem motorista'}</div></div>
                            <span class="badge ${t.status === 'ativo' ? 'badge-success' : 'badge-warning'}">${t.status || 'ativo'}</span>
                        </div>
                        <div class="truck-stats">
                            <div class="truck-stat"><div class="label">Combustível</div><div class="value text-danger">${Utils.formatCurrency(totalFuel)}</div></div>
                            <div class="truck-stat"><div class="label">Fretes</div><div class="value text-success">${Utils.formatCurrency(totalFreight)}</div></div>
                        </div>
                        <div class="truck-actions">
                            <button class="btn btn-sm btn-secondary flex-1" onclick="event.stopPropagation();Pages.trucks.showForm(${t.id})">✏️ Editar</button>
                            <button class="btn btn-sm btn-danger" onclick="event.stopPropagation();Pages.trucks.remove(${t.id})" title="Excluir">🗑️</button>
                        </div>
                    </div>`;
                }).join('')}</div>`}
            </div>`;
    },

    showForm(id) {
        let truck = null;
        const doShow = async () => {
            if (id) truck = await db.getById('trucks', id);
            const motoristas = id ? ((await this.driverNames())[id] || []).join(', ') : '';
            const modal = document.getElementById('modal-overlay');
            modal.querySelector('.modal-header h2').textContent = id ? 'Editar Caminhão' : 'Novo Caminhão';
            modal.querySelector('.modal-body').innerHTML = `
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Placa *</label><input type="text" class="form-control" id="f-placa" value="${truck?.placa || ''}" placeholder="ABC-1234" maxlength="8" style="text-transform:uppercase"></div>
                    <div class="form-group"><label class="form-label">Modelo</label><input type="text" class="form-control" id="f-modelo" value="${Utils.esc(truck?.modelo) || ''}" placeholder="Scania R450"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Ano</label><input type="number" class="form-control" id="f-ano" value="${truck?.ano || ''}" placeholder="2023"></div>
                    <div class="form-group"><label class="form-label">Motorista</label><input type="text" class="form-control" value="${motoristas}" placeholder="Nenhum motorista vinculado" disabled><small class="text-muted" style="font-size:0.72rem">Vem do cadastro de Usuários (veículo vinculado)</small></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label class="form-label">Status</label><select class="form-control" id="f-status"><option value="ativo" ${truck?.status === 'ativo' ? 'selected' : ''}>Ativo</option><option value="inativo" ${truck?.status === 'inativo' ? 'selected' : ''}>Inativo</option><option value="manutencao" ${truck?.status === 'manutencao' ? 'selected' : ''}>Em Manutenção</option></select></div>
                    <div class="form-group"><label class="form-label">Obrímetro (KM Atual) 🛠️</label><input type="number" class="form-control" id="f-kmAtual" value="${truck?.kmAtual || 0}" placeholder="250000"></div>
                </div>
                <div style="margin-top:12px;padding:12px;background:var(--bg-primary);border-radius:var(--radius-md)">
                    <h4 style="font-size:0.85rem;color:var(--accent-primary);margin-bottom:8px">💰 Valores R$/KM desta placa (opcional)</h4>
                    <p class="text-muted" style="font-size:0.72rem;margin-bottom:8px">Deixe em branco para usar o valor padrão do sistema (Configurações).</p>
                    <div class="form-row">
                        <div class="form-group"><label class="form-label">R$/KM Carregado 🟢</label><input type="number" step="0.01" class="form-control" id="f-kmCarregado" value="${truck?.kmCarregado ?? ''}" placeholder="Padrão do sistema"></div>
                        <div class="form-group"><label class="form-label">R$/KM Vazio 🟡</label><input type="number" step="0.01" class="form-control" id="f-kmVazio" value="${truck?.kmVazio ?? ''}" placeholder="Padrão do sistema"></div>
                    </div>
                </div>`;
            modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.trucks.save(${id || 'null'})">Salvar</button>`;
            App.openModal();
        };
        doShow();
    },

    async save(id) {
        const placa = document.getElementById('f-placa').value.trim().toUpperCase();
        if (!placa) { Utils.showToast('Informe a placa', 'warning'); return; }
        const data = {
            placa,
            modelo: document.getElementById('f-modelo').value.trim(),
            ano: parseInt(document.getElementById('f-ano').value) || null,
            status: document.getElementById('f-status').value,
            kmAtual: parseInt(document.getElementById('f-kmAtual').value) || 0,
            kmCarregado: document.getElementById('f-kmCarregado').value !== '' ? parseFloat(document.getElementById('f-kmCarregado').value) : null,
            kmVazio: document.getElementById('f-kmVazio').value !== '' ? parseFloat(document.getElementById('f-kmVazio').value) : null
        };
        try {
            if (id) { data.id = id; await db.update('trucks', data); Utils.showToast('Caminhão atualizado!', 'success'); }
            else { await db.add('trucks', data); Utils.showToast('Caminhão cadastrado!', 'success'); }
            App.closeModal();
            this.render();
        } catch (e) { console.error('Truck save error:', e); Utils.showToast('Erro ao salvar: ' + (e.message || 'placa já cadastrada?'), 'error'); }
    },

    async remove(id) {
        if (!confirm('Excluir este caminhão? Os dados vinculados serão mantidos.')) return;
        await db.delete('trucks', id);
        Utils.showToast('Caminhão excluído', 'success');
        this.render();
    }
};
