// Pure payroll mathematics. NO database access here so every edge case can be unit-tested.
// All money is whole rupees (integers). Rounding: Math.round per line item.

export const METHODS = ['FIXED_30', 'CALENDAR', 'WORKING_DAYS'];
export const DAY_STATUSES = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LATE', 'PAID_LEAVE', 'UNPAID_LEAVE', 'WEEKLY_OFF', 'HOLIDAY', 'NOT_EMPLOYED'];

const dowOf = (date) => new Date(date + 'T00:00:00Z').getUTCDay();
const hmToMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

/**
 * Build the per-day status list of a month.
 * recs: Map date -> {status,isLate,checkIn,checkOut,note}  holidays: Map date -> name
 * emp: { joinDate:'YYYY-MM-DD'|null, exitDate:'YYYY-MM-DD'|null, weekOff:[0..6] }
 * today: 'YYYY-MM-DD' (days >= today are never derived as absent)
 */
export function buildDays({ month, daysInMonth, recs, holidays, emp, today }) {
  const out = [];
  let scheduled = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const dow = dowOf(date);
    const r = recs.get(date), h = holidays.get(date);
    const isOff = emp.weekOff.includes(dow);
    const employed = (!emp.joinDate || date >= emp.joinDate) && (!emp.exitDate || date <= emp.exitDate);
    let status = null, derived = false;
    if (!employed) status = 'NOT_EMPLOYED';
    else if (r) status = r.status;
    else if (h) status = 'HOLIDAY';
    else if (isOff) status = 'WEEKLY_OFF';
    else if (date < today) { status = 'ABSENT'; derived = true; }
    if (!isOff && !h) scheduled++;
    out.push({
      date, dow, status, derived, holiday: h || null, workday: !isOff && !h,
      checkIn: r?.checkIn || null, checkOut: r?.checkOut || null,
      hours: r?.checkIn && r?.checkOut ? +((new Date(r.checkOut) - new Date(r.checkIn)) / 3600000).toFixed(2) : null,
      isLate: r?.isLate || false, lateCount: r?.lateCount || 0, note: r?.note || null,
    });
  }
  return { days: out, scheduled };
}

/** Attendance counters + per-day value for a salary method. */
export function summarizeAttendance({ days, scheduled, method, gross, officeStart, officeEnd, lateAllowance }) {
  const c = {};
  days.forEach((d) => { if (d.status) c[d.status] = (c[d.status] || 0) + 1; });
  const total = days.length;
  const divisor = method === 'WORKING_DAYS' ? Math.max(scheduled, 1) : method === 'CALENDAR' ? total : 30;
  const perDay = gross / divisor;
  const shiftHours = Math.max((hmToMin(officeEnd) - hmToMin(officeStart)) / 60, 1);
  const lates = days.filter((d) => d.isLate).length;
  const notEmployedDays = days.filter((d) => d.status === 'NOT_EMPLOYED');
  const notEmployedCount = method === 'WORKING_DAYS' ? notEmployedDays.filter((d) => d.workday).length : notEmployedDays.length;
  return {
    totalDays: total, present: (c.PRESENT || 0) + (c.LATE || 0), absent: c.ABSENT || 0, half: c.HALF_DAY || 0,
    unpaidLeave: c.UNPAID_LEAVE || 0, paidLeave: c.PAID_LEAVE || 0, holidays: c.HOLIDAY || 0, weekOffs: c.WEEKLY_OFF || 0,
    notEmployed: c.NOT_EMPLOYED || 0, notEmployedCharged: notEmployedCount,
    lates, lateAllowance, remainingGrace: Math.max(0, lateAllowance - lates),
    scheduled, method, divisor, perDay: +perDay.toFixed(2), perHour: +(perDay / shiftHours).toFixed(2), shiftHours,
  };
}

/** Statutory rule evaluation. rule = settings.statutory[code]. Returns whole rupees. */
export function statutoryAmount(rule, { basic, gross }) {
  if (!rule || !rule.enabled) return 0;
  const base = rule.base === 'GROSS' ? gross : basic;
  if (rule.maxGross && gross > rule.maxGross) return 0;              // eligibility ceiling (e.g. ESI)
  if (rule.minGross && gross < rule.minGross) return 0;
  if (rule.type === 'SLAB') {
    const slab = (rule.slabs || []).slice().sort((a, b) => a.upTo - b.upTo).find((s) => base <= s.upTo);
    return slab ? Math.round(slab.amount) : Math.round((rule.slabs || []).at(-1)?.amount || 0);
  }
  let amt = (base * (rule.rate || 0)) / 100;
  if (rule.cap) amt = Math.min(amt, rule.cap);
  return Math.round(amt);
}

/**
 * computePayroll – turns a salary structure + attendance summary into earnings/deductions.
 *  structure: { monthlyGross, components:[{code,name,type,amount?,rule?}] }
 *  att: result of summarizeAttendance
 *  settings: { statutory:{PF:{...}}, lateDeduction:{...}, overtime:{enabled,multiplier,minMinutes}, }
 *  days: day list (for overtime)
 *  adjustments: [{type:'EARNING'|'DEDUCTION',label,amount}]
 * No date is ever deducted twice: each day has ONE status, and every lossOfPay bucket reads a different status.
 */
export function computePayroll({ structure, att, settings = {}, days = [], adjustments = [] }) {
  const gross = structure.monthlyGross;
  const comps = structure.components || [];
  const earnings = comps.filter((c) => c.type === 'EARNING').map((c) => ({ code: c.code, name: c.name, amount: Math.round(c.amount || 0) }));
  let earned = earnings.reduce((s, e) => s + e.amount, 0);
  // structure earnings must add up to the stated gross; if not, fall back to a single line
  if (!earnings.length || earned !== gross) {
    earnings.length = 0; earnings.push({ code: 'BASIC', name: 'Basic Salary', amount: gross }); earned = gross;
  }
  const basic = earnings.find((e) => e.code === 'BASIC')?.amount ?? gross;

  const perDay = gross / att.divisor;
  const deductions = [];
  const push = (code, name, amount, kind = 'ATTENDANCE') => { if (amount > 0) deductions.push({ code, name, amount: Math.round(amount), kind }); };

  // Loss of pay (attendance based)
  push('ABSENCE', `Absent (${att.absent} day${att.absent === 1 ? '' : 's'})`, att.absent * perDay);
  push('UNPAID_LEAVE', `Unpaid leave (${att.unpaidLeave} day${att.unpaidLeave === 1 ? '' : 's'})`, att.unpaidLeave * perDay);
  push('HALF_DAY', `Half day (${att.half})`, att.half * 0.5 * perDay);
  if (att.notEmployedCharged > 0) push('NOT_EMPLOYED', `Not in employment (${att.notEmployedCharged} day${att.notEmployedCharged === 1 ? '' : 's'})`, Math.min(att.notEmployedCharged * perDay, gross));
  // Configurable late policy: extra deduction per late mark above the grace count (default: none – the half-day rule is applied at check-in)
  const ld = settings.lateDeduction;
  if (ld?.enabled && att.lates > (ld.graceCount ?? att.lateAllowance)) {
    const extra = att.lates - (ld.graceCount ?? att.lateAllowance);
    push('LATE', `Late marks (${extra})`, ld.type === 'DAYS' ? extra * (ld.value || 0) * perDay : extra * (ld.value || 0));
  }

  // Overtime (optional, policy driven)
  const ot = settings.overtime;
  if (ot?.enabled) {
    let mins = 0;
    for (const d of days) {
      if (d.status !== 'PRESENT' && d.status !== 'LATE') continue;
      if (d.hours == null) continue;
      const extra = Math.round((d.hours - att.shiftHours) * 60);
      if (extra >= (ot.minMinutes ?? 30)) mins += extra;
    }
    if (mins > 0) earnings.push({ code: 'OVERTIME', name: `Overtime (${(mins / 60).toFixed(1)} h)`, amount: Math.round((mins / 60) * att.perHour * (ot.multiplier || 1)) });
  }

  // Structure deductions: fixed amounts or statutory rules (configurable, never hardcoded)
  const grossForRules = earnings.reduce((s, e) => s + e.amount, 0);
  for (const c of comps.filter((x) => x.type === 'DEDUCTION')) {
    const amt = c.rule ? statutoryAmount(settings.statutory?.[c.rule], { basic, gross: grossForRules }) : Math.round(c.amount || 0);
    push(c.code, c.name, amt, c.rule ? 'STATUTORY' : 'FIXED');
  }

  // Manual adjustments (bonus, incentive, advance recovery …)
  for (const a of adjustments) {
    const amt = Math.round(a.amount || 0);
    if (a.type === 'EARNING') earnings.push({ code: a.code || 'ADJ_E', name: a.label, amount: amt, kind: 'ADJUSTMENT' });
    else push(a.code || 'ADJ_D', a.label, amt, 'ADJUSTMENT');
  }

  const totalEarn = earnings.reduce((s, e) => s + e.amount, 0);
  const totalDed = deductions.reduce((s, d) => s + d.amount, 0);
  return { earnings, deductions, grossEarnings: totalEarn, totalDeductions: totalDed, net: totalEarn - totalDed, perDay: +perDay.toFixed(2) };
}

/** Salary revision lookup: the latest APPROVED revision effective on or before `onDate`. */
export const pickRevision = (revisions, onDate) =>
  revisions.filter((r) => r.status === 'APPROVED' && r.effectiveFrom <= onDate).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : a.effectiveFrom > b.effectiveFrom ? -1 : b.id - a.id))[0] || null;
