import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zDate, zMonth, zReason } from '../lib/http.js';
import { toDate, toStr, todayStr, monthRange, eachDay } from '../lib/dates.js';
import { syncLeave, weekOffOf } from '../lib/attendanceService.js';
import { recalcOpenRunsFor } from '../lib/payrollRuns.js';
import { audited } from '../lib/audit.js';
import { notify, usersWithPermission } from '../lib/notify.js';
import { requireRole, requirePerm, resolveTarget, staffOnly } from '../middleware/auth.js';

const r = Router();
const ymd = (d) => toStr(d);

/** Working days covered by a leave (weekly offs and company holidays are not counted) */
export const leaveDays = (l, profile, holidaySet) => {
  if (l.dayType === 'HALF') return 0.5;
  const off = weekOffOf(profile);
  return eachDay(ymd(l.startDate), ymd(l.endDate)).filter((d) => !off.includes(new Date(d + 'T00:00:00Z').getUTCDay()) && !holidaySet.has(d)).length;
};
const holidaySetFor = async (isDemo, from, to) => new Set((await prisma.holiday.findMany({ where: { isDemo, date: { gte: from, lte: to } } })).map((h) => ymd(h.date)));
const present = (l, p, hs) => ({ ...l, startDate: ymd(l.startDate), endDate: ymd(l.endDate), applicationDate: ymd(l.applicationDate), days: leaveDays(l, p, hs) });

async function balanceFor(user, year) {
  const types = await prisma.leaveType.findMany({ where: { isActive: true }, orderBy: { id: 'asc' } });
  const overrides = await prisma.leaveQuotaOverride.findMany({ where: { userId: user.id, year: { in: [year, year - 1] } } });
  const from = toDate(`${year - 1}-01-01`), to = toDate(`${year}-12-31`);
  const leaves = await prisma.leaveRequest.findMany({ where: { userId: user.id, status: { in: ['APPROVED', 'PENDING'] }, startDate: { gte: from, lte: to } } });
  const hs = await holidaySetFor(user.isDemo, from, to);
  const usedIn = (t, y, st) => leaves.filter((l) => l.category === t.name && l.status === st && l.startDate.getUTCFullYear() === y).reduce((s, l) => s + leaveDays(l, user.profile, hs), 0);
  const quotaFor = (t, y) => overrides.find((o) => o.leaveTypeId === t.id && o.year === y)?.quota ?? t.annualQuota;
  return types.map((t) => {
    const quota = quotaFor(t, year), carried = t.carryForward > 0 ? Math.min(t.carryForward, Math.max(0, quotaFor(t, year - 1) - usedIn(t, year - 1, 'APPROVED'))) : 0;
    const used = usedIn(t, year, 'APPROVED'), pending = usedIn(t, year, 'PENDING');
    return { leaveTypeId: t.id, name: t.name, isPaid: t.isPaid, unlimited: t.annualQuota === 0 && !t.isPaid, quota, carriedForward: carried, used, pending, available: t.annualQuota === 0 && !t.isPaid ? null : Math.max(0, quota + carried - used - pending) };
  });
}

// ───────────── types & policy
r.get('/types', async (_req, res) => res.json(await prisma.leaveType.findMany({ where: { isActive: true }, orderBy: { id: 'asc' } })));
const typeSchema = z.object({ name: z.string().trim().min(2).max(40), isPaid: z.boolean(), annualQuota: z.number().int().min(0).max(366), carryForward: z.number().int().min(0).max(366).default(0), allowHalfDay: z.boolean().default(true), isActive: z.boolean().default(true) });
r.post('/types', staffOnly, requirePerm('leave.manage_policy'), async (req, res) => {
  const b = parse(typeSchema, req.body);
  res.json(await audited(req, (t) => ({ action: 'LEAVE_TYPE_CREATED', module: 'LEAVE', next: { id: t.id, ...b } }), (tx) => tx.leaveType.create({ data: b }).catch((e) => { if (e.code === 'P2002') throw httpErr(400, 'Leave type already exists'); throw e; })));
});
r.put('/types/:id', staffOnly, requirePerm('leave.manage_policy'), async (req, res) => {
  const b = parse(typeSchema, req.body), id = Number(req.params.id);
  const cur = await prisma.leaveType.findUnique({ where: { id } }); if (!cur) throw httpErr(404, 'Leave type not found');
  res.json(await audited(req, { action: 'LEAVE_TYPE_UPDATED', module: 'LEAVE', previous: cur, next: b }, (tx) => tx.leaveType.update({ where: { id }, data: b })));
});
r.put('/quota', staffOnly, requirePerm('leave.manage_policy'), async (req, res) => {
  const b = parse(z.object({ userId: z.number().int(), leaveTypeId: z.number().int(), year: z.number().int().min(2000).max(2100), quota: z.number().int().min(0).max(366), reason: zReason }), req.body);
  const t = await resolveTarget(req, b.userId, 'leave.manage_policy');
  const cur = await prisma.leaveQuotaOverride.findUnique({ where: { userId_leaveTypeId_year: { userId: t.id, leaveTypeId: b.leaveTypeId, year: b.year } } });
  await audited(req, { action: 'LEAVE_QUOTA_CHANGED', module: 'LEAVE', target: { id: t.id }, previous: { quota: cur?.quota ?? null }, next: { leaveTypeId: b.leaveTypeId, year: b.year, quota: b.quota }, reason: b.reason },
    (tx) => tx.leaveQuotaOverride.upsert({ where: { userId_leaveTypeId_year: { userId: t.id, leaveTypeId: b.leaveTypeId, year: b.year } }, update: { quota: b.quota }, create: { userId: t.id, leaveTypeId: b.leaveTypeId, year: b.year, quota: b.quota } }));
  res.json({ ok: true });
});

// ───────────── balances, lists, calendar
r.get('/balance', async (req, res) => {
  const q = parse(z.object({ year: z.coerce.number().int().default(new Date().getFullYear()), userId: z.coerce.number().int().optional() }), req.query);
  const t = await resolveTarget(req, req.user.role === 'EMPLOYEE' ? req.user.id : (q.userId ?? req.user.id), req.user.role === 'EMPLOYEE' ? undefined : 'leave.view_all');
  res.json(await balanceFor(t, q.year));
});

r.get('/', requireRole('EMPLOYEE'), async (req, res) => {
  const me = await prisma.user.findUnique({ where: { id: req.user.id }, include: { profile: true } });
  const items = await prisma.leaveRequest.findMany({ where: { userId: me.id }, orderBy: { startDate: 'desc' } });
  const hs = await holidaySetFor(me.isDemo, toDate('2000-01-01'), toDate('2100-01-01'));
  res.json(items.map((l) => present(l, me.profile, hs)));
});

r.get('/all', staffOnly, requirePerm('leave.view_all'), async (req, res) => {
  const q = parse(z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL']).default('PENDING'), userId: z.coerce.number().int().optional() }), req.query);
  const rows = await prisma.leaveRequest.findMany({ where: { user: { isDemo: req.user.isDemo, ...(req.user.role === 'HR' ? { role: 'EMPLOYEE' } : {}) }, ...(q.status !== 'ALL' ? { status: q.status } : {}), ...(q.userId ? { userId: q.userId } : {}) }, orderBy: { startDate: 'desc' }, take: 300, include: { user: { include: { profile: true } } } });
  const hs = await holidaySetFor(req.user.isDemo, toDate('2000-01-01'), toDate('2100-01-01'));
  res.json(rows.map((l) => ({ ...present(l, l.user.profile, hs), employee: l.user.profile?.name, employeeCode: l.user.profile?.employeeCode, user: undefined })));
});

r.get('/calendar', async (req, res) => {
  const { month } = parse(z.object({ month: zMonth }), req.query);
  const { first, last } = monthRange(month);
  const canAll = req.user.role !== 'EMPLOYEE' && (req.user.role === 'SUPER_ADMIN' || req.user.permissions.has('leave.view_all'));
  const rows = await prisma.leaveRequest.findMany({ where: { status: { in: ['APPROVED', 'PENDING'] }, startDate: { lte: last }, endDate: { gte: first }, user: { isDemo: req.user.isDemo }, ...(canAll ? {} : { userId: req.user.id }) }, include: { user: { include: { profile: { select: { name: true } } } } } });
  res.json(rows.map((l) => ({ id: l.id, userId: l.userId, employee: l.user.profile?.name, category: l.category, status: l.status, startDate: ymd(l.startDate), endDate: ymd(l.endDate), dayType: l.dayType })));
});

// ───────────── apply / edit / cancel
const applySchema = z.object({ leaveTypeId: z.number().int(), startDate: zDate, endDate: zDate, dayType: z.enum(['FULL', 'HALF']), reason: zReason });

async function validateAndBuild(target, b) {
  const type = await prisma.leaveType.findFirst({ where: { id: b.leaveTypeId, isActive: true } });
  if (!type) throw httpErr(400, 'Leave type not found');
  if (b.endDate < b.startDate) throw httpErr(400, 'End date cannot be before start date');
  if (b.dayType === 'HALF' && (b.startDate !== b.endDate || !type.allowHalfDay)) throw httpErr(400, type.allowHalfDay ? 'Half day leave must be a single date' : `${type.name} does not allow half days`);
  const p = target.profile, join = p.joinDate && ymd(p.joinDate), exit = p.exitDate && ymd(p.exitDate);
  if ((join && b.startDate < join) || (exit && b.endDate > exit)) throw httpErr(400, 'Leave dates are outside the employment period');
  const clash = await prisma.leaveRequest.findFirst({ where: { userId: target.id, status: { in: ['PENDING', 'APPROVED'] }, startDate: { lte: toDate(b.endDate) }, endDate: { gte: toDate(b.startDate) } } });
  if (clash) throw httpErr(400, `You already have a ${clash.status.toLowerCase()} leave overlapping these dates`);
  const data = { startDate: toDate(b.startDate), endDate: toDate(b.endDate), dayType: b.dayType, category: type.name, isPaid: type.isPaid, reason: b.reason };
  const hs = await holidaySetFor(target.isDemo, data.startDate, data.endDate);
  const days = leaveDays(data, p, hs);
  if (days === 0) throw httpErr(400, 'Those dates are only weekly offs / holidays – no leave needed');
  if (type.annualQuota > 0 && type.isPaid) {
    const bal = (await balanceFor(target, data.startDate.getUTCFullYear())).find((x) => x.leaveTypeId === type.id);
    if (days > bal.available) throw httpErr(400, `Not enough ${type.name} balance (available ${bal.available}, requested ${days}). Apply for Unpaid Leave instead.`);
  }
  return { data, days, type };
}

r.post('/', requireRole('EMPLOYEE'), async (req, res) => {
  const b = parse(applySchema, req.body);
  const me = await prisma.user.findUnique({ where: { id: req.user.id }, include: { profile: true } });
  const { data, days } = await validateAndBuild(me, b);
  const leave = await audited(req, (l) => ({ action: 'LEAVE_APPLIED', module: 'LEAVE', target: { id: me.id }, next: { id: l.id, category: data.category, from: b.startDate, to: b.endDate, days }, reason: b.reason }),
    (tx) => tx.leaveRequest.create({ data: { userId: me.id, appliedById: me.id, ...data } }));
  await notify(await usersWithPermission('leave.approve', req.user.isDemo), { type: 'LEAVE', title: 'Leave applied', body: `${req.user.name}: ${data.category}, ${b.startDate} to ${b.endDate}`, link: '/hr/leaves' });
  res.json(leave);
});

r.put('/:id', requireRole('EMPLOYEE'), async (req, res) => {
  const b = parse(applySchema, req.body), id = Number(req.params.id);
  const cur = await prisma.leaveRequest.findFirst({ where: { id, userId: req.user.id } });
  if (!cur) throw httpErr(404, 'Leave not found');
  if (cur.status !== 'PENDING') throw httpErr(400, 'Only pending requests can be edited');
  const me = await prisma.user.findUnique({ where: { id: req.user.id }, include: { profile: true } });
  await prisma.leaveRequest.update({ where: { id }, data: { status: 'CANCELLED' } }); // so it does not clash with itself during validation
  let built;
  try { built = await validateAndBuild(me, b); } catch (e) { await prisma.leaveRequest.update({ where: { id }, data: { status: 'PENDING' } }); throw e; }
  res.json(await audited(req, { action: 'LEAVE_EDITED', module: 'LEAVE', target: { id: me.id }, previous: { from: ymd(cur.startDate), to: ymd(cur.endDate), category: cur.category }, next: { from: b.startDate, to: b.endDate, category: built.data.category }, reason: b.reason },
    (tx) => tx.leaveRequest.update({ where: { id }, data: { ...built.data, status: 'PENDING' } })));
});

r.post('/:id/cancel', async (req, res) => {
  const id = Number(req.params.id);
  const leave = await prisma.leaveRequest.findFirst({ where: { id, user: { isDemo: req.user.isDemo } }, include: { user: { include: { profile: true } } } });
  if (!leave) throw httpErr(404, 'Leave not found');
  if (req.user.role === 'EMPLOYEE') {
    if (leave.userId !== req.user.id) { await resolveTarget(req, leave.userId); } // logs IDOR + 403
    if (leave.status !== 'PENDING') throw httpErr(400, 'You can only cancel pending leave requests');
  } else await resolveTarget(req, leave.userId, 'leave.approve');
  if (['CANCELLED', 'REJECTED'].includes(leave.status)) throw httpErr(400, 'Leave is already closed');
  await audited(req, { action: 'LEAVE_CANCELLED', module: 'LEAVE', target: { id: leave.userId }, previous: { status: leave.status }, next: { status: 'CANCELLED', id }, reason: req.body?.reason || null }, async (tx) => {
    await tx.leaveRequest.update({ where: { id }, data: { status: 'CANCELLED' } });
    await syncLeave(leave.userId, { ...leave, status: 'CANCELLED' }, leave.user.profile, { isDemo: leave.user.isDemo, db: tx });
    for (const m of new Set(eachDay(ymd(leave.startDate), ymd(leave.endDate)).map((d) => d.slice(0, 7)))) await recalcOpenRunsFor(tx, leave.userId, m);
  });
  res.json({ ok: true });
});

// ───────────── HR: review & on-behalf
async function applyDecision(tx, leave, p, isDemo) {
  await syncLeave(leave.userId, leave, p, { isDemo, db: tx });
  for (const m of new Set(eachDay(ymd(leave.startDate), ymd(leave.endDate)).map((d) => d.slice(0, 7)))) await recalcOpenRunsFor(tx, leave.userId, m);
}
r.post('/:id/review', staffOnly, requirePerm('leave.approve'), async (req, res) => {
  const b = parse(z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional() }), req.body);
  const leave = await prisma.leaveRequest.findFirst({ where: { id: Number(req.params.id), user: { isDemo: req.user.isDemo } }, include: { user: { include: { profile: true } } } });
  if (!leave || leave.status !== 'PENDING') throw httpErr(404, 'Request not found or already reviewed');
  const t = await resolveTarget(req, leave.userId, 'leave.approve');
  if (t.id === req.user.id && req.user.role !== 'SUPER_ADMIN') throw httpErr(403, 'You cannot approve your own leave');
  if (!b.approve && !b.note) throw httpErr(400, 'Please give a reason for rejecting');
  const status = b.approve ? 'APPROVED' : 'REJECTED';
  await audited(req, { action: b.approve ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED', module: 'LEAVE', target: { id: t.id }, previous: { status: 'PENDING' }, next: { status, id: leave.id, category: leave.category, from: ymd(leave.startDate), to: ymd(leave.endDate) }, reason: b.note || null }, async (tx) => {
    const upd = await tx.leaveRequest.update({ where: { id: leave.id }, data: { status, reviewedById: req.user.id, reviewNote: b.note || null, reviewedAt: new Date() } });
    await applyDecision(tx, upd, t.profile, t.isDemo);
    await notify(t.id, { type: 'LEAVE', title: `Leave ${status.toLowerCase()}`, body: `${leave.category}, ${ymd(leave.startDate)} to ${ymd(leave.endDate)}${b.note ? ' – ' + b.note : ''}`, link: '/leaves' }, tx);
  });
  res.json({ ok: true });
});

r.post('/on-behalf', staffOnly, requirePerm('leave.approve'), async (req, res) => {
  const b = applySchema.extend({ userId: z.number().int() }).parse(req.body);
  const t = await resolveTarget(req, b.userId, 'leave.approve');
  if (t.id === req.user.id && req.user.role !== 'SUPER_ADMIN') throw httpErr(403, 'You cannot add leave for yourself');
  const { data, days } = await validateAndBuild(t, b);
  const leave = await audited(req, (l) => ({ action: 'LEAVE_ADDED_ON_BEHALF', module: 'LEAVE', target: { id: t.id }, next: { id: l.id, category: data.category, from: b.startDate, to: b.endDate, days, status: 'APPROVED' }, reason: b.reason }), async (tx) => {
    const l = await tx.leaveRequest.create({ data: { userId: t.id, appliedById: req.user.id, reviewedById: req.user.id, reviewedAt: new Date(), status: 'APPROVED', ...data } });
    await applyDecision(tx, l, t.profile, t.isDemo);
    await notify(t.id, { type: 'LEAVE', title: 'Leave added by HR', body: `${data.category}, ${b.startDate} to ${b.endDate}`, link: '/leaves' }, tx);
    return l;
  });
  res.json(leave);
});

export default r;
