// ===== UTILITY MODULE =====

const Utils = {
    // Escapa texto do banco antes de ir pro HTML (innerHTML / value="..."). null/undefined
    // viram '' — então `${Utils.esc(x) || '—'}` continua mostrando o traço.
    esc(s) {
        return s == null ? '' : String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    // Chronological order for fuelings: by date; same date by km only when BOTH have
    // it. A missing km defaults to 0 and would otherwise always sort before same-day
    // entries that do have km, even when it was fueled later that day — fall back to
    // id (insertion order) so it lands in its real position instead.
    fuelCompare(a, b) {
        const dateCmp = (a.data || '').localeCompare(b.data || '');
        if (dateCmp !== 0) return dateCmp;
        if (a.km > 0 && b.km > 0 && a.km !== b.km) return a.km - b.km;
        return (a.id || 0) - (b.id || 0);
    },

    // All fuelings (excl. Arla) sorted by date/km — used both as the full timeline for
    // litros sums and as the base list from which anchors (entries with km) are derived.
    fuelSorted(fuelings) {
        return (fuelings || []).filter(f => f.tipoComb !== 'Arla').sort((a, b) => this.fuelCompare(a, b));
    },

    // Entries usable as range boundaries for the média km/L calc — need a km value to
    // anchor the km delta. Entries without km are NOT excluded from litros, only from
    // being pickable as start/end (see fuelRangeLitros).
    fuelAnchors(fuelings) {
        return this.fuelSorted(fuelings).filter(f => f.km > 0);
    },

    // Data local AAAA-MM-DD. toISOString() usa UTC: depois das 21h (Brasília) já dá o dia seguinte.
    isoDate(d = new Date()) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    // Abastecida inicial sugerida para a média: a última com KM antes do início do período
    // (o tanque cheio de onde o período parte). Sem nenhuma antes, a primeira da lista.
    // Nunca a última da lista, senão não sobra abastecida final.
    fuelStartIndex(anchors, dataInicio) {
        let idx = 0;
        (anchors || []).forEach((f, i) => { if (dataInicio && (f.data || '') < dataInicio) idx = i; });
        return Math.max(0, Math.min(idx, (anchors || []).length - 2));
    },

    // Litros consumed between two anchors, counted over the FULL sorted timeline so that
    // any in-between fueling without km still contributes its litros to the average —
    // only the km delta comes strictly from the two anchor points.
    fuelRangeLitros(allSorted, startFuel, endFuel) {
        const startIdx = allSorted.indexOf(startFuel);
        const endIdx = allSorted.indexOf(endFuel);
        if (startIdx === -1 || endIdx === -1) return 0;
        return allSorted.slice(startIdx + 1, endIdx + 1).reduce((s, f) => s + (f.litros || 0), 0);
    },

    // Format currency (BRL)
    formatCurrency(value) {
        return new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'BRL'
        }).format(value || 0);
    },

    // Format number
    formatNumber(value, decimals = 0) {
        return new Intl.NumberFormat('pt-BR', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        }).format(value || 0);
    },

    // Format date
    formatDate(dateStr) {
        if (!dateStr) return '—';
        const d = new Date(dateStr + 'T00:00:00');
        return d.toLocaleDateString('pt-BR');
    },

    // Format date for input
    formatDateInput(dateStr) {
        if (!dateStr) return '';
        if (dateStr.includes('T')) return dateStr.split('T')[0];
        return dateStr;
    },

    // Get month name
    getMonthName(month) {
        const months = [
            'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
            'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
        ];
        return months[month - 1] || '';
    },

    // Data 'AAAA-MM-DD' está no mês/ano? Lê o texto direto: new Date('2026-11-01') é meia-noite UTC,
    // que no Brasil vira 31/10 21h e jogava o dia 01 no mês anterior.
    inMonth(dateStr, mes, ano) {
        if (!dateStr) return false;
        const [y, m] = String(dateStr).slice(0, 10).split('-').map(Number);
        return m === mes && y === ano;
    },

    // Mês de referência de um período (o mês com mais dias dentro dele). Ex.: 01/10–05/11 → outubro.
    refMonth(dataInicio, dataFim) {
        if (!dataInicio) return null;
        const d = new Date(String(dataInicio).slice(0, 10) + 'T12:00:00');
        const end = new Date(String(dataFim || dataInicio).slice(0, 10) + 'T12:00:00');
        const count = {};
        for (let i = 0; d <= end && i < 400; i++, d.setDate(d.getDate() + 1)) {
            const k = d.getFullYear() * 100 + d.getMonth() + 1;
            count[k] = (count[k] || 0) + 1;
        }
        const best = Object.entries(count).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
        return best ? { mes: best[0] % 100, ano: Math.floor(best[0] / 100) } : null;
    },

    // Get current month/year
    getCurrentMonth() {
        const now = new Date();
        return { mes: now.getMonth() + 1, ano: now.getFullYear() };
    },

    // Generate unique ID
    generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2);
    },

    // Debounce
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            clearTimeout(timeout);
            timeout = setTimeout(() => func.apply(this, args), wait);
        };
    },

    // Parse CSV
    parseCSV(text) {
        const lines = text.split(/\r?\n/).filter(l => l.trim());
        if (lines.length === 0) return { headers: [], rows: [] };

        const delimiter = text.includes(';') ? ';' : ',';

        function parseLine(line) {
            const result = [];
            let current = '';
            let inQuotes = false;

            for (let i = 0; i < line.length; i++) {
                const char = line[i];
                if (char === '"') {
                    if (inQuotes && line[i + 1] === '"') {
                        current += '"';
                        i++;
                    } else {
                        inQuotes = !inQuotes;
                    }
                } else if (char === delimiter && !inQuotes) {
                    result.push(current.trim());
                    current = '';
                } else {
                    current += char;
                }
            }
            result.push(current.trim());
            return result;
        }

        const headers = parseLine(lines[0]);
        const rows = lines.slice(1).map(line => {
            const values = parseLine(line);
            const row = {};
            headers.forEach((h, i) => {
                row[h] = values[i] || '';
            });
            return row;
        });

        return { headers, rows };
    },

    // Parse number from string (handles Brazilian format)
    parseNumber(str) {
        if (typeof str === 'number') return str;
        if (!str) return 0;
        str = String(str).trim().toUpperCase();
        // Return 0 for X or empty
        if (str === 'X' || str === '-' || str === '') return 0;
        // Remove R$ prefix, L suffix, KM suffix, spaces
        str = str.replace(/R\$\s*/g, '').replace(/\s*L$/i, '').replace(/\s*KM$/i, '').replace(/\s+/g, '').trim();
        // Handle Brazilian format: 1.234,56
        if (str.includes(',') && str.includes('.')) {
            str = str.replace(/\./g, '').replace(',', '.');
        } else if (str.includes(',')) {
            str = str.replace(',', '.');
        }
        const num = parseFloat(str);
        return isNaN(num) ? 0 : num;
    },

    // Parse date from various formats
    parseDate(str, defaultYear) {
        if (!str) return '';
        str = String(str).trim();
        // dd/mm/yyyy
        const brMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
        if (brMatch) {
            return `${brMatch[3]}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
        }
        // dd/mm (no year) — use defaultYear or current year
        const shortMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
        if (shortMatch) {
            const year = defaultYear || new Date().getFullYear();
            return `${year}-${shortMatch[2].padStart(2, '0')}-${shortMatch[1].padStart(2, '0')}`;
        }
        // yyyy-mm-dd
        const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
        return str;
    },

    // Show toast notification
    showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        if (!container) return;

        const icons = {
            success: '✅',
            error: '❌',
            warning: '⚠️',
            info: 'ℹ️'
        };

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <span class="toast-icon">${icons[type]}</span>
            <span class="toast-message">${message}</span>
            <button class="toast-close" onclick="this.parentElement.remove()">×</button>
        `;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(100%)';
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    },

    // Get color palette for charts
    getChartColors() {
        return [
            '#6366f1', '#8b5cf6', '#a78bfa', '#c4b5fd',
            '#10b981', '#34d399', '#3b82f6', '#60a5fa',
            '#f59e0b', '#fbbf24', '#ef4444', '#f87171',
            '#ec4899', '#f472b6', '#14b8a6', '#2dd4bf'
        ];
    },

    // Simple color by index
    getColor(index) {
        const colors = this.getChartColors();
        return colors[index % colors.length];
    },

    // Export data to CSV
    exportToCSV(data, filename) {
        if (!data || data.length === 0) return;

        const headers = Object.keys(data[0]);
        const csvContent = [
            headers.join(';'),
            ...data.map(row =>
                headers.map(h => {
                    let val = row[h] ?? '';
                    if (typeof val === 'string' && (val.includes(';') || val.includes('"') || val.includes('\n'))) {
                        val = '"' + val.replace(/"/g, '""') + '"';
                    }
                    return val;
                }).join(';')
            )
        ].join('\n');

        const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }
};
