// Authorization tests. The database is replaced by an in-memory fake so these run anywhere (no MySQL needed).
// They exercise the REAL Express app, middleware, CSRF, RBAC, IDOR guards and permission checks.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'j'.repeat(40); process.env.ENCRYPTION_KEY = 'e'.repeat(40); process.env.AUDIT_HMAC_KEY = 'a'.repeat(40);
process.env.DATABASE_URL = 'mysql://u:p@localhost:3306/x'; process.env.CLIENT_ORIGIN = 'http://localhost:5173';

const sec = []; // captured security log
const users = {
  1: { id: 1, email: 'emp1@x.test', role: 'EMPLOYEE', isActive: true, isDemo: false, tokenVersion: 0, deletedAt: null, mustChangePassword: false, twoFactorEnabled: false, profile: { name: 'Emp One', employeeCode: 'EMP-001' }, permissions: [] },
  2: { id: 2, email: 'emp2@x.test', role: 'EMPLOYEE', isActive: true, isDemo: false, tokenVersion: 0, deletedAt: null, mustChangePassword: false, twoFactorEnabled: false, profile: { name: 'Emp Two', employeeCode: 'EMP-002' }, permissions: [] },
  3: { id: 3, email: 'hr-none@x.test', role: 'HR', isActive: true, isDemo: false, tokenVersion: 0, deletedAt: null, mustChangePassword: false, twoFactorEnabled: false, profile: { name: 'HR NoPerm', employeeCode: 'HR-001' }, permissions: [] },
  4: { id: 4, email: 'hr-att@x.test', role: 'HR', isActive: true, isDemo: false, tokenVersion: 0, deletedAt: null, mustChangePassword: false, twoFactorEnabled: false, profile: { name: 'HR Attendance', employeeCode: 'HR-002' }, permissions: [{ permission: 'attendance.view_all' }] },
  5: { id: 5, email: 'admin@x.test', role: 'SUPER_ADMIN', isActive: true, isDemo: false, tokenVersion: 0, deletedAt: null, mustChangePassword: false, twoFactorEnabled: false, profile: { name: 'Owner', employeeCode: 'ADMIN-001' }, permissions: [] },
  6: { id: 6, email: 'locked@x.test', role: 'EMPLOYEE', isActive: false, isDemo: false, tokenVersion: 0, deletedAt: null, mustChangePassword: false, twoFactorEnabled: false, profile: { name: 'Gone', employeeCode: 'EMP-006' }, permissions: [] },
};
const sessions = Object.fromEntries(Object.values(users).map((u) => [`s${u.id}`, { id: `s${u.id}`, userId: u.id, revokedAt: null, expiresAt: new Date(Date.now() + 1e7), user: u }]));
sessions.sExpired = { id: 'sExpired', userId: 1, revokedAt: null, expiresAt: new Date(Date.now() - 1000), user: users[1] };
sessions.sRevoked = { id: 'sRevoked', userId: 1, revokedAt: new Date(), expiresAt: new Date(Date.now() + 1e7), user: users[1] };
const docs = [{ id: 10, userId: 2, hrOnly: false, deletedAt: null, uploadedById: 2, title: 'ID', storedName: 'x', originalName: 'id.pdf', user: { isDemo: false } }];
const payslips = [{ id: 20, userId: 2, month: '2026-10', payslipNo: 'PS-1', item: {} }];

const fake = {
  session: { findUnique: async ({ where }) => sessions[where.id] || null, updateMany: async () => ({}), findMany: async () => [] },
  securityLog: { create: async ({ data }) => { sec.push(data); return data; }, findMany: async () => [], count: async () => 0 },
  user: { findFirst: async ({ where }) => { const u = users[where.id]; return u && u.isDemo === where.isDemo ? { ...u, profile: { ...u.profile, department: null, designation: null, shift: null } } : null; }, findMany: async () => [], findUnique: async ({ where }) => users[where.id] || null, count: async () => 0 },
  document: { findFirst: async ({ where }) => docs.find((d) => d.id === where.id && !d.deletedAt) || null, findMany: async () => [] },
  payslip: { findFirst: async ({ where }) => payslips.find((p) => p.id === where.id && p.userId === where.userId) || null, findMany: async () => [] },
  attendance: { findMany: async () => [] }, holiday: { findFirst: async () => null },
  companySetting: { findMany: async () => [] },
  notification: { count: async () => 0, findMany: async () => [] },
  $transaction: async (fn) => fn(fake),
};
mock.module(new URL('../src/lib/prisma.js', import.meta.url).href, { defaultExport: fake });

const { createApp } = await import('../src/app.js');
const { csrfFor } = await import('../src/lib/sessions.js');
const jwt = (await import('jsonwebtoken')).default;
const token = (sid, uid, role, ver = 0) => jwt.sign({ sub: String(uid), sid, role, ver }, process.env.JWT_SECRET, { expiresIn: 60 });

const server = http.createServer(createApp()); await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

async function call(method, path, { as, body, csrf = true, headers = {} } = {}) {
  const h = { 'content-type': 'application/json' };
  if (as) { const [sid, uid, role] = as; h.cookie = `mwd_at=${token(sid, uid, role)}`; if (csrf && method !== 'GET') h['x-csrf-token'] = csrfFor(sid); }
  Object.assign(h, headers);
  const r = await fetch(base + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch { /* not json */ }
  return { status: r.status, json };
}
const EMP1 = ['s1', 1, 'EMPLOYEE'], EMP2 = ['s2', 2, 'EMPLOYEE'], HR0 = ['s3', 3, 'HR'], HRA = ['s4', 4, 'HR'], ADMIN = ['s5', 5, 'SUPER_ADMIN'];

test('no cookie => 401 on every protected area', async () => {
  for (const p of ['/api/dashboard', '/api/employees', '/api/payroll/runs', '/api/audit', '/api/admin/backups', '/api/security/summary']) assert.equal((await call('GET', p)).status, 401, p);
});
test('expired, revoked sessions and deactivated users are rejected', async () => {
  const exp = await fetch(`${base}/api/dashboard`, { headers: { cookie: `mwd_at=${token('sExpired', 1, 'EMPLOYEE')}` } });
  assert.equal(exp.status, 401);
  assert.equal((await fetch(`${base}/api/dashboard`, { headers: { cookie: `mwd_at=${token('sRevoked', 1, 'EMPLOYEE')}` } })).status, 401);
  assert.equal((await fetch(`${base}/api/dashboard`, { headers: { cookie: `mwd_at=${token('s6', 6, 'EMPLOYEE')}` } })).status, 401);
  assert.equal((await fetch(`${base}/api/dashboard`, { headers: { cookie: `mwd_at=${jwt.sign({ sub: '1', sid: 's1', role: 'EMPLOYEE', ver: 0 }, 'wrong-secret-wrong-secret-wrong-secret', { expiresIn: 60 })}` } })).status, 401, 'token signed with another key');
  assert.equal((await fetch(`${base}/api/dashboard`, { headers: { cookie: `mwd_at=${token('s1', 1, 'EMPLOYEE', 99)}` } })).status, 401, 'stale tokenVersion (logout-all)');
});
test('role claim inside the token is ignored – role always comes from the database', async () => {
  const r = await call('GET', '/api/employees', { as: ['s1', 1, 'SUPER_ADMIN'] }); // forged claim
  assert.equal(r.status, 403);
});
test('employee cannot reach HR / admin / security / audit / payroll-staff APIs (403)', async () => {
  for (const [m, p] of [['GET', '/api/employees'], ['POST', '/api/employees'], ['GET', '/api/payroll/runs'], ['POST', '/api/payroll/runs'], ['GET', '/api/payroll/components'], ['GET', '/api/audit'], ['GET', '/api/admin/hr-users'], ['GET', '/api/admin/backups'], ['POST', '/api/admin/hr-users'], ['GET', '/api/security/events'], ['GET', '/api/attendance/all'], ['POST', '/api/attendance/manual'], ['GET', '/api/leaves/all'], ['GET', '/api/reports/payroll?month=2026-10'], ['GET', '/api/worklogs/all']]) {
    assert.equal((await call(m, p, { as: EMP1, body: m === 'POST' ? {} : undefined })).status, 403, `${m} ${p}`);
  }
  assert.ok(sec.some((e) => e.eventType === 'UNAUTHORIZED_ACCESS'), 'denied attempts are written to the security log');
});
test('HR without a permission gets 403; with the permission passes the gate', async () => {
  assert.equal((await call('GET', '/api/attendance/all', { as: HR0 })).status, 403);
  assert.equal((await call('GET', '/api/payroll/runs', { as: HRA })).status, 403, 'attendance permission does not grant payroll');
  assert.equal((await call('GET', '/api/audit', { as: HRA })).status, 403);
  assert.equal((await call('GET', '/api/admin/hr-users', { as: HRA })).status, 403, 'HR can never manage HR accounts');
  assert.equal((await call('GET', '/api/security/summary', { as: HRA })).status, 403);
  assert.notEqual((await call('GET', '/api/attendance/daily', { as: HRA })).status, 403);
});
test('HR cannot restore or create backups without permission / Super Admin', async () => {
  assert.equal((await call('POST', '/api/admin/backups/1/restore', { as: HRA, body: { confirm: 'x', password: 'x' } })).status, 403);
  assert.equal((await call('POST', '/api/admin/backups', { as: HR0, body: {} })).status, 403);
  assert.equal((await call('POST', '/api/admin/backups/1/restore', { as: EMP1, body: { confirm: 'x', password: 'x' } })).status, 403);
});
test('IDOR: employee cannot download another employee\'s document or payslip', async () => {
  assert.equal((await call('GET', '/api/documents/10/download', { as: EMP1 })).status, 403);
  assert.ok(sec.some((e) => e.eventType === 'IDOR_ATTEMPT'));
  assert.equal((await call('GET', '/api/payroll/my/payslips/20', { as: EMP1 })).status, 404, 'query is scoped by owner');
  assert.equal((await call('GET', '/api/payroll/my/payslips/20/pdf', { as: EMP1 })).status, 404);
  assert.equal((await call('GET', '/api/documents?userId=2', { as: EMP1 })).status, 200, 'userId param is ignored for employees (they only get their own list)');
});
test('CSRF: state-changing request without the token is rejected', async () => {
  assert.equal((await call('POST', '/api/me/change-requests', { as: EMP1, csrf: false, body: { field: 'name', newValue: 'x' } })).status, 403);
  assert.equal((await call('POST', '/api/me/change-requests', { as: EMP1, headers: { 'x-csrf-token': 'wrong' }, body: { field: 'name', newValue: 'x' } })).status, 403);
});
test('cross-site Origin is blocked on writes', async () => {
  const r = await call('POST', '/api/auth/login', { headers: { origin: 'https://evil.example' }, body: { email: 'a@b.co', password: 'x' } });
  assert.equal(r.status, 403);
});
test('employees cannot change restricted profile fields (strict schema)', async () => {
  const r = await call('PUT', '/api/me/profile', { as: EMP1, body: { phone: '12345', monthlySalary: 999999 } });
  assert.equal(r.status, 400);
  const r2 = await call('PUT', '/api/me/profile', { as: EMP1, body: { designationId: 3 } });
  assert.equal(r2.status, 400);
});
test('permission catalog is Super Admin only', async () => {
  assert.equal((await call('GET', '/api/admin/permissions/catalog', { as: HRA })).status, 403);
  const r = await call('GET', '/api/admin/permissions/catalog', { as: ADMIN });
  assert.equal(r.status, 200); assert.ok(r.json.all.includes('salary.finalize'));
});
test('audit API exposes no write verbs', async () => {
  for (const m of ['PUT', 'PATCH', 'DELETE', 'POST']) assert.ok([403, 404].includes((await call(m, '/api/audit/abc', { as: ADMIN })).status), m);
});
test('secure response headers', async () => {
  const r = await fetch(`${base}/api/health`);
  assert.ok(r.headers.get('content-security-policy')); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('x-powered-by'), null);
});
