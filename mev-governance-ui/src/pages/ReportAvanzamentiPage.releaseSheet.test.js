import React from 'react';
import * as XLSX from 'xlsx';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import ReportAvanzamentiPage from './ReportAvanzamentiPage';

jest.mock('../services/mevService', () => new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : (service_mocks[name] ??= jest.fn(async () => []))) }));
const service_mocks = {};

// L'app ha la release «R.27.01»; nel file Excel il foglio si chiama «R.27_01» (o altro). L'import deve trovarlo e dire cosa ha fatto.
const mev = [{ id: 101, excelId: 101, goTo: '145480', applicativo: 'NPSO', descrizione: 'Add-on collaudo', stato: 'Approvato', releaseExcel: 'R.27.01', importoExcel: 100 },
  { id: 102, excelId: 102, goTo: '146023', applicativo: 'ILP', descrizione: 'Invio prenotazione', stato: 'Approvato', releaseExcel: 'R.27.01', importoExcel: 50 }];
const workbookFile = sheets => {
  const wb = XLSX.utils.book_new();
  Object.entries(sheets).forEach(([name, rows]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name));
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }); return new File([bytes], 'avanzamenti.xlsx', { type: 'application/octet-stream' });
};
const sheetRows = [['GOTO', 'Requisito', 'Sviluppo'], ['145480', 80, 50], ['146023', 100, 25]];
const mount = async (release = 'R.27.01') => {
  Object.keys(service_mocks).forEach(key => delete service_mocks[key]); localStorage.clear(); localStorage.setItem('reportAvanzamenti_release_1', release);
  service_mocks.getMevList = jest.fn(async () => mev); service_mocks.getRtiSocieta = jest.fn(async () => []);
  service_mocks.getReleaseSchedules = jest.fn(async () => ({ records: [{ id: 'a', title: release }] })); service_mocks.getReleaseProgress = jest.fn(async () => []);
  const view = render(<ReportAvanzamentiPage ambienteId="1" role="Admin" roles={['Admin']} />); await screen.findByText('145480'); return view;
};
const upload = async file => { const input = document.querySelector('input[type=file][accept*=xlsx]'); fireEvent.change(input, { target: { files: [file] } }); };

test('il foglio «R.27_01» del file viene letto per la release «R.27.01» e l\'anteprima lo dice', async () => {
  await mount(); await upload(workbookFile({ Indice: [['x']], 'R.27_01': sheetRows }));
  expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.queryByText(/non trovato nel file/)).toBeNull();
  expect(screen.getByText('R.27_01', { selector: 'strong' })).toBeInTheDocument(); expect(screen.getByText(/Applica 2 righe/)).toBeInTheDocument();
  expect(screen.getByRole('note')).toHaveTextContent('Il foglio del file si chiama «R.27_01» e la release scelta è «R.27.01»');
});
test('un foglio con il nome identico non mostra nessuna nota (non c\'è nulla da segnalare)', async () => {
  await mount(); await upload(workbookFile({ 'R.27.01': sheetRows })); expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.queryByRole('note')).toBeNull(); expect(screen.getByText(/Applica 2 righe/)).toBeInTheDocument();
});
test('con le maiuscole diverse il nome è considerato identico', async () => { await mount(); await upload(workbookFile({ 'r.27.01': sheetRows })); expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.queryByRole('note')).toBeNull(); });
test('e al contrario: l\'app ha la release «R.27_01» (e le sue MEV la scrivono così) e il foglio è «R.27.01»', async () => {
  const saved = mev.map(row => ({ ...row })); mev.forEach(row => { row.releaseExcel = 'R.27_01'; });
  try { await mount('R.27_01'); await upload(workbookFile({ 'R.27.01': sheetRows })); expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.getByRole('note')).toHaveTextContent('la release scelta è «R.27_01»'); }
  finally { mev.forEach((row, i) => { row.releaseExcel = saved[i].releaseExcel; }); }
});
test('con più fogli simili usa quello giusto: R.27_10 e R.27_01_EXTRA non si scambiano per R.27.01', async () => {
  await mount(); await upload(workbookFile({ 'R.27_10': [['GOTO', 'Requisito'], ['145480', 10]], 'R.27_01_EXTRA': [['GOTO', 'Requisito'], ['145480', 20]], 'R.27_01': sheetRows }));
  expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.getByText('R.27_01', { selector: 'strong' })).toBeInTheDocument(); expect(screen.getByText(/Applica 2 righe/)).toBeInTheDocument();
});
test('se nel file c\'è solo un\'altra release l\'import dice che il foglio non c\'è, e quali fogli ci sono', async () => {
  await mount(); await upload(workbookFile({ 'R.27_10': sheetRows, 'R.26_05': sheetRows }));
  expect(await screen.findByText(/Foglio "R.27.01" non trovato nel file/)).toBeInTheDocument(); expect(screen.getByText(/Fogli disponibili: R.27_10, R.26_05/)).toBeInTheDocument(); expect(screen.queryByText('Anteprima Import Excel')).toBeNull();
});
test('applicando l\'import i valori del foglio arrivano alle righe della release (non si perde nulla per il nome diverso)', async () => {
  await mount(); await upload(workbookFile({ 'R.27_01': sheetRows })); fireEvent.click(await screen.findByRole('button', { name: /Applica 2 righe/ }));
  expect(await screen.findByText(/Importate 2 righe/)).toBeInTheDocument();
});

// ---------------------------------------------------------------- «Tutte le release»
describe('importare dal file con «Tutte le release» selezionato', () => {
  const allMev = [
    { id: 201, excelId: 201, goTo: '145480', applicativo: 'NPSO', descrizione: 'Add-on collaudo', stato: 'Approvato', releaseExcel: 'R.27.01', importoExcel: 100 },
    { id: 202, excelId: 202, goTo: '146023', applicativo: 'ILP', descrizione: 'Invio prenotazione', stato: 'Approvato', releaseExcel: 'R.26.05', importoExcel: 50 },
    { id: 203, excelId: 203, goTo: '147000', applicativo: 'SAP', descrizione: 'Terza', stato: 'Approvato', releaseExcel: 'R.26.03_EXTRA', importoExcel: 20 },
    { id: 204, excelId: 204, goTo: '148000', applicativo: 'BEP', descrizione: 'Quarta', stato: 'Approvato', releaseExcel: 'R.26.03', importoExcel: 20 },
  ];
  const releaseNames = ['R.27.01', 'R.26.05', 'R.26.03_EXTRA', 'R.26.03'];
  const mountAll = async () => {
    Object.keys(service_mocks).forEach(key => delete service_mocks[key]); localStorage.clear(); localStorage.setItem('reportAvanzamenti_release_1', '__ALL__');
    service_mocks.getMevList = jest.fn(async () => allMev); service_mocks.getRtiSocieta = jest.fn(async () => []);
    service_mocks.getReleaseSchedules = jest.fn(async () => ({ records: releaseNames.map((title, i) => ({ id: `r${i}`, title })) })); service_mocks.getReleaseProgress = jest.fn(async () => []);
    service_mocks.putReleaseProgress = jest.fn(async () => ({}));
    const view = render(<ReportAvanzamentiPage ambienteId="1" role="Admin" roles={['Admin']} />); await screen.findByText('145480'); return view;
  };
  // il file del tuo caso reale, in piccolo: R.27_01 e R.26_05 scritti con il trattino basso, un foglio con suffisso che l'app non ha, e fogli che non sono release
  const realLikeFile = () => workbookFile({
    'R.27_01': [['GOTO', 'Requisito', 'Sviluppo'], ['145480', 80, 50]], 'R.26_05': [['GOTO', 'Requisito', 'Sviluppo'], ['146023', 100, 25]],
    'R.26.03_EXTRA': [['GOTO', 'Requisito', 'Sviluppo'], ['147000', 10, 5]], 'R.26.03': [['GOTO', 'Requisito'], ['148000', 70]],
    'R 26.07 _SAL': [['GOTO', 'Requisito'], ['145480', 1]], 'R 25.01 TEC': [['GOTO', 'Requisito'], ['145480', 2]], 'Release di Business': [['x']], 'Riferimenti Estate 2026': [['x']],
  });

  test('non cerca più un foglio chiamato «Tutte le release»: legge i fogli che sono release dell\'app', async () => {
    await mountAll(); await upload(realLikeFile()); expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.queryByText(/non trovato nel file/)).toBeNull(); expect(screen.getByText(/Applica 4 righe/)).toBeInTheDocument();
  });
  test('l\'anteprima mostra foglio per foglio quante righe ha abbinato, e per quale release dell\'app', async () => {
    await mountAll(); await upload(realLikeFile()); await screen.findByText('Anteprima Import Excel'); const lines = screen.getAllByTestId('sheet-line').map(line => line.textContent);
    expect(lines).toHaveLength(4); expect(lines.find(l => l.startsWith('R.27_01'))).toContain('per la release «R.27.01»'); expect(lines.find(l => l.startsWith('R.27_01'))).toContain('1 riga'); expect(lines.find(l => l.startsWith('R.26.03_EXTRA'))).toContain('1 riga'); expect(lines.find(l => l.startsWith('R.26.03_EXTRA'))).not.toContain('per la release');
  });
  test('i fogli che non sono una release dell\'app non si importano e sono elencati con il consiglio', async () => {
    await mountAll(); await upload(realLikeFile()); await screen.findByText('Anteprima Import Excel'); const note = screen.getByText(/Non importati, perché non sono una release che l’app conosce/);
    ['R 26.07 _SAL', 'R 25.01 TEC', 'Release di Business', 'Riferimenti Estate 2026'].forEach(name => expect(note).toHaveTextContent(`«${name}»`)); expect(note).toHaveTextContent('«+ Nuova»');
  });
  test('un foglio con suffisso si abbina SOLO alla release con quel suffisso: R.26.03_EXTRA non finisce in R.26.03 e viceversa', async () => {
    await mountAll(); await upload(realLikeFile()); await screen.findByText('Anteprima Import Excel'); const lines = screen.getAllByTestId('sheet-line');
    const extra = lines.find(l => l.textContent.startsWith('R.26.03_EXTRA')); const base = lines.find(l => l.textContent.startsWith('R.26.03') && !l.textContent.startsWith('R.26.03_EXTRA'));
    expect(extra).toHaveTextContent('1 riga'); expect(base).toHaveTextContent('1 riga'); expect(extra).not.toHaveTextContent('non trovat'); expect(base).not.toHaveTextContent('non trovat');       // 147000 (EXTRA) e 148000 (base) sono ognuno nella sua release
  });
  test('se due fogli equivalenti (R.26.05 e R.26_05) contengono la STESSA MEV, la riga si conta una volta sola: vale il primo', async () => {
    await mountAll(); await upload(workbookFile({ 'R.26.05': [['GOTO', 'Requisito'], ['146023', 10]], 'R.26_05': [['GOTO', 'Requisito'], ['146023', 99]] }));
    await screen.findByText('Anteprima Import Excel'); expect(screen.getByText(/Applica 1 righe/)).toBeInTheDocument(); expect(screen.getByText(/Requisito: 10/)).toBeInTheDocument(); expect(screen.queryByText(/Requisito: 99/)).toBeNull();
  });
  test('nell\'elenco delle righe da importare ogni riga dice a quale release dell\'app appartiene', async () => {
    await mountAll(); await upload(workbookFile({ 'R.27_01': [['GOTO', 'Requisito'], ['145480', 80]], 'R.26_05': [['GOTO', 'Requisito'], ['146023', 100]] })); await screen.findByText('Anteprima Import Excel');
    const lines = screen.getAllByText(/Requisito:/).map(el => el.closest('div').textContent); expect(lines.find(t => t.includes('Requisito: 80'))).toContain('R.27.01'); expect(lines.find(t => t.includes('Requisito: 100'))).toContain('R.26.05'); expect(lines.find(t => t.includes('Requisito: 80'))).not.toContain('R.27_01');
  });
  test('un GoTo scritto in un foglio di un\'altra release non si abbina alla MEV di quella release', async () => {
    await mountAll(); await upload(workbookFile({ 'R.27_01': [['GOTO', 'Requisito'], ['146023', 90]] }));      // 146023 e' della R.26.05, non della R.27.01
    expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.getByText(/Applica 0 righe/)).toBeInTheDocument(); expect(screen.getByText(/146023 \(R\.27_01\)/)).toBeInTheDocument();
  });
  test('applicando e salvando, ogni riga va nella SUA release (quella della MEV), anche se il foglio la scriveva diversa', async () => {
    await mountAll(); await upload(workbookFile({ 'R.27_01': [['GOTO', 'Requisito', 'Sviluppo'], ['145480', 80, 50]], 'R.26_05': [['GOTO', 'Requisito', 'Sviluppo'], ['146023', 100, 25]] }));
    fireEvent.click(await screen.findByRole('button', { name: /Applica 2 righe/ })); expect(await screen.findByText(/Importate 2 righe/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Salva tutto/ })); await waitFor(() => expect(service_mocks.putReleaseProgress).toHaveBeenCalledTimes(2));
    const saved = Object.fromEntries(service_mocks.putReleaseProgress.mock.calls.map(call => [call[1], Object.keys(call[2].rows)]));
    expect(saved).toEqual({ 'R.27.01': ['201'], 'R.26.05': ['202'] });
  });
  test('nulla viene scritto prima di «Applica» e «Salva tutto»: annullando l\'anteprima non cambia niente', async () => {
    await mountAll(); await upload(realLikeFile()); await screen.findByText('Anteprima Import Excel'); expect(service_mocks.putReleaseProgress).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));
    await waitFor(() => expect(screen.queryByText('Anteprima Import Excel')).toBeNull()); expect(service_mocks.putReleaseProgress).not.toHaveBeenCalled();
  });
  test('se nel file non c\'è nessuna release dell\'app l\'errore lo dice, con le release dell\'app e i fogli del file', async () => {
    await mountAll(); await upload(workbookFile({ 'Release di Business': [['x']], 'Riferimenti': [['x']] }));
    const error = await screen.findByText(/nessun foglio che corrisponda a una release dell'app/, { exact: false }); expect(error.textContent).toContain("Release dell'app: R.26.03, R.26.03_EXTRA, R.26.05, R.27.01"); expect(error.textContent).toContain('Release di Business, Riferimenti');
  });
  test('un foglio senza la colonna GOTO/ID_MEV non blocca gli altri: è segnalato e il resto si importa', async () => {
    await mountAll(); await upload(workbookFile({ 'R.27_01': [['GOTO', 'Requisito'], ['145480', 80]], 'R.26_05': [['Nome', 'Valore'], ['a', 1]] }));
    expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.getByRole('alert')).toHaveTextContent('«R.26_05»'); expect(screen.getByRole('alert')).toHaveTextContent('Colonna "GOTO" o "ID_MEV" non trovata'); expect(screen.getByText(/Applica 1 righe/)).toBeInTheDocument();
  });
  test('con UNA release selezionata il comportamento di prima non cambia: legge solo il suo foglio e non mostra l\'elenco foglio per foglio', async () => {
    await mount('R.27.01'); await upload(workbookFile({ 'R.27_01': sheetRows, 'R.26_05': [['GOTO', 'Requisito'], ['146023', 1]] })); expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.queryAllByTestId('sheet-line')).toHaveLength(0); expect(screen.getByText(/Applica 2 righe/)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- lo stesso GoTo su Sistemi diversi
describe('lo stesso GoTo su Sistemi diversi (il caso reale: 143247, HandlingFees Dogana)', () => {
  const same = [
    { id: 12, excelId: 12, goTo: '143247', applicativo: 'SP1', descrizione: 'HandlingFees Dogana', stato: 'Approvato', releaseExcel: 'R.26.07', importoExcel: 10 },
    { id: 54, excelId: 54, goTo: '143247', applicativo: 'ILP', descrizione: 'HandlingFees Dogana', stato: 'Approvato', releaseExcel: 'R.26.07', importoExcel: 10 },
    { id: 55, excelId: 55, goTo: '143247', applicativo: 'SORTING CONTROLLER', descrizione: 'HandlingFees Dogana', stato: 'Approvato', releaseExcel: 'R.26.07', importoExcel: 10 },
    { id: 56, excelId: 56, goTo: '143247', applicativo: 'IPER_IPERSUITE', descrizione: 'HandlingFees Dogana', stato: 'Approvato', releaseExcel: 'R.26.07', importoExcel: 10 },
  ];
  const mountSame = async (release = 'R.26.07') => {
    Object.keys(service_mocks).forEach(key => delete service_mocks[key]); localStorage.clear(); localStorage.setItem('reportAvanzamenti_release_1', release);
    service_mocks.getMevList = jest.fn(async () => same); service_mocks.getRtiSocieta = jest.fn(async () => []);
    service_mocks.getReleaseSchedules = jest.fn(async () => ({ records: [{ id: 'a', title: 'R.26.07' }] })); service_mocks.getReleaseProgress = jest.fn(async () => []); service_mocks.putReleaseProgress = jest.fn(async () => ({}));
    const view = render(<ReportAvanzamentiPage ambienteId="1" role="Admin" roles={['Admin']} />); await screen.findAllByText('143247'); return view;
  };
  const head = ['GOTO', 'Sistemi', 'Requisito'];

  test('quattro righe con lo stesso GoTo e quattro sistemi: tutte e quattro importate, ognuna sulla sua MEV', async () => {
    await mountSame(); await upload(workbookFile({ 'R.26.07': [head, ['143247', 'SP1', 10], ['143247', 'ILP', 20], ['143247', 'SORTING CONTROLLER', 30], ['143247', 'IPER_IPERSUITE', 40]] }));
    expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.getByText(/Applica 4 righe/)).toBeInTheDocument(); expect(screen.queryByText('ID / GoTo non trovati')).toBeNull(); expect(screen.queryByText('Righe ambigue')).toBeNull();
  });
  test('applicando, ogni valore finisce nella MEV del suo sistema (e non tutti sull\'ultima)', async () => {
    await mountSame(); await upload(workbookFile({ 'R.26.07': [head, ['143247', 'SP1', 10], ['143247', 'ILP', 20], ['143247', 'SORTING CONTROLLER', 30], ['143247', 'IPER_IPERSUITE', 40]] }));
    fireEvent.click(await screen.findByRole('button', { name: /Applica 4 righe/ })); await screen.findByText(/Importate 4 righe/); fireEvent.click(screen.getByRole('button', { name: /Salva tutto/ })); await waitFor(() => expect(service_mocks.putReleaseProgress).toHaveBeenCalled());
    const rows = service_mocks.putReleaseProgress.mock.calls.at(-1)[2].rows; expect(Object.fromEntries(Object.entries(rows).map(([id, v]) => [id, v.requisito]))).toEqual({ 12: 10, 54: 20, 55: 30, 56: 40 });
  });
  test('l\'ordine delle righe nel file non conta', async () => {
    await mountSame(); await upload(workbookFile({ 'R.26.07': [head, ['143247', 'IPER_IPERSUITE', 40], ['143247', 'SP1', 10], ['143247', 'ILP', 20], ['143247', 'SORTING CONTROLLER', 30]] }));
    fireEvent.click(await screen.findByRole('button', { name: /Applica 4 righe/ })); await screen.findByText(/Importate 4 righe/); fireEvent.click(screen.getByRole('button', { name: /Salva tutto/ })); await waitFor(() => expect(service_mocks.putReleaseProgress).toHaveBeenCalled());
    const rows = service_mocks.putReleaseProgress.mock.calls.at(-1)[2].rows; expect(Object.fromEntries(Object.entries(rows).map(([id, v]) => [id, v.requisito]))).toEqual({ 12: 10, 54: 20, 55: 30, 56: 40 });
  });
  test('il sistema scritto in modo un po\' diverso («iper/ipersuite») si riconosce lo stesso', async () => {
    await mountSame(); await upload(workbookFile({ 'R.26.07': [head, ['143247', 'iper/ipersuite', 40], ['143247', 'Sorting Controller', 30]] })); expect(await screen.findByText(/Applica 2 righe/)).toBeInTheDocument();
  });
  test('se nel file manca il sistema le righe ripetute NON vengono assegnate a caso: sono segnalate come ambigue, con le MEV candidate e il rimedio', async () => {
    await mountSame(); await upload(workbookFile({ 'R.26.07': [['GOTO', 'Requisito'], ['143247', 10], ['143247', 20]] }));
    expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.getByText(/Applica 0 righe/)).toBeInTheDocument(); expect(screen.getByText('Righe ambigue')).toBeInTheDocument();
    const lines = screen.getAllByTestId('ambiguous-line'); expect(lines).toHaveLength(2); expect(lines[0]).toHaveTextContent('lo stesso GoTo è su più MEV'); ['SP1 (id 12)', 'ILP (id 54)', 'SORTING CONTROLLER (id 55)', 'IPER_IPERSUITE (id 56)'].forEach(c => expect(lines[0]).toHaveTextContent(c));
    expect(screen.getByText(/aggiungi al file la colonna «ID_MEV»/)).toBeInTheDocument();
  });
  test('con la colonna ID_MEV nel file le righe ripetute si abbinano anche senza sistema', async () => {
    await mountSame(); await upload(workbookFile({ 'R.26.07': [['ID_MEV', 'GOTO', 'Requisito'], [54, '143247', 20], [56, '143247', 40]] })); expect(await screen.findByText(/Applica 2 righe/)).toBeInTheDocument(); expect(screen.queryByText('Righe ambigue')).toBeNull();
  });
  test('un sistema che nessuna di quelle MEV ha è ambiguo con il motivo giusto, non assegnato a un sistema qualsiasi', async () => {
    await mountSame(); await upload(workbookFile({ 'R.26.07': [head, ['143247', 'SAP LES', 10]] })); await screen.findByText('Anteprima Import Excel'); expect(screen.getByTestId('ambiguous-line')).toHaveTextContent('nessuna MEV con quel GoTo ha quel sistema'); expect(screen.getByText(/Applica 0 righe/)).toBeInTheDocument();
  });
  test('una riga ambigua non impedisce di importare le altre del foglio', async () => {
    await mountSame(); await upload(workbookFile({ 'R.26.07': [head, ['143247', 'SP1', 10], ['143247', '', 99], ['143247', 'ILP', 20]] })); await screen.findByText('Anteprima Import Excel'); expect(screen.getByText(/Applica 2 righe/)).toBeInTheDocument(); expect(screen.getAllByTestId('ambiguous-line')).toHaveLength(1);
  });
  test('anche con «Tutte le release» le righe ambigue sono segnalate con il nome del foglio', async () => {
    await mountSame('__ALL__'); await upload(workbookFile({ 'R.26_07': [['GOTO', 'Requisito'], ['143247', 10]] })); await screen.findByText('Anteprima Import Excel'); expect(screen.getByTestId('ambiguous-line')).toHaveTextContent('(R.26_07)');
  });
});

describe('GoTo «TBD» ripetuto anche sullo stesso sistema', () => {
  const tbd = [
    { id: 8, excelId: 8, goTo: 'TBD', applicativo: 'SEGUIMI', descrizione: 'Patch Portali Seguimi Post OAM', stato: 'Approvato', releaseExcel: 'R.26.05', importoExcel: 1 },
    { id: 11, excelId: 11, goTo: 'TBD', applicativo: 'BEP', descrizione: 'Interventi Vari', stato: 'Approvato', releaseExcel: 'R.26.05', importoExcel: 1 },
    { id: 27, excelId: 27, goTo: 'TBD', applicativo: 'BEP', descrizione: 'Migrazione a github x BEP', stato: 'Approvato', releaseExcel: 'R.26.05', importoExcel: 1 },
  ];
  const mountTbd = async () => {
    Object.keys(service_mocks).forEach(key => delete service_mocks[key]); localStorage.clear(); localStorage.setItem('reportAvanzamenti_release_1', 'R.26.05');
    service_mocks.getMevList = jest.fn(async () => tbd); service_mocks.getRtiSocieta = jest.fn(async () => []); service_mocks.getReleaseSchedules = jest.fn(async () => ({ records: [{ id: 'a', title: 'R.26.05' }] }));
    service_mocks.getReleaseProgress = jest.fn(async () => []); service_mocks.putReleaseProgress = jest.fn(async () => ({}));
    render(<ReportAvanzamentiPage ambienteId="1" role="Admin" roles={['Admin']} />); await screen.findByText('Interventi Vari');
  };
  test('con il titolo nel file, ognuna va alla sua MEV anche se hanno lo stesso GoTo e lo stesso sistema', async () => {
    await mountTbd(); await upload(workbookFile({ 'R.26.05': [['GOTO', 'Sistemi', 'Titolo', 'Requisito'], ['TBD', 'BEP', 'Migrazione a github x BEP', 70], ['TBD', 'BEP', 'Interventi Vari', 30], ['TBD', 'SEGUIMI', 'Patch Portali Seguimi Post OAM', 50]] }));
    fireEvent.click(await screen.findByRole('button', { name: /Applica 3 righe/ })); await screen.findByText(/Importate 3 righe/); fireEvent.click(screen.getByRole('button', { name: /Salva tutto/ })); await waitFor(() => expect(service_mocks.putReleaseProgress).toHaveBeenCalled());
    const rows = service_mocks.putReleaseProgress.mock.calls.at(-1)[2].rows; expect(Object.fromEntries(Object.entries(rows).map(([id, v]) => [id, v.requisito]))).toEqual({ 8: 50, 11: 30, 27: 70 });
  });
  test('senza il titolo le due righe dello stesso sistema vanno alle due MEV in ordine, mai due volte sulla stessa', async () => {
    await mountTbd(); await upload(workbookFile({ 'R.26.05': [['GOTO', 'Sistemi', 'Requisito'], ['TBD', 'BEP', 30], ['TBD', 'BEP', 70], ['TBD', 'BEP', 99]] }));
    expect(await screen.findByText(/Applica 2 righe/)).toBeInTheDocument(); expect(screen.getAllByTestId('ambiguous-line')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- la tabella della release e le MEV scritte in modo diverso
describe('quali MEV compaiono in una release', () => {
  const mevs = [
    { id: 1, excelId: 1, goTo: '145480', applicativo: 'NPSO', descrizione: 'Scritta con il punto', stato: 'Approvato', releaseExcel: 'R.27.01', importoExcel: 1 },
    { id: 2, excelId: 2, goTo: '146023', applicativo: 'ILP', descrizione: 'Scritta con il trattino basso', stato: 'Approvato', releaseExcel: 'R.27_01', importoExcel: 1 },
    { id: 3, excelId: 3, goTo: '147000', applicativo: 'SAP', descrizione: 'Solo in P Release', stato: 'Approvato', releaseExcel: '', pRelease: 'R 27.01', importoExcel: 1 },
    { id: 4, excelId: 4, goTo: '148000', applicativo: 'BEP', descrizione: 'Altra release', stato: 'Approvato', releaseExcel: 'R.27.10', importoExcel: 1 },
    { id: 5, excelId: 5, goTo: '149000', applicativo: 'BEP', descrizione: 'Con suffisso', stato: 'Approvato', releaseExcel: 'R.27.01_EXTRA', importoExcel: 1 },
    { id: 6, excelId: 6, goTo: '150000', applicativo: 'BEP', descrizione: 'Eliminata', stato: 'Eliminato', releaseExcel: 'R.27.01', importoExcel: 1 },
    { id: 7, excelId: 7, goTo: '151000', applicativo: 'Collaudo', descrizione: 'Sistema escluso', stato: 'Approvato', releaseExcel: 'R.27.01', importoExcel: 1 },
  ];
  const mountRelease = async (release, extra = {}) => {
    Object.keys(service_mocks).forEach(key => delete service_mocks[key]); localStorage.clear(); localStorage.setItem('reportAvanzamenti_release_1', release);
    service_mocks.getMevList = jest.fn(async () => mevs); service_mocks.getRtiSocieta = jest.fn(async () => []); service_mocks.getReleaseSchedules = jest.fn(async () => ({ records: (extra.releases || ['R.27.01']).map((title, i) => ({ id: `r${i}`, title })) }));
    service_mocks.getReleaseProgress = jest.fn(async () => extra.progress || []); service_mocks.putReleaseProgress = jest.fn(async () => ({})); service_mocks.upsertReleaseSchedule = jest.fn(async () => ({})); service_mocks.deleteReleaseSchedule = jest.fn(async () => ({}));
    return render(<ReportAvanzamentiPage ambienteId="1" role="Admin" roles={['Admin']} />);
  };
  const shown = () => ['Scritta con il punto', 'Scritta con il trattino basso', 'Solo in P Release', 'Altra release', 'Con suffisso', 'Eliminata', 'Sistema escluso'].filter(t => screen.queryByText(t));

  test('la release R.27.01 mostra le MEV che la scrivono R.27.01, R.27_01 o R 27.01 (anche solo in P Release), e non le altre', async () => {
    await mountRelease('R.27.01'); await screen.findByText('Scritta con il punto');
    expect(shown()).toEqual(['Scritta con il punto', 'Scritta con il trattino basso', 'Solo in P Release']);
  });
  test('R.27.10 e R.27.01_EXTRA non entrano in R.27.01 (release diverse), e le MEV eliminate o dei sistemi esclusi restano fuori come prima', async () => {
    await mountRelease('R.27.01'); await screen.findByText('Scritta con il punto'); ['Altra release', 'Con suffisso', 'Eliminata', 'Sistema escluso'].forEach(t => expect(screen.queryByText(t)).toBeNull());
  });
  test('il contatore dice quante attività ci sono davvero', async () => { await mountRelease('R.27.01'); await screen.findByText('Scritta con il punto'); expect(screen.getByRole('heading', { name: /Attività della release\s*3/ })).toBeInTheDocument(); });
  test('la release scritta con il trattino basso nel calendario mostra le stesse MEV', async () => { await mountRelease('R.27_01', { releases: ['R.27_01'] }); await screen.findByText('Scritta con il punto'); expect(shown()).toEqual(['Scritta con il punto', 'Scritta con il trattino basso', 'Solo in P Release']); });
  test('la release con suffisso mostra solo le sue MEV', async () => { await mountRelease('R.27.01_EXTRA', { releases: ['R.27.01_EXTRA'] }); await screen.findByText('Con suffisso'); expect(shown()).toEqual(['Con suffisso']); });
  test('«Tutte le release» le mostra tutte (tranne eliminate e sistemi esclusi), come prima', async () => { await mountRelease('__ALL__'); await screen.findByText('Scritta con il punto'); expect(shown()).toEqual(['Scritta con il punto', 'Scritta con il trattino basso', 'Solo in P Release', 'Altra release', 'Con suffisso']); });

  test('l\'import in R.27.01 trova anche la MEV scritta R.27_01: prima non compariva e le righe del file risultavano «non trovate»', async () => {
    await mountRelease('R.27.01'); await screen.findByText('Scritta con il punto'); await upload(workbookFile({ 'R.27_01': [['GOTO', 'Sistemi', 'Requisito'], ['145480', 'NPSO', 10], ['146023', 'ILP', 20], ['147000', 'SAP', 30]] }));
    expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.getByText(/Applica 3 righe/)).toBeInTheDocument(); expect(screen.queryByText('ID / GoTo non trovati')).toBeNull();
  });
  test('salvando su «Tutte le release» una MEV scritta R.27_01 va nella release R.27.01 del calendario, non in una release «fantasma» R.27_01', async () => {
    await mountRelease('__ALL__'); await screen.findByText('Scritta con il trattino basso'); await upload(workbookFile({ 'R.27_01': [['GOTO', 'Requisito'], ['146023', 20]] }));
    fireEvent.click(await screen.findByRole('button', { name: /Applica 1 righe/ })); await screen.findByText(/Importate 1 righe/); fireEvent.click(screen.getByRole('button', { name: /Salva tutto/ })); await waitFor(() => expect(service_mocks.putReleaseProgress).toHaveBeenCalled());
    expect(service_mocks.putReleaseProgress.mock.calls.map(call => call[1])).toEqual(['R.27.01']);
  });

  test('se il calendario ha entrambe R.27.01 e R.27_01, una MEV si salva nella release IDENTICA alla sua scrittura, qualunque sia l\'ordine del menu', async () => {
    // nel menu l'ordine e' R.27_01, R.27.01: una MEV scritta R.27.01 deve andare a R.27.01 (seconda), non a R.27_01 (prima equivalente)
    await mountRelease('__ALL__', { releases: ['R.27.01', 'R.27_01'] }); await screen.findByText('Scritta con il punto'); await upload(workbookFile({ 'R.27.01': [['GOTO', 'Requisito'], ['145480', 20]] }));
    fireEvent.click(await screen.findByRole('button', { name: /Applica 1 righe/ })); await screen.findByText(/Importate 1 righe/); fireEvent.click(screen.getByRole('button', { name: /Salva tutto/ })); await waitFor(() => expect(service_mocks.putReleaseProgress).toHaveBeenCalled());
    expect(service_mocks.putReleaseProgress.mock.calls.map(call => call[1])).toEqual(['R.27.01']);
  });
  test('e una MEV scritta R.27_01 va a R.27_01', async () => {
    await mountRelease('__ALL__', { releases: ['R.27.01', 'R.27_01'] }); await screen.findByText('Scritta con il trattino basso'); await upload(workbookFile({ 'R.27_01': [['GOTO', 'Requisito'], ['146023', 20]] }));
    fireEvent.click(await screen.findByRole('button', { name: /Applica 1 righe/ })); await screen.findByText(/Importate 1 righe/); fireEvent.click(screen.getByRole('button', { name: /Salva tutto/ })); await waitFor(() => expect(service_mocks.putReleaseProgress).toHaveBeenCalled());
    expect(service_mocks.putReleaseProgress.mock.calls.map(call => call[1])).toEqual(['R.27_01']);
  });
  test('il calendario si carica dopo le MEV: la mappa delle release si aggiorna e il salvataggio usa il nome del calendario', async () => {
    let release; const gate = new Promise(resolve => { release = resolve; }); await mountRelease('__ALL__'); service_mocks.getReleaseSchedules = jest.fn(async () => { await gate; return { records: [{ id: 'a', title: 'R.27.01' }] }; });
    await screen.findByText('Scritta con il trattino basso'); release(); await upload(workbookFile({ 'R.27_01': [['GOTO', 'Requisito'], ['146023', 20]] })); fireEvent.click(await screen.findByRole('button', { name: /Applica 1 righe/ })); await screen.findByText(/Importate 1 righe/);
    fireEvent.click(screen.getByRole('button', { name: /Salva tutto/ })); await waitFor(() => expect(service_mocks.putReleaseProgress).toHaveBeenCalled()); expect(service_mocks.putReleaseProgress.mock.calls.map(call => call[1])).toEqual(['R.27.01']);
  });
  test('una release senza dati importati mostra comunque le sue MEV, e la pagina lo spiega (non sono dati importati)', async () => {
    await mountRelease('R.27.01'); await screen.findByText('Scritta con il punto'); expect(screen.getByTestId('release-source')).toHaveTextContent('compaiono appena la release esiste, anche prima di importare l’avanzamento'); expect(screen.getByTestId('release-source')).toHaveTextContent('per cancellare i valori usa «Elimina dati»');
    expect(service_mocks.getReleaseProgress).toHaveBeenCalled(); expect(service_mocks.putReleaseProgress).not.toHaveBeenCalled();
  });
  test('la spiegazione non compare su «Tutte le release»', async () => { await mountRelease('__ALL__'); await screen.findByText('Scritta con il punto'); expect(screen.queryByTestId('release-source')).toBeNull(); });
  test('i valori di avanzamento già salvati per la release si rivedono quando la release torna a esistere (Elimina release non li cancella)', async () => {
    const progress = [{ title: 'R.27.01', payload: { rows: { 1: { requisito: 80 } } } }];
    await mountRelease('R.27.01', { progress }); await screen.findByText('Scritta con il punto'); await waitFor(() => expect(service_mocks.getReleaseProgress).toHaveBeenCalledWith('poste-tet-2025', 'R.27.01'));
    // la riga della MEV 1 mostra il valore salvato (80%) nella colonna Requisito
    await waitFor(() => expect(screen.getByText('Scritta con il punto').closest('tr')).toHaveTextContent('80%'));
  });
  test('«Elimina release» non cancella i dati di avanzamento: la finestra lo dice e non viene chiamata nessuna cancellazione dei dati', async () => {
    const del = jest.fn(async () => ({})); await mountRelease('R.27.01'); await screen.findByText('Scritta con il punto'); service_mocks.deleteAllReleaseProgress = del;
    fireEvent.click(await screen.findByTitle('Elimina release dal calendario')); expect(screen.getByText(/I dati di avanzamento associati/)).toHaveTextContent('non vengono eliminati'); fireEvent.click(screen.getByRole('button', { name: 'Sì, elimina' }));
    await waitFor(() => expect(service_mocks.deleteReleaseSchedule).toHaveBeenCalled()); expect(del).not.toHaveBeenCalled();
  });
});
