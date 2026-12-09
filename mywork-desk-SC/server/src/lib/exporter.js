import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';

const FONT = path.resolve(new URL('../../assets/fonts/DejaVuSans.ttf', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const FONT_B = FONT.replace('DejaVuSans.ttf', 'DejaVuSans-Bold.ttf');

// CSV formula-injection guard: cells starting with = + - @ are prefixed with '
const safeCell = (v) => { const s = v == null ? '' : String(v); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };
const csvCell = (v) => { const s = safeCell(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** columns: [{key,label,width?,money?}]  rows: array of objects. format: csv | xlsx | pdf */
export async function sendTable(res, format, { title, columns, rows, filename, subtitle }) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
    return res.send('\ufeff' + [columns.map((c) => csvCell(c.label)).join(','), ...rows.map((r) => columns.map((c) => csvCell(r[c.key])).join(','))].join('\n'));
  }
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet(title.slice(0, 30));
    ws.columns = columns.map((c) => ({ header: c.label, key: c.key, width: c.width || 18 }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF162A5A' } };
    rows.forEach((r) => ws.addRow(Object.fromEntries(columns.map((c) => [c.key, typeof r[c.key] === 'string' ? safeCell(r[c.key]) : r[c.key]]))));
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
    await wb.xlsx.write(res); return res.end();
  }
  // pdf (landscape table)
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30 });
  const ok = fs.existsSync(FONT);
  const f = (b) => doc.font(ok ? (b ? FONT_B : FONT) : b ? 'Helvetica-Bold' : 'Helvetica');
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
  doc.pipe(res);
  f(true).fontSize(14).fillColor('#162A5A').text(title); if (subtitle) f(false).fontSize(8).fillColor('#64748B').text(subtitle);
  doc.moveDown(0.5);
  const W = 842 - 60, total = columns.reduce((s, c) => s + (c.width || 18), 0), cw = columns.map((c) => ((c.width || 18) / total) * W);
  const header = () => { let x = 30; const y = doc.y; doc.rect(30, y, W, 16).fill('#162A5A'); columns.forEach((c, i) => { f(true).fontSize(7).fillColor('#fff').text(c.label, x + 3, y + 4, { width: cw[i] - 6, lineBreak: false }); x += cw[i]; }); doc.y = y + 18; };
  header();
  rows.forEach((r, n) => {
    if (doc.y > 540) { doc.addPage(); header(); }
    let x = 30; const y = doc.y; if (n % 2) doc.rect(30, y - 1, W, 14).fill('#F1F5FB');
    columns.forEach((c, i) => { f(false).fontSize(7).fillColor('#1F2937').text(String(r[c.key] ?? ''), x + 3, y + 2, { width: cw[i] - 6, height: 10, ellipsis: true, lineBreak: false }); x += cw[i]; });
    doc.y = y + 14;
  });
  doc.end();
}
export const fmtParam = (q) => (['csv', 'xlsx', 'pdf'].includes(q) ? q : 'csv');
