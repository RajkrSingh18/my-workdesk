// Secure first-time Super Admin creation (no default credentials are shipped).
//   Interactive:      npm run create-admin
//   Non-interactive:  ADMIN_EMAIL=.. ADMIN_NAME=.. ADMIN_PASSWORD=.. npm run create-admin
import 'dotenv/config';
import readline from 'node:readline';
import prisma from '../src/lib/prisma.js';
import { hashPassword, passwordMessage, passwordProblems } from '../src/lib/password.js';
import { seedBaseData } from '../src/lib/baseData.js';
import { writeAudit } from '../src/lib/audit.js';
import { z } from 'zod';

const ask = (q, hidden = false) => new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) { rl._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(s); else if (s.includes('\n') || s.includes('\r')) process.stdout.write('\n'); }; }
  rl.question(q, (a) => { rl.close(); resolve(a.trim()); });
});

await seedBaseData();
const existing = await prisma.user.count({ where: { role: 'SUPER_ADMIN', isDemo: false } });
if (existing > 0 && !process.argv.includes('--allow-additional')) {
  console.error('A Super Admin already exists. Use the app to manage accounts, or pass --allow-additional to create another one.');
  process.exit(1);
}
const email = (process.env.ADMIN_EMAIL || await ask('Admin email: ')).toLowerCase();
const name = process.env.ADMIN_NAME || await ask('Full name: ');
let password = process.env.ADMIN_PASSWORD;
if (!password) {
  password = await ask('Password (min 10 chars, upper+lower+digit+symbol): ', true);
  const again = await ask('Repeat password: ', true);
  if (password !== again) { console.error('Passwords do not match.'); process.exit(1); }
}
z.string().email().parse(email);
if (name.length < 2) { console.error('Name is required.'); process.exit(1); }
const problems = passwordProblems(password, { email, name });
if (problems.length) { console.error(passwordMessage(problems)); process.exit(1); }
if (await prisma.user.findUnique({ where: { email } })) { console.error('An account with this email already exists.'); process.exit(1); }

const hash = await hashPassword(password);
await prisma.$transaction(async (tx) => {
  const u = await tx.user.create({ data: { email, passwordHash: hash, role: 'SUPER_ADMIN', isDemo: false, mustChangePassword: false } });
  await tx.employeeProfile.create({ data: { userId: u.id, employeeCode: 'ADMIN-001', name, joinDate: new Date() } });
  await writeAudit(tx, { user: { id: u.id, name, role: 'SUPER_ADMIN', isDemo: false }, ip: 'cli', id: null }, { action: 'SUPER_ADMIN_CREATED', module: 'ADMIN', target: { id: u.id, name, code: 'ADMIN-001' }, next: { email }, reason: 'First-time setup via CLI' });
});
console.log(`Super Admin created: ${email}\nEnable two-factor authentication from Settings after you log in.`);
await prisma.$disconnect();
