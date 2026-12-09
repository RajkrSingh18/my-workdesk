import prisma from './prisma.js';
import { J } from './jsonf.js';
import { toStr, monthRange, todayStr } from './dates.js';
import { getSettings } from './settings.js';
import { loadMonth, attendanceSummary } from './attendanceService.js';
import { computePayroll, pickRevision } from './payrollCalc.js';

export const parseRevision = (r) => r && ({ ...r, components: J.p(r.components, []), effectiveFrom: toStr(r.effectiveFrom) });

export async function revisionsOf(userId, db = prisma) {
  const rows = await db.salaryRevision.findMany({ where: { userId }, orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }] });
  return rows.map(parseRevision);
}

/** Salary structure that applies to a payroll month = latest approved revision effective on/before the 1st of that month. */
export async function structureForMonth(userId, month, db = prisma) {
  const revs = await revisionsOf(userId, db);
  return pickRevision(revs, `${month}-01`);
}

/** Calculate one employee for a month (NO writes). */
export async function calculateEmployee(user, month, { adjustments = [], settings, db = prisma } = {}) {
  const p = user.profile ?? (await db.employeeProfile.findUnique({ where: { userId: user.id } }));
  settings = settings || await getSettings(db);
  const rev = await structureForMonth(user.id, month, db);
  if (!rev) return { skipped: true, reason: 'No salary structure effective for this month' };
  const join = p.joinDate ? toStr(p.joinDate) : null, exit = p.exitDate ? toStr(p.exitDate) : null;
  const { first, last } = monthRange(month);
  if ((join && join > toStr(last)) || (exit && exit < toStr(first))) return { skipped: true, reason: 'Not employed during this month' };
  const method = rev.method || p.salaryMethod || settings.payroll.defaultMethod;
  const m = await loadMonth(user.id, month, p, { isDemo: user.isDemo, db });
  const att = attendanceSummary(m, p, { gross: rev.monthlyGross, method });
  const result = computePayroll({ structure: { monthlyGross: rev.monthlyGross, components: rev.components }, att, settings: settings.payroll, days: m.days, adjustments });
  return {
    skipped: false, ...result,
    snapshot: {
      earnings: result.earnings, deductions: result.deductions, attendance: att, days: m.days,
      adjustments, structure: { revisionId: rev.id, effectiveFrom: rev.effectiveFrom, monthlyGross: rev.monthlyGross, method },
      calculatedAt: new Date().toISOString(), futureMonth: month > todayStr().slice(0, 7),
    },
  };
}

export async function paidFor(userId, month, db = prisma) {
  const a = await db.salaryPayment.aggregate({ where: { userId, month }, _sum: { amount: true } });
  return a._sum.amount || 0;
}

export const itemView = (it) => it && ({ ...it, snapshot: J.p(it.snapshot, {}), adjustments: J.p(it.adjustments, []) });

export const RUN_ORDER = ['DRAFT', 'HR_REVIEW', 'APPROVED', 'FINALIZED', 'PAYMENT_RECORDED', 'PUBLISHED'];
export const isLocked = (status) => ['FINALIZED', 'PAYMENT_RECORDED', 'PUBLISHED', 'SUPERSEDED'].includes(status);
export const isEditable = (status) => ['DRAFT', 'HR_REVIEW'].includes(status);

/** After a payment is recorded: move run to PAYMENT_RECORDED when every item is fully paid. */
export async function refreshPaymentStatus(runId, db = prisma) {
  const run = await db.payrollRun.findUnique({ where: { id: runId }, include: { items: true } });
  if (!run || !['FINALIZED'].includes(run.status)) return run;
  for (const it of run.items) if ((await paidFor(it.userId, run.month, db)) < it.net) return run;
  return db.payrollRun.update({ where: { id: runId }, data: { status: 'PAYMENT_RECORDED' } });
}
