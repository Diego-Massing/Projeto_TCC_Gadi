// ===== JORNADA DOS MOTORISTAS (pelo rastreador) =====
// Trechos com motor ligado vêm da Edge Function jornada-trechos (Getrak, Sascar ou o que o
// coletor do PC gravou do New Rastreamento). Regra de cada dia:
//   jornada = da 1ª vez que liga o motor até a última vez que desliga, menos as paradas de
//   1h ou mais (intervalo); paradas menores contam como trabalho. Trecho que passa da
//   meia-noite é dividido entre os dois dias. Trechos de menos de 2 min parados são ruído.
// Motorista vem sempre do Frota Control. Se o caminhão teve mais de um motorista no mês, o
// admin define até qual dia é de cada um (tabela jornada_motoristas, por caminhão + mês).
Pages.jornada = {
    INTERVALO_MIN: 60,   // parada a partir disso = intervalo (não conta)
    LIMITE_DIA_H: 8,     // jornada normal
    LIMITE_EXTRA_H: 10,  // 8h + 2h extras
    LIMITE_SEMANA_H: 44,

    _truck: null, _mes: null, _data: null,

    esc(s) { return Utils.esc(s); },

    // "YYYY-MM-DDTHH:MM:SS" (horário de Brasília) → ms tratando como UTC "ingênuo"
    ms(s) {
        const [d, t = '00:00:00'] = String(s).split('T');
        const [y, m, dd] = d.split('-').map(Number);
        const [h, mi, se] = t.split(':').map(Number);
        return Date.UTC(y, m - 1, dd, h || 0, mi || 0, se || 0);
    },
    diaIso(ms) { return new Date(ms).toISOString().slice(0, 10); },
    somaDias(d, n) { return this.diaIso(this.ms(d) + n * 86400000); },
    hm(seg) {
        seg = Math.max(0, Math.round(seg || 0));
        return `${String(Math.floor(seg / 3600)).padStart(2, '0')}:${String(Math.floor(seg % 3600 / 60)).padStart(2, '0')}`;
    },
    diaBR(d) { return d.slice(8, 10) + '/' + d.slice(5, 7); },
    semana(d) { return ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(this.ms(d)).getUTCDay()]; },

    mesPadrao() {
        const h = new Date();
        const d = new Date(h.getFullYear(), h.getMonth() - (h.getDate() <= 10 ? 1 : 0), 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    },
    limitesMes(mes) {
        const [y, m] = mes.split('-').map(Number);
        return [`${mes}-01`, `${mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`];
    },
    diasEntre(de, ate) {
        const out = [];
        for (let d = de; d <= ate; d = this.somaDias(d, 1)) out.push(d);
        return out;
    },

    // ---------- cálculo ----------
    calcularDias(trechos, de, ate) {
        const t = (trechos || [])
            .map(x => ({ s: this.ms(x.ini), e: this.ms(x.fim), mov: +x.mov_seg || 0, par: +x.parado_seg || 0, km: +x.km || 0 }))
            .filter(x => x.e >= x.s && (x.e - x.s >= 120000 || x.km >= 0.5))
            .sort((a, b) => a.s - b.s);
        // corta na meia-noite, dividindo tempo e KM na proporção
        const porDia = new Map();
        for (const x of t) {
            const dur = (x.e - x.s) || 1;
            let s = x.s;
            do {
                const meia = Math.floor(s / 86400000) * 86400000 + 86400000;
                const f = Math.min(x.e, meia), fr = (f - s) / dur || (x.e === x.s ? 1 : 0);
                const d = this.diaIso(s);
                if (!porDia.has(d)) porDia.set(d, []);
                porDia.get(d).push({ s, f, mov: x.mov * fr, par: x.par * fr, km: x.km * fr });
                s = f;
            } while (s < x.e);
        }
        const lim = this.INTERVALO_MIN * 60000;
        return this.diasEntre(de, ate).map(dia => {
            const ps = porDia.get(dia);
            if (!ps) return { dia, vazio: true };
            let intervalos = 0, nInt = 0, curtas = 0;
            for (let i = 0; i < ps.length - 1; i++) {
                const g = ps[i + 1].s - ps[i].f;
                if (g <= 0) continue;
                if (g >= lim) { intervalos += g; nInt++; } else curtas += g;
            }
            const ini = ps[0].s, fim = ps[ps.length - 1].f;
            const jornada = (fim - ini - intervalos) / 1000;
            return {
                dia, ini, fim,
                fimTxt: fim === this.ms(dia) + 86400000 ? '24:00' : new Date(fim).toISOString().slice(11, 16),
                iniTxt: new Date(ini).toISOString().slice(11, 16),
                dirigindo: ps.reduce((s, p) => s + p.mov, 0),
                parado: ps.reduce((s, p) => s + p.par, 0),
                curtas: curtas / 1000, intervalos: intervalos / 1000, nInt,
                jornada, extra: Math.max(0, jornada - this.LIMITE_DIA_H * 3600),
                km: ps.reduce((s, p) => s + p.km, 0),
            };
        });
    },

    // ---------- tela ----------
    async render() {
        const trucks = (await db.getAll('trucks')).sort((a, b) => (a.placa || '').localeCompare(b.placa || ''));
        this._trucks = trucks;
        if (App.currentPage !== 'jornada') return;
        document.getElementById('page-content').innerHTML = `
            <div class="page-header"><div class="page-header-row">
                <div><h1 class="page-title">⏱️ Jornada</h1><p class="page-subtitle">Jornada dos motoristas montada pela ignição do rastreador</p></div>
            </div></div>
            <div class="page-body">
                <div class="filter-bar">
                    <div class="form-group"><label class="form-label">Caminhão</label><select class="form-control" id="jr-truck">
                        <option value="">Selecione</option>
                        ${trucks.map(t => `<option value="${t.id}" ${String(this._truck || '') === String(t.id) ? 'selected' : ''}>${this.esc(t.placa)}</option>`).join('')}
                    </select></div>
                    <div class="form-group"><label class="form-label">Mês</label><input type="month" class="form-control" id="jr-mes" value="${this._mes || this.mesPadrao()}"></div>
                    <button class="btn btn-primary" id="jr-buscar" onclick="Pages.jornada.load()" style="align-self:flex-end">🔎 Montar jornada</button>
                </div>
                <p class="text-muted" style="font-size:0.75rem;margin:-4px 0 12px">Jornada do dia = da 1ª vez que liga o motor até a última vez que desliga, menos as paradas de ${this.INTERVALO_MIN} min ou mais (intervalo). Paradas menores (carga, fila, espera) contam como trabalho. O motorista vem do Frota Control.</p>
                <div id="jr-content">${this._data ? '' : '<div class="empty-state"><div class="empty-icon">⏱️</div><h3>Escolha o caminhão e o mês</h3><p>A busca lê o rastreador e leva de 5 a 40 segundos.</p></div>'}</div>
            </div>`;
        if (this._data) this.renderReport();
    },

    async load() {
        const truckId = parseInt(document.getElementById('jr-truck').value);
        const mes = document.getElementById('jr-mes').value;
        if (!truckId) { Utils.showToast('Selecione o caminhão', 'warning'); return; }
        if (!/^\d{4}-\d{2}$/.test(mes)) { Utils.showToast('Informe o mês', 'warning'); return; }
        this._truck = truckId; this._mes = mes;
        const [de, ate] = this.limitesMes(mes);

        const el = document.getElementById('jr-content');
        const btn = document.getElementById('jr-buscar');
        btn.disabled = true;
        const inicio = Date.now();
        const tick = () => { el.innerHTML = `<div class="empty-state"><div class="empty-icon">⏳</div><h3>Lendo o rastreador…</h3><p>${Math.round((Date.now() - inicio) / 1000)}s</p></div>`; };
        tick();
        const timer = setInterval(tick, 1000);
        try {
            const [resp, users, closings, freights, saved] = await Promise.all([
                supabase.functions.invoke('jornada-trechos', { body: { truckId, dateFrom: de, dateTo: ate } }),
                db.getAll('users'),
                supabase.from('driver_closings').select('"driverId", "driverName", "dataInicio", "dataFim"')
                    .eq('truckId', truckId).lte('dataInicio', ate).gte('dataFim', de),
                supabase.from('freights').select('"userId", data').eq('truckId', truckId).gte('data', de).lte('data', ate),
                supabase.from('jornada_motoristas').select('*').eq('truckId', truckId).eq('mes', mes).order('dataInicio'),
            ]);
            if (resp.error) {
                const body = await resp.error.context?.json?.().catch(() => null);
                throw new Error(body?.error || resp.error.message);
            }
            for (const r of [closings, freights, saved]) if (r.error) throw r.error;
            this._data = {
                truckId, mes, de, ate, ...resp.data,
                dias: this.calcularDias(resp.data.trechos, de, ate),
                users, closings: closings.data || [], freights: freights.data || [],
            };
            this._data.periodos = this.periodosSalvos(saved.data || []);
            this._data.candidatos = this.candidatos();
            if (!this._data.periodos) {
                const c = this._data.candidatos;
                if (c.length <= 1) this._data.periodos = [{ driverId: c[0]?.id ?? null, dataInicio: de, dataFim: ate, auto: true }];
            }
            this.renderReport();
            if (!this._data.periodos) this.abrirDivisao();
        } catch (e) {
            console.error('jornada:', e);
            this._data = null;
            el.innerHTML = `<div class="card"><div class="card-body text-center" style="color:var(--accent-danger)">Erro: ${this.esc(e.message || 'falha ao consultar o rastreador')}</div></div>`;
        } finally {
            clearInterval(timer);
            btn.disabled = false;
        }
    },

    periodosSalvos(rows) {
        if (!rows.length) return null;
        return rows.map(r => ({ driverId: r.driverId, dataInicio: r.dataInicio, dataFim: r.dataFim }));
    },

    nome(id) {
        if (!id) return 'Sem motorista definido';
        const u = this._data.users.find(x => x.id === id);
        if (u) return u.nome;
        return this._data.closings.find(c => c.driverId === id)?.driverName || `Motorista #${id}`;
    },

    // Quem pode ter dirigido no mês: fechamento salvo na placa, frete marcado na placa,
    // ou motorista ativo vinculado à placa no cadastro. Ordem: pela 1ª evidência no mês.
    candidatos() {
        const { de, ate, closings, freights, users, truckId } = this._data;
        const ev = new Map();
        const add = (id, d, peso) => {
            if (!id) return;
            const o = ev.get(id) || { id, inicio: null, inicioFrete: null };
            if (peso === 'frete') o.inicioFrete = !o.inicioFrete || d < o.inicioFrete ? d : o.inicioFrete;
            else if (d) o.inicio = !o.inicio || d < o.inicio ? d : o.inicio;
            ev.set(id, o);
        };
        closings.forEach(c => add(c.driverId, c.dataInicio < de ? de : c.dataInicio, 'fech'));
        freights.forEach(f => add(f.userId, f.data, 'frete'));
        users.filter(u => u.role === 'motorista' && u.ativo !== false && u.truckId === truckId).forEach(u => add(u.id, null, 'cad'));
        return [...ev.values()]
            .map(o => ({ id: o.id, nome: this.nome(o.id), inicio: o.inicioFrete || o.inicio || de }))
            .sort((a, b) => a.inicio.localeCompare(b.inicio) || a.nome.localeCompare(b.nome))
            .map(o => ({ ...o, inicio: o.inicio > ate ? ate : o.inicio }));
    },

    sugestao() {
        const { de, ate } = this._data;
        const c = this._data.candidatos;
        return c.map((x, i) => {
            const ini = i === 0 ? de : null;
            return { driverId: x.id, dataInicio: ini, proxIni: c[i + 1]?.inicio };
        }).map((p, i, arr) => {
            const dataInicio = i === 0 ? de : this.somaDias(arr[i - 1].dataFim, 1);
            let dataFim = i === arr.length - 1 ? ate : this.somaDias(p.proxIni, -1);
            if (dataFim < dataInicio) dataFim = dataInicio;
            p.dataFim = dataFim;
            return { driverId: p.driverId, dataInicio, dataFim };
        });
    },

    // ---------- divisão do mês entre motoristas ----------
    abrirDivisao() {
        const d = this._data;
        const atuais = d.periodos && !d.periodos[0]?.auto ? d.periodos : this.sugestao();
        const motoristas = d.users.filter(u => u.role === 'motorista')
            .sort((a, b) => (a.ativo === false) - (b.ativo === false) || a.nome.localeCompare(b.nome));
        this._opts = motoristas.map(u => `<option value="${u.id}">${this.esc(u.nome)}${u.ativo === false ? ' (inativo)' : ''}</option>`).join('');
        const modal = document.getElementById('modal-overlay');
        modal.querySelector('.modal-header h2').textContent = `Motoristas do ${this.esc(d.placa)} em ${this.diaBR(d.de).slice(3)}/${d.mes.slice(0, 4)}`;
        const evid = d.candidatos.map(c => `<li><strong>${this.esc(c.nome)}</strong> — desde ${this.diaBR(c.inicio)}</li>`).join('');
        modal.querySelector('.modal-body').innerHTML = `
            <p style="font-size:0.85rem">Este caminhão teve mais de um motorista no mês (fechamentos, fretes ou cadastro). Defina até qual dia é de cada um — fica salvo para as próximas vezes.</p>
            <ul class="text-muted" style="font-size:0.8rem;margin:0 0 12px 18px">${evid}</ul>
            <div id="jr-periodos">${atuais.map(p => this.linhaPeriodo(p)).join('')}</div>
            <button class="btn btn-sm btn-secondary" onclick="document.getElementById('jr-periodos').insertAdjacentHTML('beforeend', Pages.jornada.linhaPeriodo({}))">＋ Adicionar motorista</button>
            ${App.userRole !== 'admin' ? '<p class="text-muted" style="font-size:0.8rem;margin-top:8px">Só o admin pode salvar a divisão.</p>' : ''}`;
        modal.querySelector('.modal-footer').innerHTML = `<button class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button>
            ${App.userRole === 'admin' ? '<button class="btn btn-primary" onclick="Pages.jornada.salvarDivisao()">Salvar</button>' : ''}`;
        App.openModal();
    },

    linhaPeriodo(p) {
        const { de, ate } = this._data;
        return `<div class="jr-periodo" style="display:grid;grid-template-columns:2fr 1.3fr 1.3fr auto;gap:8px;align-items:end;margin-bottom:8px">
            <div class="form-group" style="margin:0"><label class="form-label">Motorista</label><select class="form-control jr-drv"><option value="">Selecione</option>${this._opts.replace(`value="${p.driverId}"`, `value="${p.driverId}" selected`)}</select></div>
            <div class="form-group" style="margin:0"><label class="form-label">De</label><input type="date" class="form-control jr-de" min="${de}" max="${ate}" value="${p.dataInicio || ''}"></div>
            <div class="form-group" style="margin:0"><label class="form-label">Até</label><input type="date" class="form-control jr-ate" min="${de}" max="${ate}" value="${p.dataFim || ''}"></div>
            <button class="btn btn-sm btn-secondary" style="margin-bottom:4px" onclick="this.closest('.jr-periodo').remove()" title="Remover">✖</button>
        </div>`;
    },

    async salvarDivisao() {
        const d = this._data;
        const ps = [...document.querySelectorAll('#jr-periodos .jr-periodo')].map(r => ({
            driverId: parseInt(r.querySelector('.jr-drv').value) || null,
            dataInicio: r.querySelector('.jr-de').value, dataFim: r.querySelector('.jr-ate').value,
        })).sort((a, b) => a.dataInicio.localeCompare(b.dataInicio));
        if (!ps.length) { Utils.showToast('Adicione pelo menos um motorista', 'warning'); return; }
        for (const p of ps) {
            if (!p.driverId) { Utils.showToast('Escolha o motorista de cada linha', 'warning'); return; }
            if (!p.dataInicio || !p.dataFim || p.dataFim < p.dataInicio) { Utils.showToast('Confira as datas de cada linha', 'warning'); return; }
            if (p.dataInicio < d.de || p.dataFim > d.ate) { Utils.showToast('As datas precisam estar dentro do mês', 'warning'); return; }
        }
        for (let i = 1; i < ps.length; i++) {
            if (ps[i].dataInicio <= ps[i - 1].dataFim) { Utils.showToast(`Datas se sobrepõem: ${this.nome(ps[i - 1].driverId)} e ${this.nome(ps[i].driverId)}`, 'warning'); return; }
        }
        const del = await supabase.from('jornada_motoristas').delete().eq('truckId', d.truckId).eq('mes', d.mes);
        if (del.error) { Utils.showToast('Erro ao salvar: ' + del.error.message, 'error'); return; }
        const ins = await supabase.from('jornada_motoristas').insert(ps.map(p => ({ truckId: d.truckId, mes: d.mes, ...p })));
        if (ins.error) { Utils.showToast('Erro ao salvar: ' + ins.error.message, 'error'); return; }
        d.periodos = ps;
        App.closeModal();
        Utils.showToast('Divisão salva', 'success');
        this.renderReport();
    },

    // ---------- relatório ----------
    resumo(dias) {
        const c = dias.filter(x => !x.vazio);
        return {
            diasRodando: c.length,
            jornada: c.reduce((s, x) => s + x.jornada, 0),
            extra: c.reduce((s, x) => s + x.extra, 0),
            dirigindo: c.reduce((s, x) => s + x.dirigindo, 0),
            km: c.reduce((s, x) => s + x.km, 0),
            acima10: c.filter(x => x.jornada > this.LIMITE_EXTRA_H * 3600).length,
        };
    },

    semanas(dias) {
        const m = new Map();
        for (const x of dias) {
            const dow = new Date(this.ms(x.dia)).getUTCDay();
            const seg = this.somaDias(x.dia, -((dow + 6) % 7));
            const o = m.get(seg) || { seg, dom: this.somaDias(seg, 6), jornada: 0, dias: 0 };
            if (!x.vazio) { o.jornada += x.jornada; o.dias++; }
            m.set(seg, o);
        }
        return [...m.values()];
    },

    tabela(dias) {
        const corJ = (x) => x.jornada > this.LIMITE_EXTRA_H * 3600 ? 'color:var(--accent-danger);font-weight:700'
            : x.jornada > this.LIMITE_DIA_H * 3600 ? 'color:var(--accent-warning);font-weight:600' : 'font-weight:600';
        const linhas = dias.map(x => x.vazio
            ? `<tr style="opacity:0.55"><td style="white-space:nowrap">${this.semana(x.dia)} ${this.diaBR(x.dia)}</td><td colspan="9" class="text-muted">sem movimento</td></tr>`
            : `<tr>
                <td style="white-space:nowrap">${this.semana(x.dia)} ${this.diaBR(x.dia)}</td>
                <td>${x.iniTxt}</td><td>${x.fimTxt}</td>
                <td>${this.hm(x.dirigindo)}</td><td>${this.hm(x.parado)}</td>
                <td>${this.hm(x.curtas)}</td>
                <td>${x.nInt ? `${this.hm(x.intervalos)} <span class="text-muted">(${x.nInt}x)</span>` : '—'}</td>
                <td style="${corJ(x)}">${this.hm(x.jornada)}</td>
                <td>${x.extra ? this.hm(x.extra) : '—'}</td>
                <td style="text-align:right">${Utils.formatNumber(x.km)}</td>
            </tr>`).join('');
        return `<div class="table-container"><table class="data-table">
            <thead><tr><th>Dia</th><th>1ª ligada</th><th>Última desligada</th><th>Dirigindo</th><th>Motor ligado parado</th><th>Paradas &lt; 1h</th><th>Intervalos ≥ 1h</th><th>Jornada</th><th>Acima de 8h</th><th style="text-align:right">KM</th></tr></thead>
            <tbody>${linhas}</tbody></table></div>`;
    },

    secao(titulo, dias, periodo) {
        const r = this.resumo(dias);
        const sem = this.semanas(dias).filter(s => s.dias);
        return `<div class="card jr-secao" style="margin-bottom:16px">
            <div class="card-header"><h3 class="card-title">👤 ${this.esc(titulo)}</h3>
                <span class="text-muted" style="font-size:0.8rem">${this.diaBR(periodo.dataInicio)} a ${this.diaBR(periodo.dataFim)}</span></div>
            <div class="card-body">
                <div class="stats-grid" style="margin-bottom:12px">
                    <div class="stat-card"><div class="stat-label">Dias rodando</div><div class="stat-value">${r.diasRodando}</div></div>
                    <div class="stat-card"><div class="stat-label">Jornada total</div><div class="stat-value">${this.hm(r.jornada)}</div></div>
                    <div class="stat-card"><div class="stat-label">Acima de 8h/dia</div><div class="stat-value">${this.hm(r.extra)}</div></div>
                    <div class="stat-card"><div class="stat-label">Dias acima de 10h</div><div class="stat-value">${r.acima10}</div></div>
                    <div class="stat-card"><div class="stat-label">KM</div><div class="stat-value">${Utils.formatNumber(r.km)}</div></div>
                </div>
                ${sem.length ? `<p style="font-size:0.8rem;margin:0 0 8px"><strong>Por semana (seg a dom):</strong> ${sem.map(s =>
                    `<span style="margin-right:12px;${s.jornada > this.LIMITE_SEMANA_H * 3600 ? 'color:var(--accent-danger);font-weight:600' : ''}">${this.diaBR(s.seg)}–${this.diaBR(s.dom)}: ${this.hm(s.jornada)} (${s.dias} dias)</span>`).join('')}</p>` : ''}
                ${this.tabela(dias)}
            </div></div>`;
    },

    renderReport() {
        const el = document.getElementById('jr-content');
        const d = this._data;
        if (!el || !d) return;
        const total = this.resumo(d.dias);
        const periodos = d.periodos || [{ driverId: null, dataInicio: d.de, dataFim: d.ate }];
        // dias que não caem em período nenhum (divisão com buraco)
        const cobertos = new Set();
        const secoes = periodos.map(p => {
            const dias = d.dias.filter(x => x.dia >= p.dataInicio && x.dia <= p.dataFim);
            dias.forEach(x => cobertos.add(x.dia));
            return this.secao(d.periodos ? this.nome(p.driverId) : 'Motorista a definir', dias, p);
        });
        const soltos = d.dias.filter(x => !cobertos.has(x.dia));
        if (soltos.length) secoes.push(this.secao('Sem motorista definido', soltos, { dataInicio: soltos[0].dia, dataFim: soltos[soltos.length - 1].dia }));
        const varios = d.candidatos.length > 1 || (d.periodos && d.periodos.length > 1);
        const fonte = d.fonte === 'New Rastreamento' && d.atualizado
            ? `New Rastreamento (atualizado em ${new Date(d.atualizado).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })})`
            : d.fonte;
        el.innerHTML = `
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
                <span class="badge badge-info">🛰️ ${this.esc(fonte)}</span>
                <span class="text-muted" style="font-size:0.8rem">${d.trechos.length} trechos com motor ligado</span>
                <span style="flex:1"></span>
                ${varios || App.userRole === 'admin' ? `<button class="btn btn-sm btn-secondary" onclick="Pages.jornada.abrirDivisao()">👥 ${d.periodos && !d.periodos[0]?.auto ? 'Alterar' : 'Definir'} motoristas do mês</button>` : ''}
                <button class="btn btn-sm btn-secondary" onclick="Pages.jornada.imprimir()">🖨️ Imprimir</button>
            </div>
            ${d.diasSemDados?.length ? `<div class="card" style="margin-bottom:12px"><div class="card-body" style="color:var(--accent-warning);font-size:0.85rem">⚠️ Sem dados do rastreador em: ${d.diasSemDados.map(x => this.diaBR(x)).join(', ')} — esses dias podem estar incompletos.</div></div>` : ''}
            ${!d.periodos ? `<div class="card" style="margin-bottom:12px"><div class="card-body" style="color:var(--accent-warning);font-size:0.85rem">⚠️ Este caminhão teve mais de um motorista no mês. Clique em <strong>Definir motoristas do mês</strong> para dividir os dias.</div></div>` : ''}
            <div class="stats-grid" style="margin-bottom:16px">
                <div class="stat-card"><div class="stat-label">Caminhão</div><div class="stat-value">${this.esc(d.placa)}</div></div>
                <div class="stat-card"><div class="stat-label">Dias rodando</div><div class="stat-value">${total.diasRodando}</div></div>
                <div class="stat-card"><div class="stat-label">Jornada no mês</div><div class="stat-value">${this.hm(total.jornada)}</div></div>
                <div class="stat-card"><div class="stat-label">Acima de 8h/dia</div><div class="stat-value">${this.hm(total.extra)}</div></div>
                <div class="stat-card"><div class="stat-label">KM (rastreador)</div><div class="stat-value">${Utils.formatNumber(total.km)}</div></div>
            </div>
            <div id="jr-secoes">${secoes.join('')}</div>`;
    },

    imprimir() {
        const d = this._data;
        if (!d) return;
        const w = window.open('', '_blank');
        if (!w) { Utils.showToast('O navegador bloqueou a janela de impressão', 'warning'); return; }
        const corpo = document.getElementById('jr-secoes').innerHTML;
        w.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Jornada ${this.esc(d.placa)} ${d.mes}</title>
            <style>body{font-family:Arial,sans-serif;font-size:11px;color:#111;margin:16px}h1{font-size:16px;margin:0 0 4px}
            .card{margin-bottom:18px;page-break-inside:avoid}.card-header{display:flex;justify-content:space-between;border-bottom:1px solid #999;margin-bottom:6px}
            .card-title{font-size:13px;margin:4px 0}.stats-grid{display:flex;gap:16px;margin:6px 0}.stat-label{font-size:9px;color:#555}.stat-value{font-size:13px;font-weight:bold}
            table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:2px 4px;text-align:left}th{background:#eee}.text-muted{color:#666}button{display:none}</style></head><body>
            <h1>Jornada pelo rastreador — ${this.esc(d.placa)} — ${d.mes.slice(5)}/${d.mes.slice(0, 4)}</h1>
            <p class="text-muted">Fonte: ${this.esc(d.fonte)}. Jornada do dia = da 1ª ligada do motor à última desligada, menos paradas de ${this.INTERVALO_MIN} min ou mais. Paradas menores contam como trabalho. Gerado em ${new Date().toLocaleString('pt-BR')}.</p>
            ${corpo}</body></html>`);
        w.document.close();
        w.focus();
        w.print();
    },
};
