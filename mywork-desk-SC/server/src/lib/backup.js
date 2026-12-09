import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import prisma from './prisma.js';
import { env, secrets } from './env.js';
import { keyFrom, encryptStreamToFile, decryptFileStream, verifyBackupFile } from './backupCrypto.js';
import { STORAGE_ROOT } from './storage.js';
import { notify } from './notify.js';

export const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR || path.join(STORAGE_ROOT, '..', 'backups'));
export const BACKUP_NAME = /^backup-[0-9T-]+Z\.sql\.gz\.enc$/;
const key = () => keyFrom(process.env.BACKUP_KEY || secrets.encryption);
export const backupFile = (name) => { if (!BACKUP_NAME.test(name)) throw Object.assign(new Error('Invalid backup name'), { status: 400 }); return path.join(BACKUP_DIR, name); };

const dbArgs = () => {
  const u = new URL(process.env.DATABASE_URL);
  return { host: u.hostname, port: u.port || '3306', user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password), db: u.pathname.slice(1) };
};

async function adminIds() { return (await prisma.user.findMany({ where: { role: 'SUPER_ADMIN', isActive: true, isDemo: false }, select: { id: true } })).map((u) => u.id); }

/** mysqldump -> gzip -> AES-256-GCM. Password is passed through MYSQL_PWD (never on the command line). */
export async function runBackup({ trigger = 'MANUAL', userId = null } = {}) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const c = dbArgs(), name = `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.sql.gz.enc`, file = path.join(BACKUP_DIR, name);
  try {
    const p = spawn(env.mysqldump, ['-h', c.host, '-P', c.port, '-u', c.user, '--single-transaction', '--routines', '--triggers', '--no-tablespaces', c.db], { env: { ...process.env, MYSQL_PWD: c.pass } });
    let err = ''; p.stderr.on('data', (d) => (err += d));
    const spawnFailed = new Promise((_, rej) => p.on('error', () => rej(new Error('mysqldump not found. Install MySQL client tools or set MYSQLDUMP_PATH.'))));
    const exit = new Promise((res, rej) => p.on('close', (code) => (code === 0 ? res() : rej(new Error(err.trim().slice(0, 300) || `mysqldump exited with ${code}`)))));
    const [meta] = await Promise.all([Promise.race([encryptStreamToFile(p.stdout, file, key()), spawnFailed]), exit]);
    const v = await verifyBackupFile(file, key(), meta.sha256);
    if (!v.ok) throw new Error(`Backup verification failed: ${v.reason}`);
    const rec = await prisma.backupRecord.create({ data: { fileName: name, size: meta.size, sha256: meta.sha256, trigger, status: 'SUCCESS', createdById: userId } });
    await applyRetention();
    return rec;
  } catch (e) {
    fs.rmSync(file, { force: true });
    const rec = await prisma.backupRecord.create({ data: { fileName: null, trigger, status: 'FAILED', error: String(e.message).slice(0, 480), createdById: userId } });
    await notify(await adminIds(), { type: 'BACKUP_FAILED', title: 'Backup failed', body: rec.error, link: '/admin/backups' });
    throw e;
  }
}

/** Delete backups older than BACKUP_RETENTION_DAYS but always keep the newest 3 */
export async function applyRetention() {
  const cutoff = Date.now() - env.backupRetentionDays * 86400000;
  const rows = await prisma.backupRecord.findMany({ where: { status: 'SUCCESS', fileName: { not: null } }, orderBy: { id: 'desc' } });
  for (const r of rows.slice(3)) if (r.createdAt.getTime() < cutoff) { fs.rmSync(backupFile(r.fileName), { force: true }); await prisma.backupRecord.update({ where: { id: r.id }, data: { fileName: null, error: 'Deleted by retention policy' } }); }
}

/** Restore = decrypt + gunzip + pipe to the mysql client. Caller must already have verified the file and taken a pre-restore backup. */
export async function restoreBackup(name) {
  const file = backupFile(name), c = dbArgs();
  const p = spawn(env.mysqlBin, ['-h', c.host, '-P', c.port, '-u', c.user, c.db], { env: { ...process.env, MYSQL_PWD: c.pass } });
  let err = ''; p.stderr.on('data', (d) => (err += d));
  const done = new Promise((res, rej) => { p.on('error', () => rej(new Error('mysql client not found. Install MySQL client tools or set MYSQL_PATH.'))); p.on('close', (code) => (code === 0 ? res() : rej(new Error(err.trim().slice(0, 300) || `mysql exited with ${code}`)))); });
  await Promise.all([pipeline(decryptFileStream(file, key()), p.stdin), done]);
}
export { verifyBackupFile, key as backupKey };
