import { days, fileStem, kindOf, summarize, MONTHS_IT } from './absenceModel';

const NAVY = [31, 56, 100]; const GREY = [231, 230, 230]; const DARK = [127, 127, 127]; const AMBER = [255, 192, 0]; const LINE = [191, 191, 191];
const rgb = hex => [0, 2, 4].map(i => parseInt(String(hex).replace('#', '').slice(i, i + 2), 16) || 0);
const lightText = color => (color[0] * 299 + color[1] * 587 + color[2] * 114) / 1000 < 140;

// Il testo che il PDF contiene, riga per riga: serve a verificare che e' lo stesso dei dati della pagina (e dell'Excel).
export function pdfModel(data, { now = new Date() } = {}) {
  const contract = data.contract || '';
  const subject = `${data.months[0].label} – ${data.months[data.months.length - 1].label}`;
  const stamp = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  return {
    title: 'Gestione Presenze', subtitle: [contract ? `Contratto ${contract}` : '', subject, `Aggiornato al ${stamp}`].filter(Boolean).join(' · '),
    fileName: `${fileStem(data.from, data.to)}.pdf`,
    months: data.months.map(month => ({ label: month.label, workingDays: month.workingDays, holidays: month.days.filter(d => d.holiday).map(d => `${d.day}: ${d.holiday}`), month })),
    summary: summarize(data.months, { withWorked: false }), legend: data.kinds,
  };
}

function legend(doc, y, kinds, left) {
  doc.setFontSize(7.5); doc.setTextColor(60); let x = left;
  const swatch = (text, color, label) => {
    doc.setFillColor(...color); doc.setDrawColor(...LINE); doc.rect(x, y - 3.4, 5.4, 4.2, 'FD'); doc.setTextColor(...(lightText(color) ? [255, 255, 255] : [30, 30, 30])); doc.setFont('helvetica', 'bold'); doc.text(text, x + 2.7, y - 0.3, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setTextColor(60); doc.text(label, x + 7, y); x += 9 + doc.getTextWidth(label) + 3;
  };
  kinds.forEach(k => swatch(k.code, rgb(k.color), `${k.label}${k.weight === 0.5 ? ' (mezza giornata)' : ''}`));
  swatch('F', AMBER, 'Festività'); swatch('', GREY, 'Fine settimana');
}

function footer(doc, page, total, stamp) {
  const w = doc.internal.pageSize.getWidth(); const h = doc.internal.pageSize.getHeight();
  doc.setFontSize(7.5); doc.setTextColor(120); doc.setFont('helvetica', 'normal'); doc.text(`Gestione Presenze · ${stamp}`, 10, h - 6); doc.text(`Pagina ${page} di ${total}`, w - 10, h - 6, { align: 'right' });
}

function monthPage(doc, entry, kinds, top) {
  const { month } = entry; const w = doc.internal.pageSize.getWidth(); const left = 10; const right = w - 10;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...NAVY); doc.text(month.label, left, top);
  const titleWidth = doc.getTextWidth(month.label);                                                   // misurato con il carattere del titolo, prima di cambiarlo
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(90); doc.text(`· ${month.workingDays} giorni lavorativi`, left + titleWidth + 3, top);
  const nameW = 46; const TOT = 13; const totalsW = 5 * TOT; const dayW = Math.min(6, (right - left - nameW - totalsW) / month.days.length); const gridW = nameW + dayW * month.days.length + totalsW;
  const rowH = 5.6; let y = top + 5;
  const cell = (x, yy, ww, hh, fill, text, opts = {}) => {
    if (fill) { doc.setFillColor(...fill); doc.rect(x, yy, ww, hh, 'F'); }
    doc.setDrawColor(...LINE); doc.setLineWidth(0.1); doc.rect(x, yy, ww, hh);
    if (text !== '' && text != null) { doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(opts.size || 7); doc.setTextColor(...(opts.color || [30, 30, 30])); doc.text(String(text), opts.align === 'left' ? x + 1.2 : x + ww / 2, yy + hh / 2 + 1.2, { align: opts.align === 'left' ? 'left' : 'center', maxWidth: ww - 1.4 }); }
  };
  // intestazione: giorno e lettera
  cell(left, y, nameW, rowH * 2, NAVY, 'Risorsa', { bold: true, color: [255, 255, 255], align: 'left', size: 7.5 });
  month.days.forEach((d, i) => {
    const x = left + nameW + i * dayW; const fill = d.holiday ? AMBER : d.weekend ? DARK : NAVY; const color = d.holiday ? [0, 0, 0] : [255, 255, 255];
    cell(x, y, dayW, rowH, fill, d.day, { bold: true, color, size: 6.5 }); cell(x, y + rowH, dayW, rowH, fill, d.weekday, { color, size: 5.5 });
  });
  ['Ferie e perm.', 'Recuperi', 'Patrono', 'Totale', 'Disponib.'].forEach((label, i) => cell(left + nameW + dayW * month.days.length + i * TOT, y, TOT, rowH * 2, NAVY, label, { bold: true, color: [255, 255, 255], size: 5.4 }));
  y += rowH * 2;
  let group = null;
  month.rows.forEach(row => {
    if (y + rowH > doc.internal.pageSize.getHeight() - 22) return;                                   // il resto va nella pagina successiva (vedi sotto)
    if (row.ambito !== group) { group = row.ambito; cell(left, y, gridW, 4.6, [242, 242, 242], row.ambito || 'Senza ambito', { bold: true, size: 6.5, align: 'left', color: [60, 60, 60] }); y += 4.6; }
    cell(left, y, nameW, rowH, null, row.name, { align: 'left', size: 7 });
    month.days.forEach((d, i) => {
      const code = row.cells[d.day]; const kind = code ? kindOf(kinds, code) : null; const x = left + nameW + i * dayW;
      if (kind) cell(x, y, dayW, rowH, rgb(kind.color), kind.code, { bold: true, size: 6.5, color: lightText(rgb(kind.color)) ? [255, 255, 255] : [30, 30, 30] });
      else if (d.holiday) cell(x, y, dayW, rowH, AMBER, 'F', { size: 6.5 }); else if (d.weekend) cell(x, y, dayW, rowH, GREY, ''); else cell(x, y, dayW, rowH, null, '');
    });
    const t = row.totals; [days(t.ferie), days(t.recuperi), days(t.patrono), days(t.assenze), days(t.available, { dash: false })].forEach((value, i) => cell(left + nameW + dayW * month.days.length + i * TOT, y, TOT, rowH, null, value, { bold: i >= 3, size: 7 }));
    y += rowH;
  });
  return y;
}

export async function buildAbsencesPdf(data, options = {}) {
  const { jsPDF } = await import('jspdf');
  const model = pdfModel(data, options); const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setProperties({ title: `${model.title} · ${model.subtitle}`, subject: 'Presenze e assenze delle risorse', creator: 'MEV Governance' });
  const stamp = model.subtitle.split(' · ').pop();
  // copertina del periodo + riepilogo (se piu' di un mese), poi un mese per pagina
  if (model.months.length > 1) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...NAVY); doc.text(`${model.title} · Riepilogo`, 10, 16);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90); doc.text(model.subtitle, 10, 22);
    const monthsList = model.months; const colW = Math.min(18, (297 - 20 - 70 - 22) / monthsList.length); let y = 28; const rowH = 5.4;
    const cell = (x, yy, ww, hh, fill, text, opts = {}) => { if (fill) { doc.setFillColor(...fill); doc.rect(x, yy, ww, hh, 'F'); } doc.setDrawColor(...LINE); doc.setLineWidth(0.1); doc.rect(x, yy, ww, hh); if (text !== '') { doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(opts.size || 7.5); doc.setTextColor(...(opts.color || [30, 30, 30])); doc.text(String(text), opts.align === 'left' ? x + 1.2 : x + ww / 2, yy + hh / 2 + 1.3, { align: opts.align === 'left' ? 'left' : 'center', maxWidth: ww - 1.4 }); } };
    cell(10, y, 70, rowH, NAVY, 'Risorsa', { bold: true, color: [255, 255, 255], align: 'left' });
    monthsList.forEach((m, i) => cell(80 + i * colW, y, colW, rowH, NAVY, `${MONTHS_IT[m.month.month - 1].slice(0, 3)} ${String(m.month.year).slice(2)}`, { bold: true, color: [255, 255, 255], size: 6.8 })); cell(80 + monthsList.length * colW, y, 22, rowH, NAVY, 'Totale', { bold: true, color: [255, 255, 255] }); y += rowH;
    model.summary.forEach(person => {
      if (y + rowH > 190) return;
      cell(10, y, 70, rowH, null, `${person.name}${person.ambito ? ` · ${person.ambito}` : ''}`, { align: 'left', size: 7 });
      monthsList.forEach((m, i) => cell(80 + i * colW, y, colW, rowH, null, person.perMonth[`${m.month.year}-${m.month.month}`] != null ? days(person.perMonth[`${m.month.year}-${m.month.month}`]) : '', { size: 7 }));
      cell(80 + monthsList.length * colW, y, 22, rowH, null, days(person.assenze), { bold: true }); y += rowH;
    });
    legend(doc, 200, model.legend, 10); doc.addPage();
  }
  model.months.forEach((entry, index) => {
    if (index > 0) doc.addPage();
    const y = monthPage(doc, entry, model.legend, 14);
    if (entry.holidays.length) { doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(90); doc.text(`Festività del mese: ${entry.holidays.join(' · ')}`, 10, y + 5, { maxWidth: 277 }); }
    legend(doc, 196, model.legend, 10);
  });
  const pages = doc.getNumberOfPages(); for (let i = 1; i <= pages; i++) { doc.setPage(i); footer(doc, i, pages, stamp); }
  return { doc, model };
}

export async function downloadAbsencesPdf(data, options = {}) {
  const { doc, model } = await buildAbsencesPdf(data, options);
  doc.save(model.fileName);
  return model;
}
