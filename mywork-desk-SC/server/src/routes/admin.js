import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zReason } from '../lib/http.js';
import { audited } from '../lib/audit.js';
import { ALL_PERMISSIONS, PERMISSION_GROUPS, isValidPermission } from '../lib/permissions.js';
import { hashPassword, checkPassword } from '../lib/password.js';
import { randomToken, decrypt, verifyTotp } from '../lib/crypto.js';
import { getSettings, saveSettingSection } from '../lib/settings.js';
import { runBackup, restoreBackup, verifyBackupFile, backupFile, backupKey } from '../lib/backup.js';
import { logSecurity } from '../lib/security.js';
import { revokeAllSessions } from '../lib/sessions.js';
import { contentMatches, extOf } from '../lib/files.js';
import { BRANDING_DIR } from '../lib/payslipData.js';
import { requireRole, requirePerm, staffOnly, blockDemo, deny } from '../middleware/auth.js';

const r = Router();

// ═══════════════ HR accounts & permissions (SUPER ADMIN only) ═══════════════
const sa = [requireRole('SUPER_ADMIN')];
r.get('/permissions/catalog', ...sa, (_req, res) => res.json({ groups: PERMISSION_GROUPS, all: ALL_PERMISSIONS }));

const hrView = (u) => ({ id: u.id, email: u.email, isActive: u.isActive, name: u.profile?.name, employeeCode: u.profile?.employeeCode, lastLoginAt: u.lastLoginAt, permissions: u.permissions.map((p) => p.permission).sort() });
r.get('/hr-users', ...sa, async (req, res) => {
  const rows = await prisma.user.findMany({ where: { role: 'HR', isDemo: req.user.isDemo, deletedAt: null }, include: { profile: true, permissions: true }, orderBy: { id: 'asc' } });
  res.json(rows.map(hrView));
});
const permList = z.array(z.string()).max(100).refine((a) => a.every(isValidPermission), 'Unknown permission');

r.post('/hr-users', ...sa, async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().email().max(120), name: z.string().trim().min(2).max(100), permissions: permList, phone: z.string().max(20).optional() }), req.body);
  if (await prisma.user.findUnique({ where: { email: b.email } })) throw httpErr(400, 'An account with this email already exists');
  const temp = `Tmp-${randomToken(9)}9!`, hash = await hashPassword(temp);
  const u = await audited(req, (x) => ({ action: 'HR_ACCOUNT_CREATED', module: 'ADMIN', target: { id: x.id, name: b.name, code: x.code }, next: { email: b.email, permissions: b.permissions } }), async (tx) => {
    const n = (await tx.employeeProfile.count({ where: { employeeCode: { startsWith: 'HR-' } } })) + 1;
    const code = `HR-${String(n).padStart(3, '0')}`;
    const x = await tx.user.create({ data: { email: b.email, passwordHash: hash, role: 'HR', isDemo: req.user.isDemo, mustChangePassword: true } });
    await tx.employeeProfile.create({ data: { userId: x.id, employeeCode: code, name: b.name, phone: b.phone || null, joinDate: new Date(), employmentType: 'FULL_TIME' } });
    if (b.permissions.length) await tx.hrPermission.createMany({ data: b.permissions.map((permission) => ({ userId: x.id, permission, grantedBy: req.user.id })) });
    return { id: x.id, code };
  });
  res.status(201).json({ id: u.id, employeeCode: u.code, temporaryPassword: temp, note: 'Share securely. The HR user must change it at first login. Shown only once.' });
});

r.put('/hr-users/:id/permissions', ...sa, async (req, res) => {
  const b = parse(z.object({ permissions: permList, reason: zReason }), req.body);
  const u = await prisma.user.findFirst({ where: { id: Number(req.params.id), isDemo: req.user.isDemo, deletedAt: null }, include: { profile: true, permissions: true } });
  if (!u) throw httpErr(404, 'HR user not found');
  if (u.role !== 'HR') throw httpErr(400, 'Permissions can only be assigned to HR accounts (Super Admin always has all; employees never get HR permissions)');
  const before = u.permissions.map((p) => p.permission).sort(), after = [...new Set(b.permissions)].sort();
  await audited(req, { action: 'HR_PERMISSIONS_CHANGED', module: 'ADMIN', target: { id: u.id }, previous: { permissions: before }, next: { permissions: after, added: after.filter((x) => !before.includes(x)), removed: before.filter((x) => !after.includes(x)) }, reason: b.reason }, async (tx) => {
    await tx.hrPermission.deleteMany({ where: { userId: u.id } });
    if (after.length) await tx.hrPermission.createMany({ data: after.map((permission) => ({ userId: u.id, permission, grantedBy: req.user.id })) });
  });
  res.json({ ok: true, permissions: after });
});

r.post('/hr-users/:id/status', ...sa, async (req, res) => {
  const b = parse(z.object({ active: z.boolean(), reason: zReason }), req.body);
  const u = await prisma.user.findFirst({ where: { id: Number(req.params.id), isDemo: req.user.isDemo, deletedAt: null, role: 'HR' } });
  if (!u) throw httpErr(404, 'HR user not found');
  await audited(req, { action: b.active ? 'HR_ACCOUNT_ACTIVATED' : 'HR_ACCOUNT_DEACTIVATED', module: 'ADMIN', target: { id: u.id }, previous: { isActive: u.isActive }, next: { isActive: b.active }, reason: b.reason }, async (tx) => {
    await tx.user.update({ where: { id: u.id }, data: { isActive: b.active, tokenVersion: { increment: 1 } } });
    if (!b.active) await tx.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'DEACTIVATED' } });
  });
  res.json({ ok: true });
});

// ═══════════════ settings ═══════════════
const slab = z.object({ upTo: z.number().min(0), amount: z.number().min(0) });
const rule = z.object({ enabled: z.boolean(), type: z.enum(['PERCENT', 'SLAB']), base: z.enum(['BASIC', 'GROSS']), rate: z.number().min(0).max(100).optional(), cap: z.number().min(0).nullable().optional(), maxGross: z.number().min(0).nullable().optional(), minGross: z.number().min(0).nullable().optional(), slabs: z.array(slab).max(20).optional(), label: z.string().max(40).optional() });
const sectionSchemas = {
  company: z.object({ name: z.string().trim().min(2).max(120), address: z.string().max(300).default(''), phone: z.string().max(40).default(''), email: z.string().max(120).default(''), website: z.string().max(120).default(''), gstin: z.string().max(20).default(''), logoFile: z.string().nullable().optional() }).strict(),
  payroll: z.object({ defaultMethod: z.enum(['FIXED_30', 'CALENDAR', 'WORKING_DAYS']), requireApproval: z.boolean(), payDay: z.number().int().min(1).max(31), statutory: z.object({ PF: rule, ESI: rule, PT: rule }), lateDeduction: z.object({ enabled: z.boolean(), graceCount: z.number().int().min(0).max(31), type: z.enum(['DAYS', 'AMOUNT']), value: z.number().min(0).max(100000) }), overtime: z.object({ enabled: z.boolean(), multiplier: z.number().min(1).max(5), minMinutes: z.number().int().min(0).max(240) }) }).strict(),
  attendance: z.object({ defaultOfficeStart: z.string().regex(/^\d\d:\d\d$/), defaultOfficeEnd: z.string().regex(/^\d\d:\d\d$/), defaultLateThreshold: z.string().regex(/^\d\d:\d\d$/), defaultLateAllowance: z.number().int().min(0).max(31) }).strict(),
  security: z.object({ autoLockMinutes: z.number().int().min(1).max(120) }).strict(),
};
r.get('/settings/public', async (_req, res) => { const s = await getSettings(); res.json({ companyName: s.company.name, hasLogo: !!s.company.logoFile }); });
r.get('/settings', staffOnly, async (req, res) => {
  if (!(req.user.role === 'SUPER_ADMIN' || req.user.permissions.has('settings.manage') || req.user.permissions.has('salary.edit') || req.user.permissions.has('salary.view_all'))) deny(req, 'settings.manage');
  res.json(await getSettings());
});
r.put('/settings/:section', staffOnly, requirePerm('settings.manage'), blockDemo, async (req, res) => {
  const section = req.params.section, schema = sectionSchemas[section];
  if (!schema) throw httpErr(404, 'Unknown settings section');
  const b = parse(z.object({ value: schema, reason: zReason }), req.body);
  const cur = (await getSettings())[section];
  if (section === 'company') b.value.logoFile = cur.logoFile; // logo changes only through the upload endpoint
  await audited(req, { action: 'SETTINGS_CHANGED', module: 'SETTINGS', previous: { section, value: cur }, next: { section, value: b.value }, reason: b.reason }, (tx) => saveSettingSection(tx, section, b.value, req.user.id));
  res.json({ ok: true });
});

const logoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1 } });
r.post('/settings/logo', staffOnly, requirePerm('settings.manage'), blockDemo, logoUpload.single('file'), async (req, res) => {
  const f = req.file;
  if (!f || !['.png', '.jpg', '.jpeg'].includes(extOf(f.originalname)) || !['image/png', 'image/jpeg'].includes(f.mimetype) || !contentMatches(f.originalname, f.buffer)) throw httpErr(400, 'Upload a PNG or JPG logo (max 1 MB)');
  fs.mkdirSync(BRANDING_DIR, { recursive: true });
  const name = `logo-${crypto.randomUUID()}${extOf(f.originalname) === '.png' ? '.png' : '.jpg'}`;
  fs.writeFileSync(path.join(BRANDING_DIR, name), f.buffer);
  const cur = await getSettings();
  await audited(req, { action: 'COMPANY_LOGO_CHANGED', module: 'SETTINGS', previous: { logoFile: cur.company.logoFile }, next: { logoFile: name } }, (tx) => saveSettingSection(tx, 'company', { ...cur.company, logoFile: name }, req.user.id));
  if (cur.company.logoFile) fs.rmSync(path.join(BRANDING_DIR, path.basename(cur.company.logoFile)), { force: true });
  res.json({ ok: true });
});
r.get('/settings/logo', async (_req, res) => {
  const s = await getSettings();
  if (!s.company.logoFile) throw httpErr(404, 'No logo');
  const file = path.join(BRANDING_DIR, path.basename(s.company.logoFile));
  if (!fs.existsSync(file)) throw httpErr(404, 'No logo');
  res.sendFile(file);
});

// ═══════════════ backups ═══════════════
const bk = [staffOnly, requirePerm('backup.manage'), blockDemo];
r.get('/backups', ...bk, async (_req, res) => res.json(await prisma.backupRecord.findMany({ orderBy: { id: 'desc' }, take: 100 })));
r.post('/backups', ...bk, async (req, res) => {
  const rec = await runBackup({ trigger: 'MANUAL', userId: req.user.id });
  await audited(req, { action: 'BACKUP_CREATED', module: 'BACKUP', next: { file: rec.fileName, size: rec.size } }, async () => {});
  res.status(201).json(rec);
});
const findBackup = async (id) => { const b = await prisma.backupRecord.findFirst({ where: { id: Number(id), status: 'SUCCESS', fileName: { not: null } } }); if (!b) throw httpErr(404, 'Backup not found'); return b; };
r.get('/backups/:id/download', ...bk, async (req, res) => {
  const b = await findBackup(req.params.id), file = backupFile(b.fileName);
  if (!fs.existsSync(file)) throw httpErr(404, 'Backup file is missing on the server');
  await audited(req, { action: 'BACKUP_DOWNLOADED', module: 'BACKUP', next: { file: b.fileName } }, async () => {});
  res.setHeader('Cache-Control', 'private, no-store'); res.download(file, b.fileName);
});
r.post('/backups/:id/verify', ...bk, async (req, res) => {
  const b = await findBackup(req.params.id);
  res.json(await verifyBackupFile(backupFile(b.fileName), backupKey(), b.sha256));
});
// RESTORE: Super Admin only, password (+2FA) re-entry, typed confirmation, integrity check, automatic pre-restore backup
r.post('/backups/:id/restore', requireRole('SUPER_ADMIN'), blockDemo, async (req, res) => {
  const b = parse(z.object({ confirm: z.string(), password: z.string().max(100), otp: z.string().max(10).optional() }), req.body);
  const rec = await findBackup(req.params.id);
  if (b.confirm !== `RESTORE ${rec.fileName}`) throw httpErr(400, `Type exactly: RESTORE ${rec.fileName}`);
  const me = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await checkPassword(b.password, me.passwordHash)) || (me.twoFactorEnabled && !verifyTotp(decrypt(me.twoFactorSecretEnc), b.otp || ''))) { await logSecurity('RESTORE_AUTH_FAILED', { req, severity: 'HIGH' }); throw httpErr(403, 'Password or authentication code is not correct'); }
  const v = await verifyBackupFile(backupFile(rec.fileName), backupKey(), rec.sha256);
  if (!v.ok) throw httpErr(400, `This backup failed its integrity check and was NOT restored: ${v.reason}`);
  const pre = await runBackup({ trigger: 'PRE_RESTORE', userId: req.user.id }); // safety net
  await logSecurity('RESTORE_STARTED', { req, severity: 'HIGH', details: { file: rec.fileName, preRestoreBackup: pre.fileName } });
  await restoreBackup(rec.fileName);
  // the restored database may contain old sessions – end every session so everyone signs in again
  await prisma.session.updateMany({ where: { revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'DB_RESTORED' } });
  await logSecurity('RESTORE_COMPLETED', { req, severity: 'HIGH', details: { file: rec.fileName } });
  res.json({ ok: true, preRestoreBackup: pre.fileName, message: 'Database restored. All sessions were ended – sign in again.' });
});

export default r;
