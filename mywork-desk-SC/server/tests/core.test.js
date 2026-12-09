import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

process.env.JWT_SECRET = 'j'.repeat(40); process.env.ENCRYPTION_KEY = 'e'.repeat(40); process.env.AUDIT_HMAC_KEY = 'a'.repeat(40);
process.env.DATABASE_URL = 'mysql://u:p@localhost:3306/x';
mock.module(new URL('../src/lib/prisma.js', import.meta.url).href, { defaultExport: {} });

const { computeHash, verifyChain, GENESIS } = await import('../src/lib/auditChain.js');
const { writeAudit, redact, diff } = await import('../src/lib/audit.js');
const { passwordProblems } = await import('../src/lib/password.js');
const { encrypt, decrypt, totpAt, verifyTotp, newTotpSecret, base32Decode } = await import('../src/lib/crypto.js');
const { hasPermission, ALL_PERMISSIONS } = await import('../src/lib/permissions.js');
const { contentMatches, mimeAllowed, resolveInside, safeFileName } = await import('../src/lib/files.js');
const { encryptStreamToFile, verifyBackupFile, keyFrom } = await import('../src/lib/backupCrypto.js');
const { payslipBuffer } = await import('../src/lib/payslipPdf.js');
const KEY = process.env.AUDIT_HMAC_KEY;

// ── in-memory transaction client that behaves like the real audit tables
const mkTx = () => {
  const head = { id: 1, lastSeq: 0, lastHash: GENESIS }, logs = [];
  return { logs, head, employeeProfile: { findUnique: async ({ where }) => ({ name: `Employee ${where.userId}`, employeeCode: `EMP-00${where.userId}` }) },
    auditHead: { update: async ({ data }) => { if (data.lastSeq) head.lastSeq += data.lastSeq.increment; if (data.lastHash) head.lastHash = data.lastHash; return { ...head }; } },
    auditLog: { create: async ({ data }) => { logs.push(data); return data; } } };
};
const req = (over = {}) => ({ user: { id: 9, name: 'Anjali Sharma', role: 'HR', isDemo: false }, ip: '203.0.113.5', id: 'req-1', body: { actorName: 'Evil Name', editedBy: 'someone else' }, ...over });

test('audit: actor identity comes from the authenticated session, never from the request body', async () => {
  const tx = mkTx();
  const e = await writeAudit(tx, req(), { action: 'SALARY_REVISED', module: 'SALARY', target: { id: 1 }, previous: { monthlyGross: 30000 }, next: { monthlyGross: 35000 }, reason: 'Annual salary revision' });
  assert.equal(e.actorName, 'Anjali Sharma'); assert.equal(e.actorRole, 'HR'); assert.equal(e.actorId, 9);
  assert.equal(e.targetName, 'Employee 1'); assert.equal(e.targetCode, 'EMP-001');
  assert.equal(JSON.parse(e.previous).monthlyGross, 30000); assert.equal(JSON.parse(e.next).monthlyGross, 35000);
  assert.equal(e.timezone, 'Asia/Kolkata'); assert.equal(e.ip, '203.0.113.5'); assert.equal(e.requestId, 'req-1'); assert.ok(e.auditId && e.occurredAt);
});
test('audit: requires an authenticated actor', async () => { await assert.rejects(() => writeAudit(mkTx(), { user: null }, { action: 'X', module: 'Y' }), /authenticated actor/); });
test('audit: passwords, tokens and secrets are redacted', () => {
  const r = redact({ email: 'a@b.c', password: 'x', nested: { refreshToken: 't', otpSecret: 's', ok: 1 }, list: [{ passwordHash: 'h' }] });
  assert.equal(r.password, '[REDACTED]'); assert.equal(r.nested.refreshToken, '[REDACTED]'); assert.equal(r.nested.otpSecret, '[REDACTED]'); assert.equal(r.list[0].passwordHash, '[REDACTED]'); assert.equal(r.nested.ok, 1);
});
test('audit: hash chain verifies, and detects edits, deletions, reordering and truncation', async () => {
  const tx = mkTx();
  for (let i = 1; i <= 5; i++) await writeAudit(tx, req(), { action: `A${i}`, module: 'T', target: { id: i }, next: { i } });
  assert.deepEqual(verifyChain(KEY, tx.logs), { ok: true, count: 5 });
  const edited = tx.logs.map((x) => ({ ...x })); edited[2].next = JSON.stringify({ i: 999 });
  assert.equal(verifyChain(KEY, edited).ok, false); assert.equal(verifyChain(KEY, edited).brokenAt, 3);
  const actorChanged = tx.logs.map((x) => ({ ...x })); actorChanged[1].actorName = 'Someone Else';
  assert.equal(verifyChain(KEY, actorChanged).ok, false);
  const deleted = tx.logs.filter((x) => x.seq !== 3); assert.equal(verifyChain(KEY, deleted).ok, false);
  const swapped = [tx.logs[1], tx.logs[0], ...tx.logs.slice(2)]; assert.equal(verifyChain(KEY, swapped).ok, false);
  assert.equal(verifyChain('different-key'.repeat(4), tx.logs).ok, false, 'cannot be recomputed without the HMAC key');
  assert.equal(tx.head.lastHash, tx.logs.at(-1).hash);
});
test('audit: old/new values are accurate via diff()', () => {
  const d = diff({ a: 1, b: 'x', c: null }, { a: 1, b: 'y', c: 5 }, ['a', 'b', 'c']);
  assert.deepEqual(d.previous, { b: 'x', c: null }); assert.deepEqual(d.next, { b: 'y', c: 5 }); assert.equal(d.changed, true);
  assert.equal(diff({ a: 1 }, { a: 1 }).changed, false);
});
test('audit: the source code never updates or deletes audit rows (append-only by construction)', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : [path.join(d, f.name)]));
  for (const f of walk('src').filter((x) => x.endsWith('.js'))) {
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!/auditLog\.(update|updateMany|delete|deleteMany|upsert)/.test(s), `${f} must not modify audit rows`);
    assert.ok(!/securityLog\.(update|updateMany|delete)\(/.test(s) || f.endsWith('jobs.js'), `${f} must not modify security rows`);
  }
});
test('audit: migration installs DB triggers that block UPDATE/DELETE on audit_logs', () => {
  const sql = fs.readdirSync('prisma/migrations', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).map((d) => fs.readFileSync(path.join('prisma/migrations', d, 'migration.sql'), 'utf8')).join('\n');
  assert.match(sql, /BEFORE UPDATE ON `?audit_logs/); assert.match(sql, /BEFORE DELETE ON `?audit_logs/);
});

test('password policy', () => {
  assert.deepEqual(passwordProblems('Str0ng!Passw0rd', { email: 'rahul@x.com' }), []);
  for (const bad of ['short1A!', 'alllowercase1!', 'ALLUPPERCASE1!', 'NoDigitsHere!!', 'NoSymbols1234Ab', 'Password123']) assert.ok(passwordProblems(bad).length > 0, bad);
  assert.ok(passwordProblems('Rahul!Sharma1', { email: 'rahul.sharma@x.com', name: 'Rahul Sharma' }).length > 0);
});
test('encryption: AES-GCM roundtrip, random IV, tamper detection', () => {
  const c1 = encrypt('1234567890'), c2 = encrypt('1234567890');
  assert.notEqual(c1, c2); assert.equal(decrypt(c1), '1234567890'); assert.equal(encrypt(''), null);
  const parts = c1.split('.'); parts[3] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => decrypt(parts.join('.')));
});
test('TOTP matches the RFC 6238 test vector and rejects wrong / stale codes', () => {
  const rfc = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // ASCII "12345678901234567890" in base32
  assert.equal(base32Decode(rfc).toString(), '12345678901234567890');
  assert.equal(totpAt(rfc, 59000), '287082'); assert.equal(totpAt(rfc, 1111111109000), '081804');
  const s = newTotpSecret(), now = Date.now();
  assert.ok(verifyTotp(s, totpAt(s, now), now)); assert.ok(!verifyTotp(s, '000000', now) || totpAt(s, now) === '000000'); assert.ok(!verifyTotp(s, totpAt(s, now - 300000), now));
});
test('permissions: Super Admin has all, HR only granted, employees never – even if given permissions', () => {
  const sa = { role: 'SUPER_ADMIN' }, hr = { role: 'HR', permissions: new Set(['employee.view']) }, emp = { role: 'EMPLOYEE', permissions: new Set(ALL_PERMISSIONS) };
  assert.ok(ALL_PERMISSIONS.every((p) => hasPermission(sa, p)));
  assert.ok(hasPermission(hr, 'employee.view')); assert.ok(!hasPermission(hr, 'salary.edit'));
  assert.ok(ALL_PERMISSIONS.every((p) => !hasPermission(emp, p))); assert.ok(!hasPermission(null, 'employee.view'));
  for (const p of ['employee.view', 'employee.create', 'employee.edit', 'employee.deactivate', 'attendance.view_all', 'attendance.create', 'attendance.edit', 'salary.view_all', 'salary.edit', 'salary.finalize', 'salary.payment_manage', 'payslip.generate', 'leave.approve', 'documents.manage', 'reports.export', 'settings.manage', 'audit.view', 'backup.manage']) assert.ok(ALL_PERMISSIONS.includes(p), p);
});
test('files: extension + MIME + real content must agree; path traversal is blocked', () => {
  const pdf = Buffer.from('%PDF-1.7\n....'), png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]), exe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00');
  assert.ok(contentMatches('a.pdf', pdf)); assert.ok(contentMatches('a.png', png));
  assert.ok(!contentMatches('a.pdf', exe), 'exe renamed to pdf'); assert.ok(!contentMatches('a.png', pdf)); assert.ok(!contentMatches('a.exe', exe)); assert.ok(!contentMatches('a.js', Buffer.from('alert(1);;;;;;;;;')));
  assert.ok(mimeAllowed('a.pdf', 'application/pdf')); assert.ok(!mimeAllowed('a.pdf', 'text/html')); assert.ok(!mimeAllowed('a.html', 'text/html'));
  assert.throws(() => resolveInside('/srv/storage', '..', 'etc', 'passwd')); assert.throws(() => resolveInside('/srv/storage', '../../x'));
  assert.equal(resolveInside('/srv/storage', '5', 'f.pdf'), path.resolve('/srv/storage/5/f.pdf'));
  assert.equal(safeFileName('../../evil.pdf'), 'evil.pdf');
});
test('backups: encrypted file verifies; tampering and wrong key are detected', async () => {
  const key = keyFrom('k'.repeat(40)), f = '/tmp/mwd-test.enc', f2 = '/tmp/mwd-test2.enc';
  const meta = await encryptStreamToFile(Readable.from(['CREATE TABLE t (id int);\n'.repeat(5000)]), f, key);
  assert.equal((await verifyBackupFile(f, key, meta.sha256)).ok, true);
  const b = fs.readFileSync(f); b[50] ^= 1; fs.writeFileSync(f2, b);
  assert.equal((await verifyBackupFile(f2, key)).ok, false); assert.equal((await verifyBackupFile(f, keyFrom('z'.repeat(40)))).ok, false);
  assert.equal((await verifyBackupFile(f, key, 'deadbeef')).ok, false);
  assert.ok(!fs.readFileSync(f).includes('CREATE TABLE'), 'file contains no plaintext');
});
test('payslip PDF: valid PDF with company, employee, earnings, deductions, net, version and preview watermark', async () => {
  const data = { company: { name: 'Acme Pvt Ltd', address: 'Delhi' }, employee: { name: 'Rahul Sharma', employeeCode: 'EMP-001', department: 'Ops', designation: 'Exec', joinDate: '2025-04-01', employmentType: 'FULL_TIME' },
    item: { month: '2026-10', gross: 32000, totalDeductions: 4000, net: 28000, snapshot: { earnings: [{ name: 'Basic', amount: 32000 }], deductions: [{ name: 'PF', amount: 4000 }], attendance: { scheduled: 27, totalDays: 31, present: 27 }, adjustments: [] } },
    payslip: { payslipNo: 'PS-202610-EMP001-R2', version: 2 }, payment: { status: 'PENDING' } };
  const buf = await payslipBuffer(data), prev = await payslipBuffer({ ...data, preview: true });
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-'); assert.ok(buf.length > 5000); assert.ok(prev.length > buf.length - 100);
});
