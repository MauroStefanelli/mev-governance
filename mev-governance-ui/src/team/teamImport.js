import * as XLSX from 'xlsx';

// Import del Team dal file Excel: si legge SOLO la tabella Excel chiamata TEAM_LAVORO (non un foglio, non altre tabelle) e se ne importano TUTTE le colonne.
// Le colonne che l'app conosce vanno nei campi della risorsa; tutte le altre (Condivisione, Certificazioni, Serial Number, Sede, Telelavoro...) si salvano per intestazione in «extra».
export const TEAM_TABLE = 'TEAM_LAVORO';

// «TEAM_LAVORO», «Team Lavoro» e «team-lavoro» sono lo stesso nome: contano solo lettere e numeri.
export const tableKey = value => String(value ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
// Intestazioni confrontate senza maiuscole, spazi doppi o spazi non separabili
export const headerKey = value => String(value ?? '').replace(/[\u00a0\u200e\u200f]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

const FIELDS = {
  'risorse': 'risorsa', 'risorsa': 'risorsa', 'ambito': 'ambito', 'specialità': 'specialita', 'specialita': 'specialita',
  'poste application': 'posteApplication', 'poste app': 'posteApplication', 'note': 'note',
  'risorse grade': 'risorsaGrade', 'risorse_grade': 'risorsaGrade', 'grade': 'grade', 'cdc': 'cdc', 'practice': 'practice', 'adrc': 'adrc', 'cor': 'cor',
  '% impegno': 'percImpegno', '%impegno': 'percImpegno', 'impegno': 'percImpegno',
  'corp id': 'corpId', 'corp_id': 'corpId', 'corpid': 'corpId',
  'e-mail address': 'email', 'email address': 'email', 'email': 'email', 'e-mail': 'email',
  'data ingresso': 'dataIngresso', 'data_ingresso': 'dataIngresso', 'ingresso': 'dataIngresso', 'data uscita': 'dataUscita', 'data_uscita': 'dataUscita', 'uscita': 'dataUscita',
};
export const fieldOf = header => FIELDS[headerKey(header)] || null;

const toText = content => {
  if (typeof content === 'string') return content;
  if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(content);
  return Buffer.from(content).toString('utf8');
};
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>') : null; };

// Le tabelle del file, con il foglio in cui stanno: [{ name, ref, sheet, totals }]. Un file senza tabelle (o un vecchio .xls) ne ha zero.
export function listTables(wb) {
  const files = wb?.files; if (!files) return [];
  const read = path => (files[path] ? toText(files[path].content) : '');
  const targetOf = (relsXml, id) => { const rel = [...relsXml.matchAll(/<Relationship\b[^>]*>/g)].map(m => m[0]).find(tag => attr(tag, 'Id') === id); return rel ? attr(rel, 'Target') : null; };
  const workbookRels = read('xl/_rels/workbook.xml.rels'); const sheetsXml = read('xl/workbook.xml');
  const sheetByFile = {};
  [...sheetsXml.matchAll(/<sheet\b[^>]*>/g)].forEach(match => { const target = targetOf(workbookRels, attr(match[0], 'r:id')); if (target) sheetByFile[target.replace(/^\/?(xl\/)?/, '').replace(/^\.\.\//, '')] = attr(match[0], 'name'); });
  const tables = [];
  Object.keys(files).filter(path => /^xl\/worksheets\/_rels\/[^/]+\.rels$/.test(path)).forEach(relsPath => {
    const sheetFile = relsPath.replace('xl/worksheets/_rels/', '').replace(/\.rels$/, '');
    const sheet = sheetByFile[`worksheets/${sheetFile}`]; if (!sheet) return;
    [...read(relsPath).matchAll(/<Relationship\b[^>]*>/g)].map(m => attr(m[0], 'Target')).filter(t => /tables\/[^/]+\.xml$/.test(t || '')).forEach(target => {
      const xml = read(`xl/tables/${target.split('/').pop()}`); const head = /<table\b[^>]*>/.exec(xml)?.[0]; if (!head) return;
      tables.push({ name: attr(head, 'name') || attr(head, 'displayName'), ref: attr(head, 'ref'), sheet, totals: Number(attr(head, 'totalsRowCount') || 0) });
    });
  });
  return tables;
}

// Due colonne con la stessa intestazione non si perdono: la seconda diventa «Nome (2)».
const uniqueHeaders = headers => { const seen = new Map(); return headers.map((raw, index) => { const base = String(raw ?? '').trim() || `Colonna ${index + 1}`; const key = base.toLowerCase(); const n = (seen.get(key) || 0) + 1; seen.set(key, n); return n === 1 ? base : `${base} (${n})`; }); };

const cellText = cell => { if (!cell || cell.t === 'e' || cell.v == null) return ''; return String(cell.w ?? cell.v).replace(/[\u200e\u200f]/g, '').trim(); };
const number = value => { if (typeof value === 'number') return value; const n = parseFloat(String(value ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isNaN(n) ? null : n; };
const isoDate = (value, parse) => (typeof value === 'number' ? parse(String(Math.floor(value))) : parse(value));

// Legge la tabella TEAM_LAVORO. Restituisce { rows, columns, extraColumns, skipped, table } oppure { error } con il motivo, scritto per chi legge.
export function readTeamTable(wb, parseDate) {
  const tables = listTables(wb);
  const table = tables.find(t => tableKey(t.name) === tableKey(TEAM_TABLE));
  if (!table) {
    const found = tables.map(t => t.name).filter(Boolean);
    return { error: !wb?.files ? `Il file non contiene la tabella «${TEAM_TABLE}»: serve un file .xlsx con quella tabella Excel.` : `Nel file non c'è la tabella «${TEAM_TABLE}». ${found.length ? `Le tabelle presenti sono: ${found.join(', ')}.` : 'Il file non contiene nessuna tabella Excel.'} Seleziona i dati del Team in Excel e dai alla tabella il nome ${TEAM_TABLE} (scheda «Progettazione tabella»).` };
  }
  const ws = wb.Sheets[table.sheet]; if (!ws || !table.ref) return { error: `La tabella «${TEAM_TABLE}» è nel foglio «${table.sheet}», ma il foglio non si legge.` };
  const range = XLSX.utils.decode_range(table.ref); const last = range.e.r - table.totals;
  const headerCells = []; for (let c = range.s.c; c <= range.e.c; c++) headerCells.push(cellText(ws[XLSX.utils.encode_cell({ r: range.s.r, c })]));
  const headers = uniqueHeaders(headerCells);
  const rows = []; let skipped = 0; const badDates = [];
  for (let r = range.s.r + 1; r <= last; r++) {
    const out = { risorsa: '', ambito: '', specialita: '', posteApplication: '', note: '', risorsaGrade: '', grade: '', cdc: '', practice: '', adrc: null, cor: null, percImpegno: 100, corpId: '', email: '', dataIngresso: null, dataUscita: null, extra: {} };
    let any = false;
    headers.forEach((header, index) => {
      const cell = ws[XLSX.utils.encode_cell({ r, c: range.s.c + index })]; const text = cellText(cell); if (text) any = true;
      const field = fieldOf(header);
      if (!field) { out.extra[header] = text; return; }       // anche se la cella e' vuota: la colonna c'e' e si puo' compilare dalla scheda
      if (!text) return;
      const raw = cell.v;
      if (field === 'adrc' || field === 'cor') out[field] = number(raw);
      else if (field === 'percImpegno') { const n = number(raw); out.percImpegno = n == null || n <= 0 ? 100 : n; }
      else if (field === 'dataIngresso' || field === 'dataUscita') { out[field] = isoDate(raw, parseDate); if (!out[field]) badDates.push({ row: r + 1, header, text }); }
      else out[field] = text;
    });
    if (!out.risorsa.trim()) { if (any) skipped += 1; continue; }
    badDates.forEach(d => { if (d.name === undefined && d.row === r + 1) d.name = out.risorsa; });
    rows.push(out);
  }
  const extraColumns = headers.filter(h => !fieldOf(h));
  return { rows, columns: headers.length, extraColumns, skipped, badDates: badDates.filter(d => d.name !== undefined), table: { name: table.name, sheet: table.sheet, ref: table.ref } };
}

// Il file letto dal browser (ArrayBuffer) → cartella di lavoro con le tabelle
export const readWorkbook = data => XLSX.read(data, { type: 'array', cellDates: false, bookFiles: true });
