import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';

// «Pianificazione Release» compare in due pagine: Monitoraggio contratto e Consumo TOW. In entrambe le righe stanno in ordine di Release (per nome, crescente),
// qualunque sia l'ordine in cui il server le restituisce e qualunque «sort_order» abbiano salvato.
jest.mock('../services/mevService', () => new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : (global.__svc[name] ??= jest.fn(async () => (name.startsWith('get') ? [] : {})))) }));
beforeAll(() => { global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; global.__svc = {}; HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; });
const rec = (id, title, sort) => ({ Id: id, title, payload: { sort_order: sort, devStart: '2026-01-05' } });
let served;
beforeEach(() => {
  localStorage.clear(); localStorage.setItem('role', 'Admin'); localStorage.setItem('token', 't'); global.__svc = {}; window.HTMLElement.prototype.scrollIntoView = jest.fn(); window.confirm = jest.fn(() => false);
  served = { records: [rec(1, 'R.28.01', 0), rec(2, 'R.27.10', 1), rec(3, 'R.9.01', 2), rec(4, 'R.27.2', 3), rec(5, 'Hotfix', 4), rec(6, 'R.27.01', 5)] };
  global.__svc.getMevList = jest.fn(async () => []); global.__svc.getMevOptions = jest.fn(async () => ({ pmPoste: [] })); global.__svc.getLastAlign = jest.fn(async () => null);
  global.__svc.getConsumoTow = jest.fn(async () => [{ id: 1, towContratto: 'BASE', nomeTow: 'TOW01.1', valoreUnitario: 100, valoreTotale: 1000, approvato: 10, ordinato: 5, impegnato: 2, residuo: 3, qta: 10, categoria: 'Task' }]); global.__svc.offeredCatalogLots = jest.fn(async () => []); global.__svc.getTowImpatto = jest.fn(async () => null); global.__svc.getRtiSocieta = jest.fn(async () => []);
  global.__svc.getReleaseProgress = jest.fn(async () => []); global.__svc.getConfiguratoreContracts = jest.fn(async () => []); global.__svc.getReleaseSchedules = jest.fn(async () => served);
});
const EXPECTED = ['R.9.01', 'R.27.01', 'R.27.2', 'R.27.10', 'R.28.01', 'Hotfix'];
// i nomi delle release nella tabella «Pianificazione Release», nell'ordine in cui compaiono (prima colonna di ogni riga dati)
const shown = async () => {
  await waitFor(() => expect(global.__svc.getReleaseSchedules).toHaveBeenCalled());
  const title = await screen.findByText('Pianificazione Release'); const box = title.closest('div[style]').parentElement.parentElement; const table = await waitFor(() => { const t = [...document.querySelectorAll('table')].find(x => x.textContent.includes('Sviluppo') && x.textContent.includes('Coll. Funz.')); expect(t).toBeTruthy(); return t; });
  await waitFor(() => expect(within(table).getByText('Hotfix')).toBeInTheDocument()); void box;
  return [...table.querySelectorAll('tbody tr')].map(r => r.querySelector('td')?.textContent.trim()).filter(Boolean);
};

describe('Pianificazione Release: righe in ordine di Release', () => {
  test('Monitoraggio contratto', async () => { const Page = require('./ContrattiPage').default; render(<Page ambienteId={1} role="Admin" onUnauthorized={() => {}} />); expect(await shown()).toEqual(EXPECTED); });
  test('Consumo TOW', async () => { const Page = require('./ConsumoTowAdminPage').default; render(<Page ambienteId={1} role="Admin" onUnauthorized={() => {}} />); expect(await shown()).toEqual(EXPECTED); });
  test('anche con le righe consegnate in ordine inverso o con un altro sort_order, l\'ordine non cambia', async () => {
    served = { records: [...served.records].reverse().map((r, i) => ({ ...r, payload: { ...r.payload, sort_order: 100 - i } })) }; global.__svc.getReleaseSchedules = jest.fn(async () => served);
    const Page = require('./ContrattiPage').default; render(<Page ambienteId={1} role="Admin" onUnauthorized={() => {}} />); expect(await shown()).toEqual(EXPECTED);
  });
});
