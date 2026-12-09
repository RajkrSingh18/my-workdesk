import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zDate, zPage, paginate } from '../lib/http.js';
import { J } from '../lib/jsonf.js';
import { secrets } from '../lib/env.js';
import { verifyChain } from '../lib/auditChain.js';
import { sendTable, fmtParam } from '../lib/exporter.js';
import { fmtLongDate, fmtTimeOnly } from '../lib/dates.js';
import { hasPermission } from '../lib/permissions.js';
import { requirePerm, staffOnly } from '../middleware/auth.js';
import { audited } from '../lib/audit.js';
import { deny } from '../middleware/auth.js';

const r = Router();
r.use(staffOnly, requirePerm('audit.view'));
// Audit history is READ-ONLY through the API: there are intentionally no PUT/PATCH/DELETE routes here.

const HIDDEN_FOR_HR = ['ADMIN', 'SECURITY', 'BACKUP'];
const filters = (req) => {
  const q = parse(zPage.extend({ module: z.string().max(30).optional(), action: z.string().max(60).optional(), targetId: z.coerce.number().int().optional(), actorId: z.coerce.number().int().optional(), from: zDate.optional(), to: zDate.optional(), q: z.string().max(60).optional(), group: z.enum(['salary', 'attendance']).optional() }), req.query);
  const where = { isDemo: req.user.isDemo };
  if (req.user.role === 'HR') where.module = { notIn: HIDDEN_FOR_HR };
  if (q.group === 'salary') where.module = { in: ['SALARY', 'PAYROLL', 'PAYMENT', 'PAYSLIP'] };
  else if (q.group === 'attendance') where.module = 'ATTENDANCE';
  else if (q.module && !(req.user.role === 'HR' && HIDDEN_FOR_HR.includes(q.module))) where.module = q.module;
  if (q.action) where.action = q.action; if (q.targetId) where.targetId = q.targetId; if (q.actorId) where.actorId = q.actorId;
  if (q.from || q.to) where.occurredAt = { ...(q.from ? { gte: new Date(`${q.from}T00:00:00+05:30`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999+05:30`) } : {}) };
  if (q.q) where.OR = [{ targetName: { contains: q.q } }, { targetCode: { contains: q.q } }, { actorName: { contains: q.q } }, { action: { contains: q.q.toUpperCase().replace(/ /g, '_') } }];
  return { q, where };
};
const present = (a) => ({
  id: a.id, auditId: a.auditId, action: a.action, module: a.module, targetId: a.targetId, targetCode: a.targetCode, targetName: a.targetName,
  previous: J.p(a.previous), next: J.p(a.next), actorId: a.actorId, actorName: a.actorName, actorRole: a.actorRole,
  occurredAt: a.occurredAt, date: fmtLongDate(a.occurredAt), time: fmtTimeOnly(a.occurredAt), timezone: a.timezone, reason: a.reason, ip: a.ip, requestId: a.requestId, seq: a.seq,
});

r.get('/', async (req, res) => {
  const { q, where } = filters(req);
  const [total, rows] = await Promise.all([prisma.auditLog.count({ where }), prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, ...paginate(q) })]);
  res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map(present) });
});

r.get('/export', async (req, res) => {
  if (!hasPermission(req.user, 'reports.export')) deny(req, 'reports.export');
  const { where } = filters(req);
  const rows = await prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, take: 20000 });
  await audited(req, { action: 'AUDIT_EXPORTED', module: 'AUDIT', next: { rows: rows.length, format: req.query.format || 'csv' } }, async () => {});
  const flat = rows.map(present).map((a) => ({ audit: a.auditId, action: a.action.replace(/_/g, ' '), module: a.module, employee: a.targetName || '', code: a.targetCode || '', previous: a.previous == null ? '' : JSON.stringify(a.previous), next: a.next == null ? '' : JSON.stringify(a.next), by: a.actorName, role: a.actorRole, date: a.date, time: a.time, tz: a.timezone, reason: a.reason || '', ip: a.ip || '' }));
  await sendTable(res, fmtParam(req.query.format), { title: 'Audit report', subtitle: `Generated ${new Date().toISOString()}`, filename: 'audit-report', rows: flat, columns: [
    { key: 'audit', label: 'Audit ID', width: 26 }, { key: 'action', label: 'Action', width: 22 }, { key: 'module', label: 'Module', width: 12 }, { key: 'employee', label: 'Employee', width: 16 }, { key: 'code', label: 'Emp ID', width: 9 },
    { key: 'previous', label: 'Previous', width: 28 }, { key: 'next', label: 'New', width: 28 }, { key: 'by', label: 'Edited by', width: 16 }, { key: 'role', label: 'Role', width: 10 }, { key: 'date', label: 'Date', width: 14 }, { key: 'time', label: 'Time', width: 10 }, { key: 'tz', label: 'TZ', width: 11 }, { key: 'reason', label: 'Reason', width: 22 }] });
});

// integrity check of the whole hash chain (needs AUDIT_HMAC_KEY)
r.get('/verify', async (req, res) => {
  if (req.user.role !== 'SUPER_ADMIN') deny(req, 'SUPER_ADMIN');
  let after = 0; const all = [];
  for (;;) {
    const batch = await prisma.auditLog.findMany({ where: { seq: { gt: after } }, orderBy: { seq: 'asc' }, take: 2000 });
    if (!batch.length) break; all.push(...batch); after = batch.at(-1).seq;
  }
  const head = await prisma.auditHead.findUnique({ where: { id: 1 } });
  const result = verifyChain(secrets.auditHmac, all);
  if (result.ok && head && (head.lastSeq !== all.length || (all.length && head.lastHash !== all.at(-1).hash))) return res.json({ ok: false, reason: 'Entries were removed from the end of the log (head mismatch)', count: all.length });
  res.json(result);
});

r.get('/:auditId', async (req, res) => {
  const a = await prisma.auditLog.findFirst({ where: { auditId: String(req.params.auditId), isDemo: req.user.isDemo } });
  if (!a || (req.user.role === 'HR' && HIDDEN_FOR_HR.includes(a.module))) throw httpErr(404, 'Audit entry not found');
  res.json(present(a));
});
export default r;
