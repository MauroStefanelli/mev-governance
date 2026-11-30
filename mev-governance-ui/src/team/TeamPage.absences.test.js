import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TeamPage from '../pages/TeamPage';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => ({ getTeam: jest.fn(), createTeamMember: jest.fn(), updateTeamMember: jest.fn(), deleteTeamMember: jest.fn(), importTeam: jest.fn(), getAbsences: jest.fn(), setAbsenceDay: jest.fn(), setAbsenceRange: jest.fn(), addTeamHoliday: jest.fn(), deleteTeamHoliday: jest.fn(), downloadAbsencesExcel: jest.fn(), previewAbsenceImport: jest.fn(), applyAbsenceImport: jest.fn() }));
const team = [{ id: 1, risorsa: 'Anna Rossi', ambito: 'Collaudo', cor: 100, percImpegno: 100 }, { id: 2, risorsa: 'Luca Verdi', ambito: 'PM', cor: 100, percImpegno: 100, dataUscita: '2020-01-31' }, { id: 3, risorsa: 'Mario Neri', ambito: 'PM', cor: 100, percImpegno: 100 }];
beforeEach(() => {
  localStorage.clear(); Object.values(service).forEach(fn => fn.mockReset?.());
  service.getTeam.mockResolvedValue(team);
  service.getAbsences.mockResolvedValue({ from: '2026-01-01', to: '2026-01-31', contract: 'C', kinds: [{ code: 'X', label: 'Giorno intero', weight: 1, group: 'ferie', color: '92D050' }], months: [], customHolidays: [], canEdit: true });
});

test('la pagina Team ha due schede e si apre sulle risorse, come prima', async () => {
  render(<TeamPage ambienteId={1} onUnauthorized={() => {}} />); const tabs = await screen.findByRole('tablist', { name: 'Sezioni del Team' });
  expect(within(tabs).getAllByRole('tab').map(t => t.textContent)).toEqual(['Risorse', 'Ferie e permessi']); expect(screen.getByRole('tab', { name: 'Risorse' })).toHaveAttribute('aria-selected', 'true'); expect(screen.getByText(/Team Attivo/)).toBeVisible(); expect(service.getAbsences).not.toHaveBeenCalled();
});
test('la scheda «Ferie e permessi» si apre solo al clic e carica le assenze; la tabella delle risorse resta ma nascosta', async () => {
  render(<TeamPage ambienteId={1} onUnauthorized={() => {}} />); await screen.findByRole('tablist'); fireEvent.click(screen.getByRole('tab', { name: 'Ferie e permessi' }));
  await waitFor(() => expect(service.getAbsences).toHaveBeenCalled()); expect(screen.getByRole('tab', { name: 'Ferie e permessi' })).toHaveAttribute('aria-selected', 'true'); expect(document.getElementById('team-panel-anagrafica')).not.toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Risorse' })); expect(document.getElementById('team-panel-anagrafica')).toBeVisible(); expect(screen.queryByRole('button', { name: /Inserisci un periodo/ })).toBeNull();
});
test('a Ferie e permessi arrivano solo le risorse ATTIVE (chi è uscito non si può selezionare)', async () => {
  render(<TeamPage ambienteId={1} onUnauthorized={() => {}} />); await screen.findByRole('tablist'); fireEvent.click(screen.getByRole('tab', { name: 'Ferie e permessi' })); await waitFor(() => expect(service.getAbsences).toHaveBeenCalled());
  fireEvent.click(await screen.findByRole('button', { name: /Inserisci un periodo/ })); const options = [...within(screen.getByRole('dialog')).getByLabelText('Risorsa').querySelectorAll('option')].map(o => o.textContent); expect(options).toEqual(['Anna Rossi', 'Mario Neri']);
});
test('i tasti delle due schede hanno una dimensione adatta al tocco e un nome accessibile', async () => {
  render(<TeamPage ambienteId={1} onUnauthorized={() => {}} />); const tab = await screen.findByRole('tab', { name: 'Ferie e permessi' }); expect(tab).toHaveAttribute('aria-controls', 'team-panel-ferie'); expect(tab.className).toContain('abs-tab');
});
