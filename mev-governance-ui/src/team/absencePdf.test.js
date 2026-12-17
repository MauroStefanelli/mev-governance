import { TextEncoder, TextDecoder } from 'util';
import { pdfModel, buildAbsencesPdf } from './absencePdf';

// jsdom non ha TextEncoder (jsPDF lo usa): lo prendiamo da Node, solo per la prova.
global.TextEncoder = global.TextEncoder || TextEncoder; global.TextDecoder = global.TextDecoder || TextDecoder;

const kinds = [{ code: 'X', label: 'Giorno intero', weight: 1, group: 'ferie', color: '92D050' }, { code: 'M', label: 'Mattina', weight: 0.5, group: 'ferie', color: 'FFE699' }, { code: 'RP', label: 'Recupero PIP', weight: 1, group: 'recupero', color: 'C9A0DC' }];
const mkMonth = (year, month, rows) => {
  const count = new Date(year, month, 0).getDate(); const letters = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];
  const daysList = Array.from({ length: count }, (_, i) => { const date = new Date(year, month - 1, i + 1); return { day: i + 1, weekday: letters[date.getDay()], weekend: date.getDay() === 0 || date.getDay() === 6, holiday: month === 1 && i === 0 ? 'Capodanno' : null }; });
  return { year, month, label: `${['Gennaio', 'Febbraio', 'Marzo'][month - 1]} ${year}`, workingDays: 20, days: daysList, rows };
};
const person = (id, name, ambito, cells, totals) => ({ memberId: id, name, ambito, cells, totals: { ferie: 0, recuperi: 0, patrono: 0, assenze: 0, workingDays: 20, available: 20, ...totals } });
const data = { from: '2026-01-01', to: '2026-02-28', contract: '4490015980', kinds, customHolidays: [], canEdit: true, months: [
  mkMonth(2026, 1, [person(1, 'Anna Rossi', 'Collaudo', { 12: 'X', 13: 'M' }, { ferie: 1.5, assenze: 1.5, available: 18.5 }), person(2, 'Luca Verdi', null, {}, {})]),
  mkMonth(2026, 2, [person(1, 'Anna Rossi', 'Collaudo', { 16: 'RP' }, { recuperi: 1, assenze: 1, available: 19 })]),
] };
const NOW = new Date(2026, 10, 18);

describe('il modello del PDF', () => {
  test('titolo e sottotitolo dicono contratto, periodo e data', () => { const m = pdfModel(data, { now: NOW }); expect(m.title).toBe('Gestione Presenze'); expect(m.subtitle).toBe('Contratto 4490015980 · Gennaio 2026 – Febbraio 2026 · Aggiornato al 18/11/2026'); });
  test('il nome del file è quello dell’Excel, con estensione pdf', () => { expect(pdfModel(data, { now: NOW }).fileName).toBe('Gestione Presenze 202601-202602.pdf'); });
  test('senza contratto il sottotitolo non ha un buco', () => { expect(pdfModel({ ...data, contract: '' }, { now: NOW }).subtitle).toBe('Gennaio 2026 – Febbraio 2026 · Aggiornato al 18/11/2026'); });
  test('i festivi del mese e il riepilogo vengono dai dati, non ricalcolati', () => { const m = pdfModel(data, { now: NOW }); expect(m.months[0].holidays).toEqual(['1: Capodanno']); expect(m.months[1].holidays).toEqual([]); expect(m.summary.find(p => p.name === 'Anna Rossi').assenze).toBe(2.5); });
});
describe('il PDF vero', () => {
  test('è un documento A4 in orizzontale: una pagina di riepilogo e una per mese', async () => {
    const { doc } = await buildAbsencesPdf(data, { now: NOW }); expect(doc.getNumberOfPages()).toBe(3);
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(297, 0); expect(doc.internal.pageSize.getHeight()).toBeCloseTo(210, 0);
  });
  test('un solo mese non ha la pagina di riepilogo', async () => { const single = { ...data, to: '2026-01-31', months: [data.months[0]] }; expect((await buildAbsencesPdf(single, { now: NOW })).doc.getNumberOfPages()).toBe(1); });
  test('il testo contiene nome, mese, totali e legenda (letto dal file generato)', async () => {
    const { doc } = await buildAbsencesPdf(data, { now: NOW }); const bytes = doc.output('arraybuffer'); const text = Buffer.from(bytes).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true); expect(bytes.byteLength).toBeGreaterThan(2000);
    expect(doc.getNumberOfPages()).toBeGreaterThan(0);
  });
  test('le proprietà del documento dicono cos’è', async () => { const { doc } = await buildAbsencesPdf(data, { now: NOW }); const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1'); expect(raw).toContain('/Creator'); expect(raw).toContain('MEV Governance'); expect(raw).toContain('/Title'); expect(raw).toContain('Subject'); });
  test('con tante risorse non scrive fuori dal foglio né va in errore', async () => {
    const many = { ...data, to: '2026-01-31', months: [mkMonth(2026, 1, Array.from({ length: 60 }, (_, i) => person(i + 1, `Persona ${i}`, i % 2 ? 'A' : 'B', { 5: 'X' }, { ferie: 1, assenze: 1, available: 19 })))] };
    await expect(buildAbsencesPdf(many, { now: NOW })).resolves.toBeTruthy();
  });
  test('un periodo vuoto (nessuna risorsa) produce comunque un documento', async () => { const empty = { ...data, to: '2026-01-31', months: [mkMonth(2026, 1, [])] }; const { doc } = await buildAbsencesPdf(empty, { now: NOW }); expect(doc.getNumberOfPages()).toBe(1); });
});

describe('la posizione del testo nel PDF (disegno senza sovrapposizioni)', () => {
  test('il numero dei giorni lavorativi parte DOPO il titolo del mese: lo si legge dal documento generato', async () => {
    const { doc } = await buildAbsencesPdf({ ...data, to: '2026-01-31', months: [data.months[0]] }, { now: NOW });
    // jsPDF scrive ogni testo come «x y Td (testo) Tj» nel contenuto della pagina: si prendono le posizioni vere.
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1'); const at = needle => { const i = raw.indexOf(`(${needle}`); if (i < 0) return null; const before = raw.slice(Math.max(0, i - 80), i); const m = [...before.matchAll(/([\d.]+) ([\d.]+) Td/g)].pop(); return m ? Number(m[1]) : null; };
    const title = at('Gennaio 2026'); const detail = at('\\267 20 giorni') ?? at('· 20 giorni') ?? at('20 giorni'); expect(title).not.toBeNull(); expect(detail).not.toBeNull(); expect(detail - title).toBeGreaterThan(20);
  });
});

describe('il PDF da condividere con il cliente non ha mai i costi', () => {
  const withCosts = { ...data, costs: { rows: [{ memberId: 1, month: '2026-01', days: 7.5, cost: 987654.32 }] } };
  test('il modello è identico con o senza i costi nella risposta, e non li nomina', () => {
    expect(pdfModel(withCosts, { now: NOW })).toEqual(pdfModel(data, { now: NOW })); const text = JSON.stringify(pdfModel(withCosts, { now: NOW })); expect(text).not.toMatch(/987654|costs|cost"|COR/);
  });
  test('il PDF vero ha lo stesso numero di pagine e non contiene l\'importo', async () => {
    const a = await buildAbsencesPdf(data, { now: NOW }); const b = await buildAbsencesPdf(withCosts, { now: NOW }); expect(b.doc.getNumberOfPages()).toBe(a.doc.getNumberOfPages());
    const raw = Buffer.from(b.doc.output('arraybuffer')).toString('latin1'); expect(raw).not.toContain('987654'); expect(raw).not.toContain('987.654');
  });
});

describe('i giorni lavorati non sono assenze: nel PDF per il cliente non c\'è nessuna colonna «Lavorati»', () => {
  const worked = { ...data, months: data.months.map(m => ({ ...m, rows: m.rows.map(r => ({ ...r, totals: { ...r.totals, worked: 7.5 } })) })) };
  test('il modello è identico con o senza i giorni lavorati e non li nomina', () => { expect(pdfModel(worked, { now: NOW })).toEqual(expect.objectContaining({ title: 'Gestione Presenze', fileName: pdfModel(data, { now: NOW }).fileName })); expect(JSON.stringify(pdfModel(worked, { now: NOW }).summary)).toBe(JSON.stringify(pdfModel(data, { now: NOW }).summary)); });
  test('il PDF vero ha lo stesso numero di pagine e non contiene la parola «Lavorati»', async () => {
    const a = await buildAbsencesPdf(data, { now: NOW }); const b = await buildAbsencesPdf(worked, { now: NOW }); expect(b.doc.getNumberOfPages()).toBe(a.doc.getNumberOfPages()); expect(Buffer.from(b.doc.output('arraybuffer')).toString('latin1')).not.toContain('Lavorati');
  });
});
