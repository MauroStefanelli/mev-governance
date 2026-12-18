import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TeamPage, { titleCase } from '../pages/TeamPage';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : (global.__svc[name] ??= jest.fn(async () => (name.startsWith('get') ? [] : {})))) }));
const person = { pern: '121308', name: 'FAGOTTI MARCO', email: 'MARCO.FAGOTTI@X.COM', grade: 'E4LO1', cdc: 'IT01C00260', practice: 'ABL_MALS APPS C', adrc: 831.44, cor: 1299.13 };
const team = [{ id: 1, risorsa: 'Rossi Anna', ambito: 'PM', grade: 'D03R1', dataIngresso: '2023-01-20', cor: 100, percImpegno: 100 }];
beforeAll(() => { global.__svc = {}; global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; });
beforeEach(() => {
  localStorage.clear(); global.__svc = {}; window.alert = jest.fn(); window.confirm = jest.fn(() => true);
  global.__svc.getTeam = jest.fn(async () => team); global.__svc.getTeamEfforts = jest.fn(async () => []); global.__svc.getStaffStatus = jest.fn(async () => ({ loaded: true, people: 8296, corFactor: 1.5625, fileName: 'BCS.xlsm' }));
  global.__svc.searchStaff = jest.fn(async () => ({ loaded: true, total: 1, results: [person] })); global.__svc.getAbsences = jest.fn(async () => ({ months: [], kinds: [], customHolidays: [], canEdit: true }));
});
const show = (role = 'Admin') => render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role={role} roles={[role]} />);
const openNew = async () => { fireEvent.click(await screen.findByRole('button', { name: /Nuovo membro/ })); return screen.findByText('Nuovo membro'); };
const field = label => screen.getByText(label, { selector: 'label' }).parentElement.querySelector('input,textarea');
const search = async text => { const box = screen.getByRole('combobox', { name: 'Cerca nell\'anagrafica aziendale' }); fireEvent.change(box, { target: { value: text } }); fireEvent.click(await screen.findByRole('option')); };

describe('nome della risorsa dal file BCS (tutto maiuscolo) al Team', () => {
  test.each([['FAGOTTI MARCO', 'Fagotti Marco'], ["D'ANGELO SERENA", "D'Angelo Serena"], ['DE VIVO ALFONSO', 'De Vivo Alfonso'], ['RICCIARDI GIANNONI FRANCESCO', 'Ricciardi Giannoni Francesco'], ['ZUCCHETTI MARIA-CRISTINA', 'Zucchetti Maria-Cristina'], ['BUSA\u2019 MARIO', 'Busa\u2019 Mario'], ['ÈLIA ÀNGELA', 'Èlia Àngela'], ['', ''], [null, '']])('«%s» -> «%s»', (input, expected) => { expect(titleCase(input)).toBe(expected); });
});

describe('scegliere una persona dall\'anagrafica compila la scheda della risorsa', () => {
  test('in «Nuovo membro» c\'è il campo di ricerca; scegliendo una persona si compilano nome, GRADE, CDC, Practice, ADRC, COR, e-mail e matricola', async () => {
    show(); await openNew(); await search('fagotti');
    expect(field('Risorsa')).toHaveValue('Fagotti Marco'); expect(field('GRADE')).toHaveValue('E4LO1'); expect(field('CDC')).toHaveValue('IT01C00260'); expect(field('Practice')).toHaveValue('ABL_MALS APPS C'); expect(field('Risorse GRADE')).toHaveValue('FAGOTTI MARCO (E4LO1)');
    expect(field('ADRC (€)')).toHaveValue('831,44'); expect(field('COR (€)')).toHaveValue('1299,13'); expect(field('E-mail')).toHaveValue('marco.fagotti@x.com'); expect(field('Corp ID')).toHaveValue('');       // il Corp ID e' il codice di accesso (MSTEFANE): il file BCS non ce l'ha, non si inventa
    expect(field('Matricola (PERN)')).toHaveValue('121308');
    expect(screen.getByRole('status', { name: '' }) || true).toBeTruthy(); expect(screen.getByText(/Compilato da/)).toHaveTextContent('FAGOTTI MARCO (matricola 121308)');
  });
  test('«Salva» manda al server i valori compilati, con i numeri come numeri', async () => {
    show(); await openNew(); await search('fagotti'); global.__svc.createTeamMember = jest.fn(async (p) => ({ id: 9, ...p })); fireEvent.click(screen.getByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(global.__svc.createTeamMember).toHaveBeenCalled()); expect(global.__svc.createTeamMember.mock.calls[0][0]).toMatchObject({ risorsa: 'Fagotti Marco', grade: 'E4LO1', cdc: 'IT01C00260', practice: 'ABL_MALS APPS C', adrc: 831.44, cor: 1299.13, email: 'marco.fagotti@x.com' }); expect(global.__svc.createTeamMember.mock.calls[0][0].corpId).toBe(''); expect(global.__svc.createTeamMember.mock.calls[0][0].extra).toEqual({ 'Matricola (PERN)': '121308' });
  });
  test('un Corp ID già scritto (MSTEFANE) non si tocca mai, e la matricola va a parte; scegliendo una seconda persona la matricola si aggiorna', async () => {
    show(); await openNew(); fireEvent.change(field('Corp ID'), { target: { value: 'MSTEFANE' } }); await search('fagotti'); expect(field('Corp ID')).toHaveValue('MSTEFANE'); expect(field('Matricola (PERN)')).toHaveValue('121308');
    global.__svc.searchStaff = jest.fn(async () => ({ loaded: true, total: 1, results: [{ ...person, pern: '555', name: 'ALTRO NOME' }] })); await search('altro'); expect(field('Matricola (PERN)')).toHaveValue('555'); expect(field('Corp ID')).toHaveValue('MSTEFANE');
  });
  test('le altre colonne dei dati di dettaglio restano quando si sceglie una persona', async () => {
    global.__svc.getTeam = jest.fn(async () => [{ ...team[0], extra: { Sede: 'Roma', 'Matricola (PERN)': '1' } }]); global.__svc.getTeamMemberAccess = jest.fn(async () => ({ memberId: 1, name: 'Rossi Anna', email: null, hasEmail: false, accounts: [], suggestedUsername: 'rossi.anna' }));
    show(); fireEvent.click(await screen.findByText('Rossi Anna')); await screen.findByRole('region', { name: 'Accesso all\'app' }); expect(field('Matricola (PERN)')).toHaveValue('1'); await search('fagotti'); expect(field('Sede')).toHaveValue('Roma'); expect(field('Matricola (PERN)')).toHaveValue('121308');
  });
  test('tutto resta modificabile prima di salvare', async () => { show(); await openNew(); await search('fagotti'); fireEvent.change(field('COR (€)'), { target: { value: '1400,00' } }); expect(field('COR (€)')).toHaveValue('1400,00'); fireEvent.change(field('Risorsa'), { target: { value: 'Fagotti M.' } }); expect(field('Risorsa')).toHaveValue('Fagotti M.'); });
  test('un nome già scritto nella scheda non viene sostituito; neanche l\'e-mail e il Corp ID già presenti', async () => {
    show(); await openNew(); fireEvent.change(field('Risorsa'), { target: { value: 'Marco F.' } }); fireEvent.change(field('E-mail'), { target: { value: 'altra@x.com' } }); fireEvent.change(field('Corp ID'), { target: { value: 'MFAG' } }); await search('fagotti');
    expect(field('Risorsa')).toHaveValue('Marco F.'); expect(field('E-mail')).toHaveValue('altra@x.com'); expect(field('Corp ID')).toHaveValue('MFAG'); expect(field('Matricola (PERN)')).toHaveValue('121308'); expect(field('GRADE')).toHaveValue('E4LO1');
  });
  test('una persona senza ADRC o senza GRADE non cancella quello che la scheda ha già', async () => {
    global.__svc.searchStaff = jest.fn(async () => ({ loaded: true, total: 1, results: [{ ...person, grade: '', adrc: null, cor: null, cdc: '' }] })); show(); await openNew(); fireEvent.change(field('GRADE'), { target: { value: 'X1' } }); fireEvent.change(field('ADRC (€)'), { target: { value: '100,00' } }); fireEvent.change(field('COR (€)'), { target: { value: '156,25' } }); await search('fagotti');
    expect(field('GRADE')).toHaveValue('X1'); expect(field('ADRC (€)')).toHaveValue('100,00'); expect(field('COR (€)')).toHaveValue('156,25'); expect(field('Practice')).toHaveValue('ABL_MALS APPS C');
  });
  test('si può scegliere anche una persona per una risorsa che esiste già («Modifica membro»)', async () => {
    global.__svc.getTeamMemberAccess = jest.fn(async () => ({ memberId: 1, name: 'Rossi Anna', email: null, hasEmail: false, accounts: [], suggestedUsername: 'rossi.anna' })); global.__svc.updateTeamMember = jest.fn(async (id, p) => ({ id, ...p }));
    show(); fireEvent.click(await screen.findByText('Rossi Anna')); await screen.findByRole('region', { name: 'Accesso all\'app' }); await search('fagotti'); expect(field('GRADE')).toHaveValue('E4LO1'); expect(field('Risorsa')).toHaveValue('Rossi Anna');       // il nome della risorsa che c'era resta
    fireEvent.click(screen.getByRole('button', { name: 'Salva' })); await waitFor(() => expect(global.__svc.updateTeamMember).toHaveBeenCalled()); expect(global.__svc.updateTeamMember.mock.calls[0][1]).toMatchObject({ grade: 'E4LO1', adrc: 831.44, cor: 1299.13 });
  });
  test('senza anagrafica caricata il campo spiega come caricarla e il pulsante apre la finestra', async () => {
    global.__svc.getStaffStatus = jest.fn(async () => ({ loaded: false, people: 0, corFactor: 1.5625 })); show(); await openNew(); expect(screen.getByText(/Non c'è ancora nessuna anagrafica caricata/)).toBeInTheDocument(); expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Carica il file BCS' })); expect(await screen.findByRole('dialog', { name: 'Anagrafica aziendale' })).toBeInTheDocument(); expect(screen.queryByText('Nuovo membro')).toBeNull();
  });
});

describe('pulsante «Anagrafica aziendale» nella pagina Risorse', () => {
  test('c\'è per gli amministratori, con il numero di persone quando l\'anagrafica è caricata', async () => { show(); const button = await screen.findByRole('button', { name: /Anagrafica aziendale \(8\.?296\)/ }); expect(button).toBeInTheDocument(); });
  test('senza anagrafica il pulsante non ha il numero', async () => { global.__svc.getStaffStatus = jest.fn(async () => ({ loaded: false, people: 0, corFactor: 1.5625 })); show(); expect(await screen.findByRole('button', { name: /Anagrafica aziendale$/ })).toBeInTheDocument(); });
  test('apre la finestra; chiudendola lo stato si ricarica', async () => {
    show(); fireEvent.click(await screen.findByRole('button', { name: /Anagrafica aziendale/ })); const dialog = await screen.findByRole('dialog', { name: 'Anagrafica aziendale' }); const before = global.__svc.getStaffStatus.mock.calls.length; fireEvent.click(within(dialog).getAllByRole('button', { name: 'Chiudi' })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Anagrafica aziendale' })).toBeNull()); await waitFor(() => expect(global.__svc.getStaffStatus.mock.calls.length).toBeGreaterThan(before));
  });
  test('chi non è amministratore non vede né il pulsante, né il campo, e il server dell\'anagrafica non viene interrogato', async () => {
    show('Editor'); await screen.findByText('Gestione Presenze'); expect(screen.queryByRole('button', { name: /Anagrafica aziendale/ })).toBeNull(); expect(global.__svc.getStaffStatus).not.toHaveBeenCalled(); expect(global.__svc.searchStaff).not.toHaveBeenCalled();
  });
  test('quando le risorse vengono aggiornate dall\'anagrafica la tabella si ricarica', async () => {
    global.__svc.compareStaff = jest.fn(async () => ({ loaded: true, changes: [{ memberId: 1, name: 'Rossi Anna', pern: '5', reason: 'nome', changes: [{ field: 'grade', label: 'GRADE', old: 'D03R1', new: 'E4LO1' }] }], same: 0, notFound: [], ambiguous: [] })); global.__svc.applyStaffChanges = jest.fn(async () => ({ people: 1, fields: 1, skipped: [] }));
    show(); fireEvent.click(await screen.findByRole('button', { name: /Anagrafica aziendale/ })); const box = await screen.findByRole('region', { name: 'Differenze con il Team' }); const before = global.__svc.getTeam.mock.calls.length; fireEvent.click(within(box).getByRole('button', { name: 'Aggiorna 1 risorsa' }));
    await waitFor(() => expect(global.__svc.applyStaffChanges).toHaveBeenCalled()); await waitFor(() => expect(global.__svc.getTeam.mock.calls.length).toBeGreaterThan(before));
  });
});
