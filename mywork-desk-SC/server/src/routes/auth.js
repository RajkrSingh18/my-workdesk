import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { env, smtpConfigured } from '../lib/env.js';
import { httpErr, parse } from '../lib/http.js';
import { checkPassword, hashPassword, passwordMessage, passwordProblems, DUMMY_HASH } from '../lib/password.js';
import { createSession, rotateSession, revokeSession, revokeAllSessions, clearAuthCookies, verifyAccess, AT } from '../lib/sessions.js';
import { decrypt, randomToken, sha256, verifyTotp } from '../lib/crypto.js';
import { logSecurity } from '../lib/security.js';
import { notify } from '../lib/notify.js';
import { sendMail } from '../lib/mailer.js';
import { userPayload } from '../lib/userPayload.js';
import { authenticate } from '../middleware/auth.js';

const r = Router();
const limiter = (max, msg) => rateLimit({ windowMs: 15 * 60 * 1000, limit: max, standardHeaders: true, legacyHeaders: false, message: { message: msg } });
const loginLimiter = limiter(30, 'Too many login attempts from this network. Try again in 15 minutes.');

const loadPayloadUser = (u, perms) => ({
  id: u.id, email: u.email, role: u.role, isDemo: u.isDemo, name: u.profile?.name || u.email, employeeCode: u.profile?.employeeCode || null,
  mustChangePassword: u.mustChangePassword, twoFactorEnabled: u.twoFactorEnabled, permissions: new Set(perms),
});

async function finishLogin(u, req, res, { demo = false } = {}) {
  const prior = await prisma.securityLog.findMany({ where: { userId: u.id, eventType: 'LOGIN_SUCCESS' }, orderBy: { id: 'desc' }, take: 50, select: { ip: true, userAgent: true } });
  const ua = (req.headers['user-agent'] || '').slice(0, 250);
  const seen = prior.some((p) => p.ip === req.ip && p.userAgent === ua);
  await prisma.user.update({ where: { id: u.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await createSession(u, req, res);
  await logSecurity('LOGIN_SUCCESS', { req, userId: u.id, email: u.email, details: demo ? { demo: true } : undefined });
  if (prior.length > 0 && !seen && !demo) {
    await logSecurity('SUSPICIOUS_LOGIN', { req, userId: u.id, email: u.email, severity: 'WARN', details: { reason: 'New device/network' } });
    await notify(u.id, { type: 'SECURITY', title: 'New sign-in to your account', body: `A sign-in from a new device or network (${req.ip}) was detected. If this was not you, change your password and log out all devices.`, link: '/settings' });
  }
}

r.post('/login', loginLimiter, async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().email().max(120), password: z.string().min(1).max(100), otp: z.string().trim().max(10).optional() }), req.body);
  const u = await prisma.user.findUnique({ where: { email: b.email }, include: { profile: { select: { name: true, employeeCode: true } }, permissions: { select: { permission: true } } } });
  const okPw = await checkPassword(b.password, u?.passwordHash || DUMMY_HASH); // constant work: no user enumeration by timing
  if (!u || u.deletedAt) { await logSecurity('LOGIN_FAILED', { req, email: b.email, severity: 'WARN', details: { reason: 'unknown account' } }); throw httpErr(401, 'Invalid email or password'); }
  if (u.lockedUntil && u.lockedUntil > new Date()) {
    await logSecurity('LOGIN_BLOCKED_LOCKED', { req, userId: u.id, email: u.email, severity: 'WARN' });
    throw httpErr(423, `Account temporarily locked after repeated failed attempts. Try again after ${u.lockedUntil.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}.`);
  }
  const fail = async (reason) => {
    const n = u.failedLogins + 1, lock = n >= env.maxFailedLogins;
    await prisma.user.update({ where: { id: u.id }, data: { failedLogins: lock ? 0 : n, lockedUntil: lock ? new Date(Date.now() + env.lockoutMinutes * 60000) : null } });
    await logSecurity('LOGIN_FAILED', { req, userId: u.id, email: u.email, severity: 'WARN', details: { reason, attempt: n } });
    if (lock) { await logSecurity('ACCOUNT_LOCKED', { req, userId: u.id, email: u.email, severity: 'HIGH' }); await notify(u.id, { type: 'SECURITY', title: 'Account temporarily locked', body: 'Too many failed sign-in attempts.' }); }
    throw httpErr(401, 'Invalid email or password');
  };
  if (!okPw) return fail('bad password');
  if (!u.isActive) { await logSecurity('LOGIN_BLOCKED_INACTIVE', { req, userId: u.id, email: u.email, severity: 'WARN' }); throw httpErr(403, 'This account is deactivated. Contact your administrator.'); }
  if (u.twoFactorEnabled) {
    if (!b.otp) return res.status(401).json({ message: 'Enter the 6-digit code from your authenticator app', twoFactorRequired: true });
    if (!verifyTotp(decrypt(u.twoFactorSecretEnc), b.otp)) return fail('bad 2fa code');
  }
  await finishLogin(u, req, res);
  res.json({ user: await userPayload(loadPayloadUser(u, u.permissions.map((p) => p.permission))) });
});

// Public demo: separate demo accounts per role, fake data only. Only when ENABLE_DEMO=true.
r.post('/demo-login', loginLimiter, async (req, res) => {
  if (process.env.ENABLE_DEMO !== 'true') throw httpErr(404, 'Demo mode is not enabled');
  const { role } = parse(z.object({ role: z.enum(['SUPER_ADMIN', 'HR', 'EMPLOYEE']) }), req.body);
  const u = await prisma.user.findFirst({ where: { isDemo: true, role, isActive: true }, include: { profile: { select: { name: true, employeeCode: true } }, permissions: { select: { permission: true } } }, orderBy: { id: 'asc' } });
  if (!u) throw httpErr(404, 'Demo accounts are not set up. Run: npm run seed:demo');
  await finishLogin(u, req, res, { demo: true });
  res.json({ user: await userPayload(loadPayloadUser(u, u.permissions.map((p) => p.permission))) });
});

r.post('/refresh', async (req, res) => {
  const out = await rotateSession(req, res);
  if (out.error) {
    if (out.reuse) await logSecurity('REFRESH_TOKEN_REUSE', { req, userId: out.session.userId, severity: 'HIGH', details: { sessionId: out.session.id } });
    clearAuthCookies(res); throw httpErr(401, 'Session expired. Please login again.');
  }
  res.json({ ok: true });
});

r.post('/logout', async (req, res) => {
  try { const p = verifyAccess(req.cookies?.[AT]); await revokeSession(p.sid, 'LOGOUT'); await logSecurity('LOGOUT', { req, userId: Number(p.sub) }); } catch { /* already logged out */ }
  clearAuthCookies(res); res.json({ ok: true });
});

r.post('/logout-all', authenticate, async (req, res) => {
  await prisma.user.update({ where: { id: req.user.id }, data: { tokenVersion: { increment: 1 } } });
  await revokeAllSessions(req.user.id, 'LOGOUT_ALL');
  await logSecurity('LOGOUT_ALL', { req }); clearAuthCookies(res); res.json({ ok: true });
});

r.get('/me', authenticate, async (req, res) => res.json({ user: await userPayload(req.user) }));

r.post('/forgot', limiter(10, 'Too many requests. Try again later.'), async (req, res) => {
  const { email } = parse(z.object({ email: z.string().trim().toLowerCase().email().max(120) }), req.body);
  const u = await prisma.user.findUnique({ where: { email } });
  if (u && u.isActive && !u.deletedAt && !u.isDemo) {
    const token = randomToken(32);
    await prisma.passwordReset.create({ data: { userId: u.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60000) } });
    const link = `${env.appUrl}/reset-password?token=${token}`;
    await logSecurity('PASSWORD_RESET_REQUESTED', { req, userId: u.id, email });
    const sent = await sendMail({ to: email, subject: 'MyWork Desk password reset', text: `Use this link within 30 minutes to reset your password:\n${link}\n\nIf you did not ask for this, ignore this email.` });
    if (!sent.sent && !env.isProd) console.warn(`[DEV ONLY – SMTP not configured] password reset link for ${email}: ${link}`);
    if (!sent.sent && env.isProd) console.error('Password reset email NOT sent:', sent.reason);
  }
  // identical answer whether or not the account exists
  res.json({ message: smtpConfigured() ? 'If this email is registered, a reset link has been sent.' : 'If this email is registered, a reset link has been generated. (Email is not configured on this server – ask your administrator.)' });
});

r.post('/reset', limiter(15, 'Too many attempts. Try again later.'), async (req, res) => {
  const b = parse(z.object({ token: z.string().min(20).max(100), password: z.string().max(100) }), req.body);
  const pr = await prisma.passwordReset.findUnique({ where: { tokenHash: sha256(b.token) } });
  if (!pr || pr.usedAt || pr.expiresAt < new Date()) throw httpErr(400, 'This reset link is invalid or has expired');
  const u = await prisma.user.findUnique({ where: { id: pr.userId }, include: { profile: true } });
  const problems = passwordProblems(b.password, { email: u.email, name: u.profile?.name });
  if (problems.length) throw httpErr(400, passwordMessage(problems));
  await prisma.$transaction([
    prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(b.password), passwordChangedAt: new Date(), mustChangePassword: false, failedLogins: 0, lockedUntil: null, tokenVersion: { increment: 1 } } }),
    prisma.passwordReset.update({ where: { id: pr.id }, data: { usedAt: new Date() } }),
    prisma.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'PASSWORD_RESET' } }),
  ]);
  await logSecurity('PASSWORD_RESET_COMPLETED', { req, userId: u.id, email: u.email, severity: 'WARN' });
  res.json({ ok: true });
});

export default r;
