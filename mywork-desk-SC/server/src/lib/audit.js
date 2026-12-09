import crypto from 'node:crypto';
import prisma from './prisma.js';
import { secrets } from './env.js';
import { computeHash, GENESIS } from './auditChain.js';
import { J } from './jsonf.js';
import { TZ } from './dates.js';

const SECRET_KEY = /pass|token|secret|hash|otp|authorization|cookie/i;
/** Never let secrets reach the audit log */
export const redact = (v) => {
  if (v === undefined) return null;
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(redact);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEY.test(k) ? '[REDACTED]' : redact(x)]));
};

/**
 * Append one audit entry INSIDE the caller's transaction (tx).
 * Actor identity always comes from the authenticated session (req.user), never from request data.
 * The audit_head row lock serialises writers, so the hash chain has no gaps or forks.
 */
export async function writeAudit(tx, req, e) {
  const actor = req.user;
  if (!actor) throw new Error('Audit requires an authenticated actor');
  let target = e.target || {};
  if (target.id && !target.name) {
    const p = await tx.employeeProfile.findUnique({ where: { userId: target.id }, select: { name: true, employeeCode: true } });
    target = { id: target.id, name: p?.name ?? null, code: p?.employeeCode ?? null };
  }
  const head = await tx.auditHead.update({ where: { id: 1 }, data: { lastSeq: { increment: 1 } } });
  const entry = {
    seq: head.lastSeq, auditId: crypto.randomUUID(), action: e.action, module: e.module,
    targetId: target.id ?? null, targetCode: target.code ?? null, targetName: target.name ?? null,
    previous: e.previous === undefined ? null : J.s(redact(e.previous)), next: e.next === undefined ? null : J.s(redact(e.next)),
    actorId: actor.id, actorName: actor.name, actorRole: actor.role, occurredAt: new Date(), timezone: TZ,
    reason: e.reason ?? null, ip: req.ip ?? null, requestId: req.id ?? null, isDemo: !!actor.isDemo,
  };
  entry.prevHash = head.lastHash;
  entry.hash = computeHash(secrets.auditHmac, head.lastHash, entry);
  await tx.auditLog.create({ data: entry });
  await tx.auditHead.update({ where: { id: 1 }, data: { lastHash: entry.hash } });
  return entry;
}

/**
 * Run a business change and its audit entry(ies) in ONE database transaction:
 * if either fails, both roll back.  meta may be an object, an array, or a function(result) returning either.
 */
export function audited(req, meta, fn) {
  return prisma.$transaction(async (tx) => {
    const result = await fn(tx);
    const m = typeof meta === 'function' ? meta(result) : meta;
    for (const entry of Array.isArray(m) ? m : [m]) if (entry) await writeAudit(tx, req, entry);
    return result;
  }, { timeout: 30000, maxWait: 10000 });
}

export const ensureAuditHead = (client = prisma) =>
  client.auditHead.upsert({ where: { id: 1 }, update: {}, create: { id: 1, lastSeq: 0, lastHash: GENESIS } });

/** Shallow diff of two plain objects -> {previous, next} with only changed keys */
export const diff = (before, after, keys) => {
  const previous = {}, next = {};
  for (const k of keys || Object.keys(after)) {
    const a = before?.[k], b = after?.[k];
    if (b === undefined) continue;
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) { previous[k] = a ?? null; next[k] = b ?? null; }
  }
  return { previous, next, changed: Object.keys(next).length > 0 };
};
