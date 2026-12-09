import fs from 'node:fs';
import path from 'node:path';
import prisma from './prisma.js';
import { J } from './jsonf.js';
import { toDate, toDateTime, todayStr, addMonths, monthRange, toStr } from './dates.js';
import { hashPassword } from './password.js';
import { randomToken } from './crypto.js';
import { ALL_PERMISSIONS } from './permissions.js';
import { seedBaseData } from './baseData.js';
import { getSettings } from './settings.js';
import { upsertItem } from './payrollRuns.js';
import { DOC_ROOT } from './storage.js';

const rng = (seed) => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pad = (n) => String(n).padStart(2, '0');
export const DEMO_EMAILS = { SUPER_ADMIN: 'demo-admin@demo.invalid', HR: 'demo-hr@demo.invalid', EMPLOYEE: 'demo-employee@demo.invalid' };

/**
 * Rebuilds ONLY demo rows (users.is_demo = true and rows flagged is_demo). Real data is never touched.
 * Demo accounts have random unusable passwords – they are entered through POST /api/auth/demo-login (ENABLE_DEMO=true).
 */
export async function resetDemo() {
  await seedBaseData();
  const demoIds = (await prisma.user.findMany({ where: { isDemo: true }, select: { id: true } })).map((u) => u.id);
  await prisma.$transaction([
    prisma.payrollRun.deleteMany({ where: { isDemo: true } }), prisma.holiday.deleteMany({ where: { isDemo: true } }), prisma.announcement.deleteMany({ where: { isDemo: true } }),
    prisma.salaryPayment.deleteMany({ where: { userId: { in: demoIds } } }), prisma.user.deleteMany({ where: { isDemo: true } }),
  ]);
  for (const id of demoIds) fs.rmSync(path.join(DOC_ROOT, String(id)), { recursive: true, force: true });

  const dept = async (name) => prisma.department.upsert({ where: { name }, update: {}, create: { name } });
  const ops = await dept('Operations'), acc = await dept('Accounts');
  const des = await prisma.designation.upsert({ where: { name_departmentId: { name: 'Executive', departmentId: ops.id } }, update: {}, create: { name: 'Executive', departmentId: ops.id } }).catch(() => prisma.designation.findFirst({ where: { name: 'Executive' } }));
  const unusable = await hashPassword(randomToken(24) + 'aA1!');
  const mk = async (email, role, name, code, extra = {}) => {
    const u = await prisma.user.create({ data: { email, passwordHash: unusable, role, isDemo: true } });
    await prisma.employeeProfile.create({ data: { userId: u.id, employeeCode: code, name, company: 'Demo Company Pvt Ltd', departmentId: ops.id, designationId: des?.id, joinDate: toDate('2026-01-05'), monthlySalary: 30000, ...extra } });
    return u;
  };
  const sa = await mk(DEMO_EMAILS.SUPER_ADMIN, 'SUPER_ADMIN', 'Demo Owner', 'DEMO-ADM');
  const hr = await mk(DEMO_EMAILS.HR, 'HR', 'Demo HR Manager', 'DEMO-HR1');
  await prisma.hrPermission.createMany({ data: ALL_PERMISSIONS.filter((p) => !['backup.manage', 'settings.manage'].includes(p)).map((permission) => ({ userId: hr.id, permission })) });
  const names = ['Demo Employee', 'Riya Verma', 'Karan Mehta', 'Sana Khan', 'Vikram Rao'];
  const emps = [];
  for (const [i, n] of names.entries()) emps.push(await mk(i === 0 ? DEMO_EMAILS.EMPLOYEE : `demo-emp${i}@demo.invalid`, 'EMPLOYEE', n, `DEMO-${String(i + 1).padStart(3, '0')}`, { departmentId: i % 2 ? acc.id : ops.id, monthlySalary: 25000 + i * 4000 }));

  const today = todayStr(), cur = today.slice(0, 7), start = addMonths(cur, -3), y = cur.slice(0, 4);
  const hol = [[`${y}-01-26`, 'Republic Day'], [`${y}-08-15`, 'Independence Day'], [`${y}-10-02`, 'Gandhi Jayanti'], [`${y}-12-25`, 'Christmas']];
  await prisma.holiday.createMany({ data: hol.map(([d, name]) => ({ userId: sa.id, isDemo: true, date: toDate(d), name })) });
  const hset = new Set(hol.map((h) => h[0]));
  const r = rng(42), att = [];
  for (const e of emps) {
    let lateN = {};
    for (let t = monthRange(start).first.getTime(); t < toDate(today).getTime(); t += 86400000) {
      const s = toStr(new Date(t)), m = s.slice(0, 7);
      if (new Date(t).getUTCDay() === 0 || hset.has(s) || s < '2026-01-05') continue;
      const x = r(), base = { userId: e.id, date: toDate(s) };
      if (x < 0.04) continue;
      if (x < 0.07) { att.push({ ...base, status: 'PAID_LEAVE', note: 'Casual leave' }); continue; }
      if (x < 0.10) { att.push({ ...base, status: 'HALF_DAY', checkIn: toDateTime(s, '09:40'), checkOut: toDateTime(s, '14:00') }); continue; }
      const late = x < 0.2; let status = 'PRESENT', lateCount = 0;
      if (late) { lateN[m] = (lateN[m] || 0) + 1; lateCount = lateN[m]; status = lateCount > 3 ? 'HALF_DAY' : 'LATE'; }
      att.push({ ...base, status, isLate: late, lateCount, checkIn: toDateTime(s, late ? '09:55' : `09:${pad(15 + Math.floor(r() * 25))}`), checkOut: toDateTime(s, `18:${pad(30 + Math.floor(r() * 25))}`) });
    }
  }
  await prisma.attendance.createMany({ data: att });
  const lt = await prisma.leaveType.findFirst({ where: { name: 'Casual Leave' } });
  await prisma.leaveRequest.createMany({ data: [
    { userId: emps[0].id, startDate: toDate(`${cur}-20`), endDate: toDate(`${cur}-21`), category: lt.name, isPaid: true, reason: 'Family function', status: 'PENDING' },
    { userId: emps[1].id, startDate: toDate(`${cur}-24`), endDate: toDate(`${cur}-24`), category: lt.name, isPaid: true, reason: 'Personal work', status: 'PENDING' },
  ] });
  await prisma.workLog.createMany({ data: Array.from({ length: 12 }, (_, i) => ({ userId: emps[0].id, workDate: new Date(toDate(today).getTime() - (i + 1) * 86400000), title: ['Dispatch planning', 'Invoice reconciliation', 'Client follow-ups'][i % 3], description: 'Demo task description.', startTime: '10:00', endTime: '12:30', status: i % 4 === 0 ? 'IN_PROGRESS' : 'COMPLETED' })) });
  await prisma.announcement.create({ data: { title: 'Welcome to the demo', body: 'This is a demo workspace with fake data. Nothing here affects real records.', isDemo: true, createdById: sa.id } });

  for (const e of emps) await prisma.salaryRevision.create({ data: { userId: e.id, effectiveFrom: toDate('2026-01-01'), monthlyGross: e.id ? 0 : 0, components: '[]', reason: 'Initial', createdById: sa.id, approvedById: sa.id, approvedAt: new Date(), status: 'APPROVED' } }).then(async (rev) => {
    const p = await prisma.employeeProfile.findUnique({ where: { userId: e.id } }), g = p.monthlySalary;
    await prisma.salaryRevision.update({ where: { id: rev.id }, data: { monthlyGross: g, components: J.s([{ code: 'BASIC', name: 'Basic Salary', type: 'EARNING', amount: Math.round(g * 0.5) }, { code: 'HRA', name: 'HRA', type: 'EARNING', amount: Math.round(g * 0.3) }, { code: 'SPECIAL', name: 'Special Allowance', type: 'EARNING', amount: g - Math.round(g * 0.5) - Math.round(g * 0.3) }]) } });
  });
  const settings = await getSettings(), users = await prisma.user.findMany({ where: { isDemo: true, role: 'EMPLOYEE' }, include: { profile: true } });
  for (const m of [addMonths(cur, -2), addMonths(cur, -1)]) {
    const run = await prisma.payrollRun.create({ data: { month: m, version: 1, status: 'PUBLISHED', isDemo: true, createdById: sa.id, finalizedById: sa.id, finalizedAt: new Date(), publishedById: hr.id, publishedAt: new Date() } });
    for (const u of users) {
      const o = await upsertItem(prisma, run, u, [], settings); if (o.skipped) continue;
      await prisma.payslip.create({ data: { itemId: o.item.id, userId: u.id, month: m, payslipNo: `PS-${m.replace('-', '')}-${u.profile.employeeCode.replace(/-/g, '')}`, version: 1, publishedAt: new Date(), publishedById: hr.id } });
      await prisma.salaryPayment.create({ data: { userId: u.id, month: m, amount: o.item.net, paidOn: toDate(`${addMonths(m, 1)}-05`), mode: 'BANK_TRANSFER', reference: 'DEMO-TXN', recordedById: hr.id } });
    }
  }
}
