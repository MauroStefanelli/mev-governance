import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import TeamPage from '../pages/TeamPage';
import * as service from '../services/mevService';
import { buildWorkbook } from './teamFixture';

jest.mock('../services/mevService', () => ({ getTeam: jest.fn(), createTeamMember: jest.fn(), updateTeamMember: jest.fn(), deleteTeamMember: jest.fn(), importTeam: jest.fn(), getAbsences: jest.fn(), getTeamMemberAccess: jest.fn(), grantTeamMemberAccess: jest.fn() }));

const past = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10); const future = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10);
const team = [
  { id: 1, risorsa: 'Anna Rossi', ambito: 'Collaudo', cor: 100, percImpegno: 100, extra: { Condivisione: 'NO', SEDE: 'Roma', 'Serial Number': 'ABC123' } },
  { id: 2, risorsa: 'Luca Verdi', ambito: 'PM', cor: 100, percImpegno: 100, dataUscita: past },
  { id: 3, risorsa: 'Gino Bianchi', ambito: 'PM', cor: 100, percImpegno: 100, dataUscita: future },
];
beforeEach(() => { localStorage.clear(); Object.values(service).forEach(fn => fn.mockReset?.()); service.getTeam.mockResolvedValue(team); service.importTeam.mockImplementation(async rows => ({ imported: rows.length, kept: 0, removed: 0 })); window.alert = jest.fn(); window.confirm = jest.fn(() => true); });
const show = () => render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} />);
const toggle = () => screen.getByRole('button', { name: /destaffati/ });

describe('una sola tabella: «Mostra destaffati» / «Nascondi destaffati»', () => {
  const table = () => screen.getByRole('table', { name: 'Risorse del team' });
  const names = () => within(table()).getAllByRole('row').slice(2).map(row => within(row).queryAllByRole('cell')[1]?.textContent ?? '');
  test('di partenza la tabella ha solo gli attivi; «Mostra destaffati» aggiunge i destaffati NELLA STESSA tabella, «Nascondi destaffati» li toglie', async () => {
    show(); await screen.findByText('Anna Rossi'); expect(screen.getAllByRole('table', { name: 'Risorse del team' })).toHaveLength(1); expect(names().join('|')).toBe('Anna Rossi|Gino Bianchi'); expect(toggle()).toHaveTextContent('Mostra destaffati (1)'); expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle()); expect(screen.getAllByRole('table', { name: 'Risorse del team' })).toHaveLength(1); expect(screen.queryByRole('region', { name: 'Team Destaffato' })).toBeNull(); expect(names().join('|')).toBe('Anna Rossi|Luca Verdidestaffato|Gino Bianchi'); expect(toggle()).toHaveTextContent('Nascondi destaffati (1)'); expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle()); expect(names().join('|')).toBe('Anna Rossi|Gino Bianchi'); expect(screen.queryByText('Luca Verdi')).toBeNull();
  });
  test('il destaffato si riconosce: etichetta «destaffato» e riga attenuata; gli attivi no', async () => {
    show(); await screen.findByText('Anna Rossi'); fireEvent.click(toggle()); const rows = within(table()).getAllByRole('row'); const luca = rows.find(r => r.textContent.includes('Luca Verdi')); const anna = rows.find(r => r.textContent.includes('Anna Rossi'));
    expect(within(luca).getByText('destaffato')).toBeInTheDocument(); expect(luca).toHaveAttribute('aria-label', 'Luca Verdi (destaffato)'); expect(luca.style.opacity).toBe('0.65'); expect(within(anna).queryByText('destaffato')).toBeNull(); expect(anna.style.opacity).toBe('1');
  });
  test('chi ha una «Data Uscita» futura è ancora attivo: sempre in tabella, e non conta tra i destaffati', async () => {
    show(); await screen.findByText('Gino Bianchi'); expect(toggle()).toHaveTextContent('(1)'); fireEvent.click(toggle()); const gino = within(table()).getAllByRole('row').find(r => r.textContent.includes('Gino Bianchi')); expect(within(gino).queryByText('destaffato')).toBeNull();
  });
  test('la scelta resta per la prossima volta', async () => {
    const view = show(); await screen.findByText('Anna Rossi'); fireEvent.click(toggle()); view.unmount(); show(); await screen.findByText('Anna Rossi'); expect(toggle()).toHaveTextContent('Nascondi destaffati'); expect(screen.getByText('Luca Verdi')).toBeInTheDocument();
  });
  test('il tasto c\'è anche senza destaffati e dice 0', async () => {
    service.getTeam.mockResolvedValue([team[0]]); show(); await screen.findByText('Anna Rossi'); expect(toggle()).toHaveTextContent('Mostra destaffati (0)'); fireEvent.click(toggle()); expect(names()).toEqual(['Anna Rossi']);
  });
  test('la ricerca vale anche per i destaffati e le righe si aprono con il clic', async () => {
    show(); await screen.findByText('Anna Rossi'); fireEvent.click(toggle()); fireEvent.change(screen.getByPlaceholderText(/Cerca risorsa/), { target: { value: 'verdi' } }); expect(toggle()).toHaveTextContent('(1)'); expect(names().join('|')).toBe('Luca Verdidestaffato');
    service.getTeamMemberAccess.mockResolvedValue({ memberId: 2, name: 'Luca Verdi', email: '', hasEmail: false, accounts: [], suggestedUsername: '' }); fireEvent.click(screen.getByText('Luca Verdi')); expect(screen.getByText('Modifica membro')).toBeInTheDocument();
  });
  test('i destaffati non entrano nei costi', async () => {
    show(); await screen.findByText('Anna Rossi'); expect(screen.getByText('2 risorse attive')).toBeInTheDocument(); fireEvent.click(toggle()); expect(screen.getByText('2 risorse attive')).toBeInTheDocument();
  });
});

describe('Importa Excel: solo la tabella TEAM_LAVORO, tutte le colonne', () => {
  const HEAD = ['#', 'Risorse', 'Ambito', 'GRADE', 'COR', 'Data Uscita', 'Condivisione', 'SEDE', 'Serial Number'];
  const file = async (sheets) => { const bytes = await buildWorkbook({ sheets }); return new File([bytes], 'team.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); };
  const upload = async (f) => { show(); await screen.findByText('Anna Rossi'); const input = document.querySelector('input[type="file"]'); fireEvent.change(input, { target: { files: [f] } }); };
  test('manda al server le righe della tabella con le colonne note nei campi e tutte le altre in «extra»; gli altri fogli e tabelle non entrano', async () => {
    await upload(await file([{ name: 'TEAM LAVORO', rows: [HEAD, [1, 'Rossi Anna', 'PM', 'D03R1', 653.26, '', 'NO', 'Roma', 'S1'], [2, 'Vecchio Pino', 'PM', 'B03X1', 387.5, '31/07/2026', 'Destaffato', 'Milano', 'S2']], table: { name: 'TEAM_LAVORO' } }, { name: 'DESTAFFATI', rows: [HEAD, [9, 'Da Non Importare', 'PM', '', 1, '', '', '', '']], table: { name: 'DESTAFFATI' } }]));
    await waitFor(() => expect(service.importTeam).toHaveBeenCalledTimes(1)); const sent = service.importTeam.mock.calls[0][0];
    expect(sent.map(r => r.risorsa)).toEqual(['Rossi Anna', 'Vecchio Pino']); expect(sent[0]).toMatchObject({ ambito: 'PM', grade: 'D03R1', cor: 653.26, dataUscita: null, extra: { '#': '1', Condivisione: 'NO', SEDE: 'Roma', 'Serial Number': 'S1' } }); expect(sent[1]).toMatchObject({ dataUscita: '2026-07-31', extra: { Condivisione: 'Destaffato', SEDE: 'Milano' } });
    expect(await screen.findByText(/Importati 2 membri dalla tabella TEAM_LAVORO \(9 colonne\)/)).toBeInTheDocument(); expect(window.alert).not.toHaveBeenCalled();
  });
  test('senza la tabella TEAM_LAVORO non importa niente e dice cosa c\'è nel file', async () => {
    await upload(await file([{ name: 'TEAM LAVORO', rows: [HEAD, [1, 'Rossi Anna', 'PM', '', 1, '', '', '', '']], table: { name: 'TEAM' } }]));
    await waitFor(() => expect(window.alert).toHaveBeenCalled()); expect(window.alert.mock.calls[0][0]).toContain('non c\'è la tabella «TEAM_LAVORO»'); expect(window.alert.mock.calls[0][0]).toContain('TEAM'); expect(service.importTeam).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/Importa Excel/)).toBeInTheDocument());
  });
  test('un file che non è un Excel non rompe la pagina e non importa niente', async () => {
    await upload(new File(['non sono un excel'], 'team.xlsx')); await waitFor(() => expect(window.alert).toHaveBeenCalled()); expect(service.importTeam).not.toHaveBeenCalled(); expect(screen.getByText(/Importa Excel/)).toBeInTheDocument();
  });
  test('una tabella senza nessun nome di risorsa non importa niente', async () => {
    await upload(await file([{ name: 'F', rows: [HEAD, [1, '', 'PM', '', 1, '', '', '', '']], table: { name: 'TEAM_LAVORO' } }])); await waitFor(() => expect(window.alert).toHaveBeenCalled()); expect(window.alert.mock.calls[0][0]).toContain('nessuna riga con il nome'); expect(service.importTeam).not.toHaveBeenCalled();
  });
  test('una «Data Uscita» illeggibile: chiede conferma dicendo chi e cosa; se si annulla non si importa niente', async () => {
    window.confirm = jest.fn(() => false); await upload(await file([{ name: 'F', rows: [HEAD, [1, 'Rossi Anna', 'PM', '', 1, 'dopo l\'estate', '', '', '']], table: { name: 'TEAM_LAVORO' } }]));
    await waitFor(() => expect(window.confirm).toHaveBeenCalled()); expect(window.confirm.mock.calls[0][0]).toContain('Rossi Anna'); expect(window.confirm.mock.calls[0][0]).toContain('Data Uscita'); expect(window.confirm.mock.calls[0][0]).toContain('dopo l\'estate'); expect(service.importTeam).not.toHaveBeenCalled();
  });
  test('e se si conferma, importa con la data vuota', async () => {
    await upload(await file([{ name: 'F', rows: [HEAD, [1, 'Rossi Anna', 'PM', '', 1, 'dopo l\'estate', '', '', '']], table: { name: 'TEAM_LAVORO' } }])); await waitFor(() => expect(service.importTeam).toHaveBeenCalledTimes(1)); expect(service.importTeam.mock.calls[0][0][0].dataUscita).toBeNull();
  });
  test('se il server rifiuta l\'importazione lo dice e la pagina resta usabile', async () => {
    service.importTeam.mockRejectedValue(new Error('Server non raggiungibile')); await upload(await file([{ name: 'F', rows: [HEAD, [1, 'Rossi Anna', 'PM', '', 1, '', '', '', '']], table: { name: 'TEAM_LAVORO' } }])); await waitFor(() => expect(window.alert).toHaveBeenCalledWith('Errore importazione: Server non raggiungibile')); expect(screen.getByText(/Importa Excel/)).toBeInTheDocument();
  });
});

describe('«Dati dettaglio Risorsa» nella scheda del membro', () => {
  const open = async (name, id) => { service.getTeamMemberAccess.mockResolvedValue({ memberId: id, name, email: '', hasEmail: false, accounts: [], suggestedUsername: '' }); show(); fireEvent.click(await screen.findByText(name)); await screen.findByText('Modifica membro'); };
  test('si chiama «Dati dettaglio Risorsa» e mostra tutte le colonne del file che l\'app non ha come campi, ognuna in un campo modificabile', async () => {
    await open('Anna Rossi', 1); expect(screen.getByRole('heading', { name: 'Dati dettaglio Risorsa (3)' })).toBeInTheDocument(); expect(screen.queryByText(/Altri dati dal file Excel/)).toBeNull();
    expect(screen.getByLabelText('Condivisione')).toHaveValue('NO'); expect(screen.getByLabelText('SEDE')).toHaveValue('Roma'); expect(screen.getByLabelText('Serial Number')).toHaveValue('ABC123'); ['Condivisione', 'SEDE', 'Serial Number'].forEach(l => expect(screen.getByLabelText(l)).toBeEnabled());
  });
  test('modificando i dati e premendo Salva, la modifica parte con la scheda (e gli altri dati restano)', async () => {
    service.updateTeamMember.mockImplementation(async (id, body) => ({ id, ...body })); await open('Anna Rossi', 1); fireEvent.change(screen.getByLabelText('SEDE'), { target: { value: 'Milano - Pharo' } }); fireEvent.change(screen.getByLabelText('Condivisione'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salva' })); await waitFor(() => expect(service.updateTeamMember).toHaveBeenCalledTimes(1)); expect(service.updateTeamMember.mock.calls[0][1].extra).toEqual({ Condivisione: '', SEDE: 'Milano - Pharo', 'Serial Number': 'ABC123' });
  });
  test('senza modificare niente, Salva rimanda i dati com\'erano', async () => {
    service.updateTeamMember.mockImplementation(async (id, body) => ({ id, ...body })); await open('Anna Rossi', 1); fireEvent.click(screen.getByRole('button', { name: 'Salva' })); await waitFor(() => expect(service.updateTeamMember).toHaveBeenCalledTimes(1)); expect(service.updateTeamMember.mock.calls[0][1].extra).toEqual({ Condivisione: 'NO', SEDE: 'Roma', 'Serial Number': 'ABC123' });
  });
  test('annullare non salva niente, e riaprendo la scheda i valori sono quelli di prima', async () => {
    await open('Anna Rossi', 1); fireEvent.change(screen.getByLabelText('SEDE'), { target: { value: 'Torino' } }); fireEvent.click(screen.getByRole('button', { name: 'Annulla' })); expect(service.updateTeamMember).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Anna Rossi')); await screen.findByText('Modifica membro'); expect(screen.getByLabelText('SEDE')).toHaveValue('Roma');
  });
  test('chi non ha dati di dettaglio non vede la sezione', async () => {
    await open('Gino Bianchi', 3); expect(screen.queryByRole('heading', { name: /Dati dettaglio Risorsa/ })).toBeNull();
  });
});
