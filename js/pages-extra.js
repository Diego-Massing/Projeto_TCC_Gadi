// ===== HISTÓRICO DE PNEUS (trocas por eixo) =====
// Cada registro é uma TROCA (ex.: 2 dianteiros Dunlop novos, 498.026 km). Mostra a situação atual de
// cada eixo (km rodado desde a última troca, pelo KM da abastecida mais recente), quanto cada jogo
// durou até a troca seguinte no mesmo eixo e a média por marca. Só histórico: o custo de pneu entra
// pelas Despesas da Frota.
Pages.tiresAnalytics = {
    EIXOS: { dianteira: 'Dianteira', tracao: 'Tração', truck: 'Truck', carreta: 'Carreta', varios: 'Vários eixos' },
    COND: { novo: 'Novo', recapado: 'Recapado', usado: 'Usado' },
    _changes: [], _trucks: [], _kmAtual: {},

    // Diferença de KM tratando o hodômetro de 6 dígitos que vira (999.999 -> 0)
    kmDiff(de, ate) {
        if (de == null || ate == null) return null;
        let d = ate - de;
        if (d < 0 && d + 1000000 > 0 && d + 1000000 < 400000) d += 1000000;
        return d >= 0 && d < 400000 ? d : null;
    },

    // Trocas, caminhões e KM atual (abastecida mais recente). Também usado pela aba Pneus do caminhão.
    async carregar() {
        const [trucks, ch, fu] = await Promise.all([
            db.getAll('trucks'),
            supabase.from('tire_changes').select('*').order('data', { ascending: false }).order('id', { ascending: false }),
            supabase.from('fuelings').select('"truckId", data, km').gt('km', 0).order('data', { ascending: false }).order('km', { ascending: false }).limit(2000)
        ]);
        if (ch.error) { Utils.showToast('Erro ao carregar trocas de pneus: ' + ch.error.message, 'error'); return false; }
        this._trucks = trucks;
        this._changes = ch.data || [];
        this._kmAtual = {};
        for (const f of fu.data || []) if (!this._kmAtual[f.truckId]) this._kmAtual[f.truckId] = { km: f.km, data: f.data };
        this.calcDuracoes();
        return true;
    },

    async render() {
        if (!(await this.carregar())) return;

        if (App.currentPage !== 'tires-analytics') return; // trocou de tela enquanto carregava: não desenhar por cima
        const admin = App.userRole === 'admin';
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row">
                <div><h1 class="page-title">🛞 Histórico de Pneus</h1><p class="page-subtitle">Trocas por eixo, km rodado desde a última troca e quanto cada jogo durou</p></div>
                ${admin ? '<button class="btn btn-primary" onclick="Pages.tiresAnalytics.showForm()">+ Registrar troca</button>' : ''}
            </div></div>
            <div class="page-body">
                <div class="filter-bar">
                    <div class="form-group"><label class="form-label">Placa</label><select class="form-control" id="ta-truck" onchange="Pages.tiresAnalytics.refresh()"><option value="">Todas</option>${this._trucks.map(t => `<option value="${t.id}">${Utils.esc(t.placa)}</option>`).join('')}</select></div>
                    <div class="form-group"><label class="form-label">Eixo</label><select class="form-control" id="ta-eixo" onchange="Pages.tiresAnalytics.refresh()"><option value="">Todos</option>${Object.entries(this.EIXOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
                </div>
                <div id="ta-content"></div>
            </div>`;
        this.refresh();
    },

    // Eixos que a troca cobriu. "Vários eixos" vem da planilha em texto livre ("2x diant e tracao",
    // "TRUCK E TRAÇÃO", "12 PNEUS"): lê o texto; sem pista, não conta para nenhum eixo.
    eixosDe(c) {
        if (c.eixo !== 'varios') return [c.eixo];
        const t = (c.obs || '').toLowerCase();
        const out = [];
        if (/diant/.test(t)) out.push('dianteira');
        if (/tra[cç]/.test(t)) out.push('tracao');
        if (/truck/.test(t)) out.push('truck');
        if (!out.length && (c.quantidade || 0) >= 10) out.push('dianteira', 'tracao', 'truck');
        return out;
    },

    // Para cada troca: quantos km aquele jogo rodou até a próxima troca do mesmo eixo na mesma placa.
    // _naMedia: se essa duração entra nas médias. Automático = entra se não passar do limite do eixo
    // (dobro da mediana); naMedia salvo na troca (true/false) manda.
    calcDuracoes() {
        const porGrupo = {};
        for (const c of this._changes) for (const e of this.eixosDe(c)) (porGrupo[c.truckId + '|' + e] ||= []).push(c);
        for (const c of this._changes) { c._proxima = null; c._durou = null; c._naMedia = false; }
        for (const list of Object.values(porGrupo)) {
            list.sort((a, b) => a.data.localeCompare(b.data) || a.id - b.id);
            list.forEach((c, i) => {
                if (c.eixo === 'varios') return; // a duração fica nas trocas de um eixo só
                const prox = list[i + 1];
                c._proxima = prox || null;
                c._durou = prox ? this.kmDiff(c.km, prox.km) : null;
            });
        }
        this._limites = {};
        for (const eixo of ['dianteira', 'tracao', 'truck', 'carreta']) {
            const ds = this._changes.filter(c => c.eixo === eixo && c._durou != null).map(c => c._durou).sort((a, b) => a - b);
            this._limites[eixo] = ds.length >= 3 ? 2 * ds[Math.floor(ds.length / 2)] : null;
        }
        for (const c of this._changes) {
            if (c._durou == null) continue;
            const lim = this._limites[c.eixo];
            c._naMedia = c.naMedia != null ? c.naMedia : !(lim && c._durou > lim);
        }
    },

    // Acima disso, um jogo desse eixo quase certamente teve uma troca no meio que não foi registrada
    limiteEixo(eixo) { return this._limites?.[eixo] || null; },

    ultimaTroca(truckId, eixo) {
        return this._changes.find(c => c.truckId === truckId && this.eixosDe(c).includes(eixo)); // _changes já vem da mais nova para a mais antiga
    },

    filtrados() {
        const tid = parseInt(document.getElementById('ta-truck')?.value) || null;
        const eixo = document.getElementById('ta-eixo')?.value || '';
        return this._changes.filter(c => (!tid || c.truckId === tid) && (!eixo || c.eixo === eixo));
    },

    refresh() {
        const el = document.getElementById('ta-content');
        if (!el) return;
        const list = this.filtrados();
        el.innerHTML = this._changes.length
            ? this.renderSituacao() + this.renderDurabilidade(list) + this.renderTabela(list)
            : `<div class="empty-state"><div class="empty-icon">🛞</div><h3>Nenhuma troca registrada</h3><p>Registre a troca de pneus de cada eixo para acompanhar quanto cada jogo dura.</p></div>`;
    },

    placa(id) { return this._trucks.find(t => t.id === id)?.placa || '—'; },

    // Média de km que um jogo dura, por eixo e condição (novo/recapado), na frota toda
    mediaFrota(eixo, condicao) {
        const ds = this._changes.filter(c => c.eixo === eixo && (!condicao || c.condicao === condicao) && c._durou != null && c._naMedia).map(c => c._durou);
        return ds.length >= 2 ? Math.round(ds.reduce((s, d) => s + d, 0) / ds.length) : null;
    },

    // O maior jogo já medido naquele eixo (qualquer marca/tipo) na frota
    maiorFrota(eixo) {
        const ds = this._changes.filter(c => c.eixo === eixo && c._durou != null && c._naMedia).map(c => c._durou);
        return ds.length ? Math.max(...ds) : null;
    },

    // Situação de cada eixo de um caminhão. alerta = já rodou mais que o dobro do normal do eixo
    // (mediana da frota): quase certo que houve troca e ela não foi registrada.
    situacao(truckId) {
        const atual = this._kmAtual[truckId];
        return ['dianteira', 'tracao', 'truck', 'carreta'].map(eixo => {
            const ult = this.ultimaTroca(truckId, eixo);
            if (!ult) return { eixo, ult: null };
            const rodou = atual ? this.kmDiff(ult.km, atual.km) : null;
            const media = ult.eixo === 'varios' ? this.mediaFrota(eixo, null) : (this.mediaFrota(eixo, ult.condicao) || this.mediaFrota(eixo, null));
            const maior = this.maiorFrota(eixo);
            const limite = this.limiteEixo(eixo);
            return { eixo, ult, rodou, media, maior, limite, alerta: rodou != null && limite > 0 && rodou > limite };
        });
    },

    alertas(truckId) {
        return this._trucks.filter(t => !truckId || t.id === truckId)
            .flatMap(t => this.situacao(t.id).filter(s => s.alerta).map(s => ({ ...s, truck: t })));
    },

    renderAlertas(truckId) {
        const al = this.alertas(truckId);
        if (!al.length) return '';
        const fn = n => Utils.formatNumber(n);
        return `<div class="card mb-3" style="border-left:4px solid var(--accent-warning)"><div class="card-body" style="padding:12px 16px">
            ⚠️ <strong>${al.length === 1 ? '1 eixo com provável troca não registrada' : al.length + ' eixos com provável troca não registrada'}</strong>
            <ul style="margin:6px 0 0 18px;font-size:.85rem">${al.map(a => `<li><span class="font-mono font-bold">${Utils.esc(a.truck.placa)}</span> ${this.EIXOS[a.eixo].toLowerCase()}: ${fn(a.rodou)} km desde ${Utils.formatDate(a.ult.data)} (o normal desse eixo na frota vai até ~${fn(a.limite / 2)} km)</li>`).join('')}</ul>
            <div class="text-muted" style="font-size:.78rem;margin-top:4px">Se a troca foi feita, registre com a data e o KM aproximados. Se só der para registrar a próxima troca, o formulário pergunta se o intervalo longo entra na média. Se o jogo realmente continua rodando, ignore.</div>
        </div></div>`;
    },

    renderSituacao() {
        const tid = parseInt(document.getElementById('ta-truck')?.value) || null;
        const trucks = this._trucks.filter(t => !tid || t.id === tid);
        const fn = n => Utils.formatNumber(n), esc = Utils.esc;
        return `<h3 class="ta-titulo">Situação atual</h3>
            <p class="text-muted" style="font-size:.8rem;margin:-6px 0 10px">KM rodado desde a última troca de cada eixo. Verde: abaixo de 80% da média da frota para o mesmo tipo de jogo; amarelo: perto da média; vermelho: já passou da média.</p>
            ${this.renderAlertas(tid)}
            <div class="ta-grid">${trucks.map(t => this.renderCard(t)).join('')}</div>`;
    },

    renderCard(t) {
        const fn = n => Utils.formatNumber(n), esc = Utils.esc;
        const linha = s => {
            const { eixo, ult, rodou, media, alerta } = s;
            if (!ult) return eixo === 'dianteira' || eixo === 'tracao'
                ? `<div class="ta-eixo"><span class="ta-eixo-nome">${this.EIXOS[eixo]}</span><span class="text-muted">sem troca registrada</span></div>` : '';
            const pct = rodou != null && media ? rodou / media : null;
            const cor = pct == null ? 'var(--text-secondary)' : pct >= 1 ? 'var(--accent-danger)' : pct >= 0.8 ? 'var(--accent-warning)' : 'var(--accent-success)';
            return `<div class="ta-eixo">
                <span class="ta-eixo-nome">${this.EIXOS[eixo]}</span>
                <span>${Utils.formatDate(ult.data)}${ult.eixo === 'varios' ? ' <small class="text-muted">(vários eixos)</small>' : ''}${ult.dataAprox ? ' <small class="text-muted" title="A planilha só dizia o mês">(aprox.)</small>' : ''} · ${[esc(ult.marca), this.COND[ult.condicao]].filter(Boolean).join(' ') || '—'}</span>
                <span style="font-weight:700;color:${cor}" title="${media ? 'Média da frota para ' + this.EIXOS[eixo].toLowerCase() + (ult.condicao ? ' ' + this.COND[ult.condicao].toLowerCase() : '') + ': ' + fn(media) + ' km' : ''}">${rodou != null ? fn(rodou) + ' km' : (ult.km ? '—' : 'KM da troca não informado')}</span>
                ${alerta ? `<span class="ta-alerta" title="Já rodou mais que o dobro do normal desse eixo na frota">⚠️ provável troca não registrada</span>` : ''}
            </div>`;
        };
        const atual = this._kmAtual[t.id];
        return `<div class="card ta-card"><div class="card-body">
            <div class="ta-card-head"><span class="font-mono font-bold" style="cursor:pointer" onclick="App.navigate('truck-detail',${t.id})">${esc(t.placa)}</span>
            <small class="text-muted">${atual ? 'KM atual ' + fn(atual.km) + ' (' + Utils.formatDate(atual.data).slice(0, 5) + ')' : 'sem abastecida com KM'}</small></div>
            ${this.situacao(t.id).map(linha).join('')}
        </div></div>`;
    },

    // Aba Pneus do detalhe do caminhão: situação dos eixos, aviso e as trocas daquela placa
    renderResumoCaminhao(truckId) {
        const t = this._trucks.find(x => x.id === truckId);
        if (!t) return '<p class="text-muted">Carregando...</p>';
        const list = this._changes.filter(c => c.truckId === truckId);
        const admin = App.userRole === 'admin';
        return `<div class="d-flex justify-between align-center mb-2">
                <h3>🛞 Pneus</h3>
                <div>${admin ? `<button class="btn btn-primary btn-sm" onclick="Pages.tiresAnalytics.showForm(null, ${truckId})">+ Registrar troca</button>` : ''}
                <button class="btn btn-secondary btn-sm" onclick="App.navigate('tires-analytics')">Ver frota toda</button></div>
            </div>
            ${this.renderAlertas(truckId)}
            <div style="max-width:520px">${this.renderCard(t)}</div>
            ${list.length ? this.renderTabela(list) : '<p class="text-muted mt-2">Nenhuma troca registrada para esta placa.</p>'}`;
    },

    renderDurabilidade(list) {
        const grupos = {};
        for (const c of list) {
            if (c._durou == null || !c._naMedia) continue;
            const k = [c.eixo, c.condicao || '', c.marca || 'Sem marca'].join('|');
            (grupos[k] ||= []).push(c._durou);
        }
        const fora = list.filter(c => c._durou != null && !c._naMedia).length;
        const rows = Object.entries(grupos).map(([k, ds]) => {
            const [eixo, cond, marca] = k.split('|');
            return { eixo, cond, marca, n: ds.length, media: Math.round(ds.reduce((s, d) => s + d, 0) / ds.length), min: Math.min(...ds), max: Math.max(...ds) };
        }).sort((a, b) => a.eixo.localeCompare(b.eixo) || b.media - a.media);
        if (!rows.length) return '';
        const fn = n => Utils.formatNumber(n);
        return `<h3 class="ta-titulo">Quanto cada jogo durou</h3>
            <p class="text-muted" style="font-size:.8rem;margin:-6px 0 10px">KM entre uma troca e a seguinte no mesmo eixo da mesma placa. Trocas sem KM ficam de fora${fora ? `, e ${fora} ${fora === 1 ? 'intervalo longo demais ficou' : 'intervalos longos demais ficaram'} fora da média (provável troca no meio sem registro; veja "fora da média" na tabela)` : ''}.</p>
            <div class="table-container mb-3"><table class="data-table"><thead><tr><th>Eixo</th><th>Tipo</th><th>Marca</th><th>Jogos medidos</th><th>Média</th><th>Menor</th><th>Maior</th></tr></thead><tbody>
            ${rows.map(r => `<tr><td>${this.EIXOS[r.eixo]}</td><td>${this.COND[r.cond] || '—'}</td><td>${Utils.esc(r.marca)}</td><td>${r.n}</td><td class="font-bold">${fn(r.media)} km</td><td>${fn(r.min)} km</td><td>${fn(r.max)} km</td></tr>`).join('')}
            </tbody></table></div>`;
    },

    renderTabela(list) {
        const admin = App.userRole === 'admin', esc = Utils.esc, fn = n => Utils.formatNumber(n);
        return `<h3 class="ta-titulo">Todas as trocas (${list.length})</h3>
            <div class="table-container"><table class="data-table"><thead><tr>
                <th>Data</th><th>Placa</th><th>Eixo</th><th>Pneus</th><th>Marca</th><th>KM</th><th>Durou</th><th>Valor</th><th>Fornecedor / local</th><th>Obs.</th>${admin ? '<th></th>' : ''}
            </tr></thead><tbody>${list.map(c => `<tr>
                <td style="white-space:nowrap">${Utils.formatDate(c.data)}${c.dataAprox ? ' <small class="text-muted" title="A planilha só dizia o mês">~</small>' : ''}</td>
                <td class="font-mono font-bold">${esc(this.placa(c.truckId))}</td>
                <td>${this.EIXOS[c.eixo] || c.eixo}</td>
                <td>${c.quantidade ? c.quantidade + ' ' : ''}${c.condicao ? `<span class="badge ${c.condicao === 'novo' ? 'badge-success' : c.condicao === 'recapado' ? 'badge-info' : 'badge-warning'}">${this.COND[c.condicao]}</span>` : ''}</td>
                <td>${esc(c.marca) || '—'}</td>
                <td>${c.km ? fn(c.km) : '—'}</td>
                <td>${c._durou != null ? `<span class="font-bold">${fn(c._durou)} km</span>${c._naMedia ? '' : ' <span class="badge badge-warning" title="Não entra na média: provável troca no meio sem registro. Mude em Editar.">fora da média</span>'}` : (c._proxima ? '<span class="text-muted" title="Falta o KM desta troca ou da seguinte">—</span>' : (c.eixo === 'varios' ? '' : '<span class="badge badge-success">rodando</span>'))}</td>
                <td>${c.valor ? Utils.formatCurrency(c.valor) : '—'}</td>
                <td>${[esc(c.fornecedor), esc(c.local)].filter(Boolean).join(' · ') || '—'}</td>
                <td class="text-muted" style="font-size:.78rem;max-width:260px">${esc((c.obs || '').replace(/^histórico: planilha Pneus( · )?/, '')) || ''}</td>
                ${admin ? `<td style="white-space:nowrap"><button class="btn-icon" title="Editar" onclick="Pages.tiresAnalytics.showForm(${c.id})">✏️</button><button class="btn-icon" title="Excluir" style="color:var(--accent-danger)" onclick="Pages.tiresAnalytics.remove(${c.id})">🗑️</button></td>` : ''}
            </tr>`).join('')}</tbody></table></div>`;
    },

    showForm(id, presetTruckId) {
        const c = id ? this._changes.find(x => x.id === id) : null;
        const esc = Utils.esc;
        const tid = c?.truckId || presetTruckId || parseInt(document.getElementById('ta-truck')?.value) || null;
        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = id ? 'Editar troca de pneus' : 'Registrar troca de pneus';
        modal.querySelector('.modal-body').innerHTML = `
            <div class="form-row">
                <div class="form-group"><label class="form-label">Caminhão *</label><select class="form-control" id="tc-truck" onchange="Pages.tiresAnalytics.sugerirKm(); Pages.tiresAnalytics.checarAnterior(${id || 'null'})"><option value="">Selecione</option>${this._trucks.map(t => `<option value="${t.id}" ${t.id === tid ? 'selected' : ''}>${esc(t.placa)}</option>`).join('')}</select></div>
                <div class="form-group"><label class="form-label">Data *</label><input type="date" class="form-control" id="tc-data" value="${c?.data || Utils.isoDate(new Date())}" onchange="Pages.tiresAnalytics.checarAnterior(${id || 'null'})"></div>
                <div class="form-group"><label class="form-label">KM na troca</label><input type="number" class="form-control" id="tc-km" value="${c?.km ?? ''}" placeholder="KM do painel" oninput="Pages.tiresAnalytics.checarAnterior(${id || 'null'})"></div>
            </div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Eixo *</label><select class="form-control" id="tc-eixo" onchange="Pages.tiresAnalytics.sugerirQtd(); Pages.tiresAnalytics.checarAnterior(${id || 'null'})">${Object.entries(this.EIXOS).map(([k, v]) => `<option value="${k}" ${c?.eixo === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
                <div class="form-group"><label class="form-label">Quantidade</label><input type="number" class="form-control" id="tc-qtd" value="${c?.quantidade ?? (c ? '' : 2)}"></div>
                <div class="form-group"><label class="form-label">Tipo</label><select class="form-control" id="tc-cond"><option value="">—</option>${Object.entries(this.COND).map(([k, v]) => `<option value="${k}" ${c?.condicao === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
            </div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Marca</label><input type="text" class="form-control" id="tc-marca" value="${esc(c?.marca) || ''}" list="tc-marcas"><datalist id="tc-marcas">${[...new Set(this._changes.map(x => x.marca).filter(Boolean))].sort().map(m => `<option value="${esc(m)}">`).join('')}</datalist></div>
                <div class="form-group"><label class="form-label">Valor total (R$)</label><input type="number" step="0.01" class="form-control" id="tc-valor" value="${c?.valor ?? ''}"></div>
            </div>
            <div class="form-row">
                <div class="form-group"><label class="form-label">Fornecedor</label><input type="text" class="form-control" id="tc-forn" value="${esc(c?.fornecedor) || ''}"></div>
                <div class="form-group"><label class="form-label">Local da montagem</label><input type="text" class="form-control" id="tc-local" value="${esc(c?.local) || ''}" placeholder="Fransel, Baixinho..."></div>
            </div>
            <div class="form-group"><label class="form-label">Observações</label><input type="text" class="form-control" id="tc-obs" value="${esc(c?.obs) || ''}"></div>
            <div id="tc-media-aviso"></div>
            ${c && c._proxima && c.eixo !== 'varios' ? `<div class="form-group"><label class="form-label">Duração deste jogo (${c._durou != null ? Utils.formatNumber(c._durou) + ' km até a troca seguinte' : 'sem KM'}) na média</label><select class="form-control" id="tc-namedia">
                <option value="" ${c.naMedia == null ? 'selected' : ''}>Automático (${c._durou != null && this.limiteEixo(c.eixo) && c._durou > this.limiteEixo(c.eixo) ? 'fica fora: passou do dobro do normal' : 'entra'})</option>
                <option value="sim" ${c.naMedia === true ? 'selected' : ''}>Entra na média</option>
                <option value="nao" ${c.naMedia === false ? 'selected' : ''}>Não entra (houve troca no meio sem registro)</option>
            </select></div>` : ''}
            <p class="text-muted" style="font-size:.78rem">Só histórico: o custo do pneu entra pela nota em Despesas da Frota.</p>`;
        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="Pages.tiresAnalytics.save(${id || 'null'})">Salvar</button>`;
        App.openModal();
        if (!c) this.sugerirKm();
        this.checarAnterior(id || null);
    },

    // Troca anterior do mesmo eixo nesta placa e quantos km o jogo dela teria rodado até esta
    anteriorDoForm(id) {
        const truckId = parseInt(document.getElementById('tc-truck')?.value);
        const eixo = document.getElementById('tc-eixo')?.value;
        const data = document.getElementById('tc-data')?.value;
        const km = parseInt(document.getElementById('tc-km')?.value) || null;
        if (!truckId || !eixo || eixo === 'varios' || !data) return null;
        const prev = this._changes.filter(c => c.id !== id && c.truckId === truckId && c.eixo === eixo && c.data <= data)
            .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id)[0];
        if (!prev) return null;
        return { prev, intervalo: this.kmDiff(prev.km, km), limite: this.limiteEixo(eixo) };
    },

    // Se o jogo anterior teria rodado mais que o dobro do normal, pergunta se o intervalo entra na média
    checarAnterior(id) {
        const box = document.getElementById('tc-media-aviso');
        if (!box) return;
        const a = this.anteriorDoForm(id);
        if (!a || a.intervalo == null || !a.limite || a.intervalo <= a.limite) { box.innerHTML = ''; return; }
        const fn = n => Utils.formatNumber(n), p = a.prev;
        box.innerHTML = `<div style="border:1px solid var(--accent-warning);border-radius:var(--radius-md);padding:10px 12px;margin-bottom:12px;font-size:.85rem">
            ⚠️ O jogo anterior desta ${this.EIXOS[p.eixo].toLowerCase()} (${[Utils.esc(p.marca), this.COND[p.condicao]].filter(Boolean).join(' ') || 'sem marca'}, trocado em ${Utils.formatDate(p.data)}) teria rodado <strong>${fn(a.intervalo)} km</strong>, mais que o dobro do normal desse eixo (~${fn(a.limite / 2)} km). Provavelmente houve uma troca no meio que não foi registrada.
            <label style="display:flex;gap:8px;align-items:center;margin-top:8px;cursor:pointer"><input type="checkbox" id="tc-prev-media" ${p.naMedia === true ? 'checked' : ''}> Usar esse intervalo na média mesmo assim</label>
            <div class="text-muted" style="font-size:.75rem;margin-top:2px">Desmarcado, esse intervalo aparece na tabela como "fora da média" e não puxa a média para cima.</div>
        </div>`;
    },

    sugerirKm() {
        const km = document.getElementById('tc-km');
        const a = this._kmAtual[parseInt(document.getElementById('tc-truck').value)];
        if (km && !km.value && a) km.value = a.km;
    },

    sugerirQtd() {
        const q = { dianteira: 2, tracao: 4, truck: 4, carreta: '' }[document.getElementById('tc-eixo').value];
        if (q !== undefined) document.getElementById('tc-qtd').value = q;
    },

    async save(id) {
        const g = i => document.getElementById(i).value.trim();
        const truckId = parseInt(g('tc-truck'));
        if (!truckId) { Utils.showToast('Selecione o caminhão', 'warning'); return; }
        if (!g('tc-data')) { Utils.showToast('Informe a data', 'warning'); return; }
        const row = {
            truckId, data: g('tc-data'), km: parseInt(g('tc-km')) || null, eixo: g('tc-eixo'),
            quantidade: parseInt(g('tc-qtd')) || null, condicao: g('tc-cond') || null, marca: g('tc-marca') || null,
            valor: g('tc-valor') === '' ? null : parseFloat(g('tc-valor')), fornecedor: g('tc-forn') || null,
            local: g('tc-local') || null, obs: g('tc-obs') || null
        };
        const nm = document.getElementById('tc-namedia');
        if (nm) row.naMedia = nm.value === 'sim' ? true : nm.value === 'nao' ? false : null;
        // Resposta sobre o intervalo do jogo anterior (só quando o aviso apareceu)
        const prevBox = document.getElementById('tc-prev-media');
        const ant = prevBox ? this.anteriorDoForm(id) : null;
        if (id) row.dataAprox = row.data === this._changes.find(x => x.id === id)?.data ? undefined : false;
        if (row.dataAprox === undefined) delete row.dataAprox;
        const { error } = id
            ? await supabase.from('tire_changes').update(row).eq('id', id)
            : await supabase.from('tire_changes').insert(row);
        if (error) { Utils.showToast('Erro ao salvar: ' + error.message, 'error'); return; }
        if (ant) {
            const r = await supabase.from('tire_changes').update({ naMedia: prevBox.checked }).eq('id', ant.prev.id);
            if (r.error) Utils.showToast('Troca salva, mas não deu para marcar a média do jogo anterior: ' + r.error.message, 'warning');
        }
        App.closeModal();
        Utils.showToast(id ? 'Troca atualizada' : 'Troca registrada', 'success');
        await this.depoisDeMudar();
    },

    // Redesenha onde a troca foi feita: esta página (mantendo os filtros) ou a aba Pneus do caminhão
    async depoisDeMudar() {
        if (App.currentPage === 'truck-detail') {
            await this.carregar();
            const tab = document.getElementById('tab-tires');
            if (tab) tab.innerHTML = this.renderResumoCaminhao(Pages.truckDetail.truckId);
            return;
        }
        const filtros = [document.getElementById('ta-truck')?.value, document.getElementById('ta-eixo')?.value];
        await this.render();
        if (document.getElementById('ta-truck')) { document.getElementById('ta-truck').value = filtros[0] || ''; document.getElementById('ta-eixo').value = filtros[1] || ''; this.refresh(); }
    },

    async remove(id) {
        const c = this._changes.find(x => x.id === id);
        if (!c || !confirm(`Excluir a troca de ${this.EIXOS[c.eixo].toLowerCase()} de ${this.placa(c.truckId)} em ${Utils.formatDate(c.data)}?`)) return;
        const { error } = await supabase.from('tire_changes').delete().eq('id', id);
        if (error) { Utils.showToast('Erro ao excluir: ' + error.message, 'error'); return; }
        Utils.showToast('Troca excluída', 'info');
        await this.depoisDeMudar();
    }
};

// ===== KM RODADO (SASCAR) REPORT PAGE =====
Pages.kmReport = {
    lastResult: null,

    async render() {
        const trucks = await db.getAll('trucks');
        const today = new Date();
        const monday = new Date(today);
        monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));

        if (App.currentPage !== 'km-report') return; // trocou de tela enquanto carregava: não desenhar por cima
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row">
                <div><h1 class="page-title">🛣️ KM Rodado</h1><p class="page-subtitle">Consulta os rastreadores (Sascar/Michelin, Getrak e New Rastreamento) para calcular o KM rodado por caminhão num período</p></div>
                <button class="btn btn-secondary" onclick="Pages.kmReport.syncNow()" id="km-sync-btn">🔄 Atualizar KM agora</button>
            </div></div>
            <div class="page-body">
                <div class="filter-bar">
                    <div class="form-group"><label class="form-label">De</label><input type="date" class="form-control" id="km-date-from" value="${Utils.isoDate(monday)}"></div>
                    <div class="form-group"><label class="form-label">Até</label><input type="date" class="form-control" id="km-date-to" value="${Utils.isoDate(today)}"></div>
                    <button class="btn btn-primary" onclick="Pages.kmReport.consultar()" id="km-consultar-btn">Consultar</button>
                </div>
                <div class="btn-group mb-3">
                    <button class="btn btn-secondary btn-sm" onclick="Pages.kmReport.setRange('week')">Semana atual</button>
                    <button class="btn btn-secondary btn-sm" onclick="Pages.kmReport.setRange('lastWeek')">Semana passada</button>
                    <button class="btn btn-secondary btn-sm" onclick="Pages.kmReport.setRange('month')">Mês atual</button>
                    <button class="btn btn-secondary btn-sm" onclick="Pages.kmReport.setRange('lastMonth')">Mês passado</button>
                </div>
                ${trucks.length === 0 ? '<div class="empty-state"><div class="empty-icon">🚛</div><h3>Nenhum caminhão cadastrado</h3><p>Cadastre os caminhões (placa) na tela de Caminhões antes de consultar.</p></div>' : ''}
                <div id="km-report-result"></div>
            </div>`;
    },

    setFilterButtonsDisabled(disabled) {
        document.querySelectorAll('#page-content .filter-bar button, #page-content .btn-group button').forEach(b => b.disabled = disabled);
    },

    setRange(kind) {
        const today = new Date();
        let from, to = today;
        if (kind === 'week') {
            from = new Date(today);
            from.setDate(today.getDate() - ((today.getDay() + 6) % 7));
        } else if (kind === 'lastWeek') {
            const thisMonday = new Date(today);
            thisMonday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
            from = new Date(thisMonday);
            from.setDate(thisMonday.getDate() - 7);
            to = new Date(thisMonday);
            to.setDate(thisMonday.getDate() - 1);
        } else if (kind === 'month') {
            from = new Date(today.getFullYear(), today.getMonth(), 1);
        } else if (kind === 'lastMonth') {
            from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            to = new Date(today.getFullYear(), today.getMonth(), 0);
        }
        document.getElementById('km-date-from').value = Utils.isoDate(from);
        document.getElementById('km-date-to').value = Utils.isoDate(to);
    },

    async syncNow() {
        const btn = document.getElementById('km-sync-btn');
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner" style="width:12px;height:12px;border-width:2px"></span> Atualizando...';
        try {
            const { data, error } = await supabase.functions.invoke('sascar-sync');
            if (error) throw error;
            Utils.showToast(`${data.atualizados} caminhões atualizados com o KM da Sascar!`, 'success');
        } catch (e) {
            console.error('sascar-sync error:', e);
            Utils.showToast('Erro ao atualizar KM: ' + (e.message || 'falha na integração Sascar'), 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = '🔄 Atualizar KM agora';
        }
    },

    async consultar() {
        const dateFrom = document.getElementById('km-date-from').value;
        const dateTo = document.getElementById('km-date-to').value;
        if (!dateFrom || !dateTo) { Utils.showToast('Informe as duas datas', 'warning'); return; }
        if (dateFrom > dateTo) { Utils.showToast('Data inicial deve ser antes da data final', 'warning'); return; }

        const trucks = await db.getAll('trucks');
        const resultEl = document.getElementById('km-report-result');
        this.setFilterButtonsDisabled(true);

        const startedAt = Date.now();
        const renderLoading = () => {
            const secs = Math.floor((Date.now() - startedAt) / 1000);
            resultEl.innerHTML = `
                <div class="card"><div class="card-body text-center">
                    <div class="spinner" style="margin-bottom:10px"></div>
                    <p class="text-muted" style="margin-bottom:10px">Consultando os rastreadores — 1 chamada por caminhão (${trucks.length} caminhões). Pode levar até ${Math.max(40, trucks.length * 5)}s...</p>
                    <div class="progress-bar-track" style="max-width:400px;margin:0 auto"></div>
                    <p class="text-muted" style="margin-top:8px;font-size:0.78rem">${secs}s</p>
                </div></div>`;
        };
        renderLoading();
        const timer = setInterval(renderLoading, 1000);

        try {
            const [{ data, error }, estimativas] = await Promise.all([
                supabase.functions.invoke('sascar-km-report', { body: { dateFrom, dateTo } }),
                this.estimarPorAbastecidas(dateFrom, dateTo)
            ]);
            if (error) throw error;
            for (const r of data.resultados || []) r.estimado = estimativas[r.truckId] || null;
            this.lastResult = data;
            resultEl.innerHTML = this.renderResult(data);
        } catch (e) {
            console.error('sascar-km-report error:', e);
            resultEl.innerHTML = `<div class="card"><div class="card-body text-center" style="color:var(--accent-danger)">Erro ao consultar: ${e.message || 'falha na integração com os rastreadores'}</div></div>`;
        } finally {
            clearInterval(timer);
            this.setFilterButtonsDisabled(false);
        }
    },

    // KM rodado pelo KM das abastecidas: da última abastecida antes do período até a
    // última dentro dele. Não bate com as datas exatas do período (depende de quando o
    // caminhão abasteceu), por isso aparece como estimativa — serve para caminhões sem
    // rastreador e para conferir o rastreador (e KM digitado errado nas notas).
    async estimarPorAbastecidas(dateFrom, dateTo) {
        const desde = new Date(dateFrom + 'T00:00:00');
        desde.setDate(desde.getDate() - 60);
        const { data, error } = await supabase.from('fuelings')
            .select('id, "truckId", data, km, "tipoComb"')
            .gte('data', Utils.isoDate(desde)).lte('data', dateTo).gt('km', 0);
        if (error) { console.error('estimarPorAbastecidas:', error); return {}; }
        const porCaminhao = {};
        for (const f of data) (porCaminhao[f.truckId] ||= []).push(f);
        const out = {};
        for (const [truckId, list] of Object.entries(porCaminhao)) {
            const sorted = Utils.fuelSorted(list);
            const dentro = sorted.filter(f => f.data >= dateFrom);
            if (!dentro.length) continue;
            const antes = sorted.filter(f => f.data < dateFrom).pop();
            const ini = antes || dentro[0], fim = dentro[dentro.length - 1];
            if (fim === ini || fim.km <= ini.km) continue;
            out[truckId] = { kmInicio: ini.km, kmFim: fim.km, kmRodado: fim.km - ini.km, de: ini.data, ate: fim.data };
        }
        return out;
    },

    renderResult(data) {
        const rows = data.resultados || [];
        const dm = d => Utils.formatDate(d).slice(0, 5);
        const total = rows.reduce((s, r) => s + (r.kmRodado ?? r.estimado?.kmRodado ?? 0), 0);
        const usouEstimativa = rows.some(r => r.kmRodado == null && r.estimado);
        return `
            <div class="stats-grid animate-in" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr))">
                <div class="stat-card" style="--stat-accent: var(--gradient-primary)">
                    <div class="stat-icon">🛣️</div>
                    <div class="stat-value">${Utils.formatNumber(total, 1)}</div>
                    <div class="stat-label">Total KM rodado (${Utils.formatDate(data.dateFrom)} — ${Utils.formatDate(data.dateTo)})${usouEstimativa ? ' — inclui estimativas pelas abastecidas' : ''}</div>
                </div>
            </div>
            <div class="table-container"><table class="data-table">
                <thead><tr><th>Placa</th><th>Rastreador</th><th>KM Início</th><th>KM Fim</th><th>KM Rodado</th><th>Pelas abastecidas</th></tr></thead>
                <tbody>${rows.map(r => {
                    const e = r.estimado;
                    const usaEst = r.kmRodado == null && e;
                    const ini = r.kmInicio ?? (usaEst ? e.kmInicio : null);
                    const fim = r.kmFim ?? (usaEst ? e.kmFim : null);
                    // Rastreador parado (0 km) mas as abastecidas mostram o caminhão andando.
                    const travado = r.kmRodado === 0 && e && e.kmRodado > 0;
                    let rodado;
                    if (r.kmRodado != null) rodado = `<span class="font-bold text-success">${Utils.formatNumber(r.kmRodado, 1)} KM</span>${r.nota ? `<div style="font-size:0.7rem;color:${/só até/.test(r.nota) ? 'var(--accent-warning)' : 'var(--text-secondary)'}">${r.nota}</div>` : ''}`;
                    else if (usaEst) rodado = `<span class="font-bold" style="color:var(--accent-warning)">${Utils.formatNumber(e.kmRodado)} KM</span> <span class="badge badge-warning" style="font-size:0.65rem">estimado</span><div style="font-size:0.7rem;color:var(--text-secondary)">${r.erro || 'sem rastreador'}</div>`;
                    else rodado = `<span class="text-muted">${r.erro || '—'}</span>`;
                    if (travado) rodado += `<div style="font-size:0.7rem;color:var(--accent-danger)">⚠️ rastreador sem atualização? As abastecidas mostram ${Utils.formatNumber(e.kmRodado)} km</div>`;
                    return `<tr>
                        <td class="font-mono font-bold">${r.placa}</td>
                        <td>${r.fonte ? `<span class="badge badge-info">${r.fonte}</span>` : (usaEst ? '<span class="badge badge-warning">Abastecidas</span>' : '—')}</td>
                        <td>${ini != null ? Utils.formatNumber(ini, 1) : '—'}</td>
                        <td>${fim != null ? Utils.formatNumber(fim, 1) : '—'}</td>
                        <td>${rodado}</td>
                        <td style="font-size:0.8rem">${e ? `${Utils.formatNumber(e.kmRodado)} km <span class="text-muted">(${dm(e.de)} → ${dm(e.ate)})</span>` : '<span class="text-muted">—</span>'}</td>
                    </tr>`;
                }).join('')}</tbody>
            </table></div>`;
    }
};
// ===== FINES PAGE =====
// Pages.fines: ver js/pages-fines.js

// ===== SETTINGS PAGE =====
Pages.settings = {
    _backupTables: ['app_users', 'closings', 'driver_bonuses', 'driver_closings', 'driver_discounts',
        'driver_expenses', 'fines', 'freights', 'fuelings', 'maintenance_plans', 'miro_boletos',
        'miro_cobrancas', 'nfe_inbox', 'settings', 'tires', 'tires_history', 'truck_closings',
        'truck_expenses', 'trucks'],

    async exportBackup() {
        const now = new Date();
        const stamp = Utils.isoDate(now) + '_' + now.toTimeString().slice(0, 5).replace(':', '');
        const fileName = `backup-frota-${stamp}.json`;

        // Chrome/Edge: deixa escolher a pasta (abre na Área de Trabalho e lembra a última);
        // outros navegadores: download normal. O seletor tem que abrir ANTES de buscar os
        // dados — o Chrome só permite showSaveFilePicker logo após o clique.
        let handle = null;
        if (window.showSaveFilePicker) {
            try {
                handle = await window.showSaveFilePicker({ suggestedName: fileName, startIn: 'desktop', id: 'frota-backup',
                    types: [{ description: 'Backup Frota Control', accept: { 'application/json': ['.json'] } }] });
            } catch (e) {
                if (e.name === 'AbortError') return; // usuário cancelou
                console.error(e);
                Utils.showToast('Erro ao gerar backup: ' + e.message, 'error');
                return;
            }
        }

        const btn = document.getElementById('btn-backup');
        btn.disabled = true; btn.textContent = '⏳ Gerando backup...';
        try {
            const tables = {};
            for (const t of this._backupTables) {
                const rows = [];
                // PostgREST devolve no máximo 1000 linhas por requisição
                for (let from = 0; ; from += 1000) {
                    const { data, error } = await supabase.from(t).select('*').range(from, from + 999);
                    if (error) throw new Error(`${t}: ${error.message}`);
                    rows.push(...data);
                    if (data.length < 1000) break;
                }
                tables[t] = rows;
            }
            const blob = new Blob([JSON.stringify({ geradoEm: now.toISOString(), tabelas: tables }, null, 1)], { type: 'application/json' });

            if (handle) {
                const w = await handle.createWritable();
                await w.write(blob); await w.close();
            } else {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob); a.download = fileName; a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            }
            const total = Object.values(tables).reduce((s, r) => s + r.length, 0);
            Utils.showToast(`Backup salvo: ${total} registros`, 'success');
        } catch (e) {
            console.error(e);
            Utils.showToast('Erro ao gerar backup: ' + e.message, 'error');
        } finally {
            btn.disabled = false; btn.textContent = '💾 Salvar Backup';
        }
    },

    async render() {
        const [rates, comm] = await Promise.all([db.getKmRates(), db.getCommissionConfig()]);
        const faixas = comm.faixasPremioMedia || [];
        if (App.currentPage !== 'settings') return; // trocou de tela enquanto carregava: não desenhar por cima
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row"><div><h1 class="page-title">⚙️ Configurações</h1><p class="page-subtitle">Valores por KM, comissões e integrações</p></div></div></div>
            <div class="page-body">
                <div class="card mb-3"><div class="card-header"><h3>🗄️ Backup dos Dados</h3></div><div class="card-body">
                    <p class="text-muted mb-2">Baixa um arquivo com todas as tabelas do sistema (caminhões, abastecimentos, fretes, motoristas, fechamentos...). Recomendado uma vez por semana — guarde na Área de Trabalho ou num pendrive.</p>
                    <button class="btn btn-primary" id="btn-backup" onclick="Pages.settings.exportBackup()">💾 Salvar Backup</button>
                </div></div>
                <div class="card mb-3"><div class="card-header"><h3>💰 Valores por KM Rodado</h3></div><div class="card-body">
                    <p class="text-muted mb-2">Estes valores são usados para calcular automaticamente o valor dos fretes.</p>
                    <div class="form-row">
                        <div class="form-group"><label class="form-label">R$/KM — Carregado 🟢</label><input type="number" step="0.01" class="form-control" id="s-km-carregado" value="${rates.carregado}" style="font-size:1.2rem;font-weight:700"></div>
                        <div class="form-group"><label class="form-label">R$/KM — Vazio 🟡</label><input type="number" step="0.01" class="form-control" id="s-km-vazio" value="${rates.vazio}" style="font-size:1.2rem;font-weight:700"></div>
                    </div>
                    <button class="btn btn-primary mt-2" onclick="Pages.settings.saveRates()">💾 Salvar Valores</button>
                </div></div>
                <div class="card mb-3"><div class="card-header"><h3>💼 Comissão dos Motoristas (Padrão)</h3></div><div class="card-body">
                    <p class="text-muted mb-2">Valores padrão aplicados a todos os motoristas (podem ser sobrescritos individualmente no cadastro de cada motorista).</p>
                    <div class="form-row">
                        <div class="form-group"><label class="form-label">Salário Fixo Mensal R$</label><input type="number" step="0.01" class="form-control" id="s-salario-fixo" value="${comm.salarioFixo}" style="font-size:1.1rem;font-weight:700"></div>
                    </div>
                    <div class="form-row">
                        <div class="form-group"><label class="form-label">% Comissão KM Carregado</label><input type="number" step="0.1" class="form-control" id="s-com-carregado" value="${comm.comissaoKmCarregado}"></div>
                        <div class="form-group"><label class="form-label">% Comissão KM Vazio</label><input type="number" step="0.1" class="form-control" id="s-com-vazio" value="${comm.comissaoKmVazio}"></div>
                    </div>
                    <p class="text-muted" style="font-size:0.75rem;margin-top:-4px">A comissão é calculada como: KM rodados × R$/KM × % comissão</p>
                    <button class="btn btn-primary mt-2" onclick="Pages.settings.saveCommission()">💾 Salvar Comissão</button>
                </div></div>
                <div class="card mb-3"><div class="card-header"><h3>🏆 Faixas de Prêmio por Média km/L</h3></div><div class="card-body">
                    <p class="text-muted mb-2">Quanto melhor a média de consumo, maior o prêmio. Adicione quantas faixas quiser — o motorista receberá o prêmio da faixa mais alta que atingir.</p>
                    <div id="faixas-container">
                        ${faixas.length === 0 ? '<p class="text-muted" style="font-style:italic">Nenhuma faixa definida. Adicione abaixo.</p>' :
                faixas.sort((a, b) => a.minMedia - b.minMedia).map((f, i) => `
                            <div class="form-row mb-1 faixa-row" data-index="${i}">
                                <div class="form-group"><label class="form-label">Média mínima (km/L)</label><input type="number" step="0.1" class="form-control faixa-media" value="${f.minMedia}"></div>
                                <div class="form-group"><label class="form-label">Prêmio R$</label><input type="number" step="0.01" class="form-control faixa-premio" value="${f.premio}"></div>
                                <div class="form-group" style="display:flex;align-items:flex-end"><button class="btn btn-sm" style="color:var(--accent-danger)" onclick="Pages.settings.removeFaixa(${i})">🗑️</button></div>
                            </div>`).join('')}
                    </div>
                    <div class="btn-group mt-2">
                        <button class="btn btn-secondary" onclick="Pages.settings.addFaixa()">＋ Adicionar Faixa</button>
                        <button class="btn btn-primary" onclick="Pages.settings.saveFaixas()">💾 Salvar Faixas</button>
                    </div>
                    <div class="mt-2" style="background:var(--bg-primary);border-radius:8px;padding:12px;font-size:0.8rem">
                        <strong>Exemplo:</strong> Se as faixas forem 2.0 km/L = R$100 | 2.5 km/L = R$200 | 3.0 km/L = R$350<br>
                        Um motorista com média de <strong>2.7 km/L</strong> receberá <strong>R$200</strong> (atingiu a faixa 2.5 mas não a 3.0).
                    </div>
                </div></div>
                <div class="card mb-3"><div class="card-header"><h3>🗺️ Cálculo de Distâncias</h3></div><div class="card-body">
                    <p class="text-muted mb-2">O cálculo de distância entre cidades usa o <strong>OSRM</strong> (Open Source Routing Machine) — 100% gratuito, sem necessidade de chave API.</p>
                    <p class="text-muted">Ao cadastrar um frete com cidades de origem e destino, o botão "📏 Calcular KM" calculará a distância rodoviária automaticamente.</p>
                    <div class="badge badge-success" style="font-size:0.85rem;padding:6px 12px">✅ Ativo — Sem custo</div>
                </div></div>
                <div class="card"><div class="card-header"><h3>🗄️ Dados</h3></div><div class="card-body">
                    <p class="text-muted mb-2">Gerenciamento do banco de dados local.</p>
                    <div class="btn-group">
                        <button class="btn btn-secondary" onclick="Pages.settings.exportAll()">📥 Exportar Tudo (JSON)</button>
                        <button class="btn btn-secondary" onclick="document.getElementById('import-json-file').click()">📤 Importar Backup (JSON)</button>
                        <button class="btn btn-danger" onclick="Pages.settings.clearAll()">🗑️ Limpar Todos os Dados</button>
                    </div>
                    <input type="file" id="import-json-file" accept=".json" style="display:none" onchange="Pages.settings.importBackup(event)">
                </div></div>
            </div>`;
    },
    async saveRates() {
        const c = parseFloat(document.getElementById('s-km-carregado').value) || 0;
        const v = parseFloat(document.getElementById('s-km-vazio').value) || 0;
        await db.setKmRates(c, v);
        Utils.showToast('Valores por KM salvos!', 'success');
    },
    async saveCommission() {
        const existing = await db.getCommissionConfig();
        const config = {
            ...existing,
            salarioFixo: parseFloat(document.getElementById('s-salario-fixo').value) || 0,
            comissaoKmCarregado: parseFloat(document.getElementById('s-com-carregado').value) || 0,
            comissaoKmVazio: parseFloat(document.getElementById('s-com-vazio').value) || 0
        };
        await db.setCommissionConfig(config);
        Utils.showToast('Configuração de comissão salva!', 'success');
    },
    addFaixa() {
        const container = document.getElementById('faixas-container');
        const noMsg = container.querySelector('p.text-muted');
        if (noMsg) noMsg.remove();
        const idx = container.querySelectorAll('.faixa-row').length;
        const div = document.createElement('div');
        div.className = 'form-row mb-1 faixa-row';
        div.dataset.index = idx;
        div.innerHTML = `
            <div class="form-group"><label class="form-label">Média mínima (km/L)</label><input type="number" step="0.1" class="form-control faixa-media" value="" placeholder="Ex: 2.5"></div>
            <div class="form-group"><label class="form-label">Prêmio R$</label><input type="number" step="0.01" class="form-control faixa-premio" value="" placeholder="Ex: 200"></div>
            <div class="form-group" style="display:flex;align-items:flex-end"><button class="btn btn-sm" style="color:var(--accent-danger)" onclick="this.closest('.faixa-row').remove()">🗑️</button></div>`;
        container.appendChild(div);
    },
    removeFaixa(idx) {
        const rows = document.querySelectorAll('.faixa-row');
        if (rows[idx]) rows[idx].remove();
    },
    async saveFaixas() {
        const rows = document.querySelectorAll('.faixa-row');
        const faixas = [];
        rows.forEach(row => {
            const minMedia = parseFloat(row.querySelector('.faixa-media').value);
            const premio = parseFloat(row.querySelector('.faixa-premio').value);
            if (!isNaN(minMedia) && minMedia > 0 && !isNaN(premio) && premio > 0) {
                faixas.push({ minMedia, premio });
            }
        });
        faixas.sort((a, b) => a.minMedia - b.minMedia);
        const existing = await db.getCommissionConfig();
        existing.faixasPremioMedia = faixas;
        await db.setCommissionConfig(existing);
        Utils.showToast(`${faixas.length} faixas de prêmio salvas!`, 'success');
        App.refreshCurrentPage();
    },
    async exportAll() {
        const data = {};
        for (const store of ['trucks', 'fuelings', 'freights', 'fines', 'closings', 'settings', 'users', 'driverExpenses', 'driverBonuses']) {
            data[store] = await db.getAll(store);
        }
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `frota-backup-${Utils.isoDate()}.json`; a.click();
    },
    async importBackup(event) {
        const file = event.target.files[0]; if (!file) return;
        try {
            const text = await file.text();
            const data = JSON.parse(text);
            for (const [store, items] of Object.entries(data)) {
                if (['trucks', 'fuelings', 'freights', 'fines', 'closings', 'settings', 'users', 'driverExpenses', 'driverBonuses'].includes(store)) {
                    await db.clear(store);
                    for (const item of items) {
                        if (store === 'trucks') delete item.motorista; // coluna removida (migration 018); backups antigos ainda têm
                        await db.update(store, item);
                    }
                }
            }
            Utils.showToast('Backup restaurado!', 'success');
            App.navigate('dashboard');
        } catch (e) { Utils.showToast('Erro ao importar: ' + e.message, 'error'); }
    },
    async clearAll() {
        if (!confirm('ATENÇÃO: Isso vai apagar TODOS os dados. Tem certeza?')) return;
        if (!confirm('Última chance! Deseja realmente excluir tudo?')) return;
        for (const s of ['trucks', 'fuelings', 'freights', 'fines', 'closings', 'users', 'driverExpenses', 'driverBonuses']) { await db.clear(s); }
        Utils.showToast('Dados limpos', 'success'); App.navigate('dashboard');
    }
};

// ===== DATA IMPORT PAGE =====
Pages.dataImport = {
    csvData: null,
    rawText: null,
    fileName: '',
    sourceMode: 'upload',
    lastFuelingRows: null,
    lastFreightRows: null,
    async render() {
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row"><div><h1 class="page-title">📤 Importar Dados</h1><p class="page-subtitle">Migre dados do Google Planilhas via CSV ou colando direto da planilha</p></div></div></div>
            <div class="page-body">
                <div class="import-steps mb-3">
                    <div class="import-step active"><div class="step-number">1</div><div class="step-label">Upload / Colar</div></div>
                    <div class="import-step"><div class="step-number">2</div><div class="step-label">Configurar</div></div>
                    <div class="import-step"><div class="step-number">3</div><div class="step-label">Importar</div></div>
                </div>
                <div class="card"><div class="card-body">
                    <div class="form-group"><label class="form-label">Tipo de Dados</label><select class="form-control" id="import-type" style="max-width:300px" onchange="Pages.dataImport.onTypeChange()">
                        <option value="fuelings-frota">⛽ Abastecimentos — Planilha da Frota</option>
                        <option value="freights-frota">📦 Fretes — Planilha da Frota</option>
                        <option value="fuelings">⛽ Abastecimentos — CSV Genérico</option>
                        <option value="freights">📦 Fretes — CSV Genérico</option>
                        <option value="fines">🚨 Multas — CSV Genérico</option>
                        <option value="trucks">🚛 Caminhões — CSV Genérico</option>
                    </select></div>
                    <div id="import-type-help" class="mb-2" style="font-size:0.82rem;color:var(--text-secondary)"></div>

                    <div id="import-source-toggle" class="mb-2" style="display:none">
                        <button type="button" class="btn btn-sm" id="source-btn-upload" onclick="Pages.dataImport.setSourceMode('upload')">📁 Upload CSV</button>
                        <button type="button" class="btn btn-sm" id="source-btn-paste" onclick="Pages.dataImport.setSourceMode('paste')">📋 Colar da Planilha (Ctrl+V)</button>
                    </div>

                    <div id="csv-source-area">
                        <div class="file-upload-area" id="csv-drop-area" onclick="document.getElementById('csv-file-input').click()">
                            <div class="upload-icon">📁</div>
                            <h3>Arraste o arquivo CSV aqui</h3>
                            <p>ou clique para selecionar — Aceita arquivos .csv exportados do Google Planilhas</p>
                        </div>
                        <input type="file" id="csv-file-input" accept=".csv,.txt" style="display:none" onchange="Pages.dataImport.handleFile(event)">
                    </div>

                    <div id="paste-source-area" style="display:none">
                        <div class="form-group"><label class="form-label">Placa do Caminhão *</label>
                            <select class="form-control" id="paste-placa" style="max-width:220px"></select>
                        </div>
                        <div class="form-group"><label class="form-label">Cole aqui os dados (selecione as células na planilha, Ctrl+C, depois Ctrl+V aqui)</label>
                            <textarea class="form-control" id="paste-textarea" rows="10" style="font-family:monospace;font-size:0.85rem" placeholder="Cole aqui (Ctrl+V)..."></textarea>
                        </div>
                        <button class="btn btn-primary" onclick="Pages.dataImport.processPaste()">🔎 Processar Dados Colados</button>
                    </div>
                </div></div>
                <div id="import-preview" class="mt-3"></div>
            </div>`;
        this.setupDragDrop();
        this.onTypeChange();
    },
    onTypeChange() {
        const type = document.getElementById('import-type').value;
        const help = document.getElementById('import-type-help');
        const isFrota = type === 'fuelings-frota' || type === 'freights-frota';
        document.getElementById('import-source-toggle').style.display = isFrota ? 'block' : 'none';
        document.getElementById('import-preview').innerHTML = '';
        if (!isFrota) this.setSourceMode('upload');
        else this.setSourceMode(this.sourceMode);
        if (type === 'fuelings-frota') {
            help.innerHTML = '💡 <strong>Formato:</strong> Ao subir CSV, o nome do arquivo deve conter a placa. Ao colar, escolha a placa na lista. Datas podem ser dd/mm (sem ano). Colunas: Mês, Data, KM, Posto, Litros, Valor Diesel, Valor Arla.';
        } else if (type === 'freights-frota') {
            help.innerHTML = '💡 <strong>Formato:</strong> Ao subir CSV, o nome do arquivo deve conter a placa. Ao colar, escolha a placa na lista. Colunas: Tipo (1=Carregado, 0=Vazio), Cidades (Origem - Destino), KM, Data.';
        } else {
            help.innerHTML = '💡 CSV genérico com cabeçalho na primeira linha. Você mapeará as colunas após o upload.';
        }
    },
    async setSourceMode(mode) {
        this.sourceMode = mode;
        const type = document.getElementById('import-type')?.value;
        const isFrota = type === 'fuelings-frota' || type === 'freights-frota';
        document.getElementById('csv-source-area').style.display = (isFrota && mode === 'paste') ? 'none' : 'block';
        document.getElementById('paste-source-area').style.display = (isFrota && mode === 'paste') ? 'block' : 'none';
        const upBtn = document.getElementById('source-btn-upload');
        const pasteBtn = document.getElementById('source-btn-paste');
        if (upBtn && pasteBtn) {
            upBtn.className = 'btn btn-sm ' + (mode === 'upload' ? 'btn-primary' : 'btn-secondary');
            pasteBtn.className = 'btn btn-sm ' + (mode === 'paste' ? 'btn-primary' : 'btn-secondary');
        }
        if (isFrota && mode === 'paste') await this.loadTruckSelect();
    },
    async loadTruckSelect() {
        const sel = document.getElementById('paste-placa');
        if (!sel) return;
        const trucks = (await db.getAll('trucks')).sort((a, b) => (a.placa || '').localeCompare(b.placa || ''));
        sel.innerHTML = '<option value="">— Selecione —</option>' + trucks.map(t => `<option value="${t.placa}">${t.placa}</option>`).join('');
    },
    processPaste() {
        const type = document.getElementById('import-type').value;
        const placa = document.getElementById('paste-placa').value.trim().toUpperCase();
        const text = document.getElementById('paste-textarea').value;
        if (!placa) { Utils.showToast('Selecione a placa do caminhão', 'warning'); return; }
        if (!text.trim()) { Utils.showToast('Cole os dados da planilha na área de texto', 'warning'); return; }

        if (type === 'fuelings-frota') {
            const rows = this.parsePastedFuelingText(text, placa);
            if (rows.length === 0) { Utils.showToast('Nenhum abastecimento reconhecido no texto colado', 'error'); return; }
            this.renderFuelingPreview(placa, rows);
        } else if (type === 'freights-frota') {
            const rows = this.parsePastedFreightText(text, placa);
            if (rows.length === 0) { Utils.showToast('Nenhum frete reconhecido no texto colado', 'error'); return; }
            this.renderFreightPreview(placa, rows);
        }
    },
    // ===== PASTE PARSERS (tab-separated, heuristic column detection) =====
    parsePasteLine(line) {
        // Excel/Sheets paste is tab-separated; handle quoted cells just in case
        const cells = [];
        let current = '', inQuotes = false;
        for (let j = 0; j < line.length; j++) {
            const c = line[j];
            if (c === '"') { if (inQuotes && line[j + 1] === '"') { current += '"'; j++; } else { inQuotes = !inQuotes; } }
            else if (c === '\t' && !inQuotes) { cells.push(current); current = ''; }
            else { current += c; }
        }
        cells.push(current);
        return cells;
    },
    parsePastedFreightText(text, placa) {
        const lines = text.split(/\r?\n/);
        const rows = [];
        for (const line of lines) {
            if (!line || !line.trim()) continue;
            const cells = this.parsePasteLine(line);
            const parsed = this.parsePastedFreightRow(cells);
            if (parsed) rows.push({ ...parsed, placa });
        }
        return rows;
    },
    parsePastedFreightRow(cells) {
        const isFiller = c => { const t = (c || '').trim().toUpperCase(); return t === '' || t === 'X' || t === '-'; };

        const tipoIdx = cells.findIndex(c => c.trim() === '0' || c.trim() === '1');
        if (tipoIdx === -1) return null;
        const tipoRaw = cells[tipoIdx].trim();

        let cidadesIdx = -1;
        for (let i = tipoIdx + 1; i < cells.length; i++) {
            const c = cells[i].trim();
            if (isFiller(c)) continue;
            if (/[a-zA-Zà-úÀ-Ú]/.test(c)) cidadesIdx = i;
            break;
        }
        if (cidadesIdx === -1) return null;
        const cidadesRaw = cells[cidadesIdx].trim();

        let kmIdx = -1;
        for (let i = cidadesIdx + 1; i < cells.length; i++) {
            const c = cells[i].trim();
            if (isFiller(c)) continue;
            if (/^\d{1,6}$/.test(c)) kmIdx = i;
            break;
        }

        let dataIdx = -1;
        let from = (kmIdx > -1 ? kmIdx : cidadesIdx) + 1;
        for (let i = from; i < cells.length; i++) {
            const c = cells[i].trim();
            if (isFiller(c)) continue;
            if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(c)) dataIdx = i;
            break;
        }
        if (dataIdx === -1) return null;
        const dataRaw = cells[dataIdx].trim();

        let origem = '', destino = '';
        const separators = [' - ', ' – ', ' — ', ' x ', ' X '];
        let found = false;
        for (const sep of separators) {
            const idx = cidadesRaw.indexOf(sep);
            if (idx > 0) { origem = cidadesRaw.substring(0, idx).trim(); destino = cidadesRaw.substring(idx + sep.length).trim(); found = true; break; }
        }
        if (!found) { origem = cidadesRaw; destino = ''; }

        const tipo = tipoRaw === '1' ? 'carregado' : tipoRaw === '0' ? 'vazio' : tipoRaw;
        return { tipo, tipoRaw, origem, destino, cidadesRaw, kmRaw: kmIdx > -1 ? cells[kmIdx].trim() : '', dataRaw };
    },
    parsePastedFuelingText(text, placa) {
        const lines = text.split(/\r?\n/);
        const rows = [];
        for (const line of lines) {
            if (!line || !line.trim()) continue;
            const cells = this.parsePasteLine(line);
            const parsed = this.parsePastedFuelingRow(cells);
            if (parsed) rows.push({ ...parsed, placa });
        }
        return rows;
    },
    parsePastedFuelingRow(cells) {
        const isFiller = c => { const t = (c || '').trim().toUpperCase(); return t === '' || t === 'X' || t === '-'; };

        let dataIdx = -1;
        for (let i = 0; i < cells.length; i++) {
            if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(cells[i].trim())) { dataIdx = i; break; }
        }
        if (dataIdx === -1) return null;
        const dataRaw = cells[dataIdx].trim();
        const mes = cells.slice(0, dataIdx).map(c => c.trim()).filter(c => c && !isFiller(c)).join(' ');

        let from = dataIdx + 1;
        let kmIdx = -1;
        for (let i = from; i < cells.length; i++) {
            const c = cells[i].trim();
            if (isFiller(c)) continue;
            if (/^\d{1,7}(\s*KM)?$/i.test(c)) kmIdx = i;
            break;
        }

        from = (kmIdx > -1 ? kmIdx : dataIdx) + 1;
        let postoIdx = -1;
        for (let i = from; i < cells.length; i++) {
            const c = cells[i].trim();
            if (isFiller(c)) continue;
            if (/[a-zA-Zà-úÀ-Ú]/.test(c)) postoIdx = i;
            break;
        }

        from = (postoIdx > -1 ? postoIdx : from) + 1;
        let litrosIdx = -1;
        for (let i = from; i < cells.length; i++) {
            const c = cells[i].trim();
            if (isFiller(c)) continue;
            if (/^\d+([.,]\d+)?(\s*L)?$/i.test(c)) litrosIdx = i;
            break;
        }

        from = (litrosIdx > -1 ? litrosIdx : from) + 1;
        let valorDieselIdx = -1;
        for (let i = from; i < cells.length; i++) {
            const c = cells[i].trim();
            if (isFiller(c)) continue;
            if (/R\$/.test(c) || /^\d+[.,]\d{2}$/.test(c)) valorDieselIdx = i;
            break;
        }

        from = (valorDieselIdx > -1 ? valorDieselIdx : from) + 1;
        let valorArlaIdx = -1;
        for (let i = from; i < cells.length; i++) {
            const c = cells[i].trim();
            if (isFiller(c)) continue;
            if (/R\$/.test(c) || /^\d+[.,]\d{2}$/.test(c)) valorArlaIdx = i;
            break;
        }

        if (litrosIdx === -1) return null;

        return {
            mes, dataRaw,
            kmRaw: kmIdx > -1 ? cells[kmIdx].trim() : '',
            posto: postoIdx > -1 ? cells[postoIdx].trim() : '',
            litrosRaw: cells[litrosIdx].trim(),
            valorDieselRaw: valorDieselIdx > -1 ? cells[valorDieselIdx].trim() : '',
            valorArlaRaw: valorArlaIdx > -1 ? cells[valorArlaIdx].trim() : ''
        };
    },
    setupDragDrop() {
        const area = document.getElementById('csv-drop-area');
        if (!area) return;
        ['dragenter', 'dragover'].forEach(e => area.addEventListener(e, ev => { ev.preventDefault(); area.classList.add('dragover'); }));
        ['dragleave', 'drop'].forEach(e => area.addEventListener(e, ev => { ev.preventDefault(); area.classList.remove('dragover'); }));
        area.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) this.processFile(f); });
    },
    handleFile(event) { const f = event.target.files[0]; if (f) this.processFile(f); },

    // ===== FLEET SPREADSHEET PARSER =====
    parseFleetCSV(text, fileName) {
        const lines = text.split(/\r?\n/);
        // Extract plate from filename (e.g. "JCU7I43 - ABASTECIDAS.csv" -> "JCU7I43")
        const placaMatch = fileName.match(/([A-Z]{3}\d[A-Z0-9]\d{2})/i);
        const placa = placaMatch ? placaMatch[1].toUpperCase() : '';

        const rows = [];
        for (let i = 2; i < lines.length; i++) { // skip rows 0 (A,,,...) and 1 (header)
            const line = lines[i];
            if (!line || !line.trim()) continue;

            // Parse CSV line respecting quotes
            const cells = [];
            let current = '', inQuotes = false;
            for (let j = 0; j < line.length; j++) {
                const c = line[j];
                if (c === '"') { if (inQuotes && line[j + 1] === '"') { current += '"'; j++; } else { inQuotes = !inQuotes; } }
                else if (c === ',' && !inQuotes) { cells.push(current.trim()); current = ''; }
                else { current += c; }
            }
            cells.push(current.trim());

            // Columns: A(0)=?, B(1)=Mês, C(2)=Data, D(3)=KM, E(4)=Posto, F(5)=Litros, G(6)=Valor Diesel, H(7)=Valor Arla
            const mes = (cells[1] || '').trim();
            const dataRaw = (cells[2] || '').trim();
            const kmRaw = (cells[3] || '').trim();
            const posto = (cells[4] || '').trim();
            const litrosRaw = (cells[5] || '').trim();
            const valorDieselRaw = (cells[6] || '').trim();
            const valorArlaRaw = (cells[7] || '').trim();

            // Skip empty rows (separator rows between months)
            if (!mes && !dataRaw && !posto && !litrosRaw && !valorDieselRaw) continue;
            // Skip header-like rows
            if (mes === 'MÊS' || dataRaw === 'DATA') continue;

            rows.push({
                mes, dataRaw, kmRaw, posto, litrosRaw, valorDieselRaw, valorArlaRaw, placa
            });
        }
        return { placa, rows };
    },

    async processFile(file) {
        this.fileName = file.name;
        this.rawText = await file.text();
        const type = document.getElementById('import-type').value;

        if (type === 'fuelings-frota') {
            this.processFleetFile();
        } else if (type === 'freights-frota') {
            this.processFleetFreightFile();
        } else {
            this.processGenericFile();
        }
    },

    processFleetFile() {
        const { placa, rows } = this.parseFleetCSV(this.rawText, this.fileName);
        if (rows.length === 0) { Utils.showToast('Nenhum dado encontrado no arquivo', 'error'); return; }
        this.renderFuelingPreview(placa, rows);
    },

    renderFuelingPreview(placa, rows) {
        this.lastFuelingRows = rows;
        const currentYear = new Date().getFullYear();

        document.getElementById('import-preview').innerHTML = `
            <div class="card"><div class="card-header"><h3>Preview — ${rows.length} linhas encontradas</h3></div><div class="card-body">
                <div class="form-row mb-2">
                    <div class="form-group"><label class="form-label">Placa</label><input type="text" class="form-control" id="fleet-placa" value="${placa}" placeholder="Ex: JCU7I43" style="max-width:150px;font-weight:700;text-transform:uppercase"></div>
                    <div class="form-group"><label class="form-label">Ano base das datas *</label><input type="number" class="form-control" id="fleet-ano" value="${currentYear}" style="max-width:100px" placeholder="2025">
                    <small class="text-muted">Para datas dd/mm sem ano</small></div>
                </div>
                <div class="table-container mt-2" style="max-height:400px;overflow-y:auto"><table class="data-table"><thead><tr><th>Mês</th><th>Data</th><th>KM</th><th>Posto</th><th>Litros</th><th>Valor Diesel</th><th>Valor Arla</th></tr></thead><tbody>${rows.slice(0, 30).map(r => `<tr>
                    <td>${r.mes}</td><td>${r.dataRaw}</td><td>${r.kmRaw}</td><td>${Utils.esc(r.posto)}</td>
                    <td>${r.litrosRaw}</td><td>${r.valorDieselRaw}</td><td>${r.valorArlaRaw || '—'}</td>
                </tr>`).join('')}</tbody></table></div>
                ${rows.length > 30 ? `<p class="text-muted mt-1">Mostrando 30 de ${rows.length} linhas</p>` : ''}
                <button class="btn btn-primary btn-lg mt-3" onclick="Pages.dataImport.executeFleetImport()">📥 Importar ${rows.length} Abastecimentos</button>
            </div></div>`;
    },

    async executeFleetImport() {
        const placa = document.getElementById('fleet-placa').value.trim().toUpperCase();
        const anoBase = parseInt(document.getElementById('fleet-ano').value) || new Date().getFullYear();

        if (!placa) { Utils.showToast('Informe a placa do caminhão', 'warning'); return; }

        // Get or create truck
        let truck = await db.getTruckByPlaca(placa);
        if (!truck) {
            await db.add('trucks', { placa, status: 'ativo' });
            truck = await db.getTruckByPlaca(placa);
        }

        const rows = this.lastFuelingRows || [];
        const items = [];
        let errors = [];

        for (const r of rows) {
            try {
                const litros = Utils.parseNumber(r.litrosRaw);
                const valorTotal = Utils.parseNumber(r.valorDieselRaw);
                const valorArla = Utils.parseNumber(r.valorArlaRaw);
                const km = Utils.parseNumber(r.kmRaw);
                const valorLitro = litros > 0 ? parseFloat((valorTotal / litros).toFixed(4)) : 0;
                const data = Utils.parseDate(r.dataRaw, anoBase);

                if (!data || litros <= 0) { errors.push(`Linha ignorada: ${r.dataRaw} — sem data ou litros`); continue; }

                const item = {
                    truckId: truck.id,
                    data,
                    km,
                    posto: r.posto,
                    litros,
                    valorLitro,
                    valorTotal,
                    valorArla,
                    tipoComb: valorArla > 0 ? 'Diesel+Arla' : 'Diesel'
                };
                items.push(item);
            } catch (e) {
                errors.push(`Erro na linha ${r.dataRaw}: ${e.message}`);
            }
        }

        if (items.length === 0) { Utils.showToast('Nenhum registro válido para importar', 'error'); return; }

        if (!confirm(`Importar ${items.length} abastecimentos para ${placa}? ${errors.length ? errors.length + ' linhas com erro serão ignoradas.' : ''}`)) return;

        const result = await db.bulkAdd('fuelings', items);
        if (result.errors.length) console.error('Erro ao importar abastecimentos:', result.errors);
        const dbErrorMsg = result.errors.length ? ` Erro: ${result.errors[0].message || result.errors[0]}` : '';
        Utils.showToast(`✅ Importados ${result.added} abastecimentos para ${placa}!${errors.length ? ' ' + errors.length + ' ignorados.' : ''}${dbErrorMsg}`, result.added > 0 ? 'success' : 'error');
        if (errors.length) console.warn('Import errors:', errors);
    },

    // ===== FLEET FREIGHT PARSER =====
    parseFleetFreightCSV(text, fileName) {
        const lines = text.split(/\r?\n/);
        const placaMatch = fileName.match(/([A-Z]{3}\d[A-Z0-9]\d{2})/i);
        const placa = placaMatch ? placaMatch[1].toUpperCase() : '';

        const rows = [];
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (!line || !line.trim()) continue;

            // Parse CSV line respecting quotes
            const cells = [];
            let current = '', inQuotes = false;
            for (let j = 0; j < line.length; j++) {
                const c = line[j];
                if (c === '"') { if (inQuotes && line[j + 1] === '"') { current += '"'; j++; } else { inQuotes = !inQuotes; } }
                else if (c === ',' && !inQuotes) { cells.push(current.trim()); current = ''; }
                else { current += c; }
            }
            cells.push(current.trim());

            // Columns: A(0)=?, B(1)=Tipo(1/0), C(2)=Cidades, D(3)=?, E(4)=KM, F(5)=Data
            const tipoRaw = (cells[1] || '').trim();
            const cidadesRaw = (cells[2] || '').trim();
            const kmRaw = (cells[4] || '').trim();
            const dataRaw = (cells[5] || '').trim();

            // Skip empty/header rows
            if (!cidadesRaw && !dataRaw && !kmRaw) continue;
            // Skip rows that look like headers
            if (cidadesRaw.toUpperCase() === 'CIDADES' || cidadesRaw.toUpperCase() === 'ORIGEM' || dataRaw.toUpperCase() === 'DATA') continue;
            // Must have at least a city name to be valid
            if (!cidadesRaw || cidadesRaw.length < 3) continue;

            // Split "Origem - Destino" into two cities
            let origem = '', destino = '';
            const separators = [' - ', ' – ', ' — ', ' x ', ' X '];
            let found = false;
            for (const sep of separators) {
                const idx = cidadesRaw.indexOf(sep);
                if (idx > 0) {
                    origem = cidadesRaw.substring(0, idx).trim();
                    destino = cidadesRaw.substring(idx + sep.length).trim();
                    found = true;
                    break;
                }
            }
            if (!found) { origem = cidadesRaw; destino = ''; }

            const tipo = tipoRaw === '1' ? 'carregado' : tipoRaw === '0' ? 'vazio' : tipoRaw;

            rows.push({ tipo, tipoRaw, origem, destino, cidadesRaw, kmRaw, dataRaw, placa });
        }
        return { placa, rows };
    },

    processFleetFreightFile() {
        const { placa, rows } = this.parseFleetFreightCSV(this.rawText, this.fileName);
        if (rows.length === 0) { Utils.showToast('Nenhum frete encontrado no arquivo', 'error'); return; }
        this.renderFreightPreview(placa, rows);
    },

    async renderFreightPreview(placa, rows) {
        this.lastFreightRows = rows;
        const currentYear = new Date().getFullYear();

        const drivers = (await db.getAll('users')).filter(u => u.role === 'motorista');
        const truck = placa ? await db.getTruckByPlaca(placa) : null;
        const suggestedDriver = truck ? await db.getDriverForTruck(truck.id) : null;

        document.getElementById('import-preview').innerHTML = `
            <div class="card"><div class="card-header"><h3>Preview — ${rows.length} fretes encontrados</h3></div><div class="card-body">
                <div class="form-row mb-2">
                    <div class="form-group"><label class="form-label">Placa</label><input type="text" class="form-control" id="fleet-placa" value="${placa}" placeholder="Ex: JCU7I43" style="max-width:150px;font-weight:700;text-transform:uppercase"></div>
                    <div class="form-group"><label class="form-label">Ano base das datas *</label><input type="number" class="form-control" id="fleet-ano" value="${currentYear}" style="max-width:100px" placeholder="2025">
                    <small class="text-muted">Para datas dd/mm sem ano</small></div>
                    <div class="form-group"><label class="form-label">Motorista</label><select class="form-control" id="fleet-userId" style="max-width:220px"><option value="">— Nenhum específico —</option>${drivers.map(d => `<option value="${d.id}" ${suggestedDriver?.id === d.id ? 'selected' : ''}>${Utils.esc(d.nome)}</option>`).join('')}</select></div>
                </div>
                <div class="card mb-3" style="background:var(--bg-primary);border:2px solid var(--accent-primary)">
                    <div class="card-body">
                        <label class="form-label" style="font-weight:700;color:var(--accent-primary)">💲 Modalidade de Preço do Frete</label>
                        <select class="form-control" id="fleet-modalidade" onchange="Pages.dataImport.onFreightModalidadeChange()" style="max-width:350px;font-weight:600">
                            <option value="kmPlaca">📏 Taxa por KM da Placa (KM × R$/KM)</option>
                            <option value="fechado">💰 Frete Fechado (valor fixo por viagem)</option>
                        </select>
                        <div id="fleet-modalidade-info" class="mt-1" style="font-size:0.8rem;color:var(--text-secondary)"></div>
                        <div id="fleet-frete-fixo-input" style="display:none" class="mt-2">
                            <div class="form-row">
                                <div class="form-group"><label class="form-label">Valor fixo por frete R$</label>
                                <input type="number" step="0.01" class="form-control" id="fleet-frete-fixo-valor" placeholder="Ex: 2500.00" style="max-width:200px;font-weight:700"></div>
                                <div class="form-group"><label class="form-label" style="color:var(--accent-warning);font-weight:700">🤝 Comissão do Motorista R$</label>
                                <input type="number" step="0.01" class="form-control" id="fleet-comissao-fechado" placeholder="Ex: 800.00" style="max-width:200px;font-weight:700"></div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="table-container mt-2" style="max-height:400px;overflow-y:auto"><table class="data-table"><thead><tr><th>Tipo</th><th>Origem</th><th>Destino</th><th>KM</th><th>Data</th></tr></thead><tbody>${rows.slice(0, 30).map(r => `<tr>
                    <td><span class="badge ${r.tipo === 'carregado' ? 'badge-success' : r.tipo === 'vazio' ? 'badge-warning' : 'badge-info'}">${Utils.esc(r.tipo)}</span></td>
                    <td>${Utils.esc(r.origem)}</td><td>${Utils.esc(r.destino) || '—'}</td><td>${r.kmRaw}</td>
                    <td>${r.dataRaw}</td>
                </tr>`).join('')}</tbody></table></div>
                ${rows.length > 30 ? `<p class="text-muted mt-1">Mostrando 30 de ${rows.length} linhas</p>` : ''}
                <button class="btn btn-primary btn-lg mt-3" onclick="Pages.dataImport.executeFleetFreightImport()">📥 Importar ${rows.length} Fretes</button>
            </div></div>`;
        this.onFreightModalidadeChange();
    },

    async onFreightModalidadeChange() {
        const mod = document.getElementById('fleet-modalidade').value;
        const info = document.getElementById('fleet-modalidade-info');
        const fixoDiv = document.getElementById('fleet-frete-fixo-input');

        if (mod === 'kmPlaca') {
            fixoDiv.style.display = 'none';
            const placa = document.getElementById('fleet-placa').value.trim().toUpperCase();
            let rates;
            if (placa) {
                const truck = await db.getTruckByPlaca(placa);
                rates = truck ? await db.getKmRatesForTruck(truck.id) : await db.getKmRates();
            } else {
                rates = await db.getKmRates();
            }
            info.innerHTML = `Taxas atuais: <strong>Carregado R$ ${rates.carregado}/km</strong>  |  <strong>Vazio R$ ${rates.vazio}/km</strong><br>O valor do frete será calculado: KM × Taxa do tipo (carregado ou vazio)`;
        } else {
            fixoDiv.style.display = 'block';
            info.innerHTML = 'Todas as viagens serão importadas com o valor fixo informado abaixo.';
        }
    },

    async executeFleetFreightImport() {
        const placa = document.getElementById('fleet-placa').value.trim().toUpperCase();
        const anoBase = parseInt(document.getElementById('fleet-ano').value) || new Date().getFullYear();
        const modalidade = document.getElementById('fleet-modalidade').value;
        const userId = parseInt(document.getElementById('fleet-userId')?.value) || null;

        if (!placa) { Utils.showToast('Informe a placa do caminhão', 'warning'); return; }

        let truck = await db.getTruckByPlaca(placa);
        if (!truck) {
            await db.add('trucks', { placa, status: 'ativo' });
            truck = await db.getTruckByPlaca(placa);
        }

        // Get rates for kmPlaca mode
        let rates = null;
        if (modalidade === 'kmPlaca') {
            rates = await db.getKmRatesForTruck(truck.id);
        }

        let valorFixo = 0;
        let comissaoFixa = 0;
        if (modalidade === 'fechado') {
            valorFixo = parseFloat(document.getElementById('fleet-frete-fixo-valor').value) || 0;
            comissaoFixa = parseFloat(document.getElementById('fleet-comissao-fechado').value) || 0;
            if (valorFixo <= 0) { Utils.showToast('Informe o valor fixo do frete', 'warning'); return; }
        }

        const rows = this.lastFreightRows || [];
        const items = [];
        let errors = [];

        for (const r of rows) {
            try {
                const km = Utils.parseNumber(r.kmRaw);
                const data = Utils.parseDate(r.dataRaw, anoBase);

                if (!data) { errors.push(`Linha ignorada: ${r.cidadesRaw} — sem data`); continue; }

                let valorFrete = 0;
                let taxaKm = 0;
                if (modalidade === 'kmPlaca') {
                    taxaKm = r.tipo === 'carregado' ? rates.carregado : rates.vazio;
                    valorFrete = km * taxaKm;
                } else {
                    valorFrete = valorFixo;
                    taxaKm = km > 0 ? parseFloat((valorFixo / km).toFixed(4)) : 0;
                }

                const item = {
                    truckId: truck.id,
                    userId,
                    data,
                    cliente: '',
                    origem: r.origem,
                    destino: r.destino,
                    km,
                    tipo: r.tipo,
                    modalidade,
                    taxaKm,
                    valorFrete: parseFloat(valorFrete.toFixed(2)),
                    comissaoFechado: modalidade === 'fechado' ? comissaoFixa : 0
                };
                items.push(item);
            } catch (e) {
                errors.push(`Erro: ${r.cidadesRaw} — ${e.message}`);
            }
        }

        if (items.length === 0) { Utils.showToast('Nenhum frete válido para importar', 'error'); return; }

        const totalValor = items.reduce((s, i) => s + i.valorFrete, 0);
        if (!confirm(`Importar ${items.length} fretes para ${placa}?\nModalidade: ${modalidade === 'kmPlaca' ? 'Taxa KM' : 'Frete Fechado'}\nValor total estimado: ${Utils.formatCurrency(totalValor)}\n${errors.length ? errors.length + ' linhas ignoradas.' : ''}`)) return;

        const result = await db.bulkAdd('freights', items);
        if (result.errors.length) console.error('Erro ao importar fretes:', result.errors);
        const dbErrorMsg = result.errors.length ? ` Erro: ${result.errors[0].message || result.errors[0]}` : '';
        Utils.showToast(`✅ Importados ${result.added} fretes para ${placa}!${errors.length ? ' ' + errors.length + ' ignorados.' : ''}${dbErrorMsg}`, result.added > 0 ? 'success' : 'error');
        if (errors.length) console.warn('Import errors:', errors);
    },

    // ===== GENERIC CSV IMPORT (existing) =====
    async processGenericFile() {
        this.csvData = Utils.parseCSV(this.rawText);
        if (this.csvData.rows.length === 0) { Utils.showToast('Arquivo vazio ou inválido', 'error'); return; }
        const type = document.getElementById('import-type').value;
        const fieldMap = this.getFieldMap(type);
        let driverPickerHtml = '';
        if (type === 'freights') {
            const drivers = (await db.getAll('users')).filter(u => u.role === 'motorista');
            driverPickerHtml = `<div class="form-group"><label class="form-label">Motorista (aplica a todas as linhas)</label><select class="form-control" id="map-userId" style="max-width:220px"><option value="">— Nenhum específico —</option>${drivers.map(d => `<option value="${d.id}">${Utils.esc(d.nome)}</option>`).join('')}</select></div>`;
        }
        document.getElementById('import-preview').innerHTML = `
            <div class="card"><div class="card-header"><h3>Preview — ${this.csvData.rows.length} linhas encontradas</h3></div><div class="card-body">
                <p class="text-muted mb-2">Mapeie as colunas do CSV para os campos do sistema:</p>
                <div class="form-row">${fieldMap.map(f => `<div class="form-group">
                    <label class="form-label">${f.label}</label>
                    <select class="form-control" id="map-${f.key}"><option value="">— Ignorar —</option>${this.csvData.headers.map(h => `<option value="${h}" ${h.toLowerCase().includes(f.hint) ? 'selected' : ''}>${h}</option>`).join('')}</select>
                </div>`).join('')}${driverPickerHtml}</div>
                <div class="table-container mt-2" style="max-height:300px;overflow-y:auto"><table class="data-table"><thead><tr>${this.csvData.headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${this.csvData.rows.slice(0, 10).map(r => `<tr>${this.csvData.headers.map(h => `<td>${r[h] || ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
                ${this.csvData.rows.length > 10 ? `<p class="text-muted mt-1">Mostrando 10 de ${this.csvData.rows.length} linhas</p>` : ''}
                <button class="btn btn-primary btn-lg mt-3" onclick="Pages.dataImport.executeImport()">📥 Importar ${this.csvData.rows.length} Registros</button>
            </div></div>`;
    },
    getFieldMap(type) {
        const maps = {
            fuelings: [{ key: 'placa', label: 'Placa', hint: 'placa' }, { key: 'data', label: 'Data', hint: 'data' }, { key: 'litros', label: 'Litros', hint: 'litr' }, { key: 'valorLitro', label: 'Valor/Litro', hint: 'litro' }, { key: 'valorTotal', label: 'Total', hint: 'total' }, { key: 'km', label: 'KM', hint: 'km' }, { key: 'posto', label: 'Posto', hint: 'posto' }, { key: 'tipoComb', label: 'Combustível', hint: 'comb' }],
            freights: [{ key: 'placa', label: 'Placa', hint: 'placa' }, { key: 'data', label: 'Data', hint: 'data' }, { key: 'origem', label: 'Origem', hint: 'orig' }, { key: 'destino', label: 'Destino', hint: 'dest' }, { key: 'km', label: 'KM', hint: 'km' }, { key: 'tipo', label: 'Tipo (carregado/vazio)', hint: 'tipo' }, { key: 'valorFrete', label: 'Valor Frete', hint: 'valor' }, { key: 'cliente', label: 'Cliente', hint: 'client' }],
            fines: [{ key: 'placa', label: 'Placa', hint: 'placa' }, { key: 'data', label: 'Data', hint: 'data' }, { key: 'descricao', label: 'Descrição', hint: 'desc' }, { key: 'valor', label: 'Valor', hint: 'valor' }, { key: 'local', label: 'Local', hint: 'local' }, { key: 'pontos', label: 'Pontos', hint: 'pont' }, { key: 'status', label: 'Status', hint: 'status' }],
            trucks: [{ key: 'placa', label: 'Placa', hint: 'placa' }, { key: 'modelo', label: 'Modelo', hint: 'model' }, { key: 'ano', label: 'Ano', hint: 'ano' }]
        };
        return maps[type] || [];
    },
    async executeImport() {
        const type = document.getElementById('import-type').value;
        const fieldMap = this.getFieldMap(type);
        const mapping = {};
        fieldMap.forEach(f => { const sel = document.getElementById('map-' + f.key); if (sel) mapping[f.key] = sel.value; });
        const driverId = type === 'freights' ? (parseInt(document.getElementById('map-userId')?.value) || null) : null;

        const items = [];
        for (const row of this.csvData.rows) {
            const item = {};
            for (const [field, col] of Object.entries(mapping)) {
                if (!col) continue;
                let val = row[col] || '';
                if (['litros', 'valorLitro', 'valorTotal', 'valor', 'km', 'pontos', 'ano', 'valorFrete', 'taxaKm'].includes(field)) val = Utils.parseNumber(val);
                else if (field === 'data') val = Utils.parseDate(val);
                else if (field === 'placa') val = val.toUpperCase().trim();
                item[field] = val;
            }
            // Resolve placa to truckId
            if (item.placa && type !== 'trucks') {
                let truck = await db.getTruckByPlaca(item.placa);
                if (!truck) { await db.add('trucks', { placa: item.placa, status: 'ativo' }); truck = await db.getTruckByPlaca(item.placa); }
                item.truckId = truck.id;
                delete item.placa;
            }
            if (type === 'trucks' && item.placa) item.status = item.status || 'ativo';
            if (type === 'freights') item.userId = driverId;
            items.push(item);
        }

        const storeName = type;
        const result = await db.bulkAdd(storeName, items);
        Utils.showToast(`Importados ${result.added} registros! ${result.errors.length ? result.errors.length + ' erros.' : ''}`, result.errors.length ? 'warning' : 'success');
        if (result.errors.length) console.warn('Import errors:', result.errors);
    }
};
