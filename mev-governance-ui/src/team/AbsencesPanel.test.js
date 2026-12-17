import React from 'react';
import { render, screen, fireEvent, within, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom';
import AbsencesPanel from './AbsencesPanel';
import { useTool, hasTool, menuItem } from './menuHelpers';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => ({ fillWorkDays: jest.fn(), convertImportedDays: jest.fn(), getAbsences: jest.fn(), setAbsenceDay: jest.fn(), setAbsenceRange: jest.fn(), addTeamHoliday: jest.fn(), deleteTeamHoliday: jest.fn(), downloadAbsencesExcel: jest.fn(), previewAbsenceImport: jest.fn(), applyAbsenceImport: jest.fn() }));
jest.mock('./absencePdf', () => ({ downloadAbsencesPdf: jest.fn(async () => ({})) }));
import { downloadAbsencesPdf } from './absencePdf';

const kinds = [{ code: 'X', label: 'Giorno intero', weight: 1, group: 'ferie', color: '92D050' }, { code: 'M', label: 'Mattina', weight: 0.5, group: 'ferie', color: 'FFE699' }, { code: 'P', label: 'Pomeriggio', weight: 0.5, group: 'ferie', color: '9DC3E6' }, { code: 'RP', label: 'Recupero PIP', weight: 1, group: 'recupero', color: 'C9A0DC' }, { code: 'RF', label: 'Recupero ferie', weight: 1, group: 'recupero', color: 'F4B183' }, { code: 'SP', label: 'Santo Patrono', weight: 1, group: 'patrono', color: 'FF99CC' }, { code: 'L', label: 'Lavoro', weight: 1, group: 'lavoro', color: '5B9BD5' }, { code: 'LM', label: 'Lavoro mattina', weight: 0.5, group: 'lavoro', color: '9BC2E6' }, { code: 'LP', label: 'Lavoro pomeriggio', weight: 0.5, group: 'lavoro', color: 'BDD7EE' }];
const L = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
const members = [{ id: 1, risorsa: 'Anna Rossi' }, { id: 2, risorsa: 'Luca Verdi' }];
let cells; let canEdit; let custom; let me; let costs;
const monthFor = (year, month) => {
  const count = new Date(year, month, 0).getDate();
  const days = Array.from({ length: count }, (_, i) => { const date = new Date(year, month - 1, i + 1); const iso = `${year}-${String(month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`; return { day: i + 1, weekday: L[date.getDay()], weekend: [0, 6].includes(date.getDay()), holiday: custom.find(h => h.day === iso)?.name || (month === 1 && i === 0 ? 'Capodanno' : null) }; });
  const row = (id, name, ambito) => { const mine = cells[id] || {}; const sum = Object.values(mine).reduce((s, c) => s + (c === 'M' || c === 'P' ? 0.5 : 1), 0); return { memberId: id, name, ambito, cells: mine, totals: { ferie: sum, recuperi: 0, patrono: 0, assenze: sum, workingDays: 20, available: 20 - sum } }; };
  return { year, month, label: `${['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'][month - 1]} ${year}`, workingDays: 20, days, rows: [row(1, 'Anna Rossi', 'Collaudo'), row(2, 'Luca Verdi', null)] };
};
beforeEach(() => {
  onMembersChanged = jest.fn(); cells = {}; canEdit = true; custom = []; me = { memberId: null, name: null, status: 'no-match' }; costs = undefined;
  Object.values(service).forEach(fn => fn.mockReset?.()); downloadAbsencesPdf.mockClear();
  service.getAbsences.mockImplementation(async (from, to) => {
    const [fy, fm] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number); const months = [];
    for (let i = fy * 12 + fm - 1; i <= ty * 12 + tm - 1; i++) months.push(monthFor(Math.floor(i / 12), (i % 12) + 1));
    return { from, to, contract: '4490015980', kinds, months, customHolidays: custom.map((h, i) => ({ id: i + 1, ...h })), canEdit, me, ...(costs !== undefined ? { costs } : {}) };
  });
  service.setAbsenceDay.mockImplementation(async (memberId, day, kind) => { const d = Number(day.slice(8)); cells[memberId] = { ...(cells[memberId] || {}) }; if (kind) cells[memberId][d] = kind; else delete cells[memberId][d]; return { saved: true }; });
  service.setAbsenceRange.mockResolvedValue({ set: 5, removed: 0, skippedNonWorking: 2, keptExisting: 1 });
  service.downloadAbsencesExcel.mockResolvedValue();
});
let onMembersChanged = jest.fn();
const mount = () => render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={jest.fn()} onMembersChanged={onMembersChanged} />);
const now = new Date(); const MONTH_NAME = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'][now.getMonth()];
const cellOf = (name, day) => screen.getByRole('button', { name: new RegExp(`^${name}, ${day} `) });
const monthSections = () => screen.queryAllByRole('region').filter(r => r.tagName === 'SECTION' && /^abs-month-/.test(r.id));
const waitGrid = async () => { await waitFor(() => expect(screen.getAllByRole('table').length).toBeGreaterThan(0)); };
// un giorno feriale del mese corrente, scelto una volta per tutte
const weekday = (() => { const y = now.getFullYear(); const m = now.getMonth(); for (let d = 8; d < 28; d++) { const w = new Date(y, m, d).getDay(); if (w >= 1 && w <= 5 && !(m === 0 && d === 1)) return d; } return 10; })();
const nextWeekday = (() => { const y = now.getFullYear(); const m = now.getMonth(); for (let d = weekday + 1; d < 28; d++) { const w = new Date(y, m, d).getDay(); if (w >= 1 && w <= 5) return d; } return weekday + 1; })();

test('mostra il mese corrente con le risorse raggruppate per ambito e la legenda con i sei tipi', async () => {
  mount(); await waitGrid();
  expect(screen.getByRole('region', { name: new RegExp(MONTH_NAME) })).toBeInTheDocument(); expect(screen.getByText('Collaudo')).toBeInTheDocument(); expect(screen.getByText('Senza ambito')).toBeInTheDocument();
  const legend = screen.getByLabelText('Legenda e pennello'); ['Giorno intero', 'Mattina', 'Pomeriggio', 'Recupero PIP', 'Recupero ferie', 'Santo Patrono', 'Gomma'].forEach(label => expect(within(legend).getByRole('button', { name: new RegExp(label) })).toBeInTheDocument());
});
test('un clic inserisce il tipo scelto (di default giorno intero) e la griglia si aggiorna con i totali del server', async () => {
  mount(); await waitGrid(); fireEvent.click(cellOf('Anna Rossi', weekday));
  await waitFor(() => expect(service.setAbsenceDay).toHaveBeenCalledWith(1, expect.stringMatching(new RegExp(`-${String(weekday).padStart(2, '0')}$`)), 'X'));
  await waitFor(() => expect(cellOf('Anna Rossi', weekday)).toHaveTextContent('X')); expect(cellOf('Anna Rossi', weekday)).toHaveAccessibleName(/Giorno intero/);
});
test('si sceglie il pennello «Mattina» e un clic inserisce M, che pesa mezza giornata nei totali', async () => {
  mount(); await waitGrid(); fireEvent.click(within(screen.getByLabelText('Legenda e pennello')).getByRole('button', { name: /Mattina/ })); fireEvent.click(cellOf('Anna Rossi', weekday));
  await waitFor(() => expect(service.setAbsenceDay).toHaveBeenCalledWith(1, expect.any(String), 'M')); await waitFor(() => expect(cellOf('Anna Rossi', weekday)).toHaveTextContent('M'));
  const row = cellOf('Anna Rossi', weekday).closest('tr'); expect(within(row).getAllByRole('cell').slice(-5).map(c => c.textContent)).toEqual(['0,5', '–', '–', '19,5', '–']);       // ferie, recuperi, patrono, disponibili, lavorati
});
test('un secondo clic con lo stesso tipo lo toglie, e con la gomma si toglie qualunque tipo', async () => {
  cells = { 1: { [weekday]: 'X', [nextWeekday]: 'P' } }; mount(); await waitGrid();
  fireEvent.click(cellOf('Anna Rossi', weekday)); await waitFor(() => expect(service.setAbsenceDay).toHaveBeenLastCalledWith(1, expect.any(String), null));
  await waitFor(() => expect(cellOf('Anna Rossi', weekday)).not.toHaveTextContent('X'));
  fireEvent.click(within(screen.getByLabelText('Legenda e pennello')).getByRole('button', { name: /Gomma/ })); fireEvent.click(cellOf('Anna Rossi', nextWeekday));
  await waitFor(() => expect(service.setAbsenceDay).toHaveBeenLastCalledWith(1, expect.any(String), null));
});
test('i giorni di fine settimana e le festività non sono cliccabili', async () => {
  mount(); await waitGrid(); const y = now.getFullYear(); const m = now.getMonth(); let saturday = 1; while (new Date(y, m, saturday).getDay() !== 6) saturday++;
  expect(screen.queryByRole('button', { name: new RegExp(`^Anna Rossi, ${saturday} `) })).toBeNull(); expect(screen.getAllByTitle(/non lavorativo/).length).toBeGreaterThan(0);
});
test('chi non può modificare vede tutto ma nessuna cella è un tasto e non ci sono azioni di scrittura', async () => {
  canEdit = false; cells = { 1: { [weekday]: 'X' } }; mount(); await waitGrid();
  expect(hasTool('Inserisci un periodo')).toBe(false); expect(hasTool('Importa dal file Ferie')).toBe(false); expect(screen.queryByRole('button', { name: /^Anna Rossi, \d+ / })).toBeNull();
  expect(screen.getByText(new RegExp(`Anna Rossi, ${weekday} .*Giorno intero`))).toBeInTheDocument(); expect(menuItem('Excel')).toBeEnabled(); expect(menuItem('PDF')).toBeEnabled(); expect(screen.queryByText('Gomma')).toBeNull();
});
test('se il salvataggio fallisce il messaggio del server è mostrato e la griglia non cambia', async () => {
  service.setAbsenceDay.mockRejectedValueOnce(new Error('Il giorno è un sabato, una domenica o un festivo: non si inseriscono assenze.'));
  mount(); await waitGrid(); fireEvent.click(cellOf('Anna Rossi', weekday)); expect(await screen.findByRole('alert')).toHaveTextContent('non si inseriscono assenze'); expect(cellOf('Anna Rossi', weekday)).not.toHaveTextContent('X');
});
test('durante il salvataggio le celle sono bloccate, così non si fanno due scritture insieme', async () => {
  let release; service.setAbsenceDay.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ saved: true }); }));
  mount(); await waitGrid(); fireEvent.click(cellOf('Anna Rossi', weekday)); await waitFor(() => expect(cellOf('Anna Rossi', nextWeekday)).toBeDisabled()); release();
  await waitFor(() => expect(cellOf('Anna Rossi', nextWeekday)).toBeEnabled());
});
test('i periodi rapidi cambiano i mesi mostrati e interrogano il server con le date giuste', async () => {
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Anno' }));
  await waitFor(() => expect(service.getAbsences).toHaveBeenLastCalledWith(`${now.getFullYear()}-01-01`, `${now.getFullYear()}-12-31`)); await waitFor(() => expect(monthSections()).toHaveLength(12));
  expect(screen.getByRole('button', { name: 'Anno' })).toHaveAttribute('aria-pressed', 'true');
});
test('le frecce spostano il periodo di un periodo intero, avanti e indietro', async () => {
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(service.getAbsences).toHaveBeenCalled());
  const before = service.getAbsences.mock.calls.length; fireEvent.click(screen.getByRole('button', { name: 'Periodo successivo' })); await waitFor(() => expect(service.getAbsences.mock.calls.length).toBeGreaterThan(before));
  const [from, to] = service.getAbsences.mock.calls.at(-1); const [fy, fm] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number); expect((ty * 12 + tm) - (fy * 12 + fm) + 1).toBe(3);
  fireEvent.click(screen.getByRole('button', { name: 'Periodo precedente' })); await waitFor(() => expect(service.getAbsences.mock.calls.at(-1)[0]).not.toBe(from));
});
test('una fine prima dell’inizio viene corretta con un avviso', async () => {
  mount(); await waitGrid(); fireEvent.change(screen.getByLabelText('Fine: anno'), { target: { value: String(now.getFullYear() - 1) } }); expect(await screen.findByText(/prima dell’inizio/)).toBeInTheDocument();
});
test('«Inserisci un periodo» manda risorsa, date e tipo, e racconta cosa è successo', async () => {
  mount(); await waitGrid(); useTool('Inserisci un periodo'); const dialog = screen.getByRole('dialog', { name: 'Inserisci un periodo' });
  fireEvent.change(within(dialog).getByLabelText('Risorsa'), { target: { value: '2' } }); fireEvent.change(within(dialog).getByLabelText('Dal'), { target: { value: '2026-08-03' } }); fireEvent.change(within(dialog).getByLabelText('Al'), { target: { value: '2026-08-14' } });
  fireEvent.change(within(dialog).getByLabelText('Tipo'), { target: { value: 'X' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Inserisci' }));
  await waitFor(() => expect(service.setAbsenceRange).toHaveBeenCalledWith(2, '2026-08-03', '2026-08-14', 'X', false));
  expect(await within(dialog).findByText(/5 giorni inseriti/)).toHaveTextContent('1 già presenti lasciati come erano'); expect(dialog).toHaveTextContent('2 saltati (fine settimana o festività)');
});
test('nel periodo, «Sostituisci» e «Togli» arrivano al server nel modo giusto, e una fine prima dell’inizio blocca il tasto', async () => {
  mount(); await waitGrid(); useTool('Inserisci un periodo'); const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Dal'), { target: { value: '2026-08-10' } }); fireEvent.change(within(dialog).getByLabelText('Al'), { target: { value: '2026-08-12' } });
  fireEvent.click(within(dialog).getByLabelText(/Sostituisci le assenze già presenti/)); fireEvent.click(within(dialog).getByRole('button', { name: 'Inserisci' })); await waitFor(() => expect(service.setAbsenceRange).toHaveBeenLastCalledWith(1, '2026-08-10', '2026-08-12', 'X', true));
  service.setAbsenceRange.mockResolvedValueOnce({ set: 0, removed: 3, skippedNonWorking: 0, keptExisting: 0 }); fireEvent.change(within(dialog).getByLabelText('Tipo'), { target: { value: '__eraser__' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Togli' }));
  await waitFor(() => expect(service.setAbsenceRange).toHaveBeenLastCalledWith(1, '2026-08-10', '2026-08-12', null, false)); expect(await within(dialog).findByText(/3 giorni tolti/)).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText('Al'), { target: { value: '2026-08-01' } }); expect(within(dialog).getByRole('alert')).toHaveTextContent('prima di quella di inizio');
});
test('le festività aggiunte si vedono, si aggiungono e si tolgono; quelle nazionali sono solo elencate', async () => {
  custom = [{ day: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-20`, name: 'Patrono di sede' }];
  service.addTeamHoliday.mockResolvedValue({ saved: true }); service.deleteTeamHoliday.mockResolvedValue(null);
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Festività' })); const dialog = screen.getByRole('dialog', { name: 'Festività' });
  expect(within(dialog).getByText(/Patrono di sede/)).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText('Data'), { target: { value: '2026-12-24' } }); fireEvent.change(within(dialog).getByLabelText('Nome'), { target: { value: 'Vigilia' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Aggiungi' }));
  await waitFor(() => expect(service.addTeamHoliday).toHaveBeenCalledWith('2026-12-24', 'Vigilia'));
  fireEvent.click(within(dialog).getByRole('button', { name: /Togli la festività Patrono di sede/ })); await waitFor(() => expect(service.deleteTeamHoliday).toHaveBeenCalledWith(1));
});
test('«Aggiungi» una festività resta spento finché mancano data e nome, e un rifiuto del server è mostrato', async () => {
  service.addTeamHoliday.mockRejectedValueOnce(new Error('È già una festività nazionale.')); mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Festività' })); const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Aggiungi' })).toBeDisabled(); fireEvent.change(within(dialog).getByLabelText('Data'), { target: { value: '2026-12-25' } }); fireEvent.change(within(dialog).getByLabelText('Nome'), { target: { value: 'Natale' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Aggiungi' })); expect(await within(dialog).findByRole('alert')).toHaveTextContent('già una festività nazionale');
});
test('«Excel» scarica dal server il periodo mostrato; «PDF» costruisce il documento dai dati già a schermo', async () => {
  mount(); await waitGrid(); useTool('Excel'); await waitFor(() => expect(service.downloadAbsencesExcel).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-01$/), expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)));
  expect(await screen.findByText('Excel scaricato.')).toBeInTheDocument(); useTool('PDF'); await waitFor(() => expect(downloadAbsencesPdf).toHaveBeenCalledTimes(1));
  expect(downloadAbsencesPdf.mock.calls[0][0].contract).toBe('4490015980'); expect(downloadAbsencesPdf.mock.calls[0][0].months).toHaveLength(1); expect(await screen.findByText('PDF scaricato.')).toBeInTheDocument();
});
test('un errore di esportazione è mostrato e i pulsanti tornano attivi', async () => {
  service.downloadAbsencesExcel.mockRejectedValueOnce(new Error('Esportazione non riuscita (500)')); mount(); await waitGrid(); useTool('Excel');
  expect(await screen.findByRole('alert')).toHaveTextContent('Esportazione non riuscita'); await waitFor(() => expect(menuItem('Excel')).toBeEnabled());
});
test('un 401 avvisa l’app (sessione scaduta) invece di mostrare un errore', async () => {
  const unauthorized = jest.fn(); service.getAbsences.mockRejectedValueOnce(new Error('401')); render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={unauthorized} />); await waitFor(() => expect(unauthorized).toHaveBeenCalled()); expect(screen.queryByRole('alert')).toBeNull();
});
test('un errore di caricamento è mostrato con il motivo del server', async () => {
  service.getAbsences.mockRejectedValueOnce(new Error('Il periodo può avere al massimo 24 mesi.')); mount(); expect(await screen.findByRole('alert')).toHaveTextContent('al massimo 24 mesi');
});
test('ogni cella ha un nome accessibile con persona, giorno e tipo, e i totali hanno intestazioni', async () => {
  cells = { 1: { [weekday]: 'RP' } }; mount(); await waitGrid(); expect(cellOf('Anna Rossi', weekday)).toHaveAccessibleName(new RegExp(`Anna Rossi, ${weekday} .*Recupero PIP`));
  ['Ferie e perm.', 'Recuperi', 'Patrono', 'Disponibili', 'Lavorati'].forEach(label => expect(screen.getAllByRole('columnheader', { name: label }).length).toBeGreaterThan(0));
  expect(within(monthSections()[0]).queryByRole('columnheader', { name: 'Totale' })).toBeNull();          // la colonna «Totale» (somma delle sole assenze, quasi sempre vuota) non c'è più nella griglia del mese
});
test('cambiando contratto (ambiente) la griglia si ricarica', async () => {
  const { rerender } = mount(); await waitGrid(); const before = service.getAbsences.mock.calls.length; rerender(<AbsencesPanel ambienteId={2} members={members} onUnauthorized={jest.fn()} />); await waitFor(() => expect(service.getAbsences.mock.calls.length).toBeGreaterThan(before));
});

test('un 401 durante un salvataggio o un export avvisa l’app, senza mostrare un errore', async () => {
  const unauthorized = jest.fn(); service.setAbsenceDay.mockRejectedValueOnce(new Error('401')); render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={unauthorized} />); await waitGrid();
  fireEvent.click(cellOf('Anna Rossi', weekday)); await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(1)); expect(screen.queryByRole('alert')).toBeNull();
  service.downloadAbsencesExcel.mockRejectedValueOnce(new Error('401')); useTool('Excel'); await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(2)); expect(screen.queryByRole('alert')).toBeNull();
});
test('l’Excel è del periodo MOSTRATO: dal primo giorno del primo mese all’ultimo dell’ultimo', async () => {
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(monthSections()).toHaveLength(3));
  useTool('Excel'); await waitFor(() => expect(service.downloadAbsencesExcel).toHaveBeenCalled());
  const [from, to] = service.downloadAbsencesExcel.mock.calls[0]; const shown = service.getAbsences.mock.calls.at(-1); expect([from, to]).toEqual(shown); expect(from).toMatch(/-01$/); expect(Number(to.slice(8))).toBeGreaterThanOrEqual(28);
  expect((Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7))) - (Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7))) + 1).toBe(3);
});
test('il PDF è costruito con i dati del periodo mostrato, non con un altro', async () => {
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Semestre' })); await waitFor(() => expect(monthSections()).toHaveLength(6)); useTool('PDF');
  await waitFor(() => expect(downloadAbsencesPdf).toHaveBeenCalled()); expect(downloadAbsencesPdf.mock.calls[0][0].months).toHaveLength(6); expect(downloadAbsencesPdf.mock.calls[0][0].from).toBe(service.getAbsences.mock.calls.at(-1)[0]);
});
test('mentre prepara un export i due tasti sono spenti, così non se ne avviano due insieme', async () => {
  let release; service.downloadAbsencesExcel.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); mount(); await waitGrid(); useTool('Excel');
  await waitFor(() => expect(menuItem('PDF')).toBeDisabled()); const busyMenu = screen.getByRole('menu', { name: 'Esporta' }); expect(within(busyMenu).getByRole('menuitem', { name: /^Preparo…/ })).toBeDisabled();      // la voce «Excel» diventa «Preparo…» finché lavora
  expect(screen.getByRole('button', { name: /Preparo…/, expanded: true })).toBeInTheDocument(); release(); await waitFor(() => expect(menuItem('PDF')).toBeEnabled());
});
test('cambiare contratto (nuovo ambienteId, stesse date) rifà la richiesta al server e mostra i dati del nuovo contratto', async () => {
  const unauthorized = jest.fn();                                         // la STESSA funzione: l'unica cosa che cambia e' il contratto (come nell'app vera)
  const { rerender } = render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={unauthorized} />); await waitGrid(); const before = service.getAbsences.mock.calls.length; cells = { 1: { [weekday]: 'RF' } };
  rerender(<AbsencesPanel ambienteId={7} members={members} onUnauthorized={unauthorized} />);
  await waitFor(() => expect(service.getAbsences.mock.calls.length).toBe(before + 1)); expect(service.getAbsences.mock.calls.at(-1)).toEqual(service.getAbsences.mock.calls[0]); await waitFor(() => expect(cellOf('Anna Rossi', weekday)).toHaveTextContent('RF'));
});

test('con più di un mese in cima c’è il riepilogo del periodo, con una riga per persona e un mese per colonna; con un mese solo non c’è', async () => {
  mount(); await waitGrid(); expect(screen.queryByRole('region', { name: 'Riepilogo del periodo' })).toBeNull();
  cells = { 1: { [weekday]: 'X', [nextWeekday]: 'M' } }; fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); const summary = await screen.findByRole('region', { name: 'Riepilogo del periodo' });
  expect(within(summary).getAllByRole('columnheader').map(c => c.textContent)).toEqual(expect.arrayContaining(['Risorsa', 'Totale'])); expect(within(summary).getAllByRole('button', { name: /^Vai a / })).toHaveLength(3);
  const anna = within(summary).getByRole('rowheader', { name: 'Anna Rossi' }).closest('tr'); expect(anna).toHaveTextContent('1,5'); expect(within(anna).getAllByRole('cell').at(-1)).toHaveTextContent(/^\d/);
});
test('il riepilogo ha lo stesso numero di mesi del periodo scelto (3, 6, 12) e ogni mese ha il suo link', async () => {
  mount(); await waitGrid();
  for (const [label, count] of [['Trimestre', 3], ['Semestre', 6], ['Anno', 12]]) { fireEvent.click(screen.getByRole('button', { name: label })); await waitFor(() => expect(monthSections()).toHaveLength(count)); expect(within(screen.getByRole('region', { name: 'Riepilogo del periodo' })).getAllByRole('button', { name: /^Vai a / })).toHaveLength(count); }
});
test('un clic su un mese del riepilogo porta alla griglia di quel mese', async () => {
  window.HTMLElement.prototype.scrollIntoView = jest.fn(); mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Semestre' })); await waitFor(() => expect(monthSections()).toHaveLength(6));
  const target = monthSections()[2]; fireEvent.click(within(screen.getByRole('region', { name: 'Riepilogo del periodo' })).getByRole('button', { name: `Vai a ${target.getAttribute('aria-label')}` }));
  expect(window.HTMLElement.prototype.scrollIntoView).toHaveBeenCalled(); expect(window.HTMLElement.prototype.scrollIntoView.mock.instances.at(-1)).toBe(target);
});

describe('ognuno modifica le proprie ferie (riconosciuto dall’email)', () => {
  test('con la mia email posso modificare SOLO la mia riga: le altre non sono tasti', async () => {
    canEdit = false; me = { memberId: 1, name: 'Anna Rossi', status: 'ok' };
    cells = { 2: { [weekday]: 'X' } };   // Luca ha un'assenza: la sua cella si LEGGE ma non e' un tasto
    mount(); await waitGrid(); expect(cellOf('Anna Rossi', weekday)).toBeInTheDocument(); expect(screen.queryByRole('button', { name: new RegExp(`^Luca Verdi, ${weekday} `) })).toBeNull(); expect(screen.getByText(new RegExp(`Luca Verdi, ${weekday} .*Giorno intero`))).toBeInTheDocument();
  });
  test('dice chi sono e cosa posso fare', async () => {
    canEdit = false; me = { memberId: 1, name: 'Anna Rossi', status: 'ok' }; mount(); await waitGrid(); expect(await screen.findByText(/puoi inserire e togliere le tue ferie e i tuoi permessi nella tua riga/)).toHaveTextContent('Sei Anna Rossi');
  });
  test('un clic sulla mia riga salva con il mio id risorsa, con il tipo scelto nella legenda', async () => {
    canEdit = false; me = { memberId: 1, name: 'Anna Rossi', status: 'ok' }; mount(); await waitGrid();
    fireEvent.click(within(screen.getByLabelText('Legenda e pennello')).getByRole('button', { name: /Pomeriggio/ })); fireEvent.click(cellOf('Anna Rossi', weekday));
    await waitFor(() => expect(service.setAbsenceDay).toHaveBeenCalledWith(1, expect.any(String), 'P')); await waitFor(() => expect(cellOf('Anna Rossi', weekday)).toHaveTextContent('P'));
  });
  test('ho la legenda con il tipo da inserire e la gomma, ma non gli strumenti degli amministratori', async () => {
    canEdit = false; me = { memberId: 1, name: 'Anna Rossi', status: 'ok' }; mount(); await waitGrid();
    expect(within(screen.getByLabelText('Legenda e pennello')).getByRole('button', { name: /Gomma/ })).toBeInTheDocument(); expect(hasTool('Inserisci un periodo')).toBe(true);
    expect(hasTool('Riempi con L')).toBe(false); expect(screen.queryByRole('button', { name: /Importa e converti/ })).toBeNull();      // «Riempi con L» e il menu «Importa e converti» sono solo di Admin e SuperAdmin
    expect(hasTool('Importa dal file Ferie')).toBe(false);
  });
  test('«Inserisci un periodo» mi propone soltanto me stessa', async () => {
    canEdit = false; me = { memberId: 1, name: 'Anna Rossi', status: 'ok' }; mount(); await waitGrid(); useTool('Inserisci un periodo');
    expect([...within(screen.getByRole('dialog')).getByLabelText('Risorsa').querySelectorAll('option')].map(o => o.textContent)).toEqual(['Anna Rossi']);
  });
  test('le festività non le posso aggiungere né togliere', async () => {
    canEdit = false; me = { memberId: 1, name: 'Anna Rossi', status: 'ok' }; custom = [{ day: '2026-06-29', name: 'Patrono' }]; mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Festività' }));
    expect(screen.queryByRole('button', { name: 'Aggiungi' })).toBeNull(); expect(screen.queryByRole('button', { name: /Togli la festività/ })).toBeNull();
  });
  test.each([
    ['no-account-email', /Il tuo account non ha un’email/],
    ['no-match', /Non trovo una risorsa del Team con la tua stessa email/],
    ['ambiguous', /La tua email è scritta su più di una risorsa/],
    ['no-user', /Non riesco a riconoscere il tuo account/],
  ])('se non posso modificare (%s) la pagina dice perché e nessuna cella è un tasto', async (status, text) => {
    canEdit = false; me = { memberId: null, name: null, status }; mount(); await waitGrid(); expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Anna Rossi|Luca Verdi), \d+ / })).toBeNull(); expect(hasTool('Inserisci un periodo')).toBe(false); expect(within(screen.getByLabelText('Legenda e pennello')).queryByRole('button', { name: /Gomma/ })).toBeNull();
  });
  test('un amministratore non vede messaggi sul collegamento e modifica tutte le righe', async () => {
    canEdit = true; me = { memberId: null, name: null, status: 'no-match' }; mount(); await waitGrid(); expect(screen.queryByText(/Non trovo una risorsa del Team/)).toBeNull(); expect(cellOf('Anna Rossi', weekday)).toBeInTheDocument(); expect(cellOf('Luca Verdi', weekday)).toBeInTheDocument();
  });
  test('se il server rifiuta (403) il messaggio è mostrato e la riga non cambia', async () => {
    canEdit = false; me = { memberId: 1, name: 'Anna Rossi', status: 'ok' }; service.setAbsenceDay.mockRejectedValueOnce(new Error('Puoi modificare solo le tue ferie e i tuoi permessi: la tua email deve essere uguale a quella della risorsa.'));
    mount(); await waitGrid(); fireEvent.click(cellOf('Anna Rossi', weekday)); expect(await screen.findByRole('alert')).toHaveTextContent('Puoi modificare solo le tue ferie'); expect(cellOf('Anna Rossi', weekday)).not.toHaveTextContent('X');
  });
});

describe('la mia riga è la prima e si vede', () => {
  const rowsOf = () => screen.getAllByRole('row').filter(r => r.querySelector('th[scope="row"]'));
  const names = () => rowsOf().map(r => r.querySelector('th[scope="row"]').childNodes[0].textContent);
  test('se posso modificare solo la mia riga, è la PRIMA del calendario, sotto «La mia riga», con l\'etichetta «tu»', async () => {
    canEdit = false; me = { memberId: 2, name: 'Luca Verdi', status: 'ok' }; mount(); await waitGrid();
    expect(names()[0]).toBe('Luca Verdi'); expect(names()).toEqual(['Luca Verdi', 'Anna Rossi']); const first = rowsOf()[0];
    expect(first).toHaveClass('abs-row-mine'); expect(within(first).getByText('tu')).toBeInTheDocument(); expect(first).toHaveAccessibleName('Luca Verdi: la tua riga'); expect(screen.getByText('La mia riga').closest('tr')).toHaveClass('abs-group-mine');
  });
  test('l\'intestazione «La mia riga» precede la mia riga e le altre restano raggruppate per ambito', async () => {
    canEdit = false; me = { memberId: 2, name: 'Luca Verdi', status: 'ok' }; mount(); await waitGrid(); const all = screen.getAllByRole('row').map(r => r.textContent.replace(/^[▸▾]/, '').slice(0, 22));
    expect(all.findIndex(t => t.startsWith('La mia riga'))).toBeLessThan(all.findIndex(t => t.startsWith('Luca Verdi'))); expect(all.findIndex(t => t.startsWith('Luca Verdi'))).toBeLessThan(all.findIndex(t => t.startsWith('Collaudo')));
    expect(screen.getAllByText('Collaudo').length).toBeGreaterThan(0);
  });
  test('un amministratore non ha nessuna «mia riga» in cima: ordine di prima (per ambito)', async () => {
    canEdit = true; me = { memberId: 2, name: 'Luca Verdi', status: 'ok' }; mount(); await waitGrid(); expect(screen.queryByText('La mia riga')).toBeNull(); expect(names()).toEqual(['Anna Rossi', 'Luca Verdi']); expect(rowsOf().some(r => r.classList.contains('abs-row-mine'))).toBe(false);
  });
  test.each([['no-match'], ['ambiguous'], ['no-account-email']])('senza collegamento (%s) l\'ordine non cambia e nessuna riga è evidenziata', async status => {
    canEdit = false; me = { memberId: null, name: null, status }; mount(); await waitGrid(); expect(screen.queryByText('La mia riga')).toBeNull(); expect(rowsOf().some(r => r.classList.contains('abs-row-mine'))).toBe(false); expect(names()).toEqual(['Anna Rossi', 'Luca Verdi']);
  });
  test('è la prima in TUTTI i mesi del periodo, non solo nel primo', async () => {
    canEdit = false; me = { memberId: 2, name: 'Luca Verdi', status: 'ok' }; mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(monthSections()).toHaveLength(3));
    monthSections().forEach(section => { const first = [...section.querySelectorAll('tbody tr')].find(r => r.querySelector('th[scope="row"]')); expect(first.querySelector('th[scope="row"]').textContent).toContain('Luca Verdi'); expect(first).toHaveClass('abs-row-mine'); });
  });
  test('la mia riga resta cliccabile e le altre no, anche spostata in cima', async () => {
    canEdit = false; me = { memberId: 2, name: 'Luca Verdi', status: 'ok' }; mount(); await waitGrid(); expect(cellOf('Luca Verdi', weekday)).toBeInTheDocument(); expect(screen.queryByRole('button', { name: new RegExp(`^Anna Rossi, ${weekday} `) })).toBeNull();
    fireEvent.click(cellOf('Luca Verdi', weekday)); await waitFor(() => expect(service.setAbsenceDay).toHaveBeenCalledWith(2, expect.any(String), 'X'));
  });
  test('il riepilogo del periodo non cambia (resta ordinato per ambito)', async () => {
    canEdit = false; me = { memberId: 2, name: 'Luca Verdi', status: 'ok' }; mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); const summary = await screen.findByRole('region', { name: 'Riepilogo del periodo' });
    expect([...summary.querySelectorAll('tbody th')].map(h => h.textContent)).toEqual(['Anna Rossi', 'Luca Verdi']);
  });
});

describe('colonna «Costo (gg × COR)» in fondo alla riga, solo per Admin e SuperAdmin', () => {
  const nowKey = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; };
  const openMonth = async () => { render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={() => {}} />); await waitFor(() => expect(service.getAbsences).toHaveBeenCalled()); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0)); };
  const month = () => monthSections()[0];
  const overview = () => screen.queryByRole('region', { name: /Totale del mese: giornate lavorate e costo/ });
  test('con i costi nella risposta (Admin/SuperAdmin): intestazione e valore per riga in euro; «n.d.» senza COR', async () => {
    costs = { rows: [{ memberId: 1, month: nowKey(), days: 7.5, cost: 4500 }, { memberId: 2, month: nowKey(), days: 4, cost: null }] }; await openMonth();
    const section = month(); expect(within(section).getByRole('columnheader', { name: 'Costo (gg × COR)' })).toBeInTheDocument();
    const rows = [...section.querySelectorAll('tbody tr')].filter(r => r.querySelector('td.abs-cost')); expect(rows[0].querySelector('td.abs-cost').textContent.replace(/\s/g, ' ')).toMatch(/4\.500,00/); expect(rows[0].querySelector('td.abs-cost').getAttribute('title')).toBe('7,5 giornate lavorate × COR');
    expect(rows[1].querySelector('td.abs-cost').textContent).toBe('n.d.'); expect(rows[1].querySelector('td.abs-cost').getAttribute('title')).toMatch(/non ha il COR/);
  });
  test('il totale NON è più in fondo alla griglia: sta in alto, in un riquadro a parte', async () => {
    costs = { rows: [{ memberId: 1, month: nowKey(), days: 7.5, cost: 4500 }] }; await openMonth(); expect(month().querySelector('tfoot')).toBeNull(); expect(month().textContent).not.toMatch(/Totale del mese/); expect(overview()).toBeInTheDocument();
  });
  test('il riquadro in alto è subito sotto la barra del periodo (prima della legenda e delle griglie) e mostra costo grande e giornate', async () => {
    costs = { rows: [{ memberId: 1, month: nowKey(), days: 7.5, cost: 4500 }, { memberId: 2, month: nowKey(), days: 4, cost: null }] }; await openMonth(); const box = overview(); const bar = document.querySelector('.abs-bar');
    expect(bar.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); expect(box.compareDocumentPosition(month()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); expect(box.compareDocumentPosition(document.querySelector('.abs-legend')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(box).getByLabelText(/Costo totale/).textContent.replace(/\s/g, ' ')).toMatch(/4\.500,00/); expect(box).toHaveTextContent('11,5 giornate lavorate'); expect(box).toHaveTextContent('2 risorse · tutti gli ambiti'); expect(box).toHaveTextContent('1 mese senza COR (costo non calcolato)');
  });
  test('la colonna è l\'ultima di ogni riga (dopo Disponibili) e i titoli di gruppo la coprono', async () => {
    costs = { rows: [{ memberId: 1, month: nowKey(), days: 2, cost: 100 }] }; await openMonth(); const section = month(); const headers = [...section.querySelectorAll('thead tr')[0].querySelectorAll('th')].map(h => h.textContent); expect(headers.at(-1)).toBe('Costo (gg × COR)'); expect(headers.at(-2)).toBe('Lavorati'); expect(headers.at(-3)).toBe('Disponibili');
    const cellsInRow = [...section.querySelectorAll('tbody tr')].find(r => r.querySelector('td.abs-cost')).querySelectorAll('th,td').length; expect(Number(section.querySelector('tr.abs-group th').getAttribute('colspan'))).toBe(cellsInRow);
  });
  test('chi non riceve i costi (Editor, Client...) non ha la colonna, né il riquadro, né il COR', async () => {
    costs = null; await openMonth(); const section = month(); expect(within(section).queryByRole('columnheader', { name: /Costo/ })).toBeNull(); expect(section.querySelector('td.abs-cost')).toBeNull(); expect(overview()).toBeNull(); expect(document.querySelector('.abs').textContent).not.toMatch(/COR|€/);
  });
  test('senza il campo «costs» nella risposta (server vecchio) la pagina funziona come prima', async () => { await openMonth(); expect(month().querySelector('.abs-cost')).toBeNull(); expect(overview()).toBeNull(); });
  test('un Admin in un contratto senza nessuna giornata lavorata non vede «0,00 €»: il riquadro spiega da dove nasce il costo', async () => {
    costs = { rows: [] }; await openMonth(); expect(within(month()).getByRole('columnheader', { name: 'Costo (gg × COR)' })).toBeInTheDocument(); const box = overview(); expect(box).toHaveTextContent('Nessuna giornata di lavoro nel calendario'); expect(box).toHaveTextContent('L (giorno intero)'); expect(box).toHaveTextContent('LM e LP (mezza giornata)'); expect(box).toHaveTextContent('COR');
    expect(within(box).queryByLabelText(/Costo totale/)).toBeNull(); expect(box.textContent).not.toMatch(/0,00/);
  });
  test('con gli ambiti scelti e nessuna giornata, il messaggio dice per quali ambiti', async () => {
    costs = { rows: [{ memberId: 1, month: nowKey(), days: 5, cost: 100 }] }; await openMonth(); expect(within(overview()).getByLabelText(/Costo totale/)).toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Ambiti' }); fireEvent.click(within(group).getByRole('button', { name: /^Filtra ambiti:/ })); const dialog = screen.getByRole('dialog', { name: 'Seleziona valori filtro' }); fireEvent.click(within(dialog).getByLabelText('Senza ambito')); fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(overview()).toHaveTextContent('Nessuna giornata di lavoro nel calendario per Senza ambito');
  });
  test('i costi di altri mesi non entrano nel totale', async () => {
    costs = { rows: [{ memberId: 1, month: nowKey(), days: 1, cost: 100 }, { memberId: 1, month: '1999-01', days: 9, cost: 99999 }] }; await openMonth(); expect(within(overview()).getByLabelText(/Costo totale/).textContent.replace(/\s/g, ' ')).toMatch(/100,00/); expect(document.querySelector('.abs').textContent).not.toContain('99.999');
  });
});

describe('Ambiti: scegliere le risorse da vedere', () => {
  const areasRows = (year, month) => { const m = monthFor(year, month); m.rows = [{ ...m.rows[0], memberId: 1, name: 'Anna Rossi', ambito: 'MLC' }, { ...m.rows[1], memberId: 2, name: 'Luca Verdi', ambito: 'SDA' }, { ...m.rows[0], memberId: 3, name: 'Zeno Neri', ambito: null }]; return m; };
  const nowKey = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; };
  const show = async (extra = {}) => {
    service.getAbsences.mockImplementation(async (from, to) => { const [fy, fm] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number); const months = []; for (let i = fy * 12 + fm - 1; i <= ty * 12 + tm - 1; i++) months.push(areasRows(Math.floor(i / 12), (i % 12) + 1)); return { from, to, contract: 'C', kinds, months, customHolidays: [], canEdit, me, ...(costs !== undefined ? { costs } : {}), ...extra }; });
    render(<AbsencesPanel ambienteId={1} members={[{ id: 1, risorsa: 'Anna Rossi', ambito: 'MLC' }, { id: 2, risorsa: 'Luca Verdi', ambito: 'SDA' }, { id: 3, risorsa: 'Zeno Neri' }]} onUnauthorized={() => {}} />); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0));
  };
  const names = () => [...monthSections()[0].querySelectorAll('tbody th.abs-name:not([colspan])')].map(h => h.textContent.replace('tu', ''));
  const trigger = () => within(screen.getByRole('group', { name: 'Ambiti' })).getByRole('button', { name: /^Filtra ambiti:/ });
  const pick = (...values) => { fireEvent.click(trigger()); const dialog = screen.getByRole('dialog', { name: 'Seleziona valori filtro' }); values.forEach(v => fireEvent.click(within(dialog).getByLabelText(v))); fireEvent.keyDown(dialog, { key: 'Escape' }); };
  test('il filtro «Ambiti» sta nella barra del periodo, dopo la scelta dei mesi, e di partenza dice «Tutti gli ambiti»', async () => {
    await show(); const group = screen.getByRole('group', { name: 'Ambiti' }); expect(trigger()).toHaveTextContent('Tutti gli ambiti'); const picker = document.querySelector('.abs-nav'); expect(picker.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); expect(document.querySelector('.abs-bar').contains(group)).toBe(true);
  });
  test('offre gli ambiti presenti, in ordine, con «Senza ambito» in fondo', async () => {
    await show(); fireEvent.click(trigger()); expect(within(screen.getByRole('dialog', { name: 'Seleziona valori filtro' })).getAllByRole('checkbox').map(c => c.parentElement.textContent)).toEqual(['MLC', 'SDA', 'Senza ambito']);
  });
  test('senza scelte si vedono tutte le risorse; scegliendo un ambito restano solo le sue', async () => {
    await show(); expect(names()).toEqual(['Anna Rossi', 'Luca Verdi', 'Zeno Neri'].sort((a, b) => 0)); pick('MLC'); expect(names()).toEqual(['Anna Rossi']); expect(trigger()).toHaveTextContent('MLC');
  });
  test('più ambiti insieme; «Senza ambito» mostra chi non ne ha', async () => { await show(); pick('MLC', 'SDA'); expect(names()).toEqual(['Anna Rossi', 'Luca Verdi']); pick('MLC', 'SDA', 'Senza ambito'); expect(names()).toEqual(['Zeno Neri']); });
  test('il pulsante «Tutti» toglie la scelta e riporta tutte le risorse', async () => { await show(); pick('SDA'); fireEvent.click(within(screen.getByRole('group', { name: 'Ambiti' })).getByRole('button', { name: 'Tutti' })); expect(names()).toHaveLength(3); expect(trigger()).toHaveTextContent('Tutti gli ambiti'); expect(within(screen.getByRole('group', { name: 'Ambiti' })).queryByRole('button', { name: 'Tutti' })).toBeNull(); });
  test('con più mesi anche il riepilogo del periodo segue gli ambiti', async () => {
    await show(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(screen.getByRole('region', { name: 'Riepilogo del periodo' })).toBeInTheDocument()); pick('SDA');
    const rows = [...screen.getByRole('region', { name: 'Riepilogo del periodo' }).querySelectorAll('tbody tr')]; expect(rows.map(r => r.querySelector('th').textContent)).toEqual(['Luca Verdi']);
  });
  test('«Inserisci un periodo» offre solo le risorse degli ambiti scelti', async () => {
    await show(); pick('SDA'); useTool('Inserisci un periodo'); const select = within(screen.getByRole('dialog')).getByLabelText('Risorsa'); expect([...select.querySelectorAll('option')].map(o => o.textContent).filter(Boolean)).toEqual(['Luca Verdi']);
  });
  test('per l\'Admin il riquadro dei totali segue gli ambiti scelti (e dice quali)', async () => {
    costs = { rows: [{ memberId: 1, month: nowKey(), days: 10, cost: 1000 }, { memberId: 2, month: nowKey(), days: 5, cost: 600 }] }; await show(); const box = () => screen.getByRole('region', { name: /Totale del mese: giornate lavorate e costo/ });
    expect(within(box()).getByLabelText(/Costo totale/).textContent.replace(/\s/g, ' ')).toMatch(/1\.600,00/); expect(box()).toHaveTextContent('3 risorse · tutti gli ambiti'); pick('MLC'); expect(within(box()).getByLabelText(/Costo totale/).textContent.replace(/\s/g, ' ')).toMatch(/1\.000,00/); expect(box()).toHaveTextContent('1 risorsa · MLC'); expect(box()).toHaveTextContent('10 giornate lavorate');
  });
  test('con più mesi il riquadro mostra un valore per ogni mese', async () => {
    costs = { rows: [{ memberId: 1, month: nowKey(), days: 10, cost: 1000 }] }; await show(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(screen.getByRole('list', { name: 'Mese per mese' })).toBeInTheDocument()); expect(within(screen.getByRole('list', { name: 'Mese per mese' })).getAllByRole('listitem').length).toBeGreaterThan(1); expect(screen.getByRole('region', { name: /Totale del mese/ })).toHaveTextContent('Totale del periodo');
  });
  test('un mese solo: il titolo del riquadro dice quale mese', async () => { costs = { rows: [] }; await show(); expect(screen.getByRole('region', { name: /Totale del mese/ })).toHaveTextContent(/Totale (Gennaio|Febbraio|Marzo|Aprile|Maggio|Giugno|Luglio|Agosto|Settembre|Ottobre|Novembre|Dicembre) \d{4}/); });
  test('senza risorse nel periodo il filtro non compare', async () => {
    service.getAbsences.mockImplementation(async (from, to) => ({ from, to, contract: 'C', kinds, months: [{ ...monthFor(2026, 3), rows: [] }], customHolidays: [], canEdit, me })); render(<AbsencesPanel ambienteId={1} members={[]} onUnauthorized={() => {}} />); await waitFor(() => expect(service.getAbsences).toHaveBeenCalled()); await screen.findByText(/Nessuna risorsa attiva in questo mese/); expect(screen.queryByRole('group', { name: 'Ambiti' })).toBeNull();
  });
  test('cambiando periodo una scelta di ambito che non esiste più viene lasciata cadere (non resta una tabella vuota)', async () => {
    await show(); pick('SDA'); service.getAbsences.mockImplementation(async (from, to) => ({ from, to, contract: 'C', kinds, months: [{ ...monthFor(2026, 3), rows: [{ ...monthFor(2026, 3).rows[0], memberId: 1, name: 'Anna Rossi', ambito: 'MLC' }] }], customHolidays: [], canEdit, me })); fireEvent.click(screen.getByRole('button', { name: 'Periodo precedente' }));
    await waitFor(() => expect(trigger()).toHaveTextContent('Tutti gli ambiti')); expect(names()).toEqual(['Anna Rossi']);
  });
});

describe('giorni lavorati: una colonna a parte, non sono ferie', () => {
  const nowMonth = () => { const now = new Date(); return { y: now.getFullYear(), m: now.getMonth() + 1 }; };
  const open = async () => { render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={() => {}} />); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0)); return monthSections()[0]; };
  test('c\'è la colonna «Lavorati», per tutti, dopo «Disponibili» (e prima del costo)', async () => {
    const section = await open(); const headers = [...section.querySelectorAll('thead tr')[0].querySelectorAll('th')].map(h => h.textContent); expect(headers.indexOf('Lavorati')).toBe(headers.indexOf('Disponibili') + 1); expect(headers.indexOf('Lavorati')).toBe(headers.length - 1);
  });
  test('un giorno lavorato è nella colonna «Lavorati» e NON in «Ferie e perm.» né in «Disponibili»', async () => {
    service.getAbsences.mockImplementation(async (from, to) => { const [fy, fm] = from.split('-').map(Number); const m = monthFor(fy, fm); m.rows[0] = { ...m.rows[0], totals: { ferie: 1, recuperi: 0, patrono: 0, assenze: 1, workingDays: 20, available: 19, worked: 7.5 } }; return { from, to, contract: 'C', kinds, months: [m], customHolidays: [], canEdit, me }; });
    const section = await open(); const row = within(section).getByText('Anna Rossi').closest('tr'); const heads = [...section.querySelectorAll('thead tr')[0].querySelectorAll('th')].map(h => h.textContent); const tail = heads.slice(heads.indexOf('Ferie e perm.')); const values = [...row.querySelectorAll('td.abs-t')].map(c => c.textContent);
    expect(Object.fromEntries(tail.map((h, i) => [h, values[i]]))).toMatchObject({ 'Ferie e perm.': '1', Recuperi: '–', Patrono: '–', Disponibili: '19', Lavorati: '7,5' });
  });
  test('se il server non manda i lavorati (server vecchio) la colonna è vuota e non si rompe niente', async () => {
    const section = await open(); const row = within(section).getByText('Anna Rossi').closest('tr'); expect(within(row).getAllByRole('cell').slice(-1)[0].textContent).toBe('–');
  });
  test('i titoli di gruppo coprono anche la colonna «Lavorati»', async () => {
    const section = await open(); const cellsInRow = section.querySelector('tbody tr:not(.abs-group)').querySelectorAll('th,td').length; expect(Number(section.querySelector('tr.abs-group th').getAttribute('colspan'))).toBe(cellsInRow);
  });
});

describe('la colonna «Totale» è stata tolta dalla griglia del mese, non dal riepilogo del periodo', () => {
  test('nella griglia mensile non c\'è l\'intestazione «Totale» e ogni riga ha una cella in meno', async () => {
    render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={() => {}} />); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0)); const section = monthSections()[0];
    const heads = [...section.querySelectorAll('thead tr')[0].querySelectorAll('th')].map(h => h.textContent); expect(heads).not.toContain('Totale'); expect(heads.slice(heads.indexOf('Ferie e perm.'))).toEqual(['Ferie e perm.', 'Recuperi', 'Patrono', 'Disponibili', 'Lavorati'].concat(heads.includes('Costo (gg × COR)') ? ['Costo (gg × COR)'] : []));
    const dayCount = section.querySelectorAll('thead tr')[1].querySelectorAll('th').length; const row = section.querySelector('tbody tr:not(.abs-group)'); expect(row.querySelectorAll('th,td').length).toBe(1 + dayCount + 5 + (heads.includes('Costo (gg × COR)') ? 1 : 0));          // nome + giorni + ferie, recuperi, patrono, disponibili, lavorati (+ costo)
    expect(Number(section.querySelector('tr.abs-group th').getAttribute('colspan'))).toBe(row.querySelectorAll('th,td').length);
  });
  test('il riepilogo del periodo (più mesi) mantiene la sua colonna «Totale»: somma i mesi', async () => {
    render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={() => {}} />); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0)); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); const summary = await screen.findByRole('region', { name: 'Riepilogo del periodo' });
    expect(within(summary).getByRole('columnheader', { name: 'Totale' })).toBeInTheDocument();
  });
});

describe('i titoli di gruppo e la riga vuota coprono esattamente tutte le colonne', () => {
  const width = section => [...section.querySelectorAll('tbody tr:not(.abs-group):not(:has(.abs-empty))')][0].querySelectorAll('th,td').length;
  test('«La mia riga» e i gruppi per ambito hanno lo stesso colspan delle righe dei dati', async () => {
    canEdit = false; me = { memberId: 2, name: 'Luca Verdi', status: 'ok' }; mount(); await waitGrid(); const section = monthSections()[0]; const full = width(section);
    expect(Number(screen.getByText('La mia riga').getAttribute('colspan'))).toBe(full); [...section.querySelectorAll('tr.abs-group th')].forEach(th => expect(Number(th.getAttribute('colspan'))).toBe(full));
  });
  test('la riga «Nessuna risorsa attiva in questo mese» occupa tutta la larghezza della tabella', async () => {
    service.getAbsences.mockImplementation(async (from, to) => ({ from, to, contract: 'C', kinds, months: [{ ...monthFor(2026, 3), rows: [] }], customHolidays: [], canEdit, me })); mount(); const empty = await screen.findByText(/Nessuna risorsa attiva in questo mese/);
    const section = empty.closest('section'); const dayCells = section.querySelectorAll('thead tr')[1].querySelectorAll('th').length; const fixed = [...section.querySelectorAll('thead tr')[0].querySelectorAll('th')].filter(h => h.hasAttribute('rowspan')).length; expect(Number(empty.getAttribute('colspan'))).toBe(dayCells + fixed);          // i giorni + «Risorsa» e le colonne dei totali (tutte a due righe di intestazione)
  });
});

describe('Riepilogo del periodo: assenze, lavorati o entrambe', () => {
  const withTotals = (ferie, worked) => ({ ferie, recuperi: 0, patrono: 0, assenze: ferie, workingDays: 20, available: 20 - ferie, worked });
  const setup = async () => {
    service.getAbsences.mockImplementation(async (from, to) => {
      const [fy, fm] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number); const months = [];
      for (let i = fy * 12 + fm - 1; i <= ty * 12 + tm - 1; i++) { const m = monthFor(Math.floor(i / 12), (i % 12) + 1); const k = i - (fy * 12 + fm - 1); m.rows = [{ ...m.rows[0], memberId: 1, name: 'Anna Rossi', totals: withTotals(1 + k, 7 + k) }, { ...m.rows[1], memberId: 2, name: 'Luca Verdi', totals: withTotals(0, 10) }]; months.push(m); }
      return { from, to, contract: 'C', kinds, months, customHolidays: [], canEdit, me };
    });
    mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); return screen.findByRole('region', { name: 'Riepilogo del periodo' });
  };
  const table = summary => summary.querySelector('table'); const body = summary => [...summary.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('th,td')].map(c => c.textContent)); const foot = summary => [...summary.querySelectorAll('tfoot td')].map(c => c.textContent);
  const view = (summary, name) => fireEvent.click(within(summary).getByRole('button', { name }));
  test('di partenza mostra le assenze, come prima, con un selettore sopra la tabella', async () => {
    const summary = await setup(); const group = within(summary).getByRole('group', { name: 'Cosa mostrare nel riepilogo' }); expect(within(group).getAllByRole('button').map(b => b.textContent)).toEqual(['Assenze', 'Lavorati', 'Entrambe']); expect(within(group).getByRole('button', { name: 'Assenze' })).toHaveAttribute('aria-pressed', 'true');
    expect(body(summary)[0].slice(-1)).toEqual([String(1 + 2 + 3).replace('6', '6')]); expect(table(summary)).toHaveAccessibleName('Riepilogo del periodo: Assenze'); expect(summary.querySelector('thead').textContent).toContain('Totale');
  });
  test('«Lavorati» mostra i giorni lavorati per persona e mese, e il totale del periodo', async () => {
    const summary = await setup(); view(summary, 'Lavorati'); expect(table(summary)).toHaveAccessibleName('Riepilogo del periodo: Lavorati'); const rows = body(summary); expect(rows[0].slice(1)).toEqual(['7', '8', '9', '24']); expect(rows[1].slice(1)).toEqual(['10', '10', '10', '30']);
  });
  test('«Entrambe» mostra assenze e lavorati nello stesso mese: due colonne per mese e due per il periodo', async () => {
    const summary = await setup(); view(summary, 'Entrambe'); const heads = [...summary.querySelectorAll('thead tr')[1].querySelectorAll('th')].map(h => h.textContent); expect(heads).toEqual(['Ass.', 'Lav.', 'Ass.', 'Lav.', 'Ass.', 'Lav.', 'Ass.', 'Lav.']);
    const rows = body(summary); expect(rows[0].slice(1)).toEqual(['1', '7', '2', '8', '3', '9', '6', '24']); expect(rows[1].slice(1)).toEqual(['–', '10', '–', '10', '–', '10', '–', '30']);
  });
  test('l\'ultima riga somma ogni mese e il periodo, in tutte e tre le viste', async () => {
    const summary = await setup(); expect(foot(summary)).toEqual(['1', '2', '3', '6']); view(summary, 'Lavorati'); expect(foot(summary)).toEqual(['17', '18', '19', '54']); view(summary, 'Entrambe'); expect(foot(summary)).toEqual(['1', '17', '2', '18', '3', '19', '6', '54']);
  });
  test('si può tornare alle assenze, e la scelta non tocca le griglie dei mesi', async () => {
    const summary = await setup(); const before = monthSections().length; view(summary, 'Entrambe'); view(summary, 'Assenze'); expect(table(summary)).toHaveAccessibleName('Riepilogo del periodo: Assenze'); expect(monthSections().length).toBe(before); expect(within(summary).getByRole('button', { name: 'Assenze' })).toHaveAttribute('aria-pressed', 'true');
  });
  test('la riga «Nessuna risorsa» occupa tutta la larghezza in ogni vista', async () => {
    service.getAbsences.mockImplementation(async (from, to) => { const [fy, fm] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number); const months = []; for (let i = fy * 12 + fm - 1; i <= ty * 12 + tm - 1; i++) months.push({ ...monthFor(Math.floor(i / 12), (i % 12) + 1), rows: [] }); return { from, to, contract: 'C', kinds, months, customHolidays: [], canEdit, me }; });
    mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); const summary = await screen.findByRole('region', { name: 'Riepilogo del periodo' }); const expected = { Assenze: 5, Lavorati: 5, Entrambe: 9 };
    Object.entries(expected).forEach(([name, cols]) => { view(summary, name); expect(Number(summary.querySelector('td.abs-empty').getAttribute('colspan'))).toBe(cols); });
  });
  test('la colonna «Risorsa» e le intestazioni dei mesi occupano le due righe di intestazione quando si vedono entrambe', async () => {
    const summary = await setup(); const head = () => [...summary.querySelectorAll('thead tr')[0].querySelectorAll('th')]; expect(head()[0].getAttribute('rowspan')).toBe('1'); view(summary, 'Entrambe'); expect(head()[0].getAttribute('rowspan')).toBe('2');
    expect(head().slice(1, 4).map(h => h.getAttribute('colspan'))).toEqual(['2', '2', '2']); expect(summary.querySelectorAll('thead tr')).toHaveLength(2); view(summary, 'Lavorati'); expect(summary.querySelectorAll('thead tr')).toHaveLength(1);
  });
  test('le somme con decimali non mostrano errori di virgola mobile (0,1 + 0,1 + 0,1 = 0,3 e non 0,30000000000000004)', async () => {
    service.getAbsences.mockImplementation(async (from, to) => { const [fy, fm] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number); const months = []; for (let i = fy * 12 + fm - 1; i <= ty * 12 + tm - 1; i++) { const m = monthFor(Math.floor(i / 12), (i % 12) + 1); const r = (id, name) => ({ ...m.rows[0], memberId: id, name, totals: { ferie: 0, recuperi: 0, patrono: 0, assenze: 0, workingDays: 20, available: 20, worked: 0.1 } }); m.rows = [r(1, 'Anna Rossi'), r(2, 'Luca Verdi'), r(3, 'Zeno Neri')]; months.push(m); } return { from, to, contract: 'C', kinds, months, customHolidays: [], canEdit, me }; });
    mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); const summary = await screen.findByRole('region', { name: 'Riepilogo del periodo' }); view(summary, 'Lavorati'); expect(foot(summary)).toEqual(['0,3', '0,3', '0,3', '0,9']);
    expect(summary.querySelector('tfoot').textContent).not.toMatch(/0,30000|0,89999|0,90000/);
  });
  test('chi non ha lavorati (server vecchio) vede zero, senza errori', async () => {
    mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); const summary = await screen.findByRole('region', { name: 'Riepilogo del periodo' }); view(summary, 'Lavorati'); expect(foot(summary).every(v => v === '–')).toBe(true);
  });
});

describe('giorni di lavoro L, LM, LP: si inseriscono come gli altri tipi', () => {
  test('la legenda e il pennello offrono L, LM e LP accanto alle assenze, con il loro nome', async () => {
    mount(); await waitGrid(); const legend = screen.getByLabelText('Legenda e pennello'); [['L', 'Lavoro'], ['LM', 'Lavoro mattina'], ['LP', 'Lavoro pomeriggio']].forEach(([code, name]) => expect(within(legend).getByRole('button', { name: `${code} ${name}` })).toBeInTheDocument());
  });
  test('scegliendo «Lavoro» un clic su un giorno inserisce una L', async () => {
    mount(); await waitGrid(); fireEvent.click(within(screen.getByLabelText('Legenda e pennello')).getByRole('button', { name: 'L Lavoro' })); fireEvent.click(cellOf('Anna Rossi', weekday));
    await waitFor(() => expect(service.setAbsenceDay).toHaveBeenCalledWith(1, expect.any(String), 'L')); await waitFor(() => expect(cellOf('Anna Rossi', weekday)).toHaveTextContent('L'));
  });
  test('«LM» e «LP» si inseriscono allo stesso modo', async () => {
    mount(); await waitGrid(); fireEvent.click(within(screen.getByLabelText('Legenda e pennello')).getByRole('button', { name: /Lavoro mattina/ })); fireEvent.click(cellOf('Anna Rossi', weekday)); await waitFor(() => expect(service.setAbsenceDay).toHaveBeenCalledWith(1, expect.any(String), 'LM'));
  });
});

describe('X → L: da X, M e P dell\'import ai giorni di lavoro', () => {
  const people = [{ memberId: 1, name: 'Anna Rossi', x: 7, m: 1, p: 0, days: 7.5 }, { memberId: 2, name: 'Luca Verdi', x: 3, m: 0, p: 1, days: 3.5 }];
  const info = { applied: false, rows: 12, days: 11, people, keptAsHoliday: 4 };
  const open = async () => { mount(); await waitGrid(); useTool('X → L'); return screen.findByRole('dialog', { name: 'Da X a giorni di lavoro' }); };
  test('il pulsante c\'è solo per chi può modificare tutto (Admin e SuperAdmin)', async () => {
    mount(); await waitGrid(); expect(hasTool('X → L')).toBe(true); cleanup(); canEdit = false; mount(); await waitGrid(); expect(hasTool('X → L')).toBe(false);
  });
  test('si apre guardando cosa cambierebbe, senza scrivere niente: quante righe, quante giornate, per chi', async () => {
    service.convertImportedDays.mockResolvedValue(info); const dialog = await open(); await within(dialog).findByText(/giorni diventano giorni di lavoro/); expect(service.convertImportedDays).toHaveBeenCalledTimes(1); expect(service.convertImportedDays).toHaveBeenCalledWith(false);
    expect(dialog).toHaveTextContent('12 giorni diventano giorni di lavoro, per 11 giornate'); expect(dialog).toHaveTextContent('4 giorni inseriti a mano restano ferie');
    const rows = [...dialog.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('th,td')].map(c => c.textContent)); expect(rows).toEqual([['Anna Rossi', '7', '1', '', '7,5'], ['Luca Verdi', '3', '', '1', '3,5']]);
  });
  test('spiega che le X messe a mano non cambiano, e che si può rifare', async () => {
    service.convertImportedDays.mockResolvedValue(info); const dialog = await open(); await within(dialog).findByText(/giorni diventano/); expect(dialog).toHaveTextContent('Le X, M e P che hai inserito tu restano ferie e permessi'); expect(dialog).toHaveTextContent('Si può rifare quando vuoi');
  });
  test('«Converti» applica, dice il risultato e ricarica il calendario', async () => {
    service.convertImportedDays.mockResolvedValueOnce(info).mockResolvedValueOnce({ ...info, applied: true }); const dialog = await open(); const button = await within(dialog).findByRole('button', { name: 'Converti 12 giorni' }); const before = service.getAbsences.mock.calls.length; fireEvent.click(button);
    expect(await within(dialog).findByText(/Fatto: 12 giorni convertiti in giorni di lavoro \(11 giornate\)/)).toBeInTheDocument(); expect(service.convertImportedDays).toHaveBeenLastCalledWith(true); await waitFor(() => expect(service.getAbsences.mock.calls.length).toBeGreaterThan(before));
    expect(within(dialog).queryByRole('button', { name: /Converti/ })).toBeNull(); expect(within(dialog).getByRole('button', { name: 'Chiudi' })).toBeInTheDocument();
  });
  test('mentre converte, il pulsante è spento e non si può cliccare due volte', async () => {
    let release; service.convertImportedDays.mockImplementation(apply => (apply ? new Promise(resolve => { release = () => resolve({ ...info, applied: true }); }) : Promise.resolve(info))); const dialog = await open(); fireEvent.click(await within(dialog).findByRole('button', { name: 'Converti 12 giorni' }));
    const busy = within(dialog).getByRole('button', { name: 'Converto…' }); expect(busy).toBeDisabled(); expect(within(dialog).getByRole('button', { name: 'Annulla' })).toBeDisabled(); fireEvent.click(busy); expect(service.convertImportedDays.mock.calls.filter(c => c[0] === true)).toHaveLength(1);
    release(); expect(await within(dialog).findByText(/Fatto:/)).toBeInTheDocument();
  });
  test('«Annulla» chiude senza convertire niente', async () => {
    service.convertImportedDays.mockResolvedValue(info); const dialog = await open(); await within(dialog).findByText(/giorni diventano/); fireEvent.click(within(dialog).getByRole('button', { name: 'Annulla' })); expect(screen.queryByRole('dialog', { name: 'Da X a giorni di lavoro' })).toBeNull(); expect(service.convertImportedDays).not.toHaveBeenCalledWith(true);
  });
  test('se non c\'è niente da convertire lo dice e non offre il pulsante', async () => {
    service.convertImportedDays.mockResolvedValue({ applied: false, rows: 0, days: 0, people: [], keptAsHoliday: 2 }); const dialog = await open(); expect(await within(dialog).findByText(/Non c'è niente da convertire/)).toBeInTheDocument(); expect(dialog).toHaveTextContent('2 giorni inseriti a mano restano ferie'); expect(within(dialog).queryByRole('button', { name: /Converti/ })).toBeNull();
  });
  test('un errore del server è mostrato e non si converte niente', async () => {
    service.convertImportedDays.mockRejectedValue(new Error('Non hai il permesso')); const dialog = await open(); expect(await within(dialog).findByRole('alert')).toHaveTextContent('Non hai il permesso'); expect(within(dialog).queryByRole('button', { name: /Converti/ })).toBeNull();
  });
  test('se la conversione fallisce lo dice e si può riprovare; mentre lavora il pulsante è spento', async () => {
    let fail = true; service.convertImportedDays.mockImplementation(async apply => { if (!apply) return info; if (fail) { fail = false; throw new Error('Errore di rete'); } return { ...info, applied: true }; });
    const dialog = await open(); const button = await within(dialog).findByRole('button', { name: 'Converti 12 giorni' }); fireEvent.click(button); expect(await within(dialog).findByRole('alert')).toHaveTextContent('Errore di rete'); expect(within(dialog).getByRole('button', { name: 'Converti 12 giorni' })).toBeEnabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Converti 12 giorni' })); expect(await within(dialog).findByText(/Fatto:/)).toBeInTheDocument();
  });
  test('un 401 avvisa l\'app (sessione scaduta)', async () => {
    const onUnauthorized = jest.fn(); service.convertImportedDays.mockRejectedValue(new Error('401')); render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={onUnauthorized} />); await waitGrid(); useTool('X → L'); await waitFor(() => expect(onUnauthorized).toHaveBeenCalled());
  });
});

describe('Riempi con L: i giorni vuoti del periodo diventano giorni di lavoro', () => {
  const people = [{ memberId: 1, name: 'Anna Rossi', days: 17, cost: 1700 }, { memberId: 2, name: 'Luca Verdi', days: 10, cost: null }];
  const info = { applied: false, rows: 27, cost: 1700, people, withoutCor: ['Luca Verdi'], outsideOrganico: 12 };
  const open = async () => { mount(); await waitGrid(); useTool('Riempi con L'); return screen.findByRole('dialog', { name: 'Riempi i giorni vuoti con L' }); };
  test('il pulsante c\'è solo per chi può modificare tutto', async () => {
    mount(); await waitGrid(); expect(hasTool('Riempi con L')).toBe(true); cleanup(); canEdit = false; mount(); await waitGrid(); expect(hasTool('Riempi con L')).toBe(false);
  });
  test('si apre con l\'anteprima del periodo che si sta guardando, senza scrivere: righe, risorse, costo', async () => {
    service.fillWorkDays.mockResolvedValue(info); const dialog = await open(); await within(dialog).findByText(/giorni diventano L/);
    expect(service.fillWorkDays).toHaveBeenCalledTimes(1); const [from, to, apply] = service.fillWorkDays.mock.calls[0]; const [shownFrom, shownTo] = service.getAbsences.mock.calls.at(-1); expect([from, to]).toEqual([shownFrom, shownTo]); expect(from < to).toBe(true); expect(apply).toBe(false);
    expect(dialog).toHaveTextContent('27 giorni diventano L, per 2 risorse'); expect(dialog.querySelector('p[role="status"]')).toHaveTextContent(/Costo: 1\.700,00/); expect(dialog).toHaveTextContent('Senza COR (nessun costo calcolato): Luca Verdi'); expect(dialog).toHaveTextContent('12 giorni restano vuoti perché la risorsa non era ancora in organico o era già uscita');
    const rows = [...dialog.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('th,td')].map(c => c.textContent)); expect(rows[0].slice(0, 2)).toEqual(['Anna Rossi', '17']); expect(rows[1]).toEqual(['Luca Verdi', '10', 'n.d.']);
  });
  test('la data del periodo è scritta in italiano (gg/mm/aaaa)', async () => {
    service.fillWorkDays.mockResolvedValue(info); const dialog = await open(); expect(dialog).toHaveTextContent(/Periodo: \d{2}\/\d{2}\/\d{4} → \d{2}\/\d{2}\/\d{4}/);
  });
  test('«Inserisci» applica con la stessa data, ricarica il calendario e dice il risultato', async () => {
    service.fillWorkDays.mockResolvedValueOnce(info).mockResolvedValueOnce({ ...info, applied: true }); const dialog = await open(); const button = await within(dialog).findByRole('button', { name: 'Inserisci 27 giorni L' }); const before = service.getAbsences.mock.calls.length; fireEvent.click(button);
    expect(await within(dialog).findByText(/Fatto: 27 giorni segnati come L/)).toBeInTheDocument(); expect(service.fillWorkDays.mock.calls[1].slice(0, 2)).toEqual(service.fillWorkDays.mock.calls[0].slice(0, 2)); expect(service.fillWorkDays.mock.calls[1][2]).toBe(true);
    await waitFor(() => expect(service.getAbsences.mock.calls.length).toBeGreaterThan(before)); expect(within(dialog).queryByRole('button', { name: /Inserisci/ })).toBeNull();
  });
  test('«Annulla» chiude senza scrivere', async () => {
    service.fillWorkDays.mockResolvedValue(info); const dialog = await open(); await within(dialog).findByText(/giorni diventano L/); fireEvent.click(within(dialog).getByRole('button', { name: 'Annulla' })); expect(screen.queryByRole('dialog', { name: 'Riempi i giorni vuoti con L' })).toBeNull(); expect(service.fillWorkDays.mock.calls.some(c => c[2] === true)).toBe(false);
  });
  test('senza giorni vuoti lo dice e non offre il pulsante', async () => {
    service.fillWorkDays.mockResolvedValue({ applied: false, rows: 0, cost: 0, people: [], withoutCor: [], outsideOrganico: 0 }); const dialog = await open(); expect(await within(dialog).findByText(/Non c'è niente da riempire/)).toBeInTheDocument(); expect(within(dialog).queryByRole('button', { name: /Inserisci/ })).toBeNull();
  });
  test('un errore è mostrato e non si scrive niente; un errore in scrittura lascia riprovare', async () => {
    service.fillWorkDays.mockRejectedValueOnce(new Error('Non hai il permesso')); let dialog = await open(); expect(await within(dialog).findByRole('alert')).toHaveTextContent('Non hai il permesso'); expect(within(dialog).queryByRole('button', { name: /Inserisci/ })).toBeNull(); cleanup();
    let fail = true; service.fillWorkDays.mockImplementation(async (a, b, apply) => { if (!apply) return info; if (fail) { fail = false; throw new Error('Errore di rete'); } return { ...info, applied: true }; });
    dialog = await open(); fireEvent.click(await within(dialog).findByRole('button', { name: 'Inserisci 27 giorni L' })); expect(await within(dialog).findByRole('alert')).toHaveTextContent('Errore di rete'); fireEvent.click(within(dialog).getByRole('button', { name: 'Inserisci 27 giorni L' })); expect(await within(dialog).findByText(/Fatto:/)).toBeInTheDocument();
  });
  test('mentre scrive il pulsante è spento: un solo inserimento anche con due clic', async () => {
    let release; service.fillWorkDays.mockImplementation((a, b, apply) => (apply ? new Promise(resolve => { release = () => resolve({ ...info, applied: true }); }) : Promise.resolve(info))); const dialog = await open(); fireEvent.click(await within(dialog).findByRole('button', { name: 'Inserisci 27 giorni L' }));
    const busy = within(dialog).getByRole('button', { name: 'Inserisco…' }); expect(busy).toBeDisabled(); expect(within(dialog).getByRole('button', { name: 'Annulla' })).toBeDisabled(); fireEvent.click(busy); expect(service.fillWorkDays.mock.calls.filter(c => c[2] === true)).toHaveLength(1); release(); expect(await within(dialog).findByText(/Fatto:/)).toBeInTheDocument();
  });
  test('un 401 avvisa l\'app', async () => {
    const onUnauthorized = jest.fn(); service.fillWorkDays.mockRejectedValue(new Error('401')); render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={onUnauthorized} />); await waitGrid(); useTool('Riempi con L'); await waitFor(() => expect(onUnauthorized).toHaveBeenCalled());
  });
});

describe('Data Ingresso ricavata dal primo giorno di lavoro: la tabella Risorse si aggiorna da sola', () => {
  test('un clic che scrive una Data Ingresso (entryDatesSet > 0) fa ricaricare le risorse', async () => {
    service.setAbsenceDay.mockResolvedValue({ saved: true, entryDatesSet: 1 }); mount(); await waitGrid(); fireEvent.click(within(screen.getByLabelText('Legenda e pennello')).getByRole('button', { name: 'L Lavoro' })); fireEvent.click(cellOf('Anna Rossi', weekday));
    await waitFor(() => expect(onMembersChanged).toHaveBeenCalledTimes(1));
  });
  test('un clic che non scrive nessuna data (entryDatesSet = 0, o assente) non ricarica le risorse', async () => {
    service.setAbsenceDay.mockResolvedValue({ saved: true, entryDatesSet: 0 }); mount(); await waitGrid(); fireEvent.click(cellOf('Anna Rossi', weekday)); await waitFor(() => expect(service.setAbsenceDay).toHaveBeenCalled()); await waitFor(() => expect(service.getAbsences.mock.calls.length).toBeGreaterThan(1));
    expect(onMembersChanged).not.toHaveBeenCalled();
  });
  test('un periodo inserito (Inserisci un periodo) che scrive una data fa ricaricare le risorse', async () => {
    service.setAbsenceRange.mockResolvedValue({ set: 3, removed: 0, skippedNonWorking: 0, keptExisting: 0, entryDatesSet: 2 }); mount(); await waitGrid(); useTool('Inserisci un periodo'); const dialog = await screen.findByRole('dialog'); fireEvent.click(within(dialog).getByRole('button', { name: /^(Inserisci|Applica|Salva)/ }));
    await waitFor(() => expect(service.setAbsenceRange).toHaveBeenCalled()); await waitFor(() => expect(onMembersChanged).toHaveBeenCalledTimes(1));
  });
  test('«X → L» confermata, se il server ha scritto delle date, fa ricaricare le risorse', async () => {
    const people = [{ memberId: 1, name: 'Anna Rossi', x: 2, m: 0, p: 0, days: 2 }]; service.convertImportedDays.mockResolvedValueOnce({ applied: false, rows: 2, days: 2, people, keptAsHoliday: 0 }).mockResolvedValueOnce({ applied: true, rows: 2, days: 2, people, keptAsHoliday: 0, entryDatesSet: 1 });
    mount(); await waitGrid(); useTool('X → L'); const dialog = await screen.findByRole('dialog', { name: 'Da X a giorni di lavoro' }); fireEvent.click(await within(dialog).findByRole('button', { name: 'Converti 2 giorni' })); await within(dialog).findByText(/Fatto:/);
    expect(onMembersChanged).toHaveBeenCalledTimes(1);
  });
  test('«X → L» che non scrive date non ricarica le risorse; l\'anteprima non le ricarica mai', async () => {
    const people = [{ memberId: 1, name: 'Anna Rossi', x: 2, m: 0, p: 0, days: 2 }]; service.convertImportedDays.mockResolvedValueOnce({ applied: false, rows: 2, days: 2, people, keptAsHoliday: 0 }).mockResolvedValueOnce({ applied: true, rows: 2, days: 2, people, keptAsHoliday: 0, entryDatesSet: 0 });
    mount(); await waitGrid(); useTool('X → L'); const dialog = await screen.findByRole('dialog', { name: 'Da X a giorni di lavoro' }); await within(dialog).findByRole('button', { name: 'Converti 2 giorni' }); expect(onMembersChanged).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Converti 2 giorni' })); await within(dialog).findByText(/Fatto:/); expect(onMembersChanged).not.toHaveBeenCalled();
  });
  test('«Riempi con L» non ricarica le risorse: le sue L non fissano nessuna data', async () => {
    service.fillWorkDays.mockResolvedValueOnce({ applied: false, rows: 5, cost: 500, people: [{ memberId: 1, name: 'Anna Rossi', days: 5, cost: 500 }], withoutCor: [], outsideOrganico: 0 }).mockResolvedValueOnce({ applied: true, rows: 5, cost: 500, people: [], withoutCor: [], outsideOrganico: 0, entryDatesSet: 9 });
    mount(); await waitGrid(); useTool('Riempi con L'); const dialog = await screen.findByRole('dialog', { name: 'Riempi i giorni vuoti con L' }); fireEvent.click(await within(dialog).findByRole('button', { name: 'Inserisci 5 giorni L' })); await within(dialog).findByText(/Fatto:/);
    expect(onMembersChanged).not.toHaveBeenCalled();
  });
  test('senza il collegamento (pannello usato da solo) non succede niente di strano', async () => {
    service.setAbsenceDay.mockResolvedValue({ saved: true, entryDatesSet: 1 }); render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={jest.fn()} />); await waitGrid(); fireEvent.click(cellOf('Anna Rossi', weekday)); await waitFor(() => expect(service.setAbsenceDay).toHaveBeenCalled());
  });
});

// ============ ridisegno: ricerca, riquadri, «Oggi», mesi e gruppi comprimibili ============
describe('ricerca per nome', () => {
  const box = () => screen.getByRole('searchbox', { name: 'Cerca una risorsa' });
  const rowNames = () => [...monthSections()[0].querySelectorAll('tbody tr:not(.abs-group):not(.abs-group-total) th.abs-name')].map(h => h.childNodes[0].textContent);
  test('c\'è un campo di ricerca, vuoto all\'inizio, e non c\'è il pulsante per cancellare', async () => { mount(); await waitGrid(); expect(box()).toHaveValue(''); expect(screen.queryByRole('button', { name: 'Cancella la ricerca' })).toBeNull(); });
  test('scrivendo un nome restano solo le risorse che corrispondono, senza badare a maiuscole o all\'ordine delle parole', async () => {
    mount(); await waitGrid(); expect(rowNames()).toEqual(['Anna Rossi', 'Luca Verdi']); fireEvent.change(box(), { target: { value: 'ROSSI anna' } }); expect(rowNames()).toEqual(['Anna Rossi']); fireEvent.change(box(), { target: { value: 'verd' } }); expect(rowNames()).toEqual(['Luca Verdi']);
  });
  test('dice cosa sta mostrando e permette di tornare a tutte', async () => {
    mount(); await waitGrid(); fireEvent.change(box(), { target: { value: 'rossi' } }); const note = screen.getByText(/Ricerca «rossi»: 1 risorsa\./); expect(note).toBeInTheDocument(); fireEvent.click(within(note.closest('p')).getByRole('button', { name: 'Mostra tutte' })); expect(box()).toHaveValue(''); expect(rowNames()).toEqual(['Anna Rossi', 'Luca Verdi']);
  });
  test('un nome che non c\'è lo dice chiaramente', async () => { mount(); await waitGrid(); fireEvent.change(box(), { target: { value: 'zzzz' } }); expect(screen.getByText('Nessuna risorsa corrisponde a «zzzz».')).toBeInTheDocument(); expect(rowNames()).toEqual([]); });
  test('la «×» cancella la ricerca', async () => { mount(); await waitGrid(); fireEvent.change(box(), { target: { value: 'rossi' } }); fireEvent.click(screen.getByRole('button', { name: 'Cancella la ricerca' })); expect(box()).toHaveValue(''); expect(rowNames()).toHaveLength(2); });
  test('i riquadri, il costo e «Oggi» seguono la ricerca: contano solo chi si vede', async () => {
    costs = { rows: [{ memberId: 1, month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`, days: 7.5, cost: 4500 }, { memberId: 2, month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`, days: 4, cost: 2000 }] }; mount(); await waitGrid();
    const people = () => document.querySelector('[data-kpi="people"] .abs-kpi-value').textContent; expect(people()).toBe('2'); fireEvent.change(box(), { target: { value: 'rossi' } }); expect(people()).toBe('1'); expect(within(screen.getByRole('region', { name: /Totale del mese/ })).getByLabelText(/Costo totale/)).toHaveTextContent('4.500,00');
  });
  test('cercando, i gruppi chiusi si aprono: un risultato non resta nascosto', async () => {
    mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: /^Collaudo: nascondi/ })); expect(rowNames()).toEqual(['Luca Verdi']); fireEvent.change(box(), { target: { value: 'rossi' } }); expect(rowNames()).toEqual(['Anna Rossi']);
  });
  test('la ricerca c\'è anche per chi non è amministratore', async () => { canEdit = false; me = { memberId: 1, name: 'Anna Rossi', status: 'ok' }; mount(); await waitGrid(); expect(box()).toBeInTheDocument(); });
});

describe('riquadri riassuntivi', () => {
  const card = id => document.querySelector(`[data-kpi="${id}"]`);
  test('quattro riquadri con etichetta, numero e spiegazione', async () => {
    cells = { 1: { [weekday]: 'X' } }; mount(); await waitGrid(); const region = screen.getByRole('region', { name: 'Numeri del periodo' }); expect(within(region).getAllByText(/./, { selector: '.abs-kpi-label' }).map(e => e.textContent)).toEqual(['Risorse', 'Giorni di assenza', 'Giorni disponibili', 'Giorni di lavoro']);
    expect(card('people').querySelector('.abs-kpi-value')).toHaveTextContent('2'); expect(card('absence').querySelector('.abs-kpi-value')).toHaveTextContent('1'); expect(card('available').querySelector('.abs-kpi-value')).toHaveTextContent('39'); expect(card('available')).toHaveTextContent('su 20 giorni lavorativi'); expect(card('worked').querySelector('.abs-kpi-value')).toHaveTextContent('0');
  });
  test('con più mesi si sommano', async () => { mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(monthSections()).toHaveLength(3)); expect(card('available')).toHaveTextContent('su 60 giorni lavorativi'); expect(card('people').querySelector('.abs-kpi-value')).toHaveTextContent('2'); });
  test('non mostrano costi: solo giorni (i costi restano nel riquadro dedicato agli amministratori)', async () => { costs = { rows: [{ memberId: 1, month: '2026-01', days: 1, cost: 999 }] }; mount(); await waitGrid(); expect(screen.getByRole('region', { name: 'Numeri del periodo' }).textContent).not.toMatch(/€|999/); });
  test('li vede anche chi non può modificare, e non portano nessun costo', async () => { canEdit = false; costs = null; mount(); await waitGrid(); expect(screen.getByRole('region', { name: 'Numeri del periodo' }).textContent).not.toMatch(/€/); });
});

describe('«Oggi»', () => {
  const today = () => screen.getByRole('region', { name: 'Oggi' });
  // «Oggi» dipende dal giorno in cui si prova: si costruisce un mese in cui oggi e' per forza un giorno lavorativo, oppure no, a seconda del caso
  const y = now.getFullYear(); const m = now.getMonth() + 1; const dd = now.getDate();
  const monthWith = (patch, rows) => { const base = monthFor(y, m); return { ...base, days: base.days.map(d => (d.day === dd ? { ...d, ...patch } : d)), rows: rows || base.rows }; };
  const serve = month => service.getAbsences.mockImplementation(async (from, to) => ({ from, to, contract: 'C', kinds, months: [month], customHolidays: [], canEdit, me }));
  const person = (id, name, cell) => ({ memberId: id, name, ambito: 'PM', cells: cell ? { [dd]: cell } : {}, totals: { ferie: 0, recuperi: 0, patrono: 0, assenze: 0, workingDays: 20, available: 20, worked: 0 } });
  test('un giorno lavorativo: assenti, al lavoro e senza indicazione, con i nomi', async () => {
    serve(monthWith({ weekend: false, holiday: null }, [person(1, 'Anna Rossi', 'X'), person(2, 'Luca Verdi', 'L'), person(3, 'Sara Gallo', null)])); mount(); await waitGrid(); await waitFor(() => expect(today().querySelector('.abs-today-col')).not.toBeNull());
    const cols = [...today().querySelectorAll('.abs-today-col')]; expect(cols.map(c => c.querySelector('h4').textContent.replace(/\d+$/, '').trim())).toEqual(['Assenti', 'Al lavoro', 'Senza indicazione']);
    expect(within(cols[0]).getByText('Anna Rossi')).toBeInTheDocument(); expect(cols[0]).toHaveTextContent('Giorno intero'); expect(within(cols[1]).getByText('Luca Verdi')).toBeInTheDocument(); expect(within(cols[2]).getByText('Sara Gallo')).toBeInTheDocument(); expect(cols.map(c => c.querySelector('.abs-today-count').textContent)).toEqual(['1', '1', '1']);
  });
  test('senza assenti o senza lavoro lo dice, senza lasciare una colonna muta', async () => {
    serve(monthWith({ weekend: false, holiday: null }, [person(1, 'Anna Rossi', null)])); mount(); await waitGrid(); const cols = await waitFor(() => { const c = [...today().querySelectorAll('.abs-today-col')]; expect(c).toHaveLength(3); return c; });
    expect(cols[0]).toHaveTextContent('Nessuno è assente.'); expect(cols[1]).toHaveTextContent('Nessun giorno di lavoro segnato.');
  });
  test('ogni nome ha il suo tipo: la sigla colorata e, per chi legge a voce, il nome del tipo; passando il mouse si legge «nome: tipo»', async () => {
    serve(monthWith({ weekend: false, holiday: null }, [person(1, 'Anna Rossi', 'RF'), person(2, 'Luca Verdi', 'L')])); mount(); await waitGrid(); await waitFor(() => expect(today().querySelector('.abs-today-chip')).not.toBeNull());
    const chips = [...today().querySelectorAll('.abs-today-chip')]; expect(chips.map(c => c.getAttribute('title'))).toEqual(['Anna Rossi: Recupero ferie', 'Luca Verdi: Lavoro']); expect(chips[0].querySelector('i')).toHaveTextContent('RF'); expect(chips[0].querySelector('i')).toHaveAttribute('aria-hidden', 'true'); expect(chips[0].querySelector('.abs-sr')).toHaveTextContent(': Recupero ferie');
  });
  test('un sabato o una domenica: giorno non lavorativo, nessun elenco', async () => {
    serve(monthWith({ weekend: true, holiday: null }, [person(1, 'Anna Rossi', 'X')])); mount(); await waitGrid(); await waitFor(() => expect(today()).toHaveTextContent('Nessuno è atteso al lavoro')); expect(today()).toHaveTextContent('fine settimana'); expect(today().querySelector('.abs-today-col')).toBeNull();
  });
  test('una festivita\' dice quale', async () => { serve(monthWith({ weekend: false, holiday: 'Festa del test' }, [person(1, 'Anna Rossi', 'X')])); mount(); await waitGrid(); await waitFor(() => expect(today()).toHaveTextContent('Festività: Festa del test.')); expect(today().querySelector('.abs-today-col')).toBeNull(); });
  test('oggi non e\' nel periodo guardato: lo dice e offre «Vai al mese corrente»', async () => {
    mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Periodo precedente' })); await waitFor(() => expect(today()).toHaveTextContent('Oggi non è nel periodo che stai guardando.'));
    fireEvent.click(within(today()).getByRole('button', { name: 'Vai al mese corrente' })); await waitFor(() => expect(today()).not.toHaveTextContent('Oggi non è nel periodo'));
  });
  test('segue la ricerca: cercando un\'altra persona non compare chi non si vede', async () => {
    serve(monthWith({ weekend: false, holiday: null }, [person(1, 'Anna Rossi', 'X'), person(2, 'Luca Verdi', 'X')])); mount(); await waitGrid(); await waitFor(() => expect(today()).toHaveTextContent('Anna Rossi'));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Cerca una risorsa' }), { target: { value: 'verdi' } }); expect(today()).not.toHaveTextContent('Anna Rossi'); expect(today()).toHaveTextContent('Luca Verdi');
  });
  test('segue gli ambiti scelti', async () => {
    const rows = [{ ...person(1, 'Anna Rossi', 'X'), ambito: 'PM' }, { ...person(2, 'Luca Verdi', 'X'), ambito: 'SDA' }]; serve(monthWith({ weekend: false, holiday: null }, rows)); mount(); await waitGrid(); await waitFor(() => expect(today()).toHaveTextContent('Luca Verdi'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Ambiti' })).getByRole('button', { name: /^Filtra ambiti:/ })); const dialog = screen.getByRole('dialog', { name: 'Seleziona valori filtro' }); fireEvent.click(within(dialog).getByLabelText('PM')); fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(today()).toHaveTextContent('Anna Rossi'); expect(today()).not.toHaveTextContent('Luca Verdi');
  });
  test('con più di dieci nomi mostra i primi e «Mostra tutti»', async () => {
    serve(monthWith({ weekend: false, holiday: null }, Array.from({ length: 13 }, (_, i) => person(100 + i, `Persona ${String(i + 1).padStart(2, '0')}`, 'X')))); mount(); await waitGrid();
    const col = await waitFor(() => { const c = today().querySelector('.abs-today-col.is-absent'); expect(c).toBeTruthy(); return c; }); expect(col.querySelectorAll('.abs-today-chip')).toHaveLength(10);
    fireEvent.click(within(col).getByRole('button', { name: 'Mostra tutti (13)' })); expect(col.querySelectorAll('.abs-today-chip')).toHaveLength(13); fireEvent.click(within(col).getByRole('button', { name: 'Mostra meno' })); expect(col.querySelectorAll('.abs-today-chip')).toHaveLength(10);
  });
  test('la colonna di oggi e\' evidenziata nella griglia', async () => { serve(monthWith({ weekend: false, holiday: null }, [person(1, 'Anna Rossi', null)])); mount(); await waitGrid(); const section = monthSections()[0]; expect(section.querySelectorAll('thead th.is-today')).toHaveLength(1); expect(section.querySelectorAll('tbody td.is-todaycol').length).toBeGreaterThan(0); });
});

describe('mesi e gruppi comprimibili', () => {
  test('il titolo del mese è un pulsante: chiude la griglia e la riapre', async () => {
    mount(); await waitGrid(); const section = monthSections()[0]; const toggle = within(section).getByRole('button', { name: new RegExp(MONTH_NAME) }); expect(toggle).toHaveAttribute('aria-expanded', 'true'); expect(section.querySelector('table')).not.toBeNull();
    fireEvent.click(toggle); expect(toggle).toHaveAttribute('aria-expanded', 'false'); expect(section.querySelector('table')).toBeNull(); expect(toggle).toHaveAttribute('aria-controls', `${section.id}-body`); fireEvent.click(toggle); expect(section.querySelector('table')).not.toBeNull();
  });
  test('un mese chiuso non perde il titolo: dice ancora quanti giorni lavorativi e quante risorse', async () => { mount(); await waitGrid(); const section = monthSections()[0]; fireEvent.click(within(section).getByRole('button', { name: new RegExp(MONTH_NAME) })); expect(section).toHaveTextContent('20 giorni lavorativi · 2 risorse'); });
  test('con più mesi c\'è «Chiudi tutti i mesi» e poi «Apri tutti i mesi»; chiudendo uno solo il testo non cambia', async () => {
    mount(); await waitGrid(); expect(screen.queryByRole('button', { name: /tutti i mesi/ })).toBeNull(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(monthSections()).toHaveLength(3));
    fireEvent.click(monthSections()[0].querySelector('.abs-month-toggle')); expect(screen.getByRole('button', { name: 'Chiudi tutti i mesi' })).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: 'Chiudi tutti i mesi' })); expect(monthSections().every(s => s.querySelector('table') === null)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Apri tutti i mesi' })); expect(monthSections().every(s => s.querySelector('table') !== null)).toBe(true);
  });
  test('il riepilogo del periodo resta visibile anche con tutti i mesi chiusi', async () => { mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(monthSections()).toHaveLength(3)); fireEvent.click(screen.getByRole('button', { name: 'Chiudi tutti i mesi' })); expect(screen.getByRole('region', { name: 'Riepilogo del periodo' })).toBeInTheDocument(); });
  test('il titolo di un ambito chiude e riapre le sue risorse, e dice quante sono', async () => {
    mount(); await waitGrid(); const names = () => [...monthSections()[0].querySelectorAll('tbody tr:not(.abs-group):not(.abs-group-total) th.abs-name')].map(h => h.childNodes[0].textContent); expect(names()).toEqual(['Anna Rossi', 'Luca Verdi']);
    const toggle = screen.getByRole('button', { name: 'Collaudo: nascondi le 1 risorsa' }); expect(toggle).toHaveAttribute('aria-expanded', 'true'); expect(toggle.closest('th')).toHaveTextContent('1 risorsa'); fireEvent.click(toggle); expect(names()).toEqual(['Luca Verdi']); expect(screen.getByRole('button', { name: 'Collaudo: mostra le 1 risorsa' })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Collaudo: mostra le 1 risorsa' })); expect(names()).toEqual(['Anna Rossi', 'Luca Verdi']);
  });
  test('chiudere un ambito in un mese non lo chiude negli altri', async () => {
    mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(monthSections()).toHaveLength(3)); const inSection = i => [...monthSections()[i].querySelectorAll('tbody th.abs-name:not([colspan])')].map(h => h.textContent.replace('tu', ''));
    fireEvent.click(within(monthSections()[1]).getByRole('button', { name: /^Collaudo: nascondi/ })); expect(inSection(1).some(n => n.startsWith('Anna'))).toBe(false); expect(inSection(0).some(n => n.startsWith('Anna'))).toBe(true); expect(inSection(2).some(n => n.startsWith('Anna'))).toBe(true);
  });
  test('un gruppo chiuso mantiene il titolo con lo stesso colspan delle righe', async () => { mount(); await waitGrid(); const section = monthSections()[0]; const full = Number(section.querySelector('tr.abs-group th').getAttribute('colspan')); fireEvent.click(screen.getByRole('button', { name: /^Collaudo: nascondi/ })); expect(Number(section.querySelector('tr.abs-group th').getAttribute('colspan'))).toBe(full); });
});

describe('totale di un ambito', () => {
  const makeRows = () => [{ memberId: 1, name: 'Anna Rossi', ambito: 'PM', cells: {}, totals: { ferie: 1, recuperi: 0.5, patrono: 0, assenze: 1.5, workingDays: 20, available: 18.5, worked: 4 } }, { memberId: 2, name: 'Luca Verdi', ambito: 'PM', cells: {}, totals: { ferie: 2.5, recuperi: 0, patrono: 1, assenze: 3.5, workingDays: 20, available: 16.5, worked: 3.5 } }, { memberId: 3, name: 'Sara Gallo', ambito: 'SDA', cells: {}, totals: { ferie: 0, recuperi: 0, patrono: 0, assenze: 0, workingDays: 20, available: 20, worked: 0 } }];
  const withRows = rows => service.getAbsences.mockImplementation(async (from, to) => ({ from, to, contract: 'C', kinds, months: [{ ...monthFor(now.getFullYear(), now.getMonth() + 1), rows }], customHolidays: [], canEdit, me }));
  test('un ambito con più di una risorsa ha la riga «Totale» con la somma delle colonne', async () => {
    withRows(makeRows()); mount(); await waitGrid(); const row = monthSections()[0].querySelector('tr.abs-group-total'); expect(row).not.toBeNull(); expect(row.querySelector('th')).toHaveTextContent('Totale PM'); const cells = [...row.querySelectorAll('td.abs-t')].map(c => c.textContent); expect(cells.slice(0, 5)).toEqual(['3,5', '0,5', '1', '35', '7,5']);
  });
  test('un ambito con una sola risorsa non ha un totale inutile', async () => { withRows(makeRows()); mount(); await waitGrid(); const totals = [...monthSections()[0].querySelectorAll('tr.abs-group-total th')].map(t => t.textContent); expect(totals).toEqual(['Totale PM']); });
  test('il totale ha lo stesso numero di celle delle righe dei dati (e la colonna del costo, se c\'è)', async () => {
    costs = { rows: [] }; withRows(makeRows()); mount(); await waitGrid(); const section = monthSections()[0]; const data = section.querySelector('tbody tr:not(.abs-group):not(.abs-group-total)'); const total = section.querySelector('tr.abs-group-total'); const span = el => [...el.children].reduce((n, c) => n + (Number(c.getAttribute('colspan')) || 1), 0); expect(span(total)).toBe(span(data));
  });
  test('chiudendo l\'ambito sparisce anche il suo totale', async () => { withRows(makeRows()); mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: /^PM: nascondi/ })); expect(monthSections()[0].querySelector('tr.abs-group-total')).toBeNull(); });
});
