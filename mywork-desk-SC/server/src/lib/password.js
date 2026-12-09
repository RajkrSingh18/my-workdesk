import bcrypt from 'bcryptjs';

const COMMON = new Set(['password', 'password1', 'password123', 'qwerty123', 'welcome123', 'admin123', 'letmein123', 'iloveyou1', '123456789', 'abc12345', 'changeme123', 'mywork123']);

/** Returns an array of problems; empty array = acceptable. */
export const passwordProblems = (pw, ctx = {}) => {
  const p = [];
  if (typeof pw !== 'string' || pw.length < 10) p.push('at least 10 characters');
  if (pw.length > 100) p.push('at most 100 characters');
  if (!/[a-z]/.test(pw)) p.push('a lowercase letter');
  if (!/[A-Z]/.test(pw)) p.push('an uppercase letter');
  if (!/\d/.test(pw)) p.push('a digit');
  if (!/[^A-Za-z0-9]/.test(pw)) p.push('a symbol');
  if (COMMON.has(pw.toLowerCase())) p.push('not be a commonly used password');
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const local = norm((ctx.email || '').split('@')[0]);
  if (local.length >= 4 && norm(pw).includes(local)) p.push('not contain your email name');
  if (norm(ctx.name).length >= 4 && norm(pw).includes(norm(ctx.name))) p.push('not contain your name');
  return p;
};
export const passwordMessage = (problems) => `Password must have: ${problems.join(', ')}.`;
export const hashPassword = (pw) => bcrypt.hash(pw, 12);
export const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);
// a fixed hash so unknown-email logins cost the same time as real ones (no user enumeration by timing)
export const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);
