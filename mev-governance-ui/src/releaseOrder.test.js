import { releaseKey, compareReleaseNames, sortReleaseRecords } from './releaseOrder';

const order = names => [...names].sort(compareReleaseNames);
const rec = (title, extra = {}) => ({ id: title, title, ...extra });

describe('chiave di una release', () => {
  test('i numeri sono numeri, il resto e\' testo senza simboli', () => { expect(releaseKey('R.27_01')).toEqual(['r', 27, 1]); expect(releaseKey('R 27.01')).toEqual(['r', 27, 1]); expect(releaseKey('r27-01')).toEqual(['r', 27, 1]); expect(releaseKey('  R.27.01  ')).toEqual(['r', 27, 1]); });
  test('maiuscole e accenti non contano', () => { expect(releaseKey('Rilascio È 3')).toEqual(releaseKey('rilascio e 3')); });
  test('valori mancanti o vuoti non rompono niente', () => { expect(releaseKey(null)).toEqual([]); expect(releaseKey(undefined)).toEqual([]); expect(releaseKey('')).toEqual([]); expect(releaseKey('---')).toEqual([]); });
});

describe('ordine delle release (per nome, crescente)', () => {
  test('per anno e numero: R.27.01, R.27.02, R.28.01', () => { expect(order(['R.28.01', 'R.27.02', 'R.27.01'])).toEqual(['R.27.01', 'R.27.02', 'R.28.01']); });
  test('i numeri si confrontano come numeri: R.9 prima di R.10 e R.2 prima di R.11', () => { expect(order(['R.10', 'R.9', 'R.11', 'R.2'])).toEqual(['R.2', 'R.9', 'R.10', 'R.11']); expect(order(['R.27.10', 'R.27.2', 'R.27.1'])).toEqual(['R.27.1', 'R.27.2', 'R.27.10']); });
  test('il separatore e le maiuscole non cambiano l\'ordine', () => { expect(order(['R.27_02', 'r 27.01', 'R-26.12'])).toEqual(['R-26.12', 'r 27.01', 'R.27_02']); });
  test('una release piu\' corta viene prima di quella che la continua: R.27 prima di R.27.01', () => { expect(order(['R.27.01', 'R.27'])).toEqual(['R.27', 'R.27.01']); });
  test('senza nessun numero in fondo, in ordine alfabetico', () => { expect(order(['Hotfix', 'R.27.01', 'Alfa', 'R.26.01'])).toEqual(['R.26.01', 'R.27.01', 'Alfa', 'Hotfix']); });
  test('prefissi diversi: si ordina prima il testo e poi i numeri', () => { expect(order(['S.1.01', 'R.9.01', 'R.1.02'])).toEqual(['R.1.02', 'R.9.01', 'S.1.01']); });
  test('nomi uguali (anche scritti diversamente) restano uguali', () => { expect(compareReleaseNames('R.27.01', 'R.27_01')).toBe(0); expect(compareReleaseNames('R.27.01', 'r 27 01')).toBe(0); });
  test('relazione coerente: se a<b allora b>a', () => { const names = ['R.27.01', 'R.27.02', 'R.9', 'Hotfix', 'R.27']; names.forEach(a => names.forEach(b => expect(Math.sign(compareReleaseNames(a, b)) + 0).toBe(-Math.sign(compareReleaseNames(b, a)) + 0))); });
  test('valori mancanti non rompono l\'ordine: in fondo, senza spostarsi tra loro', () => { expect(sortReleaseRecords([{ id: 'x' }, rec('R.1'), { id: 'y', title: null }, rec('R.0')]).map(r => r.id)).toEqual(['R.0', 'R.1', 'x', 'y']); expect(compareReleaseNames(undefined, null)).toBe(0); });
});

describe('record della pianificazione', () => {
  test('ordina per titolo di release, ignorando l\'ordine salvato (sort_order) nel payload', () => {
    const list = [rec('R.28.01', { payload: { sort_order: 0 } }), rec('R.27.01', { payload: { sort_order: 5 } }), rec('R.27.02', { payload: { sort_order: 1 } })];
    expect(sortReleaseRecords(list).map(r => r.title)).toEqual(['R.27.01', 'R.27.02', 'R.28.01']);
  });
  test('non modifica l\'elenco ricevuto', () => { const list = ['R.5', 'R.3', 'R.9', 'R.1', 'R.7', 'R.2'].map(t => rec(t)); const copy = list.map(r => r.title); const out = sortReleaseRecords(list); expect(list.map(r => r.title)).toEqual(copy); expect(out).not.toBe(list); expect(out.map(r => r.title)).toEqual(['R.1', 'R.2', 'R.3', 'R.5', 'R.7', 'R.9']); });
  test('a parita\' di nome mantiene l\'ordine di arrivo (ordinamento stabile)', () => { const a = rec('R.1', { id: 'a' }); const b = rec('R.1', { id: 'b' }); const c = rec('R.1', { id: 'c' }); expect(sortReleaseRecords([b, c, a]).map(r => r.id)).toEqual(['b', 'c', 'a']); });
  test('elenco vuoto o assente', () => { expect(sortReleaseRecords([])).toEqual([]); expect(sortReleaseRecords(null)).toEqual([]); expect(sortReleaseRecords(undefined)).toEqual([]); });
  test('un record senza titolo va in fondo e non rompe', () => { expect(sortReleaseRecords([{ id: 1 }, rec('R.1')]).map(r => r.id)).toEqual(['R.1', 1]); });
});
