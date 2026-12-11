// Ferie e permessi: la parte senza schermo. Il server calcola giorni lavorativi, festivi e totali; qui ci sono solo il periodo, i tipi e la lettura di cio' che il server restituisce.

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
export const fileStem = (from, to) => `Ferie e permessi ${from.slice(0, 7).replace('-', '')}-${to.slice(0, 7).replace('-', '')}`;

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
export function summarize(months) {
  const people = new Map();
  (months || []).forEach(month => (month.rows || []).forEach(row => {
    const current = people.get(row.memberId) || { memberId: row.memberId, name: row.name, ambito: row.ambito, perMonth: {}, ferie: 0, recuperi: 0, patrono: 0, assenze: 0 };
    current.perMonth[`${month.year}-${month.month}`] = row.totals.assenze;
    current.ferie += row.totals.ferie; current.recuperi += row.totals.recuperi; current.patrono += row.totals.patrono; current.assenze += row.totals.assenze;
    people.set(row.memberId, current);
  }));
  return [...people.values()].sort((a, b) => (a.ambito ? 0 : 1) - (b.ambito ? 0 : 1) || String(a.ambito || '').localeCompare(String(b.ambito || ''), 'it') || a.name.localeCompare(b.name, 'it'));
}
