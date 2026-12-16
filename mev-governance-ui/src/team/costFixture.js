import * as XLSX from 'xlsx';

// Un foglio «Costo Team» con la struttura del file vero, ridotta: piu' tabelle una sotto l'altra (una per ambito), ognuna con la sua intestazione;
// per ogni mese due colonne («SP»/«gg» = giornate, poi la data del mese = costo team); l'ambito scritto in UNA riga del blocco; righe di riepilogo («gg», «ToT», «Medio Mensile»).
// months: ['2026-03', '2026-04']; blocks: [{ ambito, ambitoRow: 0, people: [{ name, surname, first, email, grade, cor, days: { '2026-03': 7 } | 'ERR' }] }]
const serial = ym => Math.round((Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1) - Date.UTC(1899, 11, 30)) / 86400000);
export function buildCostWorkbook({ months = ['2026-03', '2026-04'], blocks, sheetName = 'Costo Team', extraSheets = {}, headerLabels = {}, withSummary = true, dateAsText = false }) {
  const rows = []; const err = (r, c) => ({ r, c });
  const errors = [];
  blocks.forEach(block => {
    const header = ['', headerLabels.ambito || 'Ambito', headerLabels.risorsa || 'Risorsa', 'Cognome', 'Nome', headerLabels.email || 'email', 'Grade', 'COR'];
    months.forEach(m => { header.push('SP'); header.push(dateAsText ? m : { __date: serial(m) }); });
    rows.push(header);
    block.people.forEach((p, pi) => {
      const line = ['', pi === (block.ambitoRow ?? 0) ? block.ambito : '', p.name, p.surname, p.first, p.email, p.grade, p.cor];
      months.forEach(m => {
        const v = p.days?.[m];
        if (v === 'ERR') { line.push({ __err: '#REF!' }); line.push({ __err: '#REF!' }); errors.push(err(rows.length, line.length - 2)); }
        else if (v === undefined) { line.push(''); line.push(''); }
        else { line.push(v); line.push(v * (p.cor || 0)); }
      });
      rows.push(line);
    });
    if (withSummary) { rows.push(['']); rows.push(['', '', '', '', '', '', '', 'gg']); rows.push(['', '', '', '', '', '', 'ToT', 0]); rows.push(['', '', 'Totale Servizi', '', '', '', '', '']); rows.push(['', '', 'Medio Mensile', '', '', '', '', '']); rows.push(['', '', 'ToT', '', '', '', 'x', 5]); rows.push(['']); }
    else rows.push(['']);
  });
  const ws = XLSX.utils.aoa_to_sheet(rows.map(r => r.map(c => (c && typeof c === 'object' ? '' : c))));
  rows.forEach((r, ri) => r.forEach((c, ci) => {
    if (c && typeof c === 'object' && c.__date) ws[XLSX.utils.encode_cell({ r: ri, c: ci })] = { t: 'n', v: c.__date, w: String(c.__date), z: 'mmm-yy' };
    if (c && typeof c === 'object' && c.__err) ws[XLSX.utils.encode_cell({ r: ri, c: ci })] = { t: 'e', v: 23, w: c.__err };
  }));
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: Math.max(...rows.map(r => r.length)) } });
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['altro']]), 'Prima');
  XLSX.utils.book_append_sheet(wb, ws, sheetName); Object.entries(extraSheets).forEach(([n, data]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), n));
  return wb;
}
export const person = (name, email, grade, cor, days) => { const [surname, ...rest] = name.split(' '); return { name, surname, first: rest.join(' '), email, grade, cor, days }; };
