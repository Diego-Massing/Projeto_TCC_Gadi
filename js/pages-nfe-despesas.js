// ===== DESPESAS RECEBIDAS (NF-e / NFS-e de pneu, peças e oficina) =====
// O Apps Script do Gmail (tools/gmail-nfe) manda as notas dos fornecedores para nfe_inbox;
// o banco marca como categoria 'despesa' tudo que não é diesel/arla (migration 023).
// Aqui cada nota vira uma ou mais despesas (truck_expenses): a placa vem da nota quando o
// fornecedor escreve (Zanotto, Dicave), senão o admin escolhe. Nota de pneu pode ser dividida
// entre várias placas. O valor entra inteiro na data da nota, mesmo se for parcelado em boletos.
// Pneu (compra, recapagem, vulcanização) vem dividido igual entre todas as placas ativas
// (decisão do usuário e do pai, 12/2026); dá para trocar por placas escolhidas à mão.
// Também lista os itens de loja das notas de posto (o que não é diesel/arla): a nota segue
// em "Notas Recebidas" para o combustível e essa parte tem situação própria (extraStatus,
// migration 024), com a placa do abastecimento já preenchida.
Pages.nfeDespesas = {
    _tab: 'pendente',
    _rows: [],
    _props: {},      // id da nota -> { nota, tipo, descricao, rateio: [{truckId, valor}], alertas }
    _trucks: [],
    _expenses: [],

    TIPOS: ['Pneus', 'Manutenção', 'Outros'],

    // Nome curto do fornecedor pela raiz do CNPJ (as filiais saem com o mesmo nome).
    FORNECEDORES: {
        '06167143': 'ATUAL PNEUS', '10158356': 'PNEUSTORE', '97201362': 'HOFF PNEUS', '87550315': 'REDE PNEU',
        '10239052': 'ZANOTTO DIESEL', '88616511': 'BRASDIESEL', '05849430': 'RONI CHAVES', '83740456': 'DICAVE',
        '60849197': 'CODEMA SCANIA', '90576356': 'DIPESUL',
    },

    esc(s) { return Pages.nfe.esc(s); },
    money(v) { return Math.round((Number(v) || 0) * 100) / 100; },

    // ---------- leitura do XML (NF-e ou NFS-e padrão nacional) ----------

    parse(xml) {
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        const one = (parent, tag) => parent?.getElementsByTagName(tag)[0]?.textContent?.trim() || '';
        const num = s => parseFloat(s) || 0;
        const inf = doc.getElementsByTagName('infNFe')[0];
        let n;
        if (inf) {
            const emit = inf.getElementsByTagName('emit')[0];
            n = {
                tipoDoc: 'NF-e', numero: one(inf, 'nNF'), data: one(inf, 'dhEmi').slice(0, 10),
                cnpj: one(emit, 'CNPJ'), emitente: one(emit, 'xFant') || one(emit, 'xNome'), emitenteNome: one(emit, 'xNome'),
                total: num(one(inf.getElementsByTagName('ICMSTot')[0], 'vNF')),
                itens: Array.from(inf.getElementsByTagName('det')).map(det => {
                    const prod = det.getElementsByTagName('prod')[0];
                    return { nome: one(prod, 'xProd'), qtd: num(one(prod, 'qCom')), valor: num(one(prod, 'vProd')) - num(one(prod, 'vDesc')),
                             combustivel: prod.getElementsByTagName('comb').length > 0 || one(prod, 'NCM') === '31021010' };
                }),
                obs: one(inf, 'infCpl'),
                parcelas: Array.from(inf.getElementsByTagName('dup')).map(d => ({ venc: one(d, 'dVenc'), valor: num(one(d, 'vDup')) })),
            };
        } else if (doc.getElementsByTagName('TNFSe')[0]) {
            // NFS-e "Prefeitura Moderna" (Codema/Scania): sem namespace, placa/KM/OS no texto adicional
            const t = doc.getElementsByTagName('TNFSe')[0];
            const prest = t.getElementsByTagName('PrestadorServico')[0];
            const obs = one(t, 'InformacoesAdicionaisFisco');
            const os = (obs.match(/ORDEM DE SERVICO:\s*(\d+)/i) || [])[1];
            n = {
                tipoDoc: 'NFS-e', numero: one(t, 'NumeroNFSe'), data: one(t, 'DataHoraEmissaoNFSe').slice(0, 10),
                cnpj: one(prest, 'CpfCnpj'), emitente: one(prest, 'RazaoSocial'),
                total: num(one(t.getElementsByTagName('ValoresNota')[0], 'TotalValorNominalNota')),
                itens: Array.from(t.getElementsByTagName('ServicosPrestados')).map(sp => ({
                    nome: `Serviço de oficina${os ? ' OS ' + os : ''} (${one(sp, 'DescricaoServico')})`,
                    qtd: num(one(sp, 'Quantidade')) || 1, valor: num(one(sp, 'ValorLiquido')) || num(one(sp, 'ValorServico')),
                })),
                obs, parcelas: [],
            };
        } else {
            const dps = doc.getElementsByTagName('infDPS')[0];
            if (!dps) return null;
            const nfse = doc.getElementsByTagName('infNFSe')[0];
            const emit = nfse?.getElementsByTagName('emit')[0];
            const prest = dps.getElementsByTagName('prest')[0];
            const vLiq = nfse ? one(nfse.getElementsByTagName('valores')[0], 'vLiq') : '';
            const total = vLiq ? num(vLiq) : num(one(dps, 'vServ')) - num(one(dps, 'vDescIncond'));
            n = {
                tipoDoc: 'NFS-e', numero: (nfse && one(nfse, 'nNFSe')) || one(dps, 'nDPS'), data: one(dps, 'dhEmi').slice(0, 10),
                cnpj: one(emit, 'CNPJ') || one(prest, 'CNPJ'), emitente: one(emit, 'xNome') || one(prest, 'xNome'),
                total, itens: [{ nome: one(dps, 'xDescServ'), qtd: 1, valor: total }],
                obs: one(dps, 'xInfComp'), parcelas: [],
            };
        }
        n.fornecedor = this.FORNECEDORES[(n.cnpj || '').slice(0, 8)] || n.emitente.replace(/^\d+\s*-\s*/, '') || `CNPJ ${n.cnpj}`;
        const texto = `${n.obs} ${n.itens.map(i => i.nome).join(' ')}`;
        n.placa = ((texto.match(/PLACA:?\s*([A-Z]{3}[-\s]?\d[A-Z0-9]\d{2})/i) || [])[1] || '').replace(/[-\s]/g, '').toUpperCase();
        // KM só junto com placa: sem ela, "KM" costuma ser endereço de entrega (BR386, KM 435,5)
        n.km = n.placa ? parseInt(((n.obs.match(/\b(?:KM|KILOMETRAGEM):?\s*([\d.]+)/i) || [])[1] || '').split('.')[0]) || 0 : 0;
        return n;
    },

    descricao(n) {
        const d = n.itens.map(i => `${i.qtd > 1 ? Utils.formatNumber(i.qtd, 0) + 'x ' : ''}${i.nome}`).join('; ');
        return d.length > 180 ? d.slice(0, 177) + '...' : d;
    },

    propose(row) {
        const n = this.parse(row.xml);
        if (!n) return { erro: 'XML ilegível' };
        if (row.extra) return this.proposeExtra(row, n);
        Pages.nfe._trucks = this._trucks; // reaproveita a busca de placa com erro de digitação
        let truck = null;
        if (n.placa) truck = Pages.nfe.matchTruck(n.placa).truck;
        if (!truck) { // placa escrita sem o rótulo "PLACA:" em algum lugar do texto
            const txt = `${n.obs} ${n.itens.map(i => i.nome).join(' ')}`.toUpperCase().replace(/[-\s]/g, '');
            const achadas = this._trucks.filter(t => txt.includes(t.placa.toUpperCase().replace(/[-\s]/g, '')));
            if (achadas.length === 1) truck = achadas[0];
        }
        const pneu = /PNEU|RECAP|RECAUCH|VULC|BANDA|CARCA/i.test(`${n.fornecedor} ${n.itens.map(i => i.nome).join(' ')}`);
        const p = {
            nota: n, tipo: pneu ? 'Pneus' : 'Manutenção', descricao: this.descricao(n),
            rateio: [{ truckId: truck?.id || null, valor: this.money(n.total) }], alertas: [],
            frota: pneu, // true = divide igual entre todas as placas ativas
        };
        if (n.placa && !truck) p.alertas.push(`Placa ${n.placa} da nota não está cadastrada`);
        if (n.placa && truck && truck.placa.replace(/[-\s]/g, '') !== n.placa) p.alertas.push(`Placa da nota ${n.placa} → sugerido ${truck.placa}`);
        if (n.parcelas.length > 1) p.alertas.push(`Parcelado em ${n.parcelas.length} boletos (${n.parcelas.map(x => Utils.formatDate(x.venc).slice(0, 5)).join(', ')}) — entra o total na data da nota`);
        const dup = this._expenses.find(e => (e.obs || '').includes(row.chave)
            || (Math.abs((e.valor || 0) - n.total) < 1 && Math.abs(new Date(e.data + 'T12:00:00') - new Date(n.data + 'T12:00:00')) <= 10 * 86400000));
        if (dup) p.alertas.push(`Pode já estar lançada: ${Utils.formatDate(dup.data)} · ${this.placa(dup.truckId)} · ${dup.fornecedor || dup.tipo} · ${Utils.formatCurrency(dup.valor)}`);
        return p;
    },

    // Itens de loja de uma nota de posto: só o que não é diesel/arla, na placa do abastecimento.
    proposeExtra(row, n) {
        n.itens = n.itens.filter(i => !i.combustivel);
        n.total = this.money(n.itens.reduce((s, i) => s + i.valor, 0));
        n.fornecedor = Pages.nfe.postoNome(n);
        n.parcelas = [];
        Pages.nfe._trucks = this._trucks;
        const truckId = this._fuelTruck[row.fuelingIds?.[0]] || (n.placa && Pages.nfe.matchTruck(n.placa).truck?.id) || null;
        const manut = /OLEO|ÓLEO|FILTRO|LUBRIF|LAMPADA|LÂMPADA|PALHETA|FUSIVEL|ABRACADEIRA|ABRAÇADEIRA/i.test(n.itens.map(i => i.nome).join(' '));
        const p = {
            nota: n, extra: true, tipo: manut ? 'Manutenção' : 'Outros', descricao: this.descricao(n),
            rateio: [{ truckId, valor: n.total }], alertas: [], frota: false,
        };
        p.alertas.push(row.status === 'aprovada' || row.status === 'ja_lancada'
            ? 'Itens da loja numa nota de abastecimento — o diesel/arla já foi lançado em Abastecimentos'
            : `Itens da loja numa nota de abastecimento — o diesel/arla está em Notas Recebidas (${row.status})`);
        if (!truckId) p.alertas.push('Placa não encontrada na nota — escolha');
        return p;
    },

    placa(truckId) { return this._trucks.find(t => t.id === truckId)?.placa || '—'; },

    // ---------- tela ----------

    async render() {
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row">
                <div><h1 class="page-title">Despesas Recebidas</h1><p class="page-subtitle">Notas de pneu, peças e oficina que chegam por e-mail — escolha a placa (ou divida entre várias) e lance como despesa</p></div>
                <div class="btn-group">
                    <input type="file" id="nfed-file" accept=".xml" multiple style="display:none" onchange="Pages.nfeDespesas.uploadFiles(this.files)">
                    <button class="btn btn-secondary" onclick="document.getElementById('nfed-file').click()">📎 Importar XML</button>
                </div>
            </div></div>
            <div class="page-body">
                <div class="tabs">${[['pendente', 'Pendentes'], ['aprovada', 'Lançadas'], ['ignorada', 'Ignoradas']]
                    .map(([k, l]) => `<button class="tab-btn ${this._tab === k ? 'active' : ''}" onclick="Pages.nfeDespesas.setTab('${k}')">${l}</button>`).join('')}</div>
                <div id="nfed-list"><div class="empty-state"><h3>Carregando...</h3></div></div>
            </div>`;
        await this.load();
    },

    async setTab(tab) { this._tab = tab; await this.render(); },

    async load() {
        const cols = 'id, chave, status, xml, "emitenteNome", "dataEmissao", "valorTotal", "expenseIds", "fuelingIds", "extraStatus", "extraExpenseIds", origem';
        const [inbox, extras, trucks, expenses] = await Promise.all([
            supabase.from('nfe_inbox').select(cols).eq('categoria', 'despesa').eq('status', this._tab)
                .order('dataEmissao', { ascending: false }).limit(500),
            supabase.from('nfe_inbox').select(cols).eq('categoria', 'combustivel').eq('extraStatus', this._tab)
                .order('dataEmissao', { ascending: false }).limit(500),
            db.getAll('trucks'), db.getAll('truckExpenses'),
        ]);
        const erro = inbox.error || extras.error;
        if (erro) { Utils.showToast('Erro ao carregar notas: ' + erro.message, 'error'); return; }
        // Itens de loja: mesma linha da nota de posto, mas com a situação e as despesas da parte "extra".
        const ext = extras.data.map(r => ({ ...r, extra: true, expenseIds: r.extraExpenseIds }));
        const fids = ext.flatMap(r => r.fuelingIds || []);
        this._fuelTruck = {};
        if (fids.length) {
            const { data } = await supabase.from('fuelings').select('id, "truckId"').in('id', fids);
            (data || []).forEach(f => { this._fuelTruck[f.id] = f.truckId; });
        }
        this._rows = [...inbox.data, ...ext].sort((a, b) => (b.dataEmissao || '').localeCompare(a.dataEmissao || ''));
        this._trucks = trucks.slice().sort((a, b) => a.placa.localeCompare(b.placa)); this._expenses = expenses;
        this._props = {};
        for (const r of this._rows) this._props[r.id] = this.propose(r);
        this.draw();
    },

    draw() {
        document.getElementById('nfed-list').innerHTML = this._tab === 'pendente' ? this.renderPending() : this.renderDone();
    },

    soma(p) { return this.money(p.rateio.reduce((s, r) => s + (Number(r.valor) || 0), 0)); },

    ativos() { return this._trucks.filter(t => (t.status || 'ativo') === 'ativo'); },

    // Partes iguais em centavos; o que sobra da divisão fica na primeira placa.
    partes(total, n) {
        const cents = Math.round(total * 100), parte = Math.floor(cents / n);
        return Array.from({ length: n }, (_, i) => (parte + (i === 0 ? cents - parte * n : 0)) / 100);
    },

    rateioFrota(p) {
        const ts = this.ativos(), vs = this.partes(p.nota.total, ts.length);
        return ts.map((t, i) => ({ truckId: t.id, valor: vs[i] }));
    },

    renderPending() {
        if (!this._rows.length) return '<div class="empty-state"><div class="empty-icon">📭</div><h3>Nenhuma nota de despesa pendente</h3></div>';
        const truckOpts = sel => `<option value="">— placa —</option>` + this._trucks.map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${this.esc(t.placa)}</option>`).join('');
        const cards = this._rows.map(r => {
            const p = this._props[r.id];
            if (p.erro) return `<div class="card mb-2"><div class="card-body">${this.esc(r.chave)} — ${p.erro} <button class="btn btn-sm btn-secondary" onclick="Pages.nfeDespesas.ignorar(${r.id})">Ignorar</button></div></div>`;
            const n = p.nota, soma = this.soma(p), diff = this.money(n.total - soma);
            const rateio = p.rateio.map((x, i) => `
                <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px">
                    <select class="form-control" style="width:130px" onchange="Pages.nfeDespesas.setRateio(${r.id}, ${i}, 'truckId', this.value)">${truckOpts(x.truckId)}</select>
                    <input type="number" step="0.01" class="form-control" style="width:130px" value="${x.valor}" onchange="Pages.nfeDespesas.setRateio(${r.id}, ${i}, 'valor', this.value)">
                    ${p.rateio.length > 1 ? `<button class="btn btn-sm btn-icon" title="Tirar esta placa" onclick="Pages.nfeDespesas.removeRateio(${r.id}, ${i})">✖</button>` : ''}
                </div>`).join('');
            return `<div class="card mb-2"><div class="card-body">
                <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start">
                    <div>
                        <div>${p.extra ? '<span class="badge badge-info" style="margin-right:6px">⛽ itens da loja do posto</span>' : ''}<strong>${this.esc(n.fornecedor)}</strong> <span class="text-muted">· ${n.tipoDoc} ${this.esc(n.numero)} · ${Utils.formatDate(n.data)}</span></div>
                        <details style="margin-top:4px"><summary class="text-muted" style="cursor:pointer;font-size:.85rem">${n.itens.length} ${n.itens.length > 1 ? 'itens' : 'item'}${n.placa ? ` · placa na nota: ${this.esc(n.placa)}` : ''}${n.km ? ` · KM ${Utils.formatNumber(n.km)}` : ''}</summary>
                            <div style="font-size:.85rem;margin-top:4px">${n.itens.map(i => `<div>${Utils.formatNumber(i.qtd, i.qtd % 1 ? 2 : 0)} × ${this.esc(i.nome)} — ${Utils.formatCurrency(i.valor)}</div>`).join('')}
                            ${n.obs ? `<div class="text-muted" style="margin-top:4px">${this.esc(n.obs.slice(0, 400))}</div>` : ''}</div></details>
                    </div>
                    <div style="font-size:1.25rem;font-weight:700">${Utils.formatCurrency(n.total)}</div>
                </div>
                ${p.alertas.map(a => `<div class="badge badge-warning" style="white-space:normal;margin:6px 4px 0 0">⚠️ ${this.esc(a)}</div>`).join('')}
                <div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:12px">
                    <div class="form-group" style="margin:0"><label class="form-label">Tipo</label>
                        <select class="form-control" onchange="Pages.nfeDespesas.setField(${r.id}, 'tipo', this.value)">${this.TIPOS.map(t => `<option ${t === p.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
                    <div class="form-group" style="margin:0;flex:1;min-width:240px"><label class="form-label">Descrição</label>
                        <input class="form-control" value="${this.esc(p.descricao)}" onchange="Pages.nfeDespesas.setField(${r.id}, 'descricao', this.value)"></div>
                </div>
                ${p.frota ? `<div style="margin-top:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                    <span>🛞 Dividido igual entre as <strong>${this.ativos().length} placas ativas</strong> — ${Utils.formatCurrency(this.partes(n.total, this.ativos().length).at(-1))} cada</span>
                    <button class="btn btn-sm btn-secondary" onclick="Pages.nfeDespesas.escolherPlacas(${r.id})">Escolher placas</button>
                </div>` : `<div style="margin-top:12px">
                    <label class="form-label">Placa${p.rateio.length > 1 ? 's e valor de cada uma' : ''}</label>
                    ${rateio}
                    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                        <button class="btn btn-sm btn-secondary" onclick="Pages.nfeDespesas.addRateio(${r.id})">＋ Dividir com outra placa</button>
                        ${p.rateio.length > 1 ? `<button class="btn btn-sm btn-secondary" onclick="Pages.nfeDespesas.dividirIgual(${r.id})">÷ Dividir igual</button>` : ''}
                        ${diff ? `<span class="text-danger" style="font-size:.85rem">Soma ${Utils.formatCurrency(soma)} — ${diff > 0 ? 'faltam' : 'sobram'} ${Utils.formatCurrency(Math.abs(diff))}</span>` : ''}
                        <button class="btn btn-sm btn-secondary" onclick="Pages.nfeDespesas.dividirFrota(${r.id})">🛞 Dividir entre toda a frota</button>
                    </div>
                </div>`}
                <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
                    <button class="btn btn-sm btn-secondary" onclick="Pages.nfeDespesas.ignorar(${r.id})">🚫 Ignorar</button>
                    <button class="btn btn-sm btn-success" onclick="Pages.nfeDespesas.aprovar(${r.id})">✅ Lançar despesa${p.frota || p.rateio.length > 1 ? 's' : ''}</button>
                </div>
            </div></div>`;
        }).join('');
        return `${cards}<div class="table-footer"><span>${this._rows.length} notas pendentes · ${Utils.formatCurrency(this._rows.reduce((s, r) => s + (this._props[r.id].nota?.total || 0), 0))}</span></div>`;
    },

    renderDone() {
        if (!this._rows.length) return '<div class="empty-state"><div class="empty-icon">📭</div><h3>Nenhuma nota</h3></div>';
        const lancadas = this._tab === 'aprovada';
        return `<div class="table-container"><table class="data-table"><thead><tr><th>Data</th><th>Fornecedor</th><th>Nota</th><th>Total</th>${lancadas ? '<th>Lançado em</th>' : ''}<th></th></tr></thead><tbody>
            ${this._rows.map(r => {
                const n = this._props[r.id].nota;
                const exps = this._expenses.filter(e => (r.expenseIds || []).includes(e.id));
                return `<tr>
                    <td>${Utils.formatDate(n?.data || (r.dataEmissao || '').slice(0, 10))}</td><td>${this.esc(n?.fornecedor || r.emitenteNome)}</td>
                    <td>${n ? `${n.tipoDoc} ${this.esc(n.numero)}` : '—'}</td><td>${Utils.formatCurrency(n ? n.total : r.valorTotal)}${r.extra ? ' <span class="text-muted">(itens da loja)</span>' : ''}</td>
                    ${lancadas ? `<td>${exps.map(e => `${this.placa(e.truckId)} ${Utils.formatCurrency(e.valor)} <span class="text-muted">(${this.esc(e.tipo)})</span>`).join('<br>') || '<span class="text-muted">despesa excluída</span>'}</td>` : ''}
                    <td><button class="btn btn-sm btn-secondary" onclick="Pages.nfeDespesas.desfazer(${r.id})">↩️ ${lancadas ? 'Desfazer lançamento' : 'Voltar p/ pendente'}</button></td>
                </tr>`;
            }).join('')}</tbody></table></div>
            <div class="table-footer"><span>${this._rows.length} notas</span></div>`;
    },

    // ---------- edição ----------

    setField(id, field, value) {
        const p = this._props[id];
        p[field] = value;
        if (field === 'tipo') { p.frota = value === 'Pneus'; this.draw(); }
    },

    dividirFrota(id) { this._props[id].frota = true; this.draw(); },

    // Sai do modo frota com todas as placas já preenchidas, para tirar ou mudar alguma.
    escolherPlacas(id) {
        const p = this._props[id];
        p.rateio = this.rateioFrota(p);
        p.frota = false;
        this.draw();
    },

    setRateio(id, i, field, value) {
        const p = this._props[id];
        p.rateio[i][field] = field === 'truckId' ? (parseInt(value) || null) : this.money(value);
        this.draw();
    },

    addRateio(id) {
        const p = this._props[id];
        p.rateio.push({ truckId: null, valor: 0 });
        this.dividirIgual(id);
    },

    removeRateio(id, i) {
        const p = this._props[id];
        p.rateio.splice(i, 1);
        if (p.rateio.length === 1) p.rateio[0].valor = this.money(p.nota.total);
        this.draw();
    },

    // Divide o total em partes iguais; os centavos que sobram ficam na primeira placa.
    dividirIgual(id) {
        const p = this._props[id], vs = this.partes(p.nota.total, p.rateio.length);
        p.rateio.forEach((r, i) => { r.valor = vs[i]; });
        this.draw();
    },

    // ---------- ações ----------

    async setStatus(id, status, expenseIds = null) {
        const row = this._rows.find(r => r.id === id);
        const upd = row?.extra ? { extraStatus: status, extraExpenseIds: expenseIds } : { status, expenseIds };
        const { error } = await supabase.from('nfe_inbox').update({ ...upd, updated_at: new Date().toISOString() }).eq('id', id);
        if (error) throw error;
    },

    async aprovar(id) {
        const p = this._props[id], row = this._rows.find(r => r.id === id), n = p.nota;
        if (p.frota) p.rateio = this.rateioFrota(p);
        if (p.rateio.some(r => !r.truckId)) { Utils.showToast('Escolha a placa', 'warning'); return; }
        if (new Set(p.rateio.map(r => r.truckId)).size !== p.rateio.length) { Utils.showToast('A mesma placa aparece duas vezes', 'warning'); return; }
        if (p.rateio.some(r => !(r.valor > 0))) { Utils.showToast('Valor de cada placa tem que ser maior que zero', 'warning'); return; }
        if (Math.abs(this.soma(p) - n.total) > 0.009) { Utils.showToast(`A soma das placas (${Utils.formatCurrency(this.soma(p))}) não bate com o total da nota (${Utils.formatCurrency(n.total)})`, 'warning'); return; }
        const dividida = p.frota ? ` — dividida igual entre as ${p.rateio.length} placas da frota (total ${Utils.formatCurrency(n.total)})`
            : p.rateio.length > 1 ? ` — dividida entre ${p.rateio.map(r => this.placa(r.truckId)).join(', ')} (total ${Utils.formatCurrency(n.total)})` : '';
        const obs = `${n.tipoDoc} ${n.numero}${n.km ? ` · KM ${n.km}` : ''}${dividida} · chave ${row.chave}`;
        const ids = [];
        try {
            for (const r of p.rateio) {
                ids.push(await db.add('truckExpenses', {
                    truckId: r.truckId, data: n.data, tipo: p.tipo, valor: r.valor,
                    descricao: p.descricao, fornecedor: n.fornecedor, obs,
                }));
            }
            await this.setStatus(id, 'aprovada', ids);
            Utils.showToast(ids.length > 1 ? `${ids.length} despesas lançadas` : 'Despesa lançada!', 'success');
            await this.load();
        } catch (e) {
            console.error(e);
            for (const eid of ids) { try { await db.delete('truckExpenses', eid); } catch (_) { /* segue desfazendo */ } }
            Utils.showToast('Erro ao lançar: ' + e.message, 'error');
        }
    },

    async ignorar(id) {
        try {
            await this.setStatus(id, 'ignorada');
            Utils.showToast('Nota ignorada — fica na aba "Ignoradas" se precisar voltar', 'success');
            await this.load();
        } catch (e) { console.error(e); Utils.showToast('Erro ao ignorar: ' + e.message, 'error'); }
    },

    // Lançada: apaga as despesas criadas por ela e volta para pendente.
    async desfazer(id) {
        const row = this._rows.find(r => r.id === id);
        const ids = row.expenseIds || [];
        if (ids.length && !confirm(`Excluir ${ids.length > 1 ? `as ${ids.length} despesas lançadas` : 'a despesa lançada'} por esta nota e voltar ela para pendentes?`)) return;
        try {
            for (const eid of ids) await db.delete('truckExpenses', eid);
            await this.setStatus(id, 'pendente', null);
            Utils.showToast('Nota voltou para pendentes', 'success');
            await this.load();
        } catch (e) { console.error(e); Utils.showToast('Erro: ' + e.message, 'error'); }
    },

    async uploadFiles(files) {
        const res = { nova: 0, repetida: 0, outras: [] };
        for (const file of files) {
            const { data, error } = await supabase.rpc('nfe_upload', { p_xml: await file.text() });
            if (error) res.outras.push(`${file.name}: ${error.message}`);
            else if (data === 'nova' || data === 'repetida') res[data]++;
            else res.outras.push(`${file.name}: ${data}`);
        }
        document.getElementById('nfed-file').value = '';
        Utils.showToast(`${res.nova} nova(s), ${res.repetida} já existia(m)${res.outras.length ? `, ${res.outras.length} recusada(s)` : ''}`, res.outras.length ? 'warning' : 'success');
        if (res.outras.length) console.warn('Notas recusadas:', res.outras);
        this._tab = 'pendente';
        await this.render();
    },
};
