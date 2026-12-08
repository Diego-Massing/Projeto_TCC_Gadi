// ===== MULTAS =====
// A multa é cadastrada na placa e fica PENDENTE. No acerto do motorista aparecem as pendentes
// em que ele estava no cavalo na data da multa (deduzido pelos fretes da placa); ao cobrar,
// vira um desconto "Multa (...)" no acerto e a multa passa a COBRADA, ligada ao desconto.
// NÃO COBRAR = a empresa paga (ou recorreu): só essas entram como custo do caminhão.

Pages.fines = {
    _tab: 'pendente',
    STATUS: {
        pendente: { label: 'Pendente', badge: 'badge-danger' },
        cobrada: { label: 'Cobrada', badge: 'badge-success' },
        nao_cobrar: { label: 'Não cobrar', badge: 'badge-info' }
    },

    // Quem estava no cavalo na data: o último frete da placa até a data (até 45 dias antes),
    // senão o primeiro depois (até 15 dias). Frete sem motorista marcado = motorista cadastrado na placa.
    suggestDriver(fine, ctx) {
        if (fine.driverId) return { id: fine.driverId, fonte: null };
        const list = ctx.freightsByTruck[fine.truckId] || [];
        const dias = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
        let before = null, after = null;
        for (const f of list) { if ((f.data || '') <= fine.data) before = f; else { after = f; break; } }
        let near = null;
        if (before && dias(before.data, fine.data) <= 45) near = before;
        else if (after && dias(fine.data, after.data) <= 15) near = after;
        if (near?.userId) return { id: near.userId, fonte: `frete de ${Utils.formatDate(near.data)}` };
        const reg = ctx.users.filter(u => u.role === 'motorista' && u.truckId === fine.truckId && u.ativo !== false);
        if (reg.length === 1) return { id: reg[0].id, fonte: near ? `cadastro da placa (frete de ${Utils.formatDate(near.data)})` : 'cadastro da placa' };
        return null;
    },

    async loadContext() {
        const [fines, trucks, users, freights] = await Promise.all([db.getAll('fines'), db.getAll('trucks'), db.getAll('users'), db.getAll('freights')]);
        const freightsByTruck = {};
        freights.forEach(f => { (freightsByTruck[f.truckId] = freightsByTruck[f.truckId] || []).push(f); });
        Object.values(freightsByTruck).forEach(l => l.sort((a, b) => (a.data || '').localeCompare(b.data || '')));
        const ctx = { fines, trucks, users, freightsByTruck };
        fines.forEach(f => { f.status = f.status || 'pendente'; f._sug = f.status === 'pendente' ? this.suggestDriver(f, ctx) : null; });
        return ctx;
    },

    driverName(f, users) {
        const id = f.driverId || f._sug?.id;
        return users.find(u => u.id === id)?.nome || f.motoristaNome || '';
    },

    descontoTexto(f, placa) {
        const d = f.data ? `${f.data.slice(8, 10)}/${f.data.slice(5, 7)}/${f.data.slice(2, 4)}` : '';
        return `Multa (${[f.descricao, d + (f.hora ? ' ' + f.hora : ''), f.local, placa].filter(Boolean).join(' - ')})`;
    },

    async render() {
        const ctx = await this.loadContext();
        this._ctx = ctx;
        const drivers = ctx.users.filter(u => u.role === 'motorista').sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
        const isAdmin = App.userRole === 'admin';
        if (App.currentPage !== 'fines') return; // trocou de tela enquanto carregava: não desenhar por cima
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row">
                <div><h1 class="page-title">🚨 Multas</h1><p class="page-subtitle">Pendentes aparecem no acerto do motorista que estava no cavalo na data da multa</p></div>
                ${isAdmin ? `<button class="btn btn-primary" onclick="Pages.fines.showForm()">＋ Nova Multa</button>` : ''}
            </div></div>
            <div class="page-body">
                <div class="tabs" id="fine-tabs" style="margin-bottom:12px">
                    ${['pendente', 'cobrada', 'nao_cobrar', ''].map(s => `<button class="tab-btn ${this._tab === s ? 'active' : ''}" onclick="Pages.fines.setTab('${s}', this)">${s ? this.STATUS[s].label : 'Todas'} <span class="badge" style="margin-left:4px">${s ? ctx.fines.filter(f => f.status === s).length : ctx.fines.length}</span></button>`).join('')}
                </div>
                <div class="filter-bar">
                    <div class="form-group"><label class="form-label">Placa</label><select class="form-control" id="filter-fine-truck" onchange="Pages.fines.applyFilter()"><option value="">Todas</option>${ctx.trucks.map(t => `<option value="${t.id}">${t.placa}</option>`).join('')}</select></div>
                    <div class="form-group"><label class="form-label">Motorista</label><select class="form-control" id="filter-fine-driver" onchange="Pages.fines.applyFilter()"><option value="">Todos</option>${drivers.map(d => `<option value="${d.id}">${Utils.esc(d.nome)}</option>`).join('')}</select></div>
                    <div class="form-group"><label class="form-label">De</label><input type="date" class="form-control" id="filter-fine-de" onchange="Pages.fines.applyFilter()"></div>
                    <div class="form-group"><label class="form-label">Até</label><input type="date" class="form-control" id="filter-fine-ate" onchange="Pages.fines.applyFilter()"></div>
                    <div class="form-group"><label class="form-label">Buscar</label><input type="text" class="form-control" id="filter-fine-q" placeholder="infração, local, auto" oninput="Pages.fines.applyFilter()"></div>
                </div>
                <div id="fines-table"></div>
            </div>`;
        this.applyFilter();
    },

    setTab(s, btn) {
        this._tab = s;
        document.querySelectorAll('#fine-tabs .tab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.applyFilter();
    },

    applyFilter() {
        const ctx = this._ctx; if (!ctx) return;
        const v = id => document.getElementById(id)?.value || '';
        const tid = parseInt(v('filter-fine-truck')), did = parseInt(v('filter-fine-driver'));
        const de = v('filter-fine-de'), ate = v('filter-fine-ate'), q = v('filter-fine-q').toLowerCase();
        let list = ctx.fines.filter(f => !this._tab || f.status === this._tab);
        if (tid) list = list.filter(f => f.truckId === tid);
        if (did) list = list.filter(f => (f.driverId || f._sug?.id) === did);
        if (de) list = list.filter(f => (f.data || '') >= de);
        if (ate) list = list.filter(f => (f.data || '') <= ate);
        if (q) list = list.filter(f => [f.descricao, f.local, f.auto, f.obs, f.motoristaNome].some(x => (x || '').toLowerCase().includes(q)));
        list.sort((a, b) => (b.data || '').localeCompare(a.data || ''));
        document.getElementById('fines-table').innerHTML = this.renderTable(list, ctx);
    },

    renderTable(fines, ctx) {
        if (!fines.length) return '<div class="empty-state"><div class="empty-icon">✅</div><h3>Nenhuma multa aqui</h3></div>';
        const isAdmin = App.userRole === 'admin';
        const fc = Utils.formatCurrency, esc = Utils.esc;
        const total = fines.reduce((s, f) => s + (Number(f.valor) || 0), 0);
        const totalCobrar = fines.reduce((s, f) => s + (Number(f.valorCobrar ?? f.valor) || 0), 0);
        return `<div class="table-container"><table class="data-table"><thead><tr><th>Placa</th><th>Data</th><th>Infração</th><th>Local</th><th class="text-right">Multa</th><th class="text-right">A cobrar</th><th>Motorista</th><th>Situação</th><th></th></tr></thead><tbody>${fines.map(f => {
            const t = ctx.trucks.find(tt => tt.id === f.truckId);
            const nome = this.driverName(f, ctx.users);
            const st = this.STATUS[f.status] || this.STATUS.pendente;
            const motCell = f.status === 'pendente'
                ? (nome ? `${esc(nome)}${f.driverId ? '' : `<br><small class="text-muted">sugerido: ${esc(f._sug?.fonte || '')}</small>`}` : '<span class="text-warning">sem fretes na data</span>')
                : esc(nome) || '—';
            const sitCell = `<span class="badge ${st.badge}">${st.label}</span>${f.status === 'cobrada' ? `<br><small class="text-muted">${f.cobradaEm ? 'acerto ' + Utils.formatDate(f.cobradaEm) : esc(f.cobradaRef || '')}</small>` : ''}`;
            return `<tr>
                <td class="font-mono font-bold">${t?.placa || '—'}</td>
                <td>${Utils.formatDate(f.data)}${f.hora ? `<br><small class="text-muted">${esc(f.hora)}</small>` : ''}</td>
                <td>${esc(f.descricao) || '—'}${f.auto ? `<br><small class="text-muted">auto ${esc(f.auto)}</small>` : ''}${f.obs ? `<br><small class="text-muted">${esc(f.obs)}</small>` : ''}</td>
                <td>${esc(f.local) || '—'}</td>
                <td class="text-right">${fc(f.valor)}</td>
                <td class="text-right font-bold">${fc(f.valorCobrar ?? f.valor)}${f.condutor === 'nao_indicado' ? `<br><small class="text-warning">não indicado ${f.fator || ''}x</small>` : f.condutor === 'indicado' ? '<br><small class="text-muted">indicado</small>' : ''}</td>
                <td>${motCell}</td>
                <td>${sitCell}</td>
                <td style="white-space:nowrap">${isAdmin ? `
                    <button class="btn btn-icon btn-secondary btn-sm" title="Editar" onclick="Pages.fines.showForm(${f.id})">✏️</button>
                    ${f.status === 'pendente' ? `<button class="btn btn-icon btn-secondary btn-sm" title="Não cobrar (empresa paga)" onclick="Pages.fines.setStatus(${f.id},'nao_cobrar')">🚫</button>` : ''}
                    ${f.status === 'nao_cobrar' ? `<button class="btn btn-icon btn-secondary btn-sm" title="Voltar para pendente" onclick="Pages.fines.setStatus(${f.id},'pendente')">↩️</button>` : ''}
                    <button class="btn btn-icon btn-sm" style="color:var(--accent-danger)" title="Excluir" onclick="Pages.fines.remove(${f.id})">🗑️</button>` : ''}</td>
            </tr>`;
        }).join('')}</tbody></table></div>
            <div class="table-footer"><span>${fines.length} multas</span><span>Multas: <strong>${fc(total)}</strong> · A cobrar: <strong>${fc(totalCobrar)}</strong></span></div>`;
    },

    async showForm(id, presetTruckId) {
        const ctx = this._ctx || await this.loadContext();
        const item = id ? ctx.fines.find(f => f.id === id) || await db.getById('fines', id) : null;
        const drivers = ctx.users.filter(u => u.role === 'motorista').sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
        const st = item?.status || 'pendente';
        const esc = Utils.esc;
        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = id ? 'Editar Multa' : 'Nova Multa';
        modal.querySelector('.modal-body').innerHTML = `
            <div class="form-row">
                <div class="form-group"><label class="form-label">Caminhão (cavalo) *</label><select class="form-control" id="f-truckId"><option value="">Selecione</option>${ctx.trucks.map(t => `<option value="${t.id}" ${(item?.truckId === t.id || presetTruckId === t.id) ? 'selected' : ''}>${t.placa}</option>`).join('')}</select></div>
                <div class="form-group"><label class="form-label">Data da infração *</label><input type="date" class="form-control" id="f-data" value="${item?.data || ''}"></div>
                <div class="form-group"><label class="form-label">Hora</label><input type="time" class="form-control" id="f-hora" value="${esc(item?.hora) || ''}"></div>
            </div>
            <div class="form-row">
                <div class="form-group" style="flex:2"><label class="form-label">Infração *</label><input type="text" class="form-control" id="f-descricao" value="${esc(item?.descricao) || ''}" placeholder="VELOCIDADE, PESAGEM, FAIXA DA DIREITA..."></div>
                <div class="form-group"><label class="form-label">Nº do auto</label><input type="text" class="form-control" id="f-auto" value="${esc(item?.auto) || ''}"></div>
            </div>
            <div class="form-group"><label class="form-label">Local</label><input type="text" class="form-control" id="f-local" value="${esc(item?.local) || ''}" placeholder="BR 101 - KM 417"></div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Valor da multa *</label><input type="number" step="0.01" class="form-control" id="f-valor" value="${item?.valor ?? ''}" oninput="Pages.fines.recalcCobrar()"></div>
                <div class="form-group"><label class="form-label">Condutor</label><select class="form-control" id="f-condutor" onchange="Pages.fines.recalcCobrar(true)">
                    <option value="" ${!item?.condutor ? 'selected' : ''}>Não informado</option>
                    <option value="indicado" ${item?.condutor === 'indicado' ? 'selected' : ''}>Indicado</option>
                    <option value="nao_indicado" ${item?.condutor === 'nao_indicado' ? 'selected' : ''}>Não indicado</option>
                </select></div>
                <div class="form-group" id="f-fator-group" style="${item?.condutor === 'nao_indicado' ? '' : 'display:none'}"><label class="form-label">Multa multiplicada</label><select class="form-control" id="f-fator" onchange="Pages.fines.recalcCobrar(true)">
                    <option value="2" ${item?.fator === 2 ? 'selected' : ''}>2x</option>
                    <option value="3" ${item?.fator !== 2 ? 'selected' : ''}>3x</option>
                </select></div>
            </div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Valor a cobrar do motorista</label><input type="number" step="0.01" class="form-control" id="f-valorCobrar" value="${item?.valorCobrar ?? item?.valor ?? ''}" ${item?.valorCobrar != null && Math.abs(item.valorCobrar - (item.valor || 0) * (item.condutor === 'nao_indicado' ? (item.fator || 3) : 1)) > 0.01 ? 'data-touched="1"' : ''} oninput="this.dataset.touched='1'"></div>
                <div class="form-group"><label class="form-label">Pontos</label><input type="number" class="form-control" id="f-pontos" value="${item?.pontos || ''}"></div>
            </div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Motorista</label><select class="form-control" id="f-driverId"><option value="">— sugerir pelos fretes da data —</option>${drivers.map(d => `<option value="${d.id}" ${item?.driverId === d.id ? 'selected' : ''}>${esc(d.nome)}${d.ativo === false ? ' (inativo)' : ''}</option>`).join('')}</select></div>
                <div class="form-group"><label class="form-label">Situação</label><select class="form-control" id="f-status" onchange="document.getElementById('f-ref-group').style.display=this.value==='cobrada'?'':'none'">
                    <option value="pendente" ${st === 'pendente' ? 'selected' : ''}>Pendente (cobrar no acerto)</option>
                    <option value="nao_cobrar" ${st === 'nao_cobrar' ? 'selected' : ''}>Não cobrar (empresa paga / recorrida)</option>
                    <option value="cobrada" ${st === 'cobrada' ? 'selected' : ''}>Já cobrada</option>
                </select></div>
            </div>
            <div class="form-group" id="f-ref-group" style="${st === 'cobrada' ? '' : 'display:none'}"><label class="form-label">Cobrada em (referência)</label><input type="text" class="form-control" id="f-cobradaRef" value="${esc(item?.cobradaRef) || ''}" placeholder="ACERTO MAIO"></div>
            ${item?.discountId ? `<p class="text-muted" style="font-size:0.8rem">Cobrada pelo desconto nº ${item.discountId} no acerto. Para desfazer, exclua o desconto no acerto do motorista: a multa volta para pendente.</p>` : ''}
            <div class="form-group"><label class="form-label">Observações</label><input type="text" class="form-control" id="f-obs" value="${esc(item?.obs) || ''}"></div>`;
        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.fines.save(${id || 'null'})">Salvar</button>`;
        App.openModal();
    },

    // Valor a cobrar = multa x fator (2x/3x quando o condutor não foi indicado), a menos que tenha sido digitado à mão
    recalcCobrar(forcar) {
        const naoInd = document.getElementById('f-condutor').value === 'nao_indicado';
        document.getElementById('f-fator-group').style.display = naoInd ? '' : 'none';
        const c = document.getElementById('f-valorCobrar');
        if (forcar) delete c.dataset.touched;
        if (c.dataset.touched) return;
        const v = parseFloat(document.getElementById('f-valor').value);
        const fator = naoInd ? parseInt(document.getElementById('f-fator').value) : 1;
        c.value = isNaN(v) ? '' : (v * fator).toFixed(2);
    },

    async save(id) {
        const g = i => document.getElementById(i).value;
        const truckId = parseInt(g('f-truckId'));
        if (!truckId) { Utils.showToast('Selecione o caminhão', 'warning'); return; }
        if (!g('f-data')) { Utils.showToast('Informe a data da infração', 'warning'); return; }
        if (!g('f-descricao').trim()) { Utils.showToast('Informe a infração', 'warning'); return; }
        const valor = parseFloat(g('f-valor')) || 0;
        const data = {
            truckId, data: g('f-data'), hora: g('f-hora') || null, auto: g('f-auto').trim() || null,
            descricao: g('f-descricao').trim(), local: g('f-local').trim(), valor,
            valorCobrar: g('f-valorCobrar') === '' ? valor : parseFloat(g('f-valorCobrar')),
            pontos: parseInt(g('f-pontos')) || 0, driverId: parseInt(g('f-driverId')) || null,
            status: g('f-status'), cobradaRef: g('f-status') === 'cobrada' ? (g('f-cobradaRef').trim() || null) : null,
            obs: g('f-obs').trim() || null,
            condutor: g('f-condutor') || null,
            fator: g('f-condutor') === 'nao_indicado' ? parseInt(g('f-fator')) : null
        };
        // Mesma multa cadastrada de novo? (mesma placa e data, e mesmo auto, ou mesma hora, ou mesma infração)
        const all = this._ctx?.fines || await db.getAll('fines');
        const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
        const dup = all.find(f => f.id !== id && f.truckId === truckId && f.data === data.data &&
            ((data.auto && f.auto && norm(f.auto) === norm(data.auto)) || (data.hora && f.hora === data.hora) || norm(f.descricao) === norm(data.descricao)));
        if (dup && !confirm(`Já existe uma multa dessa placa em ${Utils.formatDate(dup.data)}: ${dup.descricao} (${this.STATUS[dup.status || 'pendente'].label}).\n\nSalvar mesmo assim?`)) return;
        try {
            if (id) { data.id = id; await db.update('fines', data); } else { await db.add('fines', data); }
            Utils.showToast(id ? 'Multa atualizada!' : 'Multa registrada!', 'success'); App.closeModal(); App.refreshCurrentPage();
        } catch (e) { console.error(e); Utils.showToast('Erro ao salvar multa', 'error'); }
    },

    async setStatus(id, status) {
        try { await db.update('fines', { id, status }); App.refreshCurrentPage(); }
        catch (e) { Utils.showToast('Erro ao atualizar', 'error'); }
    },

    async remove(id) {
        const f = this._ctx?.fines.find(x => x.id === id);
        const msg = f?.discountId ? 'Excluir esta multa? O desconto já lançado no acerto do motorista continua lá.' : 'Excluir esta multa?';
        if (!confirm(msg)) return;
        await db.delete('fines', id); Utils.showToast('Excluída', 'success'); App.refreshCurrentPage();
    },

    // ===== No acerto do motorista =====
    async renderDriverBox(userId, dataInicio, dataFim) {
        const el = document.getElementById('dc-fines-box'); if (!el) return;
        const ctx = await this.loadContext();
        this._ctx = ctx;
        const pend = ctx.fines.filter(f => f.status === 'pendente' && (!dataFim || (f.data || '') <= dataFim));
        const dele = pend.filter(f => (f.driverId || f._sug?.id) === userId);
        const outras = pend.filter(f => !dele.includes(f));
        const fc = Utils.formatCurrency, esc = Utils.esc;
        const row = (f, mine) => {
            const t = ctx.trucks.find(tt => tt.id === f.truckId);
            const quem = mine ? (f.driverId ? 'definido na multa' : `estava no cavalo (${esc(f._sug?.fonte || '')})`) : (this.driverName(f, ctx.users) ? `sugerido: ${esc(this.driverName(f, ctx.users))}` : 'sem motorista sugerido');
            return `<tr style="border-bottom:1px solid var(--border-color)">
                <td style="padding:6px 8px"><span class="font-mono font-bold">${t?.placa || '—'}</span> ${Utils.formatDate(f.data)}${f.hora ? ' ' + esc(f.hora) : ''}<br><small class="text-muted">${esc(f.descricao)}${f.local ? ' — ' + esc(f.local) : ''} · ${quem}</small></td>
                <td style="padding:6px 8px;white-space:nowrap" class="text-right"><small class="text-muted">multa ${fc(f.valor)}${f.condutor === 'nao_indicado' ? ` · não indicado ${f.fator || ''}x` : ''}</small><br>
                    <input type="number" step="0.01" class="form-control" id="dc-fine-val-${f.id}" value="${f.valorCobrar ?? f.valor}" style="width:110px;display:inline-block;padding:2px 6px"></td>
                <td style="padding:6px 8px;white-space:nowrap"><button class="btn btn-primary btn-sm" onclick="Pages.fines.chargeInClosing(${f.id}, ${userId})">Cobrar neste acerto</button>
                    ${mine ? `<button class="btn btn-icon btn-secondary btn-sm" title="Não cobrar (empresa paga)" onclick="Pages.fines.setStatusFromClosing(${f.id}, ${userId})">🚫</button>` : ''}</td>
            </tr>`;
        };
        el.innerHTML = `
            <div class="card" style="border:1px solid ${dele.length ? 'var(--accent-danger)' : 'var(--border-color)'};margin-top:12px">
                <div class="card-header" style="background:var(--bg-secondary);padding:10px 15px">
                    <h4 style="font-size:0.9rem;margin:0;color:var(--accent-danger)">🚨 Multas pendentes deste motorista (${dele.length})</h4>
                    <button class="btn btn-secondary btn-sm" style="padding:2px 8px;font-size:0.8rem" onclick="App.navigate('fines')">Ver todas</button>
                </div>
                <div class="card-body" style="padding:0">
                    ${dele.length ? `<table style="width:100%">${dele.map(f => row(f, true)).join('')}</table>` : '<div style="padding:12px;text-align:center;color:#aaa;font-size:0.85rem">Nenhuma multa pendente com data em que ele estava no cavalo</div>'}
                    ${outras.length ? `<details style="padding:8px 12px"><summary style="cursor:pointer;font-size:0.82rem;color:var(--text-muted)">Outras multas pendentes (${outras.length}) — cobrar deste motorista mesmo assim</summary><table style="width:100%">${outras.map(f => row(f, false)).join('')}</table></details>` : ''}
                </div>
            </div>`;
    },

    async chargeInClosing(fineId, userId) {
        const f = this._ctx?.fines.find(x => x.id === fineId) || await db.getById('fines', fineId);
        if (!f || f.status !== 'pendente') { Utils.showToast('Essa multa não está mais pendente', 'warning'); return; }
        const valor = parseFloat(document.getElementById(`dc-fine-val-${fineId}`)?.value);
        if (!(valor > 0)) { Utils.showToast('Informe o valor a cobrar', 'warning'); return; }
        const dataFim = document.getElementById('dc-data-fim')?.value || Utils.isoDate();
        const placa = this._ctx?.trucks.find(t => t.id === f.truckId)?.placa || '';
        try {
            const discountId = await db.add('driverDiscounts', { userId, data: dataFim, valor, descricao: this.descontoTexto(f, placa) });
            await db.update('fines', { id: fineId, status: 'cobrada', driverId: userId, valorCobrar: valor, discountId, cobradaEm: dataFim });
            Utils.showToast('Multa lançada como desconto neste acerto', 'success');
            Pages.driverClosing.refreshData(userId);
        } catch (e) { console.error(e); Utils.showToast('Erro ao cobrar a multa', 'error'); }
    },

    async setStatusFromClosing(fineId, userId) {
        if (!confirm('Marcar esta multa como "não cobrar"? Ela passa a ser custo do caminhão.')) return;
        await db.update('fines', { id: fineId, status: 'nao_cobrar' });
        Pages.driverClosing.refreshData(userId);
    },

    // Desconto excluído no acerto: a multa ligada a ele volta a ficar pendente
    async onDiscountRemoved(discountId) {
        const { error } = await supabase.from('fines').update({ status: 'pendente', discountId: null, cobradaEm: null }).eq('discountId', discountId);
        if (error) console.error('fines onDiscountRemoved:', error);
    }
};
