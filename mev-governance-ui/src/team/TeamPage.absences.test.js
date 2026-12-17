import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TeamPage from '../pages/TeamPage';
import { useTool } from './menuHelpers';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => ({ getTeam: jest.fn(), createTeamMember: jest.fn(), updateTeamMember: jest.fn(), deleteTeamMember: jest.fn(), importTeam: jest.fn(), getAbsences: jest.fn(), setAbsenceDay: jest.fn(), setAbsenceRange: jest.fn(), addTeamHoliday: jest.fn(), deleteTeamHoliday: jest.fn(), downloadAbsencesExcel: jest.fn(), previewAbsenceImport: jest.fn(), applyAbsenceImport: jest.fn(), getTeamMemberAccess: jest.fn(), grantTeamMemberAccess: jest.fn() }));
const team = [{ id: 1, risorsa: 'Anna Rossi', ambito: 'Collaudo', cor: 100, percImpegno: 100 }, { id: 2, risorsa: 'Luca Verdi', ambito: 'PM', cor: 100, percImpegno: 100, dataUscita: '2020-01-31' }, { id: 3, risorsa: 'Mario Neri', ambito: 'PM', cor: 100, percImpegno: 100 }];
beforeEach(() => {
  localStorage.clear(); Object.values(service).forEach(fn => fn.mockReset?.());
  service.getTeam.mockResolvedValue(team);
  service.getAbsences.mockResolvedValue({ from: '2026-01-01', to: '2026-01-31', contract: 'C', kinds: [{ code: 'X', label: 'Giorno intero', weight: 1, group: 'ferie', color: '92D050' }], months: [], customHolidays: [], canEdit: true });
});

test('la pagina Team ha due schede e si apre sulle risorse, come prima', async () => {
  render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} />); const tabs = await screen.findByRole('tablist', { name: 'Sezioni del Team' });
  expect(within(tabs).getAllByRole('tab').map(t => t.textContent)).toEqual(['Risorse', 'Gestione Presenze']); expect(screen.getByRole('tab', { name: 'Risorse' })).toHaveAttribute('aria-selected', 'true'); expect(screen.getByText(/Team Attivo/)).toBeVisible(); expect(service.getAbsences).not.toHaveBeenCalled();
});
test('la scheda «Gestione Presenze» si apre solo al clic e carica le assenze; la tabella delle risorse resta ma nascosta', async () => {
  render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} />); await screen.findByRole('tablist'); fireEvent.click(screen.getByRole('tab', { name: 'Gestione Presenze' }));
  await waitFor(() => expect(service.getAbsences).toHaveBeenCalled()); expect(screen.getByRole('tab', { name: 'Gestione Presenze' })).toHaveAttribute('aria-selected', 'true'); expect(document.getElementById('team-panel-anagrafica')).not.toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Risorse' })); expect(document.getElementById('team-panel-anagrafica')).toBeVisible(); expect(screen.queryByRole('button', { name: /Inserisci un periodo/ })).toBeNull();
});
test('a Gestione Presenze arrivano solo le risorse ATTIVE (chi è uscito non si può selezionare)', async () => {
  render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} />); await screen.findByRole('tablist'); fireEvent.click(screen.getByRole('tab', { name: 'Gestione Presenze' })); await waitFor(() => expect(service.getAbsences).toHaveBeenCalled());
  await screen.findByRole('button', { name: /^.?\s*Inserisci/ }); useTool('Inserisci un periodo'); const options = [...within(screen.getByRole('dialog')).getByLabelText('Risorsa').querySelectorAll('option')].map(o => o.textContent); expect(options).toEqual(['Anna Rossi', 'Mario Neri']);
});
test('i tasti delle due schede hanno una dimensione adatta al tocco e un nome accessibile', async () => {
  render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} />); const tab = await screen.findByRole('tab', { name: 'Gestione Presenze' }); expect(tab).toHaveAttribute('aria-controls', 'team-panel-ferie'); expect(tab.className).toContain('abs-tab');
});

// ---------------------------------------------------------------- accesso all'app dalla scheda del membro
describe('accesso all\'app dalla scheda del Team', () => {
  const risorsaField = () => screen.getByText(/^Risorsa/, { selector: 'label' }).parentElement.querySelector('input');
  const access = { memberId: 1, name: 'Anna Rossi', email: 'anna.rossi@capgemini.com', hasEmail: true, accounts: [], suggestedUsername: 'anna.rossi' };
  beforeEach(() => {
    service.getTeamMemberAccess.mockResolvedValue(access); service.grantTeamMemberAccess.mockResolvedValue({ userId: 3, username: 'anna.rossi', createdAccount: true, contractRoles: ['Editor'] });
    service.createTeamMember.mockResolvedValue({ id: 99, risorsa: 'Nuova Persona', ambito: 'PM', cor: 100, percImpegno: 100, email: 'nuova@capgemini.com' }); service.updateTeamMember.mockImplementation(async (id, body) => ({ id, ...body }));
  });
  const render2 = (props = {}) => render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} {...props} />);
  const openMember = async name => { render2(); fireEvent.click(await screen.findByText(name)); };

  test('aprendo un membro esistente un Admin vede «Accesso all\'app»', async () => { await openMember('Anna Rossi'); expect(await screen.findByRole('region', { name: 'Accesso all\'app' })).toBeInTheDocument(); await waitFor(() => expect(service.getTeamMemberAccess).toHaveBeenCalledWith(1)); });
  test('un SuperAdmin la vede', async () => { render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="SuperAdmin" roles={['SuperAdmin']} />); fireEvent.click(await screen.findByText('Anna Rossi')); expect(await screen.findByRole('region', { name: 'Accesso all\'app' })).toBeInTheDocument(); });
  test.each([['Editor'], ['Developer'], ['Bid Manager'], ['Client']])('un %s non vede «Risorse», né le schede dei membri, né l\'accesso all\'app, e il server non viene interrogato per l\'accesso', async role => {
    render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role={role} roles={[role]} />); await screen.findByRole('heading', { name: /Gestione Presenze/ });
    expect(screen.queryByRole('tab', { name: 'Risorse' })).toBeNull(); expect(screen.queryByRole('tablist')).toBeNull(); expect(screen.queryByText('Costo al giorno')).toBeNull(); expect(screen.queryByRole('button', { name: /Nuovo membro/ })).toBeNull(); expect(screen.queryByRole('region', { name: 'Accesso all\'app' })).toBeNull();
    expect(service.getTeamMemberAccess).not.toHaveBeenCalled();
  });
  test('un Admin per ruolo di contratto (non nell\'account) la vede', async () => { render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Editor" roles={['Editor', 'Admin']} />); fireEvent.click(await screen.findByText('Anna Rossi')); expect(await screen.findByRole('region', { name: 'Accesso all\'app' })).toBeInTheDocument(); });
  test('in un NUOVO membro la sezione dice di salvare prima', async () => { render2(); fireEvent.click(await screen.findByRole('button', { name: /Nuovo membro/ })); expect(await screen.findByText(/Salva prima il membro/)).toBeInTheDocument(); expect(service.getTeamMemberAccess).not.toHaveBeenCalled(); });
  test('salvando un nuovo membro la scheda NON si chiude: si apre sul membro creato, con la sezione pronta a creare l\'accesso', async () => {
    render2(); fireEvent.click(await screen.findByRole('button', { name: /Nuovo membro/ })); fireEvent.change(risorsaField(), { target: { value: 'Nuova Persona' } }); fireEvent.click(screen.getByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(service.createTeamMember).toHaveBeenCalled()); expect(await screen.findByText('Modifica membro')).toBeInTheDocument(); await waitFor(() => expect(service.getTeamMemberAccess).toHaveBeenCalledWith(99)); expect(await screen.findByRole('button', { name: 'Crea account e associa al contratto' })).toBeInTheDocument();
    expect(screen.getByText('Nuova Persona', { selector: 'td, td *' })).toBeInTheDocument();
  });

  test('modificando un membro esistente «Salva» chiude la scheda come prima', async () => { await openMember('Anna Rossi'); await screen.findByRole('region', { name: 'Accesso all\'app' }); fireEvent.click(screen.getByRole('button', { name: 'Salva' })); await waitFor(() => expect(service.updateTeamMember).toHaveBeenCalled()); await waitFor(() => expect(screen.queryByText('Modifica membro')).toBeNull()); });
  test('l\'intero percorso: apre il membro, crea l\'account, e il server riceve membro, nome utente, password e ruoli', async () => {
    await openMember('Anna Rossi'); fireEvent.click(await screen.findByRole('button', { name: 'Crea account e associa al contratto' })); fireEvent.change(screen.getByLabelText(/Password iniziale/), { target: { value: 'Password1!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crea account e associa' })); await waitFor(() => expect(service.grantTeamMemberAccess).toHaveBeenCalledWith(1, { username: 'anna.rossi', password: 'Password1!', accountRole: 'Editor', contractRoles: ['Editor'] }));
    expect(await screen.findByText(/creato e associato al contratto/)).toBeInTheDocument();
  });
  test('scrivere nel campo E-mail della scheda non ricarica l\'accesso a ogni lettera: conta l\'e-mail già salvata', async () => {
    await openMember('Anna Rossi'); await screen.findByRole('region', { name: 'Accesso all\'app' }); await waitFor(() => expect(service.getTeamMemberAccess).toHaveBeenCalledTimes(1));
    const email = screen.getByText(/^E-mail/, { selector: 'label' }).parentElement.querySelector('input'); ['a', 'an', 'ann', 'anna@'].forEach(value => fireEvent.change(email, { target: { value } }));
    await new Promise(resolve => setTimeout(resolve, 50)); expect(service.getTeamMemberAccess).toHaveBeenCalledTimes(1);
  });
  test('aprendo un altro membro la sezione si ricarica per quel membro', async () => { await openMember('Anna Rossi'); await waitFor(() => expect(service.getTeamMemberAccess).toHaveBeenCalledWith(1)); fireEvent.click(screen.getByRole('button', { name: 'Chiudi' })); fireEvent.click(await screen.findByText('Mario Neri')); await waitFor(() => expect(service.getTeamMemberAccess).toHaveBeenCalledWith(3)); });
});

describe('se il ruolo cambia mentre la pagina è aperta (cambio di contratto)', () => {
  test('da Admin a Editor: la scheda «Risorse» sparisce e resta solo «Gestione Presenze», anche se era aperta Risorse', async () => {
    const { rerender } = render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} />); expect(await screen.findByRole('tab', { name: 'Risorse' })).toBeInTheDocument(); expect(screen.getByText('Costo al giorno')).toBeVisible();
    rerender(<TeamPage ambienteId={2} onUnauthorized={() => {}} role="Editor" roles={['Editor']} />); expect(await screen.findByRole('heading', { name: /Gestione Presenze/ })).toBeInTheDocument(); expect(screen.queryByRole('tab', { name: 'Risorse' })).toBeNull(); expect(screen.queryByText('Costo al giorno')).toBeNull(); expect(screen.getByRole('tabpanel', { name: 'Gestione Presenze' })).toBeInTheDocument();
  });
  test('da Admin a Editor con la scheda di un membro aperta: la scheda non resta visibile', async () => {
    service.getTeamMemberAccess.mockResolvedValue({ memberId: 1, name: 'Anna Rossi', email: 'a@capgemini.com', hasEmail: true, accounts: [], suggestedUsername: 'anna.rossi' });
    const { rerender } = render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} />); fireEvent.click(await screen.findByText('Anna Rossi')); expect(await screen.findByText('Modifica membro')).toBeInTheDocument();
    rerender(<TeamPage ambienteId={2} onUnauthorized={() => {}} role="Editor" roles={['Editor']} />); expect(await screen.findByRole('heading', { name: /Gestione Presenze/ })).toBeInTheDocument(); expect(screen.queryByText('Modifica membro')).toBeNull();
  });
});

describe('la Data Ingresso scritta dal calendario arriva nella tabella Risorse', () => {
  const openCalendar = async () => { render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} />); await screen.findByRole('tablist', { name: 'Sezioni del Team' }); fireEvent.click(screen.getByRole('tab', { name: 'Gestione Presenze' })); await waitFor(() => expect(service.getAbsences).toHaveBeenCalled()); };
  test('se il server dice di aver scritto una data, la pagina ricarica le risorse SENZA far sparire il calendario', async () => {
    service.getAbsences.mockResolvedValue({ from: '2026-03-01', to: '2026-03-31', contract: 'C', kinds: [{ code: 'L', label: 'Lavoro', weight: 1, group: 'lavoro', color: '5B9BD5' }], months: [{ key: '2026-03', year: 2026, month: 3, label: 'Marzo 2026', workingDays: 22, days: [{ day: 2, weekday: 1, weekend: false, holiday: null }], rows: [{ memberId: 1, name: 'Anna Rossi', ambito: 'Collaudo', cells: {}, totals: { ferie: 0, recuperi: 0, patrono: 0, assenze: 0, workingDays: 22, available: 22, worked: 0 } }] }], customHolidays: [], canEdit: true });
    service.setAbsenceDay.mockResolvedValue({ saved: true, entryDatesSet: 1 }); await openCalendar(); const before = service.getTeam.mock.calls.length;
    const cell = await screen.findByRole('button', { name: /Anna Rossi, .*2/ }); fireEvent.click(within(screen.getByLabelText('Legenda e pennello')).getByRole('button', { name: 'L Lavoro' })); fireEvent.click(cell);
    await waitFor(() => expect(service.getTeam.mock.calls.length).toBeGreaterThan(before)); expect(screen.getByRole('tab', { name: 'Gestione Presenze' })).toHaveAttribute('aria-selected', 'true'); expect(screen.getByLabelText('Legenda e pennello')).toBeInTheDocument(); expect(screen.queryByText(/Caricamento/)).toBeNull();
  });
});
