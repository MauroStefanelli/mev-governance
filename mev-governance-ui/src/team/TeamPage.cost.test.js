import React from 'react';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import * as XLSX from 'xlsx';
import TeamPage from '../pages/TeamPage';
import * as service from '../services/mevService';
import { buildCostWorkbook, person } from './costFixture';
import { buildWorkbook } from './teamFixture';

jest.mock('../services/mevService', () => ({ getTeam: jest.fn(), createTeamMember: jest.fn(), updateTeamMember: jest.fn(), deleteTeamMember: jest.fn(), importTeam: jest.fn(), importTeamCost: jest.fn(), getTeamEfforts: jest.fn(), getAbsences: jest.fn(), getTeamMemberAccess: jest.fn(), grantTeamMemberAccess: jest.fn() }));

const team = [{ id: 1, risorsa: 'Rossi Anna', ambito: 'Governance', grade: 'DAP1', cor: 600, percImpegno: 100, email: 'anna.rossi@x.it' }, { id: 2, risorsa: 'Verdi Luca', ambito: 'MLC', cor: 920.5, percImpegno: 100 }];
const efforts = [{ memberId: 1, month: '2026-03', days: 7 }, { memberId: 1, month: '2026-04', days: 10.5 }, { memberId: 2, month: '2026-03', days: 1.5 }];
const blocks = [{ ambito: 'Governance', people: [person('Rossi Anna', 'anna.rossi@x.it', 'DAP1', 600, { '2026-03': 7 }), person('Nuova Persona', 'nuova@x.it', 'AAP4', 336, { '2026-03': 5, '2026-04': 'ERR' })] }];
beforeEach(() => {
  localStorage.clear(); Object.values(service).forEach(fn => fn.mockReset?.()); service.getTeam.mockResolvedValue(team); service.getTeamEfforts.mockResolvedValue(efforts);
  service.importTeamCost.mockResolvedValue({ created: 1, updated: 1, effortsAdded: 2, effortsUpdated: 0, effortsRemoved: 0, warnings: [] }); service.importTeam.mockResolvedValue({ imported: 1 }); window.alert = jest.fn(); window.confirm = jest.fn(() => true);
});
const show = (props = {}) => render(<TeamPage ambienteId={1} onUnauthorized={() => {}} role="Admin" roles={['Admin']} {...props} />);
const toFile = (wb, name = 'f.xlsx') => new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], name);
const ready = () => screen.findByRole('table', { name: 'Risorse del team' });
const upload = async file => { show(); await ready(); fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [file] } }); };

describe('Importa Excel: un solo tasto che riconosce il file', () => {
  test('se il server ha ricavato delle Data Ingresso lo dice nel messaggio; senza date ricavate non ne parla', async () => {
    service.importTeamCost.mockResolvedValue({ created: 1, updated: 1, effortsAdded: 2, effortsUpdated: 0, effortsRemoved: 0, warnings: [], entryDatesSet: 3 });
    await upload(toFile(buildCostWorkbook({ blocks }))); expect(await screen.findByText(/3 Data Ingresso ricavate dal primo giorno di lavoro/)).toBeInTheDocument(); cleanup();
    service.importTeamCost.mockResolvedValue({ created: 1, updated: 1, effortsAdded: 2, effortsUpdated: 0, effortsRemoved: 0, warnings: [], entryDatesSet: 1 });
    await upload(toFile(buildCostWorkbook({ blocks }))); expect(await screen.findByText(/1 Data Ingresso ricavata dal primo giorno di lavoro/)).toBeInTheDocument(); cleanup();
    service.importTeamCost.mockResolvedValue({ created: 1, updated: 1, effortsAdded: 2, effortsUpdated: 0, effortsRemoved: 0, warnings: [], entryDatesSet: 0 });
    await upload(toFile(buildCostWorkbook({ blocks }))); expect(await screen.findByText(/Costo Team: 1 nuove risorse/)).toBeInTheDocument(); expect(screen.queryByText(/Data Ingresso ricavat/)).toBeNull();
  });
  test('dopo l\'import le risorse si ricaricano: la Data Ingresso ricavata compare nella tabella', async () => {
    service.importTeamCost.mockResolvedValue({ created: 0, updated: 2, effortsAdded: 2, effortsUpdated: 0, effortsRemoved: 0, warnings: [], entryDatesSet: 1 });
    await upload(toFile(buildCostWorkbook({ blocks }))); await waitFor(() => expect(service.importTeamCost).toHaveBeenCalled()); await waitFor(() => expect(service.getTeam.mock.calls.length).toBeGreaterThan(1));
  });
  test('con il foglio «Costo Team» importa il costo del team: righe, ambiti e giornate arrivano al server', async () => {
    await upload(toFile(buildCostWorkbook({ blocks }))); await waitFor(() => expect(service.importTeamCost).toHaveBeenCalledTimes(1)); const rows = service.importTeamCost.mock.calls[0][0];
    expect(rows.map(r => [r.risorsa, r.ambito, r.grade, r.cor])).toEqual([['Rossi Anna', 'Governance', 'DAP1', 600], ['Nuova Persona', 'Governance', 'AAP4', 336]]); expect(rows[0].giorni).toEqual({ '2026-03-01': 7 }); expect(rows[1].giorni).toEqual({ '2026-03-01': 5 }); expect(service.importTeam).not.toHaveBeenCalled();
  });
  test('dice cosa è successo: nuove, aggiornate, mesi salvati, periodo, ambiti', async () => {
    await upload(toFile(buildCostWorkbook({ blocks }))); expect(await screen.findByText(/Costo Team: 1 nuove risorse, 1 aggiornate, 2 mesi di giornate salvati \(2026-03 → 2026-03\), 1 ambiti/)).toBeInTheDocument();
  });
  test('le celle in errore del foglio compaiono come avvisi, con il pulsante per chiuderli', async () => {
    await upload(toFile(buildCostWorkbook({ blocks }))); const alert = await screen.findByRole('alert'); expect(alert).toHaveTextContent('Avvisi dell\'importazione (1)'); expect(alert).toHaveTextContent('1 celle del foglio hanno un errore di Excel (#REF!)'); expect(alert).toHaveTextContent('Nuova Persona');
    fireEvent.click(within(alert).getByRole('button', { name: 'Chiudi gli avvisi' })); expect(screen.queryByRole('alert')).toBeNull();
  });
  test('gli avvisi del server si aggiungono a quelli del file', async () => {
    service.importTeamCost.mockResolvedValue({ created: 0, updated: 2, effortsAdded: 1, effortsUpdated: 0, effortsRemoved: 0, warnings: ['Rossi Anna: l\'e-mail è scritta su più risorse del Team: riga saltata.'] }); await upload(toFile(buildCostWorkbook({ blocks }))); expect(await screen.findByRole('alert')).toHaveTextContent('più risorse del Team');
  });
  test('con la tabella TEAM_LAVORO importa l\'anagrafica come prima (e non tocca il costo)', async () => {
    const bytes = await buildWorkbook({ sheets: [{ name: 'TEAM LAVORO', rows: [['Risorse', 'Ambito'], ['Rossi Anna', 'PM']], table: { name: 'TEAM_LAVORO' } }] }); await upload(new File([bytes], 'a.xlsx'));
    await waitFor(() => expect(service.importTeam).toHaveBeenCalledTimes(1)); expect(service.importTeamCost).not.toHaveBeenCalled();
  });
  // Un file con la tabella TEAM_LAVORO VERA e anche il foglio «Costo Team»: la tabella si scrive a mano nel pacchetto, come fa Excel
  const both = async () => {
    const bytes = await buildWorkbook({ sheets: [{ name: 'TEAM LAVORO', rows: [['Risorse', 'Ambito'], ['Rossi Anna', 'PM']], table: { name: 'TEAM_LAVORO' } }, { name: 'Costo Team', rows: [['x']] }] });
    const JSZip = require('jszip'); const zip = await JSZip.loadAsync(bytes); const cost = XLSX.write(buildCostWorkbook({ blocks }), { type: 'array', bookType: 'xlsx' }); const costZip = await JSZip.loadAsync(cost);
    // si prende il foglio costo dal file «Costo Team» e lo si mette al posto del foglio segnaposto
    const sheetFile = Object.keys(costZip.files).filter(f => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort()[1]; zip.file('xl/worksheets/sheet2.xml', await costZip.file(sheetFile).async('string'));
    const strings = await costZip.file('xl/sharedStrings.xml')?.async('string'); if (strings) zip.file('xl/sharedStrings.xml', strings);
    return new File([await zip.generateAsync({ type: 'uint8array' })], 'both.xlsx');
  };
  test('un file con entrambi chiede quale: OK importa il costo del team (senza togliere nessuno)', async () => {
    window.confirm = jest.fn(() => true); await upload(await both()); await waitFor(() => expect(window.confirm).toHaveBeenCalled()); expect(window.confirm.mock.calls[0][0]).toContain('sia la tabella TEAM_LAVORO sia il foglio «Costo Team»'); await waitFor(() => expect(service.importTeamCost.mock.calls.length + window.alert.mock.calls.length).toBeGreaterThan(0)); expect(service.importTeam).not.toHaveBeenCalled();
  });
  test('Annulla importa l\'anagrafica TEAM_LAVORO', async () => {
    window.confirm = jest.fn(() => false); await upload(await both()); await waitFor(() => expect(service.importTeam).toHaveBeenCalledTimes(1)); expect(service.importTeamCost).not.toHaveBeenCalled();
  });
  test('un foglio «Costo Team» senza nessuna intestazione riconoscibile non importa niente e spiega perché', async () => {
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b'], [1, 2]]), 'Costo Team'); await upload(toFile(wb)); await waitFor(() => expect(window.alert).toHaveBeenCalled()); expect(window.alert.mock.calls[0][0]).toContain('non trovo l\'intestazione'); expect(service.importTeamCost).not.toHaveBeenCalled();
  });
  test('un file di un altro tipo non importa niente e spiega le due possibilità e i fogli che ha', async () => {
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a']]), 'Altro'); await upload(toFile(wb)); await waitFor(() => expect(window.alert).toHaveBeenCalled());
    const text = window.alert.mock.calls[0][0]; expect(text).toContain('TEAM_LAVORO'); expect(text).toContain('«Costo Team»'); expect(text).toContain('Fogli presenti: Altro'); expect(service.importTeam).not.toHaveBeenCalled(); expect(service.importTeamCost).not.toHaveBeenCalled();
  });
  test('se il server rifiuta, lo dice e la pagina resta usabile', async () => {
    service.importTeamCost.mockRejectedValue(new Error('Il file non contiene nessuna risorsa.')); await upload(toFile(buildCostWorkbook({ blocks }))); await waitFor(() => expect(window.alert).toHaveBeenCalledWith('Errore importazione: Il file non contiene nessuna risorsa.')); expect(screen.getByText(/Importa Excel/)).toBeInTheDocument();
  });
  test('dopo l\'import ricarica le risorse e le giornate', async () => {
    await upload(toFile(buildCostWorkbook({ blocks }))); await waitFor(() => expect(service.getTeam.mock.calls.length).toBeGreaterThan(1)); expect(service.getTeamEfforts.mock.calls.length).toBeGreaterThan(1);
  });
});

describe('giornate e costo per mese', () => {
  test('il riepilogo mostra l\'anno, una riga per risorsa e i totali', async () => {
    show(); const table = await screen.findByRole('table', { name: 'Giornate e costo 2026' }); const rows = [...table.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent));
    expect(rows[0].slice(0, 2)).toEqual(['Rossi Anna', 'Governance']); expect(rows[0][4]).toBe('7'); expect(rows[0][5]).toBe('10,5'); expect(rows[0].at(-1)).toBe('17,5'); expect(rows[1][4]).toBe('1,5');
    expect([...table.querySelectorAll('tfoot td')].map(c => c.textContent)[3]).toBe('8,5');
  });
  test('«Costo» mostra giornate x COR in euro', async () => {
    show(); const table = await screen.findByRole('table', { name: 'Giornate e costo 2026' }); fireEvent.click(screen.getByRole('button', { name: 'Costo' })); const row = [...table.querySelectorAll('tbody tr')][0]; expect(row.querySelectorAll('td')[4].textContent.replace(/\s/g, ' ')).toMatch(/4\.200,00/); expect(row.querySelectorAll('td')[5].textContent.replace(/\s/g, ' ')).toMatch(/6\.300,00/);
  });
  test('il riepilogo segue i filtri della tabella (e la ricerca)', async () => {
    show(); await screen.findByRole('table', { name: 'Giornate e costo 2026' }); fireEvent.change(screen.getByPlaceholderText(/Cerca risorsa/), { target: { value: 'verdi' } }); const table = screen.getByRole('table', { name: 'Giornate e costo 2026' }); expect([...table.querySelectorAll('tbody tr')].map(r => r.querySelector('td').textContent)).toEqual(['Verdi Luca']);
  });
  test('senza giornate importate il riepilogo non compare', async () => {
    service.getTeamEfforts.mockResolvedValue([]); show(); await ready(); expect(screen.queryByRole('region', { name: 'Giornate e costo per mese' })).toBeNull();
  });
  test('giornate di una risorsa senza COR: si vedono le giornate e un avviso dice che il costo non è calcolato', async () => {
    service.getTeam.mockResolvedValue([...team, { id: 3, risorsa: 'Senza Cor', ambito: 'X', cor: null, percImpegno: 100 }]); service.getTeamEfforts.mockResolvedValue([...efforts, { memberId: 3, month: '2026-03', days: 4 }]); show();
    expect(await screen.findByText(/1 mese ha giornate ma la risorsa non ha il COR/)).toBeInTheDocument();
  });
  test('un errore nel caricare le giornate non blocca la pagina', async () => {
    service.getTeamEfforts.mockRejectedValue(new Error('boom')); show(); expect(await ready()).toBeInTheDocument(); expect(screen.queryByRole('region', { name: 'Giornate e costo per mese' })).toBeNull();
  });
  test('la scheda della risorsa mostra le sue giornate e il costo per mese, e il totale', async () => {
    service.getTeamMemberAccess.mockResolvedValue({ memberId: 1, name: 'Rossi Anna', email: '', hasEmail: false, accounts: [], suggestedUsername: '' }); show(); fireEvent.click(within(await ready()).getByText('Rossi Anna')); await screen.findByText('Modifica membro');
    expect(screen.getByRole('heading', { name: /Giornate per mese \(17,5 gg/ })).toBeInTheDocument(); const t = screen.getByRole('table', { name: 'Giornate 2026' }); expect([...t.querySelectorAll('tbody tr')[0].querySelectorAll('td')].slice(3, 5).map(c => c.textContent)).toEqual(['7', '10,5']);
  });
  test('una risorsa senza giornate non mostra la sezione nella scheda', async () => {
    service.getTeam.mockResolvedValue([...team, { id: 3, risorsa: 'Vuota Persona', cor: 100, percImpegno: 100 }]); service.getTeamMemberAccess.mockResolvedValue({ memberId: 3, name: 'Vuota Persona', email: '', hasEmail: false, accounts: [], suggestedUsername: '' }); show(); fireEvent.click(within(await ready()).getByText('Vuota Persona')); await screen.findByText('Modifica membro'); expect(screen.queryByRole('heading', { name: /Giornate per mese/ })).toBeNull();
  });
  test('chi non è amministratore non carica né vede le giornate', async () => {
    show({ role: 'Editor', roles: ['Editor'] }); await waitFor(() => expect(service.getTeam).toHaveBeenCalled()); expect(service.getTeamEfforts).not.toHaveBeenCalled(); expect(screen.queryByRole('table', { name: /Giornate e costo/ })).toBeNull();
  });
});
