import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zDate } from '../lib/http.js';
import { toDate, toStr } from '../lib/dates.js';
import { audited } from '../lib/audit.js';
import { requirePerm, staffOnly } from '../middleware/auth.js';

const r = Router();
const schema = z.object({ name: z.string().trim().min(2).max(120), date: zDate, description: z.string().max(500).optional() });
const out = (h) => ({ id: h.id, name: h.name, description: h.description, date: toStr(h.date) });
const w = [staffOnly, requirePerm('holiday.manage')];

r.get('/', async (req, res) => res.json((await prisma.holiday.findMany({ where: { isDemo: req.user.isDemo }, orderBy: { date: 'asc' } })).map(out)));
r.post('/', ...w, async (req, res) => {
  const b = parse(schema, req.body);
  try { res.json(out(await audited(req, (h) => ({ action: 'HOLIDAY_CREATED', module: 'HOLIDAY', next: { id: h.id, ...b } }), (tx) => tx.holiday.create({ data: { userId: req.user.id, isDemo: req.user.isDemo, ...b, date: toDate(b.date) } })))); }
  catch (e) { if (e.code === 'P2002') throw httpErr(400, 'A holiday already exists on this date'); throw e; }
});
r.put('/:id', ...w, async (req, res) => {
  const b = parse(schema, req.body), id = Number(req.params.id);
  const cur = await prisma.holiday.findFirst({ where: { id, isDemo: req.user.isDemo } }); if (!cur) throw httpErr(404, 'Holiday not found');
  try { await audited(req, { action: 'HOLIDAY_UPDATED', module: 'HOLIDAY', previous: out(cur), next: b }, (tx) => tx.holiday.update({ where: { id }, data: { ...b, date: toDate(b.date) } })); }
  catch (e) { if (e.code === 'P2002') throw httpErr(400, 'A holiday already exists on this date'); throw e; }
  res.json({ ok: true });
});
r.delete('/:id', ...w, async (req, res) => {
  const id = Number(req.params.id), cur = await prisma.holiday.findFirst({ where: { id, isDemo: req.user.isDemo } });
  if (!cur) throw httpErr(404, 'Holiday not found');
  await audited(req, { action: 'HOLIDAY_DELETED', module: 'HOLIDAY', previous: out(cur) }, (tx) => tx.holiday.delete({ where: { id } }));
  res.json({ ok: true });
});
export default r;
