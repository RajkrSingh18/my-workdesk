import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zDate, zMonth, zTimeOpt, zPage, paginate, zReason } from '../lib/http.js';
import { toDate, toDateTime, todayStr, monthRange, hm, localMinutes, toStr } from '../lib/dates.js';
import { getProfile, monthView, loadMonth, lockedPayrollMonth, weekOffOf } from '../lib/attendanceService.js';
import { audited } from '../lib/audit.js';
import { recalcOpenRunsFor } from '../lib/payrollRuns.js';
import { requireRole, requirePerm, resolveTarget, selfOrId, staffOnly } from '../middleware/auth.js';
import { hasPermission } from '../lib/permissions.js';
import { notify, usersWithPermission } from '../lib/notify.js';

const r = Router();
export const STATUSES = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LATE', 'PAID_LEAVE', 'UNPAID_LEAVE', 'WEEKLY_OFF', 'HOLIDAY'];
const key = (userId, d) => ({ userId_date: { userId, date: toDate(d) } });
const ymd = (d) => (d ? toStr(d) : null);
const employed = (p, date) => (!p.joinDate || date >= ymd(p.joinDate)) && (!p.exitDate || date <= ymd(p.exitDate));

// ───────────── employee self service
r.get('/today', requireRole('EMPLOYEE'), async (req, res) => {
  const p = await getProfile(req.user.id);
  const record = await prisma.attendance.findUnique({ where: key(req.user.id, todayStr()) });
  res.json({ date: todayStr(), record, rules: { officeStart: p.officeStart, officeEnd: p.officeEnd, lateThreshold: p.lateThreshold, lateAllowance: p.lateAllowance } });
});

r.post('/check-in', requireRole('EMPLOYEE'), async (req, res) => {
  const uid = req.user.id, p = await getProfile(uid), date = todayStr(), now = new Date();
  if (!employed(p, date)) throw httpErr(400, 'Your employment is not active today');
  const ex = await prisma.attendance.findUnique({ where: key(uid, date) });
  if (ex?.checkIn) throw httpErr(400, 'You have already checked in today');
  if (ex?.leaveId) throw httpErr(400, 'Today is an approved leave. Cancel the leave first.');
  const { first } = monthRange(date.slice(0, 7));
  const prior = await prisma.attendance.count({ where: { userId: uid, isLate: true, date: { gte: first, lt: toDate(date) } } });
  const late = localMinutes(now) > hm(p.lateThreshold);
  let status = 'PRESENT', lateCount = 0;
  if (late) { lateCount = prior + 1; status = lateCount > p.lateAllowance ? 'HALF_DAY' : 'LATE'; }
  const data = { checkIn: now, isLate: late, lateCount, status };
  try {
    const rec = await audited(req, { action: 'ATTENDANCE_CHECK_IN', module: 'ATTENDANCE', target: { id: uid }, next: { date, status, checkIn: now.toISOString() } },
      (tx) => (ex ? tx.attendance.update({ where: { id: ex.id }, data }) : tx.attendance.create({ data: { userId: uid, date: toDate(date), ...data } })));
    res.json(rec);
  } catch (e) { if (e.code === 'P2002') throw httpErr(400, 'You have already checked in today'); throw e; } // unique(userId,date) blocks duplicates even under races
});

r.post('/check-out', requireRole('EMPLOYEE'), async (req, res) => {
  const ex = await prisma.attendance.findUnique({ where: key(req.user.id, todayStr()) });
  if (!ex?.checkIn) throw httpErr(400, 'Check in first');
  if (ex.checkOut) throw httpErr(400, 'You have already checked out today');
  const now = new Date();
  res.json(await audited(req, { action: 'ATTENDANCE_CHECK_OUT', module: 'ATTENDANCE', target: { id: req.user.id }, previous: { checkOut: null }, next: { date: todayStr(), checkOut: now.toISOString() } },
    (tx) => tx.attendance.update({ where: { id: ex.id }, data: { checkOut: now } })));
});

// month calendar / summary: own data, or any employee with attendance.view_all
r.get('/month', async (req, res) => {
  const { month, userId } = parse(z.object({ month: zMonth, userId: z.coerce.number().int().optional() }), req.query);
  const t = await resolveTarget(req, req.user.role === 'EMPLOYEE' ? req.user.id : (userId ?? req.user.id), req.user.role === 'EMPLOYEE' ? undefined : 'attendance.view_all');
  res.json(await monthView(t.id, month, t.profile, { isDemo: req.user.isDemo }));
});

// ───────────── correction requests
const corrSchema = z.object({ date: zDate, requestedStatus: z.enum(STATUSES), requestedIn: zTimeOpt, requestedOut: zTimeOpt, reason: zReason });
r.post('/corrections', requireRole('EMPLOYEE'), async (req, res) => {
  const b = parse(corrSchema, req.body), p = await getProfile(req.user.id);
  if (b.date > todayStr()) throw httpErr(400, 'Future dates cannot be corrected');
  if (!employed(p, b.date)) throw httpErr(400, 'That date is outside your employment period');
  if (await prisma.attendanceCorrection.findFirst({ where: { userId: req.user.id, date: toDate(b.date), status: 'PENDING' } })) throw httpErr(400, 'A correction request for this date is already pending');
  if (b.requestedIn && b.requestedOut && b.requestedOut <= b.requestedIn) throw httpErr(400, 'Check-out must be after check-in');
  const c = await audited(req, (x) => ({ action: 'ATTENDANCE_CORRECTION_REQUESTED', module: 'ATTENDANCE', target: { id: req.user.id }, next: { id: x.id, ...b }, reason: b.reason }),
    (tx) => tx.attendanceCorrection.create({ data: { userId: req.user.id, date: toDate(b.date), requestedStatus: b.requestedStatus, requestedIn: b.requestedIn || null, requestedOut: b.requestedOut || null, reason: b.reason } }));
  await notify(await usersWithPermission('attendance.edit', req.user.isDemo), { type: 'ATTENDANCE_CORRECTION', title: 'Attendance correction submitted', body: `${req.user.name} – ${b.date}`, link: '/hr/attendance' });
  res.json(c);
});
r.get('/corrections/mine', requireRole('EMPLOYEE'), async (req, res) => {
  const rows = await prisma.attendanceCorrection.findMany({ where: { userId: req.user.id }, orderBy: { id: 'desc' }, take: 100 });
  res.json(rows.map((c) => ({ ...c, date: ymd(c.date) })));
});
r.post('/corrections/:id/cancel', requireRole('EMPLOYEE'), async (req, res) => {
  const c = await prisma.attendanceCorrection.findFirst({ where: { id: Number(req.params.id), userId: req.user.id } });
  if (!c || c.status !== 'PENDING') throw httpErr(400, 'Only your pending requests can be cancelled');
  await audited(req, { action: 'ATTENDANCE_CORRECTION_CANCELLED', module: 'ATTENDANCE', target: { id: req.user.id }, previous: { status: 'PENDING' }, next: { status: 'CANCELLED', id: c.id } }, (tx) => tx.attendanceCorrection.update({ where: { id: c.id }, data: { status: 'CANCELLED' } }));
  res.json({ ok: true });
});

// ───────────── HR / admin
const manualSchema = z.object({ userId: z.number().int(), date: zDate, status: z.enum(STATUSES), checkIn: zTimeOpt, checkOut: zTimeOpt, reason: zReason, note: z.string().max(500).optional() });

/** Shared by manual edits and approved corrections. Must run inside a transaction. */
export async function applyAttendance(tx, { target, b, actorId, isDemo }) {
  const p = target.profile, uid = target.id;
  if (b.date > todayStr()) throw httpErr(400, 'Future dates cannot be marked');
  if (!employed(p, b.date)) throw httpErr(400, 'That date is outside the employee\'s employment period (before joining or after exit)');
  const ex = await tx.attendance.findUnique({ where: key(uid, b.date) });
  const newIn = b.checkIn ? toDateTime(b.date, b.checkIn) : null, newOut = b.checkOut ? toDateTime(b.date, b.checkOut) : null;
  if (newIn && newOut && newOut <= newIn) throw httpErr(400, 'Check-out must be after check-in');
  const isLate = b.status === 'LATE' || (!!b.checkIn && hm(b.checkIn) > hm(p.lateThreshold) && ['PRESENT', 'LATE', 'HALF_DAY'].includes(b.status));
  const { first } = monthRange(b.date.slice(0, 7));
  const prior = isLate ? await tx.attendance.count({ where: { userId: uid, isLate: true, date: { gte: first, lt: toDate(b.date) } } }) : 0;
  const data = { status: b.status, checkIn: newIn, checkOut: newOut, isLate, lateCount: isLate ? prior + 1 : 0, note: b.note || null, leaveId: null };
  const rec = ex ? await tx.attendance.update({ where: { id: ex.id }, data }) : await tx.attendance.create({ data: { userId: uid, date: toDate(b.date), ...data } });
  await tx.attendanceAdjustment.create({ data: { userId: uid, date: toDate(b.date), oldStatus: ex?.status ?? null, newStatus: b.status, oldIn: ex?.checkIn ?? null, newIn, oldOut: ex?.checkOut ?? null, newOut, reason: b.reason, changedById: actorId } });
  await recalcOpenRunsFor(tx, uid, b.date.slice(0, 7)); // keep draft/review payroll consistent
  const locked = await lockedPayrollMonth(uid, b.date.slice(0, 7), tx);
  return { rec, ex, locked: !!locked };
}
const snap = (a) => (a ? { status: a.status, checkIn: a.checkIn?.toISOString() ?? null, checkOut: a.checkOut?.toISOString() ?? null } : null);

r.post('/manual', staffOnly, async (req, res) => {
  const b = parse(manualSchema, req.body);
  const exists = await prisma.attendance.findUnique({ where: key(b.userId, b.date) });
  const t = await resolveTarget(req, b.userId, exists ? 'attendance.edit' : 'attendance.create');
  if (exists && !hasPermission(req.user, 'attendance.edit')) throw httpErr(403, 'You do not have permission to do this');
  let out;
  await audited(req, () => ({ action: exists ? 'ATTENDANCE_EDITED' : 'ATTENDANCE_CREATED', module: 'ATTENDANCE', target: { id: t.id }, previous: snap(out.ex) && { date: b.date, ...snap(out.ex) }, next: { date: b.date, status: b.status, checkIn: out.rec.checkIn?.toISOString() ?? null, checkOut: out.rec.checkOut?.toISOString() ?? null }, reason: b.reason }),
    async (tx) => { out = await applyAttendance(tx, { target: t, b, actorId: req.user.id }); return out; });
  res.json({ ...out.rec, payrollRevisionRequired: out.locked });
});

r.get('/adjustments', staffOnly, requirePerm('attendance.view_all'), async (req, res) => {
  const q = parse(z.object({ userId: z.coerce.number().int().optional() }), req.query);
  const rows = await prisma.attendanceAdjustment.findMany({ where: { user: { isDemo: req.user.isDemo }, ...(q.userId ? { userId: q.userId } : {}) }, orderBy: { id: 'desc' }, take: 200, include: { user: { include: { profile: { select: { name: true, employeeCode: true } } } } } });
  const actors = await prisma.employeeProfile.findMany({ where: { userId: { in: [...new Set(rows.map((x) => x.changedById).filter(Boolean))] } }, select: { userId: true, name: true } });
  const nm = new Map(actors.map((a) => [a.userId, a.name]));
  res.json(rows.map((a) => ({ ...a, date: ymd(a.date), employee: a.user.profile?.name, employeeCode: a.user.profile?.employeeCode, changedBy: nm.get(a.changedById) || null, user: undefined })));
});
// own history (employee)
r.get('/adjustments/mine', requireRole('EMPLOYEE'), async (req, res) => {
  const rows = await prisma.attendanceAdjustment.findMany({ where: { userId: req.user.id }, orderBy: { id: 'desc' }, take: 100 });
  res.json(rows.map((a) => ({ ...a, date: ymd(a.date) })));
});

// everybody's status for one date or a month (filters: employee, department)
r.get('/all', staffOnly, requirePerm('attendance.view_all'), async (req, res) => {
  const q = parse(zPage.extend({ date: zDate.optional(), month: zMonth.optional(), userId: z.coerce.number().int().optional(), departmentId: z.coerce.number().int().optional(), status: z.string().optional() }), req.query);
  const where = { user: { isDemo: req.user.isDemo, deletedAt: null, ...(req.user.role === 'HR' ? { role: 'EMPLOYEE' } : {}), ...(q.departmentId ? { profile: { is: { departmentId: q.departmentId } } } : {}) }, ...(q.userId ? { userId: q.userId } : {}), ...(q.status ? { status: q.status } : {}) };
  if (q.date) where.date = toDate(q.date); else if (q.month) { const { first, last } = monthRange(q.month); where.date = { gte: first, lte: last }; } else where.date = toDate(todayStr());
  const [total, rows] = await Promise.all([prisma.attendance.count({ where }), prisma.attendance.findMany({ where, orderBy: [{ date: 'desc' }, { userId: 'asc' }], ...paginate(q), include: { user: { include: { profile: { include: { department: true } } } } } })]);
  res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map((a) => ({ id: a.id, userId: a.userId, employee: a.user.profile?.name, employeeCode: a.user.profile?.employeeCode, department: a.user.profile?.department?.name || null, date: ymd(a.date), status: a.status, checkIn: a.checkIn, checkOut: a.checkOut, isLate: a.isLate, note: a.note })) });
});

// who is present / absent today (derived absent included)
r.get('/daily', staffOnly, requirePerm('attendance.view_all'), async (req, res) => {
  const { date } = parse(z.object({ date: zDate.default(todayStr()) }), req.query);
  const users = await prisma.user.findMany({ where: { isDemo: req.user.isDemo, deletedAt: null, isActive: true, role: 'EMPLOYEE', profile: { isNot: null } }, include: { profile: { include: { department: true } } } });
  const recs = new Map((await prisma.attendance.findMany({ where: { date: toDate(date), userId: { in: users.map((u) => u.id) } } })).map((a) => [a.userId, a]));
  const hol = await prisma.holiday.findFirst({ where: { isDemo: req.user.isDemo, date: toDate(date) } });
  const dow = new Date(date + 'T00:00:00Z').getUTCDay();
  res.json(users.filter((u) => employed(u.profile, date)).map((u) => {
    const a = recs.get(u.id);
    let status = a?.status;
    if (!status) status = hol ? 'HOLIDAY' : weekOffOf(u.profile).includes(dow) ? 'WEEKLY_OFF' : date < todayStr() ? 'ABSENT' : 'NOT_MARKED';
    return { userId: u.id, employee: u.profile.name, employeeCode: u.profile.employeeCode, department: u.profile.department?.name || null, status, checkIn: a?.checkIn || null, checkOut: a?.checkOut || null, isLate: a?.isLate || false };
  }));
});

r.get('/corrections', staffOnly, requirePerm('attendance.view_all'), async (req, res) => {
  const q = parse(z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL']).default('PENDING') }), req.query);
  const rows = await prisma.attendanceCorrection.findMany({ where: { user: { isDemo: req.user.isDemo, ...(req.user.role === 'HR' ? { role: 'EMPLOYEE' } : {}) }, ...(q.status !== 'ALL' ? { status: q.status } : {}) }, orderBy: { id: 'desc' }, take: 200, include: { user: { include: { profile: { select: { name: true, employeeCode: true } } } } } });
  res.json(rows.map((c) => ({ ...c, date: ymd(c.date), employee: c.user.profile?.name, employeeCode: c.user.profile?.employeeCode, user: undefined })));
});

r.post('/corrections/:id/review', staffOnly, requirePerm('attendance.edit'), async (req, res) => {
  const b = parse(z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional() }), req.body);
  const c = await prisma.attendanceCorrection.findFirst({ where: { id: Number(req.params.id), user: { isDemo: req.user.isDemo } } });
  if (!c || c.status !== 'PENDING') throw httpErr(404, 'Request not found or already reviewed');
  const t = await resolveTarget(req, c.userId, 'attendance.edit');
  if (!b.approve && !b.note) throw httpErr(400, 'Please give a reason for rejecting');
  let out;
  await audited(req, () => ({ action: b.approve ? 'ATTENDANCE_CORRECTION_APPROVED' : 'ATTENDANCE_CORRECTION_REJECTED', module: 'ATTENDANCE', target: { id: t.id },
    previous: b.approve && out ? { date: ymd(c.date), ...snap(out.ex) } : { status: 'PENDING' }, next: b.approve ? { date: ymd(c.date), status: c.requestedStatus, checkIn: c.requestedIn, checkOut: c.requestedOut } : { status: 'REJECTED' }, reason: b.note || c.reason }),
    async (tx) => {
      await tx.attendanceCorrection.update({ where: { id: c.id }, data: { status: b.approve ? 'APPROVED' : 'REJECTED', reviewedById: req.user.id, reviewNote: b.note || null, reviewedAt: new Date() } });
      if (b.approve) out = await applyAttendance(tx, { target: t, b: { date: ymd(c.date), status: c.requestedStatus, checkIn: c.requestedIn, checkOut: c.requestedOut, reason: `Correction approved: ${c.reason}` }, actorId: req.user.id });
      await notify(t.id, { type: 'ATTENDANCE_CORRECTION', title: `Attendance correction ${b.approve ? 'approved' : 'rejected'}`, body: `${ymd(c.date)}${b.note ? ' – ' + b.note : ''}`, link: '/attendance' }, tx);
    });
  res.json({ ok: true, payrollRevisionRequired: !!out?.locked });
});

export default r;
