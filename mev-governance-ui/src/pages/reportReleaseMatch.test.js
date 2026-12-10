import { releaseParts, sameRelease, findReleaseSheet, planAllReleases } from './reportReleaseMatch';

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

describe('«Tutte le release»: quali fogli del file sono una release dell\'app', () => {
  const app = ['R.26.03', 'R.26.03_EXTRA', 'R.26.05', 'R.27.01'];
  test('il tuo caso: i fogli scritti con un altro separatore vanno alla release dell\'app', () => {
    const plan = planAllReleases(['R.27_01', 'R.26_05', 'R.26.03', 'R.26.03_EXTRA'], app);
    expect(plan.sheets).toEqual([{ sheet: 'R.27_01', release: 'R.27.01', how: 'equivalente' }, { sheet: 'R.26_05', release: 'R.26.05', how: 'equivalente' }, { sheet: 'R.26.03', release: 'R.26.03', how: 'identico' }, { sheet: 'R.26.03_EXTRA', release: 'R.26.03_EXTRA', how: 'identico' }]); expect(plan.skipped).toEqual([]);
  });
  test('un foglio che l\'app non conosce è saltato ed elencato: suffissi, copertine, riferimenti', () => {
    const plan = planAllReleases(['R 25.01 TEC', 'R 26.07 _SAL', 'R 26.10_SAL_07', 'Release di Business', 'Riferimenti Estate 2026', 'R.27_01'], app);
    expect(plan.skipped).toEqual(['R 25.01 TEC', 'R 26.07 _SAL', 'R 26.10_SAL_07', 'Release di Business', 'Riferimenti Estate 2026']); expect(plan.sheets.map(x => x.sheet)).toEqual(['R.27_01']);
  });
  test('il suffisso conta: R.26.03_EXTRA va a R.26.03_EXTRA e non a R.26.03; un foglio R.26.07_SAL non va a R.26.07', () => {
    expect(planAllReleases(['R.26.03_EXTRA'], ['R.26.03', 'R.26.03_EXTRA']).sheets[0].release).toBe('R.26.03_EXTRA'); expect(planAllReleases(['R.26.03_EXTRA'], ['R.26.03']).sheets).toEqual([]);
    expect(planAllReleases(['R 26.07 _SAL'], ['R.26.07']).sheets).toEqual([]); expect(planAllReleases(['R.26.07'], ['R.26.07_SAL']).sheets).toEqual([]);
  });
  test('un numero più lungo non si scambia per la release: R.26.031 e R.26.3 non sono R.26.03', () => { expect(planAllReleases(['R.26.031', 'R.26.3', 'R.26.030'], ['R.26.03']).sheets).toEqual([]); expect(planAllReleases(['R.26.031', 'R.26.3', 'R.26.030'], ['R.26.03']).skipped).toHaveLength(3); });
  test('se l\'app ha due release equivalenti (R.26.03 e R.26_03) un foglio con il nome esatto va a quella identica', () => {
    const both = ['R.26_03', 'R.26.03']; expect(planAllReleases(['R.26.03'], both).sheets[0]).toEqual({ sheet: 'R.26.03', release: 'R.26.03', how: 'identico' }); expect(planAllReleases(['R.26_03'], both).sheets[0]).toEqual({ sheet: 'R.26_03', release: 'R.26_03', how: 'identico' });
    expect(planAllReleases(['R 26 03'], both).sheets[0].how).toBe('equivalente');
  });
  test('senza release dell\'app, senza fogli o con valori strani non si importa nulla e non si rompe', () => {
    expect(planAllReleases(['R.27_01'], [])).toEqual({ sheets: [], skipped: ['R.27_01'] }); expect(planAllReleases([], app)).toEqual({ sheets: [], skipped: [] }); expect(planAllReleases(undefined, undefined)).toEqual({ sheets: [], skipped: [] });
    expect(planAllReleases(['R.27_01'], ['', '  ', null])).toEqual({ sheets: [], skipped: ['R.27_01'] });
  });
  test('ogni foglio è importato una volta sola, nell\'ordine del file', () => { expect(planAllReleases(['R.27_01', 'R.26_05'], app).sheets.map(x => x.sheet)).toEqual(['R.27_01', 'R.26_05']); });
});
