import 'dotenv/config';
import prisma from '../src/lib/prisma.js';
import { resetDemo } from '../src/lib/demo.js';
await resetDemo();
console.log('Demo workspace rebuilt (fake data, isolated with is_demo = true). Set ENABLE_DEMO=true to expose it on the login page.');
await prisma.$disconnect();
