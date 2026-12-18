import { getStaffStatus, searchStaff, importStaff, setStaffFactor, compareStaff, applyStaffChanges } from './mevService';

const ok = (body, extra = {}) => ({ status: 200, ok: true, json: async () => body, headers: { get: () => null }, ...extra });
const fail = (status, body) => ({ status, ok: false, json: async () => body, headers: { get: () => null } });
const lastCall = () => global.fetch.mock.calls.at(-1);
beforeEach(() => { localStorage.setItem('jwt', 'TOKEN'); global.fetch = jest.fn().mockResolvedValue(ok({})); });
afterEach(() => { delete global.fetch; });

describe('anagrafica aziendale: chiamate al server', () => {
  test('lo stato: GET sulla radice, con il token', async () => { await getStaffStatus(); const [url, options] = lastCall(); expect(url).toMatch(/\/api\/team\/staff$/); expect(options.method).toBe('GET'); expect(options.headers.Authorization).toContain('TOKEN'); });
  test('la ricerca: il testo e\' codificato (spazi, apostrofi, accenti) e il tetto si manda', async () => { await searchStaff("d'angelo busà", 12); const [url] = lastCall(); expect(url).toMatch(/\/api\/team\/staff\/search\?q=d'angelo%20bus%C3%A0&limit=12$/); await searchStaff('fagotti'); expect(lastCall()[0]).toMatch(/limit=30$/); });
  test('il caricamento: POST con le righe, il nome del file, la data e «apply»; senza conferma e\' solo anteprima', async () => {
    const rows = [{ pern: '1', name: 'A B' }]; await importStaff(rows, 'BCS.xlsm', '2026-11-30'); let [url, options] = lastCall(); expect(url).toMatch(/\/api\/team\/staff\/import$/); expect(options.method).toBe('POST'); expect(JSON.parse(options.body)).toEqual({ rows, fileName: 'BCS.xlsm', fileDate: '2026-11-30', apply: false });
    await importStaff(rows, 'BCS.xlsm', '', true); [, options] = lastCall(); expect(JSON.parse(options.body)).toEqual({ rows, fileName: 'BCS.xlsm', fileDate: null, apply: true }); await importStaff(rows, 'x', null, 'si'); expect(JSON.parse(lastCall()[1].body).apply).toBe(true); await importStaff(rows, 'x', null, 0); expect(JSON.parse(lastCall()[1].body).apply).toBe(false);
  });
  test('il coefficiente: PUT sul percorso giusto', async () => { await setStaffFactor(1.6); const [url, options] = lastCall(); expect(url).toMatch(/\/api\/team\/staff\/factor$/); expect(options.method).toBe('PUT'); expect(JSON.parse(options.body)).toEqual({ factor: 1.6 }); });
  test('il confronto e l\'aggiornamento', async () => { await compareStaff(); expect(lastCall()[0]).toMatch(/\/api\/team\/staff\/compare$/); expect(lastCall()[1].method).toBe('GET'); const changes = [{ memberId: 5, fields: ['grade'] }]; await applyStaffChanges(changes); const [url, options] = lastCall(); expect(url).toMatch(/\/api\/team\/staff\/apply$/); expect(options.method).toBe('POST'); expect(JSON.parse(options.body)).toEqual({ changes }); });
  test('il messaggio del server arriva all\'utente cosi\' com\'e\'; senza messaggio si dice il codice', async () => {
    global.fetch.mockResolvedValueOnce(fail(400, { message: 'Il file non contiene nessuna persona.' })); await expect(importStaff([], 'x', null, true)).rejects.toThrow('Il file non contiene nessuna persona.');
    global.fetch.mockResolvedValueOnce(fail(403, {})); await expect(getStaffStatus()).rejects.toThrow(/Anagrafica non disponibile \(403\)/); global.fetch.mockResolvedValueOnce(fail(500, {})); await expect(searchStaff('ab')).rejects.toThrow(/Ricerca non riuscita \(500\)/);
    global.fetch.mockResolvedValueOnce(fail(500, {})); await expect(applyStaffChanges([])).rejects.toThrow(/Aggiornamento non riuscito \(500\)/); global.fetch.mockResolvedValueOnce(fail(500, {})); await expect(setStaffFactor(2)).rejects.toThrow(/Coefficiente non salvato \(500\)/);
  });
  test('un 401 diventa «401» per l\'app (sessione scaduta)', async () => {
    jest.useFakeTimers(); localStorage.removeItem('refreshToken');
    try { for (const call of [() => getStaffStatus(), () => searchStaff('ab'), () => importStaff([{ pern: '1' }], 'x', null, true), () => compareStaff(), () => applyStaffChanges([{ memberId: 1 }]), () => setStaffFactor(2)]) { global.fetch.mockResolvedValue(fail(401, {})); let settled = false; const pending = expect(call()).rejects.toThrow('401').then(() => { settled = true; }); for (let i = 0; i < 20 && !settled; i++) { await Promise.resolve(); jest.advanceTimersByTime(10000); await Promise.resolve(); } await pending; } } finally { jest.useRealTimers(); }
  });
});
