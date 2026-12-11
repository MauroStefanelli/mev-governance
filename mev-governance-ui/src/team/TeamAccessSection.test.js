import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TeamAccessSection from './TeamAccessSection';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => ({ getTeamMemberAccess: jest.fn(), grantTeamMemberAccess: jest.fn() }));
const member = { id: 7, risorsa: 'Anna Rossi', email: 'anna.rossi@capgemini.com' };
const info = (extra = {}) => ({ memberId: 7, name: 'Anna Rossi', email: 'anna.rossi@capgemini.com', hasEmail: true, accounts: [], suggestedUsername: 'anna.rossi', ...extra });
beforeEach(() => { jest.resetAllMocks(); service.getTeamMemberAccess.mockResolvedValue(info()); service.grantTeamMemberAccess.mockResolvedValue({ userId: 3, username: 'anna.rossi', createdAccount: true, alreadyLinked: false, contractRoles: ['Editor'] }); });
const open = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Crea account e associa al contratto' })); return screen.getByRole('group', { name: 'Crea l’accesso' }); };

test('un membro non ancora salvato dice di salvarlo prima, e non chiede nulla al server', () => {
  render(<TeamAccessSection member={null} canGrant />); expect(screen.getByText(/Salva prima il membro/)).toBeInTheDocument(); expect(service.getTeamMemberAccess).not.toHaveBeenCalled();
});
test('chi non può creare accessi non vede niente, e il server non viene interrogato', () => { const { container } = render(<TeamAccessSection member={member} canGrant={false} />); expect(container).toBeEmptyDOMElement(); expect(service.getTeamMemberAccess).not.toHaveBeenCalled(); });
test('se il server risponde 403 la sezione sparisce (l\'utente non ha il permesso, non è un errore)', async () => {
  service.getTeamMemberAccess.mockRejectedValue(Object.assign(new Error('x'), { status: 403 })); const { container } = render(<TeamAccessSection member={member} canGrant />); await waitFor(() => expect(container).toBeEmptyDOMElement());
});
test('per un membro senza account propone di crearlo, con il nome utente suggerito dall\'e-mail', async () => {
  render(<TeamAccessSection member={member} canGrant />); expect(await screen.findByText(/Questa risorsa non ha ancora un account/)).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: 'Crea account e associa al contratto' })); const form = screen.getByRole('group', { name: 'Crea l’accesso' }); expect(within(form).getByLabelText('Nome utente')).toHaveValue('anna.rossi');
});
test('il tasto resta spento finché mancano password valida e almeno un ruolo, e dice cosa serve', async () => {
  render(<TeamAccessSection member={member} canGrant />); const form = await open(); const go = within(form).getByRole('button', { name: 'Crea account e associa' }); expect(go).toBeDisabled();
  fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'corta' } }); expect(go).toBeDisabled(); fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'Password1!' } }); expect(go).toBeEnabled();
  fireEvent.click(within(form).getByRole('checkbox', { name: /Editor/ })); expect(go).toBeDisabled();            // toglie l'unico ruolo
  fireEvent.click(within(form).getByRole('checkbox', { name: /Developer/ })); expect(go).toBeEnabled(); expect(screen.getByText(/Almeno 8 caratteri/)).toBeInTheDocument();
});
test('un nome utente con spazi o troppo corto non si può inviare', async () => {
  render(<TeamAccessSection member={member} canGrant />); const form = await open(); fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'Password1!' } }); const go = within(form).getByRole('button', { name: 'Crea account e associa' });
  fireEvent.change(within(form).getByLabelText('Nome utente'), { target: { value: 'anna rossi' } }); expect(go).toBeDisabled(); fireEvent.change(within(form).getByLabelText('Nome utente'), { target: { value: 'an' } }); expect(go).toBeDisabled(); fireEvent.change(within(form).getByLabelText('Nome utente'), { target: { value: 'anna.r' } }); expect(go).toBeEnabled();
});
test('la password si può mostrare per controllarla, e parte nascosta', async () => {
  render(<TeamAccessSection member={member} canGrant />); const form = await open(); const field = within(form).getByLabelText(/Password iniziale/); expect(field).toHaveAttribute('type', 'password'); fireEvent.click(within(form).getByRole('button', { name: 'Mostra la password' })); expect(field).toHaveAttribute('type', 'text');
});
test('crea l\'accesso con nome utente, password, ruolo dell\'account e ruoli nel contratto scelti', async () => {
  render(<TeamAccessSection member={member} canGrant />); const form = await open(); fireEvent.change(within(form).getByLabelText('Nome utente'), { target: { value: ' anna.r ' } }); fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'Password1!' } });
  fireEvent.change(within(form).getByLabelText('Ruolo dell’account'), { target: { value: 'Developer' } }); fireEvent.click(within(form).getByRole('checkbox', { name: /Developer/ })); fireEvent.click(within(form).getByRole('button', { name: 'Crea account e associa' }));
  await waitFor(() => expect(service.grantTeamMemberAccess).toHaveBeenCalledWith(7, { username: 'anna.r', password: 'Password1!', accountRole: 'Developer', contractRoles: ['Editor', 'Developer'] }));
});
test('dopo la creazione dice cosa è successo, ricorda di comunicare le credenziali, e svuota la password', async () => {
  service.getTeamMemberAccess.mockResolvedValueOnce(info()).mockResolvedValueOnce(info({ accounts: [{ id: 3, username: 'anna.rossi', role: 'Editor', linked: true, roles: ['Editor'] }] }));
  render(<TeamAccessSection member={member} canGrant />); const form = await open(); fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'Password1!' } }); fireEvent.click(within(form).getByRole('button', { name: 'Crea account e associa' }));
  const ok = await screen.findByRole('status'); expect(ok).toHaveTextContent('Account «anna.rossi» creato e associato al contratto con il ruolo Editor'); expect(ok).toHaveTextContent('Comunica al collega nome utente e password iniziale'); expect(ok).not.toHaveTextContent('Password1!');
  expect(await screen.findByRole('list', { name: 'Account collegati' })).toHaveTextContent('anna.rossi · ruolo account Editor · nel contratto: Editor'); expect(screen.queryByLabelText(/Password iniziale/)).toBeNull();
});
test('se il server rifiuta (nome utente già usato) il messaggio è mostrato e il modulo resta aperto con i dati', async () => {
  service.grantTeamMemberAccess.mockRejectedValue(new Error('Il nome utente «anna.rossi» esiste già: scegline un altro.')); render(<TeamAccessSection member={member} canGrant />); const form = await open();
  fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'Password1!' } }); fireEvent.click(within(form).getByRole('button', { name: 'Crea account e associa' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('esiste già'); expect(within(screen.getByRole('group', { name: 'Crea l’accesso' })).getByLabelText(/Password iniziale/)).toHaveValue('Password1!'); expect(screen.getByRole('button', { name: 'Crea account e associa' })).toBeEnabled();
});
test('mentre salva il tasto è spento: non si può inviare due volte', async () => {
  let release; service.grantTeamMemberAccess.mockImplementation(() => new Promise(resolve => { release = () => resolve({ userId: 3, username: 'x', createdAccount: true, contractRoles: ['Editor'] }); }));
  render(<TeamAccessSection member={member} canGrant />); const form = await open(); fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'Password1!' } }); fireEvent.click(within(form).getByRole('button', { name: 'Crea account e associa' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Creo…' })).toBeDisabled()); expect(screen.getByRole('button', { name: 'Annulla' })).toBeDisabled(); release(); await screen.findByRole('status'); expect(service.grantTeamMemberAccess).toHaveBeenCalledTimes(1);
});
test('un 401 avvisa l\'app invece di mostrare un errore', async () => {
  const unauthorized = jest.fn(); service.grantTeamMemberAccess.mockRejectedValue(new Error('401')); render(<TeamAccessSection member={member} canGrant onUnauthorized={unauthorized} />); const form = await open();
  fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'Password1!' } }); fireEvent.click(within(form).getByRole('button', { name: 'Crea account e associa' })); await waitFor(() => expect(unauthorized).toHaveBeenCalled()); expect(screen.queryByRole('alert')).toBeNull();
});
test('senza e-mail nella scheda dice cosa fare e non offre di creare l\'accesso', async () => {
  service.getTeamMemberAccess.mockResolvedValue(info({ hasEmail: false, email: null })); render(<TeamAccessSection member={{ ...member, email: '' }} canGrant />); expect(await screen.findByRole('note')).toHaveTextContent('serve l’e-mail della risorsa'); expect(screen.queryByRole('button', { name: /Crea account/ })).toBeNull();
});
test('se l\'account con quell\'e-mail esiste già non chiede password né ruolo account: associa soltanto, e lo dice', async () => {
  service.getTeamMemberAccess.mockResolvedValue(info({ accounts: [{ id: 3, username: 'gia.presente', role: 'Editor', linked: false, roles: [] }] })); render(<TeamAccessSection member={member} canGrant />);
  expect(await screen.findByText(/Esiste già un account con questa e-mail/)).toHaveTextContent('gia.presente'); fireEvent.click(screen.getByRole('button', { name: 'Associa l’account al contratto' })); const form = screen.getByRole('group', { name: 'Crea l’accesso' });
  expect(within(form).queryByLabelText(/Password iniziale/)).toBeNull(); expect(within(form).queryByLabelText('Nome utente')).toBeNull(); expect(form).toHaveTextContent('non viene toccato (password e ruolo restano come sono)');
  fireEvent.click(within(form).getByRole('button', { name: 'Associa al contratto' })); await waitFor(() => expect(service.grantTeamMemberAccess).toHaveBeenCalledWith(7, expect.objectContaining({ contractRoles: ['Editor'] })));
});
test('se è già associato mostra i ruoli attuali e permette di cambiarli', async () => {
  service.getTeamMemberAccess.mockResolvedValue(info({ accounts: [{ id: 3, username: 'anna.rossi', role: 'Editor', linked: true, roles: ['Editor', 'Developer'] }] })); render(<TeamAccessSection member={member} canGrant />);
  expect(await screen.findByRole('list', { name: 'Account collegati' })).toHaveTextContent('nel contratto: Editor, Developer'); expect(screen.getByRole('button', { name: 'Cambia i ruoli nel contratto' })).toBeInTheDocument();
});
test('ogni ruolo del contratto ha una frase che dice cosa permette, e Admin avverte che lo dà un SuperAdmin', async () => {
  render(<TeamAccessSection member={member} canGrant />); const form = await open(); ['Editor', 'Developer', 'Client', 'Bid Manager', 'Admin'].forEach(role => expect(within(form).getByRole('checkbox', { name: new RegExp(role) })).toBeInTheDocument()); expect(form).toHaveTextContent('lo assegna solo un SuperAdmin');
  expect(within(form).getAllByRole('checkbox').map(box => box.closest('label').querySelector('b').textContent)).toEqual(['Editor', 'Developer', 'Client', 'Bid Manager', 'Admin']);
  // SuperAdmin non e' tra i ruoli: non si assegna da qui
  expect([...within(form).getByLabelText('Ruolo dell’account').querySelectorAll('option')].map(o => o.value)).toEqual(['Editor', 'Developer', 'Client', 'Admin']);
});
test('la password scritta non viene conservata dopo l\'invio, né resta visibile nel messaggio', async () => {
  service.getTeamMemberAccess.mockResolvedValueOnce(info()).mockResolvedValue(info());
  render(<TeamAccessSection member={member} canGrant />); let form = await open(); fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'Segreta123!' } }); fireEvent.click(within(form).getByRole('button', { name: 'Crea account e associa' })); await screen.findByRole('status');
  fireEvent.click(await screen.findByRole('button', { name: 'Crea account e associa al contratto' })); form = screen.getByRole('group', { name: 'Crea l’accesso' }); expect(within(form).getByLabelText(/Password iniziale/)).toHaveValue(''); expect(document.body.textContent).not.toContain('Segreta123!');
});
test('l\'e-mail del membro in scrittura nella scheda non ricarica la sezione a ogni lettera: conta quella salvata', async () => {
  const { rerender } = render(<TeamAccessSection member={{ id: 7, email: 'anna@x.it' }} canGrant />); await waitFor(() => expect(service.getTeamMemberAccess).toHaveBeenCalledTimes(1));
  rerender(<TeamAccessSection member={{ id: 7, email: 'anna@x.it' }} canGrant />); rerender(<TeamAccessSection member={{ id: 7, email: 'anna@x.it' }} canGrant />); expect(service.getTeamMemberAccess).toHaveBeenCalledTimes(1);
});
test('cambiando membro la sezione si riparte da capo (niente messaggi o password del membro precedente)', async () => {
  const { rerender } = render(<TeamAccessSection member={member} canGrant />); const form = await open(); fireEvent.change(within(form).getByLabelText(/Password iniziale/), { target: { value: 'Password1!' } });
  service.getTeamMemberAccess.mockResolvedValue(info({ memberId: 8, suggestedUsername: 'luca.verdi' })); rerender(<TeamAccessSection member={{ id: 8, risorsa: 'Luca Verdi', email: 'luca.verdi@capgemini.com' }} canGrant />);
  await waitFor(() => expect(service.getTeamMemberAccess).toHaveBeenCalledWith(8)); expect(screen.queryByLabelText(/Password iniziale/)).toBeNull(); expect(screen.queryByRole('status')).toBeNull();
});
