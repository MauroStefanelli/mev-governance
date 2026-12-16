import { monthCost, monthLabel, effortsOf, summarizeYear, yearsOf } from './effortModel';

const members = [{ id: 1, risorsa: 'Rossi Anna', cor: 600 }, { id: 2, risorsa: 'Verdi Luca', cor: 920.5 }, { id: 3, risorsa: 'Senza Cor', cor: null }, { id: 4, risorsa: 'Nessuna giornata', cor: 100 }];
const efforts = [
  { memberId: 1, month: '2026-03', days: 7 }, { memberId: 1, month: '2026-04', days: 10.5 }, { memberId: 1, month: '2027-01', days: 3 },
  { memberId: 2, month: '2026-03', days: 1.5 }, { memberId: 3, month: '2026-03', days: 5 }, { memberId: 99, month: '2026-03', days: 20 },
];

describe('costo di un mese', () => {
  test('è giornate x COR, arrotondato ai centesimi', () => { expect(monthCost(7, 600)).toBe(4200); expect(monthCost(1.5, 920.5)).toBe(1380.75); expect(monthCost(3, 601.358946150928)).toBe(1804.08); });
  test('senza COR (vuoto, zero, testo) il costo non c\'è: non si inventa zero', () => { expect(monthCost(5, null)).toBeNull(); expect(monthCost(5, 0)).toBeNull(); expect(monthCost(5, undefined)).toBeNull(); expect(monthCost(5, 'x')).toBeNull(); expect(monthCost('x', 100)).toBeNull(); });
  test('zero giornate costa zero', () => { expect(monthCost(0, 600)).toBe(0); });
});
describe('etichette e anni', () => {
  test('mese in italiano', () => { expect(monthLabel('2026-03')).toBe('mar 2026'); expect(monthLabel('2027-12')).toBe('dic 2027'); });
  test('gli anni con dati, in ordine e senza ripetizioni; ignora i mesi malformati', () => { expect(yearsOf(efforts)).toEqual(['2026', '2027']); expect(yearsOf([{ month: 'boh' }, { month: '2025-01' }])).toEqual(['2025']); expect(yearsOf(undefined)).toEqual([]); });
  test('le giornate di una risorsa', () => { expect(effortsOf(efforts, 1)).toEqual({ '2026-03': 7, '2026-04': 10.5, '2027-01': 3 }); expect(effortsOf(efforts, 4)).toEqual({}); expect(effortsOf(null, 1)).toEqual({}); });
});
describe('riepilogo di un anno', () => {
  const y = summarizeYear(members, efforts, '2026');
  test('una riga per risorsa che ha giornate in quell\'anno, nell\'ordine dato; chi non ne ha non c\'è', () => { expect(y.rows.map(r => r.member.risorsa)).toEqual(['Rossi Anna', 'Verdi Luca', 'Senza Cor']); });
  test('giornate e costo per mese e totali per riga', () => {
    const anna = y.rows[0]; expect(anna.days).toEqual({ '2026-03': 7, '2026-04': 10.5 }); expect(anna.cost).toEqual({ '2026-03': 4200, '2026-04': 6300 }); expect(anna.sumDays).toBe(17.5); expect(anna.sumCost).toBe(10500);
  });
  test('i mesi di un altro anno non entrano', () => { expect(y.rows[0].days['2027-01']).toBeUndefined(); expect(summarizeYear(members, efforts, '2027').rows.map(r => r.sumDays)).toEqual([3]); });
  test('i totali del mese sommano solo le risorse mostrate (le altre, anche con giornate, no)', () => { expect(y.totals.days['2026-03']).toBe(13.5); expect(y.totals.cost['2026-03']).toBe(4200 + 1380.75); expect(y.totals.allDays).toBe(7 + 10.5 + 1.5 + 5); });
  test('una risorsa senza COR conta nelle giornate ma non nel costo, e si segnala', () => { const senza = y.rows[2]; expect(senza.sumDays).toBe(5); expect(senza.sumCost).toBe(0); expect(senza.cost).toEqual({}); expect(y.withoutCor).toBe(1); });
  test('le giornate di una risorsa che non è tra quelle mostrate (filtrata) non compaiono', () => { expect(summarizeYear([members[1]], efforts, '2026').rows).toHaveLength(1); expect(summarizeYear([], efforts, '2026').rows).toEqual([]); });
  test('ha sempre i 12 mesi dell\'anno', () => { expect(y.months).toHaveLength(12); expect(y.months[0]).toBe('2026-01'); expect(y.months[11]).toBe('2026-12'); });
  test('senza dati non si rompe', () => { expect(summarizeYear(members, [], '2026').rows).toEqual([]); expect(summarizeYear(undefined, undefined, '2026').totals.allDays).toBe(0); });
});

describe('il costo della scheda è lo stesso che calcola il server (giornate x COR, due decimali)', () => {
  test.each([[3, 601.358946150928, 1804.08], [3.5, 700, 2450], [5, 500, 2500], [0.5, 451.1, 225.55], [22.5, 653.26, 14698.35], [1, 0.005, 0.01], [0.5, 3.01, 1.51], [2.5, 0.01, 0.03]])('%s gg x %s = %s', (daysWorked, cor, expected) => { expect(monthCost(daysWorked, cor)).toBe(expected); });
  test('senza COR niente costo, con le giornate che restano', () => { expect(monthCost(3.5, null)).toBeNull(); expect(monthCost(3.5, 0)).toBeNull(); });
});
