// Pure helpers for the tamper-evident audit chain (no DB access, easy to test).
import crypto from 'node:crypto';

export const GENESIS = 'GENESIS';

// Canonical, order-stable serialisation of the fields that are protected by the hash
export const canonical = (e) => JSON.stringify([
  e.seq, e.auditId, e.action, e.module, e.targetId ?? null, e.targetCode ?? null, e.targetName ?? null,
  e.previous ?? null, e.next ?? null, e.actorId ?? null, e.actorName, e.actorRole,
  new Date(e.occurredAt).toISOString(), e.timezone, e.reason ?? null, e.ip ?? null, e.requestId ?? null, !!e.isDemo,
]);

export const computeHash = (key, prevHash, entry) =>
  crypto.createHmac('sha256', key).update(prevHash).update('|').update(canonical(entry)).digest('hex');

/** Verify an ordered (by seq) list of entries. Returns { ok, brokenAt?, reason? } */
export const verifyChain = (key, entries) => {
  let prev = GENESIS, seq = 0;
  for (const e of entries) {
    seq += 1;
    if (e.seq !== seq) return { ok: false, brokenAt: e.seq, reason: 'Missing or reordered entry (sequence gap)' };
    if (e.prevHash !== prev) return { ok: false, brokenAt: e.seq, reason: 'Previous-hash mismatch' };
    if (computeHash(key, prev, e) !== e.hash) return { ok: false, brokenAt: e.seq, reason: 'Entry content was modified' };
    prev = e.hash;
  }
  return { ok: true, count: entries.length };
};
