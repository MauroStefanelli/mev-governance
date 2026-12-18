import * as XLSX from 'xlsx';
import { readStaffWorkbook, splitLabel, READ_OPTIONS, DIRECTORY_SHEET } from './staffImport';

// Un file BCS in piccolo: foglio «Anagrafiche» (riga 1 intestazioni, poi le persone) e foglio «Setup» (Rate Level / Standard Cost). Nomi inventati.
const PEOPLE = [
  ['ROSSI MARIO (D03R1)', 'D03R1', 'IT01C00039', 'ABL_C&CA CLOUD', 101, 'MARIO.ROSSI@X.COM'],
  ['BIANCHI ANNA (E4LO1)', 'E4LO1', 'IT01C00260', 'ABL_MALS APPS C', 102, 'ANNA.BIANCHI@X.COM'],
  ['CATAPANO ANGELO (C03O2)', 'C03O2', 'IT01C00001', 'P1', 201, 'ANGELO.CATAPANO@X.COM'],
  ['CATAPANO ANGELO (B64N2)', 'B64N2', 'IT01C00089', 'P2', 202, 'ANGELO.A.CATAPANO@X.COM'],
  ["D'ANGELO SERENA (A01T4)", 'A01T4', 'IT01C00295', 'INVENT', 301, null],
];
const COSTS = [['D03R1', 418.0865877827154], ['E4LO1', 831.44], ['C03O2', 295], ['B64N2', 250], ['A01T4', 120.5]];
function build({ people = PEOPLE, costs = COSTS, headers = {}, setup = true, date = 46356, sheetName = 'Anagrafiche' } = {}) {
  const aoa = [Array(75).fill(null)];
  aoa[0][68] = headers.label ?? 'Cerca Persone In tutte le practice (funz Pag6\n(CARICATA DA MACRO MENU - IMPORT ANA)'; aoa[0][72] = headers.pern ?? 'Colonna PERN\n(CARICATA DA MACRO MENU - IMPORT ANA)'; aoa[0][73] = headers.mail ?? 'Colonna MAIL\n(CARICATA DA MACRO MENU - IMPORT MAIL)'; aoa[0][61] = 'AggAnaDip';
  people.forEach((p, i) => { const row = Array(75).fill(null); row[61] = i === 0 ? date : null; row[68] = p[0]; row[69] = p[1]; row[70] = p[2]; row[71] = p[3]; row[72] = p[4]; row[73] = p[5]; aoa.push(row); });
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheetName);
  if (setup) { const s = [['Pricing'], [], ['x', 'Practice', 'Rate Level', 'Unit', 'Professional Role', 'Standard Cost', 'Standard COR'], [], ...costs.map(c => ['', 'P', c[0], 'U', 'R', c[1], 0])]; XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s), 'Setup'); }
  return wb;
}
const roundtrip = wb => XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), READ_OPTIONS);
const read = opts => readStaffWorkbook(roundtrip(build(opts)));

describe('nome e GRADE dall\'etichetta', () => {
  test('«COGNOME NOME (GRADE)» si divide in nome e grade', () => { expect(splitLabel('FAGOTTI MARCO (E4LO1)')).toEqual({ name: 'FAGOTTI MARCO', grade: 'E4LO1' }); expect(splitLabel("D'ANGELO SERENA (A01T4)")).toEqual({ name: "D'ANGELO SERENA", grade: 'A01T4' }); });
  test('senza parentesi resta il nome; spazi e valori vuoti non rompono niente', () => { expect(splitLabel('SOLO NOME')).toEqual({ name: 'SOLO NOME', grade: '' }); expect(splitLabel('  ROSSI MARIO  (A1)  ')).toEqual({ name: 'ROSSI MARIO', grade: 'A1' }); expect(splitLabel(null)).toEqual({ name: '', grade: '' }); });
});

describe('lettura del file BCS', () => {
  test('legge tutte le persone con matricola, e-mail, GRADE, CDC, Practice e ADRC', () => {
    const r = read(); expect(r.error).toBeUndefined(); expect(r.rows).toHaveLength(5);
    expect(r.rows[0]).toEqual({ pern: '101', name: 'ROSSI MARIO', email: 'MARIO.ROSSI@X.COM', grade: 'D03R1', cdc: 'IT01C00039', practice: 'ABL_C&CA CLOUD', adrc: 418.0865877827154 });
  });
  test('la matricola e\' un numero, ma si manda come testo senza «.0»', () => { const r = read(); expect(r.rows.every(x => typeof x.pern === 'string' && /^\d+$/.test(x.pern))).toBe(true); });
  test('gli omonimi restano due persone, ognuna con la sua matricola e il suo GRADE', () => { const r = read(); const cat = r.rows.filter(x => x.name === 'CATAPANO ANGELO'); expect(cat.map(x => [x.pern, x.grade, x.adrc])).toEqual([['201', 'C03O2', 295], ['202', 'B64N2', 250]]); });
  test('l\'ADRC e\' il costo standard del GRADE, preso dal foglio Setup', () => { const r = read({ costs: [['D03R1', 100], ['E4LO1', 200], ['C03O2', 300], ['B64N2', 400], ['A01T4', 500]] }); expect(r.rows.map(x => x.adrc)).toEqual([100, 200, 300, 400, 500]); });
  test('una persona senza e-mail si legge lo stesso (e-mail vuota)', () => { expect(read().rows.find(x => x.pern === '301')).toMatchObject({ name: "D'ANGELO SERENA", email: '' }); });
  test('la data di aggiornamento del file (AggAnaDip) viene letta', () => { expect(read().fileDate).toBe('2026-11-30'); expect(read({ date: null }).fileDate).toBe(''); });
  test('il COR non si legge: il file lo ha sempre a zero', () => { expect(read().rows.every(x => !('cor' in x))).toBe(true); });
  test('i fogli si riconoscono senza badare a maiuscole e simboli', () => { expect(read({ sheetName: 'ANAGRAFICHE' }).rows).toHaveLength(5); });
  test('le colonne si trovano per intestazione: spostando il blocco il risultato non cambia', () => {
    const wb = build(); const ws = wb.Sheets.Anagrafiche; const shifted = {}; Object.keys(ws).forEach(k => { if (k[0] === '!') { shifted[k] = ws[k]; return; } const cell = XLSX.utils.decode_cell(k); shifted[XLSX.utils.encode_cell({ r: cell.r, c: cell.c + 3 })] = ws[k]; });
    const range = XLSX.utils.decode_range(ws['!ref']); shifted['!ref'] = XLSX.utils.encode_range({ s: range.s, e: { r: range.e.r, c: range.e.c + 3 } }); wb.Sheets.Anagrafiche = shifted;
    const r = readStaffWorkbook(roundtrip(wb)); expect(r.error).toBeUndefined(); expect(r.rows).toHaveLength(5); expect(r.rows[1]).toMatchObject({ pern: '102', grade: 'E4LO1', cdc: 'IT01C00260' });
  });

  describe('avvisi', () => {
    test('un GRADE senza costo standard: la persona c\'e\' ma ADRC vuoto, e l\'avviso lo dice con il GRADE', () => {
      const r = read({ costs: COSTS.filter(c => c[0] !== 'E4LO1') }); expect(r.rows.find(x => x.pern === '102').adrc).toBeNull(); expect(r.withoutCost).toBe(1); expect(r.warnings.join(' ')).toMatch(/1 persone hanno un GRADE senza costo standard.*E4LO1/);
    });
    test('un costo a zero o assente vale come «nessun costo»', () => { const r = read({ costs: [['D03R1', 0], ['E4LO1', 831.44]] }); expect(r.rows.find(x => x.pern === '101').adrc).toBeNull(); expect(r.rows.find(x => x.pern === '102').adrc).toBe(831.44); });
    test('un costo NEGATIVO non e\' un costo: l\'ADRC resta vuoto', () => { const r = read({ costs: [['D03R1', -50], ['E4LO1', 831.44]] }); expect(r.rows.find(x => x.pern === '101').adrc).toBeNull(); expect(r.rows.find(x => x.pern === '102').adrc).toBe(831.44); });
    test('una matricola scritta con decimali nel file («101,0» o 101.4) e\' ridotta al numero intero, senza «.0»', () => { const people = [['ROSSI MARIO (D03R1)', 'D03R1', 'C', 'P', 101.0, null], ['BIANCHI ANNA (E4LO1)', 'E4LO1', 'C', 'P', 102.0000001, null]]; expect(read({ people }).rows.map(x => x.pern)).toEqual(['101', '102']); });
    test('senza il foglio Setup le persone si leggono lo stesso e si avvisa che ADRC e COR resteranno vuoti', () => { const r = read({ setup: false }); expect(r.rows).toHaveLength(5); expect(r.rows.every(x => x.adrc === null)).toBe(true); expect(r.warnings.join(' ')).toMatch(/foglio «Setup»/); });
    test('righe senza matricola o senza nome si scartano e si contano', () => { const r = read({ people: [...PEOPLE, ['SENZA MATRICOLA (A1)', 'A1', 'C', 'P', null, 'X'], [' (A1)', 'A1', 'C', 'P', 999, 'X']] }); expect(r.rows).toHaveLength(5); expect(r.skipped).toBe(2); expect(r.warnings.join(' ')).toMatch(/2 righe senza matricola/); });
    test('righe completamente vuote in mezzo non sono un problema e non si contano', () => { const r = read({ people: [PEOPLE[0], [null, null, null, null, null, null], PEOPLE[1]] }); expect(r.rows).toHaveLength(2); expect(r.skipped).toBe(0); });
  });

  describe('errori chiari', () => {
    test('manca il foglio Anagrafiche', () => { expect(read({ sheetName: 'Altro' }).error).toMatch(/non c'è il foglio «Anagrafiche»/); });
    test('manca la colonna del nome', () => { expect(read({ headers: { label: 'Altro titolo' } }).error).toMatch(/«Cerca Persone In tutte le practice…»/); });
    test('manca la colonna della matricola: si spiega perche\' serve (omonimi)', () => { expect(read({ headers: { pern: 'Un altro titolo' } }).error).toMatch(/Colonna PERN.*omonimi/s); });
    test('la matricola non e\' un\'intestazione ma sono spostate le colonne di GRADE/CDC/Practice: errore, non dati sbagliati', () => {
      const wb = build(); const ws = wb.Sheets.Anagrafiche; Object.keys(ws).forEach(k => { if (k[0] === '!') return; const cell = XLSX.utils.decode_cell(k); if (cell.c === 69 && cell.r > 0) ws[k].v = 'ZZZ'; });
      expect(readStaffWorkbook(roundtrip(wb)).error).toMatch(/GRADE, CDC e Practice non sono dove le cerco/);
    });
    test('nessuna persona nel foglio', () => { expect(read({ people: [] }).error).toMatch(/nessuna persona/); });
    test('nessuna persona valida (tutte senza matricola)', () => { expect(read({ people: [['ROSSI MARIO (D03R1)', 'D03R1', 'C', 'P', null, null]] }).error).toMatch(/nessuna persona con matricola e nome/); });
    test('un file senza fogli o senza intestazioni non rompe niente', () => { expect(readStaffWorkbook(null).error).toMatch(/Anagrafiche/); expect(readStaffWorkbook({ SheetNames: [], Sheets: {} }).error).toMatch(/Anagrafiche/); expect(readStaffWorkbook({ SheetNames: ['Anagrafiche'], Sheets: { Anagrafiche: {} } }).error).toMatch(/vuoto/); });
  });

  test('legge solo i due fogli che servono, anche se il file ne ha altri pesanti', () => {
    const wb = build(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Altro']]), 'Staffing Page 6'); const read2 = XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), READ_OPTIONS);
    expect(read2.SheetNames).toEqual(expect.arrayContaining([DIRECTORY_SHEET, 'Setup'])); expect(read2.Sheets['Staffing Page 6']).toBeUndefined(); expect(readStaffWorkbook(read2).rows).toHaveLength(5);
  });
});
