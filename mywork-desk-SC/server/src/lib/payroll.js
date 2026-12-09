import prisma from './prisma.js';
import { toStr, toDate, todayStr, monthRange, hm } from './dates.js';

export const getProfile = (userId) => prisma.employeeProfile.findUnique({ where: { userId } });

/** Build per-day status list for a month. Weekly offs/holidays are never treated as absences. */
export async function loadMonth(userId, month, p) {
  const { first, last, days } = monthRange(month);
  const [recs, hols] = await Promise.all([
    prisma.attendance.findMany({ where: { userId, date: { gte: first, lte: last } } }),
    prisma.holiday.findMany({ where: { userId, date: { gte: first, lte: last } } }),
  ]);
  const rm = new Map(recs.map((r) => [toStr(r.date), r]));
  const hmap = new Map(hols.map((h) => [toStr(h.date), h]));
  const off = p.weekOffDays.split(',').filter(Boolean).map(Number);
  const today = todayStr();
  const out = [];
  let scheduled = 0;
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const dow = new Date(date + 'T00:00:00Z').getUTCDay();
    const r = rm.get(date), h = hmap.get(date);
    const isOff = off.includes(dow);
    let status = null, derived = false;
    if (r) status = r.status;
    else if (h) status = 'HOLIDAY';
    else if (isOff) status = 'WEEKLY_OFF';
    else if (date < today) { status = 'ABSENT'; derived = true; }
    if (!isOff && !h) scheduled++;
    out.push({
      date, dow, status, derived, holiday: h?.name || null,
      checkIn: r?.checkIn || null, checkOut: r?.checkOut || null,
      hours: r?.checkIn && r?.checkOut ? +((r.checkOut - r.checkIn) / 3600000).toFixed(2) : null,
      isLate: r?.isLate || false, lateCount: r?.lateCount || 0, note: r?.note || null,
    });
  }
  return { days: out, scheduled };
}

export function summarize(days, p, scheduled) {
  const c = {};
  days.forEach((d) => { if (d.status) c[d.status] = (c[d.status] || 0) + 1; });
  const divisor = p.salaryMethod === 'WORKING_DAYS' ? Math.max(scheduled, 1) : 30;
  const perDay = p.monthlySalary / divisor;
  const hours = Math.max((hm(p.officeEnd) - hm(p.officeStart)) / 60, 1);
  const lates = days.filter((d) => d.isLate).length;
  const absent = c.ABSENT || 0, unpaid = c.UNPAID_LEAVE || 0, half = c.HALF_DAY || 0;
  // each date has exactly ONE status, so no date can be deducted twice
  const absentDeduction = Math.round(absent * perDay);
  const unpaidDeduction = Math.round(unpaid * perDay);
  const halfDeduction = Math.round(half * 0.5 * perDay);
  return {
    present: (c.PRESENT || 0) + (c.LATE || 0), absent, half, unpaidLeave: unpaid,
    paidLeave: c.PAID_LEAVE || 0, holidays: c.HOLIDAY || 0, weekOffs: c.WEEKLY_OFF || 0,
    lates, lateAllowance: p.lateAllowance, remainingGrace: Math.max(0, p.lateAllowance - lates),
    scheduled, method: p.salaryMethod, divisor, baseSalary: p.monthlySalary,
    perDay: +perDay.toFixed(2), perHour: +(perDay / hours).toFixed(2),
    fullDayDeduction: Math.round(perDay), halfDayDeduction: Math.round(perDay / 2),
    absentDeduction, unpaidDeduction, halfDeduction,
    totalDeduction: absentDeduction + unpaidDeduction + halfDeduction,
  };
}

/** Finalized month -> stored snapshot (never recalculated). Otherwise live calculation. */
export async function monthView(userId, month, p) {
  const rec = await prisma.salaryRecord.findUnique({ where: { userId_month: { userId, month } } });
  if (rec) return { finalized: true, record: rec, ...rec.breakdown, adjustment: rec.adjustment, expectedNet: rec.expectedNet };
  const { days, scheduled } = await loadMonth(userId, month, p);
  const summary = summarize(days, p, scheduled);
  return { finalized: false, record: null, days, summary, adjustment: 0, expectedNet: summary.baseSalary - summary.totalDeduction };
}

export async function finalizeMonth(userId, month, p, adjustment = 0, adjustmentReason = null) {
  const { days, scheduled } = await loadMonth(userId, month, p);
  const summary = summarize(days, p, scheduled);
  const data = {
    baseSalary: summary.baseSalary, method: summary.method, divisor: summary.divisor, perDay: summary.perDay,
    deductionAmount: summary.totalDeduction, adjustment, adjustmentReason,
    expectedNet: summary.baseSalary - summary.totalDeduction + adjustment,
    breakdown: { days, summary }, finalizedAt: new Date(),
  };
  return prisma.salaryRecord.upsert({
    where: { userId_month: { userId, month } }, update: data, create: { userId, month, ...data },
  });
}

export async function paidFor(userId, month) {
  const a = await prisma.salaryPayment.aggregate({ where: { userId, month }, _sum: { amount: true } });
  return a._sum.amount || 0;
}

/** Turn an approved leave into attendance rows (paid / unpaid), skipping weekly offs, holidays and worked days. */
export async function syncLeave(userId, leave, p) {
  await prisma.attendance.deleteMany({ where: { userId, leaveId: leave.id } });
  if (leave.status !== 'APPROVED') return;
  const hols = await prisma.holiday.findMany({ where: { userId, date: { gte: leave.startDate, lte: leave.endDate } } });
  const hset = new Set(hols.map((h) => toStr(h.date)));
  const off = p.weekOffDays.split(',').filter(Boolean).map(Number);
  const status = leave.isPaid ? 'PAID_LEAVE' : leave.dayType === 'HALF' ? 'HALF_DAY' : 'UNPAID_LEAVE';
  for (let t = leave.startDate.getTime(); t <= leave.endDate.getTime(); t += 86400000) {
    const d = new Date(t), s = toStr(d);
    if (off.includes(d.getUTCDay()) || hset.has(s)) continue;
    const ex = await prisma.attendance.findUnique({ where: { userId_date: { userId, date: toDate(s) } } });
    if (ex?.checkIn) continue;
    const data = { status, leaveId: leave.id, note: `${leave.category} leave${leave.dayType === 'HALF' ? ' (half day)' : ''}` };
    if (ex) await prisma.attendance.update({ where: { id: ex.id }, data });
    else await prisma.attendance.create({ data: { userId, date: toDate(s), ...data } });
  }
}
