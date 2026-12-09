import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { cookieParser } from './lib/cookies.js';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { ZodError } from 'zod';
import { env } from './lib/env.js';
import { cleanBody } from './lib/http.js';
import { authenticate, originCheck, requestId } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import me from './routes/me.js';
import dashboard from './routes/dashboard.js';
import employees from './routes/employees.js';
import org from './routes/org.js';
import attendance from './routes/attendance.js';
import leaves from './routes/leaves.js';
import payroll from './routes/payroll.js';
import documents from './routes/documents.js';
import holidays from './routes/holidays.js';
import worklogs from './routes/worklogs.js';
import notifications from './routes/notifications.js';
import audit from './routes/audit.js';
import reports from './routes/reports.js';
import admin from './routes/admin.js';
import security from './routes/security.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.trustProxy) app.set('trust proxy', env.trustProxy); // needed behind nginx so req.ip (audit/security logs) is the real client IP
  app.use(requestId);
  app.use(helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:', 'blob:'], connectSrc: ["'self'"], frameSrc: ["'self'", 'blob:'], objectSrc: ["'none'"], frameAncestors: ["'self'"], baseUri: ["'self'"], formAction: ["'self'"] } },
    hsts: env.isProd ? { maxAge: 31536000, includeSubDomains: true } : false, crossOriginResourcePolicy: { policy: 'same-site' },
  }));
  app.use(cors({ origin: (o, cb) => cb(null, !o || env.clientOrigins.includes(o)), credentials: true }));
  app.use(cookieParser);
  app.use(express.json({ limit: '200kb' }));
  app.use((req, _res, next) => { if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) req.body = cleanBody(req.body); next(); });
  app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: env.isTest ? 100000 : 600, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests. Slow down.' } }));
  app.use('/api', originCheck);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes);
  const A = authenticate;
  app.use('/api/me', A, me);
  app.use('/api/dashboard', A, dashboard);
  app.use('/api/employees', A, employees);
  app.use('/api/org', A, org);
  app.use('/api/attendance', A, attendance);
  app.use('/api/leaves', A, leaves);
  app.use('/api/payroll', A, payroll);
  app.use('/api/documents', A, documents);
  app.use('/api/holidays', A, holidays);
  app.use('/api/worklogs', A, worklogs);
  app.use('/api/notifications', A, notifications);
  app.use('/api/audit', A, audit);
  app.use('/api/reports', A, reports);
  app.use('/api/admin', A, admin);
  app.use('/api/security', A, security);
  app.use('/api', (_req, res) => res.status(404).json({ message: 'Not found' }));

  // optional single-host deployment: Express also serves the built React app (same origin => no CORS/cookie problems)
  const dist = path.resolve('..', 'client', 'dist');
  if (process.env.SERVE_CLIENT === 'true' && fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((err, req, res, _next) => {
    if (err instanceof ZodError) return res.status(400).json({ message: err.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ` : '') + i.message).join('; ') });
    if (err.name === 'MulterError') return res.status(400).json({ message: err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 10 MB)' : err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON' });
    if (err.code === 'P2002') return res.status(409).json({ message: 'That record already exists' });
    const status = err.status && err.status < 600 ? err.status : 500;
    if (status === 500) console.error(`[${req.id}]`, err); // details only in the server log
    res.status(status).json({ message: status === 500 ? `Something went wrong on the server (ref ${req.id})` : err.message, ...(err.code && typeof err.code === 'string' && status < 500 ? { code: err.code } : {}), ...(err.twoFactorRequired ? { twoFactorRequired: true } : {}) });
  });
  return app;
}
