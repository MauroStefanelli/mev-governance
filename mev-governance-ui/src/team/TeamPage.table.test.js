import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TeamPage from '../pages/TeamPage';
import * as service from '../services/mevService';
import * as XLSX from 'xlsx';

jest.mock('../services/mevService', () => ({ getTeam: jest.fn(), createTeamMember: jest.fn(), updateTeamMember: jest.fn(), deleteTeamMember: jest.fn(), importTeam: jest.fn(), getAbsences: jest.fn(), getTeamMemberAccess: jest.fn(), grantTeamMemberAccess: jest.fn() }));

const past = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
const team = [
  { id: 1, risorsa: 'Rossi Anna', ambito: 'PM', posteApplication: 'ILP', grade: 'D03R1', dataIngresso: '2023-01-20', dataUscita: null, cor: 100, percImpegno: 100, extra: { SEDE: 'Roma' } },
  { id: 2, risorsa: 'Bianchi Gino', ambito: 'Collaudo', posteApplication: 'NPSO', grade: 'C04O1', dataIngresso: '2024-01-02', dataUscita: null, cor: 100, percImpegno: 100 },
  { id: 3, risorsa: 'Verdi Luca', ambito: 'PM', posteApplication: '', grade: 'B03X1', dataIngresso: '2022-06-01', dataUscita: past, cor: 100, percImpegno: 100 },
  { id: 4, risorsa: 'Neri Zeno', ambito: 'Collaudo', posteApplication: 'ILP', grade: 'D03R1', dataIngresso: '2021-03-01', dataUscita: null, cor: 100, percImpegno: 100 },
];
beforeEach(() => { localStorage.clear(); Object.values(service).forEach(fn => fn.mockReset?.()); service.getTeam.mockResolvedValue(team); window.alert = jest.fn(); });
const show = () => render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} />);
const table = () => screen.getByRole('table', { name: 'Risorse del team' });
const names = () => within(table()).getAllByRole('row').slice(2).filter(row => within(row).queryAllByRole('cell').length > 1).map(row => within(row).getAllByRole('cell')[1].textContent.replace('destaffato', ''));
const header = label => within(table()).getByRole('columnheader', { name: new RegExp(`^${label}`) });
const sortBy = label => fireEvent.click(within(header(label)).getByRole('button'));
const filterButton = label => within(table()).getByRole('button', { name: new RegExp(`^Filtra ${label}:`) });
const pick = (label, ...values) => { fireEvent.click(filterButton(label)); const dialog = screen.getByRole('dialog', { name: 'Seleziona valori filtro' }); values.forEach(v => fireEvent.click(within(dialog).getByLabelText(v))); fireEvent.keyDown(dialog, { key: 'Escape' }); };

describe('le sei colonne si ordinano', () => {
  test.each([['Risorsa', ['Bianchi Gino', 'Neri Zeno', 'Rossi Anna'], ['Rossi Anna', 'Neri Zeno', 'Bianchi Gino']], ['Ambito', ['Bianchi Gino', 'Neri Zeno', 'Rossi Anna'], ['Rossi Anna', 'Bianchi Gino', 'Neri Zeno']], ['GRADE', ['Bianchi Gino', 'Rossi Anna', 'Neri Zeno'], ['Rossi Anna', 'Neri Zeno', 'Bianchi Gino']], ['Data Ingresso', ['Neri Zeno', 'Rossi Anna', 'Bianchi Gino'], ['Bianchi Gino', 'Rossi Anna', 'Neri Zeno']]])('%s: crescente, decrescente, poi come prima', async (label, asc, desc) => {
    show(); await screen.findByText('Rossi Anna'); expect(header(label)).toHaveAttribute('aria-sort', 'none'); sortBy(label); expect(names()).toEqual(asc); expect(header(label)).toHaveAttribute('aria-sort', 'ascending'); expect(header(label)).toHaveTextContent('▲'); sortBy(label); expect(names()).toEqual(desc); expect(header(label)).toHaveAttribute('aria-sort', 'descending'); expect(header(label)).toHaveTextContent('▼'); sortBy(label); expect(names()).toEqual(['Rossi Anna', 'Bianchi Gino', 'Neri Zeno']); expect(header(label)).toHaveAttribute('aria-sort', 'none');
  });
  test('Poste App. e Data Uscita si ordinano (i vuoti in fondo)', async () => {
    show(); await screen.findByText('Rossi Anna'); sortBy('Poste App.'); expect(names()).toEqual(['Rossi Anna', 'Neri Zeno', 'Bianchi Gino']); fireEvent.click(screen.getByRole('button', { name: /destaffati/ })); sortBy('Data Uscita'); expect(names()[0]).toBe('Verdi Luca'); sortBy('Data Uscita'); expect(names()[0]).toBe('Verdi Luca');   // l'unico con una data sta in testa anche in decrescente: i vuoti vanno sempre in fondo
  });
  test('ordinare una colonna toglie l\'ordine dell\'altra; le colonne senza filtro non sono ordinabili', async () => {
    show(); await screen.findByText('Rossi Anna'); sortBy('Risorsa'); sortBy('GRADE'); expect(header('Risorsa')).toHaveAttribute('aria-sort', 'none'); expect(header('GRADE')).toHaveAttribute('aria-sort', 'ascending'); ['ADRC', 'COR', '% Impegno', 'Corp ID'].forEach(l => { expect(within(header(l)).queryByRole('button')).toBeNull(); expect(header(l)).not.toHaveAttribute('aria-sort'); });
  });
});

describe('le sei colonne si filtrano per selezione', () => {
  test('ognuna ha il suo filtro; le altre no', async () => {
    show(); await screen.findByText('Rossi Anna'); ['Risorsa', 'Ambito', 'Poste App.', 'GRADE', 'Data Ingresso', 'Data Uscita'].forEach(l => expect(filterButton(l)).toBeInTheDocument()); expect(within(table()).getAllByRole('button', { name: /^Filtra / })).toHaveLength(6);
  });
  test('scegliendo un valore restano le righe con quel valore; il conteggio e «di N» lo dicono', async () => {
    show(); await screen.findByText('Rossi Anna'); pick('Ambito', 'Collaudo'); expect(names()).toEqual(['Bianchi Gino', 'Neri Zeno']); expect(filterButton('Ambito')).toHaveTextContent('Collaudo'); expect(screen.getByText('di 3')).toBeInTheDocument();
  });
  test('più valori e più colonne insieme', async () => {
    show(); await screen.findByText('Rossi Anna'); pick('Ambito', 'PM', 'Collaudo'); expect(names()).toHaveLength(3); expect(filterButton('Ambito')).toHaveTextContent('2 selezionati'); pick('Poste App.', 'ILP'); expect(names()).toEqual(['Rossi Anna', 'Neri Zeno']);
  });
  test('le scelte di una colonna dipendono dalle altre (come in MEV)', async () => {
    show(); await screen.findByText('Rossi Anna'); pick('Ambito', 'Collaudo'); fireEvent.click(filterButton('GRADE')); const dialog = screen.getByRole('dialog', { name: 'Seleziona valori filtro' }); expect(within(dialog).getAllByRole('checkbox').map(c => c.parentElement.textContent)).toEqual(['C04O1', 'D03R1']);
  });
  test('si filtra anche per data e per «(vuoto)»', async () => {
    show(); await screen.findByText('Rossi Anna'); pick('Data Ingresso', '20/01/2023'); expect(names()).toEqual(['Rossi Anna']); pick('Data Ingresso', '20/01/2023'); fireEvent.click(filterButton('Poste App.')); expect(within(screen.getByRole('dialog', { name: 'Seleziona valori filtro' })).queryByLabelText('(vuoto)')).toBeNull();   // tra gli attivi nessuno ha il valore vuoto: non si offre
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Seleziona valori filtro' }), { key: 'Escape' }); fireEvent.click(screen.getByRole('button', { name: /Mostra destaffati/ })); pick('Poste App.', '(vuoto)'); expect(names()).toEqual(['Verdi Luca']); fireEvent.change(screen.getByPlaceholderText(/Cerca risorsa/), { target: { value: 'zzzz' } }); expect(names()).toEqual([]); expect(screen.getByText('Nessuna risorsa')).toBeInTheDocument();
  });
  test('«Deseleziona tutti» e «Reset filtri e ordine» riportano la tabella com\'era', async () => {
    show(); await screen.findByText('Rossi Anna'); expect(screen.queryByRole('button', { name: 'Reset filtri e ordine' })).toBeNull(); pick('Ambito', 'PM'); sortBy('Risorsa'); expect(names()).toEqual(['Rossi Anna']); fireEvent.click(screen.getByRole('button', { name: 'Reset filtri e ordine' })); expect(names()).toEqual(['Rossi Anna', 'Bianchi Gino', 'Neri Zeno']); expect(screen.queryByRole('button', { name: 'Reset filtri e ordine' })).toBeNull(); expect(header('Risorsa')).toHaveAttribute('aria-sort', 'none');
  });
  test('i filtri valgono sugli attivi e, dopo «Mostra destaffati», anche sui destaffati; la ricerca si somma ai filtri', async () => {
    show(); await screen.findByText('Rossi Anna'); pick('Ambito', 'PM'); expect(names()).toEqual(['Rossi Anna']); fireEvent.click(screen.getByRole('button', { name: /destaffati/ })); expect(names()).toEqual(['Rossi Anna', 'Verdi Luca']); fireEvent.change(screen.getByPlaceholderText(/Cerca risorsa/), { target: { value: 'verdi' } }); expect(names()).toEqual(['Verdi Luca']);
  });
});

describe('Esporta Excel', () => {
  let saved; const realCreate = URL.createObjectURL;
  beforeEach(() => { saved = null; URL.createObjectURL = jest.fn(blob => { saved = blob; return 'blob:x'; }); URL.revokeObjectURL = jest.fn(); jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { saved = { ...saved, name: this.download }; }); });
  afterEach(() => { URL.createObjectURL = realCreate; jest.restoreAllMocks(); });
  const exported = async () => { const buffer = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsArrayBuffer(URL.createObjectURL.mock.calls[0][0]); }); const wb = XLSX.read(buffer, { type: 'array', cellDates: true }); return { wb, team: XLSX.utils.sheet_to_json(wb.Sheets.Team), info: Object.fromEntries(XLSX.utils.sheet_to_json(wb.Sheets.Filtri, { header: 1 }).filter(r => r.length > 1)) }; };
  test('il tasto c\'è e scarica un .xlsx con la data nel nome', async () => {
    show(); await screen.findByText('Rossi Anna'); fireEvent.click(screen.getByRole('button', { name: /Esporta Excel/ })); expect(URL.createObjectURL).toHaveBeenCalledTimes(1); expect(saved.name).toMatch(/^Team \d{8}\.xlsx$/);
  });
  test('esporta le righe che vedi: senza destaffati se sono nascosti, e col loro stato se li mostri', async () => {
    show(); await screen.findByText('Rossi Anna'); fireEvent.click(screen.getByRole('button', { name: /Esporta Excel/ })); let out = await exported(); expect(out.team.map(r => r.Risorsa)).toEqual(['Rossi Anna', 'Bianchi Gino', 'Neri Zeno']); expect(out.info['Risorse destaffate']).toContain('escluse'); URL.createObjectURL.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Mostra destaffati/ })); fireEvent.click(screen.getByRole('button', { name: /Esporta Excel/ })); out = await exported(); expect(out.team.map(r => [r.Risorsa, r.Stato])).toEqual([['Rossi Anna', 'Attivo'], ['Bianchi Gino', 'Attivo'], ['Verdi Luca', 'Destaffato'], ['Neri Zeno', 'Attivo']]); expect(out.info['Risorse destaffate']).toBe('incluse');
  });
  test('esporta i dati selezionati e nell\'ordine scelto, e dice quali filtri', async () => {
    show(); await screen.findByText('Rossi Anna'); pick('Poste App.', 'ILP'); sortBy('Risorsa'); sortBy('Risorsa'); fireEvent.click(screen.getByRole('button', { name: /Esporta Excel/ })); const out = await exported(); expect(out.team.map(r => r.Risorsa)).toEqual(['Rossi Anna', 'Neri Zeno']); expect(out.info['Righe esportate']).toBe(2); expect(out.info['Filtro «Poste App.»']).toBe('ILP');
  });
  test('esporta anche i dati di dettaglio', async () => {
    show(); await screen.findByText('Rossi Anna'); fireEvent.click(screen.getByRole('button', { name: /Esporta Excel/ })); const out = await exported(); expect(out.team[0].SEDE).toBe('Roma'); expect(out.team[1].SEDE).toBeUndefined();
  });
  test('con la tabella vuota il tasto è spento e non scarica niente', async () => {
    show(); await screen.findByText('Rossi Anna'); fireEvent.change(screen.getByPlaceholderText(/Cerca risorsa/), { target: { value: 'zzzz' } }); const button = screen.getByRole('button', { name: /Esporta Excel/ }); expect(button).toBeDisabled(); fireEvent.click(button); expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
  test('se la scrittura del file fallisce, lo dice e la pagina resta usabile', async () => {
    URL.createObjectURL = jest.fn(() => { throw new Error('memoria piena'); }); show(); await screen.findByText('Rossi Anna'); fireEvent.click(screen.getByRole('button', { name: /Esporta Excel/ })); await waitFor(() => expect(window.alert).toHaveBeenCalledWith('Errore export: memoria piena')); expect(screen.getByRole('button', { name: /Esporta Excel/ })).toBeEnabled();
  });
});
