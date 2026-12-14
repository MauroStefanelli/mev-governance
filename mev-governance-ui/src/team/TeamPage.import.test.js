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

describe('tasto «Mostra destaffati» / «Nascondi destaffati»', () => {
  test('di partenza i destaffati sono nascosti; il tasto dice quanti sono e li mostra', async () => {
    show(); await screen.findByText('Anna Rossi'); expect(toggle()).toHaveTextContent('Mostra destaffati (1)'); expect(toggle()).toHaveAttribute('aria-pressed', 'false'); expect(screen.queryByRole('region', { name: 'Team Destaffato' })).toBeNull(); expect(screen.queryByText('Luca Verdi')).toBeNull();
    fireEvent.click(toggle()); const region = screen.getByRole('region', { name: 'Team Destaffato' }); expect(within(region).getByText('Luca Verdi')).toBeInTheDocument(); expect(within(region).queryByText('Gino Bianchi')).toBeNull(); expect(toggle()).toHaveTextContent('Nascondi destaffati (1)'); expect(toggle()).toHaveAttribute('aria-pressed', 'true');
  });
  test('un secondo clic li nasconde di nuovo', async () => {
    show(); await screen.findByText('Anna Rossi'); fireEvent.click(toggle()); fireEvent.click(toggle()); expect(screen.queryByRole('region', { name: 'Team Destaffato' })).toBeNull(); expect(screen.queryByText('Luca Verdi')).toBeNull();
  });
  test('chi ha una «Data Uscita» futura è ancora attivo e sta nel team attivo, non tra i destaffati', async () => {
    show(); await screen.findByText('Anna Rossi'); expect(screen.getByText('Gino Bianchi')).toBeInTheDocument(); fireEvent.click(toggle()); expect(within(screen.getByRole('region', { name: 'Team Destaffato' })).queryByText('Gino Bianchi')).toBeNull();
  });
  test('la scelta resta per la prossima volta', async () => {
    const view = show(); await screen.findByText('Anna Rossi'); fireEvent.click(toggle()); view.unmount(); show(); await screen.findByText('Anna Rossi'); expect(toggle()).toHaveTextContent('Nascondi destaffati'); expect(screen.getByRole('region', { name: 'Team Destaffato' })).toBeInTheDocument();
  });
  test('il tasto c\'è anche se non ci sono destaffati, e dice 0 (così non sparisce)', async () => {
    service.getTeam.mockResolvedValue([team[0]]); show(); await screen.findByText('Anna Rossi'); expect(toggle()).toHaveTextContent('Mostra destaffati (0)'); fireEvent.click(toggle()); expect(screen.getByRole('region', { name: 'Team Destaffato' })).toHaveTextContent('Nessuna risorsa');
  });
  test('i destaffati contano la ricerca, e si aprono con il clic come le altre righe', async () => {
    show(); await screen.findByText('Anna Rossi'); fireEvent.click(toggle()); fireEvent.change(screen.getByPlaceholderText(/Cerca risorsa/), { target: { value: 'verdi' } }); expect(toggle()).toHaveTextContent('(1)'); fireEvent.change(screen.getByPlaceholderText(/Cerca risorsa/), { target: { value: 'rossi' } }); expect(toggle()).toHaveTextContent('(0)');
    fireEvent.change(screen.getByPlaceholderText(/Cerca risorsa/), { target: { value: '' } }); service.getTeamMemberAccess.mockResolvedValue({ memberId: 2, name: 'Luca Verdi', email: '', hasEmail: false, accounts: [], suggestedUsername: '' }); fireEvent.click(within(screen.getByRole('region', { name: 'Team Destaffato' })).getByText('Luca Verdi')); expect(screen.getByText('Modifica membro')).toBeInTheDocument();
  });
  test('i destaffati non entrano nei costi e nell\'elenco del calendario ferie', async () => {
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

describe('«Altri dati dal file Excel» nella scheda del membro', () => {
  test('la scheda mostra tutte le colonne del file che l\'app non ha come campi, in sola lettura', async () => {
    service.getTeamMemberAccess.mockResolvedValue({ memberId: 1, name: 'Anna Rossi', email: '', hasEmail: false, accounts: [], suggestedUsername: '' }); show(); fireEvent.click(await screen.findByText('Anna Rossi'));
    const list = await screen.findByRole('list', { hidden: true }).catch(() => null); const dl = document.querySelector('dl[aria-label="Altri dati dal file Excel"]'); expect(dl).not.toBeNull(); expect(screen.getByText('Altri dati dal file Excel (3)')).toBeInTheDocument();
    ['Condivisione', 'NO', 'SEDE', 'Roma', 'Serial Number', 'ABC123'].forEach(t => expect(within(dl).getByText(t)).toBeInTheDocument()); expect(dl.querySelector('input,textarea')).toBeNull(); void list;
  });
  test('chi non ha altri dati non vede la sezione, e salvando un membro i dati del file ripartono invariati', async () => {
    service.getTeamMemberAccess.mockResolvedValue({ memberId: 3, name: 'Gino Bianchi', email: '', hasEmail: false, accounts: [], suggestedUsername: '' }); service.updateTeamMember.mockImplementation(async (id, body) => ({ id, ...body })); show(); fireEvent.click(await screen.findByText('Gino Bianchi')); await screen.findByText('Modifica membro'); expect(document.querySelector('dl[aria-label="Altri dati dal file Excel"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Annulla' })); fireEvent.click(screen.getByText('Anna Rossi')); await screen.findByText('Modifica membro'); fireEvent.click(screen.getByRole('button', { name: 'Salva' })); await waitFor(() => expect(service.updateTeamMember).toHaveBeenCalledTimes(1)); expect(service.updateTeamMember.mock.calls[0][1].extra).toEqual({ Condivisione: 'NO', SEDE: 'Roma', 'Serial Number': 'ABC123' });
  });
});
