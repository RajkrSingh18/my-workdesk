import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { parse, zPage, paginate, httpErr } from '../lib/http.js';
import { J } from '../lib/jsonf.js';
import { requireRole, blockDemo } from '../middleware/auth.js';
import { revokeAllSessions, revokeSession } from '../lib/sessions.js';
import { logSecurity } from '../lib/security.js';

const r = Router();
r.use(requireRole('SUPER_ADMIN'), blockDemo); // security logs are separate from business audit history

r.get('/summary', async (_req, res) => {
  const since = (h) => new Date(Date.now() - h * 3600000);
  const count = (eventType, h) => prisma.securityLog.count({ where: { eventType: Array.isArray(eventType) ? { in: eventType } : eventType, createdAt: { gte: since(h) } } });
  const [ok24, fail24, fail7, unauth24, locks24, susp7, pw7, activeSessions, lockedNow, refreshReuse7] = await Promise.all([
    count('LOGIN_SUCCESS', 24), count('LOGIN_FAILED', 24), count('LOGIN_FAILED', 168), count(['UNAUTHORIZED_ACCESS', 'IDOR_ATTEMPT'], 24), count('ACCOUNT_LOCKED', 24), count('SUSPICIOUS_LOGIN', 168),
    count(['PASSWORD_CHANGED', 'PASSWORD_RESET_COMPLETED'], 168), prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }), prisma.user.count({ where: { lockedUntil: { gt: new Date() } } }), count('REFRESH_TOKEN_REUSE', 168),
  ]);
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const from = new Date(Date.now() - (i + 1) * 86400000), to = new Date(Date.now() - i * 86400000);
    const [ok, fail] = await Promise.all([prisma.securityLog.count({ where: { eventType: 'LOGIN_SUCCESS', createdAt: { gte: from, lt: to } } }), prisma.securityLog.count({ where: { eventType: 'LOGIN_FAILED', createdAt: { gte: from, lt: to } } })]);
    days.push({ day: to.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), success: ok, failed: fail });
  }
  res.json({ successfulLogins24h: ok24, failedLogins24h: fail24, failedLogins7d: fail7, unauthorized24h: unauth24, lockouts24h: locks24, suspiciousLogins7d: susp7, passwordChanges7d: pw7, refreshTokenReuse7d: refreshReuse7, activeSessions, lockedAccountsNow: lockedNow, loginTrend: days });
});

r.get('/events', async (req, res) => {
  const q = parse(zPage.extend({ type: z.string().max(40).optional(), severity: z.string().max(10).optional(), q: z.string().max(80).optional() }), req.query);
  const where = { ...(q.type ? { eventType: q.type } : {}), ...(q.severity ? { severity: q.severity } : {}), ...(q.q ? { OR: [{ email: { contains: q.q } }, { ip: { contains: q.q } }] } : {}) };
  const [total, rows] = await Promise.all([prisma.securityLog.count({ where }), prisma.securityLog.findMany({ where, orderBy: { id: 'desc' }, ...paginate(q) })]);
  res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map((e) => ({ ...e, details: J.p(e.details) })) });
});

r.get('/sessions', async (_req, res) => {
  const rows = await prisma.session.findMany({ where: { revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastUsedAt: 'desc' }, take: 200, include: { user: { include: { profile: { select: { name: true } } } } } });
  res.json(rows.map((s) => ({ id: s.id, userId: s.userId, email: s.user.email, name: s.user.profile?.name, role: s.user.role, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt })));
});
r.delete('/sessions/:id', async (req, res) => {
  const s = await prisma.session.findUnique({ where: { id: String(req.params.id) } });
  if (!s) throw httpErr(404, 'Session not found');
  await revokeSession(s.id, 'REVOKED_BY_ADMIN'); await logSecurity('SESSION_REVOKED_BY_ADMIN', { req, severity: 'WARN', details: { sessionId: s.id, userId: s.userId } });
  res.json({ ok: true });
});
r.post('/users/:id/logout-all', async (req, res) => {
  const id = Number(req.params.id);
  await prisma.user.update({ where: { id }, data: { tokenVersion: { increment: 1 } } });
  await revokeAllSessions(id, 'REVOKED_BY_ADMIN'); await logSecurity('LOGOUT_ALL_BY_ADMIN', { req, severity: 'WARN', details: { userId: id } });
  res.json({ ok: true });
});
r.post('/users/:id/unlock', async (req, res) => {
  const id = Number(req.params.id);
  await prisma.user.update({ where: { id }, data: { lockedUntil: null, failedLogins: 0 } });
  await logSecurity('ACCOUNT_UNLOCKED', { req, details: { userId: id } }); res.json({ ok: true });
});
export default r;
