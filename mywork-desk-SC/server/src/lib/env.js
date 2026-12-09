import 'dotenv/config';

const isProd = process.env.NODE_ENV === 'production';
const need = (k, min = 1) => {
  const v = process.env[k];
  if (!v || v.length < min) throw new Error(`Environment variable ${k} is missing or too short (min ${min} chars). See .env.example`);
  return v;
};

export const env = {
  isProd,
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT || 5000),
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : false,
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
  cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',
  accessMinutes: Number(process.env.ACCESS_TOKEN_MINUTES || 15),
  refreshDays: Number(process.env.REFRESH_TOKEN_DAYS || 7),
  maxFailedLogins: Number(process.env.MAX_FAILED_LOGINS || 5),
  lockoutMinutes: Number(process.env.LOCKOUT_MINUTES || 15),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || '',
  },
  appUrl: process.env.APP_URL || 'http://localhost:5173',
  clamscan: process.env.CLAMSCAN_PATH || '',
  backupRetentionDays: Number(process.env.BACKUP_RETENTION_DAYS || 30),
  backupCron: process.env.BACKUP_CRON || '0 2 * * *',
  mysqldump: process.env.MYSQLDUMP_PATH || 'mysqldump',
  mysqlBin: process.env.MYSQL_PATH || 'mysql',
};

// Secrets are validated lazily so unit tests that import pure helpers do not need a full .env
export const secrets = {
  get jwt() { return need('JWT_SECRET', 32); },
  get encryption() { return need('ENCRYPTION_KEY', 32); },   // encrypts 2FA secrets, bank details, backups
  get auditHmac() { return need('AUDIT_HMAC_KEY', 32); },     // tamper-evident audit chain
};

export const assertProductionConfig = () => {
  secrets.jwt; secrets.encryption; secrets.auditHmac;
  need('DATABASE_URL');
  if (isProd && !env.cookieSecure) throw new Error('COOKIE_SECURE must be true in production (serve the app over HTTPS)');
  if (isProd && env.clientOrigins.some((o) => o.includes('localhost'))) console.warn('[config] CLIENT_ORIGIN still contains localhost in production');
};
export const smtpConfigured = () => !!(env.smtp.host && env.smtp.from);
