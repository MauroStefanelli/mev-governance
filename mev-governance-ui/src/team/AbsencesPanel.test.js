import React from 'react';
import { render, screen, fireEvent, within, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom';
import AbsencesPanel from './AbsencesPanel';
import * as service from '../services/mevService';

jest.mock('../services/mevService', () => ({ getAbsences: jest.fn(), setAbsenceDay: jest.fn(), setAbsenceRange: jest.fn(), addTeamHoliday: jest.fn(), deleteTeamHoliday: jest.fn(), downloadAbsencesExcel: jest.fn(), previewAbsenceImport: jest.fn(), applyAbsenceImport: jest.fn() }));
jest.mock('./absencePdf', () => ({ downloadAbsencesPdf: jest.fn(async () => ({})) }));
import { downloadAbsencesPdf } from './absencePdf';

const kinds = [{ code: 'X', label: 'Giorno intero', weight: 1, group: 'ferie', color: '92D050' }, { code: 'M', label: 'Mattina', weight: 0.5, group: 'ferie', color: 'FFE699' }, { code: 'P', label: 'Pomeriggio', weight: 0.5, group: 'ferie', color: '9DC3E6' }, { code: 'RP', label: 'Recupero PIP', weight: 1, group: 'recupero', color: 'C9A0DC' }, { code: 'RF', label: 'Recupero ferie', weight: 1, group: 'recupero', color: 'F4B183' }, { code: 'SP', label: 'Santo Patrono', weight: 1, group: 'patrono', color: 'FF99CC' }];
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
  cells = {}; canEdit = true; custom = []; me = { memberId: null, name: null, status: 'no-match' }; costs = undefined;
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
const mount = () => render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={jest.fn()} />);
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
  const row = cellOf('Anna Rossi', weekday).closest('tr'); expect(within(row).getAllByRole('cell').slice(-5).map(c => c.textContent)).toEqual(['0,5', '–', '–', '0,5', '19,5']);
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
  expect(screen.queryByRole('button', { name: /Inserisci un periodo/ })).toBeNull(); expect(screen.queryByRole('button', { name: /Importa dal file Ferie/ })).toBeNull(); expect(screen.queryByRole('button', { name: /^Anna Rossi, \d+ / })).toBeNull();
  expect(screen.getByText(new RegExp(`Anna Rossi, ${weekday} .*Giorno intero`))).toBeInTheDocument(); expect(screen.getByRole('button', { name: /⬇ Excel/ })).toBeEnabled(); expect(screen.getByRole('button', { name: /⬇ PDF/ })).toBeEnabled(); expect(screen.queryByText('Gomma')).toBeNull();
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
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: /Inserisci un periodo/ })); const dialog = screen.getByRole('dialog', { name: 'Inserisci un periodo' });
  fireEvent.change(within(dialog).getByLabelText('Risorsa'), { target: { value: '2' } }); fireEvent.change(within(dialog).getByLabelText('Dal'), { target: { value: '2026-08-03' } }); fireEvent.change(within(dialog).getByLabelText('Al'), { target: { value: '2026-08-14' } });
  fireEvent.change(within(dialog).getByLabelText('Tipo'), { target: { value: 'X' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Inserisci' }));
  await waitFor(() => expect(service.setAbsenceRange).toHaveBeenCalledWith(2, '2026-08-03', '2026-08-14', 'X', false));
  expect(await within(dialog).findByText(/5 giorni inseriti/)).toHaveTextContent('1 già presenti lasciati come erano'); expect(dialog).toHaveTextContent('2 saltati (fine settimana o festività)');
});
test('nel periodo, «Sostituisci» e «Togli» arrivano al server nel modo giusto, e una fine prima dell’inizio blocca il tasto', async () => {
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: /Inserisci un periodo/ })); const dialog = screen.getByRole('dialog');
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
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: /⬇ Excel/ })); await waitFor(() => expect(service.downloadAbsencesExcel).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-01$/), expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)));
  expect(await screen.findByText('Excel scaricato.')).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: /⬇ PDF/ })); await waitFor(() => expect(downloadAbsencesPdf).toHaveBeenCalledTimes(1));
  expect(downloadAbsencesPdf.mock.calls[0][0].contract).toBe('4490015980'); expect(downloadAbsencesPdf.mock.calls[0][0].months).toHaveLength(1); expect(await screen.findByText('PDF scaricato.')).toBeInTheDocument();
});
test('un errore di esportazione è mostrato e i pulsanti tornano attivi', async () => {
  service.downloadAbsencesExcel.mockRejectedValueOnce(new Error('Esportazione non riuscita (500)')); mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: /⬇ Excel/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Esportazione non riuscita'); await waitFor(() => expect(screen.getByRole('button', { name: /⬇ Excel/ })).toBeEnabled());
});
test('un 401 avvisa l’app (sessione scaduta) invece di mostrare un errore', async () => {
  const unauthorized = jest.fn(); service.getAbsences.mockRejectedValueOnce(new Error('401')); render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={unauthorized} />); await waitFor(() => expect(unauthorized).toHaveBeenCalled()); expect(screen.queryByRole('alert')).toBeNull();
});
test('un errore di caricamento è mostrato con il motivo del server', async () => {
  service.getAbsences.mockRejectedValueOnce(new Error('Il periodo può avere al massimo 24 mesi.')); mount(); expect(await screen.findByRole('alert')).toHaveTextContent('al massimo 24 mesi');
});
test('ogni cella ha un nome accessibile con persona, giorno e tipo, e i totali hanno intestazioni', async () => {
  cells = { 1: { [weekday]: 'RP' } }; mount(); await waitGrid(); expect(cellOf('Anna Rossi', weekday)).toHaveAccessibleName(new RegExp(`Anna Rossi, ${weekday} .*Recupero PIP`));
  ['Ferie e perm.', 'Recuperi', 'Patrono', 'Totale', 'Disponibili'].forEach(label => expect(screen.getAllByRole('columnheader', { name: label }).length).toBeGreaterThan(0));
});
test('cambiando contratto (ambiente) la griglia si ricarica', async () => {
  const { rerender } = mount(); await waitGrid(); const before = service.getAbsences.mock.calls.length; rerender(<AbsencesPanel ambienteId={2} members={members} onUnauthorized={jest.fn()} />); await waitFor(() => expect(service.getAbsences.mock.calls.length).toBeGreaterThan(before));
});

test('un 401 durante un salvataggio o un export avvisa l’app, senza mostrare un errore', async () => {
  const unauthorized = jest.fn(); service.setAbsenceDay.mockRejectedValueOnce(new Error('401')); render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={unauthorized} />); await waitGrid();
  fireEvent.click(cellOf('Anna Rossi', weekday)); await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(1)); expect(screen.queryByRole('alert')).toBeNull();
  service.downloadAbsencesExcel.mockRejectedValueOnce(new Error('401')); fireEvent.click(screen.getByRole('button', { name: /⬇ Excel/ })); await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(2)); expect(screen.queryByRole('alert')).toBeNull();
});
test('l’Excel è del periodo MOSTRATO: dal primo giorno del primo mese all’ultimo dell’ultimo', async () => {
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Trimestre' })); await waitFor(() => expect(monthSections()).toHaveLength(3));
  fireEvent.click(screen.getByRole('button', { name: /⬇ Excel/ })); await waitFor(() => expect(service.downloadAbsencesExcel).toHaveBeenCalled());
  const [from, to] = service.downloadAbsencesExcel.mock.calls[0]; const shown = service.getAbsences.mock.calls.at(-1); expect([from, to]).toEqual(shown); expect(from).toMatch(/-01$/); expect(Number(to.slice(8))).toBeGreaterThanOrEqual(28);
  expect((Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7))) - (Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7))) + 1).toBe(3);
});
test('il PDF è costruito con i dati del periodo mostrato, non con un altro', async () => {
  mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: 'Semestre' })); await waitFor(() => expect(monthSections()).toHaveLength(6)); fireEvent.click(screen.getByRole('button', { name: /⬇ PDF/ }));
  await waitFor(() => expect(downloadAbsencesPdf).toHaveBeenCalled()); expect(downloadAbsencesPdf.mock.calls[0][0].months).toHaveLength(6); expect(downloadAbsencesPdf.mock.calls[0][0].from).toBe(service.getAbsences.mock.calls.at(-1)[0]);
});
test('mentre prepara un export i due tasti sono spenti, così non se ne avviano due insieme', async () => {
  let release; service.downloadAbsencesExcel.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: /⬇ Excel/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: /Preparo…/ })).toBeDisabled()); expect(screen.getByRole('button', { name: /⬇ PDF/ })).toBeDisabled(); release(); await waitFor(() => expect(screen.getByRole('button', { name: /⬇ PDF/ })).toBeEnabled());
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
    expect(within(screen.getByLabelText('Legenda e pennello')).getByRole('button', { name: /Gomma/ })).toBeInTheDocument(); expect(screen.getByRole('button', { name: /Inserisci un periodo/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Importa dal file Ferie/ })).toBeNull();
  });
  test('«Inserisci un periodo» mi propone soltanto me stessa', async () => {
    canEdit = false; me = { memberId: 1, name: 'Anna Rossi', status: 'ok' }; mount(); await waitGrid(); fireEvent.click(screen.getByRole('button', { name: /Inserisci un periodo/ }));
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
    expect(screen.queryByRole('button', { name: /^(Anna Rossi|Luca Verdi), \d+ / })).toBeNull(); expect(screen.queryByRole('button', { name: /Inserisci un periodo/ })).toBeNull(); expect(within(screen.getByLabelText('Legenda e pennello')).queryByRole('button', { name: /Gomma/ })).toBeNull();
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
    canEdit = false; me = { memberId: 2, name: 'Luca Verdi', status: 'ok' }; mount(); await waitGrid(); const all = screen.getAllByRole('row').map(r => r.textContent.slice(0, 22));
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
    expect(within(summary).getAllByRole('rowheader').map(h => h.textContent)).toEqual(['Anna Rossi', 'Luca Verdi']);
  });
});

describe('colonna «Costo (gg × COR)» in fondo alla riga, solo per Admin e SuperAdmin', () => {
  const openMonth = async (period = { year: 2026, month: 3 }) => { render(<AbsencesPanel ambienteId={1} members={members} onUnauthorized={() => {}} />); await screen.findByRole('region', { name: /Marzo 2026|Gennaio 2026|Aprile 2026/ }).catch(() => null); await waitFor(() => expect(service.getAbsences).toHaveBeenCalled()); return period; };
  const month = () => monthSections()[0];
  test('con i costi nella risposta (Admin/SuperAdmin): intestazione, valore per riga in euro, e totale del mese in fondo', async () => {
    const now = new Date(); const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    costs = { rows: [{ memberId: 1, month: key, days: 7.5, cost: 4500 }, { memberId: 2, month: key, days: 4, cost: null }] }; await openMonth(); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0));
    const section = month(); const head = within(section).getByRole('columnheader', { name: 'Costo (gg × COR)' }); expect(head).toBeInTheDocument();
    const rows = [...section.querySelectorAll('tbody tr')].filter(r => r.querySelector('td.abs-cost')); expect(rows[0].querySelector('td.abs-cost').textContent.replace(/\s/g, ' ')).toMatch(/4\.500,00/); expect(rows[0].querySelector('td.abs-cost').getAttribute('title')).toBe('7,5 giornate lavorate × COR');
    expect(rows[1].querySelector('td.abs-cost').textContent).toBe('n.d.'); expect(rows[1].querySelector('td.abs-cost').getAttribute('title')).toMatch(/non ha il COR/);
    const foot = section.querySelector('tfoot'); expect(foot.textContent).toContain('Totale del mese: 11,5 giornate lavorate (1 senza COR)'); expect(foot.querySelector('td').textContent.replace(/\s/g, ' ')).toMatch(/4\.500,00/);
  });
  test('la colonna è l\'ultima di ogni riga (dopo Disponibili) e i titoli di gruppo la coprono', async () => {
    const now = new Date(); const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; costs = { rows: [{ memberId: 1, month: key, days: 2, cost: 100 }] }; await openMonth(); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0));
    const section = month(); const headers = [...section.querySelectorAll('thead tr')[0].querySelectorAll('th')].map(h => h.textContent); expect(headers.at(-1)).toBe('Costo (gg × COR)'); expect(headers.at(-2)).toBe('Disponibili');
    const cellsInRow = [...section.querySelectorAll('tbody tr')].find(r => r.querySelector('td.abs-cost')).querySelectorAll('th,td').length;
    const group = section.querySelector('tr.abs-group th'); expect(Number(group.getAttribute('colspan'))).toBe(cellsInRow);          // il titolo di gruppo copre TUTTE le colonne, compresa quella del costo
    const total = section.querySelector('tfoot tr'); expect([...total.children].reduce((n, c) => n + (Number(c.getAttribute('colspan')) || 1), 0)).toBe(cellsInRow);
  });
  test('chi non riceve i costi (Editor, Client...) non ha la colonna, né il totale, né il COR', async () => {
    costs = null; await openMonth(); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0)); const section = month(); expect(within(section).queryByRole('columnheader', { name: /Costo/ })).toBeNull(); expect(section.querySelector('td.abs-cost')).toBeNull(); expect(section.querySelector('tfoot')).toBeNull(); expect(section.textContent).not.toMatch(/COR|€/);
  });
  test('senza il campo «costs» nella risposta (server vecchio) la pagina funziona come prima', async () => {
    await openMonth(); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0)); expect(month().querySelector('.abs-cost')).toBeNull();
  });
  test('un Admin senza nessun costo nel mese vede la colonna vuota e il totale a zero, senza errori', async () => {
    costs = { rows: [] }; await openMonth(); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0)); const section = month(); expect(within(section).getByRole('columnheader', { name: 'Costo (gg × COR)' })).toBeInTheDocument(); expect(section.querySelector('tfoot').textContent).toContain('Totale del mese: – giornate lavorate'); expect(section.querySelector('tfoot td').textContent.replace(/\s/g, ' ')).toMatch(/0,00/);
  });
  test('i costi di altri mesi non entrano nel totale di questo', async () => {
    const now = new Date(); const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; costs = { rows: [{ memberId: 1, month: key, days: 1, cost: 100 }, { memberId: 1, month: '1999-01', days: 9, cost: 99999 }] }; await openMonth(); await waitFor(() => expect(monthSections().length).toBeGreaterThan(0)); expect(month().querySelector('tfoot').textContent.replace(/\s/g, ' ')).toMatch(/100,00/); expect(month().textContent).not.toContain('99.999');
  });
});
