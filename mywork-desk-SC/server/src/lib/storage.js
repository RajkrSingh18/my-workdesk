import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { env } from './env.js';
import { extOf, resolveInside } from './files.js';

// Private storage: never inside a public/static folder; only reachable through authorised API routes.
export const STORAGE_ROOT = path.resolve(process.env.STORAGE_DIR || 'storage');
export const DOC_ROOT = path.join(STORAGE_ROOT, 'documents');

export const docPath = (userId, storedName) => {
  if (!/^[a-f0-9-]{36}\.[a-z0-9]{2,5}$/.test(storedName)) throw Object.assign(new Error('Invalid stored name'), { status: 400 });
  return resolveInside(DOC_ROOT, String(Number(userId)), storedName);
};
export const saveDocBuffer = (userId, originalName, buf) => {
  const stored = `${crypto.randomUUID()}${extOf(originalName)}`; // random name: original name never touches the disk
  const dir = resolveInside(DOC_ROOT, String(Number(userId)));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, stored), buf, { mode: 0o600 });
  return stored;
};

/** Optional ClamAV scan (set CLAMSCAN_PATH). Returns CLEAN | INFECTED | NOT_SCANNED | ERROR */
export const scanFile = (file) => new Promise((resolve) => {
  if (!env.clamscan) return resolve('NOT_SCANNED');
  const p = spawn(env.clamscan, ['--no-summary', file]);
  p.on('error', () => resolve('ERROR'));
  p.on('close', (code) => resolve(code === 0 ? 'CLEAN' : code === 1 ? 'INFECTED' : 'ERROR'));
});
