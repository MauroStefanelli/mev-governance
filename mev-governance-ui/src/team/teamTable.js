import * as XLSX from 'xlsx';

// La tabella del Team: attivi e destaffati nella stessa tabella, con ordinamento e filtri a selezione su sei colonne, e l'export delle righe che si vedono.
// Qui c'e' solo la logica (senza schermo), cosi' si prova da sola.

export const EMPTY = '(vuoto)';

// type: text | date. «filter»: la colonna ha il filtro a selezione e si ordina cliccando l'intestazione.
export const TABLE_COLUMNS = [
  { key: 'risorsa', label: 'Risorsa', minW: 140, type: 'text', filter: true },
  { key: 'ambito', label: 'Ambito', minW: 100, type: 'text', filter: true },
  { key: 'posteApplication', label: 'Poste App.', minW: 100, type: 'text', filter: true },
  { key: 'grade', label: 'GRADE', minW: 70, type: 'text', filter: true },
  { key: 'adrc', label: 'ADRC (€)', minW: 100, euro: true },
  { key: 'cor', label: 'COR (€)', minW: 100, euro: true },
  { key: 'percImpegno', label: '% Impegno', minW: 90, perc: true },
  { key: 'corpId', label: 'Corp ID', minW: 80 },
  { key: 'dataIngresso', label: 'Data Ingresso', minW: 110, type: 'date', filter: true },
  { key: 'dataUscita', label: 'Data Uscita', minW: 110, type: 'date', filter: true },
];
export const FILTER_COLUMNS = TABLE_COLUMNS.filter(c => c.filter);
const columnOf = key => TABLE_COLUMNS.find(c => c.key === key);

const iso = value => (value ? String(value).slice(0, 10) : '');
// 2026-07-31 → 31/07/2026 (scritto a mano: non dipende dalla lingua del computer)
export const italianDate = value => { const v = iso(value); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : ''; };
const text = value => String(value ?? '').trim();

// Il valore di una cella come lo vede chi legge: serve ai filtri e all'ordinamento
export function cellText(row, key) {
  const column = columnOf(key);
  return column?.type === 'date' ? italianDate(row[key]) : text(row[key]);
}
const sortKeyOf = (row, key) => (columnOf(key)?.type === 'date' ? iso(row[key]) : text(row[key]));

// Destaffato = ha una «Data Uscita» gia' passata. Con una data futura (o oggi) e' ancora attivo.
export const isActive = (row, today = new Date()) => {
  const exit = iso(row.dataUscita); if (!exit) return true;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(exit); if (!match) return true;
  const day = new Date(today); day.setHours(0, 0, 0, 0);
  return new Date(+match[1], +match[2] - 1, +match[3]) >= day;      // il giorno di uscita e' ancora in servizio; la data e' letta come giorno locale (non come mezzanotte UTC)
};

// ---- filtri ----
const matches = (row, filters, key) => { const selected = filters[key]; if (!selected || selected.length === 0) return true; return selected.includes(cellText(row, key) || EMPTY); };
// Le righe che passano i filtri. «except»: una colonna da non considerare (serve a calcolare le opzioni di quella colonna).
export const filterRows = (rows, filters = {}, except = null) => rows.filter(row => FILTER_COLUMNS.every(c => c.key === except || matches(row, filters, c.key)));
export const hasFilters = filters => FILTER_COLUMNS.some(c => (filters?.[c.key] || []).length > 0);

// I valori tra cui scegliere in una colonna: quelli presenti nelle righe che passano gli ALTRI filtri (come in MEV), in ordine. Le date vanno in ordine di data, non di testo.
export function optionsFor(rows, filters, key) {
  const seen = new Map();
  filterRows(rows, filters, key).forEach(row => { const shown = cellText(row, key) || EMPTY; if (!seen.has(shown)) seen.set(shown, sortKeyOf(row, key)); });
  return [...seen.entries()].sort(([aText, aKey], [bText, bKey]) => {
    if (aText === EMPTY || bText === EMPTY) return aText === EMPTY ? 1 : -1;      // «(vuoto)» sempre in fondo
    return columnOf(key)?.type === 'date' ? aKey.localeCompare(bKey) : aText.localeCompare(bText, 'it', { sensitivity: 'base', numeric: true });
  }).map(([shown]) => shown);
}

// ---- ordinamento ----
// Un clic sull'intestazione: prima crescente, poi decrescente, poi torna all'ordine di partenza.
export const nextSort = (sort, key) => (sort?.key !== key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : null);
// I vuoti stanno sempre in fondo, sia in ordine crescente sia decrescente. A parita' resta l'ordine di partenza.
export function sortRows(rows, sort) {
  if (!sort || !columnOf(sort.key)) return rows.slice();
  const sign = sort.dir === 'desc' ? -1 : 1; const date = columnOf(sort.key).type === 'date';
  return rows.map((row, index) => ({ row, index, value: sortKeyOf(row, sort.key) })).sort((a, b) => {
    if (!a.value || !b.value) return a.value === b.value ? a.index - b.index : (a.value ? -1 : 1);
    const order = date ? a.value.localeCompare(b.value) : a.value.localeCompare(b.value, 'it', { sensitivity: 'base', numeric: true });
    return order !== 0 ? sign * order : a.index - b.index;
  }).map(entry => entry.row);
}

// ---- export ----
const BASE = [
  ['Risorsa', r => r.risorsa], ['Ambito', r => r.ambito], ['Specialità', r => r.specialita], ['Poste Application', r => r.posteApplication], ['Risorse GRADE', r => r.risorsaGrade], ['GRADE', r => r.grade], ['CDC', r => r.cdc], ['Practice', r => r.practice],
  ['ADRC (€)', r => (r.adrc === '' || r.adrc == null ? null : Number(r.adrc))], ['COR (€)', r => (r.cor === '' || r.cor == null ? null : Number(r.cor))], ['% Impegno', r => (r.percImpegno === '' || r.percImpegno == null ? null : Number(r.percImpegno))], ['Corp ID', r => r.corpId], ['E-mail', r => r.email],
  ['Data Ingresso', r => r.dataIngresso], ['Data Uscita', r => r.dataUscita], ['Stato', (r, active) => (active ? 'Attivo' : 'Destaffato')], ['Note', r => r.note],
];
const DATE_HEADERS = new Set(['Data Ingresso', 'Data Uscita']);
const asDate = value => { const v = iso(value); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10))) : null; };

// Le colonne di «Dati dettaglio Risorsa» di tutte le righe esportate, nell'ordine in cui compaiono. Se una ha lo stesso nome di una colonna fissa si distingue con «(dettaglio)».
export function detailHeaders(rows) {
  const taken = new Set(BASE.map(([header]) => header.toLowerCase())); const map = new Map(); const headers = [];
  rows.forEach(row => Object.keys(row.extra && typeof row.extra === 'object' ? row.extra : {}).forEach(key => {
    if (map.has(key)) return; let header = key; while (taken.has(header.toLowerCase())) header += ' (dettaglio)';
    taken.add(header.toLowerCase()); map.set(key, header); headers.push(header);
  }));
  return { map, headers };
}

// Il file: un foglio «Team» con le righe che si vedono (con tutte le colonne, anche i dati di dettaglio) e un foglio «Filtri» che dice cosa e' stato esportato.
export function buildTeamWorkbook(rows, { filters = {}, search = '', includeDestaffati = false, labels = {}, now = new Date(), today = now, efforts = [] } = {}) {
  const { map, headers: extraHeaders } = detailHeaders(rows);
  const headers = [...BASE.map(([header]) => header), ...extraHeaders];
  const body = rows.map(row => {
    const active = isActive(row, today); const extra = row.extra && typeof row.extra === 'object' ? row.extra : {};
    return [...BASE.map(([header, get]) => { const value = get(row, active); if (DATE_HEADERS.has(header)) return asDate(value); return value === undefined || value === '' ? null : value; }), ...[...map.keys()].map(key => (extra[key] === undefined || extra[key] === '' ? null : String(extra[key])))];
  });
  const sheet = XLSX.utils.aoa_to_sheet([headers, ...body], { cellDates: true });
  const dateColumns = headers.map((h, i) => (DATE_HEADERS.has(h) ? i : -1)).filter(i => i >= 0);
  body.forEach((_, r) => dateColumns.forEach(c => { const cell = sheet[XLSX.utils.encode_cell({ r: r + 1, c })]; if (cell && cell.t === 'd') cell.z = 'dd/mm/yyyy'; }));
  sheet['!cols'] = headers.map((header, c) => ({ wch: Math.min(48, Math.max(10, header.length + 2, ...body.map(row => String(row[c] instanceof Date ? '31/12/2026' : row[c] ?? '').length + 1))) }));
  sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(body.length, 1), c: headers.length - 1 } }) };
  sheet['!freeze'] = { xSplit: 1, ySplit: 1 }; sheet['!views'] = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
  const used = FILTER_COLUMNS.filter(c => (filters[c.key] || []).length > 0).map(c => [`Filtro «${labels[c.key] || c.label}»`, filters[c.key].join(', ')]);
  const info = XLSX.utils.aoa_to_sheet([['Esportazione del Team'], ['Esportato il', now.toLocaleString('it-IT')], ['Righe esportate', rows.length], ['Risorse destaffate', includeDestaffati ? 'incluse' : 'escluse (nascoste nella tabella)'], ['Ricerca', search || '—'], ...(used.length ? used : [['Filtri', 'nessuno']])]);
  info['!cols'] = [{ wch: 28 }, { wch: 70 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, sheet, 'Team'); XLSX.utils.book_append_sheet(wb, info, 'Filtri');
  const gg = buildEffortSheet(rows, efforts); if (gg) XLSX.utils.book_append_sheet(wb, gg, 'Giornate');
  return wb;
}

// Il foglio «Giornate»: una riga per risorsa, un mese per colonna (giornate), poi il totale e il costo (giornate x COR). Solo per le risorse esportate e solo se ci sono giornate.
export function buildEffortSheet(rows, efforts) {
  const ids = new Set(rows.map(r => r.id)); const mine = (efforts || []).filter(e => ids.has(e.memberId)); if (!mine.length) return null;
  const months = [...new Set(mine.map(e => e.month))].sort(); const byKey = new Map(mine.map(e => [`${e.memberId}|${e.month}`, Number(e.days) || 0]));
  const head = ['Risorsa', 'Ambito', 'COR (€)', ...months, 'Totale giornate', 'Costo totale (€)'];
  const body = rows.filter(r => months.some(m => byKey.has(`${r.id}|${m}`))).map(r => {
    const days = months.map(m => (byKey.has(`${r.id}|${m}`) ? byKey.get(`${r.id}|${m}`) : null)); const total = days.reduce((n, d) => n + (d || 0), 0); const cor = Number(r.cor);
    return [r.risorsa, r.ambito || null, Number.isFinite(cor) && cor > 0 ? cor : null, ...days, Math.round(total * 100) / 100, Number.isFinite(cor) && cor > 0 ? Math.round(total * cor * 100) / 100 : null];
  });
  const sheet = XLSX.utils.aoa_to_sheet([head, ...body]); sheet['!cols'] = head.map((h, c) => ({ wch: Math.min(40, Math.max(8, String(h).length + 2, ...body.map(r => String(r[c] ?? '').length + 1))) }));
  sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(body.length, 1), c: head.length - 1 } }) }; sheet['!views'] = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
  return sheet;
}

export const exportFileName = (now = new Date()) => `Team ${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}.xlsx`;

export function downloadTeamExcel(rows, options = {}) {
  const now = options.now || new Date(); const wb = buildTeamWorkbook(rows, { ...options, now });
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true });
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a'); link.href = url; link.download = exportFileName(now); document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
