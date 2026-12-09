import crypto from 'node:crypto';
import prisma from '../lib/prisma.js';
import { env } from '../lib/env.js';
import { httpErr } from '../lib/http.js';
import { AT, csrfFor, verifyAccess } from '../lib/sessions.js';
import { hasPermission } from '../lib/permissions.js';
import { logSecurity } from '../lib/security.js';
import { safeEqual } from '../lib/crypto.js';

export const requestId = (req, res, next) => {
  req.id = crypto.randomUUID(); res.setHeader('X-Request-Id', req.id); next();
};

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Reject cross-site state-changing requests: Origin allowlist (+ CSRF token for authenticated calls, see authenticate) */
export const originCheck = (req, _res, next) => {
  if (UNSAFE.has(req.method)) {
    const o = req.headers.origin;
    if (o && !env.clientOrigins.includes(o)) { logSecurity('CSRF_ORIGIN_BLOCKED', { req, severity: 'WARN', details: { origin: o } }); throw httpErr(403, 'Request origin not allowed'); }
  }
  next();
};

/** Verifies the access cookie, the server-side session, the account state and loads role + permissions. */
export const authenticate = async (req, _res, next) => {
  const token = req.cookies?.[AT];
  if (!token) throw httpErr(401, 'Login required');
  let p;
  try { p = verifyAccess(token); } catch { throw httpErr(401, 'Session expired. Please login again.', { code: 'TOKEN_EXPIRED' }); }
  const s = await prisma.session.findUnique({
    where: { id: p.sid },
    include: { user: { include: { profile: { select: { name: true, employeeCode: true } }, permissions: { select: { permission: true } } } } },
  });
  const u = s?.user;
  if (!s || s.revokedAt || s.expiresAt < new Date() || !u || !u.isActive || u.deletedAt || u.tokenVersion !== p.ver || String(u.id) !== p.sub) {
    throw httpErr(401, 'Session ended. Please login again.', { code: 'SESSION_INVALID' });
  }
  if (UNSAFE.has(req.method)) {
    const sent = req.headers['x-csrf-token'];
    if (!sent || !safeEqual(sent, csrfFor(s.id))) { logSecurity('CSRF_TOKEN_REJECTED', { req, userId: u.id, email: u.email, severity: 'WARN' }); throw httpErr(403, 'Security token missing. Refresh the page and try again.'); }
  }
  req.sid = s.id;
  req.user = {
    id: u.id, email: u.email, role: u.role, isDemo: u.isDemo, name: u.profile?.name || u.email, employeeCode: u.profile?.employeeCode || null,
    mustChangePassword: u.mustChangePassword, twoFactorEnabled: u.twoFactorEnabled, permissions: new Set(u.permissions.map((x) => x.permission)),
  };
  // forced password change: only the account endpoints stay usable
  if (u.mustChangePassword && !req.originalUrl.startsWith('/api/me') && !req.originalUrl.startsWith('/api/auth')) throw httpErr(403, 'You must change your password first', { code: 'PASSWORD_CHANGE_REQUIRED' });
  next();
};

export const deny = (req, what) => {
  logSecurity('UNAUTHORIZED_ACCESS', { req, severity: 'WARN', details: { method: req.method, path: req.originalUrl.split('?')[0], required: what } });
  throw httpErr(403, 'You do not have permission to do this');
};
export const requireRole = (...roles) => (req, _res, next) => (roles.includes(req.user.role) ? next() : deny(req, roles.join('|')));
/** All listed permissions are required (Super Admin always passes) */
export const requirePerm = (...perms) => (req, _res, next) => (perms.every((p) => hasPermission(req.user, p)) ? next() : deny(req, perms.join('+')));
/** Any one of the listed permissions */
export const requireAnyPerm = (...perms) => (req, _res, next) => (perms.some((p) => hasPermission(req.user, p)) ? next() : deny(req, perms.join('|')));
export const staffOnly = requireRole('SUPER_ADMIN', 'HR');
export const blockDemo = (req, _res, next) => (req.user.isDemo ? next(httpErr(403, 'Not available in demo mode')) : next());

/**
 * IDOR guard. Returns the target user for an employee-specific resource.
 *  - EMPLOYEE: may only ever target themselves (anything else = 403 + security log)
 *  - HR: must hold `perm`; may only target EMPLOYEE accounts (or self for read-only self data) in the same demo scope
 *  - SUPER_ADMIN: any account in the same demo scope
 */
export async function resolveTarget(req, userId, perm) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) throw httpErr(400, 'Invalid employee id');
  const me = req.user;
  if (me.role === 'EMPLOYEE') {
    if (id !== me.id) { logSecurity('IDOR_ATTEMPT', { req, severity: 'WARN', details: { requestedUserId: id, path: req.originalUrl.split('?')[0] } }); throw httpErr(403, 'You can only access your own data'); }
  } else if (perm && !hasPermission(me, perm)) deny(req, perm);
  const target = await prisma.user.findFirst({ where: { id, isDemo: me.isDemo, deletedAt: null }, include: { profile: { include: { department: true, designation: true, shift: true } } } });
  if (!target || !target.profile) throw httpErr(404, 'Employee not found');
  if (me.role === 'HR' && target.role !== 'EMPLOYEE') deny(req, 'target-role');
  return target;
}

/** Employee => always self. Staff => explicit id (route param / query / body) which must then pass resolveTarget. */
export const selfOrId = (req, explicit) => {
  if (req.user.role === 'EMPLOYEE') return req.user.id;
  const raw = explicit ?? req.query.userId ?? req.body?.userId;
  if (!raw) throw httpErr(400, 'userId is required');
  return Number(raw);
};
