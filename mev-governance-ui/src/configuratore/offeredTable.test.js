import { COLUMNS, toEditable, toPayload, isDirty, changedCells, priceProblem, tableProblems, gara } from './offeredTable';

const row = (extra = {}) => ({ id: 236, ambito: 'Frontend', nome: 'Realizzazione Single Page Application', descrizioneGara: 'gara', covered: true,
  prezziGara: { REALIZZAZIONE: { Semplice: 1200, Medio: 2800, Complesso: 4800 }, MODIFICA: { Semplice: 280, Medio: 840, Complesso: 1400 } },
  descrizione: 'Driver', descrizioni: { Semplice: 'S', Medio: 'M', Complesso: 'C' },
  prezzi: { REALIZZAZIONE: { Semplice: 600, Medio: 1400, Complesso: 2400 }, MODIFICA: { Semplice: 140, Medio: 420, Complesso: 700 } }, ...extra });

test('the columns are in the order the user asked for, each once', () => {
  expect(COLUMNS.map(c => c.label)).toEqual(['ID', 'Ambito', 'Voce', 'Descrizione Driver', 'Descrizione Semplice', 'Descrizione Medio', 'Descrizione Complesso',
    'Realizzazione Semplice', 'Realizzazione Medio', 'Realizzazione Complesso', 'Modifica Semplice', 'Modifica Medio', 'Modifica Complesso']);
  expect(new Set(COLUMNS.map(c => c.key)).size).toBe(COLUMNS.length);
});
test('ID, Ambito and Voce are read-only; descriptions are text; the six offered prices are amounts', () => {
  expect(COLUMNS.filter(c => c.kind === 'fixed').map(c => c.label)).toEqual(['ID', 'Ambito', 'Voce']);
  expect(COLUMNS.filter(c => c.kind === 'text')).toHaveLength(4);
  expect(COLUMNS.filter(c => c.kind === 'price')).toHaveLength(6);
});
test('a row becomes editable text and comes back as the payload: id, descriptions, prices - never name or ambit', () => {
  const editable = toEditable(row());
  expect(editable.prezzi.REALIZZAZIONE.Medio).toBe('1400');
  expect(editable.descrizioni.Complesso).toBe('C');
  const payload = toPayload([editable])[0];
  expect(Object.keys(payload).sort()).toEqual(['descrizione', 'descrizioni', 'id', 'prezzi']);
  expect(payload.prezzi.MODIFICA.Semplice).toBe('140');
  expect(payload.nome).toBeUndefined(); expect(payload.ambito).toBeUndefined();
});
test('missing data becomes empty strings, never the word undefined or null', () => {
  const editable = toEditable({ id: 5, nome: 'x', prezziGara: {}, prezzi: null, descrizioni: null, descrizione: null });
  expect(editable.descrizione).toBe(''); expect(editable.descrizioni.Medio).toBe(''); expect(editable.prezzi.MODIFICA.Complesso).toBe('');
});
test('dirty and changed cells are detected, and undoing the edit makes the table clean again', () => {
  const original = [toEditable(row())];
  expect(isDirty(original, original.map(r => ({ ...r })))).toBe(false);
  const edited = [{ ...original[0], prezzi: { ...original[0].prezzi, REALIZZAZIONE: { ...original[0].prezzi.REALIZZAZIONE, Medio: '1500' } }, descrizioni: { ...original[0].descrizioni, Semplice: 'nuova' } }];
  expect(isDirty(original, edited)).toBe(true);
  expect([...changedCells(original, edited)].sort()).toEqual(['0|descrizioni.Semplice', '0|prezzi.REALIZZAZIONE.Medio']);
  expect(isDirty(original, [{ ...edited[0], prezzi: original[0].prezzi, descrizioni: original[0].descrizioni }])).toBe(false);
});
describe('price check while typing (the same rules as the server)', () => {
  test.each([['1400', 2800, {}], ['1.234,50', 5000, {}], ['€ 600', 1200, {}], ['1250.5', 2000, {}], ['0', 0, {}], ['', 0, {}]])('%s with base %s is fine', (raw, base, expected) => expect(priceProblem(raw, base)).toEqual(expected));
  test('an empty price where the tender has one is an error', () => expect(priceProblem('', 2800).error).toMatch(/manca il prezzo offerto/));
  test('text and negative amounts are errors', () => { expect(priceProblem('abc', 100).error).toMatch(/non è un importo/); expect(priceProblem('-5', 100).error).toMatch(/negativo/); expect(priceProblem('12,3,4', 100).error).toBeDefined(); });
  test('above the base and zero where the tender has a price are only warnings', () => { expect(priceProblem('3000', 2800).warning).toMatch(/supera la base/); expect(priceProblem('0', 2800).warning).toMatch(/è 0/); });
});
test('the whole table: errors block, warnings do not, long descriptions are refused', () => {
  const ok = toEditable(row());
  expect(tableProblems([ok])).toEqual({ errors: [], warnings: [] });
  const bad = { ...ok, prezzi: { ...ok.prezzi, MODIFICA: { ...ok.prezzi.MODIFICA, Medio: 'xx' } }, descrizione: 'x'.repeat(2001) };
  const found = tableProblems([bad]);
  expect(found.errors).toEqual(expect.arrayContaining([expect.stringMatching(/ID 236 · Modifica Medio: non è un importo/), expect.stringMatching(/Descrizione Driver: supera 2000/)]));
  expect(tableProblems([{ ...ok, prezzi: { ...ok.prezzi, REALIZZAZIONE: { ...ok.prezzi.REALIZZAZIONE, Medio: '9999' } } }]).warnings[0]).toMatch(/Realizzazione Medio: supera la base/);
});
test('the tender price of a cell is read from the row', () => { expect(gara(row(), 'REALIZZAZIONE', 'Medio')).toBe(2800); expect(gara(row({ prezziGara: {} }), 'MODIFICA', 'Semplice')).toBeNull(); });

// ---- la scheda di dettaglio di una voce ----
const { parsePrice, discountOf: discount, voiceDetail } = require('./offeredTable');
const detailRow = (extra = {}) => toEditable({ id: '236', ambito: 'Frontend', nome: 'Realizzazione SPA', descrizioneGara: 'Descrizione di gara', covered: true,
  prezziGara: { REALIZZAZIONE: { Semplice: 1200, Medio: 2800, Complesso: 4800 }, MODIFICA: { Semplice: 280, Medio: 840, Complesso: 1400 } },
  descrizione: 'Driver 236', descrizioni: { Semplice: 'S', Medio: 'M', Complesso: 'C' },
  prezzi: { REALIZZAZIONE: { Semplice: 600, Medio: 1400, Complesso: 2400 }, MODIFICA: { Semplice: 140, Medio: 420, Complesso: 700 } }, ...extra });
describe('parsePrice: gli importi come si scrivono a mano', () => {
  // Le stesse regole del server e della tabella: la virgola e' il decimale (e i punti sono migliaia); UN solo punto senza virgola e' un decimale («1.400» = 1,4), piu' punti sono migliaia.
  test.each([['600', 600], ['1.234,50', 1234.5], ['€ 1.400,00', 1400], ['1,5', 1.5], ['1.234.567', 1234567], ['  420  ', 420], ['0', 0], ['1250.5', 1250.5], ['1.400', 1.4]])('%s -> %s', (raw, expected) => { expect(parsePrice(raw)).toBe(expected); });
  test.each(['', '  ', null, undefined, 'abc', '12abc', '1,2,3', '--5'])('%j -> null (vuoto o non valido)', raw => { expect(parsePrice(raw)).toBeNull(); });
  test('un valore che la tabella rifiuta come «non è un importo» qui è null; uno negativo è un numero (la tabella lo segnala come errore, la scheda lo mostra così com\'è)', () => {
    ['600', '1.234,50', '€ 1.400,00', '1,5', '1.400', '1.234.567'].forEach(raw => { expect(priceProblem(raw, 0).error).toBeUndefined(); expect(parsePrice(raw)).not.toBeNull(); });
    ['abc', '12abc', '1,2,3'].forEach(raw => { expect(priceProblem(raw, 0).error).toBe('non è un importo'); expect(parsePrice(raw)).toBeNull(); });
    expect(priceProblem('-3', 0).error).toMatch(/negativo/); expect(parsePrice('-3')).toBe(-3);
  });
});
describe('discountOf', () => {
  test('lo sconto sulla base d\'asta, a due decimali', () => { expect(discount(2800, 1400)).toBe(50); expect(discount(1200, 1100)).toBe(8.33); expect(discount(1200, 1200)).toBe(0); });
  test('sopra la base lo sconto è negativo (e si vede)', () => { expect(discount(1200, 1500)).toBe(-25); });
  test('senza base o senza offerto non si inventa nulla', () => { expect(discount(0, 100)).toBeNull(); expect(discount(null, 100)).toBeNull(); expect(discount(1200, null)).toBeNull(); expect(discount(undefined, undefined)).toBeNull(); });
});
describe('voiceDetail', () => {
  test('mette in testa id, ambito e nome, e le descrizioni nell\'ordine semplice, medio, complesso', () => {
    const d = voiceDetail(detailRow()); expect(d).toMatchObject({ id: '236', ambito: 'Frontend', nome: 'Realizzazione SPA', driver: 'Driver 236' }); expect(d.descriptions.map(x => [x.band, x.text])).toEqual([['Semplice', 'S'], ['Medio', 'M'], ['Complesso', 'C']]);
  });
  test('i prezzi: due gruppi (Realizzazione, Modifica) da tre fasce, con base, offerto e sconto', () => {
    const d = voiceDetail(detailRow()); expect(d.prices.map(p => p.label)).toEqual(['Realizzazione', 'Modifica']); expect(d.prices[0].cells.map(c => c.band)).toEqual(['Semplice', 'Medio', 'Complesso']);
    expect(d.prices[0].cells[0]).toMatchObject({ base: 1200, offered: 600, discount: 50 }); expect(d.prices[1].cells[2]).toMatchObject({ base: 1400, offered: 700, discount: 50 });
  });
  test('un prezzo scritto a mano («1.234,50») è letto come numero, non come testo', () => { const row = detailRow(); row.prezzi.REALIZZAZIONE.Medio = '1.250,50'; expect(voiceDetail(row).prices[0].cells[1]).toMatchObject({ offered: 1250.5, discount: 55.34 }); });
  test('un prezzo mancante o non valido non ha sconto e conserva ciò che è stato scritto', () => {
    const row = detailRow(); row.prezzi.MODIFICA.Semplice = ''; row.prezzi.MODIFICA.Medio = 'boh'; const cells = voiceDetail(row).prices[1].cells;
    expect(cells[0]).toMatchObject({ offered: null, discount: null, raw: '' }); expect(cells[1]).toMatchObject({ offered: null, discount: null, raw: 'boh' });
  });
  test('una base d\'asta mancante non fa dividere per zero', () => { const row = detailRow(); row.prezziGara.REALIZZAZIONE.Semplice = null; expect(voiceDetail(row).prices[0].cells[0]).toMatchObject({ base: null, discount: null, offered: 600 }); });
  test('senza descrizione propria si usa quella di gara, e lo dice', () => { const d = voiceDetail(detailRow({ descrizione: '' })); expect(d.driver).toBe(''); expect(d.usesTenderDescription).toBe(true); expect(d.tenderDescription).toBe('Descrizione di gara'); });
  test('con una descrizione propria non si usa quella di gara', () => { expect(voiceDetail(detailRow()).usesTenderDescription).toBe(false); });
  test('niente descrizione né di gara: non c\'è nulla da mostrare e non si dice altro', () => { const d = voiceDetail(detailRow({ descrizione: '', descrizioneGara: '' })); expect(d.usesTenderDescription).toBe(false); expect(d.tenderDescription).toBe(''); });
  test('gli spazi ai bordi delle descrizioni non contano, ma le righe interne restano', () => { const row = detailRow(); row.descrizioni.Medio = '  riga uno\nriga due  '; expect(voiceDetail(row).descriptions[1].text).toBe('riga uno\nriga due'); });
  test('senza il valore salvato non segna nulla come modificato', () => { const d = voiceDetail(detailRow()); expect(d.unsaved).toBe(false); expect(d.prices.flatMap(p => p.cells).some(c => c.changed)).toBe(false); });
  test('confrontando con il valore salvato segna esattamente cosa è cambiato', () => {
    const original = detailRow(); const row = detailRow(); row.prezzi.REALIZZAZIONE.Medio = '1500'; row.descrizioni.Complesso = 'nuova'; row.descrizione = 'driver nuovo';
    const d = voiceDetail(row, original); expect(d.unsaved).toBe(true); expect(d.driverChanged).toBe(true); expect(d.descriptions.map(x => x.changed)).toEqual([false, false, true]);
    expect(d.prices[0].cells.map(c => c.changed)).toEqual([false, true, false]); expect(d.prices[1].cells.some(c => c.changed)).toBe(false);
  });
  test('una voce identica a quella salvata non risulta modificata', () => { expect(voiceDetail(detailRow(), detailRow()).unsaved).toBe(false); });
  test('mancano dei dati (descrizioni o prezzi assenti): non si rompe', () => { expect(() => voiceDetail(toEditable({ id: '9', nome: 'x' }))).not.toThrow(); expect(voiceDetail(toEditable({ id: '9', nome: 'x' })).prices[0].cells[0]).toMatchObject({ base: null, offered: null, discount: null }); });
});
