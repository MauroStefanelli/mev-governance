import * as XLSX from 'xlsx';
import JSZip from 'jszip';

// File .xlsx VERO con una o piu' tabelle Excel, per i test: { sheets: [{ name, rows: [[...]], table?: { name, ref? } }] }. La prima riga della tabella e' l'intestazione.
const col = i => { let s = ''; for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s; return s; };
export async function buildWorkbook({ sheets }) {
  const wb = XLSX.utils.book_new();
  sheets.forEach(sheet => {
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows.map(row => row.map(cell => (cell && typeof cell === 'object' && cell.t === 'e' ? null : cell))), { cellDates: false });
    sheet.rows.forEach((row, r) => row.forEach((cell, c) => { if (cell && typeof cell === 'object' && cell.t === 'e') ws[XLSX.utils.encode_cell({ r, c })] = { t: 'e', v: cell.v, w: cell.w }; }));   // cella con errore di Excel (#N/D...)
    XLSX.utils.book_append_sheet(wb, ws, sheet.name);
  });
  const zip = await JSZip.loadAsync(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  let tableNo = 0; const overrides = [];
  for (let i = 0; i < sheets.length; i++) {
    const sheet = sheets[i]; if (!sheet.table) continue; tableNo += 1;
    const width = Math.max(...sheet.rows.map(r => r.length)); const ref = sheet.table.ref || `A1:${col(width - 1)}${sheet.rows.length}`;
    const headers = sheet.rows[0].map((h, k) => `<tableColumn id="${k + 1}" name="${String(h ?? `Colonna${k + 1}`).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"/>`).join('');
    zip.file(`xl/tables/table${tableNo}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${tableNo}" name="${sheet.table.name}" displayName="${sheet.table.name}" ref="${ref}" totalsRowCount="${sheet.table.totals || 0}"><tableColumns count="${width}">${headers}</tableColumns></table>`);
    zip.file(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdT${tableNo}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table${tableNo}.xml"/></Relationships>`);
    const path = `xl/worksheets/sheet${i + 1}.xml`; let xml = await zip.file(path).async('string');
    xml = xml.replace('</worksheet>', `<tableParts count="1"><tablePart xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdT${tableNo}"/></tableParts></worksheet>`); zip.file(path, xml);
    overrides.push(`<Override PartName="/xl/tables/table${tableNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>`);
  }
  if (overrides.length) { let types = await zip.file('[Content_Types].xml').async('string'); types = types.replace('</Types>', `${overrides.join('')}</Types>`); zip.file('[Content_Types].xml', types); }
  return zip.generateAsync({ type: 'uint8array' });
}
