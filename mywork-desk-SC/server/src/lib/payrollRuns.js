import prisma from './prisma.js';
import { J } from './jsonf.js';
import { getSettings } from './settings.js';
import { calculateEmployee } from './payrollService.js';

/** Users that can be on a payroll run: active (or exited within the month) accounts of this demo scope */
export async function payrollCandidates(isDemo, db = prisma) {
  return db.user.findMany({ where: { isDemo, deletedAt: null, role: { in: ['EMPLOYEE', 'HR'] }, profile: { isNot: null } }, include: { profile: true }, orderBy: { id: 'asc' } });
}

/** (Re)calculate one item of a run from live attendance + salary structure. Keeps manual adjustments. */
export async function upsertItem(tx, run, user, adjustments, settings) {
  const calc = await calculateEmployee(user, run.month, { adjustments, settings, db: tx });
  if (calc.skipped) { await tx.payrollItem.deleteMany({ where: { runId: run.id, userId: user.id } }); return { skipped: true, reason: calc.reason }; }
  const data = { gross: calc.grossEarnings, totalDeductions: calc.totalDeductions, net: calc.net, snapshot: J.s(calc.snapshot), adjustments: J.s(adjustments) };
  const item = await tx.payrollItem.upsert({ where: { runId_userId: { runId: run.id, userId: user.id } }, update: data, create: { runId: run.id, userId: user.id, month: run.month, version: run.version, ...data } });
  return { skipped: false, item };
}

/** Called after attendance/leave/holiday changes: keeps OPEN (draft / review) runs consistent. Finalized runs are never touched. */
export async function recalcOpenRunsFor(tx, userId, month) {
  const runs = await tx.payrollRun.findMany({ where: { month, status: { in: ['DRAFT', 'HR_REVIEW'] } } });
  if (!runs.length) return 0;
  const user = await tx.user.findUnique({ where: { id: userId }, include: { profile: true } });
  const settings = await getSettings(tx);
  let n = 0;
  for (const run of runs) {
    if (run.isDemo !== user.isDemo) continue;
    const existing = await tx.payrollItem.findUnique({ where: { runId_userId: { runId: run.id, userId } } });
    await upsertItem(tx, run, user, J.p(existing?.adjustments, []), settings); n++;
  }
  return n;
}
