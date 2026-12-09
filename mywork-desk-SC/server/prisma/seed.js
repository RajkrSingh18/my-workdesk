// Reference data only (leave types, salary components, shift, audit chain head). NO users, NO passwords.
import 'dotenv/config';
import prisma from '../src/lib/prisma.js';
import { seedBaseData } from '../src/lib/baseData.js';

await seedBaseData();
console.log('Reference data ready. Create your first Super Admin with: npm run create-admin');
await prisma.$disconnect();
