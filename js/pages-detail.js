// ===== TRUCK DETAIL PAGE =====
// ===== TRUCK DETAIL PAGE =====
Pages.truckDetail = {
    truckId: null,
    async render(id) {
        this.truckId = id;
        // Tudo em paralelo (antes eram 9 consultas em fila)
        const [truck, drivers, fuelings, freights, fines, expenses, maintenance, tires, fixedExpenses] = await Promise.all([
            db.getById('trucks', id), Pages.trucks.driverNames(),
            db.getFuelingsByTruck(id), db.getFreightsByTruck(id), db.getFinesByTruck(id),
            db.getByIndex('truckExpenses', 'truckId', id), db.getByIndex('maintenancePlans', 'truckId', id),
            db.getByIndex('tires', 'truckId', id), db.getTruckFixedExpenses(id)
        ]);
        if (!truck) { App.navigate('trucks'); return; }
        const motorista = (drivers[id] || []).join(', ');

        this._truckData = { truck, fuelings, freights, fines, expenses, maintenance, tires, fixedExpenses };

        const { mes, ano } = Utils.getCurrentMonth();

        if (App.currentPage !== 'truck-detail') return; // trocou de tela enquanto carregava: não desenhar por cima
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row">
                <div><button class="btn btn-secondary btn-sm" onclick="App.navigate('trucks')" style="margin-bottom:8px">\u2190 Voltar</button><h1 class="page-title">${truck.placa}</h1><p class="page-subtitle">${Utils.esc(truck.modelo) || ''} ${truck.ano || ''} \u2014 ${motorista || 'Sem motorista'}</p></div>
            </div></div>
            <div class="page-body">
                <div class="filter-bar" style="margin-bottom:16px">
                    <div class="form-group"><label class="form-label">M\u00eas</label><select class="form-control" id="truck-filter-mes" onchange="Pages.truckDetail.applyTruckFilter()"><option value="">Todos</option>${Array.from({ length: 12 }, (_, i) => '<option value="' + (i + 1) + '"' + (i + 1 === mes ? ' selected' : '') + '>' + Utils.getMonthName(i + 1) + '</option>').join('')}</select></div>
                    <div class="form-group"><label class="form-label">Ano</label><input type="number" class="form-control" id="truck-filter-ano" value="${ano}" style="width:100px" onchange="Pages.truckDetail.applyTruckFilter()"></div>
                    <button class="btn btn-secondary btn-sm" onclick="document.getElementById('truck-filter-mes').value='';Pages.truckDetail.applyTruckFilter()" style="margin-top:16px">Mostrar Tudo</button>
                </div>
                <div id="truck-detail-content"></div>
            </div>`;

        this.applyTruckFilter();
    },

    applyTruckFilter() {
        const { truck, fuelings, freights, fines, expenses } = this._truckData;
        const mesVal = document.getElementById('truck-filter-mes').value;
        const ano = parseInt(document.getElementById('truck-filter-ano').value);

        let fFuel = fuelings, fFreight = freights, fFines = fines, fExpenses = expenses;

        if (mesVal) {
            const mes = parseInt(mesVal);
            const filterByMonth = (arr) => arr.filter(f => Utils.inMonth(f.data, mes, ano));
            fFuel = filterByMonth(fFuel);
            fFreight = filterByMonth(fFreight);
            fFines = filterByMonth(fFines);
            fExpenses = filterByMonth(fExpenses);
        }

        const totalFuel = fFuel.reduce((s, f) => s + (f.valorTotal || 0), 0);
        const totalFreight = fFreight.reduce((s, f) => s + (f.valorFrete || 0) - (f.desconto || 0), 0);
        const totalFines = fFines.filter(f => f.status === 'nao_cobrar').reduce((s, f) => s + (f.valor || 0), 0); // só as que a empresa paga
        const totalExpenses = fExpenses.reduce((s, f) => s + (f.valor || 0), 0);
        const totalLitros = fFuel.reduce((s, f) => s + (f.litros || 0), 0);
        const saldoGeral = totalFreight - totalFuel - totalFines - totalExpenses;
        const totalFixed = (this._truckData.fixedExpenses || []).reduce((s, f) => s + (f.valor || 0), 0);

        document.getElementById('truck-detail-content').innerHTML = `
                <div class="stats-grid animate-in">
                    <div class="stat-card" style="--stat-accent:var(--gradient-danger)"><div class="stat-icon">\u26fd</div><div class="stat-value">${Utils.formatCurrency(totalFuel)}</div><div class="stat-label">${fFuel.length} abastecimentos \u2014 ${Utils.formatNumber(totalLitros, 1)}L</div></div>
                    <div class="stat-card" style="--stat-accent:var(--gradient-success)"><div class="stat-icon">\ud83d\udce6</div><div class="stat-value">${Utils.formatCurrency(totalFreight)}</div><div class="stat-label">${fFreight.length} fretes realizados</div></div>
                    <div class="stat-card" style="--stat-accent:var(--gradient-warning)"><div class="stat-icon">\ud83d\udcb8</div><div class="stat-value">${Utils.formatCurrency(totalFines + totalExpenses + totalFixed)}</div><div class="stat-label">${fFines.length} multas, ${fExpenses.length} despesas${totalFixed > 0 ? ', fixas: ' + Utils.formatCurrency(totalFixed) : ''}</div></div>
                    <div class="stat-card" style="--stat-accent:${(saldoGeral - totalFixed) >= 0 ? 'var(--gradient-success)' : 'var(--gradient-danger)'}"><div class="stat-icon">\ud83d\udcb2</div><div class="stat-value ${(saldoGeral - totalFixed) >= 0 ? 'text-success' : 'text-danger'}">${Utils.formatCurrency(saldoGeral - totalFixed)}</div><div class="stat-label">Saldo Geral</div></div>
                </div>
                <div class="tabs">
                    <button class="tab-btn active" onclick="Pages.truckDetail.showTab('fuel',this)">\u26fd Abast.</button>
                    ${App.userRole !== 'motorista' ? `
                    <button class="tab-btn" onclick="Pages.truckDetail.showTab('maintenance',this)">🔧 Manutenções</button>
                    <button class="tab-btn" onclick="Pages.truckDetail.showTab('tires',this)">🛞 Pneus</button>
                    ` : ''}
                    <button class="tab-btn" onclick="Pages.truckDetail.showTab('freight',this)">\ud83d\udce6 Fretes</button>
                    <button class="tab-btn" onclick="Pages.truckDetail.showTab('expenses',this)">\ud83d\udcb8 Despesas</button>
                    <button class="tab-btn" onclick="Pages.truckDetail.showTab('fixed',this)">\ud83d\udccc Fixas</button>
                    <button class="tab-btn" onclick="Pages.truckDetail.showTab('fines',this)">\ud83d\udea8 Multas</button>
                    <button class="tab-btn" onclick="Pages.truckDetail.showTab('closing',this)">\ud83d\udcca Fechamento</button>
                </div>
                <div id="tab-fuel" class="tab-content active">${this.renderFuelTab(fFuel)}</div>
                ${App.userRole !== 'motorista' ? `
                <div id="tab-maintenance" class="tab-content">${this.renderMaintenanceTab(this._truckData.maintenance, truck)}</div>
                <div id="tab-tires" class="tab-content">${this.renderTiresTab(this._truckData.tires)}</div>
                ` : ''}
                <div id="tab-freight" class="tab-content">${this.renderFreightTab(fFreight)}</div>
                <div id="tab-expenses" class="tab-content">${this.renderExpensesTab(fExpenses)}</div>
                <div id="tab-fixed" class="tab-content">${this.renderFixedExpensesTab()}</div>
                <div id="tab-fines" class="tab-content">${this.renderFinesTab(fFines)}</div>
                <div id="tab-closing" class="tab-content">${this.renderClosingTab()}</div>`;
    },

    showTab(tab, btn) {
        document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.getElementById('tab-' + tab).classList.add('active');
        btn.classList.add('active');
    },

    renderFuelTab(fuelings) {
        return `<div class="d-flex justify-between align-center mb-2"><h3>Abastecimentos</h3><button class="btn btn-primary btn-sm" onclick="Pages.fuelings.showForm(null,${this.truckId})">＋ Novo</button></div>
        ${fuelings.length === 0 ? '<div class="empty-state"><div class="empty-icon">⛽</div><h3>Nenhum abastecimento</h3></div>' :
                `<div class="table-container"><table class="data-table"><thead><tr><th>Data</th><th>Posto</th><th>Litros</th><th>R$/L</th><th>KM</th><th>Total</th><th>Tipo</th><th></th></tr></thead><tbody>${fuelings.sort((a, b) => Utils.fuelCompare(b, a)).map(f => `<tr>
                <td>${Utils.formatDate(f.data)}</td><td>${Utils.esc(f.posto) || '—'}</td><td>${Utils.formatNumber(f.litros, 2)}</td><td>${Utils.formatCurrency(f.valorLitro)}</td>
                <td>${Utils.formatNumber(f.km)}</td><td class="font-bold">${Utils.formatCurrency(f.valorTotal)}</td><td><span class="badge badge-info">${f.tipoComb || 'Diesel'}</span></td>
                <td><button class="btn btn-icon btn-secondary btn-sm" onclick="Pages.fuelings.showForm(${f.id},${f.truckId})">✏️</button> <button class="btn btn-icon btn-sm" style="color:var(--accent-danger)" onclick="Pages.fuelings.remove(${f.id})">🗑️</button></td>
            </tr>`).join('')}</tbody></table></div>`}`;
    },

    renderFreightTab(freights) {
        return `<div class="d-flex justify-between align-center mb-2"><h3>Fretes</h3><button class="btn btn-primary btn-sm" onclick="Pages.freights.showForm(null,${this.truckId})">＋ Novo</button></div>
        ${freights.length === 0 ? '<div class="empty-state"><div class="empty-icon">📦</div><h3>Nenhum frete</h3></div>' :
                `<div class="table-container"><table class="data-table"><thead><tr><th>Data</th><th>Origem</th><th>Destino</th><th>KM</th><th>Tipo</th><th>Valor Frete</th><th>Cliente</th><th></th></tr></thead><tbody>${freights.sort((a, b) => b.data?.localeCompare(a.data)).map(f => `<tr>
                <td>${Utils.formatDate(f.data)}</td><td>${Utils.esc(f.origem) || '—'}</td><td>${Utils.esc(f.destino) || '—'}</td><td>${Utils.formatNumber(f.km)}</td>
                <td><span class="badge ${f.tipo === 'carregado' ? 'badge-success' : 'badge-warning'}">${Utils.esc(f.tipo) || '—'}</span></td>
                <td class="font-bold">${Utils.formatCurrency(f.valorFrete)}</td><td>${Utils.esc(f.cliente) || '—'}</td>
                <td><button class="btn btn-icon btn-secondary btn-sm" onclick="Pages.freights.showForm(${f.id},${f.truckId})">✏️</button> <button class="btn btn-icon btn-sm" style="color:var(--accent-danger)" onclick="Pages.freights.remove(${f.id})">🗑️</button></td>
            </tr>`).join('')}</tbody></table></div>`}`;
    },

    renderExpensesTab(expenses) {
        return `<div class="d-flex justify-between align-center mb-2"><h3>Despesas da Frota</h3><button class="btn btn-primary btn-sm" onclick="Pages.truckExpenses.showForm(null,${this.truckId})">＋ Nova</button></div>
        ${expenses.length === 0 ? '<div class="empty-state"><div class="empty-icon">💸</div><h3>Nenhuma despesa</h3></div>' :
                `<div class="table-container"><table class="data-table"><thead><tr><th>Data</th><th>Tipo</th><th>Fornecedor</th><th>Descrição</th><th>Valor</th><th></th></tr></thead><tbody>${expenses.sort((a, b) => b.data?.localeCompare(a.data)).map(e => `<tr>
                <td>${Utils.formatDate(e.data)}</td>
                <td><span class="badge badge-secondary">${Utils.esc(e.tipo)}</span></td>
                <td>${Utils.esc(e.fornecedor) || '—'}</td>
                <td>${Utils.esc(e.descricao) || '—'}</td>
                <td class="font-bold text-danger">-${Utils.formatCurrency(e.valor)}</td>
                <td><button class="btn btn-icon btn-secondary btn-sm" onclick="Pages.truckExpenses.showForm(${e.id})">✏️</button> <button class="btn btn-icon btn-sm" style="color:var(--accent-danger)" onclick="Pages.truckExpenses.remove(${e.id})">🗑️</button></td>
            </tr>`).join('')}</tbody></table></div>`}`;
    },

    renderFinesTab(fines) {
        return `<div class="d-flex justify-between align-center mb-2"><h3>Multas</h3><button class="btn btn-primary btn-sm" onclick="Pages.fines.showForm(null,${this.truckId})">＋ Nova</button></div>
        ${fines.length === 0 ? '<div class="empty-state"><div class="empty-icon">✅</div><h3>Nenhuma multa</h3></div>' :
                `<div class="table-container"><table class="data-table"><thead><tr><th>Data</th><th>Descrição</th><th>Local</th><th>Valor</th><th>Pontos</th><th>Status</th><th></th></tr></thead><tbody>${fines.sort((a, b) => b.data?.localeCompare(a.data)).map(f => `<tr>
                <td>${Utils.formatDate(f.data)}</td><td>${Utils.esc(f.descricao) || '—'}</td><td>${Utils.esc(f.local) || '—'}</td>
                <td class="font-bold text-danger">${Utils.formatCurrency(f.valor)}</td><td>${f.pontos || '—'}</td>
                <td><span class="badge ${(Pages.fines.STATUS[f.status] || Pages.fines.STATUS.pendente).badge}">${(Pages.fines.STATUS[f.status] || Pages.fines.STATUS.pendente).label}</span></td>
                <td><button class="btn btn-icon btn-secondary btn-sm" onclick="Pages.fines.showForm(${f.id},${f.truckId})">✏️</button> <button class="btn btn-icon btn-sm" style="color:var(--accent-danger)" onclick="Pages.fines.remove(${f.id})">🗑️</button></td>
            </tr>`).join('')}</tbody></table></div>`}`;
    },

    renderMaintenanceTab(plans, truck) {
        const truckKm = truck.kmAtual || 0;
        return `<div class="d-flex justify-between align-center mb-2">
            <h3>Manutenções Preventivas (Base KM)</h3>
            <button class="btn btn-primary btn-sm" onclick="Pages.truckDetail.showMaintenanceForm(null)">＋ Novo Plano</button>
        </div>
        ${(!plans || plans.length === 0) ? '<div class="empty-state"><div class="empty-icon">🔧</div><h3>Nenhum plano cadastrado</h3></div>' :
                `<div class="trucks-grid animate-in" style="margin-top:16px">${plans.map(p => {
                    const nextKm = p.lastKm + p.kmInterval;
                    const diff = nextKm - truckKm;
                    const progress = Math.min(100, Math.max(0, ((truckKm - p.lastKm) / p.kmInterval) * 100));
                    const statusColor = progress > 100 ? 'var(--accent-danger)' : (progress > 90 ? 'var(--accent-warning)' : 'var(--accent-success)');
                    return `<div class="truck-card">
                <div style="display:flex;justify-content:space-between;align-items:start">
                    <h4 style="font-size:1.1rem;margin:0">${p.item}</h4>
                    <span class="badge" style="background:${statusColor};color:#fff">${diff < 0 ? 'Vencido' : 'OK'}</span>
                </div>
                <div class="text-muted" style="font-size:0.8rem;margin:8px 0">Última troca: ${p.lastKm} KM | Trocado a cada ${p.kmInterval} KM</div>
                <div style="width:100%;height:8px;background:var(--bg-input);border-radius:4px;margin-bottom:8px;overflow:hidden">
                    <div style="height:100%;width:${progress}%;background:${statusColor};transition:width 0.3s"></div>
                </div>
                <div style="font-size:0.85rem;font-weight:600;display:flex;justify-content:space-between">
                    <span style="color:${statusColor}">${diff < 0 ? `Passou ${Math.abs(diff)} KM` : `Faltam ${diff} KM`}</span>
                    <span>Trocar em: ${nextKm} KM</span>
                </div>
                <div class="truck-actions" style="margin-top:16px">
                    <button class="btn btn-sm btn-primary flex-1" onclick="Pages.truckDetail.registerMaintenanceSwap(${p.id})">✅ Registrar Troca</button>
                    <button class="btn btn-sm btn-secondary" onclick="Pages.truckDetail.showMaintenanceForm(${p.id})">✏️</button>
                    <button class="btn btn-sm btn-danger" onclick="Pages.truckDetail.deleteMaintenance(${p.id})">🗑️</button>
                </div>
            </div>`;
                }).join('')}</div>`}`;
    },

    renderTiresTab(tires) {
        return `<div class="d-flex justify-between align-center mb-2">
            <h3>Controle de Pneus</h3>
            <span class="text-muted" style="font-size:0.85rem">Clique na posição para gerenciar.</span>
        </div>
        <div style="background:var(--bg-secondary);padding:24px;border-radius:12px;margin-top:16px;display:flex;flex-direction:column;align-items:center;gap:30px">
            
            <!-- Eixo Direcional (1) -->
            <div style="display:flex;justify-content:center;gap:120px;position:relative;width:100%">
                <div style="position:absolute;left:50%;top:0;bottom:-40px;width:12px;background:#334155;transform:translateX(-50%);z-index:1;border-radius:6px"></div>
                <div style="position:absolute;left:50%;top:50%;width:80px;height:6px;background:#334155;transform:translate(-50%,-50%);z-index:0"></div>
                ${this.renderTireSlot(tires, 1, 'LE')}
                ${this.renderTireSlot(tires, 1, 'LD')}
            </div>

            <!-- Eixo Tração (2) -->
            <div style="display:flex;justify-content:center;gap:80px;position:relative;width:100%">
                <div style="position:absolute;left:50%;top:0;bottom:-40px;width:12px;background:#334155;transform:translateX(-50%);z-index:1"></div>
                <!-- Eixo horizontal longo -->
                <div style="position:absolute;left:50%;top:50%;width:160px;height:6px;background:#334155;transform:translate(-50%,-50%);z-index:0"></div>
                
                <div style="display:flex;gap:4px">
                    ${this.renderTireSlot(tires, 2, 'LE')}
                    ${this.renderTireSlot(tires, 2, 'LI')}
                </div>
                <div style="display:flex;gap:4px">
                    ${this.renderTireSlot(tires, 2, 'RI')}
                    ${this.renderTireSlot(tires, 2, 'RD')}
                </div>
            </div>

            <!-- Eixo Truck (3) -->
            <div style="display:flex;justify-content:center;gap:80px;position:relative;width:100%">
                <div style="position:absolute;left:50%;top:0;bottom:0px;width:12px;background:#334155;transform:translateX(-50%);z-index:1;border-radius:0 0 6px 6px"></div>
                <div style="position:absolute;left:50%;top:50%;width:160px;height:6px;background:#334155;transform:translate(-50%,-50%);z-index:0"></div>
                
                <div style="display:flex;gap:4px">
                    ${this.renderTireSlot(tires, 3, 'LE')}
                    ${this.renderTireSlot(tires, 3, 'LI')}
                </div>
                <div style="display:flex;gap:4px">
                    ${this.renderTireSlot(tires, 3, 'RI')}
                    ${this.renderTireSlot(tires, 3, 'RD')}
                </div>
            </div>

        </div>`;
    },

    renderTireSlot(tires, eixo, posicao) {
        const tire = (tires || []).find(t => t.eixo === eixo && t.posicao === posicao);
        const hasTire = !!tire;
        const color = hasTire ? (tire.status === 'Novo' ? 'var(--accent-success)' : 'var(--accent-info)') : 'var(--border-color)';

        return `<div onclick="Pages.truckDetail.showTireForm(${this.truckId}, ${eixo}, '${posicao}', ${tire?.id || 'null'})" style="width:40px;height:80px;background:var(--bg-card);border:2px solid ${color};border-radius:6px;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;position:relative;z-index:2;box-shadow:inset 0 0 10px rgba(0,0,0,0.5)">
            <div style="font-size:0.6rem;color:var(--text-muted);writing-mode:vertical-rl;text-orientation:mixed">${hasTire ? tire.fogo : 'VAZIO'}</div>
        </div>`;
    },

    renderClosingTab() {
        // Default: first day of current month to today
        const today = new Date();
        const firstDay = Utils.isoDate(new Date(today.getFullYear(), today.getMonth(), 1));
        const todayStr = Utils.isoDate(today);
        // Load saved closings async after render
        setTimeout(() => this.renderSavedTruckClosings(), 50);
        return `<div class="d-flex gap-2 align-center mb-2" style="flex-wrap:wrap">
            <div class="form-group"><label class="form-label">De</label><input type="date" class="form-control" id="closing-data-inicio" value="${firstDay}"></div>
            <div class="form-group"><label class="form-label">Até</label><input type="date" class="form-control" id="closing-data-fim" value="${todayStr}"></div>
            <button class="btn btn-primary" onclick="Pages.truckDetail.generateClosing()" style="margin-top:16px">📊 Gerar Fechamento</button>
        </div>
        <div id="closing-result"></div>
        <div id="tc-saved-section" style="display:none;margin-top:24px">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                <h4 style="margin:0;font-size:0.95rem;color:var(--text-secondary)">📁 Fechamentos Salvos</h4>
            </div>
            <div id="tc-saved-closings"></div>
        </div>`;
    },

    async generateClosing() {
        const dataInicio = document.getElementById('closing-data-inicio').value;
        const dataFim = document.getElementById('closing-data-fim').value;
        if (!dataInicio || !dataFim) { Utils.showToast('Informe o período (De e Até)', 'warning'); return; }
        if (dataFim < dataInicio) { Utils.showToast('A data "Até" deve ser maior ou igual à data "De"', 'warning'); return; }
        const closing = await db.generateTruckClosingByDateRange(this.truckId, dataInicio, dataFim);
        this._lastTruckClosing = closing;
        const allFuelings = closing.fuelingsForMedia || closing.fuelings || [];
        const sortedFuelings = Utils.fuelAnchors(allFuelings);

        // Fechamentos de motorista: os que cruzam o período (já marcados os que entram automático)
        // e, recolhidos em "outros", os demais fechamentos dos motoristas cadastrados nesta placa
        const periodClosings = closing.availableDriverClosings || [];
        const periodIds = new Set(periodClosings.map(dc => dc.id));
        const driversOfTruck = (await db.getByIndex('users', 'truckId', this.truckId)).filter(u => u.role === 'motorista');
        const otherClosings = [];
        for (const d of driversOfTruck) {
            (await db.getDriverClosingsByDriver(d.id)).forEach(dc => { if (!periodIds.has(dc.id)) otherClosings.push(dc); });
        }
        otherClosings.sort((a, b) => (b.dataInicio || '').localeCompare(a.dataInicio || ''));
        for (let i = 0; i < otherClosings.length; i++) otherClosings[i] = await db.calcDriverClosingShare(otherClosings[i], this.truckId, closing.dataInicio, closing.dataFim);
        // Em "outros" só os do mesmo mês do período; fechamento de outro mês não faz sentido aqui
        const refMonth = db.refMonthOf(closing.dataInicio, closing.dataFim);
        this._truckRefMonth = refMonth;
        otherClosings.splice(0, otherClosings.length, ...otherClosings.filter(dc => dc._mesRefKey === refMonth));
        this._driverClosingOptions = new Map([...periodClosings, ...otherClosings].map(dc => [String(dc.id), dc]));
        const selectedIds = new Set((closing.driverClosings || []).map(dc => dc.id));

        const driverSelectorHtml = `
            <div id="tc-driver-closing-box" style="margin-bottom:12px;padding:12px;background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:var(--radius-md)">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
                    <span style="font-weight:600;font-size:0.88rem">👤 Custo dos Motoristas</span>
                    <strong id="tc-driver-total">${Utils.formatCurrency(closing.totalSalarioMotorista)}</strong>
                </div>
                <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:8px">Comissão de cada frete feito neste caminhão no período + a parte de cada motorista no salário fixo, prêmios e reembolsos (dividida pelos dias do mês em que ele esteve em cada placa, deduzidos pelas datas dos fretes).</div>
                <div style="display:flex;justify-content:space-between;font-size:0.85rem;padding:4px 0;border-bottom:1px solid var(--border-color);margin-bottom:4px">
                    <span>Comissões dos fretes deste caminhão (${(closing.freightsDetail || []).length})</span>
                    <strong id="tc-driver-comissoes">${Utils.formatCurrency(closing.totalComissoes || 0)}</strong>
                </div>
                <div style="font-size:0.78rem;color:var(--text-secondary);margin:6px 0 2px">Fixo, prêmios e reembolsos — marque os fechamentos de motorista que entram:</div>
                ${periodClosings.length
                    ? periodClosings.map(dc => this._driverClosingRowHtml(dc, selectedIds.has(dc.id))).join('')
                    : '<div style="font-size:0.82rem;color:var(--text-muted);padding:4px 0">Nenhum fechamento de motorista salvo neste período.</div>'}
                ${otherClosings.length ? `
                <details style="margin-top:6px">
                    <summary style="cursor:pointer;font-size:0.8rem;color:var(--text-secondary)">Outros fechamentos dos motoristas desta placa (${otherClosings.length})</summary>
                    <div style="margin-top:4px">${otherClosings.map(dc => this._driverClosingRowHtml(dc, false)).join('')}</div>
                </details>` : ''}
                <div id="tc-driver-warn" style="font-size:0.78rem;color:var(--accent-warning);margin-top:6px">${this._driverClosingsWarning(closing.driverClosings || [])}</div>
            </div>`;

        document.getElementById('closing-result').innerHTML = `
            <div class="closing-summary animate-in">
                <div class="closing-item"><div class="closing-label">Abastecimentos (${closing.qtdAbastecimentos})</div><div class="closing-value text-danger">${Utils.formatCurrency(closing.totalAbastecimento)}</div></div>
                <div class="closing-item"><div class="closing-label">Fretes (${closing.qtdFretes})</div><div class="closing-value text-success">${Utils.formatCurrency(closing.totalFretes)}</div></div>
                <div class="closing-item"><div class="closing-label">Multas (${closing.qtdMultas})</div><div class="closing-value text-warning">${Utils.formatCurrency(closing.totalMultas)}</div></div>
                <div class="closing-item"><div class="closing-label">Despesas (${closing.qtdDespesas})</div><div class="closing-value text-danger">${Utils.formatCurrency(closing.totalDespesas)}</div></div>
                ${closing.totalDespesasFixas > 0 ? `<div class="closing-item"><div class="closing-label">Desp. Fixas (${(closing.fixedExpenses || []).length})</div><div class="closing-value text-danger">${Utils.formatCurrency(closing.totalDespesasFixas)}</div></div>` : ''}
                <div class="closing-item" id="tc-salary-card" ${closing.totalSalarioMotorista > 0 ? '' : 'style="display:none"'}><div class="closing-label" id="tc-salary-label">👤 Motoristas (${(closing.driverClosings || []).length})</div><div class="closing-value text-danger" id="tc-salary-value">${Utils.formatCurrency(closing.totalSalarioMotorista)}</div></div>
                <div class="closing-item ${closing.saldo >= 0 ? 'positive' : 'negative'}" id="tc-saldo-card"><div class="closing-label">Saldo</div><div class="closing-value" id="tc-saldo-value">${Utils.formatCurrency(closing.saldo)}</div></div>
                <div class="closing-item"><div class="closing-label">Litros</div><div class="closing-value" id="truck-closing-litros">${Utils.formatNumber(closing.totalLitros, 1)}</div></div>
                <div class="closing-item"><div class="closing-label">Média km/L</div><div class="closing-value" id="truck-closing-media">${closing.mediaConsumo}</div></div>
            </div>

            ${driverSelectorHtml}

            <div style="margin-bottom:16px">
                <button class="btn btn-success" onclick="Pages.truckDetail.saveTruckClosing()">💾 Salvar Fechamento</button>
                <button class="btn btn-primary" onclick="Pages.truckDetail.exportTruckPDF()">📄 Exportar PDF</button>
            </div>

            ${sortedFuelings.length >= 2 ? `
            <div class="card mt-3" style="border:2px solid var(--accent-success);background:rgba(34,197,94,0.03)">
                <div class="card-header"><h3>\u26fd C\u00e1lculo da M\u00e9dia km/L</h3></div>
                <div class="card-body">
                    <p class="text-muted" style="font-size:0.8rem;margin-bottom:10px">Selecione as abastecidas de <strong>in\u00edcio</strong> e <strong>fim</strong>. F\u00f3rmula: <code>(KM final \u2212 KM inicial) / (Total litros \u2212 Litros da abastecida inicial)</code></p>
                    <div class="form-row">
                        <div class="form-group" style="flex:1">
                            <label class="form-label" style="font-weight:700;color:var(--accent-warning)">\ud83c\udfc1 Abastecida Inicial</label>
                            <select class="form-control" id="truck-media-start" onchange="Pages.truckDetail.recalcTruckMedia()">
                                ${sortedFuelings.map((f, i, arr) => '<option value="' + f.id + '"' + (i === Utils.fuelStartIndex(arr, closing.dataInicio) ? ' selected' : '') + '>' + (f._prevMonth ? '[M\u00eas ant.] ' : '') + Utils.formatDate(f.data) + ' \u2014 ' + Utils.formatNumber(f.km) + ' km \u2014 ' + Utils.formatNumber(f.litros, 1) + 'L' + (Utils.esc(f.posto) ? ' \u2014 ' + Utils.esc(f.posto) : '') + '</option>').join('')}
                            </select>
                        </div>
                        <div class="form-group" style="flex:1">
                            <label class="form-label" style="font-weight:700;color:var(--accent-primary)">\ud83c\udfc1 Abastecida Final</label>
                            <select class="form-control" id="truck-media-end" onchange="Pages.truckDetail.recalcTruckMedia()">
                                ${sortedFuelings.map((f, i, arr) => '<option value="' + f.id + '"' + (i === arr.length - 1 ? ' selected' : '') + '>' + (f._prevMonth ? '[M\u00eas ant.] ' : '') + Utils.formatDate(f.data) + ' \u2014 ' + Utils.formatNumber(f.km) + ' km \u2014 ' + Utils.formatNumber(f.litros, 1) + 'L' + (Utils.esc(f.posto) ? ' \u2014 ' + Utils.esc(f.posto) : '') + '</option>').join('')}
                            </select>
                        </div>
                    </div>
                    <div id="truck-media-result" class="mt-2" style="padding:12px;background:var(--bg-secondary);border-radius:var(--radius-md);font-weight:600"></div>
                </div>
            </div>` : ''}

            <p class="text-muted" style="font-size:0.78rem;margin-top:12px">Gerado em ${new Date(closing.geradoEm).toLocaleString('pt-BR')}</p>`;

        if (sortedFuelings.length >= 2) this.recalcTruckMedia();
        await this.renderSavedTruckClosings();
        Utils.showToast('Fechamento gerado!', 'success');
    },

    _driverClosingRowHtml(dc, checked) {
        const fc = Utils.formatCurrency;
        const rateio = `${dc._diasAqui} de ${dc._diasMes} dias de ${dc._mesRef} nesta placa${dc._trechos ? ` (${dc._trechos})` : ''}`;
        if (dc._estimado) {
            return `<label style="display:flex;align-items:center;gap:8px;padding:4px 0;cursor:pointer;font-size:0.85rem">
            <input type="checkbox" class="tc-dc-check" value="${dc.id}" ${checked ? 'checked' : ''} onchange="Pages.truckDetail.onDriverClosingsChange()">
            <span style="flex:1">${Utils.esc(dc.driverName) || 'Motorista'} — <span style="color:var(--accent-warning)">estimado pelo cadastro</span> (ainda sem fechamento de ${dc._mesRef} salvo)
                <br><small style="color:var(--text-muted)">Fixo do cadastro ${fc(dc._fixo || 0)} × ${rateio}. Sem prêmios/reembolsos — depois de salvar o fechamento do motorista, gere e salve este de novo.</small></span>
            <strong>${fc(dc._valorAqui || 0)}</strong>
        </label>`;
        }
        const outroMes = this._truckRefMonth && dc._mesRefKey && dc._mesRefKey !== this._truckRefMonth;
        return `<label style="display:flex;align-items:center;gap:8px;padding:4px 0;cursor:pointer;font-size:0.85rem">
            <input type="checkbox" class="tc-dc-check" value="${dc.id}" ${checked ? 'checked' : ''} onchange="Pages.truckDetail.onDriverClosingsChange()">
            <span style="flex:1">${Utils.esc(dc.driverName) || 'Motorista'} — ${Utils.formatDate(dc.dataInicio)} a ${Utils.formatDate(dc.dataFim)}
                ${outroMes ? `<span style="color:var(--accent-warning)"> ⚠️ fechamento de ${dc._mesRef}</span>` : ''}
                <br><small style="color:var(--text-muted)">Fixo ${fc(dc._fixo || 0)}${dc._outros ? ` + prêmios/reembolsos ${fc(dc._outros)}` : ''} × ${rateio}</small></span>
            <strong>${fc(dc._valorAqui || 0)}</strong>
        </label>`;
    },

    // Aviso quando o mesmo motorista está marcado em dois fechamentos que se cruzam (cobrança em dobro)
    _driverClosingsWarning(selected) {
        const dup = selected.find((a, i) => selected.some((b, j) => j > i && a.driverId === b.driverId && a.dataInicio <= b.dataFim && b.dataInicio <= a.dataFim));
        return dup ? `⚠️ ${Utils.esc(dup.driverName) || 'Um motorista'} está marcado em dois fechamentos com períodos que se cruzam — o custo pode estar contado em dobro.` : '';
    },

    async onDriverClosingsChange() {
        const closing = this._lastTruckClosing;
        if (!closing) return;
        const ids = [...document.querySelectorAll('.tc-dc-check:checked')].map(el => el.value);
        const selected = ids.map(id => this._driverClosingOptions?.get(id)).filter(Boolean);
        // Frete sem motorista marcado usa o motorista dos fechamentos escolhidos → recalcula as comissões
        const { freightsDetail, totalComissoes } = await db.calcTruckFreightCommissions(this.truckId, closing.freightsDetail || [], selected);
        closing.freightsDetail = freightsDetail;
        closing.totalComissoes = totalComissoes;
        db.applyDriverClosingsToTruckClosing(closing, selected);

        const set = (id, fn) => { const el = document.getElementById(id); if (el) fn(el); };
        set('tc-salary-card', el => el.style.display = closing.totalSalarioMotorista > 0 ? '' : 'none');
        set('tc-salary-label', el => el.textContent = `👤 Motoristas (${selected.length})`);
        set('tc-salary-value', el => el.textContent = Utils.formatCurrency(closing.totalSalarioMotorista));
        set('tc-driver-total', el => el.textContent = Utils.formatCurrency(closing.totalSalarioMotorista));
        set('tc-driver-comissoes', el => el.textContent = Utils.formatCurrency(closing.totalComissoes || 0));
        set('tc-driver-warn', el => el.innerHTML = this._driverClosingsWarning(selected));
        set('tc-saldo-value', el => el.textContent = Utils.formatCurrency(closing.saldo));
        set('tc-saldo-card', el => { el.classList.remove('positive', 'negative'); el.classList.add(closing.saldo >= 0 ? 'positive' : 'negative'); });
    },

    async saveTruckClosing() {
        const closing = this._lastTruckClosing;
        if (!closing) { Utils.showToast('Gere o fechamento primeiro', 'warning'); return; }

        const existing = await db.getExistingTruckClosing(closing.truckId, closing.dataInicio, closing.dataFim);
        if (existing) {
            const ok = confirm(`Já existe um fechamento salvo para ${closing.placa} no período ${Utils.formatDate(closing.dataInicio)} a ${Utils.formatDate(closing.dataFim)}.\n\nDeseja substituir?`);
            if (!ok) return;
        }

        try {
            const result = await db.saveTruckClosing(closing);
            Utils.showToast(result.replaced ? 'Fechamento atualizado!' : 'Fechamento salvo!', 'success');
            await this.renderSavedTruckClosings();
        } catch(e) {
            console.error('Erro ao salvar fechamento do caminhão:', e);
            Utils.showToast('Erro ao salvar: ' + e.message, 'error');
        }
    },

    async renderSavedTruckClosings() {
        const section = document.getElementById('tc-saved-section');
        const container = document.getElementById('tc-saved-closings');
        if (!section || !container) return;

        const saved = await db.getSavedTruckClosings(this.truckId);
        if (!saved.length) {
            section.style.display = 'none';
            return;
        }

        section.style.display = 'block';
        container.innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:0.83rem">
            <thead><tr style="border-bottom:1px solid var(--border-color)">
                <th style="padding:8px 12px;text-align:left;color:var(--text-muted);font-weight:600;font-size:0.75rem;text-transform:uppercase;white-space:nowrap">Período</th>
                <th style="padding:8px 12px;text-align:right;color:var(--text-muted);font-weight:600;font-size:0.75rem;text-transform:uppercase;white-space:nowrap">Fretes</th>
                <th style="padding:8px 12px;text-align:right;color:var(--text-muted);font-weight:600;font-size:0.75rem;text-transform:uppercase;white-space:nowrap">Despesas</th>
                <th style="padding:8px 12px;text-align:right;color:var(--text-muted);font-weight:600;font-size:0.75rem;text-transform:uppercase;white-space:nowrap">Saldo</th>
                <th style="padding:8px 12px;text-align:left;color:var(--text-muted);font-weight:600;font-size:0.75rem;text-transform:uppercase;white-space:nowrap">Salvo em</th>
                <th style="padding:8px 12px;width:80px"></th>
            </tr></thead>
            <tbody>
                ${saved.map(s => {
                    const totalDesp = (s.totalAbastecimento || 0) + (s.totalMultas || 0) + (s.totalDespesas || 0) + (s.totalDespesasFixas || 0) + (s.totalSalarioMotorista || 0);
                    return `<tr style="border-bottom:1px solid var(--border-color)">
                        <td style="padding:9px 12px;white-space:nowrap">${Utils.formatDate(s.dataInicio)} a ${Utils.formatDate(s.dataFim)}</td>
                        <td style="padding:9px 12px;text-align:right;font-weight:700;color:var(--accent-success)">${Utils.formatCurrency(s.totalFretes)}</td>
                        <td style="padding:9px 12px;text-align:right;color:var(--accent-danger)">${Utils.formatCurrency(totalDesp)}</td>
                        <td style="padding:9px 12px;text-align:right;font-weight:700;${s.saldo >= 0 ? 'color:var(--accent-success)' : 'color:var(--accent-danger)'}">${Utils.formatCurrency(s.saldo)}</td>
                        <td style="padding:9px 12px;color:var(--text-muted);white-space:nowrap">${new Date(s.created_at).toLocaleDateString('pt-BR')}</td>
                        <td style="padding:9px 12px;text-align:right;white-space:nowrap">
                            <button class="btn-icon" onclick="Pages.truckDetail.exportSavedTruckPDF(${s.id})" title="Exportar PDF" style="font-size:14px;margin-right:4px">📄</button>
                            <button class="btn-icon" onclick="Pages.truckDetail.deleteSavedTruckClosing(${s.id})" title="Excluir" style="color:var(--accent-danger);font-size:14px">🗑️</button>
                        </td>
                    </tr>`;
                }).join('')}
            </tbody>
        </table>`;
    },

    async deleteSavedTruckClosing(id) {
        if (!confirm('Excluir este fechamento salvo?')) return;
        try {
            await db.delete('truckClosings', id);
            await this.renderSavedTruckClosings();
            Utils.showToast('Fechamento excluído', 'info');
        } catch(e) {
            Utils.showToast('Erro ao excluir: ' + e.message, 'error');
        }
    },

    // Reabre um fechamento salvo: recalcula as listas do período e aplica o que foi salvo
    // (fechamento do motorista vinculado, KM e média escolhidos na hora de salvar).
    async exportSavedTruckPDF(id) {
        const win = window.open('', '_blank'); // abre antes do await pra não cair no bloqueio de pop-up
        if (win) win.document.write('<p style="font-family:sans-serif;padding:24px">Gerando PDF...</p>');
        try {
            const saved = await db.getById('truckClosings', id);
            if (!saved) { if (win) win.close(); Utils.showToast('Fechamento não encontrado', 'warning'); return; }
            const closing = await db.generateTruckClosingByDateRange(saved.truckId, saved.dataInicio, saved.dataFim);
            // Fechamentos de motorista que foram somados ao salvar (antigos guardavam só um)
            const ids = Array.isArray(saved.driverClosingIds) ? saved.driverClosingIds : (saved.driverClosingId ? [saved.driverClosingId] : []);
            const realIds = ids.filter(dcId => !String(dcId).startsWith('est-'));
            const estIds = ids.filter(dcId => String(dcId).startsWith('est-')).map(dcId => String(dcId).slice(4));
            const raw = (await Promise.all(realIds.map(dcId => db.getById('driverClosings', dcId)))).filter(Boolean);
            const found = await Promise.all(raw.map(dc => db.calcDriverClosingShare(dc, saved.truckId, saved.dataInicio, saved.dataFim)));
            // Estimativa pelo cadastro salva no fechamento: recalcula do mesmo jeito
            if (estIds.length) found.push(...await db.estimateDriverShares(saved.truckId, saved.dataInicio, saved.dataFim, estIds, []));
            const { freightsDetail, totalComissoes } = await db.calcTruckFreightCommissions(saved.truckId, closing.freightsDetail, found);
            closing.freightsDetail = freightsDetail;
            closing.totalComissoes = totalComissoes;
            db.applyDriverClosingsToTruckClosing(closing, found);
            if (found.length !== ids.length) {
                // Algum fechamento de motorista foi excluído depois: usa o total que foi salvo
                closing.totalSalarioMotorista = saved.totalSalarioMotorista || 0;
                closing.driverCostFromSaved = true;
                closing.saldo = closing.totalFretes - closing.totalAbastecimento - closing.totalMultas - closing.totalDespesas - closing.totalDespesasFixas - closing.totalSalarioMotorista;
            } else if (Math.abs((saved.totalSalarioMotorista || 0) - closing.totalSalarioMotorista) > 0.01) {
                // Salvo antes da regra atual (ou com lançamentos alterados depois): avisa no PDF
                closing.savedDriverCostDiff = saved.totalSalarioMotorista || 0;
            }
            closing.totalKm = saved.totalKm || 0;
            closing.mediaConsumo = saved.mediaConsumo || 0;
            this.exportTruckPDF(closing, win);
        } catch (e) {
            if (win) win.close();
            Utils.showToast('Erro ao gerar PDF: ' + e.message, 'error');
        }
    },

    exportTruckPDF(closingArg, existingWindow) {
        const c = closingArg || this._lastTruckClosing;
        if (!c) { Utils.showToast('Gere o fechamento primeiro', 'warning'); return; }
        const fc = Utils.formatCurrency, fd = Utils.formatDate, fn = Utils.formatNumber, esc = Utils.esc;

        const freights = c.freightsDetail || [];
        const fuelings = [...(c.fuelings || [])].sort((a, b) => (a.data || '').localeCompare(b.data || '') || (a.km || 0) - (b.km || 0));
        const expenses = [...(c.expenses || [])].sort((a, b) => (a.data || '').localeCompare(b.data || ''));
        const fines = [...(c.fines || [])].sort((a, b) => (a.data || '').localeCompare(b.data || ''));
        const fixed = c.fixedExpenses || [];
        // Fechamento de motorista sem dia nesta placa (ex.: de outro mês, R$ 0,00) não vai pro PDF
        const driverClosings = (c.driverClosings || []).filter(dc => dc._estimado || (dc._share ?? 1) > 0);
        const driverNames = [...new Set(driverClosings.map(dc => dc.driverName).filter(Boolean))];
        const motoristas = [...new Set(freights.map(f => f.motorista).filter(Boolean))];
        const showMotorista = motoristas.length > 1;
        const totalDespesasGerais = c.totalAbastecimento + c.totalDespesas + c.totalDespesasFixas + c.totalMultas + c.totalSalarioMotorista;
        const kmInfo = c.mediaFuelStart && c.mediaFuelEnd
            ? `${fn(c.mediaFuelStart.km)} (${fd(c.mediaFuelStart.data)}) → ${fn(c.mediaFuelEnd.km)} (${fd(c.mediaFuelEnd.data)})`
            : 'pelo hodômetro das abastecidas';

        const section = (title, head, rows, totalRow) => rows.length ? `
            <div class="section-title">${title}</div>
            <table><thead><tr>${head}</tr></thead><tbody>${rows.join('')}${totalRow || ''}</tbody></table>` : '';

        const freightRows = freights.map(f => {
            const liquido = (f.valorFrete || 0) - (f.desconto || 0);
            return `<tr>
                <td>${fd(f.data)}</td>
                <td>${esc(f.origem)} <span style="color:#aaa">➝</span> ${esc(f.destino)}</td>
                ${showMotorista ? `<td>${esc(f.motorista) || '—'}</td>` : ''}
                <td class="text-right">${fn(f.km)}</td>
                <td>${f.tipo === 'carregado' ? 'Carregado' : 'Vazio'}${f.modalidade === 'fechado' ? ' 🔒' : ''}</td>
                <td class="text-right">${fc(liquido)}${f.desconto ? `<br><small style="color:#888">desc. ${fc(f.desconto)}</small>` : ''}</td>
                <td class="text-right">${f.comissao === null ? '—' : fc(f.comissao)}</td>
            </tr>`;
        });
        const freightTotal = `<tr class="total-row"><td colspan="${showMotorista ? 3 : 2}">TOTAL</td><td class="text-right">${fn(c.totalKmFretes)}</td><td></td><td class="text-right">${fc(c.totalFretes)}</td><td class="text-right">${c.totalComissoes === null ? '—' : fc(c.totalComissoes)}</td></tr>`;

        const fuelRows = fuelings.map(f => `<tr>
            <td>${fd(f.data)}</td><td>${esc(f.posto) || '—'}</td><td>${esc(f.tipoComb || f.tipoCombustivel) || '—'}</td>
            <td class="text-right">${fn(f.km)}</td><td class="text-right">${fn(f.litros, 1)}</td><td class="text-right">${fc(f.valorTotal)}</td></tr>`);
        const fuelTotal = `<tr class="total-row"><td colspan="4">TOTAL</td><td class="text-right">${fn(fuelings.reduce((s, f) => s + (f.litros || 0), 0), 1)}</td><td class="text-right">${fc(c.totalAbastecimento)}</td></tr>`;

        const expRows = expenses.map(e => `<tr>
            <td>${fd(e.data)}</td><td>${esc(e.tipo) || '—'}</td><td>${esc(e.descricao) || ''}${e.fornecedor ? ` <small style="color:#888">(${esc(e.fornecedor)})</small>` : ''}</td>
            <td class="text-right">${fc(e.valor)}</td></tr>`);
        const expTotal = `<tr class="total-row"><td colspan="3">TOTAL</td><td class="text-right">${fc(c.totalDespesas)}</td></tr>`;

        const fixedRows = fixed.map(f => `<tr><td>${esc(f.descricao)}</td><td class="text-right">${fc(f.valor)}</td></tr>`);
        const fixedTotal = `<tr class="total-row"><td>TOTAL</td><td class="text-right">${fc(c.totalDespesasFixas)}</td></tr>`;

        const fineRows = fines.map(f => `<tr><td>${fd(f.data)}</td><td>${esc(f.descricao || f.motivo) || '—'}</td><td>${esc(f.local || f.loca) || ''}</td><td class="text-right">${fc(f.valor)}</td></tr>`);
        const fineTotal = `<tr class="total-row"><td colspan="3">TOTAL</td><td class="text-right">${fc(c.totalMultas)}</td></tr>`;

        const win = existingWindow || window.open('', '_blank');
        if (!win) { Utils.showToast('O navegador bloqueou a janela do PDF. Libere pop-ups para este site.', 'warning'); return; }
        win.document.open();
        win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Fechamento ${esc(c.placa)} — ${fd(c.dataInicio)} a ${fd(c.dataFim)}</title>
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
            td { padding:7px 10px; border-bottom:1px solid #eee; vertical-align:top; }
            tr:nth-child(even) { background:#fafafa; }
            .text-right { text-align:right; }
            th.text-right { text-align:right; }
            .total-row { background:#f0efff !important; font-weight:700; }
            .total-row td { border-top:2px solid #6366f1; }
            .result-row td { font-size:15px; font-weight:700; padding:12px 10px; border-top:2px solid #1a1a2e; }
            .pos { color:#15803d; } .neg { color:#b91c1c; }
            .summary { display:flex; gap:16px; margin-bottom:20px; }
            .summary-item { flex:1; text-align:center; padding:10px; background:#f5f5ff; border-radius:6px; }
            .summary-item .sval { font-size:16px; font-weight:700; color:#6366f1; }
            .summary-item .slabel { font-size:10px; color:#888; text-transform:uppercase; }
            .summary-item .snote { font-size:10px; color:#888; margin-top:2px; }
            .section-title { font-size:13px; font-weight:700; color:#6366f1; margin:20px 0 8px; border-bottom:1px solid #ddd; padding-bottom:4px; }
            .note { font-size:10px; color:#888; margin:-10px 0 12px; }
            @media print { body { padding:20px; } .no-print { display:none; } tr { page-break-inside:avoid; } }
        </style></head><body>
            <button class="no-print" onclick="window.print()" style="position:fixed;top:10px;right:10px;background:#6366f1;color:#fff;border:none;padding:10px 24px;border-radius:8px;font-size:14px;cursor:pointer;font-weight:600">🖨️ Imprimir / Salvar PDF</button>

            <div class="header">
                <h1>FECHAMENTO DO CAMINHÃO</h1>
                <h2>${fd(c.dataInicio)} a ${fd(c.dataFim)}</h2>
            </div>

            <div class="info-row">
                <div><div class="label">Placa</div><div class="value">${esc(c.placa) || '—'}</div></div>
                <div><div class="label">Motorista${(driverNames.length || motoristas.length) > 1 ? 's' : ''}</div><div class="value">${esc((driverNames.length ? driverNames : motoristas).join(', ')) || '—'}</div></div>
                <div><div class="label">Fretes</div><div class="value">${freights.length}</div></div>
                <div><div class="label">Gerado em</div><div class="value">${new Date().toLocaleDateString('pt-BR')}</div></div>
            </div>

            <div class="summary">
                <div class="summary-item"><div class="slabel">KM Rodados</div><div class="sval">${c.totalKm > 0 ? fn(c.totalKm) : '—'}</div><div class="snote">${c.totalKm > 0 ? kmInfo : 'sem abastecidas suficientes'}</div></div>
                <div class="summary-item"><div class="slabel">Litros Diesel</div><div class="sval">${fn(c.totalLitros, 1)}</div></div>
                <div class="summary-item"><div class="slabel">Média km/L</div><div class="sval">${c.mediaConsumo || '—'}</div></div>
                <div class="summary-item"><div class="slabel">Custo Motoristas</div><div class="sval">${fc(c.totalSalarioMotorista || 0)}</div></div>
            </div>

            <div class="section-title">RESULTADO DO PERÍODO</div>
            <table>
                <thead><tr><th>Descrição</th><th class="text-right">Valor</th></tr></thead>
                <tbody>
                    <tr><td><strong>Fretes (${c.qtdFretes})</strong></td><td class="text-right pos"><strong>${fc(c.totalFretes)}</strong></td></tr>
                    <tr><td>Abastecimentos (${c.qtdAbastecimentos})</td><td class="text-right neg">-${fc(c.totalAbastecimento)}</td></tr>
                    ${c.totalDespesas > 0 ? `<tr><td>Despesas (${c.qtdDespesas})</td><td class="text-right neg">-${fc(c.totalDespesas)}</td></tr>` : ''}
                    ${c.totalDespesasFixas > 0 ? `<tr><td>Despesas fixas mensais (${fixed.length})</td><td class="text-right neg">-${fc(c.totalDespesasFixas)}</td></tr>` : ''}
                    ${c.totalMultas > 0 ? `<tr><td>Multas (${c.qtdMultas})</td><td class="text-right neg">-${fc(c.totalMultas)}</td></tr>` : ''}
                    ${c.driverCostFromSaved
                        ? `<tr><td>Custo dos motoristas (valor salvo)<br><small style="color:#888">Algum fechamento de motorista usado neste fechamento foi excluído depois</small></td><td class="text-right neg">-${fc(c.totalSalarioMotorista)}</td></tr>`
                        : `<tr><td>Comissões dos motoristas — ${freights.length} frete${freights.length === 1 ? '' : 's'} deste caminhão<br><small style="color:#888">Detalhadas frete a frete na tabela de fretes abaixo</small></td><td class="text-right neg">-${fc(c.totalComissoes || 0)}</td></tr>
                        ${driverClosings.map(dc => {
                            const rateio = `${dc._diasAqui} de ${dc._diasMes} dias de ${dc._mesRef} nesta placa${dc._trechos ? ` (${dc._trechos})` : ''}`;
                            if (dc._estimado) return `<tr><td>Salário fixo (estimado pelo cadastro) — ${esc(dc.driverName) || 'Motorista'}<br><small style="color:#888">Fixo do cadastro ${fc(dc._fixo || 0)} × ${rateio}. Ainda sem fechamento do motorista de ${dc._mesRef}; prêmios e reembolsos não incluídos.</small></td><td class="text-right neg">-${fc(dc._valorAqui || 0)}</td></tr>`;
                            return `<tr><td>Fixo, prêmios e reembolsos — ${esc(dc.driverName) || 'Motorista'} (${fd(dc.dataInicio)} a ${fd(dc.dataFim)})<br><small style="color:#888">Salário fixo ${fc(dc._fixo || 0)}${dc._outros ? ` + prêmios/reembolsos ${fc(dc._outros)}` : ''} = ${fc(dc._naoComissao || 0)} × ${rateio}</small></td><td class="text-right neg">-${fc(dc._valorAqui || 0)}</td></tr>`;
                        }).join('')}
                        ${!driverClosings.length ? '<tr><td style="color:#888">Fixo, prêmios e reembolsos — nenhum fechamento de motorista vinculado</td><td class="text-right" style="color:#888">—</td></tr>' : ''}
                        ${c.savedDriverCostDiff !== undefined ? `<tr><td colspan="2" style="color:#b45309;font-size:11px">Recalculado pela regra atual. O custo dos motoristas salvo neste fechamento era ${fc(c.savedDriverCostDiff)}.</td></tr>` : ''}`}
                    <tr><td>Total de despesas</td><td class="text-right neg">-${fc(totalDespesasGerais)}</td></tr>
                    <tr class="result-row"><td>SALDO FINAL</td><td class="text-right ${c.saldo >= 0 ? 'pos' : 'neg'}">${fc(c.saldo)}</td></tr>
                </tbody>
            </table>

            ${section('FRETES',
                `<th>Data</th><th>Origem / Destino</th>${showMotorista ? '<th>Motorista</th>' : ''}<th class="text-right">KM</th><th>Tipo</th><th class="text-right">Valor Frete</th><th class="text-right">Comissão</th>`,
                freightRows, freightTotal)}
            ${freights.length ? '<div class="note">As comissões desta tabela são as que entram no resultado acima. Frete com 🔒 tem valor fechado e usa a comissão combinada.</div>' : ''}
            ${section('ABASTECIMENTOS', '<th>Data</th><th>Posto</th><th>Combustível</th><th class="text-right">KM</th><th class="text-right">Litros</th><th class="text-right">Valor</th>', fuelRows, fuelTotal)}
            ${section('DESPESAS', '<th>Data</th><th>Tipo</th><th>Descrição</th><th class="text-right">Valor</th>', expRows, expTotal)}
            ${section('DESPESAS FIXAS MENSAIS', '<th>Descrição</th><th class="text-right">Valor</th>', fixedRows, fixedTotal)}
            ${section('MULTAS', '<th>Data</th><th>Motivo</th><th>Local</th><th class="text-right">Valor</th>', fineRows, fineTotal)}
        </body></html>`);
        win.document.close();
    },

    recalcTruckMedia() {
        const closing = this._lastTruckClosing;
        if (!closing) return;

        const startId = parseInt(document.getElementById('truck-media-start')?.value);
        const endId = parseInt(document.getElementById('truck-media-end')?.value);

        const allFuelData = closing.fuelingsForMedia || closing.fuelings || [];
        const allSorted = Utils.fuelSorted(allFuelData);
        const fuelings = Utils.fuelAnchors(allFuelData);
        const startFuel = fuelings.find(f => f.id === startId);
        const endFuel = fuelings.find(f => f.id === endId);

        const resultEl = document.getElementById('truck-media-result');
        if (!startFuel || !endFuel) {
            if (resultEl) resultEl.innerHTML = '<span class="text-muted">Selecione ambas as abastecidas.</span>';
            return;
        }
        if (endFuel.km <= startFuel.km) {
            if (resultEl) resultEl.innerHTML = '<span style="color:var(--accent-danger)">\u26a0\ufe0f A abastecida final deve ter KM maior que a inicial.</span>';
            return;
        }

        const litrosRange = Utils.fuelRangeLitros(allSorted, startFuel, endFuel);
        const qtdAbastecidas = allSorted.slice(allSorted.indexOf(startFuel) + 1, allSorted.indexOf(endFuel) + 1).length;
        const kmDiff = endFuel.km - startFuel.km;
        const media = litrosRange > 0 ? kmDiff / litrosRange : 0;

        // Update closing data
        closing.mediaConsumo = parseFloat(media.toFixed(2));
        closing.totalKm = kmDiff;
        closing.mediaFuelStart = startFuel;
        closing.mediaFuelEnd = endFuel;
        closing.litrosMedia = litrosRange;

        if (resultEl) {
            resultEl.innerHTML = '<div style="display:flex;gap:20px;flex-wrap:wrap;align-items:center">' +
                '<div>\ud83d\udccf KM: <strong>' + Utils.formatNumber(kmDiff) + '</strong> <span class="text-muted">(' + Utils.formatNumber(endFuel.km) + ' \u2212 ' + Utils.formatNumber(startFuel.km) + ')</span></div>' +
                '<div>\u26fd Litros: <strong>' + Utils.formatNumber(litrosRange, 1) + '</strong> <span class="text-muted">(' + qtdAbastecidas + ' abastecidas)</span></div>' +
                '<div style="font-size:1.2rem;color:var(--accent-success)">\ud83d\udcca M\u00e9dia: <strong>' + media.toFixed(2) + ' km/L</strong></div>' +
                '</div>';
        }

        const litrosEl = document.getElementById('truck-closing-litros');
        const mediaEl = document.getElementById('truck-closing-media');
        if (litrosEl) litrosEl.textContent = Utils.formatNumber(litrosRange, 1);
        if (mediaEl) mediaEl.textContent = media.toFixed(2);
    },


    // ===== MAINTENANCE LOGIC =====
    async showMaintenanceForm(id) {
        let plan = null;
        if (id) plan = this._truckData.maintenance.find(p => p.id === id);

        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = id ? 'Editar Plano' : 'Novo Plano de Manutenção';
        modal.querySelector('.modal-body').innerHTML = `
            <div class="form-group">
                <label class="form-label">Item / Serviço *</label>
                <input type="text" class="form-control" id="mp-item" value="${plan?.item || ''}" placeholder="Ex: Óleo de Motor, Filtros, Lonas">
            </div>
            <div class="form-row">
                <div class="form-group" style="flex:1">
                    <label class="form-label">Intervalo de Troca (KM) *</label>
                    <input type="number" class="form-control" id="mp-interval" value="${plan?.kmInterval || ''}" placeholder="Ex: 40000">
                </div>
                <div class="form-group" style="flex:1">
                    <label class="form-label">Última Troca (KM) *</label>
                    <input type="number" class="form-control" id="mp-last" value="${plan?.lastKm || this._truckData.truck.kmAtual || 0}">
                </div>
            </div>`;
        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.truckDetail.saveMaintenance(${id || 'null'})">Salvar</button>`;
        App.openModal();
    },

    async saveMaintenance(id) {
        const data = {
            truckId: this.truckId,
            item: document.getElementById('mp-item').value.trim(),
            kmInterval: parseInt(document.getElementById('mp-interval').value),
            lastKm: parseInt(document.getElementById('mp-last').value)
        };
        if (!data.item || !data.kmInterval) { Utils.showToast('Preencha os campos obrigatórios', 'warning'); return; }

        try {
            if (id) { data.id = id; await db.update('maintenancePlans', data); }
            else { await db.add('maintenancePlans', data); }
            Utils.showToast('Plano salvo!', 'success');
            App.closeModal();
            this.render(this.truckId);
            setTimeout(() => this.showTab('maintenance', document.querySelectorAll('.tab-btn')[1]), 200);
        } catch (e) { Utils.showToast('Erro ao salvar plano', 'error'); }
    },

    async registerMaintenanceSwap(id) {
        const truckKm = this._truckData.truck.kmAtual || 0;
        if (!confirm(`Confirmar que a troca foi realizada no KM atual do caminhão (${truckKm})?`)) return;
        try {
            const plan = this._truckData.maintenance.find(p => p.id === id);
            plan.lastKm = truckKm;
            plan.lastDate = Utils.isoDate();
            await db.update('maintenancePlans', plan);
            Utils.showToast('Troca registrada!', 'success');
            this.render(this.truckId);
            setTimeout(() => this.showTab('maintenance', document.querySelectorAll('.tab-btn')[1]), 200);
        } catch (e) { Utils.showToast('Erro ao registrar', 'error'); }
    },

    async deleteMaintenance(id) {
        if (!confirm('Excluir este plano de manutenção?')) return;
        await db.delete('maintenancePlans', id);
        this.render(this.truckId);
        setTimeout(() => this.showTab('maintenance', document.querySelectorAll('.tab-btn')[1]), 200);
    },

    // ===== TIRES LOGIC =====
    async showTireForm(truckId, eixo, posicao, id) {
        let tire = null;
        if (id) tire = this._truckData.tires.find(t => t.id === id);

        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = id ? 'Editar Pneu' : 'Novo Pneu';
        modal.querySelector('.modal-body').innerHTML = `
            <div class="form-row">
                <div class="form-group" style="flex:1"><label class="form-label">Eixo</label><input type="text" class="form-control" value="${eixo}" disabled></div>
                <div class="form-group" style="flex:1"><label class="form-label">Posição</label><input type="text" class="form-control" value="${posicao}" disabled></div>
            </div>
            <div class="form-row">
                <div class="form-group" style="flex:1"><label class="form-label">Fogo do Pneu *</label><input type="text" class="form-control" id="tr-fogo" value="${tire?.fogo || ''}" style="text-transform:uppercase"></div>
                <div class="form-group" style="flex:1"><label class="form-label">Marca</label><input type="text" class="form-control" id="tr-marca" value="${Utils.esc(tire?.marca) || ''}"></div>
            </div>
            <div class="form-row">
                <div class="form-group" style="flex:1"><label class="form-label">KM de Instalação</label><input type="number" class="form-control" id="tr-km" value="${tire?.kmInstalacao || this._truckData.truck.kmAtual || 0}"></div>
                <div class="form-group" style="flex:1"><label class="form-label">Status</label><select class="form-control" id="tr-status">
                    <option value="Novo" ${tire?.status === 'Novo' ? 'selected' : ''}>Novo</option>
                    <option value="Recapagem 1" ${tire?.status === 'Recapagem 1' ? 'selected' : ''}>Recapagem 1</option>
                    <option value="Recapagem 2" ${tire?.status === 'Recapagem 2' ? 'selected' : ''}>Recapagem 2</option>
                    <option value="Recapagem 3" ${tire?.status === 'Recapagem 3' ? 'selected' : ''}>Recapagem 3</option>
                </select></div>
            </div>
            ${id ? `<div style="margin-top:16px;text-align:right"><button class="btn btn-sm btn-danger" onclick="Pages.truckDetail.removeTire(${id})">🗑️ Remover Pneu (Desmontar)</button></div>` : ''}`;

        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.truckDetail.saveTire(${truckId}, ${eixo}, '${posicao}', ${id || 'null'})">Salvar</button>`;
        App.openModal();
    },

    async saveTire(truckId, eixo, posicao, id) {
        const fogo = document.getElementById('tr-fogo').value.trim().toUpperCase();
        if (!fogo) { Utils.showToast('Informe o número de fogo do pneu.', 'warning'); return; }

        const data = {
            truckId, eixo, posicao, fogo,
            marca: document.getElementById('tr-marca').value.trim() || null,
            kmInstalacao: parseInt(document.getElementById('tr-km').value) || 0,
            status: document.getElementById('tr-status').value
        };

        try {
            if (id) { data.id = id; await db.update('tires', data); }
            else { await db.add('tires', data); }
            Utils.showToast('Pneu montado!', 'success');
            App.closeModal();
            this.render(this.truckId);
            setTimeout(() => this.showTab('tires', document.querySelectorAll('.tab-btn')[2]), 200);
        } catch (e) { Utils.showToast('Erro ao salvar pneu', 'error'); }
    },

    async removeTire(id) {
        const tire = this._truckData.tires.find(t => t.id === id);
        if (!tire) return;

        const motivo = prompt('Motivo da retirada (Ex: Descarte, Recapagem, Venda):');
        if (motivo === null) return; // User cancelled

        const kmAtualCaminhao = this._truckData.truck.kmAtual || 0;
        const kmRodados = kmAtualCaminhao - (tire.kmInstalacao || 0);

        if (!confirm(`Confirmar desmontagem?\n\nKM Rodados nesta vida: ${kmRodados}\nMotivo: ${motivo || 'Nenhum'}`)) return;

        try {
            await db.add('tiresHistory', {
                truckId: tire.truckId,
                posicaoOriginal: tire.posicao,
                eixoOriginal: tire.eixo,
                fogo: tire.fogo,
                marca: tire.marca,
                kmInstalacao: tire.kmInstalacao,
                kmRetirada: kmAtualCaminhao,
                kmRodados: kmRodados,
                statusNaRetirada: tire.status,
                motivo: motivo
            });

            const { data: deleted, error: delError } = await supabase.from('tires').delete().eq('id', id).select();
            if (delError) throw delError;
            if (!deleted || deleted.length === 0) throw new Error('Pneu não removido — verifique permissões');
            Utils.showToast('Pneu arquivado e desmontado!', 'success');
            App.closeModal();
            this.render(this.truckId);
            setTimeout(() => this.showTab('tires', document.querySelectorAll('.tab-btn')[2]), 200);
        } catch (e) { Utils.showToast('Erro ao arquivar pneu', 'error'); }
    },

    // ===== FIXED EXPENSES TAB =====
    renderFixedExpensesTab() {
        const items = this._truckData.fixedExpenses || [];
        const total = items.reduce((s, f) => s + (f.valor || 0), 0);
        return `<div class="d-flex justify-between align-center mb-2"><h3>📌 Despesas Fixas Mensais</h3><button class="btn btn-primary btn-sm" onclick="Pages.truckDetail.showFixedExpenseForm()">＋ Nova</button></div>
        <p class="text-muted" style="font-size:0.82rem;margin-bottom:12px">Despesas recorrentes cobradas todo mês para este caminhão (prestação, rastreador, seguro, etc.)</p>
        ${items.length === 0 ? '<div class="empty-state"><div class="empty-icon">📌</div><h3>Nenhuma despesa fixa cadastrada</h3><p>Adicione despesas que se repetem todo mês.</p></div>' :
            `<div class="table-container"><table class="data-table"><thead><tr><th>Descrição</th><th>Valor Mensal</th><th></th></tr></thead><tbody>${items.map((e, i) => `<tr>
                <td class="font-bold">${Utils.esc(e.descricao)}</td>
                <td class="font-bold text-danger">${Utils.formatCurrency(e.valor)}</td>
                <td><button class="btn btn-icon btn-sm" style="color:var(--accent-danger)" onclick="Pages.truckDetail.removeFixedExpense(${i})">🗑️</button></td>
            </tr>`).join('')}</tbody></table></div>
            <div class="table-footer"><span>${items.length} despesa${items.length > 1 ? 's' : ''} fixa${items.length > 1 ? 's' : ''}</span><span><strong>Total mensal: ${Utils.formatCurrency(total)}</strong></span></div>`}`;
    },

    showFixedExpenseForm() {
        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = 'Nova Despesa Fixa Mensal';
        modal.querySelector('.modal-body').innerHTML = `
            <p class="text-muted mb-2">Esta despesa será cobrada automaticamente todo mês no fechamento deste caminhão.</p>
            <div class="form-group"><label class="form-label">Descrição *</label><input type="text" class="form-control" id="f-descricao" placeholder="Prestação, Rastreador, Seguro, etc."></div>
            <div class="form-group"><label class="form-label">Valor Mensal R$ *</label><input type="number" step="0.01" class="form-control" id="f-valor" placeholder="0.00"></div>`;
        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.truckDetail.saveFixedExpense()">Salvar</button>`;
        App.openModal();
    },

    async saveFixedExpense() {
        const descricao = document.getElementById('f-descricao').value.trim();
        const valor = parseFloat(document.getElementById('f-valor').value) || 0;
        if (!descricao) { Utils.showToast('Informe a descrição', 'warning'); return; }
        if (valor <= 0) { Utils.showToast('Informe o valor', 'warning'); return; }

        const items = this._truckData.fixedExpenses || [];
        items.push({ descricao, valor });
        await db.setTruckFixedExpenses(this.truckId, items);
        this._truckData.fixedExpenses = items;

        App.closeModal();
        // Refresh the fixed tab
        const tabEl = document.getElementById('tab-fixed');
        if (tabEl) tabEl.innerHTML = this.renderFixedExpensesTab();
        // Also refresh stats
        this.applyTruckFilter();
        Utils.showToast('Despesa fixa adicionada!', 'success');
    },

    async removeFixedExpense(index) {
        if (!confirm('Remover esta despesa fixa?')) return;
        const items = this._truckData.fixedExpenses || [];
        items.splice(index, 1);
        await db.setTruckFixedExpenses(this.truckId, items);
        this._truckData.fixedExpenses = items;

        const tabEl = document.getElementById('tab-fixed');
        if (tabEl) tabEl.innerHTML = this.renderFixedExpensesTab();
        this.applyTruckFilter();
        Utils.showToast('Despesa fixa removida', 'success');

    }
};
