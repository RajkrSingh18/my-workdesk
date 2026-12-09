import { Router } from 'express';
import prisma from '../lib/prisma.js';
import { toDate, todayStr, toStr } from '../lib/dates.js';
import { hasPermission } from '../lib/permissions.js';
import { getProfile } from '../lib/attendanceService.js';
import { calculateEmployee, paidFor } from '../lib/payrollService.js';

const r = Router();
const ymd = toStr;

r.get('/', async (req, res) => {
  const u = req.user, today = todayStr(), month = today.slice(0, 7), scope = { isDemo: u.isDemo, deletedAt: null };
  if (u.role === 'EMPLOYEE') {
    const me = await prisma.user.findUnique({ where: { id: u.id }, include: { profile: true } });
    const [rec, pendingLeaves, pendingCorr, unread, est, latest] = await Promise.all([
      prisma.attendance.findUnique({ where: { userId_date: { userId: u.id, date: toDate(today) } } }),
      prisma.leaveRequest.count({ where: { userId: u.id, status: 'PENDING' } }), prisma.attendanceCorrection.count({ where: { userId: u.id, status: 'PENDING' } }),
      prisma.notification.count({ where: { userId: u.id, readAt: null } }), calculateEmployee(me, month),
      prisma.payslip.findFirst({ where: { userId: u.id, superseded: false }, orderBy: { month: 'desc' }, include: { item: true } }),
    ]);
    return res.json({ role: 'EMPLOYEE', today: { date: today, status: rec?.status || null, checkIn: rec?.checkIn || null, checkOut: rec?.checkOut || null }, pendingLeaves, pendingCorrections: pendingCorr, unread,
      thisMonth: est.skipped ? null : { gross: est.grossEarnings, deductions: est.totalDeductions, estimatedNet: est.net, attendance: { present: est.snapshot.attendance.present, absent: est.snapshot.attendance.absent, lates: est.snapshot.attendance.lates, half: est.snapshot.attendance.half } },
      latestPayslip: latest ? { id: latest.id, month: latest.month, net: latest.item.net, paid: await paidFor(u.id, latest.month) } : null });
  }
  const can = (p) => hasPermission(u, p);
  const empWhere = { ...scope, role: 'EMPLOYEE' };
  const out = { role: u.role, permissions: [...u.permissions] };
  const jobs = {};
  if (can('employee.view') || can('reports.view')) {
    jobs.total = prisma.user.count({ where: empWhere }); jobs.active = prisma.user.count({ where: { ...empWhere, isActive: true } }); jobs.inactive = prisma.user.count({ where: { ...empWhere, isActive: false } });
  }
  if (can('attendance.view_all')) {
    jobs.present = prisma.attendance.count({ where: { date: toDate(today), user: empWhere, status: { in: ['PRESENT', 'LATE', 'HALF_DAY'] } } });
    jobs.late = prisma.attendance.count({ where: { date: toDate(today), user: empWhere, isLate: true } });
    jobs.onLeave = prisma.attendance.count({ where: { date: toDate(today), user: empWhere, status: { in: ['PAID_LEAVE', 'UNPAID_LEAVE'] } } });
    jobs.pendingCorrections = prisma.attendanceCorrection.count({ where: { status: 'PENDING', user: scope } });
  }
  if (can('leave.view_all')) jobs.pendingLeaves = prisma.leaveRequest.count({ where: { status: 'PENDING', user: scope } });
  if (can('salary.view_all')) {
    jobs.openPayroll = prisma.payrollRun.count({ where: { isDemo: u.isDemo, status: { in: ['DRAFT', 'HR_REVIEW', 'APPROVED'] } } });
    jobs.pendingSalaryRevisions = prisma.salaryRevision.count({ where: { status: 'PENDING', user: scope } });
  }
  if (can('documents.manage')) jobs.expiringDocs = prisma.document.count({ where: { deletedAt: null, user: scope, expiryDate: { not: null, lte: new Date(Date.now() + 30 * 86400000) } } });
  const keys = Object.keys(jobs), vals = await Promise.all(Object.values(jobs));
  keys.forEach((k, i) => { out[k] = vals[i]; });
  if (out.present != null && out.active != null) {
    const holiday = await prisma.holiday.findFirst({ where: { isDemo: u.isDemo, date: toDate(today) } });
    const dow = new Date(today + 'T00:00:00Z').getUTCDay();
    out.absent = holiday || dow === 0 ? 0 : Math.max(0, out.active - out.present - (out.onLeave || 0));
  }
  if (can('salary.view_all')) {
    const run = await prisma.payrollRun.findFirst({ where: { isDemo: u.isDemo, status: { not: 'SUPERSEDED' } }, orderBy: [{ month: 'desc' }, { version: 'desc' }], include: { items: { select: { userId: true, net: true } } } });
    if (run) {
      let pending = 0; for (const it of run.items) pending += Math.max(0, it.net - (await paidFor(it.userId, run.month)));
      out.payroll = { month: run.month, status: run.status, totalNet: run.items.reduce((s, i) => s + i.net, 0), pendingPayments: ['DRAFT', 'HR_REVIEW', 'APPROVED'].includes(run.status) ? null : pending };
    }
  }
  out.announcements = await prisma.announcement.findMany({ where: { isDemo: u.isDemo, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { id: 'desc' }, take: 3, select: { id: true, title: true, body: true, createdAt: true } });
  if (u.role === 'SUPER_ADMIN' && !u.isDemo) {
    const since = new Date(Date.now() - 86400000);
    out.security = { failedLogins24h: await prisma.securityLog.count({ where: { eventType: 'LOGIN_FAILED', createdAt: { gte: since } } }), unauthorized24h: await prisma.securityLog.count({ where: { eventType: { in: ['UNAUTHORIZED_ACCESS', 'IDOR_ATTEMPT'] }, createdAt: { gte: since } } }) };
  }
  res.json(out);
});

// small time-series for charts (attendance of last 14 days, department headcount)
r.get('/charts', async (req, res) => {
  const u = req.user; if (u.role === 'EMPLOYEE') return res.json({});
  if (!(u.role === 'SUPER_ADMIN' || u.permissions.has('attendance.view_all') || u.permissions.has('reports.view'))) return res.json({});
  const days = []; for (let i = 13; i >= 0; i--) days.push(new Date(Date.now() - i * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
  const rows = await prisma.attendance.groupBy({ by: ['date', 'status'], where: { date: { gte: toDate(days[0]) }, user: { isDemo: u.isDemo, role: 'EMPLOYEE' } }, _count: { _all: true } });
  const series = days.map((d) => { const o = { date: d.slice(5), present: 0, late: 0, leave: 0, half: 0 }; for (const x of rows) if (ymd(x.date) === d) { if (x.status === 'PRESENT') o.present += x._count._all; else if (x.status === 'LATE') o.late += x._count._all; else if (x.status === 'HALF_DAY') o.half += x._count._all; else if (x.status.includes('LEAVE')) o.leave += x._count._all; } return o; });
  res.json({ attendance: series });
});
export default r;
