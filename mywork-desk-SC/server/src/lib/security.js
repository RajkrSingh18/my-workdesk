import prisma from './prisma.js';
import { J } from './jsonf.js';

/** Security events are kept separate from business audit history. Never throws. */
export async function logSecurity(eventType, { req, userId, email, severity = 'INFO', details } = {}) {
  try {
    await prisma.securityLog.create({ data: {
      eventType, severity, userId: userId ?? req?.user?.id ?? null, email: email ?? req?.user?.email ?? null,
      ip: req?.ip ?? null, userAgent: (req?.headers?.['user-agent'] || '').slice(0, 250) || null,
      details: details ? J.s(details).slice(0, 2000) : null, requestId: req?.id ?? null,
    } });
  } catch (e) { console.error('security log failed:', e.message); }
}
