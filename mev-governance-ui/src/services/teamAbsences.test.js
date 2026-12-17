import { fillWorkDays, convertImportedDays, getAbsences, setAbsenceDay, setAbsenceRange, addTeamHoliday, deleteTeamHoliday, previewAbsenceImport, applyAbsenceImport, downloadAbsencesExcel } from './mevService';

const ok = (body, extra = {}) => ({ status: 200, ok: true, json: async () => body, headers: { get: () => null }, ...extra });
const fail = (status, body) => ({ status, ok: false, json: async () => body, headers: { get: () => null } });
const lastCall = () => global.fetch.mock.calls.at(-1);
beforeEach(() => { localStorage.setItem('jwt', 'TOKEN'); global.fetch = jest.fn().mockResolvedValue(ok({})); });
afterEach(() => { delete global.fetch; });

test('la conversione X → L usa la rotta giusta: senza conferma manda apply=false, con la conferma apply=true', async () => {
  global.fetch.mockResolvedValue(ok({ applied: false, rows: 0, days: 0, people: [], keptAsHoliday: 0 })); await convertImportedDays(); let [url, options] = lastCall(); expect(url).toMatch(/\/api\/team\/absences\/convert-import$/); expect(options.method).toBe('POST'); expect(JSON.parse(options.body)).toEqual({ apply: false }); expect(options.headers.Authorization).toContain('TOKEN');
  await convertImportedDays(false); [, options] = lastCall(); expect(JSON.parse(options.body)).toEqual({ apply: false }); await convertImportedDays(true); [, options] = lastCall(); expect(JSON.parse(options.body)).toEqual({ apply: true }); await convertImportedDays('si'); [, options] = lastCall(); expect(JSON.parse(options.body)).toEqual({ apply: true });
});
test('la conversione: il messaggio del server arriva così com\'è (e senza messaggio si dice il codice)', async () => {
  global.fetch.mockResolvedValueOnce(fail(403, { message: 'Solo Admin' })); await expect(convertImportedDays(true)).rejects.toThrow('Solo Admin'); global.fetch.mockResolvedValueOnce(fail(500, {})); await expect(convertImportedDays(true)).rejects.toThrow(/Conversione non riuscita \(500\)/);
});

test('«Riempi con L» usa la rotta giusta: periodo e conferma (apply) nel corpo, senza conferma solo anteprima', async () => {
  global.fetch.mockResolvedValue(ok({ applied: false, rows: 0 })); await fillWorkDays('2026-01-01', '2026-03-31'); let [url, options] = lastCall(); expect(url).toMatch(/\/api\/team\/absences\/fill-work$/); expect(options.method).toBe('POST'); expect(JSON.parse(options.body)).toEqual({ from: '2026-01-01', to: '2026-03-31', apply: false }); expect(options.headers.Authorization).toContain('TOKEN');
  await fillWorkDays('2026-01-01', '2026-03-31', true); [, options] = lastCall(); expect(JSON.parse(options.body)).toEqual({ from: '2026-01-01', to: '2026-03-31', apply: true });
  global.fetch.mockResolvedValueOnce(fail(403, { message: 'Solo Admin' })); await expect(fillWorkDays('a', 'b', true)).rejects.toThrow('Solo Admin'); global.fetch.mockResolvedValueOnce(fail(500, {})); await expect(fillWorkDays('a', 'b', true)).rejects.toThrow(/Inserimento dei giorni di lavoro non riuscito \(500\)/);
});
test('legge il periodo dalla rotta giusta, con le date codificate', async () => {
  await getAbsences('2026-01-01', '2026-03-31'); const [url, options] = lastCall(); expect(url).toMatch(/\/api\/team\/absences\?from=2026-01-01&to=2026-03-31$/); expect(options.headers.Authorization).toBe('Bearer TOKEN');
});
test('imposta un giorno con PUT e il corpo giusto, e un tipo vuoto diventa null (toglie)', async () => {
  await setAbsenceDay(4, '2026-01-12', 'M'); let [url, options] = lastCall(); expect(url).toMatch(/\/api\/team\/absences\/day$/); expect(options.method).toBe('PUT'); expect(JSON.parse(options.body)).toEqual({ memberId: 4, day: '2026-01-12', kind: 'M' });
  await setAbsenceDay(4, '2026-01-12', ''); [, options] = lastCall(); expect(JSON.parse(options.body).kind).toBeNull();
});
test('un periodo manda da, a, tipo e «sovrascrivi»', async () => {
  await setAbsenceRange(2, '2026-08-03', '2026-08-14', 'X', true); const [url, options] = lastCall(); expect(url).toMatch(/\/absences\/range$/); expect(JSON.parse(options.body)).toEqual({ memberId: 2, from: '2026-08-03', to: '2026-08-14', kind: 'X', overwriteExisting: true });
});
test('le festività si aggiungono con POST e si tolgono con DELETE (204 senza corpo)', async () => {
  await addTeamHoliday('2026-12-24', 'Vigilia'); let [url, options] = lastCall(); expect(url).toMatch(/\/absences\/holidays$/); expect(options.method).toBe('POST'); expect(JSON.parse(options.body)).toEqual({ day: '2026-12-24', name: 'Vigilia' });
  global.fetch.mockResolvedValueOnce({ status: 204, ok: true, headers: { get: () => null } }); await expect(deleteTeamHoliday(9)).resolves.toBeNull(); [url, options] = lastCall(); expect(url).toMatch(/\/absences\/holidays\/9$/); expect(options.method).toBe('DELETE');
});
test('il messaggio del server arriva all’utente così com’è, e senza messaggio si dice il codice', async () => {
  global.fetch.mockResolvedValueOnce(fail(400, { message: 'Il giorno è un sabato.' })); await expect(setAbsenceDay(1, '2026-01-10', 'X')).rejects.toThrow('Il giorno è un sabato.');
  global.fetch.mockResolvedValueOnce(fail(500, {})); await expect(getAbsences('2026-01-01', '2026-01-31')).rejects.toThrow(/Errore caricamento ferie \(500\)/);
});
test('un 401 (sessione scaduta, senza rinnovo possibile) diventa «401» per l’app, su lettura, scrittura e export', async () => {
  jest.useFakeTimers(); localStorage.removeItem('refreshToken');        // senza refresh token il rinnovo fallisce subito
  try {
    for (const call of [() => getAbsences('2026-01-01', '2026-01-31'), () => setAbsenceRange(1, 'a', 'b', 'X'), () => downloadAbsencesExcel('2026-01-01', '2026-01-31'), () => previewAbsenceImport(new File(['x'], 'f.xlsx')), () => convertImportedDays(true), () => fillWorkDays('2026-01-01', '2026-03-31', true)]) {
      global.fetch.mockResolvedValue(fail(401, {})); let settled = false; const pending = expect(call()).rejects.toThrow('401').then(() => { settled = true; }); for (let i = 0; i < 20 && !settled; i++) { await Promise.resolve(); jest.advanceTimersByTime(10000); await Promise.resolve(); } await pending;
    }
  } finally { jest.useRealTimers(); }
});
test('l’anteprima e la conferma mandano il FILE in un form (non JSON) e non fissano il tipo di contenuto', async () => {
  const file = new File(['x'], 'ferie.xlsx'); await previewAbsenceImport(file); let [url, options] = lastCall(); expect(url).toMatch(/\/absences\/import\/preview$/); expect(options.body).toBeInstanceOf(FormData); expect(options.body.get('file')).toBe(file); expect(options.headers['Content-Type']).toBeUndefined(); expect(options.headers.Authorization).toBe('Bearer TOKEN');
  await applyAbsenceImport(file, [{ name: 'Rossi Anna', memberId: 1 }], { replace: true, addClosures: false }); [url, options] = lastCall(); expect(url).toMatch(/\/absences\/import\/apply$/);
  expect(JSON.parse(options.body.get('matches'))).toEqual([{ name: 'Rossi Anna', memberId: 1 }]); expect(options.body.get('replace')).toBe('true'); expect(options.body.get('addClosures')).toBe('false');
});
test('senza opzioni la conferma non sostituisce e non aggiunge chiusure', async () => {
  await applyAbsenceImport(new File(['x'], 'f.xlsx'), []); const body = lastCall()[1].body; expect(body.get('replace')).toBe('false'); expect(body.get('addClosures')).toBe('false');
});
test('l’Excel si scarica con il nome che dà il server; se il server non lo dà, uno col periodo', async () => {
  const saved = []; const create = URL.createObjectURL; const revoke = URL.revokeObjectURL; URL.createObjectURL = jest.fn(() => 'blob:x'); URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function record() { saved.push(this.download); });
  try {
    global.fetch.mockResolvedValueOnce({ status: 200, ok: true, blob: async () => new Blob(['x']), headers: { get: () => 'attachment; filename="Gestione Presenze 202601-202603.xlsx"' } }); await downloadAbsencesExcel('2026-01-01', '2026-03-31');
    global.fetch.mockResolvedValueOnce({ status: 200, ok: true, blob: async () => new Blob(['x']), headers: { get: () => null } }); await downloadAbsencesExcel('2026-04-01', '2026-06-30');
    expect(saved).toEqual(['Gestione Presenze 202601-202603.xlsx', 'Gestione Presenze 202604-202606.xlsx']); expect(lastCall()[0]).toMatch(/\/absences\/export\?from=2026-04-01&to=2026-06-30$/);
  } finally { click.mockRestore(); URL.createObjectURL = create; URL.revokeObjectURL = revoke; }
});
test('un errore di esportazione non scarica nulla e dice perché', async () => {
  global.fetch.mockResolvedValueOnce(fail(400, { message: 'Il periodo può avere al massimo 24 mesi.' })); await expect(downloadAbsencesExcel('2020-01-01', '2026-12-31')).rejects.toThrow('al massimo 24 mesi');
});
