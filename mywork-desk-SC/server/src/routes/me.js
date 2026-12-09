import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zId } from '../lib/http.js';
import { audited } from '../lib/audit.js';
import { checkPassword, hashPassword, passwordMessage, passwordProblems } from '../lib/password.js';
import { createSession, revokeSession, revokeAllSessions } from '../lib/sessions.js';
import { decrypt, encrypt, mask, newTotpSecret, otpauthUri, verifyTotp } from '../lib/crypto.js';
import { logSecurity } from '../lib/security.js';
import { J } from '../lib/jsonf.js';
import { DEFAULT_PREFS, notify, usersWithPermission } from '../lib/notify.js';
import { toStr } from '../lib/dates.js';
import { blockDemo } from '../middleware/auth.js';
import { staffView } from './employees.js';

const r = Router();

// ── own profile (employees see ONLY their own data; sensitive fields masked)
r.get('/profile', async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: req.user.id }, include: { profile: { include: { department: true, designation: true, shift: true } } } });
  const manager = u.profile.managerId ? await prisma.employeeProfile.findUnique({ where: { userId: u.profile.managerId }, select: { name: true } }) : null;
  const v = staffView(u, { sensitive: false });
  res.json({ ...v, bankAccountMasked: u.profile.bankAccountEnc ? mask(decrypt(u.profile.bankAccountEnc)) : null, panMasked: u.profile.panEnc ? mask(decrypt(u.profile.panEnc)) : null, managerName: manager?.name || null });
});

const SELF_EDITABLE = z.object({
  phone: z.string().trim().max(20).regex(/^[0-9+\-() ]*$/, 'Invalid phone number').optional(),
  address: z.string().trim().max(500).optional(),
  emergencyName: z.string().trim().max(100).optional(),
  emergencyPhone: z.string().trim().max(20).regex(/^[0-9+\-() ]*$/, 'Invalid phone number').optional(),
}).strict(); // anything else (salary, designation, joinDate, department …) is rejected

r.put('/profile', async (req, res) => {
  const b = parse(SELF_EDITABLE, req.body);
  const before = await prisma.employeeProfile.findUnique({ where: { userId: req.user.id } });
  const pick = (o) => Object.fromEntries(Object.keys(b).map((k) => [k, o[k] ?? null]));
  await audited(req, { action: 'PROFILE_SELF_UPDATED', module: 'EMPLOYEE', target: { id: req.user.id }, previous: pick(before), next: b },
    (tx) => tx.employeeProfile.update({ where: { userId: req.user.id }, data: b }));
  res.json({ ok: true });
});

const CHANGEABLE = ['name', 'dob', 'bankName', 'bankAccount', 'ifsc', 'pan'];
r.get('/change-requests', async (req, res) => res.json(await prisma.profileChangeRequest.findMany({ where: { userId: req.user.id }, orderBy: { id: 'desc' }, take: 50 })));
r.post('/change-requests', async (req, res) => {
  const b = parse(z.object({ field: z.enum(CHANGEABLE), newValue: z.string().trim().min(1).max(200), reason: z.string().trim().max(500).optional() }), req.body);
  const cr = await prisma.profileChangeRequest.create({ data: { userId: req.user.id, ...b } });
  await notify(await usersWithPermission('employee.edit', req.user.isDemo), { type: 'HR_ALERT', title: 'Profile change requested', body: `${req.user.name} asked to change "${b.field}"`, link: '/hr/change-requests' });
  res.json(cr);
});

// ── password
r.post('/password', blockDemo, async (req, res) => {
  const b = parse(z.object({ currentPassword: z.string().max(100), newPassword: z.string().max(100) }), req.body);
  const u = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await checkPassword(b.currentPassword, u.passwordHash))) { await logSecurity('PASSWORD_CHANGE_FAILED', { req, severity: 'WARN' }); throw httpErr(400, 'Current password is wrong'); }
  const problems = passwordProblems(b.newPassword, { email: u.email, name: req.user.name });
  if (problems.length) throw httpErr(400, passwordMessage(problems));
  if (await checkPassword(b.newPassword, u.passwordHash)) throw httpErr(400, 'New password must be different from the current one');
  const upd = await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(b.newPassword), passwordChangedAt: new Date(), mustChangePassword: false, tokenVersion: { increment: 1 } } });
  await revokeAllSessions(u.id, 'PASSWORD_CHANGED');
  await createSession(upd, req, res); // keep this browser logged in with a fresh session
  await logSecurity('PASSWORD_CHANGED', { req });
  res.json({ ok: true });
});

// ── sessions
r.get('/sessions', async (req, res) => {
  const rows = await prisma.session.findMany({ where: { userId: req.user.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastUsedAt: 'desc' } });
  res.json(rows.map((s) => ({ id: s.id, userAgent: s.userAgent, ip: s.ip, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt, current: s.id === req.sid })));
});
r.delete('/sessions/:id', async (req, res) => {
  const s = await prisma.session.findFirst({ where: { id: String(req.params.id), userId: req.user.id } });
  if (!s) throw httpErr(404, 'Session not found');
  await revokeSession(s.id, 'REVOKED_BY_USER'); await logSecurity('SESSION_REVOKED', { req, details: { sessionId: s.id } });
  res.json({ ok: true });
});

// ── two-factor (TOTP)
r.post('/2fa/setup', blockDemo, async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (u.twoFactorEnabled) throw httpErr(400, 'Two-factor authentication is already on');
  const secret = newTotpSecret();
  await prisma.user.update({ where: { id: u.id }, data: { twoFactorSecretEnc: encrypt(secret) } });
  res.json({ secret, otpauthUri: otpauthUri(secret, u.email) });
});
r.post('/2fa/enable', blockDemo, async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().length(6) }), req.body);
  const u = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!u.twoFactorSecretEnc) throw httpErr(400, 'Start the setup first');
  if (!verifyTotp(decrypt(u.twoFactorSecretEnc), code)) throw httpErr(400, 'That code is not correct');
  await prisma.user.update({ where: { id: u.id }, data: { twoFactorEnabled: true } });
  await logSecurity('TWO_FACTOR_ENABLED', { req }); res.json({ ok: true });
});
r.post('/2fa/disable', blockDemo, async (req, res) => {
  const b = parse(z.object({ password: z.string().max(100), code: z.string().trim().length(6) }), req.body);
  const u = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await checkPassword(b.password, u.passwordHash)) || !u.twoFactorEnabled || !verifyTotp(decrypt(u.twoFactorSecretEnc), b.code)) throw httpErr(400, 'Password or code is not correct');
  await prisma.user.update({ where: { id: u.id }, data: { twoFactorEnabled: false, twoFactorSecretEnc: null } });
  await logSecurity('TWO_FACTOR_DISABLED', { req, severity: 'WARN' }); res.json({ ok: true });
});

// ── notification preferences & own account activity
r.get('/notification-prefs', async (req, res) => res.json({ ...DEFAULT_PREFS, ...J.p((await prisma.user.findUnique({ where: { id: req.user.id } })).notifyPrefs, {}) }));
r.put('/notification-prefs', async (req, res) => {
  const b = parse(z.object({ inApp: z.boolean(), email: z.boolean() }), req.body);
  await prisma.user.update({ where: { id: req.user.id }, data: { notifyPrefs: J.s(b) } });
  res.json(b);
});
r.get('/activity', async (req, res) => {
  const rows = await prisma.securityLog.findMany({
    where: { userId: req.user.id, eventType: { in: ['LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'LOGOUT_ALL', 'PASSWORD_CHANGED', 'TWO_FACTOR_ENABLED', 'TWO_FACTOR_DISABLED', 'SESSION_REVOKED', 'SUSPICIOUS_LOGIN'] } },
    orderBy: { id: 'desc' }, take: 50, select: { eventType: true, ip: true, userAgent: true, createdAt: true },
  });
  res.json(rows);
});

export default r;
