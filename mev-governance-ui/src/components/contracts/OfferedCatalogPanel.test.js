import React from 'react';
import fs from 'fs';
import path from 'path';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import OfferedCatalogPanel, { discountOf } from './OfferedCatalogPanel';
import * as service from '../../services/mevService';
import { catalogFor } from '../../configuratore/developmentRecord';
import lotto2 from '../../configuratore/__fixtures__/lotto2Catalogo.json';

jest.mock('../../services/mevService');
const lotInfo = (extra = {}) => ({ contractId: 'poste-tet-2025', contractName: 'Poste TeT', lotId: '2', lotName: 'Lotto 2', tenderCount: 27, offered: { count: 0, meta: null }, ...extra });
const file = new File(['x'], 'offerto.xlsx');
const okPreview = { ok: true, format: 'Foglio catalogo con prezzi offerti (ID di catalogo, Descrizione semplice/medio/complesso)', errors: [], warnings: ['Riga 2 (ID 236), «Realizzazione Medio»: il prezzo offerto 3000 supera la base d\'asta 2800.'],
  rows: [{ id: '236', ambito: 'Frontend', nome: 'Realizzazione Single Page Application', descrizione: 'Descrizione del driver dal file', descrizioni: { Semplice: '- Numero Campi min uguale= 10', Medio: '- >10 Numero Campi', Complesso: '- Numero Campi > 20' }, prezzi: ['REALIZZAZIONE', 'MODIFICA'].flatMap(tipo => ['Semplice', 'Medio', 'Complesso'].map(fascia => ({ tipo, fascia, gara: 2800, offerto: 1400 }))) }] };
const openImport = async () => fireEvent.click(await screen.findByRole('button', { name: /^(Carica|Aggiorna) catalogo$/ }));
const pick = () => fireEvent.change(screen.getByLabelText('File Excel del catalogo offerto'), { target: { files: [file] } });
beforeEach(() => { jest.resetAllMocks(); window.confirm = jest.fn(() => true); global.URL.createObjectURL = jest.fn(() => 'blob:x'); global.URL.revokeObjectURL = jest.fn(); jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {}); });

test('the discount is computed from tender and offered price', () => {
  expect(discountOf(2800, 1400)).toBe(50);
  expect(discountOf(1200, 1100)).toBe(8.33);
  expect(discountOf(0, 100)).toBeNull();
  expect(discountOf(100, null)).toBeNull();
});

test('a lot the user may not manage says so and offers nothing', async () => {
  service.offeredCatalogLots.mockResolvedValue([]);
  render(<OfferedCatalogPanel contractId="altro" lotId="2" />);
  expect(await screen.findByText(/Non hai il permesso di gestire il catalogo offerto di questo lotto/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Scarica il modello/ })).toBeNull();
});

test('before the import it says the lot uses the tender prices and offers the Excel model', async () => {
  service.offeredCatalogLots.mockResolvedValue([lotInfo()]);
  service.downloadOfferedCatalogTemplate.mockResolvedValue(new Blob(['x']));
  render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
  expect(await screen.findByText('Il catalogo offerto non è ancora stato caricato')).toBeInTheDocument();
  expect(screen.getByText('27 voci')).toBeInTheDocument();
  expect(screen.getByText('Non caricato')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Rimuovi/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Scarica il modello Excel' })).toBeNull();      // il caricamento e' chiuso finche' non si preme Carica
  expect(screen.queryByLabelText('File Excel del catalogo offerto')).toBeNull();
  await openImport();
  fireEvent.click(await screen.findByRole('button', { name: 'Scarica il modello Excel' }));
  await waitFor(() => expect(service.downloadOfferedCatalogTemplate).toHaveBeenCalledWith('poste-tet-2025', '2'));
});

test('the file is only CHECKED first: nothing is saved until the user confirms, and the comparison with the tender prices is shown', async () => {
  service.offeredCatalogLots.mockResolvedValue([lotInfo()]);
  service.previewOfferedCatalog.mockResolvedValue(okPreview);
  render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
  await openImport();
  await screen.findByRole('button', { name: 'Scarica il modello Excel' });
  expect(screen.getByRole('button', { name: 'Controlla il file' })).toBeDisabled();
  pick();
  fireEvent.click(screen.getByRole('button', { name: 'Controlla il file' }));
  expect(await screen.findByText(/Il file è corretto: 1 voci/)).toBeInTheDocument();
  expect(service.previewOfferedCatalog).toHaveBeenCalledWith(file, 'poste-tet-2025', '2');
  expect(service.importOfferedCatalog).not.toHaveBeenCalled();
  expect(screen.getAllByText(/sconto 50%/).length).toBeGreaterThan(0);
  expect(screen.getByText(/supera la base d'asta/)).toBeInTheDocument();
});

test('confirming saves, reloads the state and tells the user', async () => {
  service.offeredCatalogLots.mockResolvedValueOnce([lotInfo()]).mockResolvedValue([lotInfo({ offered: { count: 27, meta: { fileName: 'offerto.xlsx', importedAt: '2026-11-21T10:00:00Z', importedByFullName: 'Anna Rossi' } } })]);
  service.previewOfferedCatalog.mockResolvedValue(okPreview);
  service.importOfferedCatalog.mockResolvedValue({ count: 27 });
  render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
  await openImport();
  await screen.findByRole('button', { name: 'Scarica il modello Excel' });
  pick(); fireEvent.click(screen.getByRole('button', { name: 'Controlla il file' }));
  fireEvent.click(await screen.findByRole('button', { name: /Salva il catalogo offerto \(1 voci\)/ }));
  expect(await screen.findByText('Catalogo offerto salvato: 27 voci.')).toBeInTheDocument();
  expect(service.importOfferedCatalog).toHaveBeenCalledWith(file, 'poste-tet-2025', '2');
  const recap = await screen.findByRole('group', { name: 'Riepilogo del catalogo' });
  await waitFor(() => expect(within(recap).getByText('in uso nel Configuratore')).toBeInTheDocument());
  expect(within(recap).getAllByText('27 voci')).toHaveLength(2);      // gara e offerto
  expect(within(recap).getByText(/da Anna Rossi · offerto\.xlsx/)).toBeInTheDocument();
  expect(within(recap).getByText('in uso nel Configuratore')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Caricamento del catalogo offerto' })).toBeNull();      // dopo il salvataggio il pannello di caricamento si richiude
});

test('a file with errors lists them all, offers no save button, and nothing is sent to save', async () => {
  service.offeredCatalogLots.mockResolvedValue([lotInfo()]);
  service.previewOfferedCatalog.mockResolvedValue({ ok: false, errors: ['Riga 2: l\'ID 99999 non esiste nel catalogo di gara di questo lotto.', 'Mancano 1 voci del catalogo di gara: ID 239.'], warnings: [], rows: [] });
  render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
  await openImport();
  await screen.findByRole('button', { name: 'Scarica il modello Excel' });
  pick(); fireEvent.click(screen.getByRole('button', { name: 'Controlla il file' }));
  expect(await screen.findByText(/Il file non può essere salvato \(2 problemi\)/)).toBeInTheDocument();
  expect(screen.getByText(/l'ID 99999 non esiste/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Salva il catalogo offerto/ })).toBeNull();
  expect(service.importOfferedCatalog).not.toHaveBeenCalled();
});

test('the errors the server sends when saving are shown too', async () => {
  service.offeredCatalogLots.mockResolvedValue([lotInfo()]);
  service.previewOfferedCatalog.mockResolvedValue(okPreview);
  const failure = Object.assign(new Error('Il file contiene errori: nessuna voce è stata salvata.'), { errors: ['Riga 5: x'], warnings: [] });
  service.importOfferedCatalog.mockRejectedValue(failure);
  render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
  await openImport();
  await screen.findByRole('button', { name: 'Scarica il modello Excel' });
  pick(); fireEvent.click(screen.getByRole('button', { name: 'Controlla il file' }));
  fireEvent.click(await screen.findByRole('button', { name: /Salva il catalogo offerto/ }));
  expect(await screen.findByText(/nessuna voce è stata salvata/)).toBeInTheDocument();
  expect(screen.getByText('Riga 5: x')).toBeInTheDocument();
});

test('removing asks for confirmation and says the lot is back to the tender prices', async () => {
  service.offeredCatalogLots.mockResolvedValueOnce([lotInfo({ offered: { count: 27, meta: { fileName: 'a.xlsx' } } })]).mockResolvedValue([lotInfo()]);
  service.removeOfferedCatalog.mockResolvedValue({});
  render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Rimuovi il catalogo offerto' }));
  expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/tornerà a usare i prezzi di gara/));
  expect(await screen.findByText(/il lotto usa di nuovo i prezzi di gara/)).toBeInTheDocument();
  expect(service.removeOfferedCatalog).toHaveBeenCalledWith('poste-tet-2025', '2');
  window.confirm = jest.fn(() => false); service.removeOfferedCatalog.mockClear();
  service.offeredCatalogLots.mockResolvedValue([lotInfo({ offered: { count: 27, meta: {} } })]);
});

// ---- il collegamento con il resto dell'app: le pagine che leggono il catalogo usano quello effettivo ----
const src = f => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');
test('the Configuratore, Sviluppo and the lot of the contract all read the EFFECTIVE catalog (offered when present)', () => {
  expect(src('pages/ConfiguratorePage.js')).toMatch(/const catalog = useMemo\(\(\) => effectiveCatalog\(activeLot\), \[activeLot\]\)/);
  expect(src('pages/ConfiguratorePage.js')).toMatch(/offeredCatalog: l\.offeredCatalog \|\| \[\]/);
  // l'import (Tabella di Offerta ed Estimatore Catalogo) rilegge il file con il catalogo EFFETTIVO del lotto: quello offerto, se c'e'
  expect(src('pages/ConfiguratorePage.js')).toMatch(/if \(importLot\) parsed = await read\(effectiveCatalog\(importLot\)\)/);
  expect(src('configuratore/developmentRecord.js')).toMatch(/return effectiveCatalog\(lot\)/);
  const offeredLot = { lotId: '2', active: true, catalog: lotto2, offeredCatalog: [{ id: 236, prezzi: { REALIZZAZIONE: { Semplice: 1, Medio: 2, Complesso: 3 }, MODIFICA: { Semplice: 4, Medio: 5, Complesso: 6 } } }] };
  const withOffered = catalogFor([{ contractId: 'c', lots: [offeredLot] }], null, { contractId: 'c', lot: '2' }).find(e => e.id === 236);
  const tenderOnly = catalogFor([{ contractId: 'c', lots: [{ ...offeredLot, offeredCatalog: undefined }] }], null, { contractId: 'c', lot: '2' }).find(e => e.id === 236);
  expect(withOffered.prezzi.REALIZZAZIONE.Medio).toBe(2);
  expect(withOffered.nome).toBe('Realizzazione Single Page Application');
  expect(tenderOnly.prezzi.REALIZZAZIONE.Medio).toBe(2800);
});
test('the Admin reaches the page from the Home and from a route; the SuperAdmin finds a tab in the Archivio', () => {
  expect(src('pages/HomePage.js')).toMatch(/id: "catalogoofferto"[\s\S]*?roles: \["Admin"\]/);
  expect(src('App.js')).toMatch(/page === "catalogoofferto"\s+&& hasRole\("Admin", "SuperAdmin"\)/);
  expect(src('pages/ContractArchivePage.js')).toMatch(/\['offered', 'Voci di catalogo offerti'\]/);
});

test('the preview says which format was recognised and that the descriptions will be saved, and shows them', async () => {
  service.offeredCatalogLots.mockResolvedValue([lotInfo()]);
  service.previewOfferedCatalog.mockResolvedValue(okPreview);
  render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
  await openImport();
  await screen.findByRole('button', { name: 'Scarica il modello Excel' });
  expect(screen.getByText(/Caricalo così com’è/)).toBeInTheDocument();
  expect(screen.getByText(/Le altre colonne vengono ignorate/)).toBeInTheDocument();
  expect(screen.getByText(/Le colonne «Descrizione Driver», «Descrizione Semplice», «Descrizione Medio» e «Descrizione Complesso» sono facoltative/)).toBeInTheDocument();
  pick(); fireEvent.click(screen.getByRole('button', { name: 'Controlla il file' }));
  expect(await screen.findByText(/Formato riconosciuto: Foglio catalogo con prezzi offerti/)).toBeInTheDocument();
  expect(screen.getByText(/Descrizioni semplice\/medio\/complesso trovate per 1 voci: vengono salvate con i prezzi/)).toBeInTheDocument();
  expect(screen.getByText(/Descrizione del driver trovata per 1 voci: sostituisce quella di gara nel catalogo in uso/)).toBeInTheDocument();
  expect(screen.getByText('Descrizione del driver')).toBeInTheDocument();
  expect(screen.getByText('Descrizione del driver dal file')).toBeInTheDocument();
  expect(screen.getByText('Descrizioni per complessità')).toBeInTheDocument();
  expect(screen.getByText('- Numero Campi min uguale= 10')).toBeInTheDocument();
});
test('the Archivio shows the descriptions by complexity of the offered catalog under the voice, and the Configuratore in the voice detail', () => {
  expect(src('pages/ContractArchivePage.js')).toMatch(/Descrizione per complessità \(dal catalogo offerto\)/);
  expect(src('pages/ContractArchivePage.js')).toMatch(/Driver:<\/strong> \{driverText\}/);
  expect(src('pages/ContractArchivePage.js')).toMatch(/offered: l\.offeredCatalog \|\| \[\]/);
  expect(src('pages/ConfiguratorePage.js')).toMatch(/cc\.descrizioni && \["Semplice", "Medio", "Complesso"\]/);
});

describe('the loading part opens only on request', () => {
  test('with no catalog the button says «Carica catalogo»; with one it says «Aggiorna catalogo»', async () => {
    service.offeredCatalogLots.mockResolvedValue([lotInfo()]);
    const first = render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
    expect(await screen.findByRole('button', { name: 'Carica catalogo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aggiorna catalogo' })).toBeNull();
    first.unmount();
    service.offeredCatalogLots.mockResolvedValue([lotInfo({ offered: { count: 27, meta: { fileName: 'a.xlsx' } } })]);
    service.offeredCatalogTable.mockResolvedValue({ stamp: 's', loaded: true, meta: {}, rows: [] });
    render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
    expect(await screen.findByRole('button', { name: 'Aggiorna catalogo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carica catalogo' })).toBeNull();
  });
  test('nothing of the Excel import is on the page until the button is pressed; «Chiudi» hides it again and forgets the chosen file', async () => {
    service.offeredCatalogLots.mockResolvedValue([lotInfo()]);
    render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
    await screen.findByRole('button', { name: 'Carica catalogo' });
    for (const hidden of [/Scarica il modello Excel/, /Controlla il file/, /Scegli il file Excel/]) expect(screen.queryByRole('button', { name: hidden })).toBeNull();
    expect(screen.queryByLabelText('File Excel del catalogo offerto')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Caricamento del catalogo offerto' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Carica catalogo' }));
    const panel = screen.getByRole('region', { name: 'Caricamento del catalogo offerto' });
    expect(within(panel).getByText('Carica il catalogo offerto')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Scarica il modello Excel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carica catalogo' })).toBeNull();      // il pulsante non si ripete mentre il pannello e' aperto
    pick(); expect(within(panel).getByText('offerto.xlsx', { selector: '.oc-file-name' })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Chiudi' }));
    expect(screen.queryByRole('region', { name: 'Caricamento del catalogo offerto' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Carica catalogo' }));
    expect(screen.queryByText('offerto.xlsx', { selector: '.oc-file-name' })).toBeNull();      // il file scelto prima non resta
  });
  test('a lot with no tender voices cannot offer the Excel model (there is nothing to fill in)', async () => {
    service.offeredCatalogLots.mockResolvedValue([lotInfo({ tenderCount: 0 })]);
    render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
    await openImport();
    expect(await screen.findByRole('button', { name: 'Scarica il modello Excel' })).toBeDisabled();
  });
  test('the lot title, the summary cards and the empty state are shown', async () => {
    service.offeredCatalogLots.mockResolvedValue([lotInfo()]);
    render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
    expect(await screen.findByRole('heading', { name: /Poste TeT · Lotto 2 — Lotto 2/ })).toBeInTheDocument();
    const recap = screen.getByRole('group', { name: 'Riepilogo del catalogo' });
    expect(within(recap).getByText('Catalogo di gara')).toBeInTheDocument();
    expect(within(recap).getByText('Non caricato')).toBeInTheDocument();
    expect(screen.getByText('Il catalogo offerto non è ancora stato caricato')).toBeInTheDocument();
  });
  test('the table is the main content once loaded, and «Rimuovi» is not offered while the loading part is open', async () => {
    service.offeredCatalogLots.mockResolvedValue([lotInfo({ offered: { count: 27, meta: { fileName: 'a.xlsx' } } })]);
    service.offeredCatalogTable.mockResolvedValue({ stamp: 's', loaded: true, meta: {}, rows: [] });
    render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
    expect(await screen.findByRole('button', { name: 'Rimuovi il catalogo offerto' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Catalogo offerto caricato')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aggiorna catalogo' }));
    expect(screen.queryByRole('button', { name: 'Rimuovi il catalogo offerto' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Caricamento del catalogo offerto' })).toBeInTheDocument();
  });
});

test('leggendo una voce la pagina diventa quella della voce (via testata, riepilogo e caricamento); tornando all\'elenco tutto riappare', async () => {
  const row = id => ({ id, ambito: 'Frontend', nome: `Voce ${id}`, descrizioneGara: 'gara', covered: true, prezziGara: { REALIZZAZIONE: { Semplice: 1200, Medio: 2800, Complesso: 4800 }, MODIFICA: { Semplice: 280, Medio: 840, Complesso: 1400 } },
    descrizione: `Driver ${id}`, descrizioni: { Semplice: 'S', Medio: 'M', Complesso: 'C' }, prezzi: { REALIZZAZIONE: { Semplice: 600, Medio: 1400, Complesso: 2400 }, MODIFICA: { Semplice: 140, Medio: 420, Complesso: 700 } } });
  service.offeredCatalogLots.mockResolvedValue([lotInfo({ offered: { count: 2, meta: { fileName: 'catalogo.xlsx', importedAt: '2026-11-21T10:00:00.000Z' } } })]);
  service.offeredCatalogTable.mockResolvedValue({ stamp: 's', loaded: true, meta: {}, rows: [row('236'), row('239')] });
  render(<OfferedCatalogPanel contractId="poste-tet-2025" lotId="2" />);
  const head = await screen.findByRole('heading', { name: /Poste TeT · Lotto 2/ }); expect(head.closest('[hidden]')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Apri i dettagli della voce 236' }));
  expect(head.closest('[hidden]')).not.toBeNull(); expect(screen.queryByRole('button', { name: 'Aggiorna catalogo' })).toBeNull();          // il tasto c'e' ancora ma e' nascosto: non si vede e non si raggiunge
  expect(screen.getByRole('button', { name: 'Aggiorna catalogo', hidden: true }).closest('[hidden]')).not.toBeNull(); expect(screen.getByText(/Le iniziative già salvate non cambiano da sole/).closest('[hidden]')).not.toBeNull();
  const page = screen.getByRole('region', { name: 'Dettaglio della voce 236' }); expect(page.closest('[hidden]')).toBeNull(); expect(page).toHaveTextContent('Poste TeT · Lotto 2');
  fireEvent.click(within(page).getByRole('button', { name: /Torna all’elenco/ })); await waitFor(() => expect(head.closest('[hidden]')).toBeNull()); expect(screen.getByRole('button', { name: 'Aggiorna catalogo' }).closest('[hidden]')).toBeNull(); expect(screen.getByText(/Le iniziative già salvate non cambiano da sole/).closest('[hidden]')).toBeNull();
});
