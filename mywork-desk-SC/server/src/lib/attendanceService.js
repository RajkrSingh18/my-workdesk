import prisma from './prisma.js';
import { toStr, toDate, todayStr, monthRange } from './dates.js';
import { buildDays, summarizeAttendance } from './payrollCalc.js';

export const getProfile = (userId, db = prisma) => db.employeeProfile.findUnique({ where: { userId } });
const ymd = (d) => (d ? toStr(d) : null);
export const weekOffOf = (p) => p.weekOffDays.split(',').filter(Boolean).map(Number);

/** Per-day status list for a month; honours joining/exit dates and company holidays. */
export async function loadMonth(userId, month, p, { isDemo = false, db = prisma } = {}) {
  const { first, last, days } = monthRange(month);
  const [recs, hols] = await Promise.all([
    db.attendance.findMany({ where: { userId, date: { gte: first, lte: last } } }),
    db.holiday.findMany({ where: { isDemo, date: { gte: first, lte: last } } }),
  ]);
  return buildDays({
    month, daysInMonth: days, today: todayStr(),
    recs: new Map(recs.map((r) => [toStr(r.date), r])),
    holidays: new Map(hols.map((h) => [toStr(h.date), h.name])),
    emp: { joinDate: ymd(p.joinDate), exitDate: ymd(p.exitDate), weekOff: weekOffOf(p) },
  });
}

/** Attendance summary using the salary parameters given (gross/method) */
export const attendanceSummary = (m, p, { gross, method }) =>
  summarizeAttendance({ days: m.days, scheduled: m.scheduled, method: method || p.salaryMethod, gross, officeStart: p.officeStart, officeEnd: p.officeEnd, lateAllowance: p.lateAllowance });

/** Legacy-compatible monthly attendance view (used by calendar / attendance pages) */
export async function monthView(userId, month, p, opts) {
  const m = await loadMonth(userId, month, p, opts);
  const s = attendanceSummary(m, p, { gross: p.monthlySalary, method: p.salaryMethod });
  return { days: m.days, summary: { ...s, baseSalary: p.monthlySalary, lateAllowance: p.lateAllowance } };
}

/** Approved leave -> attendance rows (paid / unpaid), skipping weekly offs, holidays, worked days and days outside employment. */
export async function syncLeave(userId, leave, p, { isDemo = false, db = prisma } = {}) {
  await db.attendance.deleteMany({ where: { userId, leaveId: leave.id } });
  if (leave.status !== 'APPROVED') return;
  const hols = await db.holiday.findMany({ where: { isDemo, date: { gte: leave.startDate, lte: leave.endDate } } });
  const hset = new Set(hols.map((h) => toStr(h.date)));
  const off = weekOffOf(p), join = ymd(p.joinDate), exit = ymd(p.exitDate);
  const status = leave.isPaid ? 'PAID_LEAVE' : leave.dayType === 'HALF' ? 'HALF_DAY' : 'UNPAID_LEAVE';
  for (let t = leave.startDate.getTime(); t <= leave.endDate.getTime(); t += 86400000) {
    const d = new Date(t), s = toStr(d);
    if (off.includes(d.getUTCDay()) || hset.has(s)) continue;
    if ((join && s < join) || (exit && s > exit)) continue;
    const ex = await db.attendance.findUnique({ where: { userId_date: { userId, date: toDate(s) } } });
    if (ex?.checkIn) continue; // the person actually worked that day
    const data = { status, leaveId: leave.id, note: `${leave.category} leave${leave.dayType === 'HALF' ? ' (half day)' : ''}` };
    if (ex) await db.attendance.update({ where: { id: ex.id }, data });
    else await db.attendance.create({ data: { userId, date: toDate(s), ...data } });
  }
}

/** Is a payroll run for this month already finalized for the user? (attendance edits then need a payroll revision) */
export async function lockedPayrollMonth(userId, month, db = prisma) {
  return db.payrollItem.findFirst({ where: { userId, month, run: { status: { in: ['FINALIZED', 'PAYMENT_RECORDED', 'PUBLISHED'] } } }, select: { id: true } });
}
