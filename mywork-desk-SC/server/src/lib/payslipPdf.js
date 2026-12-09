import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { amountInWords } from './amountWords.js';
import { fmtLongDate } from './dates.js';

const FONT_DIR = path.resolve(new URL('../../assets/fonts', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const REG = path.join(FONT_DIR, 'DejaVuSans.ttf'), BOLD = path.join(FONT_DIR, 'DejaVuSans-Bold.ttf');
const hasFonts = fs.existsSync(REG) && fs.existsSync(BOLD);
const NAVY = '#162A5A', ACCENT = '#2F4A8A', LIGHT = '#EEF2FA', GREY = '#64748B', LINE = '#D9E2F3';
const rupee = hasFonts ? '₹' : 'Rs. ';
export const money = (n) => `${rupee}${Math.round(n).toLocaleString('en-IN')}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/**
 * Renders a payslip into a PDFKit document.
 * data: { company, employee, item (snapshot), payslip:{payslipNo,version}, payment:{status,mode,paidOn,paid}, logoPath, preview }
 */
export function drawPayslip(doc, data) {
  const { company, employee: e, item, payslip, payment = {}, logoPath, preview } = data;
  const snap = item.snapshot;
  const F = (bold) => doc.font(hasFonts ? (bold ? BOLD : REG) : bold ? 'Helvetica-Bold' : 'Helvetica');
  const L = 40, R = 555, W = R - L;

  // header band
  doc.rect(0, 0, 595.28, 92).fill(NAVY);
  let textX = L;
  if (logoPath && fs.existsSync(logoPath)) { try { doc.image(logoPath, L, 18, { fit: [56, 56] }); textX = L + 68; } catch { /* ignore bad logo */ } }
  else { doc.roundedRect(L, 20, 52, 52, 8).fill(ACCENT); F(true).fontSize(22).fillColor('#fff').text((company.name || 'M').trim()[0].toUpperCase(), L, 34, { width: 52, align: 'center' }); textX = L + 66; }
  F(true).fontSize(16).fillColor('#fff').text(company.name || 'Company', textX, 20, { width: 330 });
  F(false).fontSize(8).fillColor('#C7D2EA').text([company.address, [company.phone, company.email].filter(Boolean).join('  |  '), company.gstin ? `GSTIN: ${company.gstin}` : ''].filter(Boolean).join('\n'), textX, 42, { width: 330 });
  F(true).fontSize(18).fillColor('#fff').text('PAYSLIP', 380, 20, { width: R - 380, align: 'right' });
  F(false).fontSize(10).fillColor('#C7D2EA').text(monthName(item.month), 380, 44, { width: R - 380, align: 'right' });
  F(false).fontSize(8).text(`No. ${payslip.payslipNo}${payslip.version > 1 ? `  (Revised v${payslip.version})` : ''}`, 380, 62, { width: R - 380, align: 'right' });

  // employee block
  let y = 108;
  doc.roundedRect(L, y, W, 78, 6).fill(LIGHT);
  const info = [
    ['Employee Name', e.name], ['Employee ID', e.employeeCode || '-'],
    ['Department', e.department || '-'], ['Designation', e.designation || '-'],
    ['Joining Date', e.joinDate ? fmtLongDate(e.joinDate + 'T00:00:00Z', 'UTC') : '-'], ['Employment Type', (e.employmentType || '-').replace('_', ' ')],
    ['Salary Month', monthName(item.month)], ['Payment Date', payment.paidOn ? fmtLongDate(payment.paidOn + 'T00:00:00Z', 'UTC') : 'Pending'],
  ];
  info.forEach(([k, v], i) => {
    const col = i % 2, row = Math.floor(i / 2), x = L + 12 + col * (W / 2), yy = y + 9 + row * 17;
    F(false).fontSize(8).fillColor(GREY).text(k, x, yy, { width: 90 });
    F(true).fontSize(9).fillColor(NAVY).text(String(v), x + 92, yy - 1, { width: W / 2 - 110 });
  });

  // attendance strip
  y += 90;
  const a = snap.attendance || {};
  const cells = [['Working days', a.scheduled ?? '-'], ['Paid days', a.totalDays != null ? Math.max(0, a.totalDays - (a.absent || 0) - (a.unpaidLeave || 0) - (a.notEmployed || 0) - (a.half || 0) * 0.5) : '-'], ['Present', a.present ?? '-'], ['Absent', a.absent ?? '-'], ['Paid leave', a.paidLeave ?? '-'], ['Unpaid leave', a.unpaidLeave ?? '-'], ['Half days', a.half ?? '-'], ['Holidays', a.holidays ?? '-']];
  const cw = W / cells.length;
  doc.roundedRect(L, y, W, 38, 6).lineWidth(0.7).strokeColor(LINE).stroke();
  cells.forEach(([k, v], i) => {
    F(true).fontSize(12).fillColor(NAVY).text(String(v), L + i * cw, y + 7, { width: cw, align: 'center' });
    F(false).fontSize(7).fillColor(GREY).text(k, L + i * cw, y + 24, { width: cw, align: 'center' });
  });

  // earnings | deductions tables
  y += 54;
  const half = (W - 16) / 2;
  const table = (title, rows, x, total, totalLabel) => {
    doc.rect(x, y, half, 20).fill(ACCENT);
    F(true).fontSize(9).fillColor('#fff').text(title, x + 8, y + 6); F(true).text('Amount', x, y + 6, { width: half - 8, align: 'right' });
    let yy = y + 20;
    rows.forEach((r, i) => {
      if (i % 2 === 0) doc.rect(x, yy, half, 19).fill('#F8FAFD');
      F(false).fontSize(8.5).fillColor('#1F2937').text(r.name, x + 8, yy + 5, { width: half - 90 });
      F(false).text(money(r.amount), x, yy + 5, { width: half - 8, align: 'right' });
      yy += 19;
    });
    return { yy, total, totalLabel, x };
  };
  const earn = snap.earnings.length ? snap.earnings : [{ name: '-', amount: 0 }];
  const ded = snap.deductions.length ? snap.deductions : [{ name: 'No deductions', amount: 0 }];
  const t1 = table('EARNINGS', earn, L, item.gross, 'Gross Earnings');
  const t2 = table('DEDUCTIONS', ded, L + half + 16, item.totalDeductions, 'Total Deductions');
  const endY = Math.max(t1.yy, t2.yy) + 4;
  for (const t of [t1, t2]) {
    doc.rect(t.x, endY, half, 22).fill(LIGHT);
    F(true).fontSize(9).fillColor(NAVY).text(t.totalLabel, t.x + 8, endY + 7); F(true).text(money(t.total), t.x, endY + 7, { width: half - 8, align: 'right' });
  }

  // net pay
  y = endY + 38;
  doc.roundedRect(L, y, W, 50, 8).fill(NAVY);
  F(false).fontSize(9).fillColor('#C7D2EA').text('NET SALARY PAYABLE', L + 16, y + 10);
  F(true).fontSize(20).fillColor('#fff').text(money(item.net), L + 16, y + 22);
  F(false).fontSize(8).fillColor('#C7D2EA').text(amountInWords(item.net), L + 190, y + 12, { width: W - 206, align: 'right' });
  const status = payment.status || 'PENDING';
  F(true).fontSize(9).fillColor(status === 'PAID' ? '#86EFAC' : '#FDE68A').text(`Payment status: ${status.replace('_', ' ')}${payment.mode ? `  |  Mode: ${payment.mode}` : ''}`, L + 190, y + 32, { width: W - 206, align: 'right' });

  // notes
  y += 66;
  const notes = [];
  if (a.method) notes.push(`Salary calculated on: ${a.method === 'FIXED_30' ? 'fixed 30-day month' : a.method === 'CALENDAR' ? 'actual calendar days' : 'actual working days'} (per day ${money(a.perDay || 0)}).`);
  (snap.adjustments || []).filter((x) => x.reason).forEach((x) => notes.push(`${x.label}: ${x.reason}`));
  if (notes.length) { F(false).fontSize(8).fillColor(GREY).text(notes.join('\n'), L, y, { width: W }); }

  // footer
  F(false).fontSize(7.5).fillColor(GREY).text('This is a system-generated payslip and does not require a signature.', L, 790, { width: W, align: 'center' });
  if (preview) { doc.save().rotate(-35, { origin: [300, 420] }); F(true).fontSize(70).fillColor('#94A3B8').opacity(0.12).text('PREVIEW', 120, 380); doc.restore().opacity(1); }
}

export function payslipStream(data) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `Payslip ${data.payslip.payslipNo}`, Author: data.company.name || 'MyWork Desk' } });
  drawPayslip(doc, data);
  doc.end();
  return doc;
}
export const payslipBuffer = (data) => new Promise((resolve, reject) => {
  const chunks = []; const doc = payslipStream(data);
  doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
});
