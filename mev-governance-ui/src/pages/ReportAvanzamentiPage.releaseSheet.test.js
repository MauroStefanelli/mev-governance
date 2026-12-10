import React from 'react';
import * as XLSX from 'xlsx';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import ReportAvanzamentiPage from './ReportAvanzamentiPage';

jest.mock('../services/mevService', () => new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : (service_mocks[name] ??= jest.fn(async () => []))) }));
const service_mocks = {};

// L'app ha la release «R.27.01»; nel file Excel il foglio si chiama «R.27_01» (o altro). L'import deve trovarlo e dire cosa ha fatto.
const mev = [{ id: 101, excelId: 101, goTo: '145480', applicativo: 'NPSO', descrizione: 'Add-on collaudo', stato: 'Approvato', releaseExcel: 'R.27.01', importoExcel: 100 },
  { id: 102, excelId: 102, goTo: '146023', applicativo: 'ILP', descrizione: 'Invio prenotazione', stato: 'Approvato', releaseExcel: 'R.27.01', importoExcel: 50 }];
const workbookFile = sheets => {
  const wb = XLSX.utils.book_new();
  Object.entries(sheets).forEach(([name, rows]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name));
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }); return new File([bytes], 'avanzamenti.xlsx', { type: 'application/octet-stream' });
};
const sheetRows = [['GOTO', 'Requisito', 'Sviluppo'], ['145480', 80, 50], ['146023', 100, 25]];
const mount = async (release = 'R.27.01') => {
  Object.keys(service_mocks).forEach(key => delete service_mocks[key]); localStorage.clear(); localStorage.setItem('reportAvanzamenti_release_1', release);
  service_mocks.getMevList = jest.fn(async () => mev); service_mocks.getRtiSocieta = jest.fn(async () => []);
  service_mocks.getReleaseSchedules = jest.fn(async () => ({ records: [{ id: 'a', title: release }] })); service_mocks.getReleaseProgress = jest.fn(async () => []);
  const view = render(<ReportAvanzamentiPage ambienteId="1" role="Admin" roles={['Admin']} />); await screen.findByText('145480'); return view;
};
const upload = async file => { const input = document.querySelector('input[type=file][accept*=xlsx]'); fireEvent.change(input, { target: { files: [file] } }); };

test('il foglio «R.27_01» del file viene letto per la release «R.27.01» e l\'anteprima lo dice', async () => {
  await mount(); await upload(workbookFile({ Indice: [['x']], 'R.27_01': sheetRows }));
  expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.queryByText(/non trovato nel file/)).toBeNull();
  expect(screen.getByText('R.27_01', { selector: 'strong' })).toBeInTheDocument(); expect(screen.getByText(/Applica 2 righe/)).toBeInTheDocument();
  expect(screen.getByRole('note')).toHaveTextContent('Il foglio del file si chiama «R.27_01» e la release scelta è «R.27.01»');
});
test('un foglio con il nome identico non mostra nessuna nota (non c\'è nulla da segnalare)', async () => {
  await mount(); await upload(workbookFile({ 'R.27.01': sheetRows })); expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.queryByRole('note')).toBeNull(); expect(screen.getByText(/Applica 2 righe/)).toBeInTheDocument();
});
test('con le maiuscole diverse il nome è considerato identico', async () => { await mount(); await upload(workbookFile({ 'r.27.01': sheetRows })); expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.queryByRole('note')).toBeNull(); });
test('e al contrario: l\'app ha la release «R.27_01» (e le sue MEV la scrivono così) e il foglio è «R.27.01»', async () => {
  const saved = mev.map(row => ({ ...row })); mev.forEach(row => { row.releaseExcel = 'R.27_01'; });
  try { await mount('R.27_01'); await upload(workbookFile({ 'R.27.01': sheetRows })); expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.getByRole('note')).toHaveTextContent('la release scelta è «R.27_01»'); }
  finally { mev.forEach((row, i) => { row.releaseExcel = saved[i].releaseExcel; }); }
});
test('con più fogli simili usa quello giusto: R.27_10 e R.27_01_EXTRA non si scambiano per R.27.01', async () => {
  await mount(); await upload(workbookFile({ 'R.27_10': [['GOTO', 'Requisito'], ['145480', 10]], 'R.27_01_EXTRA': [['GOTO', 'Requisito'], ['145480', 20]], 'R.27_01': sheetRows }));
  expect(await screen.findByText('Anteprima Import Excel')).toBeInTheDocument(); expect(screen.getByText('R.27_01', { selector: 'strong' })).toBeInTheDocument(); expect(screen.getByText(/Applica 2 righe/)).toBeInTheDocument();
});
test('se nel file c\'è solo un\'altra release l\'import dice che il foglio non c\'è, e quali fogli ci sono', async () => {
  await mount(); await upload(workbookFile({ 'R.27_10': sheetRows, 'R.26_05': sheetRows }));
  expect(await screen.findByText(/Foglio "R.27.01" non trovato nel file/)).toBeInTheDocument(); expect(screen.getByText(/Fogli disponibili: R.27_10, R.26_05/)).toBeInTheDocument(); expect(screen.queryByText('Anteprima Import Excel')).toBeNull();
});
test('applicando l\'import i valori del foglio arrivano alle righe della release (non si perde nulla per il nome diverso)', async () => {
  await mount(); await upload(workbookFile({ 'R.27_01': sheetRows })); fireEvent.click(await screen.findByRole('button', { name: /Applica 2 righe/ }));
  expect(await screen.findByText(/Importate 2 righe/)).toBeInTheDocument();
});
