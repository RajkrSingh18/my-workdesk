import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { httpErr, parse, zDate } from '../lib/http.js';
import { toDate, toStr, todayStr } from '../lib/dates.js';
import { audited } from '../lib/audit.js';
import { hasPermission } from '../lib/permissions.js';
import { mimeAllowed, contentMatches, safeFileName } from '../lib/files.js';
import { docPath, saveDocBuffer, scanFile } from '../lib/storage.js';
import { notify, usersWithPermission } from '../lib/notify.js';
import { logSecurity } from '../lib/security.js';
import { requirePerm, resolveTarget, staffOnly, deny } from '../middleware/auth.js';

const r = Router();
export const CATEGORIES = ['Resume', 'ID Proof', 'Address Proof', 'Education', 'Offer Letter', 'Appointment Letter', 'Experience Letter', 'Salary Slip', 'Resignation Document', 'Other'];
const EMPLOYEE_CATEGORIES = ['Resume', 'ID Proof', 'Address Proof', 'Education', 'Other'];
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const ymd = (d) => (d ? toStr(d) : null);
const view = (d) => ({ id: d.id, userId: d.userId, category: d.category, title: d.title, description: d.description, originalName: d.originalName, mimeType: d.mimeType, size: d.size, uploadedAt: d.uploadedAt, uploadedById: d.uploadedById, hrOnly: d.hrOnly, expiryDate: ymd(d.expiryDate), scanStatus: d.scanStatus, updateRequest: d.updateRequest });

async function validateFile(file) {
  if (!file) throw httpErr(400, 'Choose a file to upload');
  const name = safeFileName(file.originalname);
  if (!mimeAllowed(name, file.mimetype)) throw httpErr(400, 'Only PDF, JPG, PNG, DOC, DOCX and XLSX files are allowed');
  if (!contentMatches(name, file.buffer)) throw httpErr(400, 'The file content does not match its extension');
  return name;
}
/** The one authorisation function for every document operation. */
async function authorize(req, id, { write = false } = {}) {
  const d = await prisma.document.findFirst({ where: { id: Number(id), deletedAt: null, user: { isDemo: req.user.isDemo } } });
  if (!d) throw httpErr(404, 'Document not found');
  if (req.user.role === 'EMPLOYEE') {
    if (d.userId !== req.user.id) { await logSecurity('IDOR_ATTEMPT', { req, severity: 'WARN', details: { documentId: d.id } }); throw httpErr(403, 'You can only access your own documents'); }
    if (d.hrOnly) throw httpErr(404, 'Document not found');
    if (write && d.uploadedById !== req.user.id) throw httpErr(403, 'Only HR can change this document. Use "Request update".');
  } else { if (!hasPermission(req.user, 'documents.manage')) deny(req, 'documents.manage'); await resolveTarget(req, d.userId, 'documents.manage'); }
  return d;
}

r.get('/categories', (req, res) => res.json(req.user.role === 'EMPLOYEE' ? EMPLOYEE_CATEGORIES : CATEGORIES));

r.get('/', async (req, res) => {
  let userId = req.user.id;
  if (req.user.role !== 'EMPLOYEE') { userId = Number(req.query.userId); const t = await resolveTarget(req, userId, 'documents.manage'); userId = t.id; }
  const rows = await prisma.document.findMany({ where: { userId, deletedAt: null, ...(req.user.role === 'EMPLOYEE' ? { hrOnly: false } : {}) }, orderBy: { uploadedAt: 'desc' } });
  res.json(rows.map(view));
});

r.post('/', upload.single('file'), async (req, res) => {
  const name = await validateFile(req.file);
  const b = parse(z.object({ category: z.string(), title: z.string().trim().min(2).max(150), description: z.string().max(500).optional(), expiryDate: zDate.optional().or(z.literal('')), userId: z.coerce.number().int().optional(), hrOnly: z.enum(['true', 'false']).optional() }), req.body);
  let ownerId = req.user.id, hrOnly = false, allowed = EMPLOYEE_CATEGORIES;
  if (req.user.role !== 'EMPLOYEE') { const t = await resolveTarget(req, b.userId, 'documents.manage'); ownerId = t.id; hrOnly = b.hrOnly === 'true'; allowed = CATEGORIES; }
  if (!allowed.includes(b.category)) throw httpErr(400, 'This category is not allowed');
  const stored = saveDocBuffer(ownerId, name, req.file.buffer);
  const scan = await scanFile(docPath(ownerId, stored));
  if (scan === 'INFECTED') { fs.rmSync(docPath(ownerId, stored), { force: true }); await logSecurity('MALWARE_DETECTED', { req, severity: 'HIGH', details: { file: name } }); throw httpErr(400, 'The file was rejected by the virus scanner'); }
  try {
    const d = await audited(req, (x) => ({ action: 'DOCUMENT_UPLOADED', module: 'DOCUMENT', target: { id: ownerId }, next: { id: x.id, category: b.category, title: b.title, file: name, size: req.file.size, hrOnly } }),
      (tx) => tx.document.create({ data: { userId: ownerId, category: b.category, title: b.title, description: b.description || null, originalName: name, storedName: stored, mimeType: req.file.mimetype, size: req.file.size, uploadedById: req.user.id, hrOnly, expiryDate: b.expiryDate ? toDate(b.expiryDate) : null, scanStatus: scan } }));
    if (req.user.role !== 'EMPLOYEE' && !hrOnly) await notify(ownerId, { type: 'DOCUMENT', title: 'New document added', body: b.title, link: '/documents' });
    res.status(201).json(view(d));
  } catch (e) { fs.rmSync(docPath(ownerId, stored), { force: true }); throw e; }
});

r.get('/expiring', staffOnly, requirePerm('documents.manage'), async (req, res) => {
  const until = new Date(Date.now() + 30 * 86400000);
  const rows = await prisma.document.findMany({ where: { deletedAt: null, expiryDate: { not: null, lte: until }, user: { isDemo: req.user.isDemo } }, orderBy: { expiryDate: 'asc' }, include: { user: { include: { profile: { select: { name: true, employeeCode: true } } } } } });
  res.json(rows.map((d) => ({ ...view(d), employee: d.user.profile?.name, employeeCode: d.user.profile?.employeeCode, expired: ymd(d.expiryDate) < todayStr() })));
});

r.get('/:id/download', async (req, res) => {
  const d = await authorize(req, req.params.id);
  if (req.user.role !== 'EMPLOYEE') await audited(req, { action: 'DOCUMENT_DOWNLOADED', module: 'DOCUMENT', target: { id: d.userId }, next: { id: d.id, title: d.title } }, async () => {});
  const file = docPath(d.userId, d.storedName);
  if (!fs.existsSync(file)) throw httpErr(404, 'File is missing on the server');
  res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(file, d.originalName);
});

r.get('/:id/versions', async (req, res) => {
  const d = await authorize(req, req.params.id);
  res.json((await prisma.documentVersion.findMany({ where: { documentId: d.id }, orderBy: { id: 'desc' } })).map((v) => ({ id: v.id, originalName: v.originalName, size: v.size, uploadedAt: v.uploadedAt, replacedAt: v.replacedAt })));
});

r.post('/:id/replace', upload.single('file'), async (req, res) => {
  const d = await authorize(req, req.params.id, { write: true });
  const name = await validateFile(req.file);
  const stored = saveDocBuffer(d.userId, name, req.file.buffer);
  const scan = await scanFile(docPath(d.userId, stored));
  if (scan === 'INFECTED') { fs.rmSync(docPath(d.userId, stored), { force: true }); throw httpErr(400, 'The file was rejected by the virus scanner'); }
  await audited(req, { action: 'DOCUMENT_REPLACED', module: 'DOCUMENT', target: { id: d.userId }, previous: { id: d.id, file: d.originalName, size: d.size }, next: { id: d.id, file: name, size: req.file.size } }, async (tx) => {
    await tx.documentVersion.create({ data: { documentId: d.id, originalName: d.originalName, storedName: d.storedName, mimeType: d.mimeType, size: d.size, uploadedById: d.uploadedById, uploadedAt: d.uploadedAt, replacedById: req.user.id } });
    await tx.document.update({ where: { id: d.id }, data: { originalName: name, storedName: stored, mimeType: req.file.mimetype, size: req.file.size, uploadedById: req.user.id, uploadedAt: new Date(), scanStatus: scan, updateRequest: null } });
  });
  res.json({ ok: true });
});

r.post('/:id/request-update', async (req, res) => {
  const { note } = parse(z.object({ note: z.string().trim().min(3).max(500) }), req.body);
  const d = await authorize(req, req.params.id);
  if (req.user.role !== 'EMPLOYEE') throw httpErr(400, 'Only employees can request updates');
  await audited(req, { action: 'DOCUMENT_UPDATE_REQUESTED', module: 'DOCUMENT', target: { id: d.userId }, next: { id: d.id, title: d.title }, reason: note }, (tx) => tx.document.update({ where: { id: d.id }, data: { updateRequest: note } }));
  await notify(await usersWithPermission('documents.manage', req.user.isDemo), { type: 'DOCUMENT', title: 'Document update requested', body: `${req.user.name}: ${d.title}`, link: '/hr/documents' });
  res.json({ ok: true });
});

r.put('/:id', staffOnly, async (req, res) => {
  const d = await authorize(req, req.params.id, { write: true });
  const b = parse(z.object({ title: z.string().trim().min(2).max(150), description: z.string().max(500).optional(), category: z.enum(CATEGORIES), expiryDate: zDate.nullable().optional(), hrOnly: z.boolean().optional() }), req.body);
  await audited(req, { action: 'DOCUMENT_UPDATED', module: 'DOCUMENT', target: { id: d.userId }, previous: { title: d.title, category: d.category, expiryDate: ymd(d.expiryDate), hrOnly: d.hrOnly }, next: b },
    (tx) => tx.document.update({ where: { id: d.id }, data: { title: b.title, description: b.description || null, category: b.category, expiryDate: b.expiryDate ? toDate(b.expiryDate) : null, ...(b.hrOnly !== undefined ? { hrOnly: b.hrOnly } : {}) } }));
  res.json({ ok: true });
});

// soft delete: the file stays on disk (recoverable); the record disappears from lists
r.delete('/:id', async (req, res) => {
  const d = await authorize(req, req.params.id, { write: true });
  await audited(req, { action: 'DOCUMENT_DELETED', module: 'DOCUMENT', target: { id: d.userId }, previous: { id: d.id, title: d.title, category: d.category, file: d.originalName } }, (tx) => tx.document.update({ where: { id: d.id }, data: { deletedAt: new Date() } }));
  res.json({ ok: true });
});
export default r;
