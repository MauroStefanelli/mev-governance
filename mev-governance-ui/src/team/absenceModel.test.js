import { NO_AREA, areasOf, filterByAreas, monthsForAreas, validAreas, costOverview, hasCosts, costOf, costTotals, monthKey, canEditRow, hasEditableRows, MY_LINK_NOTE, groupRows, mineMemberId, PRESETS, addMonths, monthsBetween, normalizePeriod, periodDates, days, kindOf, textColorFor, summarize, fileStem, todayIn, MAX_MONTHS, isoDay } from './absenceModel';

const NOW = new Date(2026, 10, 18);                                  // 18 novembre 2026
describe('periodo', () => {
  test('i mesi si sommano oltre l’anno, avanti e indietro', () => {
    expect(addMonths({ year: 2026, month: 11 }, 3)).toEqual({ year: 2027, month: 2 }); expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 }); expect(addMonths({ year: 2026, month: 12 }, 12)).toEqual({ year: 2027, month: 12 });
  });
  test('i mesi tra due date contano gli estremi', () => { expect(monthsBetween({ year: 2026, month: 1 }, { year: 2026, month: 1 })).toBe(1); expect(monthsBetween({ year: 2025, month: 11 }, { year: 2026, month: 2 })).toBe(4); });
  test('le date del periodo vanno dal primo all’ultimo giorno, anche a febbraio e negli anni bisestili', () => {
    expect(periodDates({ year: 2026, month: 2 }, { year: 2026, month: 2 })).toEqual({ from: '2026-02-01', to: '2026-02-28' }); expect(periodDates({ year: 2028, month: 2 }, { year: 2028, month: 2 }).to).toBe('2028-02-29'); expect(periodDates({ year: 2026, month: 1 }, { year: 2026, month: 12 })).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });
  test('i periodi rapidi partono dal mese giusto', () => {
    const build = id => PRESETS.find(p => p.id === id).build(NOW);
    expect(build('mese')).toEqual({ from: { year: 2026, month: 11 }, to: { year: 2026, month: 11 } }); expect(build('trimestre')).toEqual({ from: { year: 2026, month: 10 }, to: { year: 2026, month: 12 } });
    expect(build('semestre')).toEqual({ from: { year: 2026, month: 7 }, to: { year: 2026, month: 12 } }); expect(build('anno')).toEqual({ from: { year: 2026, month: 1 }, to: { year: 2026, month: 12 } });
    expect(build('trimestre')).toEqual({ from: { year: 2026, month: 10 }, to: { year: 2026, month: 12 } }); expect(PRESETS.find(p => p.id === 'trimestre').build(new Date(2026, 0, 5))).toEqual({ from: { year: 2026, month: 1 }, to: { year: 2026, month: 3 } });
  });
  test('un periodo sbagliato viene corretto e il motivo è detto', () => {
    const back = normalizePeriod({ year: 2026, month: 5 }, { year: 2026, month: 2 }); expect(back.to).toEqual({ year: 2026, month: 5 }); expect(back.note).toContain('prima dell’inizio');
    const long = normalizePeriod({ year: 2024, month: 1 }, { year: 2027, month: 1 }); expect(monthsBetween(long.from, long.to)).toBe(MAX_MONTHS); expect(long.note).toContain(String(MAX_MONTHS));
    expect(normalizePeriod({ year: 2026, month: 1 }, { year: 2027, month: 12 }).note).toBe('');
  });
});
describe('numeri e colori', () => {
  test('zero è un trattino (o 0), i mezzi giorni hanno la virgola', () => { expect(days(0)).toBe('–'); expect(days(0, { dash: false })).toBe('0'); expect(days(1.5)).toBe('1,5'); expect(days(2)).toBe('2'); expect(days(undefined)).toBe('–'); expect(days('0.5')).toBe('0,5'); });
  test('il testo è scuro sui colori chiari e chiaro sui colori scuri', () => { expect(textColorFor('FFE699')).toBe('#1f2937'); expect(textColorFor('92D050')).toBe('#1f2937'); expect(textColorFor('1F3864')).toBe('#ffffff'); expect(textColorFor(undefined)).toBe('#1f2937'); });
  test('il tipo si trova per codice, e un codice sconosciuto non esiste', () => { const kinds = [{ code: 'X', label: 'Giorno intero' }]; expect(kindOf(kinds, 'X').label).toBe('Giorno intero'); expect(kindOf(kinds, 'Z')).toBeNull(); expect(kindOf(undefined, 'X')).toBeNull(); });
  test('il nome del file dice il periodo', () => { expect(fileStem('2026-01-01', '2026-03-31')).toBe('Gestione Presenze 202601-202603'); });
  test('«oggi» si evidenzia solo nel mese corrente', () => { expect(todayIn({ year: 2026, month: 11 }, NOW)).toBe(18); expect(todayIn({ year: 2026, month: 10 }, NOW)).toBeNull(); expect(todayIn({ year: 2025, month: 11 }, NOW)).toBeNull(); });
  test('il giorno si scrive aaaa-mm-gg', () => { expect(isoDay(2026, 3, 5)).toBe('2026-03-05'); });
});
describe('riepilogo del periodo', () => {
  const row = (memberId, name, ambito, ferie, recuperi = 0, patrono = 0) => ({ memberId, name, ambito, cells: {}, totals: { ferie, recuperi, patrono, assenze: ferie + recuperi + patrono, available: 10, workingDays: 20 } });
  const months = [{ year: 2026, month: 1, rows: [row(1, 'Zeta', 'B', 2), row(2, 'Anna', 'A', 1.5, 1)] }, { year: 2026, month: 2, rows: [row(1, 'Zeta', 'B', 3, 0, 1)] }];
  test('somma i mesi per persona senza ricalcolare i giorni', () => { const sum = summarize(months); const zeta = sum.find(p => p.memberId === 1); expect(zeta.assenze).toBe(6); expect(zeta.ferie).toBe(5); expect(zeta.patrono).toBe(1); expect(zeta.perMonth['2026-1']).toBe(2); expect(zeta.perMonth['2026-2']).toBe(4); });
  test('con i lavorati: per persona e mese, accanto alle assenze; senza (come nel PDF per il cliente) restano a zero', () => {
    const withWorked = [{ year: 2026, month: 1, rows: [{ memberId: 1, name: 'Zeta', ambito: 'A', totals: { ferie: 1, recuperi: 0, patrono: 0, assenze: 1, worked: 7.5 } }] }, { year: 2026, month: 2, rows: [{ memberId: 1, name: 'Zeta', ambito: 'A', totals: { ferie: 0, recuperi: 0, patrono: 0, assenze: 0, worked: 3 } }] }];
    const p = summarize(withWorked)[0]; expect(p.workedPerMonth).toEqual({ '2026-1': 7.5, '2026-2': 3 }); expect(p.worked).toBe(10.5); expect(p.assenze).toBe(1); expect(p.perMonth).toEqual({ '2026-1': 1, '2026-2': 0 });
    const q = summarize(withWorked, { withWorked: false })[0]; expect(q.worked).toBe(0); expect(q.workedPerMonth).toEqual({ '2026-1': 0, '2026-2': 0 }); expect(q.assenze).toBe(1);
    expect(summarize([{ year: 2026, month: 1, rows: [{ memberId: 2, name: 'Senza', ambito: null, totals: { ferie: 0, recuperi: 0, patrono: 0, assenze: 0 } }] }])[0].worked).toBe(0);
  });
  test('ordina per ambito poi per nome, e chi non ha ambito va in fondo', () => { const sum = summarize([{ year: 2026, month: 1, rows: [row(3, 'Mario', null, 1), row(1, 'Zeta', 'B', 1), row(2, 'Anna', 'A', 1)] }]); expect(sum.map(p => p.name)).toEqual(['Anna', 'Zeta', 'Mario']); });
  test('una persona presente in un solo mese ha il totale di quel mese; dati mancanti non rompono', () => { expect(summarize(months).find(p => p.memberId === 2).assenze).toBe(2.5); expect(summarize(undefined)).toEqual([]); expect(summarize([{ year: 2026, month: 1 }])).toEqual([]); });
});

describe('chi può modificare cosa', () => {
  const admin = { canEdit: true, me: { status: 'no-match' } }; const mine = { canEdit: false, me: { status: 'ok', memberId: 4 } };
  test('un amministratore modifica tutte le righe', () => { expect(canEditRow(admin, 4)).toBe(true); expect(canEditRow(admin, 99)).toBe(true); expect(hasEditableRows(admin)).toBe(true); });
  test('chi ha una risorsa con la sua email modifica solo quella', () => { expect(canEditRow(mine, 4)).toBe(true); expect(canEditRow(mine, 5)).toBe(false); expect(hasEditableRows(mine)).toBe(true); });
  test('senza collegamento nessuna riga è modificabile, qualunque sia il motivo', () => {
    ['no-account-email', 'no-match', 'ambiguous', 'no-user'].forEach(status => { const data = { canEdit: false, me: { status, memberId: null } }; expect(canEditRow(data, 4)).toBe(false); expect(canEditRow(data, null)).toBe(false); expect(hasEditableRows(data)).toBe(false); expect(MY_LINK_NOTE[status].length).toBeGreaterThan(30); });
  });
  test('uno stato «ok» senza id non abilita nulla, e dati mancanti non rompono', () => { expect(canEditRow({ canEdit: false, me: { status: 'ok', memberId: null } }, null)).toBe(false); expect(canEditRow(undefined, 1)).toBe(false); expect(canEditRow({}, 1)).toBe(false); expect(hasEditableRows(null)).toBe(false); });
});

describe('la mia riga per prima', () => {
  const row = (memberId, name, ambito) => ({ memberId, name, ambito, cells: {}, totals: {} });
  const rows = [row(1, 'Anna', 'Collaudo'), row(2, 'Bruno', 'Collaudo'), row(3, 'Carla', 'PM'), row(4, 'Dario', null), row(5, 'Elena', null)];
  test('senza una riga mia l\'ordine è quello di prima: gruppi per ambito', () => {
    const { mine, groups } = groupRows(rows, null); expect(mine).toBeNull(); expect(groups.map(g => [g.label, g.rows.map(r => r.name)])).toEqual([['Collaudo', ['Anna', 'Bruno']], ['PM', ['Carla']], ['Senza ambito', ['Dario', 'Elena']]]);
  });
  test('la mia riga esce dai gruppi e viene separata: gli altri restano raggruppati e nello stesso ordine', () => {
    const { mine, groups } = groupRows(rows, 2); expect(mine.name).toBe('Bruno'); expect(groups.map(g => [g.label, g.rows.map(r => r.name)])).toEqual([['Collaudo', ['Anna']], ['PM', ['Carla']], ['Senza ambito', ['Dario', 'Elena']]]);
  });
  test('se ero l\'unica del gruppo il gruppo sparisce (niente intestazione vuota)', () => { const { groups } = groupRows(rows, 3); expect(groups.map(g => g.label)).toEqual(['Collaudo', 'Senza ambito']); });
  test('una riga senza ambito (la mia) non lascia un gruppo «Senza ambito» vuoto', () => { const { mine, groups } = groupRows([row(4, 'Dario', null)], 4); expect(mine.name).toBe('Dario'); expect(groups).toEqual([]); });
  test('un id che non c\'è in questo mese (non attiva, uscita) non rompe e non sposta nessuno', () => { const { mine, groups } = groupRows(rows, 99); expect(mine).toBeNull(); expect(groups.flatMap(g => g.rows).length).toBe(5); });
  test('l\'id 0 è un id come un altro (non «nessuno»)', () => { expect(groupRows([row(0, 'Zero', 'A'), row(1, 'Uno', 'A')], 0).mine.name).toBe('Zero'); });
  test('elenchi vuoti o mancanti non rompono', () => { expect(groupRows([], 1)).toEqual({ mine: null, groups: [] }); expect(groupRows(undefined, null)).toEqual({ mine: null, groups: [] }); });
  test('chi è collegato e non è amministratore ha un id; gli altri no', () => {
    expect(mineMemberId({ canEdit: false, me: { status: 'ok', memberId: 4 } })).toBe(4); expect(mineMemberId({ canEdit: false, me: { status: 'ok', memberId: 0 } })).toBe(0);
    expect(mineMemberId({ canEdit: true, me: { status: 'ok', memberId: 4 } })).toBeNull();                       // un amministratore non ha «la sua riga» in cima: ordine invariato
    ['no-match', 'ambiguous', 'no-account-email', 'no-user'].forEach(status => expect(mineMemberId({ canEdit: false, me: { status, memberId: null } })).toBeNull()); expect(mineMemberId({ canEdit: false, me: { status: 'ok', memberId: null } })).toBeNull(); expect(mineMemberId(null)).toBeNull(); expect(mineMemberId({})).toBeNull();
  });
});

describe('costo del mese (giornate x COR)', () => {
  const march = { year: 2026, month: 3 }; const rows = [{ memberId: 1 }, { memberId: 2 }, { memberId: 3 }];
  const data = { costs: { rows: [{ memberId: 1, month: '2026-03', days: 7.5, cost: 4500 }, { memberId: 2, month: '2026-03', days: 4, cost: null }, { memberId: 1, month: '2026-04', days: 9, cost: 5400 }] } };
  test('la chiave del mese ha sempre due cifre', () => { expect(monthKey({ year: 2026, month: 3 })).toBe('2026-03'); expect(monthKey({ year: 2026, month: 12 })).toBe('2026-12'); });
  test('i costi ci sono solo se la risposta li porta (Admin e SuperAdmin)', () => { expect(hasCosts(data)).toBe(true); expect(hasCosts({ costs: { rows: [] } })).toBe(true); expect(hasCosts({ costs: null })).toBe(false); expect(hasCosts({})).toBe(false); expect(hasCosts(null)).toBe(false); expect(hasCosts({ costs: { rows: 'x' } })).toBe(false); });
  test('il costo di una risorsa in un mese: giornate e costo; senza COR il costo è vuoto; senza dati niente', () => {
    expect(costOf(data, 1, march)).toEqual({ days: 7.5, cost: 4500 }); expect(costOf(data, 2, march)).toEqual({ days: 4, cost: null }); expect(costOf(data, 3, march)).toBeNull(); expect(costOf(data, 1, { year: 2026, month: 4 })).toEqual({ days: 9, cost: 5400 }); expect(costOf({}, 1, march)).toBeNull();
  });
  test('il totale del mese somma giornate e costi delle righe mostrate, conta chi non ha il COR, ignora gli altri mesi', () => {
    expect(costTotals(data, march, rows)).toEqual({ days: 11.5, cost: 4500, withoutCor: 1 }); expect(costTotals(data, march, [rows[0]])).toEqual({ days: 7.5, cost: 4500, withoutCor: 0 }); expect(costTotals(data, march, [])).toEqual({ days: 0, cost: 0, withoutCor: 0 }); expect(costTotals({}, march, rows)).toEqual({ days: 0, cost: 0, withoutCor: 0 });
  });
  test('arrotonda ai centesimi (niente 0,1+0,2)', () => { const d = { costs: { rows: [{ memberId: 1, month: '2026-03', days: 1, cost: 0.1 }, { memberId: 2, month: '2026-03', days: 1, cost: 0.2 }] } }; expect(costTotals(d, march, rows).cost).toBe(0.3); });
});

describe('ambiti: scegliere quali risorse vedere', () => {
  const r = (id, name, ambito) => ({ memberId: id, name, ambito, cells: {}, totals: { ferie: 0, recuperi: 0, patrono: 0, assenze: 0, workingDays: 20, available: 20 } });
  const months = [{ year: 2026, month: 3, rows: [r(1, 'Anna', 'MLC'), r(2, 'Luca', 'Governance'), r(3, 'Zeno', null), r(4, 'Gino', 'MLC')] }, { year: 2026, month: 4, rows: [r(1, 'Anna', 'MLC'), r(5, 'Pia', 'SDA')] }];
  test('gli ambiti del periodo, in ordine alfabetico, senza ripetizioni, e «Senza ambito» sempre in fondo', () => { expect(areasOf(months)).toEqual(['Governance', 'MLC', 'SDA', NO_AREA]); expect(areasOf([])).toEqual([]); expect(areasOf(undefined)).toEqual([]); });
  test('«Senza ambito» sta in fondo anche quando il primo a comparire è una risorsa senza ambito, e anche se un ambito si chiama con una lettera che viene dopo', () => {
    const rows = [r(1, 'a', null), r(2, 'b', 'Zeta'), r(3, 'c', 'Alfa')]; expect(areasOf([{ rows }])).toEqual(['Alfa', 'Zeta', NO_AREA]); expect(areasOf([{ rows: [r(1, 'a', null), r(2, 'b', 'ZZ')] }]).at(-1)).toBe(NO_AREA);
  });
  test('gli spazi e le maiuscole non creano ambiti doppi quando sono uguali dopo la pulizia', () => { expect(areasOf([{ rows: [r(1, 'a', ' PM '), r(2, 'b', 'PM')] }])).toEqual(['PM']); });
  test('nessun ambito scelto = tutte le righe', () => { expect(filterByAreas(months[0].rows, [])).toHaveLength(4); expect(filterByAreas(months[0].rows, undefined)).toHaveLength(4); expect(filterByAreas(undefined, ['MLC'])).toEqual([]); });
  test('un ambito tiene solo le sue risorse; più ambiti sono «oppure»; «Senza ambito» prende chi non ha ambito', () => {
    expect(filterByAreas(months[0].rows, ['MLC']).map(x => x.name)).toEqual(['Anna', 'Gino']); expect(filterByAreas(months[0].rows, ['MLC', 'Governance']).map(x => x.name)).toEqual(['Anna', 'Luca', 'Gino']); expect(filterByAreas(months[0].rows, [NO_AREA]).map(x => x.name)).toEqual(['Zeno']); expect(filterByAreas(months[0].rows, ['Inesistente'])).toEqual([]);
  });
  test('il filtro non confonde ambiti con nomi simili («PM» non prende «PMO»)', () => { const rows = [r(1, 'a', 'PM'), r(2, 'b', 'PMO'), r(3, 'c', 'Test e PM')]; expect(filterByAreas(rows, ['PM']).map(x => x.name)).toEqual(['a']); });
  test('i mesi filtrati tengono tutto il resto del mese e non modificano l\'originale', () => {
    const copy = JSON.stringify(months); const out = monthsForAreas(months, ['SDA']); expect(out.map(m => m.rows.length)).toEqual([0, 1]); expect(out[1]).toMatchObject({ year: 2026, month: 4 }); expect(JSON.stringify(months)).toBe(copy); expect(monthsForAreas(months, [])).toBe(months);
  });
  test('le scelte che non esistono più nel periodo si lasciano cadere', () => { expect(validAreas(['MLC', 'Morto'], months)).toEqual(['MLC']); expect(validAreas(undefined, months)).toEqual([]); expect(validAreas(['MLC'], [])).toEqual([]); });
});
describe('il quadro dei costi in alto', () => {
  const r = (id, name, ambito) => ({ memberId: id, name, ambito, cells: {}, totals: {} });
  const months = [{ year: 2026, month: 3, rows: [r(1, 'Anna', 'MLC'), r(2, 'Luca', 'SDA')] }, { year: 2026, month: 4, rows: [r(1, 'Anna', 'MLC'), r(2, 'Luca', 'SDA')] }];
  const data = { costs: { rows: [{ memberId: 1, month: '2026-03', days: 10, cost: 1000 }, { memberId: 2, month: '2026-03', days: 5, cost: 600.55 }, { memberId: 1, month: '2026-04', days: 8, cost: 800 }, { memberId: 2, month: '2026-04', days: 2, cost: null }] } };
  test('senza i costi (chi non è Admin) non c\'è alcun quadro', () => { expect(costOverview({}, months)).toBeNull(); expect(costOverview({ costs: null }, months)).toBeNull(); expect(costOverview(null, months)).toBeNull(); });
  test('totale del periodo e un valore per mese, sulle risorse mostrate', () => {
    const o = costOverview(data, months); expect(o.cost).toBe(2400.55); expect(o.days).toBe(25); expect(o.withoutCor).toBe(1); expect(o.people).toBe(2); expect(o.perMonth.map(m => [m.key, m.cost, m.days])).toEqual([['2026-03', 1600.55, 15], ['2026-04', 800, 10]]);
  });
  test('con gli ambiti scelti il totale conta solo quelle risorse', () => { const o = costOverview(data, monthsForAreas(months, ['MLC'])); expect(o.cost).toBe(1800); expect(o.days).toBe(18); expect(o.people).toBe(1); expect(o.withoutCor).toBe(0); expect(costOverview(data, monthsForAreas(months, ['SDA'])).cost).toBe(600.55); });
  test('un ambito senza nessuna risorsa dà zero, senza errori', () => { const o = costOverview(data, monthsForAreas(months, ['Inesistente'])); expect(o.cost).toBe(0); expect(o.days).toBe(0); expect(o.people).toBe(0); expect(costOverview(data, []).cost).toBe(0); });
  test('arrotonda ai centesimi', () => { const d = { costs: { rows: [{ memberId: 1, month: '2026-03', days: 1, cost: 0.1 }, { memberId: 2, month: '2026-03', days: 1, cost: 0.2 }] } }; expect(costOverview(d, [months[0]]).cost).toBe(0.3); });
  test('il totale del periodo è la somma dei mesi anche con tanti decimali (niente errori di virgola mobile)', () => {
    const months = Array.from({ length: 6 }, (_, i) => ({ year: 2026, month: i + 1, rows: [r(1, 'Anna', 'MLC')] })); const amounts = [1380.75, 4200.33, 999.99, 6408.54, 8782.44, 7097.52];
    const d = { costs: { rows: amounts.map((cost, i) => ({ memberId: 1, month: `2026-0${i + 1}`, days: 3.3, cost })) } };
    const raw = amounts.reduce((n, x) => n + x, 0); expect(raw).not.toBe(Math.round(raw * 100) / 100);          // la somma «grezza» ha un errore di virgola mobile
    const o = costOverview(d, months); expect(o.cost).toBe(28869.57); expect(String(o.cost)).toBe('28869.57'); expect(o.days).toBe(19.8);
  });
});

// ============ ridisegno: ricerca per nome, riquadri riassuntivi, «Oggi», totali di gruppo ============
import { normalizeText, nameMatches, filterByName, monthsForName, periodKpis, todayStatus, groupTotals } from './absenceModel';
const KINDS = [{ code: 'X', label: 'Giorno intero', group: 'ferie', color: '92D050' }, { code: 'M', label: 'Mattina', group: 'ferie', color: 'C6E0B4' }, { code: 'RF', label: 'Recupero ferie', group: 'recupero', color: 'FFD966' }, { code: 'L', label: 'Lavoro', group: 'lavoro', color: '5B9BD5' }];
const tot = (o = {}) => ({ ferie: 0, recuperi: 0, patrono: 0, assenze: 0, workingDays: 22, available: 22, worked: 0, ...o });
const mkMonth = (cells = {}, extra = {}) => ({ year: 2026, month: 3, label: 'Marzo 2026', workingDays: 22, days: Array.from({ length: 31 }, (_, i) => { const d = new Date(2026, 2, i + 1).getDay(); return { day: i + 1, weekday: 'x', weekend: d === 0 || d === 6, holiday: i + 1 === 25 ? 'Festa locale' : null }; }),
  rows: [{ memberId: 1, name: 'Anna Rossi', ambito: 'PM', cells: cells[1] || {}, totals: tot({ ferie: 2, assenze: 2, available: 20, worked: 5 }) }, { memberId: 2, name: 'Luca Verdi', ambito: 'SDA', cells: cells[2] || {}, totals: tot({ recuperi: 1, assenze: 1, available: 21, worked: 3.5 }) }, { memberId: 3, name: 'Andrea D\u2019Élia', ambito: null, cells: cells[3] || {}, totals: tot() }], ...extra });

describe('ricerca per nome', () => {
  test('senza accenti, senza maiuscole e con le parole in qualsiasi ordine', () => {
    expect(normalizeText('  Andrea D\u2019\u00c9lia ')).toBe('andrea d\u2019elia'); expect(nameMatches('Anna Rossi', 'ROSSI anna')).toBe(true); expect(nameMatches('Andrea D\u2019\u00c9lia', 'elia')).toBe(true); expect(nameMatches('Andrea D\u2019\u00c9lia', 'andrea \u00e9lia')).toBe(true);
  });
  test('tutte le parole devono esserci; una parola che non c\'e\' esclude', () => { expect(nameMatches('Anna Rossi', 'anna verdi')).toBe(false); expect(nameMatches('Anna Rossi', 'ann')).toBe(true); expect(nameMatches('Anna Rossi', 'zzz')).toBe(false); });
  test('un termine vuoto o di soli spazi non filtra niente e restituisce le stesse righe', () => { const rows = mkMonth().rows; expect(filterByName(rows, '')).toBe(rows); expect(filterByName(rows, '   ')).toBe(rows); expect(filterByName(null, 'a')).toEqual([]); });
  test('non cerca nell\'ambito, solo nel nome', () => { expect(filterByName(mkMonth().rows, 'PM')).toEqual([]); expect(filterByName(mkMonth().rows, 'rossi').map(r => r.memberId)).toEqual([1]); });
  test('filtra ogni mese e lascia intatti gli altri dati del mese', () => { const months = [mkMonth(), { ...mkMonth(), month: 4 }]; const out = monthsForName(months, 'luca'); expect(out.map(m => m.rows.map(r => r.name))).toEqual([['Luca Verdi'], ['Luca Verdi']]); expect(out[0].workingDays).toBe(22); expect(monthsForName(months, '')).toBe(months); expect(months[0].rows).toHaveLength(3); });
});

describe('riquadri riassuntivi del periodo', () => {
  test('somma risorse distinte, assenze, disponibili e giorni di lavoro su tutti i mesi', () => {
    const k = periodKpis([mkMonth(), { ...mkMonth(), month: 4, workingDays: 21 }]); expect(k).toEqual({ people: 3, assenze: 6, available: 126, worked: 17, workingDays: 43 });
  });
  test('una risorsa presente in piu\' mesi conta una volta sola; senza mesi tutto a zero', () => { expect(periodKpis([mkMonth(), mkMonth()]).people).toBe(3); expect(periodKpis([])).toEqual({ people: 0, assenze: 0, available: 0, worked: 0, workingDays: 0 }); expect(periodKpis(undefined).people).toBe(0); });
  test('arrotonda i mezzi giorni senza errori di virgola mobile', () => { const m = mkMonth(); m.rows[0].totals.assenze = 0.1; m.rows[1].totals.assenze = 0.2; expect(periodKpis([m]).assenze).toBe(0.3); });
  test('segue le righe che gli si danno: con una ricerca i totali sono solo di chi si vede', () => { expect(periodKpis(monthsForName([mkMonth()], 'rossi'))).toMatchObject({ people: 1, assenze: 2, worked: 5 }); });
});

describe('«Oggi»', () => {
  const at = (d, h = 10) => new Date(2026, 2, d, h);
  test('un giorno lavorativo: chi e\' assente, chi lavora, chi non ha niente scritto, ognuno con il suo tipo', () => {
    const month = mkMonth({ 1: { 11: 'X' }, 2: { 11: 'L' } }); const s = todayStatus([month], KINDS, at(11));
    expect(s.state).toBe('ok'); expect(s.absent).toEqual([{ memberId: 1, name: 'Anna Rossi', code: 'X', label: 'Giorno intero', color: '92D050' }]); expect(s.working.map(w => [w.name, w.code])).toEqual([['Luca Verdi', 'L']]); expect(s.free.map(f => f.name)).toEqual(['Andrea D\u2019\u00c9lia']);
  });
  test('recuperi e mezze giornate sono assenze; il lavoro mezzo giorno e\' lavoro', () => {
    const s = todayStatus([mkMonth({ 1: { 11: 'RF' }, 2: { 11: 'M' } })], KINDS, at(11)); expect(s.absent.map(a => a.code).sort()).toEqual(['M', 'RF']); expect(s.working).toEqual([]);
  });
  test('ordina i nomi in italiano', () => { const m = mkMonth({ 1: { 11: 'X' }, 2: { 11: 'X' }, 3: { 11: 'X' } }); expect(todayStatus([m], KINDS, at(11)).absent.map(a => a.name)).toEqual(['Andrea D\u2019\u00c9lia', 'Anna Rossi', 'Luca Verdi']); });
  test('sabato e domenica: giorno non lavorativo, nessun elenco', () => { const s = todayStatus([mkMonth()], KINDS, at(14)); expect(s).toMatchObject({ state: 'off', weekend: true, holiday: null }); expect(s.absent).toBeUndefined(); expect(todayStatus([mkMonth()], KINDS, at(15)).state).toBe('off'); });
  test('una festivita\' dice quale', () => { expect(todayStatus([mkMonth()], KINDS, at(25))).toMatchObject({ state: 'off', holiday: 'Festa locale' }); });
  test('oggi fuori dal periodo guardato: lo dice, senza inventare nulla', () => { expect(todayStatus([mkMonth()], KINDS, new Date(2026, 3, 2)).state).toBe('out'); expect(todayStatus([], KINDS, at(11)).state).toBe('out'); expect(todayStatus(undefined, KINDS, at(11)).state).toBe('out'); });
  test('un tipo sconosciuto non rompe niente: la risorsa risulta senza indicazione', () => { const s = todayStatus([mkMonth({ 1: { 11: 'ZZ' } })], KINDS, at(11)); expect(s.free.map(f => f.name)).toContain('Anna Rossi'); });
  test('segue le risorse che gli si danno (filtri e ricerca)', () => { const s = todayStatus(monthsForName([mkMonth({ 1: { 11: 'X' } })], 'rossi'), KINDS, at(11)); expect(s.absent).toHaveLength(1); expect(s.free).toEqual([]); });
});

describe('totale di un gruppo (ambito)', () => {
  test('somma le colonne della griglia, con i mezzi giorni arrotondati bene', () => {
    const rows = [{ totals: tot({ ferie: 0.5, recuperi: 1, patrono: 0, available: 20.5, worked: 2 }) }, { totals: tot({ ferie: 1.1, recuperi: 0, patrono: 1, available: 19.4, worked: 0.5 }) }];
    expect(groupTotals(rows)).toEqual({ people: 2, ferie: 1.6, recuperi: 1, patrono: 1, available: 39.9, worked: 2.5 });
  });
  test('i mezzi giorni non lasciano code di virgola mobile (0,1 + 0,2 = 0,3)', () => { const r = groupTotals([{ totals: tot({ ferie: 0.1, available: 0.1 }) }, { totals: tot({ ferie: 0.2, available: 0.2 }) }]); expect(r.ferie).toBe(0.3); expect(r.available).toBe(0.3); });
  test('un gruppo vuoto vale zero', () => { expect(groupTotals([])).toEqual({ people: 0, ferie: 0, recuperi: 0, patrono: 0, available: 0, worked: 0 }); expect(groupTotals(undefined).people).toBe(0); });
});
