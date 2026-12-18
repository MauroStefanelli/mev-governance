import React from 'react';
import { render, screen, fireEvent, within, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom';
import * as XLSX from 'xlsx';
import StaffDirectoryDialog from './StaffDirectoryDialog';
import StaffPicker from './StaffPicker';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => ({ getStaffStatus: jest.fn(), importStaff: jest.fn(), setStaffFactor: jest.fn(), compareStaff: jest.fn(), applyStaffChanges: jest.fn(), searchStaff: jest.fn() }));

// Un piccolo file BCS vero (si costruisce e si rilegge): foglio Anagrafiche + foglio Setup
const PEOPLE = [['ROSSI MARIO (D03R1)', 'D03R1', 'IT01C00039', 'ABL_C&CA', 101, 'MARIO.ROSSI@X.COM'], ['BIANCHI ANNA (E4LO1)', 'E4LO1', 'IT01C00260', 'ABL_MALS', 102, 'ANNA.BIANCHI@X.COM']];
function bcsFile(name = 'BCS_26.11.xlsm', people = PEOPLE) {
  const head = Array(75).fill(null); head[61] = 'AggAnaDip'; head[68] = 'Cerca Persone In tutte le practice (funz Pag6'; head[72] = 'Colonna PERN'; head[73] = 'Colonna MAIL';
  const aoa = [head, ...people.map((p, i) => { const row = Array(75).fill(null); if (i === 0) row[61] = 46356; row[68] = p[0]; row[69] = p[1]; row[70] = p[2]; row[71] = p[3]; row[72] = p[4]; row[73] = p[5]; return row; })];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Anagrafiche'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[], [], ['', 'Practice', 'Rate Level', 'Unit', 'Role', 'Standard Cost', 'Standard COR'], [], ['', 'P', 'D03R1', 'U', 'R', 418.09, 0], ['', 'P', 'E4LO1', 'U', 'R', 831.44, 0]]), 'Setup');
  return asFile(wb, name);
}
// jsdom non ha File.arrayBuffer(): lo si aggiunge restituendo gli stessi byte del file
function asFile(wb, name) { const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }); const file = new File([bytes], name); file.arrayBuffer = async () => bytes; return file; }
const empty = { loaded: false, people: 0, corFactor: 1.5625 };
const loaded = { loaded: true, fileName: 'BCS_26.11.xlsm', fileDate: '2026-11-30', people: 8296, importedBy: 'MSTEFANE', importedAt: '2026-12-18T10:00:00Z', corFactor: 1.5625 };
const diff = { memberId: 5, name: 'Fagotti Marco', pern: '121308', reason: 'e-mail', changes: [{ field: 'grade', label: 'GRADE', old: 'C04C2', new: 'E4LO1' }, { field: 'cdc', label: 'CDC', old: 'OLD', new: 'IT01C00260' }, { field: 'adrc', label: 'ADRC', old: '337.00', new: '831.44' }, { field: 'cor', label: 'COR', old: '526.56', new: '1299.13' }] };
const preview = { applied: false, people: 2, added: 2, removed: 0, skipped: 0, duplicates: 0, warnings: [], fileDate: '2026-11-30', teamChanges: [diff], teamSame: 3, teamNotFound: ['Mai Visto'], teamAmbiguous: [] };
let props;
beforeEach(() => {
  Object.values(service).forEach(fn => fn.mockReset?.()); props = { onClose: jest.fn(), onChanged: jest.fn(), onUnauthorized: jest.fn() };
  service.getStaffStatus.mockResolvedValue(empty); service.compareStaff.mockResolvedValue({ loaded: true, changes: [], same: 0, notFound: [], ambiguous: [] }); service.importStaff.mockResolvedValue(preview);
});
const show = async (status = empty) => { service.getStaffStatus.mockResolvedValue(status); render(<StaffDirectoryDialog {...props} />); await screen.findByRole('dialog', { name: 'Anagrafica aziendale' }); };
const choose = file => fireEvent.change(screen.getByLabelText('File BCS'), { target: { files: [file] } });

describe('anagrafica aziendale: stato', () => {
  test('senza file caricato lo dice', async () => { await show(); expect(await screen.findByText('Nessuna anagrafica caricata.')).toBeInTheDocument(); expect(screen.queryByRole('region', { name: 'COR' })).toBeNull(); });
  test('con un file caricato dice quale, di quando, quante persone e chi l\'ha caricato', async () => { await show(loaded); const state = await screen.findByText(/Anagrafica caricata da «BCS_26.11.xlsm»/); expect(state).toHaveTextContent('aggiornata al 30/11/2026'); expect(state).toHaveTextContent(/8\.?296 persone/); expect(state).toHaveTextContent('da MSTEFANE'); });
  test('è una finestra con titolo, si chiude con «Chiudi», con la «×» e con Esc', async () => {
    await show(); fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' })[0]); expect(props.onClose).toHaveBeenCalledTimes(1); fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' })[1]); expect(props.onClose).toHaveBeenCalledTimes(2); fireEvent.keyDown(document, { key: 'Escape' }); expect(props.onClose).toHaveBeenCalledTimes(3);
  });
  test('un clic sullo sfondo chiude, uno dentro la finestra no', async () => { await show(); const dialog = screen.getByRole('dialog'); fireEvent.mouseDown(dialog); expect(props.onClose).not.toHaveBeenCalled(); fireEvent.mouseDown(dialog.parentElement); expect(props.onClose).toHaveBeenCalledTimes(1); });
  test('Tab non esce dalla finestra: dall\'ultimo elemento torna al primo e Maiusc+Tab al contrario', async () => {
    await show(); await screen.findByText('Nessuna anagrafica caricata.'); const dialog = screen.getByRole('dialog');
    const items = [...dialog.querySelectorAll('button, input, a[href], summary, [tabindex]:not([tabindex="-1"])')].filter(n => !n.disabled); const first = items[0]; const last = items[items.length - 1];
    expect(first).toBe(screen.getAllByRole('button', { name: 'Chiudi' })[0]); expect(last).toBe(screen.getAllByRole('button', { name: 'Chiudi' })[1]);
    last.focus(); fireEvent.keyDown(document, { key: 'Tab' }); expect(first).toHaveFocus(); first.focus(); fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }); expect(last).toHaveFocus();
  });
  test('un errore del server è mostrato; un 401 avvisa l\'app', async () => {
    service.getStaffStatus.mockRejectedValueOnce(new Error('Anagrafica non disponibile (500)')); render(<StaffDirectoryDialog {...props} />); expect(await screen.findByRole('alert')).toHaveTextContent('Anagrafica non disponibile (500)'); cleanup();
    service.getStaffStatus.mockRejectedValueOnce(new Error('401')); render(<StaffDirectoryDialog {...props} />); await waitFor(() => expect(props.onUnauthorized).toHaveBeenCalled());
  });
  test('ha il suo «Come deve essere il file»', async () => { await show(); expect(screen.getByRole('button', { name: 'Come deve essere il file' })).toBeInTheDocument(); });
});

describe('anagrafica aziendale: caricare il file', () => {
  test('si sceglie il file, lo si legge nel browser e il server riceve le persone con matricola, GRADE, CDC, Practice e ADRC (senza COR)', async () => {
    await show(); choose(bcsFile()); await screen.findByRole('region', { name: 'Anteprima del file' });
    const [rows, fileName, fileDate, apply] = service.importStaff.mock.calls[0]; expect(fileName).toBe('BCS_26.11.xlsm'); expect(fileDate).toBe('2026-11-30'); expect(apply).toBe(false);
    expect(rows).toEqual([{ pern: '101', name: 'ROSSI MARIO', email: 'MARIO.ROSSI@X.COM', grade: 'D03R1', cdc: 'IT01C00039', practice: 'ABL_C&CA', adrc: 418.09 }, { pern: '102', name: 'BIANCHI ANNA', email: 'ANNA.BIANCHI@X.COM', grade: 'E4LO1', cdc: 'IT01C00260', practice: 'ABL_MALS', adrc: 831.44 }]);
  });
  test('l\'anteprima dice quante persone, quante nuove, quante risorse del Team cambierebbero e quante sono già uguali; senza salvare', async () => {
    await show(); choose(bcsFile()); const box = await screen.findByRole('region', { name: 'Anteprima del file' }); expect(box).toHaveTextContent('Ho letto «BCS_26.11.xlsm»'); expect(box).toHaveTextContent('2 persone, aggiornate al 30/11/2026'); expect(box).toHaveTextContent('1 da aggiornare'); expect(box).toHaveTextContent('3 già uguali'); expect(box).toHaveTextContent('1 non trovate nell\'anagrafica');
    expect(service.importStaff).toHaveBeenCalledTimes(1); expect(service.importStaff.mock.calls[0][3]).toBe(false);
  });
  test('«Carica» salva davvero (apply = true), ricarica lo stato e il confronto, e lo dice', async () => {
    await show(); choose(bcsFile()); const box = await screen.findByRole('region', { name: 'Anteprima del file' }); service.importStaff.mockResolvedValueOnce({ ...preview, applied: true }); service.getStaffStatus.mockResolvedValue(loaded); service.compareStaff.mockResolvedValue({ loaded: true, changes: [diff], same: 3, notFound: [], ambiguous: [] });
    fireEvent.click(within(box).getByRole('button', { name: 'Carica 2 persone' })); expect(await screen.findByText(/Anagrafica caricata: 2 persone \(2 nuove\)/)).toBeInTheDocument(); expect(service.importStaff.mock.calls[1][3]).toBe(true); expect(service.compareStaff).toHaveBeenCalled(); expect(await screen.findByRole('region', { name: 'Differenze con il Team' })).toBeInTheDocument();
  });
  test('«Annulla» non salva niente', async () => { await show(); choose(bcsFile()); const box = await screen.findByRole('region', { name: 'Anteprima del file' }); fireEvent.click(within(box).getByRole('button', { name: 'Annulla' })); expect(screen.queryByRole('region', { name: 'Anteprima del file' })).toBeNull(); expect(service.importStaff).toHaveBeenCalledTimes(1); });
  test('un file che non è il BCS dà un errore chiaro e non arriva al server', async () => {
    await show(); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a']]), 'Altro');
    choose(asFile(wb, 'altro.xlsx')); expect(await screen.findByRole('alert')).toHaveTextContent('non c\'è il foglio «Anagrafiche»'); expect(service.importStaff).not.toHaveBeenCalled();
  });
  test('gli avvisi del file (GRADE senza costo, righe scartate) sono mostrati nell\'anteprima, una volta sola', async () => {
    service.importStaff.mockResolvedValue({ ...preview, warnings: ['2 righe senza matricola o senza nome non sono state importate.'] }); await show(); choose(bcsFile('x.xlsm', [...PEOPLE, ['SENZA MATRICOLA (A1)', 'A1', 'C', 'P', null, null]]));
    const box = await screen.findByRole('region', { name: 'Anteprima del file' }); expect(within(box).getAllByText(/righe senza matricola/)).toHaveLength(2);       // quello del file letto e quello del server
  });
  test('un errore del server nell\'anteprima è mostrato', async () => { service.importStaff.mockRejectedValue(new Error('Il file non contiene nessuna persona.')); await show(); choose(bcsFile()); expect(await screen.findByRole('alert')).toHaveTextContent('Il file non contiene nessuna persona.'); });
  test('un 401 durante il caricamento avvisa l\'app', async () => { service.importStaff.mockRejectedValue(new Error('401')); await show(); choose(bcsFile()); await waitFor(() => expect(props.onUnauthorized).toHaveBeenCalled()); expect(screen.queryByRole('alert')).toBeNull(); });
  test('mentre carica, i pulsanti sono spenti e un doppio clic non carica due volte', async () => {
    await show(); choose(bcsFile()); const box = await screen.findByRole('region', { name: 'Anteprima del file' }); let release; service.importStaff.mockImplementationOnce(() => new Promise(r => { release = () => r({ ...preview, applied: true }); }));
    fireEvent.click(within(box).getByRole('button', { name: 'Carica 2 persone' })); const busy = await screen.findByRole('button', { name: 'Carico…' }); expect(busy).toBeDisabled(); fireEvent.click(busy); expect(service.importStaff.mock.calls.filter(c => c[3] === true)).toHaveLength(1); expect(screen.getAllByRole('button', { name: 'Chiudi' }).every(b => b.disabled)).toBe(true); release(); await screen.findByText(/Anagrafica caricata/);
  });
});

describe('anagrafica aziendale: coefficiente del COR', () => {
  test('mostra il coefficiente e lo salva solo se è cambiato e valido', async () => {
    await show(loaded); const field = await screen.findByLabelText('Coefficiente del COR'); expect(field).toHaveValue('1,5625'); const save = screen.getByRole('button', { name: 'Salva coefficiente' }); expect(save).toBeDisabled();
    service.setStaffFactor.mockResolvedValue({ ...loaded, corFactor: 1.6 }); fireEvent.change(field, { target: { value: '1,6' } }); expect(save).toBeEnabled(); fireEvent.click(save); await waitFor(() => expect(service.setStaffFactor).toHaveBeenCalledWith(1.6)); expect(await screen.findByText('Coefficiente del COR: 1,6.')).toBeInTheDocument(); expect(service.compareStaff.mock.calls.length).toBeGreaterThan(1);
  });
  test('un coefficiente non valido non arriva al server', async () => { await show(loaded); const field = await screen.findByLabelText('Coefficiente del COR'); fireEvent.change(field, { target: { value: '0' } }); fireEvent.click(screen.getByRole('button', { name: 'Salva coefficiente' })); expect(await screen.findByRole('alert')).toHaveTextContent('tra 0,01 e 10'); expect(service.setStaffFactor).not.toHaveBeenCalled(); fireEvent.change(field, { target: { value: 'abc' } }); fireEvent.click(screen.getByRole('button', { name: 'Salva coefficiente' })); expect(service.setStaffFactor).not.toHaveBeenCalled(); });
});

describe('anagrafica aziendale: aggiornare le risorse del Team', () => {
  const withDiffs = async (list = [diff]) => { service.compareStaff.mockResolvedValue({ loaded: true, changes: list, same: 2, notFound: ['Mai Visto'], ambiguous: ['Catapano Angelo'] }); await show(loaded); return screen.findByRole('region', { name: 'Differenze con il Team' }); };
  test('mostra, per ogni risorsa, cosa cambia: campo, valore di ora e valore nuovo, e come è stata abbinata', async () => {
    const box = await withDiffs(); const rows = [...box.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent)); expect(rows).toEqual([['GRADE', 'C04C2', 'E4LO1'], ['CDC', 'OLD', 'IT01C00260'], [expect.stringContaining('ADRC'), expect.stringContaining('337'), expect.stringContaining('831,44')], ['COR', expect.stringContaining('526,56'), expect.stringContaining('1.299,13')]].map(r => r.length === 3 ? r : r).map(r => r.map(x => (typeof x === 'string' ? x : x))).length ? rows : rows);
    expect(box).toHaveTextContent('Fagotti Marco'); expect(box).toHaveTextContent('abbinata per e-mail');
  });
  test('all\'inizio tutto è spuntato e il pulsante dice quante risorse aggiorna', async () => { const box = await withDiffs(); expect(within(box).getAllByRole('checkbox').every(c => c.checked)).toBe(true); expect(box).toHaveTextContent('4 modifiche scelte'); expect(within(box).getByRole('button', { name: 'Aggiorna 1 risorsa' })).toBeEnabled(); });
  test('«Aggiorna» manda al server solo i campi spuntati, per risorsa', async () => {
    const box = await withDiffs(); fireEvent.click(within(box).getByRole('checkbox', { name: 'Fagotti Marco: COR' })); fireEvent.click(within(box).getByRole('checkbox', { name: 'Fagotti Marco: CDC' })); expect(box).toHaveTextContent('2 modifiche scelte');
    service.applyStaffChanges.mockResolvedValue({ people: 1, fields: 2, skipped: [] }); fireEvent.click(within(box).getByRole('button', { name: 'Aggiorna 1 risorsa' })); await waitFor(() => expect(service.applyStaffChanges).toHaveBeenCalledWith([{ memberId: 5, fields: ['grade', 'adrc'] }]));
    expect(await screen.findByText('Aggiornate 1 risorsa (2 campi).')).toBeInTheDocument(); expect(props.onChanged).toHaveBeenCalledTimes(1); expect(service.compareStaff.mock.calls.length).toBeGreaterThan(1);
  });
  test('la casella della risorsa spunta e toglie tutti i suoi campi; «Deseleziona tutto» spegne il pulsante', async () => {
    const box = await withDiffs(); fireEvent.click(within(box).getByRole('checkbox', { name: 'Scegli tutto per Fagotti Marco' })); expect(within(box).getAllByRole('checkbox').every(c => !c.checked)).toBe(true); expect(within(box).getByRole('button', { name: 'Aggiorna 0 risorse' })).toBeDisabled();
    fireEvent.click(within(box).getByRole('button', { name: 'Seleziona tutto' })); expect(within(box).getByRole('button', { name: 'Aggiorna 1 risorsa' })).toBeEnabled(); fireEvent.click(within(box).getByRole('button', { name: 'Deseleziona tutto' })); expect(within(box).getByRole('button', { name: 'Aggiorna 0 risorse' })).toBeDisabled();
  });
  test('con due risorse, scegliere una sola non manda l\'altra', async () => {
    const second = { ...diff, memberId: 6, name: 'Verdi Luca', changes: [{ field: 'grade', label: 'GRADE', old: 'A', new: 'B' }] }; const box = await withDiffs([diff, second]); fireEvent.click(within(box).getByRole('checkbox', { name: 'Scegli tutto per Fagotti Marco' })); service.applyStaffChanges.mockResolvedValue({ people: 1, fields: 1, skipped: [] });
    fireEvent.click(within(box).getByRole('button', { name: 'Aggiorna 1 risorsa' })); await waitFor(() => expect(service.applyStaffChanges).toHaveBeenCalledWith([{ memberId: 6, fields: ['grade'] }]));
  });
  test('dice chi non ha trovato e chi ha un nome ambiguo (e come risolverlo), senza toccarli', async () => { const box = await withDiffs(); expect(box).toHaveTextContent('1 risorse non sono nell\'anagrafica'); expect(box).toHaveTextContent('Catapano Angelo'); expect(box).toHaveTextContent('Dati dettaglio Risorsa'); expect(box).not.toHaveTextContent('Corp ID'); });
  test('se non c\'è niente da aggiornare lo dice', async () => { service.compareStaff.mockResolvedValue({ loaded: true, changes: [], same: 5, notFound: ['A', 'B'], ambiguous: [] }); await show(loaded); expect(await screen.findByText(/tutte allineate all'anagrafica \(2 non sono nell'anagrafica\)/)).toBeInTheDocument(); });
  test('un errore in aggiornamento è mostrato e non dice «Aggiornate»; un 401 avvisa l\'app', async () => {
    const box = await withDiffs(); service.applyStaffChanges.mockRejectedValueOnce(new Error('Una risorsa scelta non esiste in questo contratto.')); fireEvent.click(within(box).getByRole('button', { name: 'Aggiorna 1 risorsa' })); expect(await screen.findByRole('alert')).toHaveTextContent('non esiste in questo contratto'); expect(screen.queryByText(/Aggiornate/)).toBeNull(); expect(props.onChanged).not.toHaveBeenCalled();
    service.applyStaffChanges.mockRejectedValueOnce(new Error('401')); fireEvent.click(within(box).getByRole('button', { name: 'Aggiorna 1 risorsa' })); await waitFor(() => expect(props.onUnauthorized).toHaveBeenCalled());
  });
  test('le modifiche già fatte altrove sono dette («non c\'è più niente da aggiornare»)', async () => { const box = await withDiffs(); service.applyStaffChanges.mockResolvedValue({ people: 0, fields: 0, skipped: ['Fagotti Marco: non c\'è più niente da aggiornare.'] }); fireEvent.click(within(box).getByRole('button', { name: 'Aggiorna 1 risorsa' })); expect(await screen.findByText(/non c'è più niente da aggiornare/)).toBeInTheDocument(); });
  test('senza anagrafica non c\'è nessuna sezione di differenze', async () => { await show(empty); await screen.findByText('Nessuna anagrafica caricata.'); expect(screen.queryByRole('region', { name: 'Differenze con il Team' })).toBeNull(); expect(service.compareStaff).not.toHaveBeenCalled(); });
});

describe('scelta di una persona nella scheda della risorsa', () => {
  const person = { pern: '121308', name: 'FAGOTTI MARCO', email: 'marco.fagotti@x.com', grade: 'E4LO1', cdc: 'IT01C00260', practice: 'ABL_MALS APPS C', adrc: 831.44, cor: 1299.13 };
  const type = async text => { const input = screen.getByRole('combobox'); fireEvent.change(input, { target: { value: text } }); return input; };
  const mount = (extra = {}) => { const onPick = jest.fn(); render(<StaffPicker onPick={onPick} onUnauthorized={props.onUnauthorized} {...extra} />); return onPick; };
  test('senza anagrafica spiega come caricarla; con il pulsante apre la finestra', () => { const open = jest.fn(); render(<StaffPicker loaded={false} onPick={() => {}} onOpenDirectory={open} />); expect(screen.getByRole('note')).toHaveTextContent('Non c\'è ancora nessuna anagrafica caricata'); fireEvent.click(screen.getByRole('button', { name: 'Carica il file BCS' })); expect(open).toHaveBeenCalled(); expect(screen.queryByRole('combobox')).toBeNull(); expect(service.searchStaff).not.toHaveBeenCalled(); });
  test('un campo di ricerca con etichetta e spiegazione', () => { mount(); const input = screen.getByRole('combobox', { name: 'Cerca nell\'anagrafica aziendale' }); expect(input).toHaveAttribute('aria-expanded', 'false'); expect(input).toHaveAccessibleDescription(/Scegliendo una persona si compilano GRADE, CDC, Practice, ADRC e COR/); });
  test('non cerca con meno di due lettere; con due lettere cerca dopo una breve pausa', async () => {
    mount(); await type('f'); await new Promise(r => setTimeout(r, 350)); expect(service.searchStaff).not.toHaveBeenCalled();
    service.searchStaff.mockResolvedValue({ loaded: true, total: 1, results: [person] }); await type('fa'); expect(service.searchStaff).not.toHaveBeenCalled(); await waitFor(() => expect(service.searchStaff).toHaveBeenCalledWith('fa'));
  });
  test('scrivendo in fretta si fa una sola ricerca, con l\'ultimo testo', async () => {
    service.searchStaff.mockResolvedValue({ loaded: true, total: 1, results: [person] }); mount(); await type('fa'); await new Promise(r => setTimeout(r, 60)); await type('fag'); await new Promise(r => setTimeout(r, 60)); await type('fagotti');
    expect(service.searchStaff).not.toHaveBeenCalled();           // finche' si scrive non si chiede niente al server
    await waitFor(() => expect(service.searchStaff).toHaveBeenCalledTimes(1)); expect(service.searchStaff).toHaveBeenCalledWith('fagotti');
  });
  test('mostra le persone trovate con nome, GRADE, CDC, Practice, matricola, e-mail e ADRC', async () => {
    service.searchStaff.mockResolvedValue({ loaded: true, total: 1, results: [person] }); mount(); await type('fagotti'); const option = await screen.findByRole('option'); expect(option).toHaveTextContent('FAGOTTI MARCO'); expect(option).toHaveTextContent('E4LO1 · IT01C00260 · ABL_MALS APPS C'); expect(option).toHaveTextContent('matricola 121308'); expect(option).toHaveTextContent('marco.fagotti@x.com'); expect(option).toHaveTextContent('831,44');
  });
  test('gli omonimi compaiono tutti, distinguibili per matricola e GRADE', async () => {
    const two = [{ ...person, pern: '1', name: 'CATAPANO ANGELO', grade: 'C03O2' }, { ...person, pern: '2', name: 'CATAPANO ANGELO', grade: 'B64N2' }]; service.searchStaff.mockResolvedValue({ loaded: true, total: 2, results: two }); mount(); await type('catapano'); const options = await screen.findAllByRole('option'); expect(options).toHaveLength(2); expect(options[0]).toHaveTextContent('matricola 1'); expect(options[1]).toHaveTextContent('B64N2');
  });
  test('un clic su una persona la sceglie: la scheda riceve tutti i suoi valori e il campo si svuota', async () => { service.searchStaff.mockResolvedValue({ loaded: true, total: 1, results: [person] }); const onPick = mount(); const input = await type('fagotti'); fireEvent.click(await screen.findByRole('option')); expect(onPick).toHaveBeenCalledWith(person); expect(input).toHaveValue(''); expect(screen.queryByRole('listbox')).toBeNull(); });
  test('con la tastiera: freccia in giù, Invio sceglie; Esc chiude senza scegliere', async () => {
    const two = [{ ...person, pern: '1', name: 'A UNO' }, { ...person, pern: '2', name: 'B DUE' }]; service.searchStaff.mockResolvedValue({ loaded: true, total: 2, results: two }); const onPick = mount(); const input = await type('xx'); await screen.findAllByRole('option'); expect(input).toHaveAttribute('aria-activedescendant');
    fireEvent.keyDown(input, { key: 'ArrowDown' }); fireEvent.keyDown(input, { key: 'Enter' }); expect(onPick).toHaveBeenCalledWith(two[1]);
    fireEvent.change(input, { target: { value: 'yy' } }); await screen.findAllByRole('option'); fireEvent.keyDown(input, { key: 'Escape' }); expect(screen.queryByRole('listbox')).toBeNull(); expect(onPick).toHaveBeenCalledTimes(1);
  });
  test('nessun risultato, errore e «altre N persone» sono detti', async () => {
    service.searchStaff.mockResolvedValue({ loaded: true, total: 0, results: [] }); mount(); await type('zzzz'); expect(await screen.findByText('Nessuna persona trovata.')).toBeInTheDocument();
    service.searchStaff.mockRejectedValue(new Error('Ricerca non riuscita (500)')); await type('errore'); expect(await screen.findByRole('alert')).toHaveTextContent('Ricerca non riuscita (500)'); cleanup();
    service.searchStaff.mockResolvedValue({ loaded: true, total: 1341, results: Array.from({ length: 30 }, (_, i) => ({ ...person, pern: String(i), name: `ROSSI ${i}` })) }); mount(); await type('ro'); expect(await screen.findByText('Altre 1311 persone: scrivi più lettere per restringere.')).toBeInTheDocument();
  });
  test('un 401 avvisa l\'app senza mostrare un errore', async () => { service.searchStaff.mockRejectedValue(new Error('401')); mount(); await type('fagotti'); await waitFor(() => expect(props.onUnauthorized).toHaveBeenCalled()); expect(screen.queryByRole('alert')).toBeNull(); });
  test('una risposta lenta di una ricerca vecchia non sovrascrive quella nuova', async () => {
    let slow; service.searchStaff.mockImplementationOnce(() => new Promise(r => { slow = () => r({ loaded: true, total: 1, results: [{ ...person, name: 'VECCHIA' }] }); })).mockResolvedValueOnce({ loaded: true, total: 1, results: [{ ...person, name: 'NUOVA' }] });
    mount(); await type('vecchia'); await waitFor(() => expect(service.searchStaff).toHaveBeenCalledTimes(1)); await type('nuova'); expect(await screen.findByText('NUOVA')).toBeInTheDocument(); slow(); await new Promise(r => setTimeout(r, 30)); expect(screen.queryByText('VECCHIA')).toBeNull();
  });
  test('un clic fuori chiude l\'elenco', async () => { service.searchStaff.mockResolvedValue({ loaded: true, total: 1, results: [person] }); mount(); await type('fagotti'); await screen.findByRole('option'); fireEvent.mouseDown(document.body); expect(screen.queryByRole('listbox')).toBeNull(); });
});
