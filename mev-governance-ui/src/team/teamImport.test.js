import * as XLSX from 'xlsx';
import { buildWorkbook } from './teamFixture';
import { readTeamTable, readWorkbook, listTables, tableKey, headerKey, fieldOf, TEAM_TABLE } from './teamImport';

const parseDate = v => { const s = String(v ?? '').trim(); if (/^\d{5,}$/.test(s)) { const d = XLSX.SSF.parse_date_code(Number(s)); return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`; } const it = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return it ? `${it[3]}-${it[2].padStart(2, '0')}-${it[1].padStart(2, '0')}` : null; };
const HEAD = ['#', 'Risorse', 'Ambito', 'Specialità', 'Poste Application', 'Condivisione', '% allocazione', 'GRADE', 'CDC', 'ADRC', 'COR', 'Corp ID', 'E-mail address', 'Certificazioni', 'SEDE', 'Data ingresso', 'Data Uscita', 'Telelavoro'];
const serial = iso => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000);
const person = (n, name, extra = {}) => { const o = { '#': n, Risorse: name, Ambito: 'PM', 'Specialità': 'ILP', 'Poste Application': 'ILP', Condivisione: 'NO', '% allocazione': 1, GRADE: 'D03R1', CDC: 'IT01', ADRC: 418.09, COR: 653.26, 'Corp ID': 'ABC', 'E-mail address': ` ${name.split(' ')[0]}@Capgemini.com `, Certificazioni: 'AWS', SEDE: 'Roma', 'Data ingresso': serial('2023-01-20'), 'Data Uscita': '', Telelavoro: 'Sì', ...extra }; return HEAD.map(h => o[h]); };
const team = (rows, name = 'TEAM_LAVORO') => buildWorkbook({ sheets: [{ name: 'Altro', rows: [['x'], ['y']] }, { name: 'TEAM LAVORO', rows: [HEAD, ...rows], table: { name } }] });
const read = async (bytes) => readTeamTable(readWorkbook(bytes), parseDate);

describe('nomi', () => {
  test('«TEAM_LAVORO», «Team Lavoro» e «team-lavoro» sono lo stesso nome; «TEAM» no', () => {
    expect(tableKey('TEAM_LAVORO')).toBe(tableKey('Team Lavoro')); expect(tableKey('team-lavoro')).toBe(tableKey('TEAM_LAVORO')); expect(tableKey('TEAM')).not.toBe(tableKey(TEAM_TABLE)); expect(TEAM_TABLE).toBe('TEAM_LAVORO');
  });
  test('le intestazioni si confrontano senza maiuscole, spazi doppi o spazi speciali', () => {
    expect(headerKey('  E-mail  address\u00a0')).toBe('e-mail address'); expect(fieldOf('Risorse')).toBe('risorsa'); expect(fieldOf('E-MAIL ADDRESS')).toBe('email'); expect(fieldOf('Data Uscita')).toBe('dataUscita'); expect(fieldOf('Telelavoro')).toBeNull(); expect(fieldOf('% allocazione')).toBeNull();
  });
});

describe('quale tabella si legge', () => {
  test('solo la tabella TEAM_LAVORO, anche se nel file ce ne sono altre con dati simili', async () => {
    const bytes = await buildWorkbook({ sheets: [{ name: 'TEAM LAVORO', rows: [HEAD, person(1, 'Rossi Anna'), person(2, 'Neri Luca')], table: { name: 'TEAM_LAVORO' } }, { name: 'Destaffati', rows: [HEAD, person(1, 'Vecchio Pino', { 'Data Uscita': serial('2024-03-31') })], table: { name: 'DESTAFFATI' } }] });
    const result = await read(bytes); expect(result.error).toBeUndefined(); expect(result.rows.map(r => r.risorsa)).toEqual(['Rossi Anna', 'Neri Luca']); expect(result.table).toMatchObject({ name: 'TEAM_LAVORO', sheet: 'TEAM LAVORO' });
  });
  test('un foglio che si chiama «TEAM…» ma non contiene la tabella TEAM_LAVORO NON si legge, e il messaggio dice che tabelle ci sono', async () => {
    const result = await read(await team([person(1, 'Rossi Anna')], 'TEAM')); expect(result.rows).toBeUndefined(); expect(result.error).toContain('non c\'è la tabella «TEAM_LAVORO»'); expect(result.error).toContain('Le tabelle presenti sono: TEAM'); expect(result.error).toContain('Progettazione tabella');
  });
  test('un file senza nessuna tabella dice che non ce n\'è nessuna', async () => {
    const result = await read(await buildWorkbook({ sheets: [{ name: 'TEAM LAVORO', rows: [HEAD, person(1, 'Rossi Anna')] }] })); expect(result.error).toContain('non contiene nessuna tabella Excel');
  });
  test('il nome della tabella conta, non quello del foglio: la tabella può stare in un foglio con un nome qualunque, e in qualunque posizione', async () => {
    const bytes = await buildWorkbook({ sheets: [{ name: 'Pippo', rows: [['a'], [1]] }, { name: 'Risorse del progetto', rows: [HEAD, person(1, 'Rossi Anna')], table: { name: 'Team_Lavoro' } }] });
    const result = await read(bytes); expect(result.rows.map(r => r.risorsa)).toEqual(['Rossi Anna']); expect(result.table.sheet).toBe('Risorse del progetto');
  });
  test('una tabella che non parte da A1 si legge dall\'intestazione giusta', async () => {
    const rows = [[], [], ['', ...HEAD], ['', ...person(1, 'Rossi Anna')]]; const bytes = await buildWorkbook({ sheets: [{ name: 'F', rows, table: { name: 'TEAM_LAVORO', ref: `B3:${String.fromCharCode(65 + HEAD.length)}4` } }] });
    const result = await read(bytes); expect(result.rows.map(r => r.risorsa)).toEqual(['Rossi Anna']); expect(result.rows[0].grade).toBe('D03R1');
  });
  test('un file che non è un .xlsx con tabelle (o è illeggibile) non va in errore: lo dice', () => {
    expect(readTeamTable({ Sheets: {} }, parseDate).error).toContain('serve un file .xlsx'); expect(listTables(null)).toEqual([]);
  });
});

describe('quali colonne si importano', () => {
  test('le colonne note vanno nei campi, con i tipi giusti', async () => {
    const [r] = (await read(await team([person(1, 'Rossi Anna', { ADRC: '418,09', 'Data ingresso': '20/01/2023' })]))).rows;
    expect(r).toMatchObject({ risorsa: 'Rossi Anna', ambito: 'PM', specialita: 'ILP', posteApplication: 'ILP', grade: 'D03R1', cdc: 'IT01', adrc: 418.09, cor: 653.26, corpId: 'ABC', email: 'Rossi@Capgemini.com'.replace('Rossi', 'Rossi'), dataIngresso: '2023-01-20', dataUscita: null, percImpegno: 100 });
  });
  test('TUTTE le altre colonne della tabella si importano, per intestazione (nessuna si perde)', async () => {
    const result = await read(await team([person(1, 'Rossi Anna')])); const known = HEAD.filter(h => fieldOf(h));
    expect(result.columns).toBe(HEAD.length); expect(result.extraColumns).toEqual(HEAD.filter(h => !fieldOf(h)));
    expect(result.rows[0].extra).toEqual({ '#': '1', Condivisione: 'NO', '% allocazione': '1', Certificazioni: 'AWS', SEDE: 'Roma', Telelavoro: 'Sì' }); expect(known.length + result.extraColumns.length).toBe(HEAD.length);
  });
  test('una colonna con lo stesso nome di un\'altra non si perde: la seconda diventa «Nome (2)»', async () => {
    const head = ['Risorse', 'Note extra', 'Note extra']; const bytes = await buildWorkbook({ sheets: [{ name: 'F', rows: [head, ['Rossi Anna', 'a', 'b']], table: { name: 'TEAM_LAVORO' } }] });
    expect((await read(bytes)).rows[0].extra).toEqual({ 'Note extra': 'a', 'Note extra (2)': 'b' });
  });
  test('una colonna con la cella vuota resta tra i dati di dettaglio (vuota, da compilare); una colonna senza intestazione prende un nome', async () => {
    const bytes = await buildWorkbook({ sheets: [{ name: 'F', rows: [['Risorse', '', 'Sede'], ['Rossi Anna', 'x', '']], table: { name: 'TEAM_LAVORO' } }] }); expect((await read(bytes)).rows[0].extra).toEqual({ 'Colonna 2': 'x', Sede: '' });
  });
  test('un valore vuoto o un campo non compilato non cancella niente: i numeri restano vuoti, la percentuale 100', async () => {
    const [r] = (await read(await team([person(1, 'Rossi Anna', { ADRC: '', COR: '', 'Data ingresso': '' })]))).rows; expect(r.adrc).toBeNull(); expect(r.cor).toBeNull(); expect(r.dataIngresso).toBeNull(); expect(r.percImpegno).toBe(100);
  });
});

describe('% Impegno e celle in errore', () => {
  const small = rows => buildWorkbook({ sheets: [{ name: 'F', rows: [['Risorse', '% Impegno', 'Sede'], ...rows], table: { name: 'TEAM_LAVORO' } }] });
  test('«% Impegno» è la percentuale della risorsa; vuota, zero o illeggibile vale 100', async () => {
    const result = await read(await small([['A', 80, ''], ['B', '', ''], ['C', 0, ''], ['D', 'boh', ''], ['E', '60,5', '']])); expect(result.rows.map(r => r.percImpegno)).toEqual([80, 100, 100, 100, 60.5]);
  });
  test('«% allocazione» del file non è «% Impegno»: resta tra gli altri dati, com\'è scritta', async () => {
    const bytes = await buildWorkbook({ sheets: [{ name: 'F', rows: [['Risorse', '% allocazione'], ['A', '100%']], table: { name: 'TEAM_LAVORO' } }] }); const [r] = (await read(bytes)).rows; expect(r.percImpegno).toBe(100); expect(r.extra).toEqual({ '% allocazione': '100%' });
  });
  test('una cella con un errore di Excel (#N/D, #RIF!) non diventa un dato: resta vuota', async () => {
    const bytes = await buildWorkbook({ sheets: [{ name: 'F', rows: [['Risorse', 'Sede', 'Grade'], ['A', { t: 'e', v: 42, w: '#N/D' }, { t: 'e', v: 23, w: '#REF!' }]], table: { name: 'TEAM_LAVORO' } }] }); const [r] = (await read(bytes)).rows; expect(r.extra).toEqual({ Sede: '' }); expect(r.grade).toBe('');
  });
});

describe('righe e destaffati', () => {
  test('solo le righe con il nome della risorsa; le righe vuote si saltano senza contarle, quelle con dati ma senza nome si contano', async () => {
    const result = await read(await team([person(1, 'Rossi Anna'), HEAD.map(() => ''), HEAD.map(h => (h === 'SEDE' ? 'Milano' : '')), person(2, 'Neri Luca')])); expect(result.rows.map(r => r.risorsa)).toEqual(['Rossi Anna', 'Neri Luca']); expect(result.skipped).toBe(1);
  });
  test('chi ha la «Data Uscita» la riceve come data, anche se è passata: sarà destaffato', async () => {
    const result = await read(await team([person(1, 'Rossi Anna'), person(2, 'Vecchio Pino', { 'Data Uscita': serial('2024-03-31') }), person(3, 'Altro Gino', { 'Data Uscita': '15/05/2025' })]));
    expect(result.rows.map(r => r.dataUscita)).toEqual([null, '2024-03-31', '2025-05-15']); expect(result.badDates).toEqual([]);
  });
  test('una data illeggibile non si perde in silenzio: viene segnalata con il nome della risorsa e la colonna', async () => {
    const result = await read(await team([person(1, 'Rossi Anna', { 'Data Uscita': 'dopo l\'estate' }), person(2, 'Neri Luca')])); expect(result.rows[0].dataUscita).toBeNull(); expect(result.badDates).toEqual([{ row: 2, header: 'Data Uscita', text: 'dopo l\'estate', name: 'Rossi Anna' }]);
  });
  test('una riga di totali sotto la tabella non è una risorsa', async () => {
    const rows = [HEAD, person(1, 'Rossi Anna'), HEAD.map(h => (h === 'Risorse' ? 'Totale' : 5))]; const bytes = await buildWorkbook({ sheets: [{ name: 'F', rows, table: { name: 'TEAM_LAVORO', totals: 1 } }] }); expect((await read(bytes)).rows.map(r => r.risorsa)).toEqual(['Rossi Anna']);
  });
});
