import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zDate, zId, zPage, paginate, zReason } from '../lib/http.js';
import { audited, diff } from '../lib/audit.js';
import { hasPermission } from '../lib/permissions.js';
import { requirePerm, requireAnyPerm, resolveTarget, staffOnly, deny } from '../middleware/auth.js';
import { hashPassword } from '../lib/password.js';
import { randomToken, encrypt, decrypt } from '../lib/crypto.js';
import { revokeAllSessions } from '../lib/sessions.js';
import { toDate, toStr, todayStr } from '../lib/dates.js';
import { getSettings } from '../lib/settings.js';
import { notify } from '../lib/notify.js';

const r = Router();
r.use(staffOnly);

const ymd = (d) => (d ? toStr(d) : null);
export const staffView = (u, { sensitive = false } = {}) => {
  const p = u.profile || {};
  const v = {
    id: u.id, email: u.email, role: u.role, isActive: u.isActive, twoFactorEnabled: u.twoFactorEnabled, lastLoginAt: u.lastLoginAt,
    name: p.name, employeeCode: p.employeeCode, departmentId: p.departmentId, department: p.department?.name || null,
    designationId: p.designationId, designation: p.designation?.name || null, shiftId: p.shiftId, shift: p.shift?.name || null,
    managerId: p.managerId, employmentType: p.employmentType, workLocation: p.workLocation, joinDate: ymd(p.joinDate), exitDate: ymd(p.exitDate),
    phone: p.phone, address: p.address, dob: ymd(p.dob), emergencyName: p.emergencyName, emergencyPhone: p.emergencyPhone,
    officeStart: p.officeStart, officeEnd: p.officeEnd, lateThreshold: p.lateThreshold, lateAllowance: p.lateAllowance, weekOffDays: p.weekOffDays, salaryMethod: p.salaryMethod,
    bankName: p.bankName, ifsc: p.ifsc,
  };
  if (sensitive) { v.bankAccount = p.bankAccountEnc ? decrypt(p.bankAccountEnc) : null; v.pan = p.panEnc ? decrypt(p.panEnc) : null; }
  return v;
};

const nextCode = async (db) => {
  const rows = await db.employeeProfile.findMany({ where: { employeeCode: { startsWith: 'EMP-' } }, select: { employeeCode: true } });
  const max = rows.reduce((m, x) => Math.max(m, parseInt(x.employeeCode.slice(4), 10) || 0), 0);
  return `EMP-${String(max + 1).padStart(3, '0')}`;
};

// list
r.get('/', requirePerm('employee.view'), async (req, res) => {
  const q = parse(zPage.extend({ q: z.string().max(60).optional(), departmentId: z.coerce.number().int().optional(), status: z.enum(['active', 'inactive', 'all']).default('active'), role: z.enum(['EMPLOYEE', 'HR', 'ALL']).default('EMPLOYEE') }), req.query);
  const role = req.user.role === 'HR' ? 'EMPLOYEE' : q.role;
  const where = {
    isDemo: req.user.isDemo, deletedAt: null, ...(role !== 'ALL' ? { role } : {}),
    ...(q.status !== 'all' ? { isActive: q.status === 'active' } : {}),
    profile: { is: { ...(q.departmentId ? { departmentId: q.departmentId } : {}), ...(q.q ? { OR: [{ name: { contains: q.q } }, { employeeCode: { contains: q.q } }] } : {}) } },
  };
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({ where, include: { profile: { include: { department: true, designation: true } } }, orderBy: { id: 'asc' }, ...paginate(q) }),
  ]);
  res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map((u) => staffView(u)) });
});

// light list for dropdowns
r.get('/options', requireAnyPerm('employee.view', 'attendance.view_all', 'leave.view_all', 'leave.approve', 'salary.view_all', 'documents.manage', 'worklog.view_all', 'audit.view'), async (req, res) => {
  const rows = await prisma.user.findMany({ where: { isDemo: req.user.isDemo, deletedAt: null, isActive: true, ...(req.user.role === 'HR' ? { role: 'EMPLOYEE' } : {}) }, include: { profile: { select: { name: true, employeeCode: true, departmentId: true } } }, orderBy: { id: 'asc' } });
  res.json(rows.map((u) => ({ id: u.id, name: u.profile?.name, employeeCode: u.profile?.employeeCode, departmentId: u.profile?.departmentId, role: u.role })));
});

const profileFields = {
  name: z.string().trim().min(2).max(100), departmentId: z.number().int().nullable().optional(), designationId: z.number().int().nullable().optional(),
  shiftId: z.number().int().nullable().optional(), managerId: z.number().int().nullable().optional(),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'PROBATION']).optional(), workLocation: z.string().trim().max(100).optional(),
  joinDate: zDate, phone: z.string().trim().max(20).regex(/^[0-9+\-() ]*$/).optional(), address: z.string().trim().max(500).optional(), dob: zDate.optional(),
  emergencyName: z.string().trim().max(100).optional(), emergencyPhone: z.string().trim().max(20).regex(/^[0-9+\-() ]*$/).optional(),
  officeStart: z.string().regex(/^\d\d:\d\d$/).optional(), officeEnd: z.string().regex(/^\d\d:\d\d$/).optional(), lateThreshold: z.string().regex(/^\d\d:\d\d$/).optional(),
  lateAllowance: z.number().int().min(0).max(31).optional(), weekOffDays: z.string().regex(/^[0-6](,[0-6])*$|^$/).optional(), salaryMethod: z.enum(['FIXED_30', 'CALENDAR', 'WORKING_DAYS']).optional(),
  bankName: z.string().trim().max(100).optional(), bankAccount: z.string().trim().max(34).regex(/^[0-9A-Za-z]*$/).optional(), ifsc: z.string().trim().max(20).optional(), pan: z.string().trim().max(15).optional(),
};
const createSchema = z.object({ email: z.string().trim().toLowerCase().email().max(120), ...profileFields, initialSalary: z.object({ monthlyGross: z.number().int().min(0), reason: z.string().max(200).default('Initial salary') }).optional() });

const profileData = (b) => {
  const d = { ...b }; delete d.email; delete d.initialSalary; delete d.bankAccount; delete d.pan;
  if (b.joinDate) d.joinDate = toDate(b.joinDate); if (b.dob) d.dob = toDate(b.dob);
  if (b.bankAccount !== undefined) d.bankAccountEnc = b.bankAccount ? encrypt(b.bankAccount) : null;
  if (b.pan !== undefined) d.panEnc = b.pan ? encrypt(b.pan.toUpperCase()) : null;
  return d;
};
const checkRefs = async (b) => {
  if (b.departmentId && !(await prisma.department.findFirst({ where: { id: b.departmentId, isActive: true } }))) throw httpErr(400, 'Department not found');
  if (b.designationId && !(await prisma.designation.findFirst({ where: { id: b.designationId, isActive: true } }))) throw httpErr(400, 'Designation not found');
  if (b.shiftId && !(await prisma.shift.findFirst({ where: { id: b.shiftId, isActive: true } }))) throw httpErr(400, 'Shift not found');
  if (b.managerId && !(await prisma.user.findFirst({ where: { id: b.managerId, deletedAt: null, isActive: true } }))) throw httpErr(400, 'Reporting manager not found');
};

r.post('/', requirePerm('employee.create'), async (req, res) => {
  const b = parse(createSchema, req.body); await checkRefs(b);
  if (await prisma.user.findUnique({ where: { email: b.email } })) throw httpErr(400, 'An account with this email already exists');
  const settings = await getSettings();
  const temp = `Tmp-${randomToken(9)}9!`;
  const passwordHash = await hashPassword(temp);
  let created;
  for (let attempt = 0; attempt < 4 && !created; attempt++) {
    try {
      created = await audited(req, (c) => ({ action: 'EMPLOYEE_CREATED', module: 'EMPLOYEE', target: { id: c.id }, next: { employeeCode: c.code, email: b.email, name: b.name, joinDate: b.joinDate, departmentId: b.departmentId ?? null, designationId: b.designationId ?? null } }), async (tx) => {
        const code = await nextCode(tx);
        const u = await tx.user.create({ data: { email: b.email, passwordHash, role: 'EMPLOYEE', isDemo: req.user.isDemo, mustChangePassword: true } });
        const d = profileData(b);
        await tx.employeeProfile.create({ data: {
          userId: u.id, employeeCode: code, company: settings.company.name, officeStart: settings.attendance.defaultOfficeStart, officeEnd: settings.attendance.defaultOfficeEnd,
          lateThreshold: settings.attendance.defaultLateThreshold, lateAllowance: settings.attendance.defaultLateAllowance, salaryMethod: settings.payroll.defaultMethod, ...d,
        } });
        if (b.initialSalary) {
          if (!hasPermission(req.user, 'salary.edit')) deny(req, 'salary.edit');
          await tx.salaryRevision.create({ data: { userId: u.id, effectiveFrom: toDate(b.joinDate), monthlyGross: b.initialSalary.monthlyGross, components: JSON.stringify([{ code: 'BASIC', name: 'Basic Salary', type: 'EARNING', amount: b.initialSalary.monthlyGross }]), reason: b.initialSalary.reason, status: 'APPROVED', createdById: req.user.id, approvedById: req.user.id, approvedAt: new Date() } });
          await tx.employeeProfile.update({ where: { userId: u.id }, data: { monthlySalary: b.initialSalary.monthlyGross } });
        }
        return { id: u.id, code };
      });
    } catch (e) { if (e.code !== 'P2002' || attempt === 3) throw e; }
  }
  res.status(201).json({ id: created.id, employeeCode: created.code, email: b.email, temporaryPassword: temp, note: 'Share this temporary password securely. The employee must change it at first login. It is shown only once.' });
});

r.get('/:id', requirePerm('employee.view'), async (req, res) => {
  const t = await resolveTarget(req, req.params.id, 'employee.view');
  res.json(staffView(t, { sensitive: hasPermission(req.user, 'employee.view_sensitive') }));
});

const HISTORY_FIELDS = { departmentId: 'Department', designationId: 'Designation', managerId: 'Reporting manager', employmentType: 'Employment type', joinDate: 'Joining date' };
r.put('/:id', requirePerm('employee.edit'), async (req, res) => {
  const t = await resolveTarget(req, req.params.id, 'employee.edit');
  const b = parse(z.object({ ...Object.fromEntries(Object.entries(profileFields).map(([k, v]) => [k, v.optional()])), reason: zReason.optional() }).strict(), req.body);
  const reason = b.reason; delete b.reason;
  await checkRefs(b);
  if (b.managerId === t.id) throw httpErr(400, 'An employee cannot report to themselves');
  if (b.bankAccount !== undefined || b.pan !== undefined) if (!hasPermission(req.user, 'employee.view_sensitive')) deny(req, 'employee.view_sensitive');
  const cur = t.profile;
  const curView = { ...cur, joinDate: ymd(cur.joinDate), dob: ymd(cur.dob) };
  const d = profileData(b);
  const { previous, next, changed } = diff(curView, { ...b, bankAccount: undefined, pan: undefined }, Object.keys(b).filter((k) => !['bankAccount', 'pan'].includes(k)));
  if (b.bankAccount !== undefined) { previous.bankAccount = cur.bankAccountEnc ? '[ENCRYPTED]' : null; next.bankAccount = b.bankAccount ? '[CHANGED]' : null; }
  if (b.pan !== undefined) { previous.pan = cur.panEnc ? '[ENCRYPTED]' : null; next.pan = b.pan ? '[CHANGED]' : null; }
  if (!changed && !Object.keys(next).length) return res.json({ ok: true, unchanged: true });
  await audited(req, [{ action: 'EMPLOYEE_UPDATED', module: 'EMPLOYEE', target: { id: t.id }, previous, next, reason }], async (tx) => {
    await tx.employeeProfile.update({ where: { userId: t.id }, data: d });
    for (const [k, label] of Object.entries(HISTORY_FIELDS)) {
      if (k in next) await tx.employmentHistory.create({ data: { userId: t.id, field: label, oldValue: previous[k] == null ? null : String(previous[k]), newValue: next[k] == null ? null : String(next[k]), effectiveOn: toDate(todayStr()), changedById: req.user.id } });
    }
  });
  res.json({ ok: true });
});

r.post('/:id/status', requirePerm('employee.deactivate'), async (req, res) => {
  const t = await resolveTarget(req, req.params.id, 'employee.deactivate');
  const b = parse(z.object({ active: z.boolean(), exitDate: zDate.nullable().optional(), reason: zReason }), req.body);
  if (t.id === req.user.id) throw httpErr(400, 'You cannot deactivate your own account');
  if (t.role === 'SUPER_ADMIN') deny(req, 'protect-super-admin');
  await audited(req, { action: b.active ? 'EMPLOYEE_ACTIVATED' : 'EMPLOYEE_DEACTIVATED', module: 'EMPLOYEE', target: { id: t.id },
    previous: { isActive: t.isActive, exitDate: ymd(t.profile.exitDate) }, next: { isActive: b.active, exitDate: b.active ? null : b.exitDate || todayStr() }, reason: b.reason }, async (tx) => {
    await tx.user.update({ where: { id: t.id }, data: { isActive: b.active, tokenVersion: { increment: 1 } } });
    await tx.employeeProfile.update({ where: { userId: t.id }, data: { exitDate: b.active ? null : toDate(b.exitDate || todayStr()) } });
    if (!b.active) await tx.session.updateMany({ where: { userId: t.id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'DEACTIVATED' } });
  });
  res.json({ ok: true });
});

r.post('/:id/reset-password', requirePerm('employee.edit'), async (req, res) => {
  const t = await resolveTarget(req, req.params.id, 'employee.edit');
  if (t.isDemo) throw httpErr(403, 'Not available in demo mode');
  const temp = `Tmp-${randomToken(9)}9!`;
  await audited(req, { action: 'PASSWORD_RESET_BY_ADMIN', module: 'SECURITY', target: { id: t.id }, reason: 'Temporary password issued' }, async (tx) => {
    await tx.user.update({ where: { id: t.id }, data: { passwordHash: await hashPassword(temp), mustChangePassword: true, failedLogins: 0, lockedUntil: null, tokenVersion: { increment: 1 } } });
    await tx.session.updateMany({ where: { userId: t.id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'ADMIN_RESET' } });
  });
  res.json({ temporaryPassword: temp });
});

r.get('/:id/history', requirePerm('employee.view'), async (req, res) => {
  const t = await resolveTarget(req, req.params.id, 'employee.view');
  res.json(await prisma.employmentHistory.findMany({ where: { userId: t.id }, orderBy: { id: 'desc' }, take: 200 }));
});

// ── profile change requests raised by employees
r.get('/requests/changes', requirePerm('employee.edit'), async (req, res) => {
  const rows = await prisma.profileChangeRequest.findMany({ where: { user: { isDemo: req.user.isDemo } }, orderBy: [{ status: 'asc' }, { id: 'desc' }], take: 100, include: { user: { include: { profile: { select: { name: true, employeeCode: true } } } } } });
  res.json(rows.map((x) => ({ ...x, employee: x.user.profile?.name, employeeCode: x.user.profile?.employeeCode, user: undefined })));
});
r.post('/requests/changes/:rid/review', requirePerm('employee.edit'), async (req, res) => {
  const b = parse(z.object({ approve: z.boolean(), note: z.string().max(500).optional() }), req.body);
  const cr = await prisma.profileChangeRequest.findFirst({ where: { id: Number(req.params.rid), user: { isDemo: req.user.isDemo } } });
  if (!cr || cr.status !== 'PENDING') throw httpErr(404, 'Request not found or already reviewed');
  const t = await resolveTarget(req, cr.userId, 'employee.edit');
  const map = { name: ['name', (v) => v], dob: ['dob', (v) => toDate(zDate.parse(v))], bankName: ['bankName', (v) => v], ifsc: ['ifsc', (v) => v], bankAccount: ['bankAccountEnc', (v) => encrypt(v)], pan: ['panEnc', (v) => encrypt(v.toUpperCase())] };
  await audited(req, { action: b.approve ? 'PROFILE_CHANGE_APPROVED' : 'PROFILE_CHANGE_REJECTED', module: 'EMPLOYEE', target: { id: t.id }, previous: { field: cr.field }, next: { field: cr.field, value: ['bankAccount', 'pan'].includes(cr.field) ? '[CHANGED]' : cr.newValue }, reason: b.note }, async (tx) => {
    await tx.profileChangeRequest.update({ where: { id: cr.id }, data: { status: b.approve ? 'APPROVED' : 'REJECTED', reviewedById: req.user.id, reviewNote: b.note || null, reviewedAt: new Date() } });
    if (b.approve) { const [col, fn] = map[cr.field]; await tx.employeeProfile.update({ where: { userId: t.id }, data: { [col]: fn(cr.newValue) } }); }
    await notify(t.id, { type: 'PROFILE', title: `Profile change ${b.approve ? 'approved' : 'rejected'}`, body: cr.field }, tx);
  });
  res.json({ ok: true });
});

export default r;
