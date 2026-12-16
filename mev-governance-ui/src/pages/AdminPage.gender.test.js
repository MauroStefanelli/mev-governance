import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import AdminPage from './AdminPage';
import * as service from '../services/mevService';

jest.mock('../services/mevService');
const users = [{ id: 7, username: 'annamaria', fullName: 'Annamaria Rossi', email: 'a@x.it', role: 'Editor', roles: ['Editor'], isActive: true, gender: 'F', theme: 'light' }, { id: 8, username: 'marco', fullName: 'Marco Neri', email: 'm@x.it', role: 'Editor', roles: ['Editor'], isActive: true, gender: null, theme: 'light' }];
beforeEach(() => { jest.resetAllMocks(); service.getUsers.mockResolvedValue(users); service.createUser.mockResolvedValue({}); service.updateUser.mockImplementation(async (id, body) => ({ id, username: body.username, fullName: body.fullName, email: body.email, gender: body.gender || null })); service.getAppRolePermissions.mockResolvedValue([]); });
const textInput = label => screen.getByText(label, { selector: 'label' }).parentElement.querySelector('input');
const show = async () => { render(<AdminPage currentRole="Admin" currentUserId={1} onThemeChange={() => {}} />); await screen.findByText('Annamaria Rossi'); };

describe('Genere in Gestione Utenti', () => {
  test('nuovo utente: scelta Non indicato / Femminile / Maschile, di partenza «Non indicato»', async () => {
    await show(); const select = screen.getByLabelText('Genere'); expect([...select.querySelectorAll('option')].map(o => o.textContent)).toEqual(['Non indicato', 'Femminile', 'Maschile']); expect(select).toHaveValue('');
  });
  test('il genere scelto parte con la creazione dell\'utente', async () => {
    await show(); fireEvent.change(textInput('Username'), { target: { value: 'giulia' } }); fireEvent.change(textInput('Nome Completo'), { target: { value: 'Giulia Bianchi' } });
    fireEvent.change(document.querySelector('input[type="password"]'), { target: { value: 'Password1!' } }); fireEvent.change(screen.getByLabelText('Genere'), { target: { value: 'F' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aggiungi' })); await waitFor(() => expect(service.createUser).toHaveBeenCalledTimes(1)); expect(service.createUser.mock.calls[0][0]).toMatchObject({ username: 'giulia', fullName: 'Giulia Bianchi', gender: 'F' });
  });
  test('dopo la creazione il genere torna a «Non indicato» (non si trascina al prossimo utente)', async () => {
    await show(); fireEvent.change(textInput('Username'), { target: { value: 'giulia' } }); fireEvent.change(textInput('Nome Completo'), { target: { value: 'Giulia Bianchi' } });
    fireEvent.change(document.querySelector('input[type="password"]'), { target: { value: 'Password1!' } }); fireEvent.change(screen.getByLabelText('Genere'), { target: { value: 'F' } }); fireEvent.click(screen.getByRole('button', { name: 'Aggiungi' }));
    await screen.findByText('Utente creato'); expect(screen.getByLabelText('Genere')).toHaveValue('');
  });
  test('la modifica mostra il genere già salvato (F per Annamaria, «Non indicato» per Marco)', async () => {
    await show(); const edit = name => { const row = screen.getByText(name).closest('tr'); fireEvent.click(within(row).getByTitle('Modifica dati utente')); };
    edit('Annamaria Rossi'); expect(screen.getByLabelText(/^Genere \(per il saluto/)).toHaveValue('F'); fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));
    edit('Marco Neri'); expect(screen.getByLabelText(/^Genere \(per il saluto/)).toHaveValue('');
  });
  test('salvare la modifica invia il genere cambiato e aggiorna l\'elenco senza ricaricare', async () => {
    await show(); fireEvent.click(within(screen.getByText('Marco Neri').closest('tr')).getByTitle('Modifica dati utente')); fireEvent.change(screen.getByLabelText(/^Genere \(per il saluto/), { target: { value: 'M' } }); fireEvent.click(within(screen.getByText('Modifica Utente').parentElement.parentElement).getByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(service.updateUser).toHaveBeenCalledWith(8, expect.objectContaining({ gender: 'M' }))); await screen.findByText('Utente aggiornato');
    fireEvent.click(within(screen.getByText('Marco Neri').closest('tr')).getByTitle('Modifica dati utente')); expect(screen.getByLabelText(/^Genere \(per il saluto/)).toHaveValue('M');
  });
  test('togliere il genere invia un valore vuoto', async () => {
    await show(); fireEvent.click(within(screen.getByText('Annamaria Rossi').closest('tr')).getByTitle('Modifica dati utente')); fireEvent.change(screen.getByLabelText(/^Genere \(per il saluto/), { target: { value: '' } }); fireEvent.click(within(screen.getByText('Modifica Utente').parentElement.parentElement).getByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(service.updateUser).toHaveBeenCalledWith(7, expect.objectContaining({ gender: '' })));
  });
});

describe('il ruolo «SuperAdmin» si offre solo a chi è SuperAdmin (il server lo rifiuta comunque agli Admin)', () => {
  const adminUsers = [...users, { id: 9, username: 'capo', fullName: 'Capo Super', email: 'c@x.it', role: 'SuperAdmin', roles: [], isActive: true, gender: null, theme: 'light' }];
  const roleOptions = select => [...select.querySelectorAll('option')].map(o => o.value);
  const showAs = async (currentRole) => { service.getUsers.mockResolvedValue(adminUsers); render(<AdminPage currentRole={currentRole} currentUserId={1} onThemeChange={() => {}} />); await screen.findByText('Annamaria Rossi'); };
  test('un Admin non vede «SuperAdmin» nel modulo «Nuovo Utente» né nel menu del ruolo di un utente normale', async () => {
    await showAs('Admin'); expect(roleOptions(document.getElementById('new-role') || document.querySelector('form select'))).not.toContain('SuperAdmin');
    const row = screen.getByText('Annamaria Rossi').closest('tr'); expect(roleOptions(within(row).getAllByRole('combobox')[0])).not.toContain('SuperAdmin'); expect(roleOptions(within(row).getAllByRole('combobox')[0])).toContain('Admin');
  });
  test('il SuperAdmin lo vede in entrambi i menu', async () => {
    await showAs('SuperAdmin'); expect(roleOptions(document.querySelector('form select'))).toContain('SuperAdmin'); const row = screen.getByText('Annamaria Rossi').closest('tr'); expect(roleOptions(within(row).getAllByRole('combobox')[0])).toContain('SuperAdmin');
  });
  test('se nell\'elenco c\'è comunque un SuperAdmin (non dovrebbe: il server lo toglie agli Admin) il suo menu mostra il suo ruolo invece di una scelta vuota', async () => {
    await showAs('Admin'); const row = screen.getByText('Capo Super').closest('tr'); const select = within(row).getAllByRole('combobox')[0]; expect(roleOptions(select)).toContain('SuperAdmin'); expect(select).toHaveValue('SuperAdmin');
  });
});
