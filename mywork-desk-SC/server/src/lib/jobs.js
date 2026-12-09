import cron from 'node-cron';
import prisma from './prisma.js';
import { env } from './env.js';
import { runBackup } from './backup.js';
import { resetDemo } from './demo.js';
import { notify, usersWithPermission } from './notify.js';
import { toDate, todayStr, toStr } from './dates.js';

export async function documentExpiryReminders() {
  const today = todayStr();
  const marks = [30, 7, 1, 0].map((n) => toStr(new Date(toDate(today).getTime() + n * 86400000)));
  const docs = await prisma.document.findMany({ where: { deletedAt: null, expiryDate: { in: marks.map(toDate) } }, include: { user: { include: { profile: { select: { name: true } } } } } });
  for (const d of docs) {
    const left = Math.round((d.expiryDate - toDate(today)) / 86400000);
    const msg = left === 0 ? 'expires today' : `expires in ${left} day${left === 1 ? '' : 's'}`;
    await notify(d.userId, { type: 'DOCUMENT_EXPIRY', title: 'Document expiring', body: `${d.title} ${msg}`, link: '/documents' });
    await notify(await usersWithPermission('documents.manage', d.user.isDemo), { type: 'DOCUMENT_EXPIRY', title: 'Employee document expiring', body: `${d.user.profile?.name}: ${d.title} ${msg}`, link: '/hr/documents' });
  }
  return docs.length;
}

export function startJobs() {
  cron.schedule(env.backupCron, () => runBackup({ trigger: 'SCHEDULED' }).catch((e) => console.warn('Scheduled backup failed:', e.message)), { timezone: 'Asia/Kolkata' });
  cron.schedule('0 8 * * *', () => documentExpiryReminders().catch((e) => console.warn('Expiry reminders failed:', e.message)), { timezone: 'Asia/Kolkata' });
  cron.schedule('30 4 * * *', async () => {
    await prisma.session.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: new Date(Date.now() - 30 * 86400000) } }] } });
    await prisma.passwordReset.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86400000) } } });
  }, { timezone: 'Asia/Kolkata' });
  if (process.env.ENABLE_DEMO === 'true') cron.schedule('0 3 * * *', () => resetDemo().catch((e) => console.warn('Demo reset failed:', e.message)), { timezone: 'Asia/Kolkata' });
}
