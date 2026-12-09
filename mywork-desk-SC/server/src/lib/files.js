import path from 'node:path';

// Allowed types: extension -> allowed declared MIME types + magic-byte check
const SIG = {
  pdf: (b) => b.slice(0, 5).toString() === '%PDF-',
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  zip: (b) => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05), // docx / xlsx
  doc: (b) => b.slice(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
};
export const ALLOWED = {
  '.pdf': { mime: ['application/pdf'], sig: 'pdf' },
  '.jpg': { mime: ['image/jpeg'], sig: 'jpg' },
  '.jpeg': { mime: ['image/jpeg'], sig: 'jpg' },
  '.png': { mime: ['image/png'], sig: 'png' },
  '.doc': { mime: ['application/msword'], sig: 'doc' },
  '.docx': { mime: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'], sig: 'zip' },
  '.xlsx': { mime: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], sig: 'zip' },
};
export const extOf = (name) => path.extname(String(name || '')).toLowerCase();
export const mimeAllowed = (name, mime) => !!ALLOWED[extOf(name)]?.mime.includes(mime);
/** Verify real file content (first bytes) matches the extension. */
export const contentMatches = (name, buf) => {
  const rule = ALLOWED[extOf(name)];
  return !!rule && buf.length > 8 && SIG[rule.sig](buf);
};
export const safeFileName = (name) => path.basename(String(name || 'file')).replace(/[^\w.\- ()]/g, '_').slice(0, 200);
// resolve a stored name inside a directory and refuse anything that escapes it (path traversal)
export const resolveInside = (root, ...parts) => {
  const full = path.resolve(root, ...parts);
  const base = path.resolve(root) + path.sep;
  if (!full.startsWith(base)) throw Object.assign(new Error('Invalid file path'), { status: 400 });
  return full;
};
