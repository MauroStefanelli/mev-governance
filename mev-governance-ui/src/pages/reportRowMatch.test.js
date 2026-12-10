import { buildIndex, resolveRow, systemKey } from './reportRowMatch';

// I casi VERI del file MEV: HandlingFees Dogana, GoTo 143247 su quattro sistemi.
const mev = [
  { id: 12, excelId: 12, goTo: '143247', applicativo: 'SP1', descrizione: 'HandlingFees Dogana' }, { id: 54, excelId: 54, goTo: '143247', applicativo: 'ILP', descrizione: 'HandlingFees Dogana' },
  { id: 55, excelId: 55, goTo: '143247', applicativo: 'SORTING CONTROLLER', descrizione: 'HandlingFees Dogana' }, { id: 56, excelId: 56, goTo: '143247', applicativo: 'IPER_IPERSUITE', descrizione: 'HandlingFees Dogana' },
  { id: 68, excelId: 68, goTo: '143247', applicativo: 'Collaudo', descrizione: 'Collaudo' },
  { id: 9, excelId: 9, goTo: '141761', applicativo: 'IPER_IPERSUITE', descrizione: 'CR su Dazi USA' }, { id: 33, excelId: 33, goTo: '141761', applicativo: 'BEP', descrizione: 'Dazi US' },
  { id: 34, excelId: 34, goTo: '141761', applicativo: 'SAP EM / Mediation', descrizione: 'Dazi US' },
  { id: 100, excelId: 100, goTo: '145480', applicativo: 'NPSO', descrizione: 'Add-on collaudo' },
  { id: 1, excelId: 1, goTo: '137341', applicativo: 'WIPI', descrizione: 'Elaborazione REVERSE ITZ PLUS_rev' }, { id: 2, excelId: 2, goTo: '137341', applicativo: 'WIPI', descrizione: 'Elaborazione REVERSE ITZ PLUS - file del' },
  { id: 8, excelId: 8, goTo: 'TBD', applicativo: 'SEGUIMI', descrizione: 'Patch Portali Seguimi Post OAM' }, { id: 11, excelId: 11, goTo: 'TBD', applicativo: 'BEP', descrizione: 'Interventi Vari' }, { id: 27, excelId: 27, goTo: 'TBD', applicativo: 'BEP', descrizione: 'Migrazione a github x BEP' },
];
const index = buildIndex(mev); const resolve = (row, used) => resolveRow(index, row, used);

describe('lo stesso GoTo su Sistemi diversi: ogni riga del file va alla SUA MEV', () => {
  test.each([['SP1', '12'], ['ILP', '54'], ['SORTING CONTROLLER', '55'], ['IPER_IPERSUITE', '56']])('GoTo 143247, sistema %s -> MEV %s', (system, id) => {
    expect(resolve({ goTo: '143247', system })).toEqual({ id, method: 'goto+sistema' });
  });
  test('il sistema scritto in modo un po\' diverso è riconosciuto lo stesso: maiuscole, punteggiatura, trattino basso', () => {
    expect(resolve({ goTo: '143247', system: 'iper/ipersuite' })).toMatchObject({ id: '56' }); expect(resolve({ goTo: '143247', system: 'Iper Ipersuite' })).toMatchObject({ id: '56' }); expect(resolve({ goTo: '143247', system: ' sorting  controller ' })).toMatchObject({ id: '55' });
    expect(resolve({ goTo: '141761', system: 'SAP EM / Mediation' })).toMatchObject({ id: '34' }); expect(resolve({ goTo: '141761', system: 'SAP EM Mediation' })).toMatchObject({ id: '34' });
  });
  test('il GoTo scritto con spazi o minuscole si trova lo stesso', () => { expect(resolve({ goTo: ' 143247 ', system: 'ILP' })).toMatchObject({ id: '54' }); expect(resolve({ goTo: 'tbd', system: 'SEGUIMI' })).toMatchObject({ id: '8' }); });
  test('senza il sistema ma con il titolo giusto: si decide col titolo, quando distingue', () => { expect(resolve({ goTo: '141761', title: 'CR su Dazi USA' })).toEqual({ id: '9', method: 'goto+titolo' }); });
  test('GoTo ripetuto, nessun sistema e titolo uguale per tutti: NON si sceglie a caso, la riga è ambigua e dice quali MEV sono in gioco', () => {
    const result = resolve({ goTo: '143247', title: 'HandlingFees Dogana' }); expect(result.ambiguous.sort()).toEqual(['12', '54', '55', '56', '68'].sort()); expect(result.reason).toBe('manca-sistema');
  });
  test('GoTo ripetuto e nessun altro dato: ambigua, mai la prima o l\'ultima a caso', () => { expect(resolve({ goTo: '143247' }).ambiguous).toHaveLength(5); expect(resolve({ goTo: '143247' })).not.toHaveProperty('id'); });
  test('GoTo ripetuto con un sistema che non c\'è tra le sue MEV: ambigua con il motivo giusto, non assegnata a un sistema "vicino"', () => { const result = resolve({ goTo: '143247', system: 'SAP LES' }); expect(result.ambiguous).toBeTruthy(); expect(result.reason).toBe('sistema-non-trovato'); });
  test('il GoTo «TBD» (21 righe sul tuo file) si decide col sistema, e se lo stesso sistema ha più TBD col titolo', () => {
    expect(resolve({ goTo: 'TBD', system: 'SEGUIMI' })).toMatchObject({ id: '8' });
    expect(resolve({ goTo: 'TBD', system: 'BEP', title: 'Interventi Vari' })).toEqual({ id: '11', method: 'goto+titolo' }); expect(resolve({ goTo: 'TBD', system: 'BEP', title: 'Migrazione a github x BEP' })).toEqual({ id: '27', method: 'goto+titolo' });
  });
  test('TBD su BEP senza titolo: due MEV (11 e 27) hanno lo stesso GoTo e lo stesso sistema: le righe del file vanno IN ORDINE alle MEV libere, una per riga e mai la stessa due volte', () => {
    const used = new Set(); const first = resolve({ goTo: 'TBD', system: 'BEP' }, used); used.add(first.id); const second = resolve({ goTo: 'TBD', system: 'BEP' }, used); used.add(second.id);
    expect([first.id, second.id]).toEqual(['11', '27']); expect(first.method).toBe('goto+sistema-in-ordine'); const third = resolve({ goTo: 'TBD', system: 'BEP' }, used); expect(third.id).toBeUndefined(); expect(third.ambiguous).toBeTruthy();
  });
  test('un sistema che non combacia non si indovina nemmeno se resta una sola MEV libera', () => { expect(resolve({ goTo: 'TBD', system: 'ZZZ' }, new Set(['8', '11'])).ambiguous).toBeTruthy(); expect(resolve({ goTo: 'TBD', system: 'ZZZ' }, new Set(['8', '11']))).not.toHaveProperty('id'); });
  test('senza sistema né titolo, se resta una sola MEV libera è quella; con più libere è ambigua', () => { expect(resolve({ goTo: 'TBD' }, new Set(['8', '11']))).toEqual({ id: '27', method: 'goto-ultimo-libero' }); expect(resolve({ goTo: 'TBD' }, new Set(['8'])).ambiguous).toBeTruthy(); });
  test('il GoTo in minuscolo si trova anche quando è l\'unico dato (una sola MEV lo ha)', () => { expect(resolve({ goTo: '145480' })).toMatchObject({ id: '100' }); expect(resolve({ goTo: 'tbd', system: 'BEP', title: 'Interventi Vari' })).toMatchObject({ id: '11' }); const odd = buildIndex([{ id: 5, goTo: 'abc-1', applicativo: 'X', descrizione: 'x' }]); expect(resolveRow(odd, { goTo: 'ABC-1' })).toMatchObject({ id: '5' }); expect(resolveRow(odd, { goTo: 'abc-1' })).toMatchObject({ id: '5' }); });
  test('un titolo ripetuto senza GoTo: con il sistema giusto una sola MEV, con un sistema che non distingue è ambigua', () => { expect(resolve({ title: 'Dazi US', system: 'BEP' })).toMatchObject({ id: '33', method: 'titolo+sistema' }); expect(resolve({ title: 'Dazi US' }).ambiguous.sort()).toEqual(['33', '34']); expect(resolve({ title: 'Dazi US' }).reason).toBe('titolo-ripetuto'); expect(resolve({ title: 'Dazi US', system: 'ZZZ' }).ambiguous).toBeTruthy(); });
  test('stesso GoTo, stesso sistema e titoli diversi: lo decide il titolo', () => { expect(resolve({ goTo: '137341', system: 'WIPI', title: 'Elaborazione REVERSE ITZ PLUS_rev' })).toMatchObject({ id: '1' }); expect(resolve({ goTo: '137341', system: 'WIPI', title: 'Elaborazione REVERSE ITZ PLUS - file del' })).toMatchObject({ id: '2' }); });
});

describe('quando il GoTo è unico non cambia niente rispetto a prima', () => {
  test('GoTo di una sola MEV -> quella, con o senza sistema (anche sbagliato: il GoTo è decisivo)', () => { expect(resolve({ goTo: '145480' })).toEqual({ id: '100', method: 'goto' }); expect(resolve({ goTo: '145480', system: 'ILP' })).toEqual({ id: '100', method: 'goto' }); });
  test('ID_MEV vince su tutto, anche su GoTo e sistema scritti diversamente', () => { expect(resolve({ idMev: '55', goTo: '143247', system: 'ILP' })).toEqual({ id: '55', method: 'id_mev' }); expect(resolve({ idMev: '18.0', goTo: 'x' })).toBeNull(); expect(resolve({ idMev: '12.0' })).toMatchObject({ id: '12', method: 'id_mev' }); });
  test('senza GoTo si trova col titolo, esatto o contenuto (minimo 10 caratteri), come prima', () => {
    expect(resolve({ title: 'Add-on collaudo' })).toEqual({ id: '100', method: 'titolo-esatto' }); expect(resolve({ title: 'Add-on collaudo NPSO versione 2' })).toEqual({ id: '100', method: 'titolo-parziale' }); expect(resolve({ title: 'Collaudo' })).toMatchObject({ id: '68' });
  });
  test('un titolo ripetuto su più MEV si decide col sistema, altrimenti è ambiguo', () => {
    expect(resolve({ title: 'HandlingFees Dogana', system: 'ILP' })).toEqual({ id: '54', method: 'titolo+sistema' }); expect(resolve({ title: 'HandlingFees Dogana' }).ambiguous).toHaveLength(4); expect(resolve({ title: 'HandlingFees Dogana' }).reason).toBe('titolo-ripetuto');
  });
  test('solo il sistema: se ha una sola MEV è quella, altrimenti nulla (come prima)', () => { expect(resolve({ system: 'NPSO' })).toEqual({ id: '100', method: 'sistemi-unico' }); expect(resolve({ system: 'BEP' })).toBeNull(); });
  test('una riga che non somiglia a niente non si abbina', () => { expect(resolve({ goTo: '999999', title: 'Qualcosa di inesistente', system: 'ZZZ' })).toBeNull(); expect(resolve({})).toBeNull(); });
});

describe('più righe del file con lo stesso GoTo: ognuna prende una MEV diversa', () => {
  test('quattro righe 143247 su quattro sistemi -> quattro MEV distinte, nessuna scartata', () => {
    const used = new Set(); const got = ['SP1', 'ILP', 'SORTING CONTROLLER', 'IPER_IPERSUITE'].map(system => { const r = resolve({ goTo: '143247', system }, used); used.add(r.id); return r.id; });
    expect(got).toEqual(['12', '54', '55', '56']);
  });
  test('l\'ordine delle righe nel file non cambia a chi vanno', () => {
    const used = new Set(); const got = ['IPER_IPERSUITE', 'SP1', 'SORTING CONTROLLER', 'ILP'].map(system => { const r = resolve({ goTo: '143247', system }, used); used.add(r.id); return [system, r.id]; });
    expect(Object.fromEntries(got)).toEqual({ SP1: '12', ILP: '54', 'SORTING CONTROLLER': '55', IPER_IPERSUITE: '56' });
  });
  test('quando i sistemi non ci sono e i GoTo sono ripetuti, due righe uguali non finiscono sulla stessa MEV', () => { expect(resolve({ goTo: '141761' }).ambiguous).toHaveLength(3); });
});

describe('dati strani non rompono', () => {
  test('indice vuoto, valori mancanti, GoTo numerico', () => { expect(resolveRow(buildIndex([]), { goTo: '1' })).toBeNull(); expect(resolveRow(buildIndex(undefined), {})).toBeNull(); expect(resolve({ goTo: 143247, system: 'ILP' })).toMatchObject({ id: '54' }); });
  test('MEV senza sistema o senza GoTo non fanno errori', () => { const odd = buildIndex([{ id: 1 }, { id: 2, goTo: 'A' }, { id: 3, goTo: 'A', applicativo: 'X' }]); expect(resolveRow(odd, { goTo: 'A', system: 'X' })).toMatchObject({ id: '3' }); expect(resolveRow(odd, { goTo: 'A' }).ambiguous).toHaveLength(2); });
  test('la chiave del sistema ignora trattini bassi, barre e maiuscole', () => { expect(systemKey('IPER_IPERSUITE')).toBe(systemKey('iper/ipersuite')); expect(systemKey(null)).toBe(''); });
});
