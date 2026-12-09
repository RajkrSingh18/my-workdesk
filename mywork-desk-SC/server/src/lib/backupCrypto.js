import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('MWDB1');            // file format marker
export const keyFrom = (secret) => crypto.createHash('sha256').update('backup:' + secret).digest();

/** gzip + AES-256-GCM encrypt a readable stream into `outPath`. Layout: MAGIC | iv(12) | ciphertext | tag(16) */
export function encryptStreamToFile(readable, outPath, key) {
  return new Promise((resolve, reject) => {
    const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const out = fs.createWriteStream(outPath, { mode: 0o600 }), hash = crypto.createHash('sha256');
    let size = 0;
    const write = (b) => { hash.update(b); size += b.length; return out.write(b); };
    write(Buffer.concat([MAGIC, iv]));
    const gz = zlib.createGzip();
    readable.on('error', reject); gz.on('error', reject); cipher.on('error', reject); out.on('error', reject);
    cipher.on('data', write);
    cipher.on('end', () => { write(cipher.getAuthTag()); out.end(() => resolve({ size, sha256: hash.digest('hex') })); });
    readable.pipe(gz).pipe(cipher);
  });
}

/** Returns a readable of the decrypted + gunzipped plaintext. Authentication failure surfaces as a stream error. */
export function decryptFileStream(path, key) {
  const { size } = fs.statSync(path);
  if (size < MAGIC.length + 12 + 16 + 1) throw new Error('Backup file is too small / corrupted');
  const fd = fs.openSync(path, 'r'); const head = Buffer.alloc(MAGIC.length + 12), tag = Buffer.alloc(16);
  fs.readSync(fd, head, 0, head.length, 0); fs.readSync(fd, tag, 0, 16, size - 16); fs.closeSync(fd);
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Not a MyWork Desk backup file');
  const d = crypto.createDecipheriv('aes-256-gcm', key, head.subarray(MAGIC.length)); d.setAuthTag(tag);
  const gunzip = zlib.createGunzip();
  fs.createReadStream(path, { start: head.length, end: size - 17 }).on('error', (e) => d.destroy(e)).pipe(d).on('error', (e) => gunzip.destroy(e)).pipe(gunzip);
  return gunzip;
}

export const sha256File = (path) => new Promise((resolve, reject) => { const h = crypto.createHash('sha256'); fs.createReadStream(path).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject); });

/** Full integrity check: checksum + decrypt + gunzip all the way (GCM tag is verified at the end). */
export async function verifyBackupFile(path, key, expectedSha) {
  if (expectedSha && (await sha256File(path)) !== expectedSha) return { ok: false, reason: 'Checksum mismatch – file was changed or damaged' };
  try {
    let bytes = 0; const s = decryptFileStream(path, key);
    await pipeline(s, async function (src) { for await (const c of src) bytes += c.length; });
    return bytes > 0 ? { ok: true, bytes } : { ok: false, reason: 'Backup is empty' };
  } catch (e) { return { ok: false, reason: `Decryption failed: ${e.message}` }; }
}
