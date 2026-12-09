import prisma from './prisma.js';
import { J } from './jsonf.js';
import { sendMail } from './mailer.js';

export const DEFAULT_PREFS = { inApp: true, email: false };

/** Create in-app notification(s). `db` may be a transaction client. Email only if the user opted in AND SMTP is configured. */
export async function notify(userIds, { type, title, body, link }, db = prisma) {
  const ids = [...new Set([].concat(userIds).filter(Boolean))];
  if (!ids.length) return;
  const users = await db.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, email: true, notifyPrefs: true } });
  const rows = [];
  for (const u of users) {
    const prefs = { ...DEFAULT_PREFS, ...J.p(u.notifyPrefs, {}) };
    if (prefs.inApp !== false) rows.push({ userId: u.id, type, title, body: body?.slice(0, 500) ?? null, link: link ?? null });
    if (prefs.email) sendMail({ to: u.email, subject: `MyWork Desk: ${title}`, text: `${title}\n\n${body || ''}` }).catch(() => {});
  }
  if (rows.length) await db.notification.createMany({ data: rows });
}

/** Everyone who holds a permission (HR) plus super admins, in the same demo scope */
export async function usersWithPermission(permission, isDemo = false, db = prisma) {
  const rows = await db.user.findMany({
    where: { isActive: true, isDemo, deletedAt: null, OR: [{ role: 'SUPER_ADMIN' }, { role: 'HR', permissions: { some: { permission } } }] },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}
