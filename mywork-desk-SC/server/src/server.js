import { assertProductionConfig, env } from './lib/env.js';
import { createApp } from './app.js';
import { startJobs } from './lib/jobs.js';
import { ensureAuditHead } from './lib/audit.js';
import prisma from './lib/prisma.js';

assertProductionConfig();
await ensureAuditHead();
const app = createApp();
const server = app.listen(env.port, () => console.log(`MyWork Desk API running on port ${env.port} (${env.isProd ? 'production' : 'development'})`));
startJobs();
const stop = async () => { server.close(); await prisma.$disconnect(); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
