import { releaseParts, sameRelease, findReleaseSheet } from './reportReleaseMatch';

describe('la stessa release scritta in modi diversi', () => {
  test.each([
    ['R.27.01', 'R.27_01'], ['R.27_01', 'R.27.01'], ['R.27.01', 'r.27.01'], ['R.27.01', 'R 27 01'], ['R.27.01', 'R-27-01'], ['R.27.01', ' R.27.01 '], ['R.27.01', 'R.27 _01'], ['R.27.01', 'R__27..01'],
    ['R.26.03_EXTRA', 'R.26.03 EXTRA'], ['R.26.03_EXTRA', 'r_26_03_extra'], ['R.26.03_EXTRA', 'R.26.03-EXTRA'], ['R.27.01', 'R.27–01'],
  ])('%s = %s', (a, b) => { expect(sameRelease(a, b)).toBe(true); expect(sameRelease(b, a)).toBe(true); });
  test.each([
    ['R.27.01', 'R.27.10'], ['R.27.01', 'R.27.1'], ['R.27.01', 'R.27.001'], ['R.27.01', 'R.28.01'], ['R.27.01', 'R.26.01'], ['R.27.01', 'R.27.01_EXTRA'], ['R.27.01_EXTRA', 'R.27.01'], ['R.27.01', 'R.27'], ['R.27.01', 'R.01.27'],
    ['R.27.01', 'R2701'], ['R.27.01', 'R.27.0'], ['R.27.01', 'X.27.01'], ['R.27.01_EXTRA', 'R.27.01_STRA'],
  ])('%s ≠ %s (release diverse restano diverse)', (a, b) => { expect(sameRelease(a, b)).toBe(false); expect(sameRelease(b, a)).toBe(false); });
  test('un nome vuoto o mancante non è uguale a niente, nemmeno a se stesso', () => { expect(sameRelease('', '')).toBe(false); expect(sameRelease(null, undefined)).toBe(false); expect(sameRelease('  ', 'R.27.01')).toBe(false); expect(sameRelease('R.27.01', '')).toBe(false); expect(sameRelease('___', '...')).toBe(false); });
  test('i pezzi sono quelli attesi', () => { expect(releaseParts('R.27_01')).toEqual(['r', '27', '01']); expect(releaseParts(' R-26.03 EXTRA ')).toEqual(['r', '26', '03', 'extra']); expect(releaseParts(null)).toEqual([]); });
  test('le lettere accentate o a larghezza piena non fanno differenza di maiuscole', () => { expect(sameRelease('R.27.01', 'Ｒ．27．01')).toBe(true); });
});

describe('il foglio del file che corrisponde alla release scelta', () => {
  test('il nome identico vince su tutto (anche con maiuscole e spazi diversi)', () => {
    expect(findReleaseSheet(['R.27_01', 'R.27.01'], 'R.27.01')).toEqual({ sheet: 'R.27.01', how: 'identico' }); expect(findReleaseSheet([' r.27.01 '], 'R.27.01')).toEqual({ sheet: ' r.27.01 ', how: 'identico' });
  });
  test('il caso richiesto: l\'app ha R.27.01 e nel file il foglio è R.27_01', () => { expect(findReleaseSheet(['Copertina', 'R.27_01', 'R.26_05'], 'R.27.01')).toEqual({ sheet: 'R.27_01', how: 'equivalente' }); });
  test('e al contrario: l\'app ha R.27_01 e nel file il foglio è R.27.01', () => { expect(findReleaseSheet(['R.27.01'], 'R.27_01')).toEqual({ sheet: 'R.27.01', how: 'equivalente' }); });
  test('con più fogli simili sceglie quello giusto, non il primo che somiglia', () => { expect(findReleaseSheet(['R.27_10', 'R.27_1', 'R.27_01_EXTRA', 'R.27_01'], 'R.27.01')).toEqual({ sheet: 'R.27_01', how: 'equivalente' }); });
  test('una release con suffisso non viene scambiata per quella senza, e viceversa', () => { expect(findReleaseSheet(['R.27.01_EXTRA'], 'R.27.01')).toEqual({ sheet: 'R.27.01_EXTRA', how: 'contenuto' }); expect(findReleaseSheet(['R.27.01'], 'R.27.01_EXTRA')).toBeNull(); });
  test('se ci sono sia R.27.01 sia R.27.01_EXTRA e si chiede R.27.01 si prende quello giusto', () => { expect(findReleaseSheet(['R.27.01_EXTRA', 'R.27_01'], 'R.27.01')).toEqual({ sheet: 'R.27_01', how: 'equivalente' }); });
  test('un nome che contiene la release (come prima) si trova ancora: «Report R.27_01»', () => { expect(findReleaseSheet(['Report R.27_01 aggiornato'], 'R.27.01')).toEqual({ sheet: 'Report R.27_01 aggiornato', how: 'contenuto' }); expect(findReleaseSheet(['Avanzamento R.27.01'], 'R.27.01')).toEqual({ sheet: 'Avanzamento R.27.01', how: 'contenuto' }); });
  test('una release diversa non si trova, nemmeno se i numeri sono contenuti in altri', () => {
    expect(findReleaseSheet(['R.27.10'], 'R.27.01')).toBeNull(); expect(findReleaseSheet(['R.27.011'], 'R.27.01')).toBeNull(); expect(findReleaseSheet(['R.127.01'], 'R.27.01')).toBeNull(); expect(findReleaseSheet(['R.28_01'], 'R.27.01')).toBeNull();
  });
  test('senza release, senza fogli o con fogli vuoti non trova nulla e non si rompe', () => { expect(findReleaseSheet(['R.27.01'], '')).toBeNull(); expect(findReleaseSheet([], 'R.27.01')).toBeNull(); expect(findReleaseSheet(undefined, 'R.27.01')).toBeNull(); expect(findReleaseSheet(['', '  '], 'R.27.01')).toBeNull(); expect(findReleaseSheet(['R.27.01'], null)).toBeNull(); });
  test('«Tutte le release» (il nome che la pagina usa per la vista completa) non trova un foglio che non c\'è', () => { expect(findReleaseSheet(['R.27_01'], 'Tutte le release')).toBeNull(); });
});
