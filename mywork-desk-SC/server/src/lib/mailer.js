import { env, smtpConfigured } from './env.js';

let transporter;
/** Sends mail only if SMTP is configured. Returns { sent:boolean, reason? } – never pretends. */
export async function sendMail({ to, subject, text }) {
  if (!smtpConfigured()) return { sent: false, reason: 'SMTP not configured' };
  try {
    if (!transporter) {
      const nodemailer = (await import('nodemailer')).default;
      transporter = nodemailer.createTransport({ host: env.smtp.host, port: env.smtp.port, secure: env.smtp.port === 465, auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined });
    }
    await transporter.sendMail({ from: env.smtp.from, to, subject, text });
    return { sent: true };
  } catch (e) { return { sent: false, reason: e.message }; }
}
