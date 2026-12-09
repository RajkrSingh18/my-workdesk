import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { parse, zDate, zMonth, httpErr } from '../lib/http.js';
import { toDate, toStr, monthRange } from '../lib/dates.js';
import { J } from '../lib/jsonf.js';
import { sendTable, fmtParam } from '../lib/exporter.js';
import { audited } from '../lib/audit.js';
import { hasPermission } from '../lib/permissions.js';
import { loadMonth, attendanceSummary } from '../lib/attendanceService.js';
import { paidFor } from '../lib/payrollService.js';
import { requireRole, requirePerm, staffOnly, deny } from '../middleware/auth.js';

const r = Router();
const ymd = toStr;
const fmt = (q) => fmtParam(q.format);
const FORMATS = z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json');

// Every report returns JSON for the screen or a file for export. Export needs reports.export; viewing needs reports.view or the module permission.
async function respond(req, res, q, { title, columns, rows, perm, filename }) {
  if (q.format === 'json') return res.json({ title, columns, rows });
  if (!hasPermission(req.user, 'reports.export')) deny(req, 'reports.export');
  await audited(req, { action: 'REPORT_EXPORTED', module: 'REPORT', next: { report: title, rows: rows.length, format: q.format } }, async () => {});
  await sendTable(res, q.format, { title, columns, rows, filename, subtitle: `Generated ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` });
}

// ── Employee: own reports only (nothing here accepts a userId)
const mine = Router();
mine.use(requireRole('EMPLOYEE'));
mine.get('/attendance', async (req, res) => {
  const q = parse(z.object({ month: zMonth, format: FORMATS }), req.query);
  const me = await prisma.user.findUnique({ where: { id: req.user.id }, include: { profile: true } });
  const m = await loadMonth(me.id, q.month, me.profile, { isDemo: me.isDemo });
  const rows = m.days.map((d) => ({ date: d.date, status: d.status || '-', checkIn: d.checkIn ? new Date(d.checkIn).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) : '', checkOut: d.checkOut ? new Date(d.checkOut).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) : '', hours: d.hours ?? '', late: d.isLate ? 'Yes' : '' }));
  await respondSelf(req, res, q, { title: `My attendance ${q.month}`, filename: `my-attendance-${q.month}`, rows, columns: [{ key: 'date', label: 'Date' }, { key: 'status', label: 'Status' }, { key: 'checkIn', label: 'Check in' }, { key: 'checkOut', label: 'Check out' }, { key: 'hours', label: 'Hours' }, { key: 'late', label: 'Late' }] });
});
mine.get('/leaves', async (req, res) => {
  const q = parse(z.object({ format: FORMATS }), req.query);
  const rows = (await prisma.leaveRequest.findMany({ where: { userId: req.user.id }, orderBy: { startDate: 'desc' } })).map((l) => ({ from: ymd(l.startDate), to: ymd(l.endDate), type: l.category, dayType: l.dayType, status: l.status, reason: l.reason }));
  await respondSelf(req, res, q, { title: 'My leaves', filename: 'my-leaves', rows, columns: [{ key: 'from', label: 'From' }, { key: 'to', label: 'To' }, { key: 'type', label: 'Type' }, { key: 'dayType', label: 'Day type' }, { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason', width: 30 }] });
});
const respondSelf = async (req, res, q, o) => (q.format === 'json' ? res.json({ title: o.title, columns: o.columns, rows: o.rows }) : sendTable(res, q.format, { ...o, subtitle: req.user.name }));
r.use('/my', mine);

// ── Staff reports
r.use(staffOnly);
const deptFilter = (q, req) => ({ isDemo: req.user.isDemo, deletedAt: null, role: 'EMPLOYEE', ...(q.departmentId ? { profile: { is: { departmentId: q.departmentId } } } : {}) });

r.get('/attendance-monthly', requirePerm('attendance.view_all'), requirePerm('reports.view'), async (req, res) => {
  const q = parse(z.object({ month: zMonth, departmentId: z.coerce.number().int().optional(), userId: z.coerce.number().int().optional(), format: FORMATS }), req.query);
  const users = await prisma.user.findMany({ where: { ...deptFilter(q, req), ...(q.userId ? { id: q.userId } : {}), profile: { isNot: null } }, include: { profile: { include: { department: true } } }, orderBy: { id: 'asc' } });
  const rows = [];
  for (const u of users) {
    const m = await loadMonth(u.id, q.month, u.profile, { isDemo: u.isDemo }), s = attendanceSummary(m, u.profile, { gross: u.profile.monthlySalary, method: u.profile.salaryMethod });
    rows.push({ code: u.profile.employeeCode, name: u.profile.name, department: u.profile.department?.name || '-', present: s.present, absent: s.absent, half: s.half, late: s.lates, paidLeave: s.paidLeave, unpaidLeave: s.unpaidLeave, holidays: s.holidays, weekOffs: s.weekOffs });
  }
  await respond(req, res, q, { title: `Monthly attendance ${q.month}`, filename: `attendance-${q.month}`, rows, columns: [{ key: 'code', label: 'Emp ID', width: 9 }, { key: 'name', label: 'Employee', width: 20 }, { key: 'department', label: 'Department', width: 16 }, ...['present', 'absent', 'half', 'late', 'paidLeave', 'unpaidLeave', 'holidays', 'weekOffs'].map((k) => ({ key: k, label: k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()), width: 9 }))] });
});

r.get('/payroll', requirePerm('salary.view_all'), requirePerm('reports.view'), async (req, res) => {
  const q = parse(z.object({ month: zMonth, version: z.coerce.number().int().optional(), format: FORMATS }), req.query);
  const run = await prisma.payrollRun.findFirst({ where: { month: q.month, isDemo: req.user.isDemo, ...(q.version ? { version: q.version } : { status: { not: 'SUPERSEDED' } }) }, orderBy: { version: 'desc' }, include: { items: { include: { user: { include: { profile: { include: { department: true } } } } } } } });
  if (!run) throw httpErr(404, 'No payroll for this month');
  const rows = [];
  for (const it of run.items) { const paid = await paidFor(it.userId, run.month); rows.push({ code: it.user.profile.employeeCode, name: it.user.profile.name, department: it.user.profile.department?.name || '-', gross: it.gross, deductions: it.totalDeductions, net: it.net, paid, pending: it.net - paid, status: run.status }); }
  rows.push({ code: '', name: 'TOTAL', department: '', gross: rows.reduce((s, x) => s + x.gross, 0), deductions: rows.reduce((s, x) => s + x.deductions, 0), net: rows.reduce((s, x) => s + x.net, 0), paid: rows.reduce((s, x) => s + x.paid, 0), pending: rows.reduce((s, x) => s + x.pending, 0), status: '' });
  await respond(req, res, q, { title: `Payroll ${q.month} (v${run.version})`, filename: `payroll-${q.month}`, rows, columns: [{ key: 'code', label: 'Emp ID', width: 9 }, { key: 'name', label: 'Employee', width: 20 }, { key: 'department', label: 'Department', width: 16 }, { key: 'gross', label: 'Gross', width: 12 }, { key: 'deductions', label: 'Deductions', width: 12 }, { key: 'net', label: 'Net', width: 12 }, { key: 'paid', label: 'Paid', width: 12 }, { key: 'pending', label: 'Pending', width: 12 }, { key: 'status', label: 'Status', width: 14 }] });
});

r.get('/payments', requirePerm('salary.view_all'), requirePerm('reports.view'), async (req, res) => {
  const q = parse(z.object({ from: zDate, to: zDate, format: FORMATS }), req.query);
  const pays = await prisma.salaryPayment.findMany({ where: { paidOn: { gte: toDate(q.from), lte: toDate(q.to) }, user: { isDemo: req.user.isDemo } }, orderBy: { paidOn: 'asc' }, include: { user: { include: { profile: true } } } });
  const rows = pays.map((p) => ({ date: ymd(p.paidOn), code: p.user.profile?.employeeCode, name: p.user.profile?.name, month: p.month, amount: p.amount, mode: p.mode || '', reference: p.reference || '' }));
  await respond(req, res, q, { title: `Payments ${q.from} to ${q.to}`, filename: 'payments', rows, columns: [{ key: 'date', label: 'Paid on' }, { key: 'code', label: 'Emp ID' }, { key: 'name', label: 'Employee', width: 20 }, { key: 'month', label: 'Salary month' }, { key: 'amount', label: 'Amount' }, { key: 'mode', label: 'Mode' }, { key: 'reference', label: 'Reference', width: 20 }] });
});

r.get('/leaves', requirePerm('leave.view_all'), requirePerm('reports.view'), async (req, res) => {
  const q = parse(z.object({ year: z.coerce.number().int().default(new Date().getFullYear()), format: FORMATS }), req.query);
  const ls = await prisma.leaveRequest.findMany({ where: { startDate: { gte: toDate(`${q.year}-01-01`), lte: toDate(`${q.year}-12-31`) }, user: { isDemo: req.user.isDemo } }, orderBy: { startDate: 'desc' }, include: { user: { include: { profile: true } } } });
  const rows = ls.map((l) => ({ code: l.user.profile?.employeeCode, name: l.user.profile?.name, type: l.category, from: ymd(l.startDate), to: ymd(l.endDate), dayType: l.dayType, paid: l.isPaid ? 'Paid' : 'Unpaid', status: l.status }));
  await respond(req, res, q, { title: `Leaves ${q.year}`, filename: `leaves-${q.year}`, rows, columns: ['code', 'name', 'type', 'from', 'to', 'dayType', 'paid', 'status'].map((k) => ({ key: k, label: k[0].toUpperCase() + k.slice(1) })) });
});

r.get('/salary-revisions', requirePerm('salary.view_all'), requirePerm('reports.view'), async (req, res) => {
  const q = parse(z.object({ format: FORMATS }), req.query);
  const rs = await prisma.salaryRevision.findMany({ where: { user: { isDemo: req.user.isDemo } }, orderBy: { id: 'desc' }, take: 2000, include: { user: { include: { profile: true } } } });
  const rows = rs.map((x) => ({ code: x.user.profile?.employeeCode, name: x.user.profile?.name, effective: ymd(x.effectiveFrom), previous: x.previousGross ?? '', gross: x.monthlyGross, status: x.status, reason: x.reason }));
  await respond(req, res, q, { title: 'Salary revisions', filename: 'salary-revisions', rows, columns: [{ key: 'code', label: 'Emp ID' }, { key: 'name', label: 'Employee', width: 20 }, { key: 'effective', label: 'Effective' }, { key: 'previous', label: 'Previous gross' }, { key: 'gross', label: 'New gross' }, { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason', width: 28 }] });
});

r.get('/departments', requirePerm('reports.view'), async (req, res) => {
  const q = parse(z.object({ format: FORMATS }), req.query);
  const ds = await prisma.department.findMany({ include: { profiles: { where: { user: { isDemo: req.user.isDemo, role: 'EMPLOYEE', deletedAt: null } }, select: { user: { select: { isActive: true } } } } } });
  const rows = ds.map((d) => ({ department: d.name, total: d.profiles.length, active: d.profiles.filter((p) => p.user.isActive).length, inactive: d.profiles.filter((p) => !p.user.isActive).length }));
  await respond(req, res, q, { title: 'Department report', filename: 'departments', rows, columns: [{ key: 'department', label: 'Department', width: 24 }, { key: 'total', label: 'Total' }, { key: 'active', label: 'Active' }, { key: 'inactive', label: 'Inactive' }] });
});

r.get('/worklogs', requirePerm('worklog.view_all'), requirePerm('reports.view'), async (req, res) => {
  const q = parse(z.object({ from: zDate, to: zDate, userId: z.coerce.number().int().optional(), format: FORMATS }), req.query);
  const ws = await prisma.workLog.findMany({ where: { workDate: { gte: toDate(q.from), lte: toDate(q.to) }, user: { isDemo: req.user.isDemo, role: 'EMPLOYEE' }, ...(q.userId ? { userId: q.userId } : {}) }, orderBy: { workDate: 'desc' }, take: 5000, include: { user: { include: { profile: true } } } });
  const rows = ws.map((w) => ({ date: ymd(w.workDate), code: w.user.profile?.employeeCode, name: w.user.profile?.name, title: w.title, time: [w.startTime, w.endTime].filter(Boolean).join(' - '), status: w.status, review: w.reviewStatus }));
  await respond(req, res, q, { title: 'Work logs', filename: 'worklogs', rows, columns: [{ key: 'date', label: 'Date' }, { key: 'code', label: 'Emp ID' }, { key: 'name', label: 'Employee', width: 18 }, { key: 'title', label: 'Work', width: 30 }, { key: 'time', label: 'Time' }, { key: 'status', label: 'Status' }, { key: 'review', label: 'Review' }] });
});

export default r;
