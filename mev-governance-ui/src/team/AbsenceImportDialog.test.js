import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import AbsenceImportDialog from './AbsenceImportDialog';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => ({ previewAbsenceImport: jest.fn(), applyAbsenceImport: jest.fn() }));
const members = [{ id: 1, risorsa: 'Anna Rossi' }, { id: 2, risorsa: 'Lucia Verdi' }, { id: 3, risorsa: 'Mario Neri' }];
const person = (name, memberId, extra = {}) => ({ name, ambito: 'Collaudo', memberId, memberName: null, approximate: false, entries: 5, onNonWorkingDays: 0, ignored: [], ignoredCount: 0, byKind: { X: 4, M: 1 }, ...extra });
const preview = { sheet: 'FERIE', months: ['Gennaio 2026', 'Febbraio 2026'], from: '2026-01-01', to: '2026-02-28', people: [person('Rossi Anna', 1), person('Verdi Lucia', 2, { approximate: true, ignoredCount: 2, ignored: [{ day: '2026-01-14', value: 'R' }, { day: '2026-01-15', value: '2' }], onNonWorkingDays: 1 }), person('Sconosciuto Mario', null, { entries: 0, byKind: {} })], closureDays: [{ day: '2026-12-07', peopleWithF: 3, peopleTotal: 3, peopleWithAbsence: 0 }] };
const file = new File(['x'], 'ferie.xlsx');
const pick = async (onDone = jest.fn()) => {
  const view = render(<AbsenceImportDialog members={members} onClose={jest.fn()} onDone={onDone} onUnauthorized={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('File Excel delle ferie'), { target: { files: [file] } }); await screen.findByText(/Trovato il foglio/); return { ...view, onDone };
};
beforeEach(() => { service.previewAbsenceImport.mockReset().mockResolvedValue(preview); service.applyAbsenceImport.mockReset().mockResolvedValue({ people: 2, written: 9, replaced: 1, cleared: 0, skippedNonWorking: 1, addedClosures: 1 }); });

test('l’anteprima dice quanti mesi e persone ha trovato, e non scrive niente finché non si conferma', async () => {
  await pick(); expect(screen.getByText(/2 mesi/)).toBeInTheDocument(); expect(screen.getByText(/Trovato il foglio/)).toHaveTextContent('3 persone'); expect(service.applyAbsenceImport).not.toHaveBeenCalled();
});
test('i nomi riconosciuti sono già abbinati, quello sconosciuto no e lo dice', async () => {
  await pick(); expect(screen.getByLabelText('Risorsa per Rossi Anna')).toHaveValue('1'); expect(screen.getByLabelText('Risorsa per Verdi Lucia')).toHaveValue('2'); expect(screen.getByLabelText('Risorsa per Sconosciuto Mario')).toHaveValue('');
  expect(screen.getByText('nessuna risorsa con questo nome')).toBeInTheDocument(); expect(screen.getByText('abbinamento da controllare')).toBeInTheDocument();
});
test('mostra cosa importerà per ogni persona, le voci non capite con giorno e valore, e i giorni non lavorativi saltati', async () => {
  await pick(); expect(screen.getAllByText(/4 giorni interi · 1 mattine/).length).toBe(2); expect(screen.getByText(/2 voci non capite: «R» il 14\/01\/2026, «2» il 15\/01\/2026 — non importate/)).toBeInTheDocument(); expect(screen.getByText('1 su giorni non lavorativi: saltati')).toBeInTheDocument();
});
test('il tasto dice quante persone e quanti giorni scriverà, e conta solo gli abbinati', async () => {
  await pick(); expect(screen.getByRole('button', { name: 'Importa 2 persone (10 giorni)' })).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Risorsa per Verdi Lucia'), { target: { value: '' } }); expect(screen.getByRole('button', { name: 'Importa 1 persona (5 giorni)' })).toBeEnabled();
});
test('senza nessun abbinamento non si può importare', async () => {
  await pick(); fireEvent.change(screen.getByLabelText('Risorsa per Rossi Anna'), { target: { value: '' } }); fireEvent.change(screen.getByLabelText('Risorsa per Verdi Lucia'), { target: { value: '' } }); expect(screen.getByRole('button', { name: /^Importa 0 persone/ })).toBeDisabled();
});
test('due nomi sulla stessa risorsa sono segnalati e bloccano l’importazione', async () => {
  await pick(); fireEvent.change(screen.getByLabelText('Risorsa per Verdi Lucia'), { target: { value: '1' } }); expect(screen.getByRole('alert')).toHaveTextContent('Anna Rossi'); expect(screen.getByRole('button', { name: /^Importa/ })).toBeDisabled();
});
test('la conferma manda il file e SOLO gli abbinamenti scelti, con le due opzioni', async () => {
  const { onDone } = await pick(); fireEvent.change(screen.getByLabelText('Risorsa per Verdi Lucia'), { target: { value: '3' } }); fireEvent.click(screen.getByLabelText(/Sostituisci: togli/)); fireEvent.click(screen.getByRole('button', { name: /^Importa/ }));
  await waitFor(() => expect(service.applyAbsenceImport).toHaveBeenCalledTimes(1));
  expect(service.applyAbsenceImport).toHaveBeenCalledWith(file, [{ name: 'Rossi Anna', memberId: 1 }, { name: 'Verdi Lucia', memberId: 3 }], { replace: true, addClosures: true });
  const outcome = (await screen.findByText(/Importazione fatta/)).closest('p'); expect(outcome).toHaveTextContent('9 giorni nuovi'); expect(outcome).toHaveTextContent('1 corretti'); expect(outcome).toHaveTextContent('1 saltati (non lavorativi)'); expect(outcome).toHaveTextContent('1 chiusure aggiunte come festività'); expect(onDone).toHaveBeenCalled();
});
test('le chiusure del file (F che non sono festività nazionali) si mostrano e si possono escludere', async () => {
  await pick(); const box = screen.getByLabelText(/Aggiungi come festività le chiusure/); expect(box).toBeChecked(); expect(box.closest('label')).toHaveTextContent('07/12/2026 (3 persone su 3)'); fireEvent.click(box); fireEvent.click(screen.getByRole('button', { name: /^Importa/ }));
  await waitFor(() => expect(service.applyAbsenceImport.mock.calls[0][2]).toEqual({ replace: false, addClosures: false }));
});
test('un file che il server non legge mostra il suo messaggio e non lascia un’anteprima', async () => {
  service.previewAbsenceImport.mockRejectedValueOnce(new Error('Non trovo i mesi nella seconda riga (es. APRILE_2023).')); render(<AbsenceImportDialog members={members} onClose={jest.fn()} onDone={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('File Excel delle ferie'), { target: { files: [file] } }); expect(await screen.findByRole('alert')).toHaveTextContent('Non trovo i mesi'); expect(screen.queryByText(/Trovato il foglio/)).toBeNull();
});
test('un errore in conferma è mostrato e si può riprovare senza ricaricare il file', async () => {
  service.applyAbsenceImport.mockRejectedValueOnce(new Error('Un abbinamento punta a una risorsa che non esiste in questo contratto.')); await pick(); fireEvent.click(screen.getByRole('button', { name: /^Importa/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('non esiste in questo contratto'); expect(screen.getByRole('button', { name: /^Importa/ })).toBeEnabled();
});
test('Esc chiude la finestra, ma non mentre sta importando', async () => {
  const onClose = jest.fn(); let release; service.applyAbsenceImport.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ people: 1, written: 1, replaced: 0, cleared: 0, skippedNonWorking: 0, addedClosures: 0 }); }));
  render(<AbsenceImportDialog members={members} onClose={onClose} onDone={jest.fn()} />); fireEvent.change(screen.getByLabelText('File Excel delle ferie'), { target: { files: [file] } }); await screen.findByText(/Trovato il foglio/); fireEvent.click(screen.getByRole('button', { name: /^Importa/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Importo…' })).toBeDisabled()); fireEvent.keyDown(document, { key: 'Escape' }); expect(onClose).not.toHaveBeenCalled(); release(); await screen.findByText(/Importazione fatta/); fireEvent.keyDown(document, { key: 'Escape' }); expect(onClose).toHaveBeenCalled();
});
test('un 401 avvisa l’app invece di mostrare un errore', async () => {
  const unauthorized = jest.fn(); service.previewAbsenceImport.mockRejectedValueOnce(new Error('401')); render(<AbsenceImportDialog members={members} onClose={jest.fn()} onDone={jest.fn()} onUnauthorized={unauthorized} />); fireEvent.change(screen.getByLabelText('File Excel delle ferie'), { target: { files: [file] } });
  await waitFor(() => expect(unauthorized).toHaveBeenCalled()); expect(screen.queryByRole('alert')).toBeNull();
});
test('scegliere un altro file riparte da capo e non tiene i vecchi abbinamenti', async () => {
  await pick(); fireEvent.change(screen.getByLabelText('Risorsa per Rossi Anna'), { target: { value: '3' } }); service.previewAbsenceImport.mockResolvedValueOnce({ ...preview, people: [person('Rossi Anna', 1)] });
  fireEvent.change(screen.getByLabelText('File Excel delle ferie'), { target: { files: [new File(['y'], 'altro.xlsx')] } }); await waitFor(() => expect(screen.getByLabelText('Risorsa per Rossi Anna')).toHaveValue('1')); expect(screen.queryByLabelText('Risorsa per Verdi Lucia')).toBeNull();
});
