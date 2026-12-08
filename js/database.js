// ===== DATABASE MODULE (SUPABASE VERSION) =====
// Replaces IndexedDB with Supabase (PostgreSQL + RLS)

class FrotaDatabase {
    constructor() {
        this.userId = null;
    }

    async init() {
        // Init is called in App.init(). 
        // We verify auth session here.
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
            this.userId = session.user.id;
            return true;
        }
        return false;
    }

    setUserId(uid) {
        this.userId = uid;
    }

    // ===== GENERIC CRUD =====

    async add(storeName, data) {
        // Remove 'id' if it's auto-increment (null/undefined) so Postgres generates it
        // BUT Supabase returns the new ID, so we must return it.
        const payload = { ...data };
        if (!payload.id) delete payload.id;

        // Settings is special case (key-value)
        if (storeName === 'settings') {
            return this.setSetting(data.key, data.value);
        }

        const table = storeName === 'users' ? 'app_users' :
            storeName === 'truckExpenses' ? 'truck_expenses' :
                storeName === 'driverExpenses' ? 'driver_expenses' :
                    storeName === 'driverBonuses' ? 'driver_bonuses' :
                        storeName === 'driverDiscounts' ? 'driver_discounts' :
                            storeName === 'driverClosings' ? 'driver_closings' :
                                storeName === 'truckClosings' ? 'truck_closings' :
                                    storeName === 'maintenancePlans' ? 'maintenance_plans' :
                                        storeName === 'tires' ? 'tires' :
                                            storeName === 'tiresHistory' ? 'tires_history' :
                                                storeName === 'miroCobrancas' ? 'miro_cobrancas' :
                                                    storeName === 'miroBoletos' ? 'miro_boletos' :
                                                        storeName;

        const { data: inserted, error } = await supabase
            .from(table)
            .insert(payload)
            .select()
            .single();

        if (error) { console.error(`Error adding to ${storeName}:`, error); throw error; }
        return inserted.id; // Return ID to match IndexedDB behavior (mostly)
    }

    async update(storeName, data) {
        if (storeName === 'settings') {
            return this.setSetting(data.key, data.value);
        }

        const table = storeName === 'users' ? 'app_users' :
            storeName === 'truckExpenses' ? 'truck_expenses' :
                storeName === 'driverExpenses' ? 'driver_expenses' :
                    storeName === 'driverBonuses' ? 'driver_bonuses' :
                        storeName === 'driverDiscounts' ? 'driver_discounts' :
                            storeName === 'driverClosings' ? 'driver_closings' :
                                storeName === 'truckClosings' ? 'truck_closings' :
                                    storeName === 'maintenancePlans' ? 'maintenance_plans' :
                                        storeName === 'tires' ? 'tires' :
                                            storeName === 'tiresHistory' ? 'tires_history' :
                                                storeName === 'miroCobrancas' ? 'miro_cobrancas' :
                                                    storeName === 'miroBoletos' ? 'miro_boletos' :
                                                        storeName;

        const { data: updated, error } = await supabase
            .from(table)
            .update(data)
            .eq('id', data.id)
            .select();

        if (error) { console.error(`Error updating ${storeName}:`, error); throw error; }
        return data.id;
    }

    async delete(storeName, id) {
        if (storeName === 'settings') {
            const { error } = await supabase.from('settings').delete().eq('key', id);
            if (error) throw error;
            return;
        }

        const table = storeName === 'users' ? 'app_users' :
            storeName === 'truckExpenses' ? 'truck_expenses' :
                storeName === 'driverExpenses' ? 'driver_expenses' :
                    storeName === 'driverBonuses' ? 'driver_bonuses' :
                        storeName === 'driverDiscounts' ? 'driver_discounts' :
                            storeName === 'driverClosings' ? 'driver_closings' :
                                storeName === 'truckClosings' ? 'truck_closings' :
                                    storeName === 'maintenancePlans' ? 'maintenance_plans' :
                                        storeName === 'tires' ? 'tires' :
                                            storeName === 'tiresHistory' ? 'tires_history' :
                                                storeName === 'miroCobrancas' ? 'miro_cobrancas' :
                                                    storeName === 'miroBoletos' ? 'miro_boletos' :
                                                        storeName;

        const { error } = await supabase.from(table).delete().eq('id', id);
        if (error) { console.error(`Error deleting from ${storeName}:`, error); throw error; }
    }

    async getById(storeName, id) {
        if (storeName === 'settings') return { key: id, value: await this.getSetting(id) };

        const table = storeName === 'users' ? 'app_users' :
            storeName === 'truckExpenses' ? 'truck_expenses' :
                storeName === 'driverExpenses' ? 'driver_expenses' :
                    storeName === 'driverBonuses' ? 'driver_bonuses' :
                        storeName === 'driverDiscounts' ? 'driver_discounts' :
                            storeName === 'driverClosings' ? 'driver_closings' :
                                storeName === 'truckClosings' ? 'truck_closings' :
                                    storeName === 'maintenancePlans' ? 'maintenance_plans' :
                                        storeName === 'tires' ? 'tires' :
                                            storeName === 'tiresHistory' ? 'tires_history' :
                                                storeName === 'miroCobrancas' ? 'miro_cobrancas' :
                                                    storeName === 'miroBoletos' ? 'miro_boletos' :
                                                        storeName;

        const { data, error } = await supabase.from(table).select().eq('id', id).single();
        if (error) return null; // Not found or error
        return data;
    }

    async getAll(storeName) {
        // Settings: transform back to array of {key, value}
        if (storeName === 'settings') {
            const { data, error } = await supabase.from('settings').select('*');
            if (error) return [];
            return data.map(r => ({ key: r.key, value: r.value }));
        }

        const table = storeName === 'users' ? 'app_users' :
            storeName === 'truckExpenses' ? 'truck_expenses' :
                storeName === 'driverExpenses' ? 'driver_expenses' :
                    storeName === 'driverBonuses' ? 'driver_bonuses' :
                        storeName === 'driverDiscounts' ? 'driver_discounts' :
                            storeName === 'driverClosings' ? 'driver_closings' :
                                storeName === 'truckClosings' ? 'truck_closings' :
                                    storeName === 'maintenancePlans' ? 'maintenance_plans' :
                                        storeName === 'tires' ? 'tires' :
                                            storeName === 'tiresHistory' ? 'tires_history' :
                                                storeName === 'miroCobrancas' ? 'miro_cobrancas' :
                                                    storeName === 'miroBoletos' ? 'miro_boletos' :
                                                        storeName;

        // O Supabase devolve no máximo 1000 linhas por consulta: busca em páginas até acabar
        // (sem isso, passando de 1000 abastecimentos/despesas, as somas ficariam faltando).
        const data = [];
        for (let de = 0; ; de += 1000) {
            const { data: page, error } = await supabase.from(table).select('*').order('id').range(de, de + 999);
            if (error) { console.error(`Error getting all ${storeName}:`, error); return []; }
            data.push(...page);
            if (page.length < 1000) break;
        }
        // Stable alphabetical order for lists and dropdowns — Postgres returns rows in
        // arbitrary (update-dependent) order otherwise. Users: admins first.
        const byText = (a, b) => (a || '').localeCompare(b || '', 'pt-BR', { sensitivity: 'base', numeric: true });
        if (storeName === 'trucks') data.sort((a, b) => byText(a.placa, b.placa));
        if (storeName === 'users') data.sort((a, b) => ((a.role !== 'admin') - (b.role !== 'admin')) || byText(a.nome, b.nome));
        return data;
    }

    async getByIndex(storeName, indexName, value) {
        const table = storeName === 'users' ? 'app_users' :
            storeName === 'truckExpenses' ? 'truck_expenses' :
                storeName === 'driverExpenses' ? 'driver_expenses' :
                    storeName === 'driverBonuses' ? 'driver_bonuses' :
                        storeName === 'driverDiscounts' ? 'driver_discounts' :
                            storeName === 'maintenancePlans' ? 'maintenance_plans' :
                                storeName === 'tires' ? 'tires' :
                                    storeName === 'tiresHistory' ? 'tires_history' :
                                        storeName;

        // Composite keys (simulated in IndexedDB with arrays) are tricky.
        // If indexName is array like ['truckId', 'data'], Supabase needs separate .eq() calls?
        // Actually, the original code used 'truckId', 'data' as index names. 
        // If indexName is a string but represents a composite index name in IDB (e.g. 'truckId_data'),
        // we need to handle it. But typically getByIndex is called with specific value.
        // Wait, IDB `index` can be on multiple columns.

        // Let's look at usage. 
        // update: `getByIndex` was used mainly for: 
        // 'trucks' -> 'placa'
        // 'fuelings' -> 'truckId'
        // 'freights' -> 'truckId'
        // 'fines' -> 'truckId'
        // 'users' -> 'truckId'

        // If indexName is 'truckId_mesAno', value is [truckId, mes, ano]

        let query = supabase.from(table).select('*');
        if (Array.isArray(value) && indexName.includes('_')) {
            // Assume composite key logic
            const parts = indexName.split('_');
            if (parts.length === value.length) {
                parts.forEach((part, i) => {
                    query = query.eq(part, value[i]);
                });
            }
        } else {
            query = query.eq(indexName, value);
        }

        const { data, error } = await query;
        if (error) { console.error(`Error getByIndex ${storeName}:`, error); return []; }
        return data;
    }

    async count(storeName) {
        const table = storeName === 'users' ? 'app_users' :
            storeName === 'truckExpenses' ? 'truck_expenses' :
                storeName === 'driverExpenses' ? 'driver_expenses' :
                    storeName === 'driverBonuses' ? 'driver_bonuses' :
                        storeName === 'driverDiscounts' ? 'driver_discounts' :
                            storeName === 'maintenancePlans' ? 'maintenance_plans' :
                                storeName === 'tires' ? 'tires' :
                                    storeName === 'tiresHistory' ? 'tires_history' :
                                        storeName;
        const { count, error } = await supabase.from(table).select('*', { count: 'exact', head: true });
        if (error) return 0;
        return count;
    }

    async clear(storeName) {
        // DANGEROUS: Deletes ALL rows for this user
        const table = storeName === 'users' ? 'app_users' :
            storeName === 'truckExpenses' ? 'truck_expenses' :
                storeName === 'driverExpenses' ? 'driver_expenses' :
                    storeName === 'driverBonuses' ? 'driver_bonuses' :
                        storeName === 'driverDiscounts' ? 'driver_discounts' :
                            storeName === 'maintenancePlans' ? 'maintenance_plans' :
                                storeName === 'tires' ? 'tires' :
                                    storeName === 'tiresHistory' ? 'tires_history' :
                                        storeName;
        await supabase.from(table).delete().neq('id', 0); // Hack to delete all? neq id 0 checks all.
    }

    async bulkAdd(storeName, items) {
        const table = storeName === 'users' ? 'app_users' :
            storeName === 'truckExpenses' ? 'truck_expenses' :
                storeName === 'driverExpenses' ? 'driver_expenses' :
                    storeName === 'driverBonuses' ? 'driver_bonuses' :
                        storeName === 'driverDiscounts' ? 'driver_discounts' :
                            storeName === 'maintenancePlans' ? 'maintenance_plans' :
                                storeName === 'tires' ? 'tires' :
                                    storeName === 'tiresHistory' ? 'tires_history' :
                                        storeName;
        // Strip IDs
        const payload = items.map(i => {
            const c = { ...i };
            if (!c.id) delete c.id;
            return c;
        });

        const { data, error } = await supabase.from(table).insert(payload).select();
        if (error) return { added: 0, errors: [error] };
        return { added: data.length, errors: [] };
    }

    // ===== SETTINGS =====

    async getSetting(key) {
        const { data, error } = await supabase.from('settings').select('value').eq('key', key).maybeSingle();
        if (error || !data) return null;
        return data.value;
    }

    async setSetting(key, value) {
        // Upsert
        const { error } = await supabase.from('settings').upsert({ key, value });
        if (error) throw error;
    }

    // ===== BUSINESS LOGIC HELPERS (Keep EXACT logic but await DB calls) =====

    // Copy-paste business logic methods from original file
    // They use `this.getSetting`, `this.getByIndex`, etc. so they work transparently.

    async getKmRates() {
        const rates = await this.getSetting('kmRates');
        return rates || { carregado: 0, vazio: 0 };
    }

    async setKmRates(carregado, vazio) {
        return await this.setSetting('kmRates', { carregado, vazio });
    }

    async getKmRatesForTruck(truckId) {
        const globalRates = await this.getKmRates();
        if (!truckId) return globalRates;
        const truck = await this.getById('trucks', truckId);
        if (!truck) return globalRates;
        // In SQL columns: kmCarregado, kmVazio
        return {
            carregado: (truck.kmCarregado !== null && truck.kmCarregado !== undefined) ? truck.kmCarregado : globalRates.carregado,
            vazio: (truck.kmVazio !== null && truck.kmVazio !== undefined) ? truck.kmVazio : globalRates.vazio,
            isCustom: (truck.kmCarregado !== null && truck.kmCarregado !== undefined) || (truck.kmVazio !== null && truck.kmVazio !== undefined)
        };
    }

    async getCommissionConfig() {
        const config = await this.getSetting('commissionConfig');
        return config || {
            salarioFixo: 0,
            comissaoKmCarregado: 0,
            comissaoKmVazio: 0,
            faixasPremioMedia: []
        };
    }

    async setCommissionConfig(config) {
        return await this.setSetting('commissionConfig', config);
    }

    calcPremioMedia(mediaKmL, faixas) {
        if (!faixas || faixas.length === 0 || mediaKmL <= 0) return { premio: 0, faixaAtingida: null };
        const sorted = [...faixas].sort((a, b) => a.minMedia - b.minMedia);
        let premio = 0;
        let faixaAtingida = null;
        for (const faixa of sorted) {
            if (mediaKmL >= faixa.minMedia) {
                premio = faixa.premio;
                faixaAtingida = faixa;
            }
        }
        return { premio, faixaAtingida };
    }

    // ===== HELPER METHODS =====

    async getTruckByPlaca(placa) {
        const results = await this.getByIndex('trucks', 'placa', placa.toUpperCase());
        return results[0] || null;
    }

    async getFuelingsByTruck(truckId) { return await this.getByIndex('fuelings', 'truckId', truckId); }
    async getFreightsByTruck(truckId) { return await this.getByIndex('freights', 'truckId', truckId); }
    async getFinesByTruck(truckId) { return await this.getByIndex('fines', 'truckId', truckId); }
    async getClosingsByTruck(truckId) { return await this.getByIndex('closings', 'truckId', truckId); }

    async getDataByTruckAndMonth(storeName, truckId, mes, ano) {
        const items = await this.getByIndex(storeName, 'truckId', truckId);
        return items.filter(item => Utils.inMonth(item.data, mes, ano));
    }

    async getDataByUserAndMonth(storeName, userId, mes, ano) {
        const items = await this.getByIndex(storeName, 'userId', userId);
        return items.filter(item => Utils.inMonth(item.data, mes, ano));
    }

    async getDataByTruckAndDateRange(storeName, truckId, dataInicio, dataFim) {
        const items = await this.getByIndex(storeName, 'truckId', truckId);
        return items.filter(item => item.data >= dataInicio && item.data <= dataFim);
    }

    async getDataByUserAndDateRange(storeName, userId, dataInicio, dataFim) {
        const items = await this.getByIndex(storeName, 'userId', userId);
        return items.filter(item => item.data >= dataInicio && item.data <= dataFim);
    }

    async getDriverForTruck(truckId) {
        const users = await this.getByIndex('users', 'truckId', truckId);
        return users.find(u => u.role === 'motorista' && u.ativo !== false) || null;
    }

    async getTruckForDriver(userId) {
        const user = await this.getById('users', userId);
        if (!user || !user.truckId) return null;
        return await this.getById('trucks', user.truckId);
    }

    // ===== TRUCK FIXED EXPENSES =====
    async getTruckFixedExpenses(truckId) {
        const key = `truckFixedExpenses_${truckId}`;
        const data = await this.getSetting(key);
        return data || [];
    }

    async setTruckFixedExpenses(truckId, items) {
        const key = `truckFixedExpenses_${truckId}`;
        return await this.setSetting(key, items);
    }

    // ===== DRIVER CLOSINGS: Save & Query =====

    async saveDriverClosing(closingData) {
        const totalSemVales = parseFloat(((closingData.totalPagar || 0) + (closingData.totalDiscounts || 0)).toFixed(2));
        const payload = {
            driverId: closingData.userId,
            truckId: closingData.truckId || null,
            driverName: closingData.userName,
            dataInicio: closingData.dataInicio,
            dataFim: closingData.dataFim,
            salarioFixo: closingData.salarioFixo || 0,
            salarioFixoBase: closingData.salarioFixoBase || 0,
            diasTrabalhados: closingData.diasTrabalhados || 0,
            diasNoMes: closingData.diasNoMes || 0,
            totalComissaoKm: closingData.totalComissaoKm || 0,
            totalComissaoFechado: closingData.totalComissaoFechado || 0,
            premioMedia: closingData.premioMedia || 0,
            totalExpenses: closingData.totalExpenses || 0,
            totalBonuses: closingData.totalBonuses || 0,
            totalDiscounts: closingData.totalDiscounts || 0,
            totalPagar: closingData.totalPagar || 0,
            totalSemVales,
            premioMediaIncluido: closingData.premioMediaIncluido !== false,
            snapshot: closingData.snapshot || null,
            geradoEm: new Date().toISOString()
        };

        const existing = await this.getExistingDriverClosing(closingData.userId, closingData.dataInicio, closingData.dataFim);
        if (existing) {
            payload.id = existing.id;
            await this.update('driverClosings', payload);
            return { ...payload, replaced: true };
        } else {
            const id = await this.add('driverClosings', payload);
            return { ...payload, id, replaced: false };
        }
    }

    async getExistingDriverClosing(driverId, dataInicio, dataFim) {
        const { data, error } = await supabase
            .from('driver_closings')
            .select('*')
            .eq('driverId', driverId)
            .eq('dataInicio', dataInicio)
            .eq('dataFim', dataFim)
            .maybeSingle();
        if (error) return null;
        return data;
    }

    async getDriverClosingsByDriver(driverId) {
        const { data, error } = await supabase
            .from('driver_closings')
            .select('*')
            .eq('driverId', driverId)
            .order('dataInicio', { ascending: false });
        if (error) return [];
        return data || [];
    }

    async getDriverClosingForTruck(truckId, mes, ano) {
        const monthStr = `${ano}-${String(mes).padStart(2, '0')}`;
        const { data, error } = await supabase
            .from('driver_closings')
            .select('*')
            .eq('truckId', truckId)
            .gte('dataInicio', `${monthStr}-01`)
            .lte('dataInicio', `${monthStr}-31`)
            .order('created_at', { ascending: false })
            .limit(1);
        if (error || !data || !data.length) return null;
        return data[0];
    }

    // ===== TRUCK CLOSINGS: Save & Query =====

    async saveTruckClosing(closingData) {
        const payload = {
            truckId: closingData.truckId,
            placa: closingData.placa || '',
            dataInicio: closingData.dataInicio,
            dataFim: closingData.dataFim,
            totalAbastecimento: closingData.totalAbastecimento || 0,
            totalFretes: closingData.totalFretes || 0,
            totalMultas: closingData.totalMultas || 0,
            totalDespesas: closingData.totalDespesas || 0,
            totalDespesasFixas: closingData.totalDespesasFixas || 0,
            totalSalarioMotorista: closingData.totalSalarioMotorista || 0,
            saldo: closingData.saldo || 0,
            mediaConsumo: closingData.mediaConsumo || 0,
            totalLitros: closingData.totalLitros || 0,
            totalKm: closingData.totalKm || 0,
            driverName: (closingData.driverClosings || []).map(dc => dc.driverName).filter(Boolean).join(', ') || null,
            driverClosingId: (closingData.driverClosings || []).find(dc => !dc._estimado)?.id || null,
            driverClosingIds: (closingData.driverClosings || []).map(dc => dc.id),
            geradoEm: new Date().toISOString()
        };

        const existing = await this.getExistingTruckClosing(closingData.truckId, closingData.dataInicio, closingData.dataFim);
        if (existing) payload.id = existing.id;
        const write = () => existing ? this.update('truckClosings', payload) : this.add('truckClosings', payload);
        let id;
        try {
            id = await write();
        } catch (e) {
            // Banco ainda sem a coluna da migration 022: salva sem ela (o 1º motorista fica em driverClosingId)
            if (!String(e?.message || e).includes('driverClosingIds')) throw e;
            delete payload.driverClosingIds;
            id = await write();
        }
        return existing ? { ...payload, replaced: true } : { ...payload, id, replaced: false };
    }

    async getExistingTruckClosing(truckId, dataInicio, dataFim) {
        const { data, error } = await supabase
            .from('truck_closings')
            .select('*')
            .eq('truckId', truckId)
            .eq('dataInicio', dataInicio)
            .eq('dataFim', dataFim)
            .maybeSingle();
        if (error) return null;
        return data;
    }

    async getSavedTruckClosings(truckId) {
        const { data, error } = await supabase
            .from('truck_closings')
            .select('*')
            .eq('truckId', truckId)
            .order('dataInicio', { ascending: false });
        if (error) return [];
        return data || [];
    }

    // CUSTO DO MOTORISTA NO CAMINHÃO =
    //   comissão de cada frete feito NESTE caminhão no período (tenha o motorista fechamento ou não)
    // + parte do fechamento de cada motorista que não é comissão (salário fixo, prêmios, reembolsos),
    //   rateada pelos DIAS DO MÊS em que ele esteve em cada placa.
    // O fixo é mensal: o período do fechamento (ex.: 01/10 a 05/11) só delimita os fretes. O mês de
    // referência é o mês com mais dias dentro do período (01/10–05/11 e 30/09–05/11 → outubro).
    // Placa de cada dia, deduzida pelos fretes do motorista: ele fica na placa do último frete até
    // aparecer um frete em outra; antes do 1º frete, conta a placa do 1º frete. Sem fretes, os dias
    // vão todos para a placa em que o fechamento foi salvo.
    async calcDriverClosingShare(dc, truckId, periodoInicio, periodoFim) {
        const dayList = (a, b) => {
            const out = [];
            const d = new Date(a + 'T00:00:00Z'), e = new Date(b + 'T00:00:00Z');
            while (d <= e) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
            return out;
        };
        const fmt = (s) => s.slice(8, 10) + '/' + s.slice(5, 7);

        // Mês de referência e dias dele dentro do período do fechamento
        const perMonth = {};
        dayList(dc.dataInicio, dc.dataFim).forEach(d => { const m = d.slice(0, 7); perMonth[m] = (perMonth[m] || 0) + 1; });
        const refMonth = Object.keys(perMonth).sort((a, b) => perMonth[b] - perMonth[a] || a.localeCompare(b))[0];
        const [y, m] = refMonth.split('-').map(Number);
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const monthDays = dayList(`${refMonth}-01`, `${refMonth}-${String(lastDay).padStart(2, '0')}`)
            .filter(d => d >= dc.dataInicio && d <= dc.dataFim);

        // Fretes do motorista no período do fechamento (marcados pra ele + sem marcação na placa do cadastro)
        const [driver, tagged] = await Promise.all([
            this.getById('users', dc.driverId),
            this.getDataByUserAndDateRange('freights', dc.driverId, dc.dataInicio, dc.dataFim)]);
        const byId = new Map();
        tagged.forEach(f => byId.set(f.id, f));
        if (driver?.truckId) {
            (await this.getDataByTruckAndDateRange('freights', driver.truckId, dc.dataInicio, dc.dataFim))
                .filter(f => !f.userId).forEach(f => byId.set(f.id, f));
        }
        const sorted = [...byId.values()].filter(f => f.truckId).sort((a, b) => (a.data || '').localeCompare(b.data || ''));
        const truckOnDay = (day) => {
            if (!sorted.length) return dc.truckId;
            let t = sorted[0].truckId;
            for (const f of sorted) { if (f.data <= day) t = f.truckId; else break; }
            return t;
        };

        const ini = periodoInicio || '0000-00-00', fim = periodoFim || '9999-99-99';
        const diasAquiList = monthDays.filter(d => d >= ini && d <= fim && Number(truckOnDay(d)) === Number(truckId));
        const share = monthDays.length ? diasAquiList.length / monthDays.length : 0;
        // Trechos contínuos, para mostrar "30/10 a 31/10"
        const trechos = [];
        diasAquiList.forEach(d => {
            const last = trechos[trechos.length - 1];
            if (last && dayList(last[1], d).length === 2) last[1] = d; else trechos.push([d, d]);
        });

        const comissao = (dc.totalComissaoKm || 0) + (dc.totalComissaoFechado || 0);
        const r2 = (v) => Math.round(v * 100) / 100;
        const naoComissao = Math.max(0, r2((dc.totalSemVales || 0) - comissao));
        const fixo = r2(Math.min(dc.salarioFixo || 0, naoComissao));
        const nomeMes = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'][m - 1];
        return {
            ...dc,
            _share: share, _diasAqui: diasAquiList.length, _diasMes: monthDays.length, _mesRef: nomeMes, _mesRefKey: refMonth,
            _trechos: trechos.map(([a, b]) => a === b ? fmt(a) : `${fmt(a)} a ${fmt(b)}`).join(', '),
            _naoComissao: naoComissao, _fixo: fixo, _outros: r2(naoComissao - fixo),
            _valorAqui: r2(naoComissao * share)
        };
    }

    // Mês de referência de um período ('AAAA-MM'): o mês com mais dias dentro dele
    refMonthOf(ini, fim) {
        const per = {};
        const d = new Date(ini + 'T00:00:00Z'), e = new Date(fim + 'T00:00:00Z');
        while (d <= e) { const m = d.toISOString().slice(0, 7); per[m] = (per[m] || 0) + 1; d.setUTCDate(d.getUTCDate() + 1); }
        return Object.keys(per).sort((a, b) => per[b] - per[a] || a.localeCompare(b))[0] || ini.slice(0, 7);
    }

    // Motorista sem fechamento salvo do mês do período: estima o fixo pelo cadastro (sem prêmios/
    // reembolsos), rateado pelos dias na placa, até o fechamento de motorista do mês ser salvo.
    // `closingsSameMonth` = fechamentos de motorista do mesmo mês de referência (quem já tem não estima).
    async estimateDriverShares(truckId, dataInicio, dataFim, driverIds, closingsSameMonth) {
        const ref = this.refMonthOf(dataInicio, dataFim);
        const [y, m] = ref.split('-').map(Number);
        const lastDay = String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0');
        const ids = [...new Set((driverIds || []).map(Number))]
            .filter(id => !(closingsSameMonth || []).some(dc => Number(dc.driverId) === id));
        // Um motorista não depende do outro: calcula todos ao mesmo tempo (mesma ordem de antes)
        const results = await Promise.all(ids.map(async id => {
            const u = await this.getById('users', id);
            if (!u || u.role !== 'motorista' || u.ativo === false || !((u.salarioFixo || 0) > 0)) return null;
            const fake = {
                id: `est-${id}`, driverId: id, driverName: u.nome, truckId: u.truckId,
                dataInicio: `${ref}-01`, dataFim: `${ref}-${lastDay}`,
                salarioFixo: u.salarioFixo, totalSemVales: u.salarioFixo, totalComissaoKm: 0, totalComissaoFechado: 0,
                _estimado: true
            };
            const s = await this.calcDriverClosingShare(fake, truckId, dataInicio, dataFim);
            return s._share > 0 ? s : null;
        }));
        return results.filter(Boolean);
    }

    // Fechamentos de motorista que cruzam o período: salvos com esta placa, de motorista cadastrado
    // nesta placa ou de motorista com frete marcado nesta placa. Cada um já vem com o rateio.
    // `selected` = os que entram automático: têm dias nesta placa dentro do período;
    // se o mesmo motorista tiver dois fechamentos que se cruzam, fica só o salvo por último.
    async getDriverClosingsForTruckByDateRange(truckId, dataInicio, dataFim, freights) {
        const driverIds = new Set((freights || []).map(f => f.userId).filter(Boolean));
        const usersOfTruck = await this.getByIndex('users', 'truckId', truckId);
        usersOfTruck
            .filter(u => u.role === 'motorista')
            .forEach(u => driverIds.add(u.id));
        const ors = [`truckId.eq.${parseInt(truckId)}`];
        if (driverIds.size) ors.push(`driverId.in.(${[...driverIds].map(id => parseInt(id)).join(',')})`);
        const { data, error } = await supabase
            .from('driver_closings')
            .select('*')
            .lte('dataInicio', dataFim)
            .gte('dataFim', dataInicio)
            .or(ors.join(','))
            .order('created_at', { ascending: false });
        if (error || !data) return { available: [], selected: [] };
        const withShare = await Promise.all(data.map(dc => this.calcDriverClosingShare(dc, truckId, dataInicio, dataFim)));

        const selected = [];
        for (const dc of withShare) {
            if (dc._share <= 0) continue;
            const dup = selected.some(s => s.driverId === dc.driverId && s.dataInicio <= dc.dataFim && s.dataFim >= dc.dataInicio);
            if (!dup) selected.push(dc);
        }
        // Fechamento de outro mês sem nenhum dia nesta placa no período (ex.: o de outubro que vai
        // até 05/11, num fechamento de novembro) não aparece como opção
        const ref = this.refMonthOf(dataInicio, dataFim);
        const relevant = withShare.filter(dc => dc._share > 0 || dc._mesRefKey === ref);
        const activeOfTruck = usersOfTruck
            .filter(u => u.role === 'motorista' && u.ativo !== false).map(u => u.id);
        const estDrivers = [...new Set([...(freights || []).map(f => f.userId).filter(Boolean), ...activeOfTruck])];
        const estimates = await this.estimateDriverShares(truckId, dataInicio, dataFim, estDrivers,
            withShare.filter(dc => dc._mesRefKey === ref));
        selected.push(...estimates);
        const available = [...relevant, ...estimates].sort((a, b) =>
            (a.driverName || '').localeCompare(b.driverName || '') || (a.dataInicio || '').localeCompare(b.dataInicio || ''));
        return { available, selected };
    }

    // Comissão do motorista em cada frete do caminhão — entra no custo do motorista do caminhão.
    // Frete marcado pra um motorista usa as taxas dele; sem marcação, o motorista cujo fechamento
    // cobre a data ou o único motorista ativo da placa; sem motorista identificado, a taxa da
    // placa e o % padrão. Frete com valor fechado usa a comissão fechada.
    async calcTruckFreightCommissions(truckId, freights, selectedDriverClosings) {
        const [commConfig, truckRates, usersOfTruck] = await Promise.all([
            this.getCommissionConfig(), this.getKmRatesForTruck(truckId), this.getByIndex('users', 'truckId', truckId)]);
        const truckDrivers = usersOfTruck.filter(u => u.role === 'motorista' && u.ativo !== false);
        const userCache = new Map(truckDrivers.map(u => [u.id, u]));
        const getUser = async (id) => {
            if (!id) return null;
            if (!userCache.has(id)) userCache.set(id, await this.getById('users', id));
            return userCache.get(id);
        };
        const selected = selectedDriverClosings || [];
        // Frete sem motorista marcado: o motorista cujo fechamento cobre a data do frete
        // (troca no meio do mês); sem fechamento marcado, o único motorista ativo da placa.
        const driverForDate = (data) => {
            if (!selected.length) return truckDrivers.length === 1 ? truckDrivers[0].id : null;
            const ids = [...new Set(selected.filter(dc => dc.dataInicio <= data && data <= dc.dataFim).map(dc => dc.driverId))];
            return ids.length === 1 ? ids[0] : null;
        };
        const freightsDetail = [];
        for (const f of [...freights].sort((a, b) => (a.data || '').localeCompare(b.data || ''))) {
            const driver = await getUser(f.userId || driverForDate(f.data));
            let comissao = null;
            if (f.modalidade === 'fechado') {
                comissao = f.comissaoFechado ?? f.valorFrete ?? 0;
            } else {
                const carregado = f.tipo === 'carregado';
                const own = driver ? (carregado ? driver.valorKmCarregado : driver.valorKmVazio) : null;
                const taxa = (own !== null && own !== undefined) ? own : (carregado ? truckRates.carregado : truckRates.vazio);
                const ownPct = driver ? (carregado ? driver.comKmCarregado : driver.comKmVazio) : null;
                const pct = (ownPct !== null && ownPct !== undefined) ? ownPct : (carregado ? commConfig.comissaoKmCarregado : commConfig.comissaoKmVazio);
                comissao = (f.km || 0) * (taxa || 0) * ((pct || 0) / 100);
            }
            freightsDetail.push({ ...f, comissao, motorista: driver?.nome || null });
        }
        const totalComissoes = parseFloat(freightsDetail.reduce((s, f) => s + (f.comissao || 0), 0).toFixed(2));
        return { freightsDetail, totalComissoes };
    }

    // Aplica uma escolha de fechamentos de motorista ao fechamento do caminhão (total e saldo).
    // Custo = comissões dos fretes deste caminhão + rateio do fixo/prêmios/reembolsos dos marcados.
    // Chamar depois de closing.totalComissoes estar calculado.
    applyDriverClosingsToTruckClosing(closing, selected) {
        closing.driverClosings = selected;
        closing.driverClosingInfo = selected[0] || null;
        closing.totalRateioMotoristas = parseFloat(selected.reduce((s, dc) => s + (dc._valorAqui || 0), 0).toFixed(2));
        closing.totalSalarioMotorista = parseFloat(((closing.totalComissoes || 0) + closing.totalRateioMotoristas).toFixed(2));
        closing.saldo = closing.totalFretes - closing.totalAbastecimento - closing.totalMultas - closing.totalDespesas - closing.totalDespesasFixas - closing.totalSalarioMotorista;
        return closing;
    }

    // Core Business Logic: Truck Closing by Date Range
    async generateTruckClosingByDateRange(truckId, dataInicio, dataFim) {
        // For media calculation, include fuelings from the month before dataInicio
        const startDate = new Date(dataInicio + 'T00:00:00');
        const prevMonthStart = new Date(startDate.getFullYear(), startDate.getMonth() - 1, 1);
        const prevMonthEnd = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() - 1); // até o dia antes do início
        const prevDataInicio = Utils.isoDate(prevMonthStart);
        const prevDataFim = Utils.isoDate(prevMonthEnd);

        // Tudo em paralelo (antes eram 7 consultas em fila por caminhão)
        const [fuelings, freights, allFines, expenses, truck, fixedExpenses, prevFuelings] = await Promise.all([
            this.getDataByTruckAndDateRange('fuelings', truckId, dataInicio, dataFim),
            this.getDataByTruckAndDateRange('freights', truckId, dataInicio, dataFim),
            this.getDataByTruckAndDateRange('fines', truckId, dataInicio, dataFim),
            this.getDataByTruckAndDateRange('truckExpenses', truckId, dataInicio, dataFim),
            this.getById('trucks', truckId),
            this.getTruckFixedExpenses(truckId), // Fixed expenses (recurring monthly)
            this.getDataByTruckAndDateRange('fuelings', truckId, prevDataInicio, prevDataFim)
        ]);
        // Multa cobrada do motorista (ou ainda pendente de cobrar) não pesa no caminhão: só as que a empresa paga
        const fines = allFines.filter(f => f.status === 'nao_cobrar');
        const totalDespesasFixas = fixedExpenses.reduce((s, f) => s + (f.valor || 0), 0);

        const fuelingsForMedia = [...prevFuelings.map(f => ({ ...f, _prevMonth: true })), ...fuelings];

        const totalAbastecimento = fuelings.reduce((s, f) => s + (f.valorTotal || 0), 0);
        const totalFretes = freights.reduce((s, f) => s + ((f.valorFrete || 0) - (f.desconto || 0)), 0);
        const totalMultas = fines.reduce((s, f) => s + (f.valor || 0), 0);
        const totalDespesas = expenses.reduce((s, f) => s + (f.valor || 0), 0);

        const totalLitros = fuelings.filter(f => f.tipoComb !== 'Arla').reduce((s, f) => s + (f.litros || 0), 0);
        const totalKmFretes = freights.reduce((s, f) => s + (f.km || 0), 0);

        const fuelMediaSorted = Utils.fuelSorted(fuelingsForMedia);
        const allFuelMedia = Utils.fuelAnchors(fuelingsForMedia);
        let totalKm = 0, litrosMedia = 0;
        if (allFuelMedia.length >= 2) {
            const firstAnchor = allFuelMedia[Utils.fuelStartIndex(allFuelMedia, dataInicio)], lastAnchor = allFuelMedia[allFuelMedia.length - 1];
            totalKm = lastAnchor.km - firstAnchor.km;
            litrosMedia = Utils.fuelRangeLitros(fuelMediaSorted, firstAnchor, lastAnchor);
        }
        const mediaConsumo = totalKm > 0 && litrosMedia > 0 ? parseFloat((totalKm / litrosMedia).toFixed(2)) : 0;

        // Fechamentos de motorista do período (pode ser mais de um motorista no mês)
        const { available: availableDriverClosings, selected: driverClosings } =
            await this.getDriverClosingsForTruckByDateRange(truckId, dataInicio, dataFim, freights);
        const { freightsDetail, totalComissoes } = await this.calcTruckFreightCommissions(truckId, freights, driverClosings);

        const closing = {
            truckId, placa: truck?.placa || '', dataInicio, dataFim,
            totalAbastecimento, totalFretes, totalMultas, totalDespesas, totalDespesasFixas,
            fixedExpenses,
            availableDriverClosings,
            totalLitros, totalKm, totalKmFretes,
            mediaConsumo,
            qtdAbastecimentos: fuelings.length, qtdFretes: freights.length, qtdMultas: fines.length, qtdDespesas: expenses.length,
            fuelings, fuelingsForMedia,
            freightsDetail, totalComissoes, fines, expenses,
            geradoEm: new Date().toISOString()
        };
        return this.applyDriverClosingsToTruckClosing(closing, driverClosings);
    }

    // Legacy wrapper: generates by month/year for backward compatibility
    async generateMonthlyClosing(truckId, mes, ano) {
        const dataInicio = `${ano}-${String(mes).padStart(2, '0')}-01`;
        const lastDay = new Date(ano, mes, 0).getDate();
        const dataFim = `${ano}-${String(mes).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        return this.generateTruckClosingByDateRange(truckId, dataInicio, dataFim);
    }

    async generateDriverClosing(userId, mes, ano, diasTrabalhados) {
        // Legacy wrapper — builds date range from month/year
        const dataInicio = `${ano}-${String(mes).padStart(2, '0')}-01`;
        const lastDay = new Date(ano, mes, 0).getDate();
        const dataFim = `${ano}-${String(mes).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        return this.generateDriverClosingByDateRange(userId, dataInicio, dataFim, diasTrabalhados);
    }

    async generateDriverClosingByDateRange(userId, dataInicio, dataFim, diasTrabalhados, diasNoMesOverride) {
        const user = await this.getById('users', userId);
        if (!user) return null;

        const truck = user.truckId ? await this.getById('trucks', user.truckId) : null;
        const commConfig = await this.getCommissionConfig();

        // Fretes marcados diretamente pro motorista (independe da placa cadastrada nele) —
        // cobre troca de motorista no meio do mês e motorista sem placa fixa.
        const driverTaggedFreights = await this.getDataByUserAndDateRange('freights', userId, dataInicio, dataFim);

        // Sem placa fixa: se os fretes marcados pra ele vierem de uma única placa, usa ela
        // pra taxa/abastecimento/média. Se vierem de mais de uma, não dá pra inferir (fica sem
        // média — motorista reserva/troca no meio do mês, tratado manualmente via bônus).
        let inferredTruck = null;
        if (!truck) {
            const distinctTruckIds = [...new Set(driverTaggedFreights.map(f => f.truckId).filter(Boolean))];
            if (distinctTruckIds.length === 1) inferredTruck = await this.getById('trucks', distinctTruckIds[0]);
        }
        const rateTruck = truck || inferredTruck;
        const rates = rateTruck ? await this.getKmRatesForTruck(rateTruck.id) : await this.getKmRates();

        // Calculate days in period and proportional salary
        const start = new Date(dataInicio + 'T00:00:00');
        const end = new Date(dataFim + 'T00:00:00');
        const diasNoPeriodo = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
        const diasNoMes = (diasNoMesOverride && diasNoMesOverride > 0) ? diasNoMesOverride : diasNoPeriodo;
        if (!diasTrabalhados || diasTrabalhados > diasNoMes) diasTrabalhados = diasNoMes;

        let freights = [], fuelings = [], fuelingsForMedia = [];
        if (truck) {
            // Fretes da placa que NÃO estão marcados pra outro motorista (sem userId, ou
            // marcados pra este mesmo motorista) + os marcados direto pra ele em qualquer placa.
            // Um frete com userId de outro motorista sai da conta de quem só bate por placa —
            // senão troca de motorista no meio do mês pagaria comissão em duplicidade.
            const truckFreights = await this.getDataByTruckAndDateRange('freights', truck.id, dataInicio, dataFim);
            const byId = new Map();
            truckFreights.filter(f => !f.userId || f.userId === userId).forEach(f => byId.set(f.id, f));
            driverTaggedFreights.forEach(f => byId.set(f.id, f));
            freights = [...byId.values()];
        } else {
            freights = driverTaggedFreights;
        }
        if (rateTruck) {
            // For media calculation, also include previous month fuelings
            const startDate = new Date(dataInicio + 'T00:00:00');
            const prevMonthStart = new Date(startDate.getFullYear(), startDate.getMonth() - 1, 1);
            const prevMonthEnd = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() - 1); // até o dia antes do início
            const prevDataInicio = Utils.isoDate(prevMonthStart);
            const prevDataFim = Utils.isoDate(prevMonthEnd);
            let prevFuelings;
            [fuelings, prevFuelings] = await Promise.all([
                this.getDataByTruckAndDateRange('fuelings', rateTruck.id, dataInicio, dataFim),
                this.getDataByTruckAndDateRange('fuelings', rateTruck.id, prevDataInicio, prevDataFim)]);
            fuelingsForMedia = [...prevFuelings.map(f => ({ ...f, _prevMonth: true })), ...fuelings];
        }

        const [expenses, bonuses, discounts] = await Promise.all([
            this.getDataByUserAndDateRange('driverExpenses', userId, dataInicio, dataFim),
            this.getDataByUserAndDateRange('driverBonuses', userId, dataInicio, dataFim),
            this.getDataByUserAndDateRange('driverDiscounts', userId, dataInicio, dataFim)]);

        const rateFreights = freights.filter(f => f.modalidade !== 'fechado');
        const fixedFreights = freights.filter(f => f.modalidade === 'fechado');

        const kmCarregado = rateFreights.filter(f => f.tipo === 'carregado').reduce((s, f) => s + (f.km || 0), 0);
        const kmVazio = rateFreights.filter(f => f.tipo === 'vazio').reduce((s, f) => s + (f.km || 0), 0);
        const totalKmCarregado = freights.filter(f => f.tipo === 'carregado').reduce((s, f) => s + (f.km || 0), 0);
        const totalKmVazio = freights.filter(f => f.tipo === 'vazio').reduce((s, f) => s + (f.km || 0), 0);

        // Taxa R$/km usada na COMISSÃO do motorista: se ele tiver taxa própria cadastrada,
        // usa ela; senão cai para a taxa da placa/padrão (mesma usada no valor do frete).
        const commRates = {
            carregado: (user.valorKmCarregado !== null && user.valorKmCarregado !== undefined) ? user.valorKmCarregado : rates.carregado,
            vazio: (user.valorKmVazio !== null && user.valorKmVazio !== undefined) ? user.valorKmVazio : rates.vazio,
            isCustom: (user.valorKmCarregado !== null && user.valorKmCarregado !== undefined) || (user.valorKmVazio !== null && user.valorKmVazio !== undefined)
        };
        const valorKmCarregado = kmCarregado * commRates.carregado;
        const valorKmVazio = kmVazio * commRates.vazio;

        const totalFreteFechado = fixedFreights.reduce((s, f) => s + (f.valorFrete || 0), 0);
        const totalComissaoFechado = fixedFreights.reduce((s, f) => s + (f.comissaoFechado ?? f.valorFrete ?? 0), 0);
        const kmFreteFechado = fixedFreights.reduce((s, f) => s + (f.km || 0), 0);

        const pctCarregado = user.comKmCarregado !== null && user.comKmCarregado !== undefined ? user.comKmCarregado : commConfig.comissaoKmCarregado;
        const pctVazio = user.comKmVazio !== null && user.comKmVazio !== undefined ? user.comKmVazio : commConfig.comissaoKmVazio;
        const salarioFixoBase = user.salarioFixo || commConfig.salarioFixo;

        // Proportional salary: if driver didn't work full month
        const salarioFixo = diasTrabalhados < diasNoMes
            ? parseFloat((salarioFixoBase * (diasTrabalhados / diasNoMes)).toFixed(2))
            : salarioFixoBase;

        const comissaoCarregado = valorKmCarregado * (pctCarregado / 100);
        const comissaoVazio = valorKmVazio * (pctVazio / 100);
        const totalComissaoKm = comissaoCarregado + comissaoVazio;

        // Fuel Efficiency — use fuelingsForMedia (includes previous month as anchor) so a period
        // with a single fueling still has a valid start point, same formula the UI uses to let the
        // user pick start/end abastecidas: (km final − km inicial) / (litros − litros da inicial)
        const driverFuelSorted = Utils.fuelSorted(fuelingsForMedia);
        const allFuelMedia = Utils.fuelAnchors(fuelingsForMedia);
        let totalKm = 0, totalLitros = 0;
        if (allFuelMedia.length >= 2) {
            const firstAnchor = allFuelMedia[Utils.fuelStartIndex(allFuelMedia, dataInicio)], lastAnchor = allFuelMedia[allFuelMedia.length - 1];
            totalKm = lastAnchor.km - firstAnchor.km;
            totalLitros = Utils.fuelRangeLitros(driverFuelSorted, firstAnchor, lastAnchor);
        }
        const mediaKmL = totalKm > 0 && totalLitros > 0 ? totalKm / totalLitros : 0;
        const { premio: premioMedia, faixaAtingida } = this.calcPremioMedia(mediaKmL, commConfig.faixasPremioMedia);

        const totalExpenses = expenses.reduce((s, e) => s + (e.valor || 0), 0);
        const totalBonuses = bonuses.reduce((s, b) => s + (b.valor || 0), 0);
        const totalDiscounts = discounts.reduce((s, d) => s + (d.valor || 0), 0);

        const totalPagar = salarioFixo + totalComissaoKm + totalComissaoFechado + premioMedia + totalExpenses + totalBonuses - totalDiscounts;

        return {
            userId, userName: user.nome, userRole: user.role,
            truckId: rateTruck?.id || null, placa: rateTruck?.placa || '—',
            dataInicio, dataFim,
            salarioFixo, salarioFixoBase, diasTrabalhados, diasNoMes,
            kmCarregado, kmVazio, totalKmCarregado, totalKmVazio, valorKmCarregado, valorKmVazio,
            pctCarregado, pctVazio,
            comissaoCarregado, comissaoVazio, totalComissaoKm,
            totalFreteFechado, totalComissaoFechado, kmFreteFechado, qtdFreteFechado: fixedFreights.length,
            totalLitros, totalKm, mediaKmL: parseFloat(mediaKmL.toFixed(2)),
            faixasPremioMedia: commConfig.faixasPremioMedia || [],
            faixaAtingida, premioMedia,
            expenses, totalExpenses,
            bonuses, totalBonuses,
            discounts, totalDiscounts,
            totalPagar,
            qtdFretes: freights.length,
            freights: freights.sort((a, b) => (a.data || '').localeCompare(b.data || '')), fuelings, fuelingsForMedia,
            rates, ratesIsCustom: rates.isCustom || false,
            commRates, commRatesIsCustom: commRates.isCustom || false,
            geradoEm: new Date().toISOString()
        };
    }
}

// Global database instance
const db = new FrotaDatabase();
