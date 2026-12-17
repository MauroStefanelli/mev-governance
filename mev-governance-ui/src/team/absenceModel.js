// Gestione Presenze: la parte senza schermo. Il server calcola giorni lavorativi, festivi e totali; qui ci sono solo il periodo, i tipi e la lettura di cio' che il server restituisce.

const pad = n => String(n).padStart(2, '0');
export const isoDay = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`;
export const MONTHS_IT = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
export const MAX_MONTHS = 24;

// Un periodo e' sempre fatto di mesi interi: da «anno-mese» a «anno-mese».
export const monthIndex = ({ year, month }) => year * 12 + (month - 1);
export const fromIndex = index => ({ year: Math.floor(index / 12), month: (index % 12) + 1 });
export const addMonths = (value, delta) => fromIndex(monthIndex(value) + delta);
export const monthsBetween = (from, to) => monthIndex(to) - monthIndex(from) + 1;
export const periodDates = (from, to) => ({ from: isoDay(from.year, from.month, 1), to: isoDay(to.year, to.month, new Date(to.year, to.month, 0).getDate()) });
export const currentMonth = (now = new Date()) => ({ year: now.getFullYear(), month: now.getMonth() + 1 });

// I periodi che si scelgono con un tocco. Il default e' il mese corrente: la griglia piu' leggibile.
export const PRESETS = [
  { id: 'mese', label: 'Mese', build: now => ({ from: currentMonth(now), to: currentMonth(now) }) },
  { id: 'trimestre', label: 'Trimestre', build: now => { const c = currentMonth(now); const start = addMonths(c, -((c.month - 1) % 3)); return { from: start, to: addMonths(start, 2) }; } },
  { id: 'semestre', label: 'Semestre', build: now => { const c = currentMonth(now); const start = addMonths(c, -((c.month - 1) % 6)); return { from: start, to: addMonths(start, 5) }; } },
  { id: 'anno', label: 'Anno', build: now => { const c = currentMonth(now); return { from: { year: c.year, month: 1 }, to: { year: c.year, month: 12 } }; } },
];
// Un periodo non valido (fine prima dell'inizio, oltre 24 mesi) viene portato a uno valido, e il motivo e' detto.
export function normalizePeriod(from, to) {
  if (monthIndex(to) < monthIndex(from)) return { from, to: from, note: 'La fine era prima dell’inizio: ho tenuto il solo mese di inizio.' };
  if (monthsBetween(from, to) > MAX_MONTHS) return { from, to: addMonths(from, MAX_MONTHS - 1), note: `Il periodo può avere al massimo ${MAX_MONTHS} mesi.` };
  return { from, to, note: '' };
}

// Il numero con la virgola, e il trattino per zero (come nel file Excel che consegniamo).
export const days = (value, { dash = true } = {}) => {
  const n = Number(value) || 0; if (n === 0) return dash ? '–' : '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
};

export const kindOf = (kinds, code) => (kinds || []).find(kind => kind.code === code) || null;
export const textColorFor = hex => { const value = String(hex || 'FFFFFF').replace('#', ''); const [r, g, b] = [0, 2, 4].map(i => parseInt(value.slice(i, i + 2), 16) || 0); return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#1f2937' : '#ffffff'; };

// Il nome del file che si scarica, con il periodo.
export const fileStem = (from, to) => `Gestione Presenze ${from.slice(0, 7).replace('-', '')}-${to.slice(0, 7).replace('-', '')}`;

// Chi puo' modificare: lo dice il server. Admin e SuperAdmin (canEdit) tutte le righe; gli altri solo quella della risorsa con la loro email (me.memberId).
export const canEditFrom = data => !!data?.canEdit;
export const canEditRow = (data, memberId) => !!data?.canEdit || (data?.me?.status === 'ok' && data.me.memberId != null && data.me.memberId === memberId);
export const hasEditableRows = data => !!data?.canEdit || data?.me?.status === 'ok';
// Chi modifica SOLO la propria riga (non e' amministratore) la ritrova per prima, evidenziata, fuori dai gruppi per ambito; le altre restano come sono, raggruppate per ambito.
// Per un amministratore, o per chi non e' collegato a nessuna risorsa, l'ordine non cambia. Restituisce { mine, groups }.
export const mineMemberId = data => (!data?.canEdit && data?.me?.status === 'ok' && data.me.memberId != null ? data.me.memberId : null);
export function groupRows(rows, myId = null) {
  const list = rows || []; const groups = [];
  const mine = myId == null ? null : list.find(row => row.memberId === myId) || null;
  list.filter(row => row !== mine).forEach(row => { const label = row.ambito || 'Senza ambito'; const last = groups[groups.length - 1]; if (last && last.label === label) last.rows.push(row); else groups.push({ label, rows: [row] }); });
  return { mine, groups };
}
// Perche' un utente non Admin non puo' modificare niente: il motivo si dice, non si lascia la griglia muta.
export const MY_LINK_NOTE = {
  'no-account-email': 'Il tuo account non ha un’email: chiedi a un amministratore di inserirla in Gestione Utenti, e potrai modificare le tue ferie e i tuoi permessi.',
  'no-match': 'Non trovo una risorsa del Team con la tua stessa email, quindi puoi solo consultare il calendario. Se ti aspetti di modificare le tue ferie, chiedi a un amministratore di controllare l’email nella tua scheda del Team.',
  'ambiguous': 'La tua email è scritta su più di una risorsa del Team: non so quale sia la tua. Chiedi a un amministratore di correggerla.',
  'no-user': 'Non riesco a riconoscere il tuo account: esci e rientra.',
};

// Il mese corrente nel periodo: serve a evidenziare «oggi».
export const todayIn = (month, now = new Date()) => (month.year === now.getFullYear() && month.month === now.getMonth() + 1 ? now.getDate() : null);

// Il riepilogo di un periodo, sommato dai mesi gia' calcolati dal server (non si ricalcola nulla qui).
export function summarize(months, { withWorked = true } = {}) {
  const people = new Map();
  (months || []).forEach(month => (month.rows || []).forEach(row => {
    const current = people.get(row.memberId) || { memberId: row.memberId, name: row.name, ambito: row.ambito, perMonth: {}, workedPerMonth: {}, ferie: 0, recuperi: 0, patrono: 0, assenze: 0, worked: 0 };
    const key = `${month.year}-${month.month}`; const worked = withWorked ? Number(row.totals.worked) || 0 : 0;
    current.perMonth[key] = row.totals.assenze;
    current.workedPerMonth[key] = worked; current.worked += worked;          // i giorni lavorati (dall'import «Costo Team»), accanto alle assenze
    current.ferie += row.totals.ferie; current.recuperi += row.totals.recuperi; current.patrono += row.totals.patrono; current.assenze += row.totals.assenze;
    people.set(row.memberId, current);
  }));
  return [...people.values()].sort((a, b) => (a.ambito ? 0 : 1) - (b.ambito ? 0 : 1) || String(a.ambito || '').localeCompare(String(b.ambito || ''), 'it') || a.name.localeCompare(b.name, 'it'));
}

// ---- costo del mese: giornate lavorate x COR (solo Admin e SuperAdmin: la risposta del server ha «costs» solo per loro) ----
// Un mese del calendario ha la chiave «aaaa-mm». Restituisce { days, cost } per la risorsa, oppure null se non ci sono dati.
export const monthKey = month => `${month.year}-${String(month.month).padStart(2, '0')}`;
export const hasCosts = data => !!data && !!data.costs && Array.isArray(data.costs.rows);
export function costOf(data, memberId, month) {
  if (!hasCosts(data)) return null;
  const hit = data.costs.rows.find(r => r.memberId === memberId && r.month === monthKey(month));
  return hit ? { days: Number(hit.days) || 0, cost: hit.cost == null ? null : Number(hit.cost) } : null;
}
// Il totale del mese (somma dei costi delle righe mostrate) e delle giornate; i mesi senza COR contano nelle giornate ma non nel costo
export function costTotals(data, month, rows) {
  let days = 0, cost = 0, withoutCor = 0;
  (rows || []).forEach(row => { const c = costOf(data, row.memberId, month); if (!c) return; days += c.days; if (c.cost == null) withoutCor += 1; else cost += c.cost; });
  return { days: Math.round(days * 100) / 100, cost: Math.round(cost * 100) / 100, withoutCor };
}

// ---- ambiti: scegliere quali risorse vedere ----
export const NO_AREA = 'Senza ambito';
const areaOf = row => (row && row.ambito ? String(row.ambito).trim() : '') || NO_AREA;
// Gli ambiti che esistono nel periodo (da tutte le righe di tutti i mesi), in ordine; «Senza ambito» sempre in fondo.
export function areasOf(months) {
  const set = new Set(); (months || []).forEach(m => (m.rows || []).forEach(r => set.add(areaOf(r))));
  return [...set].sort((a, b) => (a === NO_AREA) - (b === NO_AREA) || a.localeCompare(b, 'it', { sensitivity: 'base' }));
}
// Nessun ambito scelto = tutti. «selected» e' l'elenco degli ambiti spuntati.
export const filterByAreas = (rows, selected) => (!selected || selected.length === 0 ? (rows || []) : (rows || []).filter(r => selected.includes(areaOf(r))));
// I mesi con le sole righe degli ambiti scelti (gli altri dati del mese restano uguali)
export const monthsForAreas = (months, selected) => (!selected || selected.length === 0 ? (months || []) : (months || []).map(m => ({ ...m, rows: filterByAreas(m.rows, selected) })));
// Le scelte che non esistono piu' nel periodo (ad esempio dopo aver cambiato mese) si lasciano cadere
export const validAreas = (selected, months) => { const have = new Set(areasOf(months)); return (selected || []).filter(a => have.has(a)); };

// ---- il quadro dei costi in alto: un mese per volta e il totale del periodo, sulle risorse mostrate ----
export function costOverview(data, months) {
  if (!hasCosts(data)) return null;
  const perMonth = (months || []).map(month => ({ month, key: monthKey(month), ...costTotals(data, month, month.rows) }));
  const sum = (key) => Math.round(perMonth.reduce((n, m) => n + m[key], 0) * 100) / 100;
  return { perMonth, days: sum('days'), cost: sum('cost'), withoutCor: perMonth.reduce((n, m) => n + m.withoutCor, 0), people: new Set((months || []).flatMap(m => (m.rows || []).map(r => r.memberId))).size };
}

// ---- ricerca per nome: le parole si cercano in qualsiasi ordine, senza badare a maiuscole e accenti ("rossi anna" trova "Anna Rossi") ----
export const normalizeText = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const nameMatches = (name, term) => { const words = normalizeText(term).split(/\s+/).filter(Boolean); if (words.length === 0) return true; const hay = normalizeText(name); return words.every(w => hay.includes(w)); };
export const filterByName = (rows, term) => (normalizeText(term) === '' ? (rows || []) : (rows || []).filter(r => nameMatches(r.name, term)));
export const monthsForName = (months, term) => (normalizeText(term) === '' ? (months || []) : (months || []).map(m => ({ ...m, rows: filterByName(m.rows, term) })));

// ---- i riquadri riassuntivi: risorse, assenze, giorni disponibili e giorni di lavoro del periodo, sulle sole righe mostrate ----
export function periodKpis(months) {
  const ids = new Set(); let assenze = 0, available = 0, worked = 0, workingDays = 0;
  (months || []).forEach(m => { workingDays += Number(m.workingDays) || 0; (m.rows || []).forEach(r => { ids.add(r.memberId); assenze += Number(r.totals?.assenze) || 0; available += Number(r.totals?.available) || 0; worked += Number(r.totals?.worked) || 0; }); });
  const round = n => Math.round(n * 100) / 100;
  return { people: ids.size, assenze: round(assenze), available: round(available), worked: round(worked), workingDays };
}

// ---- «Oggi»: chi e' assente, chi lavora e chi non ha niente scritto, tra le risorse mostrate ----
// state: «out» = oggi non e' nel periodo che si guarda; «off» = oggi e' sabato, domenica o festivo (holiday dice quale); «ok» = giorno lavorativo.
export function todayStatus(months, kinds, now = new Date()) {
  const month = (months || []).find(m => m.year === now.getFullYear() && m.month === now.getMonth() + 1);
  if (!month) return { state: 'out', date: now };
  const day = (month.days || []).find(d => d.day === now.getDate());
  if (!day) return { state: 'out', date: now };
  if (day.weekend || day.holiday) return { state: 'off', date: now, holiday: day.holiday || null, weekend: !!day.weekend };
  const absent = [], working = [], free = [];
  (month.rows || []).forEach(row => {
    const kind = row.cells?.[now.getDate()] ? kindOf(kinds, row.cells[now.getDate()]) : null;
    if (!kind) free.push({ memberId: row.memberId, name: row.name });
    else if (kind.group === 'lavoro') working.push({ memberId: row.memberId, name: row.name, code: kind.code, label: kind.label, color: kind.color });
    else absent.push({ memberId: row.memberId, name: row.name, code: kind.code, label: kind.label, color: kind.color });
  });
  const byName = (a, b) => a.name.localeCompare(b.name, 'it');
  return { state: 'ok', date: now, absent: absent.sort(byName), working: working.sort(byName), free: free.sort(byName) };
}

// ---- il totale di un gruppo di righe (un ambito): sulle stesse colonne della griglia ----
export function groupTotals(rows) {
  const t = { people: (rows || []).length, ferie: 0, recuperi: 0, patrono: 0, available: 0, worked: 0 };
  (rows || []).forEach(r => { t.ferie += Number(r.totals?.ferie) || 0; t.recuperi += Number(r.totals?.recuperi) || 0; t.patrono += Number(r.totals?.patrono) || 0; t.available += Number(r.totals?.available) || 0; t.worked += Number(r.totals?.worked) || 0; });
  ['ferie', 'recuperi', 'patrono', 'available', 'worked'].forEach(k => { t[k] = Math.round(t[k] * 100) / 100; });
  return t;
}
