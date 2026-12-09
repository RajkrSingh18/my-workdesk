import { Router } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse } from '../lib/http.js';
import { audited } from '../lib/audit.js';
import { requirePerm, requireAnyPerm, staffOnly } from '../middleware/auth.js';

const r = Router();
const dup = (e) => { if (e.code === 'P2002') throw httpErr(400, 'That name already exists'); throw e; };

// readable by every logged-in user (needed for dropdowns); writable only with department.manage
r.get('/departments', async (_req, res) => {
  const rows = await prisma.department.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { profiles: true } } } });
  res.json(rows.map((d) => ({ id: d.id, name: d.name, code: d.code, isActive: d.isActive, employees: d._count.profiles })));
});
r.get('/designations', async (_req, res) => res.json(await prisma.designation.findMany({ orderBy: { name: 'asc' }, include: { department: { select: { name: true } } } })));
r.get('/shifts', async (_req, res) => res.json(await prisma.shift.findMany({ orderBy: { name: 'asc' } })));

const w = [staffOnly, requirePerm('department.manage')];
const dept = z.object({ name: z.string().trim().min(2).max(100), code: z.string().trim().max(20).optional(), isActive: z.boolean().optional() });
r.post('/departments', ...w, async (req, res) => {
  const b = parse(dept, req.body);
  res.json(await audited(req, (d) => ({ action: 'DEPARTMENT_CREATED', module: 'ORGANISATION', next: { id: d.id, ...b } }), (tx) => tx.department.create({ data: b }).catch(dup)));
});
r.put('/departments/:id', ...w, async (req, res) => {
  const b = parse(dept, req.body), id = Number(req.params.id);
  const cur = await prisma.department.findUnique({ where: { id } }); if (!cur) throw httpErr(404, 'Department not found');
  res.json(await audited(req, { action: 'DEPARTMENT_UPDATED', module: 'ORGANISATION', previous: { name: cur.name, code: cur.code, isActive: cur.isActive }, next: b }, (tx) => tx.department.update({ where: { id }, data: b }).catch(dup)));
});

const desg = z.object({ name: z.string().trim().min(2).max(100), departmentId: z.number().int().nullable().optional(), isActive: z.boolean().optional() });
r.post('/designations', ...w, async (req, res) => {
  const b = parse(desg, req.body);
  res.json(await audited(req, (d) => ({ action: 'DESIGNATION_CREATED', module: 'ORGANISATION', next: { id: d.id, ...b } }), (tx) => tx.designation.create({ data: b }).catch(dup)));
});
r.put('/designations/:id', ...w, async (req, res) => {
  const b = parse(desg, req.body), id = Number(req.params.id);
  const cur = await prisma.designation.findUnique({ where: { id } }); if (!cur) throw httpErr(404, 'Designation not found');
  res.json(await audited(req, { action: 'DESIGNATION_UPDATED', module: 'ORGANISATION', previous: { name: cur.name, departmentId: cur.departmentId, isActive: cur.isActive }, next: b }, (tx) => tx.designation.update({ where: { id }, data: b }).catch(dup)));
});

const shift = z.object({ name: z.string().trim().min(2).max(60), officeStart: z.string().regex(/^\d\d:\d\d$/), officeEnd: z.string().regex(/^\d\d:\d\d$/), lateThreshold: z.string().regex(/^\d\d:\d\d$/), isActive: z.boolean().optional() });
r.post('/shifts', ...w, async (req, res) => {
  const b = parse(shift, req.body);
  res.json(await audited(req, (d) => ({ action: 'SHIFT_CREATED', module: 'ORGANISATION', next: { id: d.id, ...b } }), (tx) => tx.shift.create({ data: b }).catch(dup)));
});
r.put('/shifts/:id', ...w, async (req, res) => {
  const b = parse(shift, req.body), id = Number(req.params.id);
  const cur = await prisma.shift.findUnique({ where: { id } }); if (!cur) throw httpErr(404, 'Shift not found');
  res.json(await audited(req, { action: 'SHIFT_UPDATED', module: 'ORGANISATION', previous: cur, next: b }, (tx) => tx.shift.update({ where: { id }, data: b }).catch(dup)));
});

// department-wise employee statistics
r.get('/departments/stats', staffOnly, requireAnyPerm('employee.view', 'reports.view'), async (req, res) => {
  const rows = await prisma.employeeProfile.groupBy({ by: ['departmentId'], where: { user: { isDemo: req.user.isDemo, deletedAt: null, role: 'EMPLOYEE' } }, _count: { _all: true } });
  const act = await prisma.employeeProfile.groupBy({ by: ['departmentId'], where: { user: { isDemo: req.user.isDemo, deletedAt: null, role: 'EMPLOYEE', isActive: true } }, _count: { _all: true } });
  const names = new Map((await prisma.department.findMany()).map((d) => [d.id, d.name]));
  res.json(rows.map((x) => ({ departmentId: x.departmentId, department: names.get(x.departmentId) || 'Unassigned', total: x._count._all, active: act.find((a) => a.departmentId === x.departmentId)?._count._all || 0 })));
});

export default r;
