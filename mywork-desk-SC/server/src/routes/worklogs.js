import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zDate, zTimeOpt, zPage, paginate, zReason } from '../lib/http.js';
import { toDate, toStr } from '../lib/dates.js';
import { audited } from '../lib/audit.js';
import { requireRole, requirePerm, resolveTarget, staffOnly } from '../middleware/auth.js';

const r = Router();
const out = (w) => ({ ...w, workDate: toStr(w.workDate) });
const schema = z.object({ workDate: zDate, title: z.string().trim().min(2).max(150), description: z.string().max(5000).optional(), startTime: zTimeOpt, endTime: zTimeOpt, status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED']).default('PENDING'), notes: z.string().max(500).optional() });
const data = (b) => ({ ...b, workDate: toDate(b.workDate), startTime: b.startTime || null, endTime: b.endTime || null, description: b.description || null, notes: b.notes || null });

// employee: own logs
r.get('/', requireRole('EMPLOYEE'), async (req, res) => res.json((await prisma.workLog.findMany({ where: { userId: req.user.id }, orderBy: [{ workDate: 'desc' }, { id: 'desc' }], take: 500 })).map(out)));
r.post('/', requireRole('EMPLOYEE'), async (req, res) => {
  const b = parse(schema, req.body);
  res.json(out(await audited(req, (w) => ({ action: 'WORKLOG_CREATED', module: 'WORKLOG', target: { id: req.user.id }, next: { id: w.id, ...b } }), (tx) => tx.workLog.create({ data: { userId: req.user.id, ...data(b) } }))));
});
r.put('/:id', requireRole('EMPLOYEE'), async (req, res) => {
  const b = parse(schema, req.body), id = Number(req.params.id);
  const cur = await prisma.workLog.findFirst({ where: { id, userId: req.user.id } }); if (!cur) throw httpErr(404, 'Work log not found');
  if (cur.reviewStatus === 'APPROVED') throw httpErr(400, 'Reviewed (approved) work logs cannot be edited');
  await audited(req, { action: 'WORKLOG_EDITED', module: 'WORKLOG', target: { id: req.user.id }, previous: out(cur), next: b }, (tx) => tx.workLog.update({ where: { id }, data: { ...data(b), reviewStatus: 'NOT_REVIEWED' } }));
  res.json({ ok: true });
});
r.delete('/:id', requireRole('EMPLOYEE'), async (req, res) => {
  const id = Number(req.params.id), cur = await prisma.workLog.findFirst({ where: { id, userId: req.user.id } });
  if (!cur) throw httpErr(404, 'Work log not found');
  if (cur.reviewStatus === 'APPROVED') throw httpErr(400, 'Reviewed (approved) work logs cannot be deleted');
  await audited(req, { action: 'WORKLOG_DELETED', module: 'WORKLOG', target: { id: req.user.id }, previous: out(cur) }, (tx) => tx.workLog.delete({ where: { id } }));
  res.json({ ok: true });
});

// HR: view & review
r.get('/all', staffOnly, requirePerm('worklog.view_all'), async (req, res) => {
  const q = parse(zPage.extend({ userId: z.coerce.number().int().optional(), from: zDate.optional(), to: zDate.optional(), review: z.string().optional() }), req.query);
  const where = { user: { isDemo: req.user.isDemo, ...(req.user.role === 'HR' ? { role: 'EMPLOYEE' } : {}) }, ...(q.userId ? { userId: q.userId } : {}), ...(q.review ? { reviewStatus: q.review } : {}), ...(q.from || q.to ? { workDate: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}) };
  const [total, rows] = await Promise.all([prisma.workLog.count({ where }), prisma.workLog.findMany({ where, orderBy: [{ workDate: 'desc' }, { id: 'desc' }], ...paginate(q), include: { user: { include: { profile: { select: { name: true, employeeCode: true } } } } } })]);
  res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map((w) => ({ ...out(w), employee: w.user.profile?.name, employeeCode: w.user.profile?.employeeCode, user: undefined })) });
});
r.post('/:id/review', staffOnly, requirePerm('worklog.view_all'), async (req, res) => {
  const b = parse(z.object({ status: z.enum(['APPROVED', 'NEEDS_CHANGES']), note: z.string().trim().max(500).optional() }), req.body);
  const w = await prisma.workLog.findFirst({ where: { id: Number(req.params.id), user: { isDemo: req.user.isDemo } } });
  if (!w) throw httpErr(404, 'Work log not found');
  const t = await resolveTarget(req, w.userId, 'worklog.view_all');
  await audited(req, { action: 'WORKLOG_REVIEWED', module: 'WORKLOG', target: { id: t.id }, previous: { reviewStatus: w.reviewStatus }, next: { id: w.id, reviewStatus: b.status }, reason: b.note || null },
    (tx) => tx.workLog.update({ where: { id: w.id }, data: { reviewStatus: b.status, reviewNote: b.note || null, reviewedById: req.user.id, reviewedAt: new Date() } }));
  res.json({ ok: true });
});
export default r;
