import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ContractArchivePage from './ContractArchivePage';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => ({
  getConfiguratoreContracts: jest.fn(), updateConfiguratoreLot: jest.fn(), deleteConfiguratoreContract: jest.fn(), mergeConfiguratoreContracts: jest.fn(), getContractOrphans: jest.fn(), repairContractLinks: jest.fn(),
  importConfiguratoreContract: jest.fn(), uploadConfiguratoreContractLot: jest.fn(), getGare: jest.fn(), importaGaraComContratto: jest.fn(),
  getAmbientiUtenti: jest.fn(), addUtenteAmbiente: jest.fn(), removeUtenteAmbiente: jest.fn(), updateUtenteAmbienteRuolo: jest.fn(),
}));
const ambienti = [{ id: 10, codiceContratto: 'MEV-A', descrizione: 'Ambiente A' }];
const contracts = [
  { contractId: 'a', name: 'Contratto Alpha', builtin: true, lots: [{ lotId: '1', name: 'Sviluppo', active: true, codiceContratto: 'MEV-A' }, { lotId: '2', name: 'Supporto', active: false }] },
  { contractId: 'b', name: 'Contratto Beta', builtin: true, lots: [{ lotId: '1', name: 'Manutenzione', active: true, codiceContratto: 'MEV-A' }] },
  { contractId: 'c', name: 'Contratto Gamma', builtin: true, lots: [{ lotId: '1', name: 'Nuovi servizi', active: true }] },
];
beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); service.getContractOrphans.mockResolvedValue([]); service.getConfiguratoreContracts.mockResolvedValue(contracts); service.updateConfiguratoreLot.mockResolvedValue({}); service.getAmbientiUtenti.mockResolvedValue([]); window.confirm = jest.fn(() => true); });
const open = async () => { render(<ContractArchivePage ambienti={ambienti} />); return await screen.findByRole('heading', { name: 'Contratto Alpha' }); };
test('search selects the matching contract and keeps the directory usable with no results', async () => {
  await open(); fireEvent.change(screen.getByLabelText('Cerca contratto'), { target: { value: 'Manutenzione' } });
  expect(screen.getByRole('heading', { name: 'Contratto Beta' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Cerca contratto'), { target: { value: 'nessuno' } });
  expect(screen.getByText(/Nessun contratto trovato/)).toBeInTheDocument();
});
test('blocks deletion and deactivation of the last active lot', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Disattiva' }));
  expect(service.updateConfiguratoreLot).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole('button', { name: 'Elimina', exact: true })[0]);
  expect(service.updateConfiguratoreLot).not.toHaveBeenCalled();
  expect(window.confirm).not.toHaveBeenCalled();
});
test('manual code replaces selected environment and success stays visible', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Collegamenti MEV' }));
  fireEvent.change(screen.getByLabelText('Codice MEV lotto 1'), { target: { value: 'MEV-NEW' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Salva', exact: true })[0]);
  await waitFor(() => expect(service.updateConfiguratoreLot).toHaveBeenCalledWith('a', '1', { codiceContratto: 'MEV-NEW' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Codice Contratto salvato');
  fireEvent.click(screen.getByRole('button', { name: 'Contratti e Accessi' }));
  expect(screen.getByRole('button', { name: 'Configura collegamenti' })).toBeInTheDocument();
});
test('uses saved MEV links for members and filters unlinked configurations', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: /Utenti e ruoli|Contratti e Accessi/ }));
  await waitFor(() => expect(service.getAmbientiUtenti).toHaveBeenCalledWith(10));
  fireEvent.change(screen.getByLabelText('Mostra'), { target: { value: 'unlinked' } });
  const directory = screen.getByRole('complementary', { name: 'Elenco contratti' });
  expect(within(directory).queryByText('Contratto Alpha')).not.toBeInTheDocument();
  expect(within(directory).getByText('Contratto Gamma')).toBeInTheDocument();
  expect(within(directory).queryByText('Contratto Beta')).not.toBeInTheDocument();
});
test('selecting a gara requires a separate import action and keeps the result visible', async () => {
  HTMLDialogElement.prototype.showModal = jest.fn();
  const gara = { id: 7, nome: 'Gara Demo', capitolato: { lotti: [{ nome: 'Sviluppo' }] } };
  service.getGare.mockResolvedValue([gara]); service.importaGaraComContratto.mockResolvedValue({ message: 'Contratto importato.' });
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Importa da Gara' }));
  fireEvent.click(await screen.findByRole('button', { name: /Gara Demo/ }));
  expect(service.importaGaraComContratto).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Importa gara selezionata' }));
  await waitFor(() => expect(service.importaGaraComContratto).toHaveBeenCalledWith(expect.objectContaining({ garaId: 7 })));
  expect(await screen.findByRole('status')).toHaveTextContent('Contratto importato.');
});

test('dragging reorders contracts, preserves selection and restores saved order', async () => {
  const { unmount } = render(<ContractArchivePage ambienti={ambienti} />);
  await screen.findByRole('heading', { name: 'Contratto Alpha' });
  const directory = screen.getByRole('complementary', { name: 'Elenco contratti' });
  const alpha = within(directory).getByRole('button', { name: /Contratto Alpha/ });
  const beta = within(directory).getByRole('button', { name: /Contratto Beta/ });
  const dataTransfer = { setData: jest.fn() };
  fireEvent.dragStart(beta, { dataTransfer }); fireEvent.dragOver(alpha, { dataTransfer }); fireEvent.drop(alpha, { dataTransfer });
  expect(JSON.parse(localStorage.getItem('mev-contract-archive-order'))).toEqual(['b', 'a', 'c']);
  expect(screen.getByRole('heading', { name: 'Contratto Alpha' })).toBeInTheDocument();
  unmount(); render(<ContractArchivePage ambienti={ambienti} />);
  expect(await screen.findByRole('heading', { name: 'Contratto Beta' })).toBeInTheDocument();
});
test('documents show saved names and imported data independently of new file selection', async () => {
  service.getConfiguratoreContracts.mockResolvedValue([{ ...contracts[0], rulesFile: 'capitolato.pdf', lots: [{ lotId: '2', name: 'Logistica', priceFile: 'listino.xlsx', catalogFile: 'catalogo.pdf', towPrices: { 'TOW02.1': 100 }, catalog: [{ id: '1' }] }] }]);
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Documenti' }));
  expect(screen.getByText('capitolato.pdf')).toBeInTheDocument();
  expect(screen.getByText('listino.xlsx')).toBeInTheDocument();
  expect(screen.getByText('catalogo.pdf')).toBeInTheDocument();
  expect(screen.getByText('1 prezzi disponibili')).toBeInTheDocument();
  expect(screen.getByText('1 voci disponibili')).toBeInTheDocument();
});

test('catalog displays separate saved Realizzazione and Modifica auction prices', async () => {
  HTMLDialogElement.prototype.showModal = jest.fn();
  service.getConfiguratoreContracts.mockResolvedValue([{ ...contracts[0], lots: [{ lotId: '2', name: 'Logistica', catalog: [{ id: 'app', nome: 'Driver', prezzi: { REALIZZAZIONE: { Semplice: 100, Medio: 200, Complesso: 300 }, MODIFICA: { Semplice: 10, Medio: 20, Complesso: 30 } } }] }] }]);
  await open(); fireEvent.click(screen.getByRole('button', { name: '1 voci catalogo' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText(/Base d(?:'|&apos;|’)?asta REALIZZAZIONE/)).toBeInTheDocument();
  expect(dialog.getByText(/Base d(?:'|&apos;|’)?asta MODIFICA/)).toBeInTheDocument();
  [100, 200, 300, 10, 20, 30].forEach(value => expect(dialog.getByText(new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(value).replace(/\s/g, ' '))).toBeInTheDocument());
});

describe('deleting a duplicate contract', () => {
  const cat = n => Array.from({ length: n }, (_, i) => ({ id: i }));
  const dup = [
    { contractId: 'tet', name: 'Tracciatura e Logistica Integrata', lots: [{ lotId: '2', name: 'Lotto 2', active: true, towPrices: { a: 1, b: 2, c: 3, d: 4, e: 5 }, catalog: cat(27), priceFile: 'Listino.pdf', catalogFile: 'Catalogo.pdf' }] },
    { contractId: 'aq', name: 'Accordo Quadro per la fornitura di Servizi Professionali', lots: [{ lotId: '2', name: 'Lotto 2', active: true, towPrices: {}, catalog: cat(27), priceFile: '(importato da gara x)', catalogFile: '(importato da gara x)' }] },
    { contractId: 'poste-tet-2025', name: 'Poste TeT (built-in)', builtin: true, lots: [{ lotId: '1', name: 'Lotto 1', active: true, towPrices: { a: 1 }, catalog: cat(3) }] },
  ];
  const preview = { fromContractId: 'aq', toContractId: 'tet', canRemove: true, lots: [{ lotId: '2', action: 'nessuna', reason: 'Il lotto di destinazione ha già tutto: non cambia.' }], sharedApplications: [], references: [], blockers: [], notes: [] };
  beforeEach(() => { HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); }); HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); }); service.getConfiguratoreContracts.mockResolvedValue(dup); service.mergeConfiguratoreContracts.mockResolvedValue(preview); });
  const openAq = async () => { render(<ContractArchivePage ambienti={ambienti} />); await screen.findByRole('heading', { name: 'Tracciatura e Logistica Integrata' }); fireEvent.click(await screen.findByRole('button', { name: /Accordo Quadro/ })); return screen.findByRole('heading', { name: /^Accordo Quadro per/ }); };

  test('the page points out the probable duplicate and marks the incomplete contract', async () => {
    await openAq();
    expect(screen.getByRole('note')).toHaveTextContent(/Possibile duplicato: .*Tracciatura e Logistica Integrata.*Accordo Quadro/);
    expect(screen.getByText('Dati incompleti')).toBeInTheDocument();
  });
  test('"Elimina contratto…" no longer deletes at once: it opens the dialog and nothing is sent to the old delete', async () => {
    await openAq(); fireEvent.click(screen.getByRole('button', { name: 'Elimina contratto…' }));
    expect(await screen.findByRole('dialog', { name: /Elimina «Accordo Quadro/ })).toBeInTheDocument(); expect(service.deleteConfiguratoreContract).not.toHaveBeenCalled(); expect(window.confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(service.mergeConfiguratoreContracts).toHaveBeenCalledWith('aq', 'tet', { preview: true }));
  });
  test('the complete contract is the one proposed to stay; the system one is listed after it, marked', async () => {
    await openAq(); fireEvent.click(screen.getByRole('button', { name: 'Elimina contratto…' })); const dialog = await screen.findByRole('dialog', { name: /Elimina «Accordo Quadro/ });
    const select = within(dialog).getByLabelText('Il contratto che resta'); expect(select).toHaveValue('tet'); expect([...select.options].map(o => o.value)).toEqual(['tet', 'poste-tet-2025']);
  });
  test('after confirming, the list is reloaded from the server, the kept contract is selected and the result is announced', async () => {
    service.mergeConfiguratoreContracts.mockImplementation(async (f, t, o) => (o?.preview ? preview : { message: 'Dati spostati ed eliminato il contratto.', fromContractId: 'aq', toContractId: 'tet', repointed: 2 }));
    await openAq(); fireEvent.click(screen.getByRole('button', { name: 'Elimina contratto…' })); const dialog = await screen.findByRole('dialog', { name: /Elimina «Accordo Quadro/ });
    await within(dialog).findByLabelText('Cosa succede'); service.getConfiguratoreContracts.mockResolvedValue([dup[0], dup[2]]);
    fireEvent.click(within(dialog).getByLabelText(/Ho letto cosa succede/)); fireEvent.click(within(dialog).getByRole('button', { name: 'Elimina il contratto' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Dati spostati ed eliminato il contratto\. 2 valutazioni ricollegate/);
    expect(await screen.findByRole('heading', { name: 'Tracciatura e Logistica Integrata' })).toBeInTheDocument(); expect(screen.queryByRole('button', { name: /^Accordo Quadro/ })).not.toBeInTheDocument();
  });
  test('the built-in contract has no delete button', async () => {
    render(<ContractArchivePage ambienti={ambienti} />); await screen.findByRole('heading', { name: 'Tracciatura e Logistica Integrata' }); fireEvent.click(await screen.findByRole('button', { name: /Poste TeT \(built-in\)/ }));
    await screen.findByRole('heading', { name: /Poste TeT/ }); expect(screen.queryByRole('button', { name: 'Elimina contratto…' })).not.toBeInTheDocument(); expect(screen.getByText('Contratto di sistema')).toBeInTheDocument();
  });
});

describe('links to a contract that no longer exists', () => {
  const orphans = [{ missingContractId: 'accordo-quadro', lot: '2', revisions: 6, evaluations: 2, goto: ['145480'] }];
  beforeEach(() => { HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); }); HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); }); });
  test('nothing is shown when every link is fine', async () => { await open(); expect(screen.queryByRole('button', { name: 'Ripara i collegamenti…' })).not.toBeInTheDocument(); });
  test('broken links are announced with their number and a way to fix them', async () => {
    service.getContractOrphans.mockResolvedValue(orphans); await open();
    const alert = await screen.findByRole('alert'); expect(alert).toHaveTextContent('6 revisioni e 2 valutazioni salvate fanno riferimento a un contratto che non esiste più'); expect(within(alert).getByRole('button', { name: 'Ripara i collegamenti…' })).toBeInTheDocument();
  });
  test('the button opens the repair dialog with a preview and nothing is changed yet', async () => {
    service.getContractOrphans.mockResolvedValue(orphans); service.repairContractLinks.mockResolvedValue({ canRepair: true, toName: 'Contratto Alpha', blockers: [], orphans, revisions: 6, evaluations: 2 });
    await open(); fireEvent.click(await screen.findByRole('button', { name: 'Ripara i collegamenti…' }));
    expect(await screen.findByRole('dialog', { name: 'Ripara i collegamenti ai contratti' })).toBeInTheDocument(); await waitFor(() => expect(service.repairContractLinks).toHaveBeenCalledWith(expect.any(String), { preview: true }));
    expect(service.repairContractLinks.mock.calls.every(c => c[1]?.preview)).toBe(true);
  });
  test('a failure of the check never blocks the archive', async () => {
    service.getContractOrphans.mockRejectedValue(new Error('500')); await open(); expect(screen.queryByRole('button', { name: 'Ripara i collegamenti…' })).not.toBeInTheDocument(); expect(screen.getByRole('heading', { name: 'Contratto Alpha' })).toBeInTheDocument();
  });
});

describe('«Nuovo contratto»: i lotti si scelgono, non si contano', () => {
  const pdf = name => new File(['%PDF'], name, { type: 'application/pdf' });
  const xlsx = name => new File(['x'], name);
  const form = () => document.querySelector('form');
  const lotBox = id => screen.getByRole('checkbox', { name: `Lotto ${id}` });
  const lotSection = id => screen.getByRole('heading', { name: `Lotto ${id}` }).parentElement;
  const openForm = async () => { await open(); fireEvent.click(screen.getByRole('button', { name: '+ Nuovo contratto' })); fireEvent.change(screen.getByLabelText('Nome del contratto'), { target: { value: 'Contratto Solo Lotto 2' } }); };
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Importa e salva contratto' }));
  const upload = (label, file, scope = form()) => fireEvent.change(within(scope).getByLabelText(label), { target: { files: [file] } });
  beforeEach(() => { service.importConfiguratoreContract.mockResolvedValue({ message: 'Contratto importato con successo', warnings: [] }); });

  test('di partenza ci sono i lotti 1 e 2, come prima; si possono scegliere da 1 a 6', async () => {
    await openForm(); ['1', '2', '3', '4', '5', '6'].forEach(id => expect(lotBox(id)).toBeInTheDocument()); expect(lotBox('1')).toBeChecked(); expect(lotBox('2')).toBeChecked(); ['3', '4', '5', '6'].forEach(id => expect(lotBox(id)).not.toBeChecked());
    expect(screen.getAllByRole('heading', { name: /^Lotto \d$/ }).map(h => h.textContent)).toEqual(['Lotto 1', 'Lotto 2']);
  });
  test('IL CASO: un contratto con solo il Lotto 2 si carica, senza chiedere niente per il Lotto 1', async () => {
    await openForm(); fireEvent.click(lotBox('1')); expect(screen.getAllByRole('heading', { name: /^Lotto \d$/ }).map(h => h.textContent)).toEqual(['Lotto 2']);
    upload('Listino TOW / economico (opzionale)', xlsx('listino-lotto2.xlsx'), lotSection('2')); submit(); await waitFor(() => expect(service.importConfiguratoreContract).toHaveBeenCalledTimes(1));
    const sent = service.importConfiguratoreContract.mock.calls[0][0]; expect(sent.lots.map(l => l.lotId)).toEqual(['2']); expect(sent.lots[0]).toMatchObject({ lotId: '2', name: 'Lotto 2', tow5Share: 65 }); expect(sent.lots[0].priceFile.name).toBe('listino-lotto2.xlsx'); expect(sent.name).toBe('Contratto Solo Lotto 2');
    expect(screen.queryByText(/Lotto 1: carica il listino/)).toBeNull(); expect(await screen.findByRole('status')).toHaveTextContent('Contratto importato con successo');
  });
  test('con solo il capitolato (nessun listino) basta per il lotto scelto', async () => {
    await openForm(); fireEvent.click(lotBox('1')); upload('Capitolato tecnico PDF', pdf('capitolato.pdf')); submit(); await waitFor(() => expect(service.importConfiguratoreContract).toHaveBeenCalledTimes(1)); expect(service.importConfiguratoreContract.mock.calls[0][0]).toMatchObject({ rulesFile: expect.objectContaining({ name: 'capitolato.pdf' }) }); expect(service.importConfiguratoreContract.mock.calls[0][0].lots.map(l => l.lotId)).toEqual(['2']);
  });
  test('lotti non consecutivi (1 e 3) e in ordine: i file e i nomi vanno al lotto giusto', async () => {
    await openForm(); fireEvent.click(lotBox('2')); fireEvent.click(lotBox('3')); expect(screen.getAllByRole('heading', { name: /^Lotto \d$/ }).map(h => h.textContent)).toEqual(['Lotto 1', 'Lotto 3']);
    fireEvent.change(within(lotSection('3')).getByLabelText('Nome del Lotto'), { target: { value: 'Servizi' } }); upload('Listino TOW / economico (opzionale)', xlsx('l1.xlsx'), lotSection('1')); upload('Listino TOW / economico (opzionale)', xlsx('l3.xlsx'), lotSection('3')); upload('Catalogo software PDF', pdf('cat3.pdf'), lotSection('3'));
    fireEvent.change(within(lotSection('3')).getByLabelText('TOW .5 %'), { target: { value: '40' } }); submit(); await waitFor(() => expect(service.importConfiguratoreContract).toHaveBeenCalledTimes(1));
    const lots = service.importConfiguratoreContract.mock.calls[0][0].lots; expect(lots.map(l => [l.lotId, l.name, l.priceFile.name, l.tow5Share])).toEqual([['1', 'Lotto 1', 'l1.xlsx', 65], ['3', 'Servizi', 'l3.xlsx', 40]]); expect(lots[1].catalogFile.name).toBe('cat3.pdf'); expect(lots[0].catalogFile).toBeNull();
  });
  test('i lotti vanno sempre in ordine di numero, anche se spuntati alla rovescia', async () => {
    await openForm(); fireEvent.click(lotBox('1')); fireEvent.click(lotBox('2')); fireEvent.click(lotBox('5')); fireEvent.click(lotBox('3')); expect(screen.getAllByRole('heading', { name: /^Lotto \d$/ }).map(h => h.textContent)).toEqual(['Lotto 3', 'Lotto 5']);
  });
  test('l\'errore nomina il lotto che manca davvero: con i lotti 2 e 3 e un solo listino, dice «Lotto 3» (e non «Lotto 1»)', async () => {
    await openForm(); fireEvent.click(lotBox('1')); fireEvent.click(lotBox('3')); upload('Listino TOW / economico (opzionale)', xlsx('l2.xlsx'), lotSection('2')); submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Lotto 3: carica il listino TOW oppure un capitolato da cui estrarre i prezzi.'); expect(screen.queryByText(/Lotto 1: carica/)).toBeNull(); expect(service.importConfiguratoreContract).not.toHaveBeenCalled();
  });
  test('senza il listino di un lotto scelto, e senza capitolato, non parte niente (regola di sempre)', async () => {
    await openForm(); submit(); expect(await screen.findByRole('alert')).toHaveTextContent('Lotto 1: carica il listino TOW'); expect(service.importConfiguratoreContract).not.toHaveBeenCalled();
  });
  test('senza nessun lotto scelto lo dice e non invia niente', async () => {
    await openForm(); fireEvent.click(lotBox('1')); fireEvent.click(lotBox('2')); expect(screen.getByText(/Nessun lotto scelto/)).toBeInTheDocument(); upload('Capitolato tecnico PDF', pdf('capitolato.pdf')); submit(); expect(await screen.findByText(/Scegli almeno un lotto: spunta/)).toBeInTheDocument(); expect(service.importConfiguratoreContract).not.toHaveBeenCalled();
  });
  test('un lotto tolto non si porta dietro i file caricati prima', async () => {
    await openForm(); upload('Listino TOW / economico (opzionale)', xlsx('l1.xlsx'), lotSection('1')); upload('Listino TOW / economico (opzionale)', xlsx('l2.xlsx'), lotSection('2')); fireEvent.click(lotBox('1')); upload('Capitolato tecnico PDF', pdf('c.pdf')); submit();
    await waitFor(() => expect(service.importConfiguratoreContract).toHaveBeenCalledTimes(1)); expect(service.importConfiguratoreContract.mock.calls[0][0].lots.map(l => [l.lotId, l.priceFile?.name])).toEqual([['2', 'l2.xlsx']]);
  });
  test('dopo l\'importazione il form torna ai lotti di partenza (1 e 2)', async () => {
    await openForm(); fireEvent.click(lotBox('1')); fireEvent.click(lotBox('4')); upload('Capitolato tecnico PDF', pdf('c.pdf')); submit(); await screen.findByRole('status'); fireEvent.click(screen.getByRole('button', { name: '+ Nuovo contratto' })); expect(lotBox('1')).toBeChecked(); expect(lotBox('2')).toBeChecked(); expect(lotBox('4')).not.toBeChecked();
  });
});
