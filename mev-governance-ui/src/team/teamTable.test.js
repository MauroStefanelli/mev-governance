import * as XLSX from 'xlsx';
import { buildEffortSheet, TABLE_COLUMNS, FILTER_COLUMNS, EMPTY, italianDate, cellText, isActive, filterRows, hasFilters, optionsFor, nextSort, sortRows, buildTeamWorkbook, detailHeaders, exportFileName } from './teamTable';

const rows = [
  { id: 1, risorsa: 'Rossi Anna', ambito: 'PM', posteApplication: 'ILP', grade: 'D03R1', dataIngresso: '2023-01-20', dataUscita: null, cor: 653.26, adrc: 418.09, percImpegno: 100, email: 'a@x.it', extra: { SEDE: 'Roma', Telelavoro: 'Sì' } },
  { id: 2, risorsa: 'bianchi Gino', ambito: 'Collaudo', posteApplication: 'NPSO', grade: 'C04O1', dataIngresso: '2024-01-02', dataUscita: '2030-01-01' },
  { id: 3, risorsa: 'Verdi Luca', ambito: 'PM', posteApplication: '', grade: 'B03X1', dataIngresso: '2022-06-01', dataUscita: '2024-03-31', extra: { SEDE: 'Milano' } },
  { id: 4, risorsa: 'Neri Zeno', ambito: '', posteApplication: 'ILP', grade: 'D03R1', dataIngresso: '', dataUscita: '2025-05-15' },
];
const today = new Date('2026-06-15T10:00:00');
const names = list => list.map(r => r.risorsa);

describe('le colonne', () => {
  test('ordinabili e filtrabili sono esattamente queste sei, in questo ordine; le altre colonne della tabella restano senza filtro', () => {
    expect(FILTER_COLUMNS.map(c => c.label)).toEqual(['Risorsa', 'Ambito', 'Poste App.', 'GRADE', 'Data Ingresso', 'Data Uscita']); expect(TABLE_COLUMNS.map(c => c.key)).toEqual(['risorsa', 'ambito', 'posteApplication', 'grade', 'adrc', 'cor', 'percImpegno', 'corpId', 'dataIngresso', 'dataUscita']);
  });
  test('le date si mostrano e si filtrano come gg/mm/aaaa', () => { expect(italianDate('2023-01-20')).toBe('20/01/2023'); expect(italianDate('2023-01-20T00:00:00')).toBe('20/01/2023'); expect(italianDate(null)).toBe(''); expect(italianDate('boh')).toBe(''); expect(cellText(rows[0], 'dataIngresso')).toBe('20/01/2023'); expect(cellText(rows[0], 'dataUscita')).toBe(''); });
});

describe('attivo o destaffato', () => {
  test('il giorno di uscita è ancora in servizio, il giorno dopo no, a qualunque ora del giorno', () => {
    expect(isActive({ dataUscita: '2026-06-15' }, new Date('2026-06-15T00:00:01'))).toBe(true); expect(isActive({ dataUscita: '2026-06-15' }, new Date('2026-06-15T23:59:59'))).toBe(true); expect(isActive({ dataUscita: '2026-06-15' }, new Date('2026-06-16T00:00:01'))).toBe(false); expect(isActive({ dataUscita: '2026-06-15T00:00:00' }, new Date('2026-06-15T12:00:00'))).toBe(true); expect(isActive({ dataUscita: 'boh' }, today)).toBe(true);
  });
  test('senza data o con data futura (o di oggi) è attivo; con data passata è destaffato', () => {
    expect(isActive(rows[0], today)).toBe(true); expect(isActive(rows[1], today)).toBe(true); expect(isActive({ dataUscita: '2026-06-15' }, today)).toBe(true); expect(isActive({ dataUscita: '2026-06-14' }, today)).toBe(false); expect(isActive(rows[2], today)).toBe(false);
  });
});

describe('filtri a selezione', () => {
  test('senza filtri passano tutte; un filtro tiene solo i valori scelti; più valori nella stessa colonna sono «oppure»', () => {
    expect(filterRows(rows, {})).toHaveLength(4); expect(names(filterRows(rows, { ambito: ['PM'] }))).toEqual(['Rossi Anna', 'Verdi Luca']); expect(names(filterRows(rows, { ambito: ['PM', 'Collaudo'] }))).toEqual(['Rossi Anna', 'bianchi Gino', 'Verdi Luca']);
  });
  test('più colonne insieme sono «e»', () => { expect(names(filterRows(rows, { ambito: ['PM'], posteApplication: ['ILP'] }))).toEqual(['Rossi Anna']); expect(filterRows(rows, { ambito: ['Collaudo'], grade: ['D03R1'] })).toEqual([]); });
  test('«(vuoto)» sceglie le righe senza valore', () => { expect(names(filterRows(rows, { ambito: [EMPTY] }))).toEqual(['Neri Zeno']); expect(names(filterRows(rows, { posteApplication: [EMPTY] }))).toEqual(['Verdi Luca']); expect(names(filterRows(rows, { dataUscita: [EMPTY] }))).toEqual(['Rossi Anna']); });
  test('le date si filtrano con il valore come si vede (gg/mm/aaaa)', () => { expect(names(filterRows(rows, { dataIngresso: ['02/01/2024'] }))).toEqual(['bianchi Gino']); expect(names(filterRows(rows, { dataUscita: ['31/03/2024', '15/05/2025'] }))).toEqual(['Verdi Luca', 'Neri Zeno']); });
  test('le opzioni di una colonna tengono conto degli ALTRI filtri e non del proprio (si può cambiare scelta)', () => {
    expect(optionsFor(rows, {}, 'ambito')).toEqual(['Collaudo', 'PM', EMPTY]); expect(optionsFor(rows, { ambito: ['PM'] }, 'ambito')).toEqual(['Collaudo', 'PM', EMPTY]); expect(optionsFor(rows, { grade: ['D03R1'] }, 'ambito')).toEqual(['PM', EMPTY]); expect(optionsFor(rows, { ambito: ['Collaudo'] }, 'grade')).toEqual(['C04O1']);
  });
  test('le opzioni sono in ordine alfabetico senza badare alle maiuscole, le date in ordine di data, «(vuoto)» in fondo', () => {
    expect(optionsFor(rows, {}, 'risorsa')).toEqual(['bianchi Gino', 'Neri Zeno', 'Rossi Anna', 'Verdi Luca']); expect(optionsFor(rows, {}, 'dataIngresso')).toEqual(['01/06/2022', '20/01/2023', '02/01/2024', EMPTY]); expect(optionsFor(rows, {}, 'dataUscita')).toEqual(['31/03/2024', '15/05/2025', '01/01/2030', EMPTY]);
  });
  test('«hasFilters» dice se c\'è almeno un filtro attivo', () => { expect(hasFilters({})).toBe(false); expect(hasFilters({ ambito: [] })).toBe(false); expect(hasFilters({ ambito: ['PM'] })).toBe(true); expect(hasFilters(undefined)).toBe(false); });
});

describe('valori simili', () => {
  const similar = [{ id: 1, risorsa: 'A', ambito: 'PM' }, { id: 2, risorsa: 'B', ambito: 'PMO' }, { id: 3, risorsa: 'C', ambito: 'Test e PM' }, { id: 4, risorsa: 'D', ambito: 'pm' }];
  test('un filtro sceglie il valore intero, non quello che lo contiene: «PM» non prende «PMO» né «Test e PM»', () => { expect(names(filterRows(similar, { ambito: ['PM'] }))).toEqual(['A']); expect(names(filterRows(similar, { ambito: ['PMO'] }))).toEqual(['B']); });
  test('maiuscole e minuscole sono valori diversi nel filtro (come scritti nel file), ma si ordinano vicini', () => { expect(optionsFor(similar, {}, 'ambito')).toEqual(['PM', 'pm', 'PMO', 'Test e PM']); });
  test('l\'ordinamento non separa «Rossi» da «rossi»: restano nell\'ordine di partenza', () => { const two = [{ id: 1, risorsa: 'rossi' }, { id: 2, risorsa: 'Rossi' }, { id: 3, risorsa: 'Bianchi' }]; expect(names(sortRows(two, { key: 'risorsa', dir: 'asc' }))).toEqual(['Bianchi', 'rossi', 'Rossi']); expect(names(sortRows([two[1], two[0], two[2]], { key: 'risorsa', dir: 'asc' }))).toEqual(['Bianchi', 'Rossi', 'rossi']); });
});

describe('ordinamento', () => {
  test('un clic: crescente; un secondo: decrescente; un terzo: torna all\'ordine di partenza; un\'altra colonna riparte da crescente', () => {
    let sort = nextSort(null, 'risorsa'); expect(sort).toEqual({ key: 'risorsa', dir: 'asc' }); sort = nextSort(sort, 'risorsa'); expect(sort).toEqual({ key: 'risorsa', dir: 'desc' }); expect(nextSort(sort, 'risorsa')).toBeNull(); expect(nextSort(sort, 'grade')).toEqual({ key: 'grade', dir: 'asc' });
  });
  test('per testo, senza badare alle maiuscole', () => { expect(names(sortRows(rows, { key: 'risorsa', dir: 'asc' }))).toEqual(['bianchi Gino', 'Neri Zeno', 'Rossi Anna', 'Verdi Luca']); expect(names(sortRows(rows, { key: 'risorsa', dir: 'desc' }))).toEqual(['Verdi Luca', 'Rossi Anna', 'Neri Zeno', 'bianchi Gino']); });
  test('per data (non per testo: 02/01/2024 viene dopo 20/01/2023)', () => { expect(names(sortRows(rows, { key: 'dataIngresso', dir: 'asc' }))).toEqual(['Verdi Luca', 'Rossi Anna', 'bianchi Gino', 'Neri Zeno']); expect(names(sortRows(rows, { key: 'dataIngresso', dir: 'desc' }))).toEqual(['bianchi Gino', 'Rossi Anna', 'Verdi Luca', 'Neri Zeno']); });
  test('i vuoti stanno sempre in fondo, in ordine crescente e decrescente', () => {
    expect(names(sortRows(rows, { key: 'dataUscita', dir: 'asc' }))).toEqual(['Verdi Luca', 'Neri Zeno', 'bianchi Gino', 'Rossi Anna']); expect(names(sortRows(rows, { key: 'dataUscita', dir: 'desc' }))).toEqual(['bianchi Gino', 'Neri Zeno', 'Verdi Luca', 'Rossi Anna']); expect(names(sortRows(rows, { key: 'ambito', dir: 'desc' })).pop()).toBe('Neri Zeno');
  });
  test('a parità di valore resta l\'ordine di partenza, e senza ordinamento non cambia niente (né l\'elenco originale)', () => {
    expect(names(sortRows(rows, { key: 'grade', dir: 'asc' }))).toEqual(['bianchi Gino'.replace('bianchi Gino', 'Verdi Luca'), 'bianchi Gino', 'Rossi Anna', 'Neri Zeno']); const copy = JSON.stringify(rows); expect(sortRows(rows, null)).toEqual(rows); sortRows(rows, { key: 'risorsa', dir: 'asc' }); expect(JSON.stringify(rows)).toBe(copy); expect(sortRows(rows, { key: 'inesistente', dir: 'asc' })).toEqual(rows);
  });
  test('filtri e ordine insieme: prima si filtra, poi si ordina', () => { expect(names(sortRows(filterRows(rows, { ambito: ['PM'] }), { key: 'risorsa', dir: 'desc' }))).toEqual(['Verdi Luca', 'Rossi Anna']); });
});

describe('file Excel esportato', () => {
  const read = (list, options) => { const wb = buildTeamWorkbook(list, { now: new Date('2026-06-15T10:00:00'), today, ...options }); return { wb, team: XLSX.utils.sheet_to_json(wb.Sheets.Team, { header: 1, raw: true }), info: XLSX.utils.sheet_to_json(wb.Sheets['Filtri'], { header: 1 }) }; };
  test('due fogli: «Team» con le righe e «Filtri» con cosa è stato esportato', () => { const { wb } = read(rows); expect(wb.SheetNames).toEqual(['Team', 'Filtri']); });
  test('esporta SOLO le righe passate, nell\'ordine passato (cioè quelle selezionate e ordinate)', () => {
    const picked = sortRows(filterRows(rows, { ambito: ['PM'] }), { key: 'risorsa', dir: 'desc' }); const { team } = read(picked); expect(team.slice(1).map(r => r[0])).toEqual(['Verdi Luca', 'Rossi Anna']);
  });
  test('le colonne sono quelle della scheda e poi i dati di dettaglio, con lo stato', () => {
    const { team } = read(rows); const head = team[0]; expect(head.slice(0, 17)).toEqual(['Risorsa', 'Ambito', 'Specialità', 'Poste Application', 'Risorse GRADE', 'GRADE', 'CDC', 'Practice', 'ADRC (€)', 'COR (€)', '% Impegno', 'Corp ID', 'E-mail', 'Data Ingresso', 'Data Uscita', 'Stato', 'Note']); expect(head.slice(17)).toEqual(['SEDE', 'Telelavoro']);
  });
  test('numeri come numeri, date come date, vuoti vuoti; lo stato dice Attivo o Destaffato', () => {
    const { team, wb } = read(rows); const h = team[0]; const anna = team[1]; expect(anna[h.indexOf('COR (€)')]).toBe(653.26); expect(anna[h.indexOf('ADRC (€)')]).toBe(418.09); expect(anna[h.indexOf('% Impegno')]).toBe(100); expect(anna[h.indexOf('Stato')]).toBe('Attivo'); expect(anna[h.indexOf('Data Uscita')]).toBeUndefined();
    expect(team.find(r => r[0] === 'Verdi Luca')[h.indexOf('Stato')]).toBe('Destaffato'); expect(team.find(r => r[0] === 'bianchi Gino')[h.indexOf('Stato')]).toBe('Attivo'); const cell = wb.Sheets.Team[XLSX.utils.encode_cell({ r: 1, c: h.indexOf('Data Ingresso') })]; expect(cell.t).toBe('d'); expect(cell.z).toBe('dd/mm/yyyy'); expect(anna[h.indexOf('Data Ingresso')]).toBeInstanceOf(Date);
  });
  test('i dati di dettaglio di ogni risorsa sono nelle loro colonne; chi non li ha ha la cella vuota', () => {
    const { team } = read(rows); const h = team[0]; expect(team[1][h.indexOf('SEDE')]).toBe('Roma'); expect(team[1][h.indexOf('Telelavoro')]).toBe('Sì'); expect(team[2][h.indexOf('SEDE')]).toBeUndefined(); expect(team[3][h.indexOf('SEDE')]).toBe('Milano');
  });
  test('un dato di dettaglio con lo stesso nome di una colonna fissa non la sovrascrive: si distingue', () => {
    const { headers } = detailHeaders([{ extra: { Note: 'x', 'e-mail': 'y', Altro: 'z' } }]); expect(headers).toEqual(['Note (dettaglio)', 'e-mail (dettaglio)', 'Altro']);
  });
  test('il foglio «Filtri» dice quante righe, se i destaffati sono inclusi, la ricerca e ogni filtro', () => {
    const { info } = read(rows.slice(0, 2), { filters: { ambito: ['PM', 'Collaudo'], dataUscita: ['01/01/2030'] }, search: 'ro', includeDestaffati: false }); const flat = Object.fromEntries(info.filter(r => r.length > 1)); expect(flat['Righe esportate']).toBe(2); expect(flat['Risorse destaffate']).toContain('escluse'); expect(flat.Ricerca).toBe('ro'); expect(flat['Filtro «Ambito»']).toBe('PM, Collaudo'); expect(flat['Filtro «Data Uscita»']).toBe('01/01/2030');
    expect(Object.fromEntries(read(rows, { includeDestaffati: true }).info.filter(r => r.length > 1))['Risorse destaffate']).toBe('incluse'); expect(Object.fromEntries(read(rows).info.filter(r => r.length > 1)).Filtri).toBe('nessuno');
  });
  test('intestazione bloccata, filtro automatico del foglio e larghezze', () => { const { wb } = read(rows); expect(wb.Sheets.Team['!autofilter'].ref).toMatch(/^A1:[A-Z]+5$/); expect(wb.Sheets.Team['!views'][0]).toMatchObject({ state: 'frozen', ySplit: 1 }); expect(wb.Sheets.Team['!cols'].every(c => c.wch >= 10)).toBe(true); });
  test('nessuna riga: il file ha solo l\'intestazione, senza errori', () => { const { team } = read([]); expect(team).toHaveLength(1); });
  test('il file si scrive davvero come .xlsx e si rilegge identico', () => { const bytes = XLSX.write(buildTeamWorkbook(rows, { now: new Date(), today }), { type: 'array', bookType: 'xlsx', cellDates: true }); const back = XLSX.read(bytes, { type: 'array', cellDates: true }); expect(XLSX.utils.sheet_to_json(back.Sheets.Team).map(r => r.Risorsa)).toEqual(names(rows)); });
  test('il nome del file ha la data', () => { expect(exportFileName(new Date('2026-06-05T10:00:00'))).toBe('Team 20260605.xlsx'); });
});

describe('foglio «Giornate» nel file esportato', () => {
  const list = [{ id: 1, risorsa: 'Rossi Anna', ambito: 'PM', cor: 600 }, { id: 2, risorsa: 'Verdi Luca', ambito: 'X', cor: null }, { id: 3, risorsa: 'Senza Giornate', cor: 100 }];
  const efforts = [{ memberId: 1, month: '2026-03', days: 7 }, { memberId: 1, month: '2026-05', days: 3.5 }, { memberId: 2, month: '2026-03', days: 2 }, { memberId: 99, month: '2026-03', days: 50 }];
  const sheetRows = (rows, e) => XLSX.utils.sheet_to_json(buildEffortSheet(rows, e), { header: 1 });
  test('una riga per risorsa con giornate, un mese per colonna, totale e costo (giornate x COR)', () => {
    const out = sheetRows(list, efforts); expect(out[0]).toEqual(['Risorsa', 'Ambito', 'COR (€)', '2026-03', '2026-05', 'Totale giornate', 'Costo totale (€)']); expect(out[1]).toEqual(['Rossi Anna', 'PM', 600, 7, 3.5, 10.5, 6300]); expect(out).toHaveLength(3);
  });
  test('senza COR il costo è vuoto (non zero); chi non ha giornate non c\'è; le risorse non esportate non entrano', () => {
    const out = sheetRows(list, efforts); expect(out[2][0]).toBe('Verdi Luca'); expect(out[2][2]).toBeUndefined(); expect(out[2][5]).toBe(2); expect(out[2][6]).toBeUndefined(); expect(out.some(r => r[0] === 'Senza Giornate')).toBe(false); expect(sheetRows([list[0]], efforts)).toHaveLength(2);
  });
  test('senza giornate il foglio non c\'è, e nel file compare solo se ci sono', () => {
    expect(buildEffortSheet(list, [])).toBeNull(); expect(buildEffortSheet([], efforts)).toBeNull(); expect(buildTeamWorkbook(list, { now: new Date(), today }).SheetNames).toEqual(['Team', 'Filtri']); expect(buildTeamWorkbook(list, { now: new Date(), today, efforts }).SheetNames).toEqual(['Team', 'Filtri', 'Giornate']);
  });
});
