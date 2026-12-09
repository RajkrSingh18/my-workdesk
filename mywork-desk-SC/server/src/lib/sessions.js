import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import prisma from './prisma.js';
import { env, secrets } from './env.js';
import { randomToken, sha256 } from './crypto.js';

export const AT = 'mwd_at', RT = 'mwd_rt', CSRF = 'mwd_csrf';
const day = 86400000;

export const csrfFor = (sid) => crypto.createHmac('sha256', secrets.jwt).update('csrf:' + sid).digest('base64url');
const signAccess = (u, sid) => jwt.sign({ sub: String(u.id), sid, role: u.role, ver: u.tokenVersion }, secrets.jwt, { expiresIn: env.accessMinutes * 60, algorithm: 'HS256' });
export const verifyAccess = (t) => jwt.verify(t, secrets.jwt, { algorithms: ['HS256'] });

const base = () => ({ secure: env.cookieSecure, sameSite: env.cookieSameSite });
export function setAuthCookies(res, user, sid, refreshToken) {
  res.cookie(AT, signAccess(user, sid), { ...base(), httpOnly: true, path: '/', maxAge: env.accessMinutes * 60000 });
  res.cookie(RT, refreshToken, { ...base(), httpOnly: true, path: '/api/auth', maxAge: env.refreshDays * day });
  // readable by the SPA so it can echo it in a header (double-submit, bound to the session)
  res.cookie(CSRF, csrfFor(sid), { ...base(), httpOnly: false, path: '/', maxAge: env.refreshDays * day });
}
export function clearAuthCookies(res) {
  res.clearCookie(AT, { ...base(), httpOnly: true, path: '/' });
  res.clearCookie(RT, { ...base(), httpOnly: true, path: '/api/auth' });
  res.clearCookie(CSRF, { ...base(), path: '/' });
}

export async function createSession(user, req, res) {
  const sid = crypto.randomUUID(), refresh = randomToken(48);
  await prisma.session.create({ data: {
    id: sid, userId: user.id, refreshHash: sha256(refresh), userAgent: (req.headers['user-agent'] || '').slice(0, 250), ip: req.ip,
    expiresAt: new Date(Date.now() + env.refreshDays * day),
  } });
  setAuthCookies(res, user, sid, refresh);
  return sid;
}

/** Rotate the refresh token. Re-use of an old token revokes the session (theft detection). */
export async function rotateSession(req, res) {
  const token = req.cookies?.[RT];
  if (!token) return { error: 'No session' };
  const h = sha256(token);
  const s = await prisma.session.findFirst({ where: { OR: [{ refreshHash: h }, { prevRefreshHash: h }] }, include: { user: true } });
  if (!s || s.revokedAt || s.expiresAt < new Date()) return { error: 'Session expired' };
  if (s.prevRefreshHash === h && s.refreshHash !== h) {
    await prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date(), revokeReason: 'REFRESH_REUSE' } });
    return { error: 'Session revoked', reuse: true, session: s };
  }
  const u = s.user;
  if (!u.isActive || u.deletedAt || (u.lockedUntil && u.lockedUntil > new Date())) return { error: 'Account unavailable' };
  const next = randomToken(48);
  await prisma.session.update({ where: { id: s.id }, data: { prevRefreshHash: s.refreshHash, refreshHash: sha256(next), lastUsedAt: new Date(), ip: req.ip } });
  setAuthCookies(res, u, s.id, next);
  return { user: u, sid: s.id };
}

export const revokeSession = (id, reason = 'LOGOUT') => prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } });
export const revokeAllSessions = async (userId, reason, exceptId) => {
  await prisma.session.updateMany({ where: { userId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) }, data: { revokedAt: new Date(), revokeReason: reason } });
};
