import * as XLSX from 'xlsx';

// Il file BCS (budget): da qui interessa l'anagrafica aziendale, cioe' il foglio «Anagrafiche» (la lista che la pagina «Staffing» interroga) e, per l'ADRC, la tabella dei costi standard del foglio «Setup».
// Il file e' un'.xlsm con molti fogli «nascosti» e macro: si legge solo quello che serve (SheetJS non esegue niente).
//
// Anagrafiche, una persona per riga dalla riga 2 (la riga 1 ha le intestazioni):
//   «Cerca Persone In tutte le practice…»  -> «COGNOME NOME (GRADE)»           (colonna BQ)
//   colonna subito a destra                -> GRADE                            (BR, senza intestazione)
//   la successiva                          -> CDC                              (BS, senza intestazione)
//   la successiva                          -> Practice                         (BT, senza intestazione)
//   «Colonna PERN…»                        -> matricola, unica per persona     (BW)
//   «Colonna MAIL…»                        -> e-mail                           (BX)
//   «AggAnaDip» (riga 2)                   -> data di aggiornamento dell'anagrafica
// Setup, dalla riga 4: «Rate Level» (= il GRADE) e «Standard Cost» (= l'ADRC).
// Il COR non si legge: nel file e' sempre 0 (lo ricava l'app dall'ADRC).
export const DIRECTORY_SHEET = 'Anagrafiche';
export const COST_TABLE_SHEET = 'Setup';
const sheetKey = value => String(value ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const norm = value => String(value ?? '').replace(/[\u200b\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const cellText = cell => (cell && cell.v != null && cell.t !== 'e' ? String(cell.w ?? cell.v).replace(/[\u200b\u200e\u200f]/g, '').trim() : '');
const cellNumber = cell => { if (!cell || cell.t === 'e' || cell.v == null || cell.v === '') return null; const n = typeof cell.v === 'number' ? cell.v : parseFloat(String(cell.v).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const iso = date => (date ? `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}` : '');
const addr = (r, c) => XLSX.utils.encode_cell({ r, c });
const at = (ws, r, c) => ws[addr(r, c)];
// «COGNOME NOME (GRADE)» -> { name, grade }
export function splitLabel(label) { const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(String(label || '').trim()); return m ? { name: m[1].trim(), grade: m[2].trim() } : { name: String(label || '').trim(), grade: '' }; }

// Il foglio come tabella di righe (con la lettura piu' leggera possibile). Funziona con fogli normali e «densi».
function sheetOf(wb, wanted) { const name = (wb?.SheetNames || []).find(n => sheetKey(n) === sheetKey(wanted)); return name ? wb.Sheets[name] : null; }

// Opzioni di lettura: solo i fogli che servono, niente stili ne' formule: e' un file da 4 MB con piu' di dieci fogli pesanti.
export const READ_OPTIONS = { type: 'array', sheets: [DIRECTORY_SHEET, COST_TABLE_SHEET], cellFormula: false, cellHTML: false, cellStyles: false, cellNF: false, cellText: true, cellDates: false, bookVBA: false };

export function readStaffWorkbook(wb) {
  const ws = sheetOf(wb, DIRECTORY_SHEET);
  if (!ws) return { error: `Nel file non c'è il foglio «${DIRECTORY_SHEET}»: serve il file BCS con l'anagrafica del personale.` };
  if (!ws['!ref']) return { error: `Il foglio «${DIRECTORY_SHEET}» è vuoto.` };
  const range = XLSX.utils.decode_range(ws['!ref']);
  const warnings = [];
  // le colonne si trovano per intestazione (riga 1), non per posizione
  let labelCol = -1, pernCol = -1, mailCol = -1, dateCol = -1;
  for (let c = range.s.c; c <= range.e.c; c++) {
    const head = norm(cellText(at(ws, 0, c)));
    if (labelCol < 0 && head.startsWith('cerca persone in tutte le practice')) labelCol = c;
    else if (pernCol < 0 && head.startsWith('colonna pern')) pernCol = c;
    else if (mailCol < 0 && head.startsWith('colonna mail')) mailCol = c;
    else if (dateCol < 0 && head === 'agganadip') dateCol = c;
  }
  if (labelCol < 0) return { error: 'Nel foglio «Anagrafiche» non trovo la colonna «Cerca Persone In tutte le practice…» (nome e GRADE di ogni persona).' };
  if (pernCol < 0) return { error: 'Nel foglio «Anagrafiche» non trovo la colonna «Colonna PERN» (la matricola): senza non posso riconoscere le persone, perché ci sono omonimi.' };
  // GRADE, CDC e Practice stanno nelle tre colonne subito dopo il nome (senza intestazione): lo si controlla sulle prime righe, per non leggere colonne sbagliate se il file cambia
  const gradeCol = labelCol + 1, cdcCol = labelCol + 2, practiceCol = labelCol + 3;
  let checked = 0, plausible = 0;
  for (let r = 1; r <= Math.min(range.e.r, 40); r++) {
    const label = cellText(at(ws, r, labelCol)); if (!label) continue; checked++;
    const { grade } = splitLabel(label); const g = cellText(at(ws, r, gradeCol)); const cdc = cellText(at(ws, r, cdcCol));
    if (g && grade && g === grade && cdc && cellText(at(ws, r, practiceCol))) plausible++;
  }
  if (checked === 0) return { error: 'Nel foglio «Anagrafiche» non trovo nessuna persona.' };
  if (plausible < checked * 0.8) return { error: 'Le colonne GRADE, CDC e Practice non sono dove le cerco (subito dopo il nome): il file BCS potrebbe essere cambiato. Controlla «Come deve essere il file».' };

  // ADRC = «Standard Cost» del GRADE (foglio Setup, tabella con «Rate Level»)
  const adrcOf = new Map(); const setup = sheetOf(wb, COST_TABLE_SHEET);
  if (setup && setup['!ref']) {
    const sr = XLSX.utils.decode_range(setup['!ref']); let head = -1, rateCol = -1, costCol = -1;
    for (let r = sr.s.r; r <= Math.min(sr.e.r, 30) && head < 0; r++) for (let c = sr.s.c; c <= sr.e.c; c++) if (norm(cellText(at(setup, r, c))) === 'rate level') { head = r; rateCol = c; }
    if (head >= 0) { for (let c = sr.s.c; c <= sr.e.c; c++) if (norm(cellText(at(setup, head, c))) === 'standard cost') costCol = c; }
    if (head >= 0 && costCol >= 0) for (let r = head + 1; r <= sr.e.r; r++) { const grade = cellText(at(setup, r, rateCol)); if (!grade) continue; const value = cellNumber(at(setup, r, costCol)); if (value && value > 0 && !adrcOf.has(grade)) adrcOf.set(grade, value); }
  }
  if (adrcOf.size === 0) warnings.push('Nel foglio «Setup» non ho trovato i costi standard («Rate Level» e «Standard Cost»): l\'ADRC e il COR resteranno vuoti.');

  const rows = []; let skipped = 0; let withoutCost = 0; const noCostGrades = new Set();
  for (let r = 1; r <= range.e.r; r++) {
    const label = cellText(at(ws, r, labelCol)); if (!label) continue;
    const pernCell = at(ws, r, pernCol); const pern = pernCell && pernCell.v != null ? String(typeof pernCell.v === 'number' ? Math.round(pernCell.v) : pernCell.v).trim() : '';
    const { name, grade: fromLabel } = splitLabel(label);
    if (!pern || !name) { skipped++; continue; }
    const grade = cellText(at(ws, r, gradeCol)) || fromLabel; const adrc = adrcOf.get(grade) ?? null;
    if (adrc == null) { withoutCost++; if (grade) noCostGrades.add(grade); }
    rows.push({ pern, name, email: mailCol >= 0 ? cellText(at(ws, r, mailCol)) : '', grade, cdc: cellText(at(ws, r, cdcCol)), practice: cellText(at(ws, r, practiceCol)), adrc });
  }
  if (rows.length === 0) return { error: 'Nel foglio «Anagrafiche» non c\'è nessuna persona con matricola e nome.' };
  if (skipped > 0) warnings.push(`${skipped} righe senza matricola o senza nome non sono state lette.`);
  if (withoutCost > 0) warnings.push(`${withoutCost} persone hanno un GRADE senza costo standard nel foglio «Setup» (${[...noCostGrades].slice(0, 5).join(', ')}${noCostGrades.size > 5 ? '…' : ''}): per loro ADRC e COR restano vuoti.`);
  let fileDate = '';
  if (dateCol >= 0) { const cell = at(ws, 1, dateCol); if (cell && typeof cell.v === 'number') fileDate = iso(XLSX.SSF.parse_date_code(cell.v)); else if (cell && cell.v) fileDate = /^\d{4}-\d{2}-\d{2}/.test(String(cell.v)) ? String(cell.v).slice(0, 10) : ''; }
  return { rows, warnings, skipped, fileDate, withoutCost, costGrades: adrcOf.size };
}
