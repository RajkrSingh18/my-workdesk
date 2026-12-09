import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDays, summarizeAttendance, computePayroll, statutoryAmount, pickRevision } from '../src/lib/payrollCalc.js';
import { amountInWords } from '../src/lib/amountWords.js';

const mkMonth = ({ month = '2026-10', daysInMonth = 31, recs = {}, holidays = {}, emp = {}, today = '2026-11-18' } = {}) =>
  buildDays({ month, daysInMonth, recs: new Map(Object.entries(recs)), holidays: new Map(Object.entries(holidays)),
    emp: { joinDate: null, exitDate: null, weekOff: [0], ...emp }, today });
const sumOf = (m, method = 'FIXED_30', gross = 30000) =>
  summarizeAttendance({ days: m.days, scheduled: m.scheduled, method, gross, officeStart: '09:30', officeEnd: '18:30', lateAllowance: 3 });
const structure = (gross = 30000, extra = []) => ({ monthlyGross: gross, components: [{ code: 'BASIC', name: 'Basic', type: 'EARNING', amount: gross }, ...extra] });
// October 2026: 31 days, Sundays = 4,11,18,25 -> 27 scheduled days
const presentAll = () => Object.fromEntries(Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`).filter((d) => ![4, 11, 18, 25].includes(Number(d.slice(8)))).map((d) => [d, { status: 'PRESENT' }]));

test('full attendance => no deduction, net = gross', () => {
  const m = mkMonth({ recs: presentAll() }); const a = sumOf(m);
  const r = computePayroll({ structure: structure(), att: a, days: m.days });
  assert.equal(r.totalDeductions, 0); assert.equal(r.net, 30000); assert.equal(m.scheduled, 27);
});

test('derived absent days deduct perDay each (FIXED_30), weekly offs are not absences', () => {
  const recs = presentAll(); delete recs['2026-10-06']; delete recs['2026-10-07'];
  const m = mkMonth({ recs }); const a = sumOf(m);
  assert.equal(a.absent, 2);
  const r = computePayroll({ structure: structure(), att: a, days: m.days });
  assert.equal(r.totalDeductions, 2000); assert.equal(r.net, 28000);
});

test('half day deducts 0.5 day; unpaid leave a full day; paid leave nothing; no double deduction on one date', () => {
  const recs = presentAll();
  recs['2026-10-06'] = { status: 'HALF_DAY' }; recs['2026-10-07'] = { status: 'UNPAID_LEAVE' }; recs['2026-10-08'] = { status: 'PAID_LEAVE' };
  const m = mkMonth({ recs }); const r = computePayroll({ structure: structure(), att: sumOf(m), days: m.days });
  assert.equal(r.totalDeductions, 500 + 1000);
  assert.equal(r.deductions.length, 2);
});

test('holidays and weekly offs are never absent even without records', () => {
  const recs = presentAll(); delete recs['2026-10-02']; // 2 Oct is a holiday
  const m = mkMonth({ recs, holidays: { '2026-10-02': 'Gandhi Jayanti' } });
  assert.equal(sumOf(m).absent, 0);
  assert.equal(m.days.find((d) => d.date === '2026-10-02').status, 'HOLIDAY');
});

test('CALENDAR method uses days in month; WORKING_DAYS uses scheduled days', () => {
  const recs = presentAll(); delete recs['2026-10-06'];
  const m = mkMonth({ recs });
  assert.equal(sumOf(m, 'CALENDAR', 31000).divisor, 31);
  const r1 = computePayroll({ structure: structure(31000), att: sumOf(m, 'CALENDAR', 31000), days: m.days });
  assert.equal(r1.totalDeductions, 1000);
  const r2 = computePayroll({ structure: structure(27000), att: sumOf(m, 'WORKING_DAYS', 27000), days: m.days });
  assert.equal(sumOf(m, 'WORKING_DAYS', 27000).divisor, 27); assert.equal(r2.totalDeductions, 1000);
});

test('joining date: days before joining are NOT absent and are charged as not-in-employment (prorated)', () => {
  const recs = {}; for (let d = 16; d <= 31; d++) if (![18, 25].includes(d)) recs[`2026-10-${d}`] = { status: 'PRESENT' };
  const m = mkMonth({ recs, emp: { joinDate: '2026-10-16' } }); const a = sumOf(m);
  assert.equal(a.absent, 0); assert.equal(a.notEmployed, 15);
  const r = computePayroll({ structure: structure(), att: a, days: m.days });
  assert.equal(r.deductions.find((d) => d.code === 'NOT_EMPLOYED').amount, 15000); // 15 days * 1000
  assert.equal(r.net, 15000);
});

test('exit date: days after exit are not absent and are prorated', () => {
  const recs = {}; for (let d = 1; d <= 10; d++) if (d !== 4) recs[`2026-10-${String(d).padStart(2, '0')}`] = { status: 'PRESENT' };
  const m = mkMonth({ recs, emp: { exitDate: '2026-10-10' } }); const a = sumOf(m);
  assert.equal(a.absent, 0); assert.equal(a.notEmployed, 21);
  const r = computePayroll({ structure: structure(), att: a, days: m.days });
  assert.equal(r.net, 30000 - 21000);
});

test('WORKING_DAYS joiner: only scheduled (non-off, non-holiday) pre-joining days are charged', () => {
  const m = mkMonth({ emp: { joinDate: '2026-10-16' }, recs: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`2026-10-${16 + i}`, { status: 'PRESENT' }]).filter(([d]) => !['2026-10-18', '2026-10-25'].includes(d))) });
  const a = sumOf(m, 'WORKING_DAYS', 27000);
  assert.equal(a.notEmployedCharged, 13); // 15 pre-join days minus Sundays 4,11
});

test('future days are not derived as absent', () => {
  const m = mkMonth({ month: '2026-11', daysInMonth: 30, today: '2026-11-10' });
  assert.equal(m.days.find((d) => d.date === '2026-11-20').status, null);
  assert.equal(m.days.find((d) => d.date === '2026-11-09').status, 'ABSENT');
});

test('statutory rules are configurable: rate, cap, eligibility, slabs, disabled', () => {
  assert.equal(statutoryAmount({ enabled: true, type: 'PERCENT', base: 'BASIC', rate: 12, cap: 1800 }, { basic: 20000, gross: 30000 }), 1800);
  assert.equal(statutoryAmount({ enabled: true, type: 'PERCENT', base: 'BASIC', rate: 12 }, { basic: 10000, gross: 30000 }), 1200);
  assert.equal(statutoryAmount({ enabled: true, type: 'PERCENT', base: 'GROSS', rate: 1, maxGross: 21000 }, { basic: 10000, gross: 30000 }), 0);
  assert.equal(statutoryAmount({ enabled: false, type: 'PERCENT', base: 'BASIC', rate: 12 }, { basic: 10000, gross: 30000 }), 0);
  const slab = { enabled: true, type: 'SLAB', base: 'GROSS', slabs: [{ upTo: 10000, amount: 0 }, { upTo: 25000, amount: 150 }, { upTo: 999999, amount: 200 }] };
  assert.equal(statutoryAmount(slab, { basic: 1, gross: 20000 }), 150); assert.equal(statutoryAmount(slab, { basic: 1, gross: 90000 }), 200);
});

test('structure deductions + manual adjustments + overtime', () => {
  const recs = presentAll();
  const m = mkMonth({ recs });
  const st = { monthlyGross: 30000, components: [
    { code: 'BASIC', name: 'Basic', type: 'EARNING', amount: 15000 }, { code: 'HRA', name: 'HRA', type: 'EARNING', amount: 9000 }, { code: 'SPECIAL', name: 'Special', type: 'EARNING', amount: 6000 },
    { code: 'PF', name: 'PF', type: 'DEDUCTION', rule: 'PF' }, { code: 'TDS', name: 'TDS', type: 'DEDUCTION', amount: 500 } ] };
  const settings = { statutory: { PF: { enabled: true, type: 'PERCENT', base: 'BASIC', rate: 12 } } };
  const r = computePayroll({ structure: st, att: sumOf(m), settings, days: m.days, adjustments: [{ type: 'EARNING', label: 'Diwali bonus', amount: 2000 }, { type: 'DEDUCTION', label: 'Advance recovery', amount: 1000 }] });
  assert.equal(r.earnings.length, 4); assert.equal(r.grossEarnings, 32000);
  assert.equal(r.totalDeductions, 1800 + 500 + 1000); assert.equal(r.net, 32000 - 3300);
});

test('inconsistent structure falls back to a single basic line equal to gross', () => {
  const r = computePayroll({ structure: { monthlyGross: 30000, components: [{ code: 'BASIC', name: 'Basic', type: 'EARNING', amount: 100 }] }, att: sumOf(mkMonth({ recs: presentAll() })), days: [] });
  assert.equal(r.grossEarnings, 30000);
});

test('late policy (configurable) and overtime policy', () => {
  const recs = presentAll();
  for (const d of [1, 2, 3, 5, 6]) recs[`2026-10-0${d}`] = { status: 'LATE', isLate: true };
  recs['2026-10-07'] = { status: 'PRESENT', checkIn: '2026-10-07T04:00:00Z', checkOut: '2026-10-07T14:00:00Z' }; // 10 h vs 9 h shift => 60 min OT
  const m = mkMonth({ recs }); const a = sumOf(m); assert.equal(a.lates, 5);
  const r = computePayroll({ structure: structure(), att: a, days: m.days, settings: { lateDeduction: { enabled: true, graceCount: 3, type: 'DAYS', value: 0.5 }, overtime: { enabled: true, multiplier: 2, minMinutes: 30 } } });
  assert.equal(r.deductions.find((d) => d.code === 'LATE').amount, 1000); // 2 extra lates * .5 day * 1000
  assert.ok(r.earnings.find((e) => e.code === 'OVERTIME').amount > 0);
});

test('salary revisions: effective-dated pick, pending ignored', () => {
  const revs = [{ id: 1, status: 'APPROVED', effectiveFrom: '2026-01-01', monthlyGross: 30000 }, { id: 2, status: 'APPROVED', effectiveFrom: '2026-11-01', monthlyGross: 35000 }, { id: 3, status: 'PENDING', effectiveFrom: '2026-10-01', monthlyGross: 99999 }];
  assert.equal(pickRevision(revs, '2026-10-01').monthlyGross, 30000);
  assert.equal(pickRevision(revs, '2026-11-01').monthlyGross, 35000);
  assert.equal(pickRevision(revs, '2025-12-31'), null);
});

test('amount in words (Indian system)', () => {
  assert.equal(amountInWords(35000), 'Rupees Thirty Five Thousand Only');
  assert.equal(amountInWords(0), 'Rupees Zero Only');
  assert.match(amountInWords(1234567), /Twelve Lakh Thirty Four Thousand/);
});
