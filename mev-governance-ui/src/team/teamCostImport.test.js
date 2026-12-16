import * as XLSX from 'xlsx';
import { readCostSheet, detectKind, monthOf, sheetKey, COST_SHEET } from './teamCostImport';
import { listTables } from './teamImport';
import { buildCostWorkbook, person } from './costFixture';

const blocks = [
  { ambito: 'Governance', ambitoRow: 0, people: [person('Rossi Anna', 'anna.rossi@x.it', 'DAP1', 600, { '2026-03': 7, '2026-04': 10 }), person('Verdi Luca', 'luca.verdi@x.it', 'DXX2', 920, { '2026-03': 1.5 })] },
  { ambito: 'MLC', ambitoRow: 1, people: [person('Neri Zeno', 'zeno.neri@x.it', 'CBB2', 526.5, { '2026-04': 20.5 }), person('Bianchi Gino', 'gino.bianchi@x.it', '', 380, {})] },
  { ambito: 'C&C', ambitoRow: 0, people: [person('Gialli Pia', 'pia.gialli@x.it', 'BAL2', 398.4, { '2026-03': 'ERR', '2026-04': 5 })] },
];
const read = (opts = {}) => readCostSheet(buildCostWorkbook({ blocks, ...opts }));

describe('i nomi e i mesi', () => {
  test('«Costo Team», «costo-team» e «COSTO TEAM» sono lo stesso foglio', () => { expect(sheetKey('Costo Team')).toBe(sheetKey('costo-team')); expect(sheetKey('COSTO TEAM')).toBe(sheetKey(COST_SHEET)); });
  test('un mese è una data di Excel (primo del mese) o un testo «2026-03» / «03/2026»; il resto no', () => {
    const d = Math.round((Date.UTC(2026, 2, 1) - Date.UTC(1899, 11, 30)) / 86400000);
    expect(monthOf({ t: 'n', v: d })).toBe('2026-03-01'); expect(monthOf({ t: 's', v: '2026-03' })).toBe('2026-03-01'); expect(monthOf({ t: 's', v: '03/2026' })).toBe('2026-03-01'); expect(monthOf({ t: 's', v: '3/2026' })).toBe('2026-03-01');
    expect(monthOf({ t: 's', v: 'SP' })).toBeNull(); expect(monthOf({ t: 's', v: 'costo team' })).toBeNull(); expect(monthOf({ t: 'n', v: 7 })).toBeNull(); expect(monthOf({ t: 's', v: '2026-13' })).toBeNull(); expect(monthOf(undefined)).toBeNull(); expect(monthOf({ t: 'e', v: 23, w: '#REF!' })).toBeNull();
  });
});

describe('le risorse e gli ambiti', () => {
  test('legge tutte le risorse di tutte le tabelle, ognuna con l\'ambito della sua', () => {
    const r = read(); expect(r.error).toBeUndefined(); expect(r.rows.map(x => [x.risorsa, x.ambito])).toEqual([['Rossi Anna', 'Governance'], ['Verdi Luca', 'Governance'], ['Neri Zeno', 'MLC'], ['Bianchi Gino', 'MLC'], ['Gialli Pia', 'C&C']]);
    expect(r.blocks.map(b => [b.ambito, b.people])).toEqual([['Governance', 2], ['MLC', 2], ['C&C', 1]]);
  });
  test('l\'ambito scritto in una riga qualunque del blocco (anche in mezzo) vale per tutte le risorse del blocco', () => {
    const r = read(); expect(r.rows.filter(x => x.ambito === 'MLC').map(x => x.risorsa)).toEqual(['Neri Zeno', 'Bianchi Gino']);
  });
  test('grade, COR, e-mail e cognome/nome arrivano come nel file; il grade vuoto resta vuoto', () => {
    const [anna] = read().rows; expect(anna).toMatchObject({ risorsa: 'Rossi Anna', cognome: 'Rossi', nome: 'Anna', email: 'anna.rossi@x.it', grade: 'DAP1', cor: 600 }); expect(read().rows.find(x => x.risorsa === 'Bianchi Gino').grade).toBeUndefined();
  });
  test('le righe di riepilogo («gg», «ToT», «Totale…», «Medio Mensile») non sono persone, anche se hanno un nome nella colonna «Risorsa»', () => { expect(read().rows).toHaveLength(5); expect(read().rows.some(x => /tot|gg|medio/i.test(x.risorsa || ''))).toBe(false); expect(read().skipped).toBe(0); });
  test('le colonne si riconoscono dall\'intestazione, non dalla posizione: «E-mail address» e «Risorse» valgono come «email» e «Risorsa»', () => {
    const r = read({ headerLabels: { email: 'E-mail address', risorsa: 'Risorsa' } }); expect(r.rows[0].email).toBe('anna.rossi@x.it');
  });
});

describe('le giornate', () => {
  test('ogni mese con le giornate (colonna «gg»), come numero, anche con i decimali', () => {
    const r = read(); expect(r.rows[0].giorni).toEqual({ '2026-03-01': 7, '2026-04-01': 10 }); expect(r.rows[1].giorni).toEqual({ '2026-03-01': 1.5 }); expect(r.rows[2].giorni).toEqual({ '2026-04-01': 20.5 });
  });
  test('si legge «gg» (le giornate), mai il «costo team» (che si ricalcola)', () => { const r = read(); expect(Object.values(r.rows[0].giorni)).not.toContain(4200); expect(Object.values(r.rows[0].giorni).every(v => v <= 31)).toBe(true); });
  test('un mese vuoto non è zero: non c\'è', () => { expect(read().rows[1].giorni['2026-04-01']).toBeUndefined(); expect(read().rows[3].giorni).toEqual({}); });
  test('l\'elenco dei mesi è in ordine ed è quello che ha dati', () => { expect(read().months).toEqual(['2026-03-01', '2026-04-01']); });
  test('i mesi come testo («2026-03») si leggono come quelli con la data', () => { expect(read({ dateAsText: true }).rows[0].giorni).toEqual({ '2026-03-01': 7, '2026-04-01': 10 }); });
  test('le celle con un errore di Excel (#RIF!) non si importano e si segnalano con quante e di chi', () => {
    const r = read(); expect(r.rows[4].giorni).toEqual({ '2026-04-01': 5 }); expect(r.errorCells).toHaveLength(1); expect(r.errorCells[0]).toMatchObject({ name: 'Gialli Pia', month: '2026-03', text: '#REF!' });
    expect(r.warnings.join(' ')).toMatch(/1 celle del foglio hanno un errore di Excel \(#REF!\).*Gialli Pia/);
  });
  test('un file senza errori non ha avvisi', () => { expect(readCostSheet(buildCostWorkbook({ blocks: blocks.slice(0, 2) })).warnings).toEqual([]); });
});

describe('quando non è il file giusto', () => {
  test('senza il foglio «Costo Team» lo dice', () => { expect(read({ sheetName: 'Altro nome' }).error).toContain('non c\'è il foglio «Costo Team»'); });
  test('un foglio senza intestazione «Ambito/Risorsa» lo dice', () => {
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b'], [1, 2]]), 'Costo Team'); expect(readCostSheet(wb).error).toContain('non trovo l\'intestazione'); expect(readCostSheet({ SheetNames: [], Sheets: {} }).error).toBeTruthy(); expect(readCostSheet(null).error).toBeTruthy();
  });
  test('un foglio con le intestazioni ma nessuna risorsa non importa niente', () => { expect(readCostSheet(buildCostWorkbook({ blocks: [{ ambito: 'X', people: [] }] })).error).toContain('non ci sono risorse'); });
});

describe('che tipo di file è', () => {
  const wbCost = () => buildCostWorkbook({ blocks });
  test('con il solo foglio «Costo Team» è il costo del team; senza niente di riconosciuto è «nessuno»', () => { expect(detectKind(wbCost(), listTables, 'TEAM_LAVORO').kind).toBe('cost'); expect(detectKind(buildCostWorkbook({ blocks, sheetName: 'Altro' }), listTables, 'TEAM_LAVORO').kind).toBe('none'); });
  test('un workbook senza fogli non rompe', () => { expect(detectKind({ SheetNames: [] }, listTables, 'TEAM_LAVORO').kind).toBe('none'); expect(detectKind(null, listTables, 'TEAM_LAVORO').kind).toBe('none'); });
});
