import { Router } from 'express';
import archiver from 'archiver';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zDate, zMonth, zReason } from '../lib/http.js';
import { J } from '../lib/jsonf.js';
import { toDate, toStr, todayStr } from '../lib/dates.js';
import { audited } from '../lib/audit.js';
import { getSettings } from '../lib/settings.js';
import { notify } from '../lib/notify.js';
import { requireRole, requirePerm, resolveTarget, staffOnly, requireAnyPerm } from '../middleware/auth.js';
import { hasPermission } from '../lib/permissions.js';
import { calculateEmployee, itemView, isEditable, paidFor, parseRevision, refreshPaymentStatus, revisionsOf } from '../lib/payrollService.js';
import { payrollCandidates, upsertItem } from '../lib/payrollRuns.js';
import { buildPayslipData, payslipNoFor } from '../lib/payslipData.js';
import { payslipBuffer } from '../lib/payslipPdf.js';

const r = Router();
const ymd = (d) => (d ? toStr(d) : null);

// ═══════════════ EMPLOYEE SELF SERVICE (own data only; unpublished payslips are never visible) ═══════════════
const my = Router();
my.use(requireRole('EMPLOYEE'));
my.get('/payslips', async (req, res) => {
  const rows = await prisma.payslip.findMany({ where: { userId: req.user.id, superseded: false }, orderBy: { month: 'desc' }, include: { item: true } });
  const out = [];
  for (const s of rows) { const paid = await paidFor(req.user.id, s.month); out.push({ id: s.id, month: s.month, payslipNo: s.payslipNo, version: s.version, publishedAt: s.publishedAt, gross: s.item.gross, deductions: s.item.totalDeductions, net: s.item.net, paid, pending: s.item.net - paid, status: paid >= s.item.net ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'PENDING' }); }
  res.json(out);
});
my.get('/payslips/:id', async (req, res) => {
  const s = await prisma.payslip.findFirst({ where: { id: Number(req.params.id), userId: req.user.id }, include: { item: true } });
  if (!s) throw httpErr(404, 'Payslip not found');
  const payments = await prisma.salaryPayment.findMany({ where: { userId: req.user.id, month: s.month }, orderBy: { paidOn: 'asc' } });
  const paid = payments.reduce((a, x) => a + x.amount, 0), it = itemView(s.item);
  res.json({ month: s.month, payslipNo: s.payslipNo, version: s.version, gross: it.gross, totalDeductions: it.totalDeductions, net: it.net, earnings: it.snapshot.earnings, deductions: it.snapshot.deductions, attendance: it.snapshot.attendance, payments: payments.map((x) => ({ ...x, paidOn: ymd(x.paidOn) })), paid, pending: it.net - paid });
});
// live estimate of a month that is not yet published – clearly an estimate, never a payslip
my.get('/estimate', async (req, res) => {
  const { month } = parse(z.object({ month: zMonth }), req.query);
  const me = await prisma.user.findUnique({ where: { id: req.user.id }, include: { profile: true } });
  const c = await calculateEmployee(me, month);
  if (c.skipped) return res.json({ estimate: true, available: false, reason: c.reason });
  res.json({ estimate: true, available: true, month, gross: c.grossEarnings, totalDeductions: c.totalDeductions, net: c.net, earnings: c.earnings, deductions: c.deductions, attendance: c.snapshot.attendance, note: 'Estimate based on attendance so far. Final amounts appear when your payslip is published.' });
});
// own published payslip as PDF (ownership enforced in the query itself)
my.get('/payslips/:id/pdf', async (req, res) => {
  const s = await prisma.payslip.findFirst({ where: { id: Number(req.params.id), userId: req.user.id }, include: { item: true } });
  if (!s) throw httpErr(404, 'Payslip not found');
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${s.payslipNo}.pdf"`); res.setHeader('Cache-Control', 'private, no-store');
  res.send(await payslipBuffer(await buildPayslipData(s.item, { payslip: s })));
});
my.get('/structure', async (req, res) => {
  const revs = await revisionsOf(req.user.id);
  res.json(revs.filter((x) => x.status === 'APPROVED').map((x) => ({ id: x.id, effectiveFrom: x.effectiveFrom, monthlyGross: x.monthlyGross, components: x.components, previousGross: x.previousGross })));
});
my.get('/payments', async (req, res) => res.json((await prisma.salaryPayment.findMany({ where: { userId: req.user.id }, orderBy: { paidOn: 'desc' }, take: 200 })).map((x) => ({ id: x.id, month: x.month, amount: x.amount, paidOn: ymd(x.paidOn), mode: x.mode, reference: x.reference, note: x.note }))));
r.use('/my', my);

// ═══════════════ STAFF ═══════════════
r.use(staffOnly);

// ── salary components (company level)
r.get('/components', requireAnyPerm('salary.view_all', 'salary.edit'), async (_req, res) => res.json(await prisma.salaryComponent.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] })));
const compSchema = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,30}$/), name: z.string().trim().min(2).max(80), type: z.enum(['EARNING', 'DEDUCTION']), isActive: z.boolean().default(true), sortOrder: z.number().int().default(0) });
r.post('/components', requirePerm('salary.edit'), async (req, res) => {
  const b = parse(compSchema, req.body);
  res.json(await audited(req, (c) => ({ action: 'SALARY_COMPONENT_CREATED', module: 'PAYROLL', next: { id: c.id, ...b } }), (tx) => tx.salaryComponent.create({ data: b }).catch((e) => { if (e.code === 'P2002') throw httpErr(400, 'Component code already exists'); throw e; })));
});
r.put('/components/:id', requirePerm('salary.edit'), async (req, res) => {
  const b = parse(compSchema, req.body), id = Number(req.params.id);
  const cur = await prisma.salaryComponent.findUnique({ where: { id } }); if (!cur) throw httpErr(404, 'Component not found');
  res.json(await audited(req, { action: 'SALARY_COMPONENT_UPDATED', module: 'PAYROLL', previous: cur, next: b }, (tx) => tx.salaryComponent.update({ where: { id }, data: b })));
});

// ── salary structure & revisions (effective dated, history is never overwritten)
r.get('/structure/:userId', requirePerm('salary.view_all'), async (req, res) => {
  const t = await resolveTarget(req, req.params.userId, 'salary.view_all');
  res.json(await revisionsOf(t.id));
});
const revSchema = z.object({
  effectiveFrom: zDate, reason: zReason, method: z.enum(['FIXED_30', 'CALENDAR', 'WORKING_DAYS']).optional(),
  components: z.array(z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,30}$/), name: z.string().trim().min(2).max(80), type: z.enum(['EARNING', 'DEDUCTION']), amount: z.number().int().min(0).max(100000000).optional(), rule: z.enum(['PF', 'ESI', 'PT']).optional() })).min(1).max(30),
});
r.post('/structure/:userId', requirePerm('salary.edit'), async (req, res) => {
  const t = await resolveTarget(req, req.params.userId, 'salary.edit');
  const b = parse(revSchema, req.body);
  const earnings = b.components.filter((c) => c.type === 'EARNING');
  if (!earnings.length) throw httpErr(400, 'Add at least one earning component');
  if (new Set(b.components.map((c) => c.code)).size !== b.components.length) throw httpErr(400, 'Component codes must be unique');
  if (b.components.some((c) => c.type === 'DEDUCTION' && c.amount == null && !c.rule)) throw httpErr(400, 'Each deduction needs an amount or a statutory rule');
  const gross = earnings.reduce((s, c) => s + (c.amount || 0), 0);
  if (gross <= 0) throw httpErr(400, 'Gross salary must be greater than zero');
  const settings = await getSettings();
  const needsApproval = settings.payroll.requireApproval && !hasPermission(req.user, 'salary.finalize');
  const prev = (await revisionsOf(t.id)).find((x) => x.status === 'APPROVED' && x.effectiveFrom <= todayStr());
  const rev = await audited(req, (x) => ({ action: 'SALARY_REVISED', module: 'SALARY', target: { id: t.id }, previous: { monthlyGross: prev?.monthlyGross ?? null, effectiveFrom: prev?.effectiveFrom ?? null }, next: { revisionId: x.id, monthlyGross: gross, effectiveFrom: b.effectiveFrom, status: x.status, components: b.components }, reason: b.reason }), async (tx) => {
    const x = await tx.salaryRevision.create({ data: { userId: t.id, effectiveFrom: toDate(b.effectiveFrom), monthlyGross: gross, components: J.s(b.components), method: b.method ?? null, reason: b.reason, status: needsApproval ? 'PENDING' : 'APPROVED', createdById: req.user.id, approvedById: needsApproval ? null : req.user.id, approvedAt: needsApproval ? null : new Date(), previousGross: prev?.monthlyGross ?? null } });
    if (!needsApproval && b.effectiveFrom <= todayStr()) await tx.employeeProfile.update({ where: { userId: t.id }, data: { monthlySalary: gross, ...(b.method ? { salaryMethod: b.method } : {}) } });
    return x;
  });
  res.json({ ...parseRevision(rev), pendingApproval: needsApproval });
});
r.get('/revisions/pending', requirePerm('salary.finalize'), async (req, res) => {
  const rows = await prisma.salaryRevision.findMany({ where: { status: 'PENDING', user: { isDemo: req.user.isDemo } }, orderBy: { id: 'desc' }, include: { user: { include: { profile: { select: { name: true, employeeCode: true } } } } } });
  res.json(rows.map((x) => ({ ...parseRevision(x), employee: x.user.profile?.name, employeeCode: x.user.profile?.employeeCode, user: undefined })));
});
r.post('/revisions/:id/review', requirePerm('salary.finalize'), async (req, res) => {
  const b = parse(z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional() }), req.body);
  const x = await prisma.salaryRevision.findFirst({ where: { id: Number(req.params.id), status: 'PENDING', user: { isDemo: req.user.isDemo } } });
  if (!x) throw httpErr(404, 'Revision not found or already reviewed');
  if (x.createdById === req.user.id && req.user.role !== 'SUPER_ADMIN') throw httpErr(403, 'A different person must approve your salary change');
  const t = await resolveTarget(req, x.userId, 'salary.finalize');
  if (!b.approve && !b.note) throw httpErr(400, 'Please give a reason for rejecting');
  await audited(req, { action: b.approve ? 'SALARY_REVISION_APPROVED' : 'SALARY_REVISION_REJECTED', module: 'SALARY', target: { id: t.id }, previous: { status: 'PENDING', monthlyGross: x.previousGross }, next: { status: b.approve ? 'APPROVED' : 'REJECTED', monthlyGross: x.monthlyGross, effectiveFrom: ymd(x.effectiveFrom) }, reason: b.note || x.reason }, async (tx) => {
    await tx.salaryRevision.update({ where: { id: x.id }, data: { status: b.approve ? 'APPROVED' : 'REJECTED', approvedById: req.user.id, approvedAt: new Date() } });
    if (b.approve && ymd(x.effectiveFrom) <= todayStr()) await tx.employeeProfile.update({ where: { userId: t.id }, data: { monthlySalary: x.monthlyGross } });
  });
  res.json({ ok: true });
});

// ── payroll runs: DRAFT → HR_REVIEW → APPROVED → FINALIZED → PAYMENT_RECORDED → PUBLISHED
const runWhere = (req, id) => ({ id: Number(id), isDemo: req.user.isDemo });
const getRun = async (req, id) => { const run = await prisma.payrollRun.findFirst({ where: runWhere(req, id) }); if (!run) throw httpErr(404, 'Payroll run not found'); return run; };
const runSummary = (run, items = []) => ({ id: run.id, month: run.month, version: run.version, status: run.status, revisionNote: run.revisionNote, createdAt: run.createdAt, submittedAt: run.submittedAt, approvedAt: run.approvedAt, finalizedAt: run.finalizedAt, publishedAt: run.publishedAt, employees: items.length, totalGross: items.reduce((s, i) => s + i.gross, 0), totalDeductions: items.reduce((s, i) => s + i.totalDeductions, 0), totalNet: items.reduce((s, i) => s + i.net, 0) });

r.get('/runs', requirePerm('salary.view_all'), async (req, res) => {
  const runs = await prisma.payrollRun.findMany({ where: { isDemo: req.user.isDemo }, orderBy: [{ month: 'desc' }, { version: 'desc' }], include: { items: { select: { gross: true, totalDeductions: true, net: true } } }, take: 60 });
  res.json(runs.map((x) => runSummary(x, x.items)));
});

r.post('/runs', requirePerm('salary.edit'), async (req, res) => {
  const { month } = parse(z.object({ month: zMonth }), req.body);
  if (month > todayStr().slice(0, 7)) throw httpErr(400, 'Future months cannot be processed');
  if (await prisma.payrollRun.findFirst({ where: { month, isDemo: req.user.isDemo, status: { not: 'SUPERSEDED' } } })) throw httpErr(400, 'A payroll run already exists for this month. Open it, or revise it if it is finalized.');
  const settings = await getSettings(), users = await payrollCandidates(req.user.isDemo);
  const skipped = [];
  const run = await audited(req, (x) => ({ action: 'PAYROLL_RUN_CREATED', module: 'PAYROLL', next: { runId: x.id, month, version: 1 } }), async (tx) => {
    const run = await tx.payrollRun.create({ data: { month, version: 1, status: 'DRAFT', isDemo: req.user.isDemo, createdById: req.user.id } });
    for (const u of users) { const o = await upsertItem(tx, run, u, [], settings); if (o.skipped) skipped.push({ userId: u.id, name: u.profile.name, reason: o.reason }); }
    return run;
  });
  res.status(201).json({ id: run.id, skipped });
});

r.get('/runs/:id', requirePerm('salary.view_all'), async (req, res) => {
  const run = await getRun(req, req.params.id);
  const items = await prisma.payrollItem.findMany({ where: { runId: run.id }, include: { user: { include: { profile: { include: { department: true } } } }, payslip: true }, orderBy: { userId: 'asc' } });
  const out = [];
  for (const it of items) { const paid = await paidFor(it.userId, run.month); const v = itemView(it); out.push({ userId: it.userId, employee: it.user.profile?.name, employeeCode: it.user.profile?.employeeCode, department: it.user.profile?.department?.name || null, gross: it.gross, totalDeductions: it.totalDeductions, net: it.net, paid, pending: it.net - paid, earnings: v.snapshot.earnings, deductions: v.snapshot.deductions, attendance: v.snapshot.attendance, adjustments: v.adjustments, payslipNo: it.payslip?.payslipNo || null }); }
  res.json({ ...runSummary(run, items), items: out });
});

async function recalcRun(tx, run, userIds) {
  const settings = await getSettings(tx), users = await payrollCandidates(run.isDemo, tx), seen = new Set();
  for (const u of users) {
    if (userIds && !userIds.includes(u.id)) continue;
    const ex = await tx.payrollItem.findUnique({ where: { runId_userId: { runId: run.id, userId: u.id } } });
    await upsertItem(tx, run, u, J.p(ex?.adjustments, []), settings); seen.add(u.id);
  }
}
r.post('/runs/:id/recalculate', requirePerm('salary.edit'), async (req, res) => {
  const run = await getRun(req, req.params.id);
  if (!isEditable(run.status)) throw httpErr(400, 'This payroll is locked');
  await audited(req, { action: 'PAYROLL_RECALCULATED', module: 'PAYROLL', next: { runId: run.id, month: run.month } }, (tx) => recalcRun(tx, run));
  res.json({ ok: true });
});

r.put('/runs/:id/items/:userId/adjustments', requirePerm('salary.edit'), async (req, res) => {
  const run = await getRun(req, req.params.id);
  if (!isEditable(run.status)) throw httpErr(400, 'This payroll is locked. Create a revised payroll to change it.');
  const b = parse(z.object({ adjustments: z.array(z.object({ type: z.enum(['EARNING', 'DEDUCTION']), label: z.string().trim().min(2).max(80), amount: z.number().int().min(1).max(100000000), reason: z.string().trim().min(3).max(200) })).max(20), reason: zReason }), req.body);
  const t = await resolveTarget(req, req.params.userId, 'salary.edit');
  const ex = await prisma.payrollItem.findUnique({ where: { runId_userId: { runId: run.id, userId: t.id } } });
  if (!ex) throw httpErr(404, 'Employee is not part of this payroll');
  await audited(req, { action: 'PAYROLL_ADJUSTMENT_CHANGED', module: 'PAYROLL', target: { id: t.id }, previous: { adjustments: J.p(ex.adjustments, []), net: ex.net }, next: { adjustments: b.adjustments, month: run.month }, reason: b.reason }, async (tx) => {
    const o = await upsertItem(tx, run, t, b.adjustments, await getSettings(tx));
    if (o.skipped) throw httpErr(400, o.reason);
  });
  res.json({ ok: true });
});

const transition = async (req, res, { from, to, action, perm, extra = () => ({}), guard }) => {
  const run = await getRun(req, req.params.id);
  if (!from.includes(run.status)) throw httpErr(400, `Payroll is ${run.status}; this step needs ${from.join(' or ')}`);
  if (guard) await guard(run);
  await audited(req, { action, module: 'PAYROLL', previous: { status: run.status }, next: { status: to, runId: run.id, month: run.month, version: run.version }, reason: req.body?.note || null }, (tx) => tx.payrollRun.update({ where: { id: run.id }, data: { status: to, ...extra(req) } }));
  res.json({ ok: true, status: to });
};
r.post('/runs/:id/submit', requirePerm('salary.edit'), (req, res) => transition(req, res, { from: ['DRAFT'], to: 'HR_REVIEW', action: 'PAYROLL_SUBMITTED', extra: (q) => ({ submittedById: q.user.id, submittedAt: new Date() }),
  guard: async (run) => { if (!(await prisma.payrollItem.count({ where: { runId: run.id } }))) throw httpErr(400, 'No employees on this payroll'); } }));
r.post('/runs/:id/return', requirePerm('salary.finalize'), (req, res) => transition(req, res, { from: ['HR_REVIEW', 'APPROVED'], to: 'DRAFT', action: 'PAYROLL_RETURNED_TO_DRAFT' }));
r.post('/runs/:id/approve', requirePerm('salary.finalize'), async (req, res) => {
  const settings = await getSettings();
  await transition(req, res, { from: ['HR_REVIEW'], to: 'APPROVED', action: 'PAYROLL_APPROVED', extra: (q) => ({ approvedById: q.user.id, approvedAt: new Date() }),
    guard: async (run) => { if (settings.payroll.requireApproval && run.submittedById === req.user.id && req.user.role !== 'SUPER_ADMIN') throw httpErr(403, 'A different person must approve a payroll you submitted'); } });
});

r.post('/runs/:id/finalize', requirePerm('salary.finalize'), async (req, res) => {
  const run = await getRun(req, req.params.id);
  const settings = await getSettings();
  const okFrom = settings.payroll.requireApproval ? ['APPROVED'] : ['APPROVED', 'HR_REVIEW'];
  if (!okFrom.includes(run.status)) throw httpErr(400, settings.payroll.requireApproval ? 'Payroll must be approved before it can be finalized' : 'Payroll must be in HR review before finalizing');
  await audited(req, { action: 'PAYROLL_FINALIZED', module: 'PAYROLL', previous: { status: run.status }, next: { status: 'FINALIZED', runId: run.id, month: run.month, version: run.version }, reason: req.body?.note || null }, async (tx) => {
    await recalcRun(tx, run); // last fresh calculation, then the snapshot is frozen
    await tx.payrollRun.update({ where: { id: run.id }, data: { status: 'FINALIZED', finalizedById: req.user.id, finalizedAt: new Date() } });
    if (run.version > 1) {
      await tx.payrollRun.updateMany({ where: { month: run.month, isDemo: run.isDemo, version: { lt: run.version } }, data: { status: 'SUPERSEDED' } });
    }
  });
  res.json({ ok: true, status: 'FINALIZED' });
});

// corrections to a locked payroll = a NEW version (old one is kept for history)
r.post('/runs/:id/revise', requirePerm('salary.edit'), async (req, res) => {
  const b = parse(z.object({ reason: zReason }), req.body);
  const run = await getRun(req, req.params.id);
  if (!['FINALIZED', 'PAYMENT_RECORDED', 'PUBLISHED'].includes(run.status)) throw httpErr(400, 'Only a finalized payroll can be revised');
  if (await prisma.payrollRun.findFirst({ where: { month: run.month, isDemo: run.isDemo, version: { gt: run.version }, status: { not: 'SUPERSEDED' } } })) throw httpErr(400, 'A newer version of this payroll already exists');
  const settings = await getSettings(), users = await payrollCandidates(run.isDemo);
  const olds = new Map((await prisma.payrollItem.findMany({ where: { runId: run.id } })).map((i) => [i.userId, J.p(i.adjustments, [])]));
  const nr = await audited(req, (x) => ({ action: 'PAYROLL_REVISION_CREATED', module: 'PAYROLL', previous: { runId: run.id, version: run.version }, next: { runId: x.id, version: x.version, month: run.month }, reason: b.reason }), async (tx) => {
    const n = await tx.payrollRun.create({ data: { month: run.month, version: run.version + 1, status: 'DRAFT', isDemo: run.isDemo, revisionNote: b.reason, createdById: req.user.id } });
    for (const u of users) await upsertItem(tx, n, u, olds.get(u.id) || [], settings);
    return n;
  });
  res.status(201).json({ id: nr.id, version: nr.version });
});

// ── payments
r.get('/runs/:id/payments', requirePerm('salary.view_all'), async (req, res) => {
  const run = await getRun(req, req.params.id);
  const rows = await prisma.salaryPayment.findMany({ where: { month: run.month, user: { isDemo: run.isDemo } }, orderBy: { id: 'desc' }, include: { user: { include: { profile: { select: { name: true, employeeCode: true } } } } } });
  res.json(rows.map((x) => ({ id: x.id, userId: x.userId, employee: x.user.profile?.name, employeeCode: x.user.profile?.employeeCode, amount: x.amount, paidOn: ymd(x.paidOn), mode: x.mode, reference: x.reference, note: x.note })));
});
const paySchema = z.object({ userId: z.number().int(), amount: z.number().int().positive().max(100000000), paidOn: zDate, mode: z.enum(['BANK_TRANSFER', 'UPI', 'CASH', 'CHEQUE', 'OTHER']), reference: z.string().trim().max(80).optional(), note: z.string().trim().max(300).optional() });
r.post('/runs/:id/payments', requirePerm('salary.payment_manage'), async (req, res) => {
  const run = await getRun(req, req.params.id);
  if (!['FINALIZED', 'PAYMENT_RECORDED', 'PUBLISHED'].includes(run.status)) throw httpErr(400, 'Payments can be recorded only after the payroll is finalized');
  const b = parse(paySchema, req.body), t = await resolveTarget(req, b.userId, 'salary.payment_manage');
  const item = await prisma.payrollItem.findUnique({ where: { runId_userId: { runId: run.id, userId: t.id } } });
  if (!item) throw httpErr(404, 'Employee is not part of this payroll');
  const paid = await paidFor(t.id, run.month);
  if (paid + b.amount > item.net) throw httpErr(400, `Payment exceeds the pending amount (pending ₹${item.net - paid})`);
  const pay = await audited(req, (p) => ({ action: 'PAYMENT_RECORDED', module: 'PAYMENT', target: { id: t.id }, previous: { paid, pending: item.net - paid }, next: { paymentId: p.id, month: run.month, amount: b.amount, mode: b.mode, reference: b.reference ?? null, paidOn: b.paidOn }, reason: b.note || null }), async (tx) => {
    const p = await tx.salaryPayment.create({ data: { userId: t.id, month: run.month, amount: b.amount, paidOn: toDate(b.paidOn), mode: b.mode, reference: b.reference || null, note: b.note || null, recordedById: req.user.id } });
    await refreshPaymentStatus(run.id, tx);
    await notify(t.id, { type: 'PAYMENT', title: 'Salary payment recorded', body: `₹${b.amount.toLocaleString('en-IN')} for ${run.month}`, link: '/salary' }, tx);
    return p;
  });
  res.status(201).json(pay);
});
r.put('/payments/:pid', requirePerm('salary.payment_manage'), async (req, res) => {
  const b = parse(z.object({ amount: z.number().int().positive(), paidOn: zDate, mode: z.enum(['BANK_TRANSFER', 'UPI', 'CASH', 'CHEQUE', 'OTHER']), reference: z.string().trim().max(80).optional(), reason: zReason }), req.body);
  const p = await prisma.salaryPayment.findFirst({ where: { id: Number(req.params.pid), user: { isDemo: req.user.isDemo } } });
  if (!p) throw httpErr(404, 'Payment not found');
  const t = await resolveTarget(req, p.userId, 'salary.payment_manage');
  await audited(req, { action: 'PAYMENT_EDITED', module: 'PAYMENT', target: { id: t.id }, previous: { amount: p.amount, paidOn: ymd(p.paidOn), mode: p.mode, reference: p.reference }, next: { amount: b.amount, paidOn: b.paidOn, mode: b.mode, reference: b.reference ?? null, month: p.month }, reason: b.reason },
    (tx) => tx.salaryPayment.update({ where: { id: p.id }, data: { amount: b.amount, paidOn: toDate(b.paidOn), mode: b.mode, reference: b.reference || null } }));
  res.json({ ok: true });
});
r.delete('/payments/:pid', requirePerm('salary.payment_manage'), async (req, res) => {
  const { reason } = parse(z.object({ reason: zReason }), req.body);
  const p = await prisma.salaryPayment.findFirst({ where: { id: Number(req.params.pid), user: { isDemo: req.user.isDemo } } });
  if (!p) throw httpErr(404, 'Payment not found');
  const t = await resolveTarget(req, p.userId, 'salary.payment_manage');
  await audited(req, { action: 'PAYMENT_DELETED', module: 'PAYMENT', target: { id: t.id }, previous: { amount: p.amount, paidOn: ymd(p.paidOn), mode: p.mode, month: p.month }, next: null, reason }, (tx) => tx.salaryPayment.delete({ where: { id: p.id } }));
  res.json({ ok: true });
});

// ── payslips: publish, preview, download, bulk ZIP
r.post('/runs/:id/publish', requirePerm('payslip.generate'), async (req, res) => {
  const run = await getRun(req, req.params.id);
  if (!['FINALIZED', 'PAYMENT_RECORDED'].includes(run.status)) throw httpErr(400, run.status === 'PUBLISHED' ? 'Payslips are already published' : 'Finalize the payroll before publishing payslips');
  const items = await prisma.payrollItem.findMany({ where: { runId: run.id }, include: { user: { include: { profile: true } } } });
  let n = 0;
  await audited(req, { action: 'PAYSLIPS_PUBLISHED', module: 'PAYSLIP', previous: { status: run.status }, next: { runId: run.id, month: run.month, version: run.version, count: items.length }, reason: req.body?.note || null }, async (tx) => {
    for (const it of items) {
      await tx.payslip.updateMany({ where: { userId: it.userId, month: run.month, superseded: false }, data: { superseded: true } });
      await tx.payslip.create({ data: { itemId: it.id, userId: it.userId, month: run.month, payslipNo: payslipNoFor(run.month, it.user.profile.employeeCode, run.version), version: run.version, publishedAt: new Date(), publishedById: req.user.id } });
      await notify(it.userId, { type: 'PAYSLIP', title: run.version > 1 ? 'Revised payslip published' : 'Payslip published', body: `Your payslip for ${run.month} is ready`, link: '/salary' }, tx); n++;
    }
    await tx.payrollRun.update({ where: { id: run.id }, data: { status: 'PUBLISHED', publishedById: req.user.id, publishedAt: new Date() } });
  });
  res.json({ ok: true, published: n });
});

const sendPdf = (res, buf, name) => { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${name}"`); res.setHeader('Cache-Control', 'private, no-store'); res.send(buf); };

r.get('/runs/:id/items/:userId/payslip.pdf', requirePerm('payslip.generate'), async (req, res) => {
  const run = await getRun(req, req.params.id);
  const t = await resolveTarget(req, req.params.userId, 'payslip.generate');
  const it = await prisma.payrollItem.findUnique({ where: { runId_userId: { runId: run.id, userId: t.id } }, include: { payslip: true } });
  if (!it) throw httpErr(404, 'Employee is not part of this payroll');
  const preview = !it.payslip; // before publishing a watermark marks it as preview
  await audited(req, { action: 'PAYSLIP_DOWNLOADED', module: 'PAYSLIP', target: { id: t.id }, next: { runId: run.id, month: run.month, preview } }, async () => {});
  sendPdf(res, await payslipBuffer(await buildPayslipData(it, { payslip: it.payslip, preview })), `payslip-${t.profile.employeeCode}-${run.month}.pdf`);
});

r.post('/runs/:id/payslips.zip', requirePerm('payslip.generate'), async (req, res) => {
  const run = await getRun(req, req.params.id);
  if (isEditable(run.status)) throw httpErr(400, 'Finalize the payroll before bulk download');
  const b = parse(z.object({ userIds: z.array(z.number().int()).max(1000).optional() }), req.body || {});
  const items = await prisma.payrollItem.findMany({ where: { runId: run.id, ...(b.userIds ? { userId: { in: b.userIds } } : {}) }, include: { payslip: true, user: { include: { profile: true } } } });
  if (!items.length) throw httpErr(404, 'No payslips to download');
  await audited(req, { action: 'PAYSLIPS_BULK_DOWNLOADED', module: 'PAYSLIP', next: { runId: run.id, month: run.month, count: items.length } }, async () => {});
  res.setHeader('Content-Type', 'application/zip'); res.setHeader('Content-Disposition', `attachment; filename="payslips-${run.month}.zip"`); res.setHeader('Cache-Control', 'private, no-store');
  const zip = archiver('zip', { zlib: { level: 6 } });
  zip.on('error', (e) => { console.error(e); res.destroy(); });
  zip.pipe(res);
  for (const it of items) zip.append(await payslipBuffer(await buildPayslipData(it, { payslip: it.payslip, preview: !it.payslip })), { name: `payslip-${it.user.profile.employeeCode}-${run.month}.pdf` });
  await zip.finalize();
});

// salary & payment history of one employee (HR)
r.get('/history/:userId', requirePerm('salary.view_all'), async (req, res) => {
  const t = await resolveTarget(req, req.params.userId, 'salary.view_all');
  const items = await prisma.payrollItem.findMany({ where: { userId: t.id, run: { status: { in: ['FINALIZED', 'PAYMENT_RECORDED', 'PUBLISHED'] } } }, orderBy: [{ month: 'desc' }, { version: 'desc' }] });
  const payments = await prisma.salaryPayment.findMany({ where: { userId: t.id }, orderBy: { paidOn: 'desc' } });
  res.json({ payroll: items.map((i) => ({ month: i.month, version: i.version, gross: i.gross, totalDeductions: i.totalDeductions, net: i.net })), payments: payments.map((p) => ({ id: p.id, month: p.month, amount: p.amount, paidOn: ymd(p.paidOn), mode: p.mode, reference: p.reference })), revisions: await revisionsOf(t.id) });
});

export default r;
