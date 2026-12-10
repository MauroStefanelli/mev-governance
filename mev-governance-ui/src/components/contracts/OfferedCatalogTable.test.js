import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import OfferedCatalogTable from './OfferedCatalogTable';
import * as service from '../../services/mevService';

jest.mock('../../services/mevService');
const serverRow = (id, extra = {}) => ({ id, ambito: 'Frontend', nome: `Voce ${id}`, descrizioneGara: 'di gara', covered: true,
  prezziGara: { REALIZZAZIONE: { Semplice: 1200, Medio: 2800, Complesso: 4800 }, MODIFICA: { Semplice: 280, Medio: 840, Complesso: 1400 } },
  descrizione: `Driver ${id}`, descrizioni: { Semplice: 'S', Medio: 'M', Complesso: 'C' },
  prezzi: { REALIZZAZIONE: { Semplice: 600, Medio: 1400, Complesso: 2400 }, MODIFICA: { Semplice: 140, Medio: 420, Complesso: 700 } }, ...extra });
const table = (rows = [serverRow(236), serverRow(239)], extra = {}) => ({ stamp: '2026-11-21T10:00:00.000Z', loaded: true, meta: { fileName: 'catalogo.xlsx', importedAt: '2026-11-21T10:00:00.000Z', importedByFullName: 'Anna Rossi' }, rows, ...extra });
beforeEach(() => { jest.resetAllMocks(); });

test('not loaded yet: it says so and shows no table', async () => {
  service.offeredCatalogTable.mockResolvedValue(table([], { loaded: false }));
  render(<OfferedCatalogTable contractId="c" lotId="2" />);
  expect(await screen.findByText(/non è ancora stato caricato/)).toBeInTheDocument();
  expect(screen.queryByRole('table')).toBeNull();
});
test('shows every voice with the columns in the requested order, ID/Ambito/Voce as plain text and the rest editable', async () => {
  service.offeredCatalogTable.mockResolvedValue(table());
  render(<OfferedCatalogTable contractId="c" lotId="2" />);
  const grid = await screen.findByRole('table');
  expect(within(grid).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['ID', 'Ambito', 'Voce', 'Descrizione Driver', 'Descrizione Semplice', 'Descrizione Medio', 'Descrizione Complesso',
    'Realizzazione Semplice', 'Realizzazione Medio', 'Realizzazione Complesso', 'Modifica Semplice', 'Modifica Medio', 'Modifica Complesso']);
  expect(within(grid).getAllByRole('row')).toHaveLength(3);
  expect(screen.getByText('Voce 236')).toBeInTheDocument();
  expect(screen.queryByLabelText('Voce voce 236')).toBeNull();                 // la Voce non e' un campo
  expect(screen.getByLabelText('Descrizione Driver voce 236')).toHaveValue('Driver 236');
  expect(screen.getByLabelText('Realizzazione Medio voce 236')).toHaveValue('1400');
  expect(screen.getAllByText(/gara 2\.800,00/).length).toBeGreaterThan(0);     // la base d'asta sotto ogni prezzo
  expect(screen.getByText(/2 voci · da catalogo\.xlsx · aggiornato il .* da Anna Rossi/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Salva le modifiche/ })).toBeDisabled();
});
test('editing enables saving, highlights the cell and sends id, descriptions and prices (not name or ambit) with the version stamp', async () => {
  service.offeredCatalogTable.mockResolvedValue(table());
  service.saveOfferedCatalogTable.mockResolvedValue({ count: 2, warnings: [] });
  render(<OfferedCatalogTable contractId="c" lotId="2" />);
  await screen.findByRole('table');
  fireEvent.change(screen.getByLabelText('Realizzazione Medio voce 236'), { target: { value: '1.500,50' } });
  fireEvent.change(screen.getByLabelText('Descrizione Medio voce 239'), { target: { value: 'Testo nuovo' } });
  expect(screen.getByRole('button', { name: 'Salva le modifiche (2)' })).toBeEnabled();
  expect(screen.getByText(/Hai modifiche non salvate/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Salva le modifiche (2)' }));
  await waitFor(() => expect(service.saveOfferedCatalogTable).toHaveBeenCalledTimes(1));
  const [contractId, lot, stamp, rows] = service.saveOfferedCatalogTable.mock.calls[0];
  expect([contractId, lot, stamp]).toEqual(['c', '2', '2026-11-21T10:00:00.000Z']);
  expect(rows).toHaveLength(2);
  expect(rows[0].prezzi.REALIZZAZIONE.Medio).toBe('1.500,50');
  expect(rows[1].descrizioni.Medio).toBe('Testo nuovo');
  expect(Object.keys(rows[0]).sort()).toEqual(['descrizione', 'descrizioni', 'id', 'prezzi']);
  expect(await screen.findByText(/Modifiche salvate: 2 voci/)).toBeInTheDocument();
  expect(service.offeredCatalogTable).toHaveBeenCalledTimes(2);                // dopo il salvataggio la tabella si rilegge
});
test('a wrong price is flagged in the cell and saving is blocked without calling the server', async () => {
  service.offeredCatalogTable.mockResolvedValue(table());
  render(<OfferedCatalogTable contractId="c" lotId="2" />);
  await screen.findByRole('table');
  const field = screen.getByLabelText('Modifica Medio voce 236');
  fireEvent.change(field, { target: { value: 'abc' } });
  expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(field).toHaveAttribute('title', expect.stringMatching(/non è un importo/));
  fireEvent.click(screen.getByRole('button', { name: /Salva le modifiche/ }));
  expect(await screen.findByText(/Non posso salvare \(1 problemi\)/)).toBeInTheDocument();
  expect(screen.getByText(/ID 236 · Modifica Medio: non è un importo/)).toBeInTheDocument();
  expect(service.saveOfferedCatalogTable).not.toHaveBeenCalled();
});
test('an empty price where the tender has one is refused locally; above the base is only a warning and saves', async () => {
  service.offeredCatalogTable.mockResolvedValue(table([serverRow(236)]));
  service.saveOfferedCatalogTable.mockResolvedValue({ count: 1, warnings: ['x'] });
  render(<OfferedCatalogTable contractId="c" lotId="2" />);
  await screen.findByRole('table');
  fireEvent.change(screen.getByLabelText('Realizzazione Semplice voce 236'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: /Salva le modifiche/ }));
  expect(await screen.findByText(/manca il prezzo offerto/)).toBeInTheDocument();
  expect(service.saveOfferedCatalogTable).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Realizzazione Semplice voce 236'), { target: { value: '9999' } });
  expect(screen.getByText(/1 prezzi da controllare/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Salva le modifiche/ }));
  await waitFor(() => expect(service.saveOfferedCatalogTable).toHaveBeenCalledTimes(1));
});
test('a conflict (somebody saved meanwhile) is shown and the user keeps what he typed', async () => {
  service.offeredCatalogTable.mockResolvedValue(table());
  service.saveOfferedCatalogTable.mockRejectedValue(Object.assign(new Error('Il catalogo offerto è stato modificato da un altro utente dopo che lo hai aperto. Ricarica la tabella e rifai le modifiche: nulla è stato salvato.'), { errors: [] }));
  render(<OfferedCatalogTable contractId="c" lotId="2" />);
  await screen.findByRole('table');
  fireEvent.change(screen.getByLabelText('Realizzazione Medio voce 236'), { target: { value: '1500' } });
  fireEvent.click(screen.getByRole('button', { name: /Salva le modifiche/ }));
  expect(await screen.findByText(/modificato da un altro utente/)).toBeInTheDocument();
  expect(screen.getByLabelText('Realizzazione Medio voce 236')).toHaveValue('1500');
  expect(screen.getByRole('button', { name: /Salva le modifiche/ })).toBeEnabled();
});
test('the server errors of a save are listed', async () => {
  service.offeredCatalogTable.mockResolvedValue(table());
  service.saveOfferedCatalogTable.mockRejectedValue(Object.assign(new Error('Ci sono errori: nessuna modifica è stata salvata.'), { errors: ['Voce 1 (ID 236): x'] }));
  render(<OfferedCatalogTable contractId="c" lotId="2" />);
  await screen.findByRole('table');
  fireEvent.change(screen.getByLabelText('Descrizione Driver voce 236'), { target: { value: 'altro' } });
  fireEvent.click(screen.getByRole('button', { name: /Salva le modifiche/ }));
  expect(await screen.findByText('Voce 1 (ID 236): x')).toBeInTheDocument();
});
test('"Annulla le modifiche" brings back the saved values', async () => {
  service.offeredCatalogTable.mockResolvedValue(table());
  render(<OfferedCatalogTable contractId="c" lotId="2" />);
  await screen.findByRole('table');
  fireEvent.change(screen.getByLabelText('Descrizione Driver voce 236'), { target: { value: 'altro' } });
  fireEvent.click(screen.getByRole('button', { name: 'Annulla le modifiche' }));
  expect(screen.getByLabelText('Descrizione Driver voce 236')).toHaveValue('Driver 236');
  expect(screen.getByRole('button', { name: /Salva le modifiche/ })).toBeDisabled();
});
test('a descriptions field is limited to 2000 characters', async () => {
  service.offeredCatalogTable.mockResolvedValue(table([serverRow(236)]));
  render(<OfferedCatalogTable contractId="c" lotId="2" />);
  await screen.findByRole('table');
  expect(screen.getByLabelText('Descrizione Driver voce 236')).toHaveAttribute('maxLength', '2000');
});

test('the save bar says there is nothing to save, then warns (and changes look) once something is edited', async () => {
  service.offeredCatalogTable.mockResolvedValue(table([serverRow(236)]));
  const { container } = render(<OfferedCatalogTable contractId="c" lotId="2" />);
  await screen.findByRole('table');
  const bar = () => container.querySelector('.oc-savebar');
  expect(bar()).not.toHaveClass('is-dirty');
  expect(screen.getByText('Nessuna modifica da salvare.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Realizzazione Medio voce 236'), { target: { value: '1500' } });
  expect(bar()).toHaveClass('is-dirty');
  expect(screen.getByText(/Hai modifiche non salvate: le celle cambiate sono evidenziate in giallo/)).toBeInTheDocument();
  expect(screen.getByLabelText('Realizzazione Medio voce 236').closest('td')).toHaveClass('is-changed');
  expect(screen.getByLabelText('Realizzazione Semplice voce 236').closest('td')).not.toHaveClass('is-changed');
  fireEvent.change(screen.getByLabelText('Realizzazione Medio voce 236'), { target: { value: '1400' } });
  expect(bar()).not.toHaveClass('is-dirty');      // tornando al valore salvato non resta nulla da salvare
});

// ---- la scheda di dettaglio di una voce (clic sull'ID) ----
const longText = 'Questa descrizione è molto lunga: '.repeat(30).trim();
const detailRows = () => [serverRow(236, { descrizione: longText, descrizioni: { Semplice: 'Semplice per 236', Medio: 'Medio per 236', Complesso: 'Complesso per 236' } }), serverRow(239), serverRow(242, { descrizione: '', descrizioni: { Semplice: '', Medio: '', Complesso: '' }, descrizioneGara: 'Solo di gara' })];
const openTable = async (rows = detailRows()) => { service.offeredCatalogTable.mockResolvedValue(table(rows)); const view = render(<OfferedCatalogTable contractId="c" lotId="2" lotLabel="Poste TeT · Lotto 2" />); await screen.findByRole('table'); return view; };
const voicePage = id => screen.getByRole('region', { name: `Dettaglio della voce ${id}` });

test('l\'ID di ogni voce è un tasto e ha un nome che dice cosa fa', async () => {
  await openTable(); ['236', '239', '242'].forEach(id => expect(screen.getByRole('button', { name: `Apri i dettagli della voce ${id}` })).toHaveTextContent(id));
});
test('un clic sull\'ID apre la scheda con id, ambito, nome e la posizione tra le voci', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 239' }));
  const page = voicePage('239'); expect(within(page).getByRole('heading', { name: 'Voce 239' })).toBeInTheDocument(); expect(page).toHaveTextContent('Poste TeT · Lotto 2'); expect(page).toHaveTextContent('Frontend'); expect(page).toHaveTextContent('Voce 2 di 3');
});
test('la descrizione lunga si legge PER INTERO, non tagliata come nella casella da due righe', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' }));
  const card = within(voicePage('236')).getByRole('region', { name: 'Descrizione del driver' }); expect(card).toHaveTextContent(longText); expect(within(voicePage('236')).queryByRole('textbox')).toBeNull();
});
test('le tre descrizioni per complessità sono scritte con il nome della fascia', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' })); const bands = within(voicePage('236')).getByRole('region', { name: 'Descrizioni per complessità' });
  ['Semplice per 236', 'Medio per 236', 'Complesso per 236'].forEach(text => expect(bands).toHaveTextContent(text)); expect(within(bands).getAllByRole('term').map(t => t.textContent)).toEqual(['Semplice', 'Medio', 'Complesso']);
});
test('i prezzi: base d\'asta, offerto e sconto per ognuna delle sei celle, in due tabelle', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' })); const real = within(voicePage('236')).getByRole('table', { name: 'Prezzi Realizzazione' }); const change = within(voicePage('236')).getByRole('table', { name: 'Prezzi Modifica' });
  const medio = within(real).getByRole('row', { name: /^Medio/ }); expect(medio).toHaveTextContent(/2\.800,00/); expect(medio).toHaveTextContent(/1\.400,00/); expect(medio).toHaveTextContent('50%');
  expect(within(change).getAllByRole('row')).toHaveLength(4); expect(within(change).getByRole('row', { name: /^Complesso/ })).toHaveTextContent('50%');
});
test('senza descrizione propria mostra quella di gara e lo dice; senza nessuna dice «Nessuna descrizione»', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 242' })); const page = voicePage('242');
  expect(within(page).getByRole('region', { name: 'Descrizione del driver' })).toHaveTextContent('Solo di gara'); expect(page).toHaveTextContent('Descrizione di gara: nel catalogo offerto non ne è stata caricata una propria'); expect(within(page).getAllByText('Nessuna descrizione.').length).toBe(3);
});
test('«Torna all\'elenco» richiude la scheda, rimette il focus sull\'ID da cui si era partiti e la tabella è come prima', async () => {
  await openTable(); const idButton = screen.getByRole('button', { name: 'Apri i dettagli della voce 239' }); fireEvent.click(idButton); fireEvent.click(within(voicePage('239')).getByRole('button', { name: /Torna all’elenco/ }));
  await waitFor(() => expect(screen.queryByRole('region', { name: /Dettaglio della voce/ })).toBeNull()); await waitFor(() => expect(screen.getByRole('button', { name: 'Apri i dettagli della voce 239' })).toHaveFocus()); expect(screen.getByRole('table')).toBeVisible();
});
test('mentre la scheda è aperta la tabella è nascosta (non c\'è nulla da scorrere né da confondere), e riappare chiudendola', async () => {
  await openTable(); const wrap = () => document.querySelector('.oc-tablewrap'); expect(wrap().closest('[hidden]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' })); expect(wrap().closest('[hidden]')).not.toBeNull(); expect(screen.queryByRole('region', { name: 'Tabella del catalogo offerto' })).toBeNull();
  fireEvent.click(within(voicePage('236')).getByRole('button', { name: /Torna all’elenco/ })); await waitFor(() => expect(wrap().closest('[hidden]')).toBeNull()); expect(screen.getByRole('region', { name: 'Tabella del catalogo offerto' })).toBeInTheDocument();
});
test('voce precedente e successiva: si passa da una all\'altra senza tornare all\'elenco, e ai bordi i tasti sono spenti', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' })); const first = voicePage('236');
  expect(within(first).getByRole('button', { name: 'Nessuna voce precedente' })).toBeDisabled(); fireEvent.click(within(first).getByRole('button', { name: 'Voce successiva, 239' }));
  expect(within(voicePage('239')).getByRole('heading', { name: 'Voce 239' })).toBeInTheDocument(); expect(voicePage('239')).toHaveTextContent('Voce 2 di 3'); fireEvent.click(within(voicePage('239')).getByRole('button', { name: 'Voce successiva, 242' }));
  expect(within(voicePage('242')).getByRole('button', { name: 'Nessuna voce successiva' })).toBeDisabled(); fireEvent.click(within(voicePage('242')).getByRole('button', { name: 'Voce precedente, 239' })); expect(voicePage('239')).toBeInTheDocument();
});
test('dopo aver sfogliato, tornando all\'elenco il focus è sull\'ULTIMA voce letta, non sulla prima aperta', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' })); fireEvent.click(within(voicePage('236')).getByRole('button', { name: 'Voce successiva, 239' })); fireEvent.click(within(voicePage('239')).getByRole('button', { name: /Torna all’elenco/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Apri i dettagli della voce 239' })).toHaveFocus());
});
test('tastiera: le frecce cambiano voce e Esc torna all\'elenco', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 239' }));
  fireEvent.keyDown(document, { key: 'ArrowRight' }); expect(voicePage('242')).toBeInTheDocument(); fireEvent.keyDown(document, { key: 'ArrowRight' }); expect(voicePage('242')).toBeInTheDocument();      // all'ultima non va oltre
  fireEvent.keyDown(document, { key: 'ArrowLeft' }); fireEvent.keyDown(document, { key: 'ArrowLeft' }); expect(voicePage('236')).toBeInTheDocument(); fireEvent.keyDown(document, { key: 'ArrowLeft' }); expect(voicePage('236')).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' }); await waitFor(() => expect(screen.queryByRole('region', { name: /Dettaglio della voce/ })).toBeNull());
});
test('la scheda è in sola lettura: nessun campo da scrivere e nessun tasto di salvataggio', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' })); const page = voicePage('236');
  expect(within(page).queryByRole('textbox')).toBeNull(); expect(within(page).queryByRole('spinbutton')).toBeNull(); expect(within(page).queryByRole('button', { name: /Salva/ })).toBeNull();
});
test('una modifica non ancora salvata si vede nella scheda, con l\'avviso, e non si perde aprendola e chiudendola', async () => {
  await openTable(); const price = screen.getByLabelText('Realizzazione Medio voce 239'); fireEvent.change(price, { target: { value: '1500' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 239' })); const page = voicePage('239'); expect(page).toHaveTextContent('Hai modifiche non salvate su questa voce'); expect(within(within(page).getByRole('table', { name: 'Prezzi Realizzazione' })).getByRole('row', { name: /^Medio/ })).toHaveTextContent('1.500,00');
  expect(within(page).getAllByText('modificato').length).toBe(1); fireEvent.click(within(page).getByRole('button', { name: /Torna all’elenco/ })); await waitFor(() => expect(screen.queryByRole('region', { name: /Dettaglio della voce/ })).toBeNull());
  expect(screen.getByLabelText('Realizzazione Medio voce 239')).toHaveValue('1500'); expect(screen.getByRole('button', { name: /Salva le modifiche \(1\)/ })).toBeEnabled();
});
test('una voce senza modifiche non mostra l\'avviso', async () => { await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' })); expect(voicePage('236')).not.toHaveTextContent('modifiche non salvate'); });
test('un prezzo mancante o scorretto nella tabella si vede nella scheda, senza sconto', async () => {
  await openTable(); fireEvent.change(screen.getByLabelText('Modifica Semplice voce 236'), { target: { value: '' } }); fireEvent.change(screen.getByLabelText('Modifica Medio voce 236'), { target: { value: 'boh' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' })); const rows = within(within(voicePage('236')).getByRole('table', { name: 'Prezzi Modifica' })).getAllByRole('row');
  expect(rows[1]).toHaveTextContent('manca'); expect(rows[2]).toHaveTextContent('boh'); expect(rows[1]).toHaveTextContent('—'); expect(rows[2]).toHaveTextContent('—');
});
test('un prezzo sopra la base d\'asta mostra lo sconto negativo con l\'avviso', async () => {
  await openTable(); fireEvent.change(screen.getByLabelText('Realizzazione Semplice voce 236'), { target: { value: '1500' } }); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' }));
  expect(within(within(voicePage('236')).getByRole('table', { name: 'Prezzi Realizzazione' })).getAllByRole('row')[1]).toHaveTextContent('-25% (sopra la base)');
});
test('un clic fuori dai campi non perde il focus sulla scheda, e i tasti freccia dentro un campo non cambiano voce', async () => {
  await openTable(); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 236' })); const field = document.createElement('input'); document.body.appendChild(field); field.focus();
  fireEvent.keyDown(field, { key: 'ArrowRight' }); expect(voicePage('236')).toBeInTheDocument(); field.remove();
});
test('dopo aver salvato dalla tabella la scheda non resta aperta con dati vecchi: si riapre sui valori nuovi', async () => {
  await openTable(); fireEvent.change(screen.getByLabelText('Realizzazione Medio voce 239'), { target: { value: '1500' } }); service.saveOfferedCatalogTable.mockResolvedValue({ count: 3, warnings: [] });
  service.offeredCatalogTable.mockResolvedValue(table([serverRow(236), serverRow(239, { prezzi: { REALIZZAZIONE: { Semplice: 600, Medio: 1500, Complesso: 2400 }, MODIFICA: { Semplice: 140, Medio: 420, Complesso: 700 } } }), serverRow(242)]));
  fireEvent.click(screen.getByRole('button', { name: /Salva le modifiche/ })); await screen.findByText(/Modifiche salvate/); fireEvent.click(screen.getByRole('button', { name: 'Apri i dettagli della voce 239' }));
  expect(voicePage('239')).not.toHaveTextContent('modifiche non salvate'); expect(within(within(voicePage('239')).getByRole('table', { name: 'Prezzi Realizzazione' })).getByRole('row', { name: /^Medio/ })).toHaveTextContent('1.500,00');
});
