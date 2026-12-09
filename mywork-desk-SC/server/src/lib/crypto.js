import crypto from 'node:crypto';
import { secrets } from './env.js';

const key = () => crypto.createHash('sha256').update(secrets.encryption).digest(); // 32 bytes

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext> (base64url) */
export const encrypt = (plain) => {
  if (plain === null || plain === undefined || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
};
export const decrypt = (blob) => {
  if (!blob) return null;
  const [v, iv, tag, ct] = blob.split('.');
  if (v !== 'v1') throw new Error('Unknown ciphertext version');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
};
export const mask = (s, keep = 4) => (s ? '•'.repeat(Math.max(0, s.length - keep)) + s.slice(-keep) : null);

// ───── TOTP (RFC 6238, SHA-1, 6 digits, 30s) – implemented with node:crypto, no extra dependency ─────
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const base32Encode = (buf) => {
  let bits = '', out = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
};
export const base32Decode = (s) => {
  let bits = '';
  for (const ch of s.replace(/=+$/, '').toUpperCase()) { const i = B32.indexOf(ch); if (i < 0) throw new Error('bad base32'); bits += i.toString(2).padStart(5, '0'); }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
};
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));
export const totpAt = (secret, timeMs = Date.now(), step = 30) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timeMs / 1000 / step)));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const code = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(code % 1_000_000).padStart(6, '0');
};
export const verifyTotp = (secret, code, timeMs = Date.now(), window = 1) => {
  if (!/^\d{6}$/.test(String(code))) return false;
  for (let w = -window; w <= window; w++) if (safeEqual(totpAt(secret, timeMs + w * 30000), code)) return true;
  return false;
};
export const otpauthUri = (secret, email) => `otpauth://totp/MyWork%20Desk:${encodeURIComponent(email)}?secret=${secret}&issuer=MyWork%20Desk`;
