import * as XLSX from 'xlsx';
import { headerKey } from './teamImport';

// Il foglio «Costo Team»: le risorse con ambito, grade, COR e le giornate impegnate mese per mese, in piu' tabelle (una per ambito) una sotto l'altra.
//   Ambito | Risorsa | Cognome | Nome | email | Grade | COR | SP | <mese> | SP | <mese> | ...
// Sotto ogni mese ci sono due colonne: «gg» (le giornate: il dato) e «costo team» (giornate x COR: si ricalcola, non si legge).
// Ogni tabella ripete la sua intestazione; l'ambito e' scritto in una sola riga del blocco (spesso in mezzo) e vale per tutte le risorse del blocco.
export const COST_SHEET = 'Costo Team';
export const sheetKey = value => String(value ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();

const text = cell => { if (!cell || cell.v == null) return ''; if (cell.t === 'e') return ''; return String(cell.w ?? cell.v).replace(/[\u200b\u200e\u200f]/g, '').trim(); };
const isError = cell => !!cell && cell.t === 'e';
const num = cell => { if (!cell || cell.t === 'e' || cell.v == null || cell.v === '') return null; const n = typeof cell.v === 'number' ? cell.v : parseFloat(String(cell.v).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const pad = n => String(n).padStart(2, '0');
// Il mese di una cella di intestazione: una data di Excel (primo del mese) oppure un testo come «2026-03», «03/2026», «mar-26»
export function monthOf(cell) {
  if (!cell || cell.v == null || cell.t === 'e') return null;
  if (typeof cell.v === 'number' && cell.v > 20000 && cell.v < 80000) { const d = XLSX.SSF.parse_date_code(cell.v); return d ? `${d.y}-${pad(d.m)}-01` : null; }
  const s = String(cell.w ?? cell.v).trim();
  let m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(s); if (m && +m[2] >= 1 && +m[2] <= 12) return `${m[1]}-${pad(m[2])}-01`;
  m = /^(\d{1,2})\/(\d{4})$/.exec(s); if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2]}-${pad(m[1])}-01`;
  return null;
}

const isHeaderRow = (ws, r, range) => { let a = false, b = false; for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + 12); c++) { const k = headerKey(text(ws[XLSX.utils.encode_cell({ r, c })])); if (k === 'ambito') a = true; if (k === 'risorsa') b = true; } return a && b; };

// Legge il foglio. Restituisce { rows, months, blocks, warnings, skipped } oppure { error }.
export function readCostSheet(wb) {
  const name = (wb?.SheetNames || []).find(n => sheetKey(n) === sheetKey(COST_SHEET));
  if (!name) return { error: `Nel file non c'è il foglio «${COST_SHEET}».` };
  const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) return { error: `Il foglio «${COST_SHEET}» è vuoto.` };
  const range = XLSX.utils.decode_range(ws['!ref']);
  const warnings = []; const rows = []; const blocks = []; let skipped = 0; const errorCells = [];
  const headerRows = []; for (let r = range.s.r; r <= range.e.r; r++) if (isHeaderRow(ws, r, range)) headerRows.push(r);
  if (!headerRows.length) return { error: `Nel foglio «${COST_SHEET}» non trovo l'intestazione con «Ambito» e «Risorsa».` };
  const monthsSeen = new Set();
  headerRows.forEach((hr, index) => {
    const last = (index + 1 < headerRows.length ? headerRows[index + 1] : range.e.r + 1) - 1;
    // colonne: per intestazione, non per posizione (un file con una colonna in piu' o in meno si legge lo stesso)
    const col = {}; const monthCols = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r: hr, c })]; const key = headerKey(text(cell));
      const month = monthOf(cell);
      if (month) { monthCols.push({ c, month }); continue; }
      const field = { ambito: 'ambito', risorsa: 'risorsa', cognome: 'cognome', nome: 'nome', email: 'email', 'e-mail': 'email', 'email address': 'email', 'e-mail address': 'email', grade: 'grade', cor: 'cor' }[key];
      if (field && col[field] === undefined) col[field] = c;
    }
    if (col.risorsa === undefined && (col.cognome === undefined || col.nome === undefined)) { warnings.push(`Tabella alla riga ${hr + 1}: manca la colonna «Risorsa» (o «Cognome» e «Nome»): saltata.`); return; }
    // Le giornate stanno nella colonna «gg» sotto «SP» a sinistra del mese: e' la colonna subito prima della data
    const dayCol = m => m.c - 1;
    // L'ambito della tabella: la prima cella piena della colonna «Ambito» fra l'intestazione e la fine del blocco (puo' stare in mezzo, o essere una cella unita)
    let ambito = ''; for (let r = hr + 1; r <= last && !ambito; r++) { const t = text(ws[XLSX.utils.encode_cell({ r, c: col.ambito })]); if (t && !/^totale/i.test(t)) ambito = t; }
    let count = 0;
    for (let r = hr + 1; r <= last; r++) {
      const get = c => (c === undefined ? undefined : ws[XLSX.utils.encode_cell({ r, c })]);
      const risorsa = text(get(col.risorsa)); const cognome = text(get(col.cognome)); const nome = text(get(col.nome)); const email = text(get(col.email));
      const label = risorsa || `${cognome} ${nome}`.trim();
      // una riga di una risorsa ha almeno il nome E l'e-mail o il COR: le righe «ToT», «Medio Mensile», «gg» (riepiloghi) non sono persone
      const cor = num(get(col.cor));
      if (!label) continue;
      if (/^(tot|totale|medio mensile|gg)\b/i.test(label) || (!email && cor == null && !text(get(col.grade)))) { if (/^(tot|totale|medio)/i.test(label)) continue; if (!email && cor == null) { skipped += 1; continue; } }
      const giorni = {};
      monthCols.forEach(m => {
        const cell = ws[XLSX.utils.encode_cell({ r, c: dayCol(m) })];
        if (isError(cell)) { errorCells.push({ name: label, month: m.month.slice(0, 7), cell: XLSX.utils.encode_cell({ r, c: dayCol(m) }), text: cell.w || '#ERR' }); return; }
        const value = num(cell); if (value == null) return;
        giorni[m.month] = value; monthsSeen.add(m.month);
      });
      rows.push({ risorsa: risorsa || undefined, cognome: cognome || undefined, nome: nome || undefined, email: email || undefined, ambito: ambito || undefined, grade: text(get(col.grade)) || undefined, cor: cor ?? undefined, giorni });
      count += 1;
    }
    blocks.push({ ambito: ambito || '(senza ambito)', row: hr + 1, people: count, months: monthCols.length });
  });
  if (errorCells.length) {
    const people = [...new Set(errorCells.map(e => e.name))];
    warnings.push(`${errorCells.length} celle del foglio hanno un errore di Excel (${[...new Set(errorCells.map(e => e.text))].join(', ')}) e non sono state importate: ${people.slice(0, 5).join(', ')}${people.length > 5 ? ` e altre ${people.length - 5}` : ''}.`);
  }
  if (!rows.length) return { error: `Nel foglio «${COST_SHEET}» non ci sono risorse da importare.` };
  return { rows, months: [...monthsSeen].sort(), blocks, warnings, skipped, errorCells, sheet: name };
}

// Che tipo di file e': «TEAM_LAVORO» (una tabella Excel con quel nome), «Costo Team» (un foglio con quel nome), o nessuno dei due, o entrambi.
export function detectKind(wb, listTables, teamTable) {
  const hasTable = !!listTables(wb).find(t => sheetKey(t.name) === sheetKey(teamTable));
  const hasCost = !!(wb?.SheetNames || []).find(n => sheetKey(n) === sheetKey(COST_SHEET));
  return { hasTable, hasCost, kind: hasTable && hasCost ? 'both' : hasTable ? 'team' : hasCost ? 'cost' : 'none' };
}
