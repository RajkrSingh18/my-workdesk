import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { parse, zPage, paginate } from '../lib/http.js';
import { audited } from '../lib/audit.js';
import { notify, usersWithPermission } from '../lib/notify.js';
import { requirePerm, staffOnly } from '../middleware/auth.js';

const r = Router();
// notifications are always scoped to the logged-in user
r.get('/', async (req, res) => {
  const q = parse(zPage.extend({ unread: z.enum(['true', 'false']).optional() }), req.query);
  const where = { userId: req.user.id, ...(q.unread === 'true' ? { readAt: null } : {}) };
  const [total, unread, items] = await Promise.all([prisma.notification.count({ where }), prisma.notification.count({ where: { userId: req.user.id, readAt: null } }), prisma.notification.findMany({ where, orderBy: { id: 'desc' }, ...paginate(q) })]);
  res.json({ total, unread, page: q.page, items });
});
r.get('/unread-count', async (req, res) => res.json({ unread: await prisma.notification.count({ where: { userId: req.user.id, readAt: null } }) }));
r.post('/read-all', async (req, res) => { await prisma.notification.updateMany({ where: { userId: req.user.id, readAt: null }, data: { readAt: new Date() } }); res.json({ ok: true }); });
r.post('/:id/read', async (req, res) => { await prisma.notification.updateMany({ where: { id: Number(req.params.id), userId: req.user.id }, data: { readAt: new Date() } }); res.json({ ok: true }); });

// announcements
r.get('/announcements', async (req, res) => res.json(await prisma.announcement.findMany({ where: { isDemo: req.user.isDemo, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { id: 'desc' }, take: 20 })));
r.post('/announcements', staffOnly, requirePerm('announcement.manage'), async (req, res) => {
  const b = parse(z.object({ title: z.string().trim().min(3).max(150), body: z.string().trim().min(3).max(5000), expiresAt: z.string().datetime().optional() }), req.body);
  const a = await audited(req, (x) => ({ action: 'ANNOUNCEMENT_PUBLISHED', module: 'ANNOUNCEMENT', next: { id: x.id, title: b.title } }), async (tx) => {
    const x = await tx.announcement.create({ data: { title: b.title, body: b.body, isDemo: req.user.isDemo, createdById: req.user.id, expiresAt: b.expiresAt ? new Date(b.expiresAt) : null } });
    const users = await tx.user.findMany({ where: { isActive: true, isDemo: req.user.isDemo, deletedAt: null }, select: { id: true } });
    await notify(users.map((u) => u.id), { type: 'ANNOUNCEMENT', title: b.title, body: b.body.slice(0, 200), link: '/' }, tx);
    return x;
  });
  res.json(a);
});
r.delete('/announcements/:id', staffOnly, requirePerm('announcement.manage'), async (req, res) => {
  const a = await prisma.announcement.findFirst({ where: { id: Number(req.params.id), isDemo: req.user.isDemo } });
  if (a) await audited(req, { action: 'ANNOUNCEMENT_DELETED', module: 'ANNOUNCEMENT', previous: { id: a.id, title: a.title } }, (tx) => tx.announcement.delete({ where: { id: a.id } }));
  res.json({ ok: true });
});
export default r;
