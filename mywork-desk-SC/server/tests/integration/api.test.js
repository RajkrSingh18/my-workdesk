// DB-backed end-to-end template. NEVER RUN in the build environment (no MySQL). Skipped unless TEST_DATABASE_URL is set.
// Use a throw-away database: it creates and deletes its own users.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const RUN = !!process.env.TEST_DATABASE_URL;
Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || '', JWT_SECRET: 'j'.repeat(40), ENCRYPTION_KEY: 'e'.repeat(40), AUDIT_HMAC_KEY: 'a'.repeat(40), CLIENT_ORIGIN: 'http://localhost:5173' });

test('integration: login, isolation, attendance, payroll lifecycle, audit chain', { skip: !RUN && 'set TEST_DATABASE_URL to run' }, async () => {
  const { default: prisma } = await import('../../src/lib/prisma.js');
  const { createApp } = await import('../../src/app.js');
  const { seedBaseData } = await import('../../src/lib/baseData.js');
  const { hashPassword } = await import('../../src/lib/password.js');
  await seedBaseData();
  const pw = 'Str0ng!Passw0rd-Test', hash = await hashPassword(pw), tag = Date.now();
  const mk = (role, n) => prisma.user.create({ data: { email: `it-${role.toLowerCase()}-${n}-${tag}@test.invalid`, passwordHash: hash, role, profile: { create: { name: `${role} ${n}`, employeeCode: `IT-${tag}-${role[0]}${n}`, joinDate: new Date('2026-01-01') } } } });
  const admin = await mk('SUPER_ADMIN', 1), e1 = await mk('EMPLOYEE', 1), e2 = await mk('EMPLOYEE', 2);
  const server = http.createServer(createApp()); await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const session = async (email) => { const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pw }) }); assert.equal(r.status, 200); const c = r.headers.getSetCookie().map((x) => x.split(';')[0]); const csrf = decodeURIComponent(c.find((x) => x.startsWith('mwd_csrf=')).split('=')[1]); return (m, p, b) => fetch(base + '/api' + p, { method: m, headers: { 'content-type': 'application/json', cookie: c.join('; '), 'x-csrf-token': csrf }, body: b ? JSON.stringify(b) : undefined }); };
  try {
    const A = await session(admin.email), E1 = await session(e1.email), E2 = await session(e2.email);
    // wrong password is rejected, same message
    assert.equal((await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: e1.email, password: 'wrong' }) })).status, 401);
    // attendance: check-in once, duplicate rejected
    assert.equal((await E1('POST', '/attendance/check-in')).status, 200);
    assert.equal((await E1('POST', '/attendance/check-in')).status, 400);
    // isolation
    assert.equal((await E2('GET', `/employees/${e1.id}`)).status, 403);
    // salary + payroll lifecycle
    const m = new Date().toISOString().slice(0, 7);
    assert.equal((await A('POST', `/payroll/structure/${e1.id}`, { effectiveFrom: '2026-01-01', reason: 'initial', components: [{ code: 'BASIC', name: 'Basic', type: 'EARNING', amount: 30000 }] })).status, 200);
    const run = await (await A('POST', '/payroll/runs', { month: m })).json();
    for (const step of ['submit', 'approve', 'finalize']) assert.equal((await A('POST', `/payroll/runs/${run.id}/${step}`, {})).status, 200, step);
    assert.equal((await A('POST', `/payroll/runs/${run.id}/publish`, {})).status, 200);
    const slips = await (await E1('GET', '/payroll/my/payslips')).json(); assert.equal(slips.length, 1);
    assert.equal((await E2('GET', `/payroll/my/payslips/${slips[0].id}`)).status, 404);
    // audit chain intact
    const v = await (await A('GET', '/audit/verify')).json(); assert.equal(v.ok, true);
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, e1.id, e2.id] } } }); server.close(); await prisma.$disconnect();
  }
});
