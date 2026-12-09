import prisma from './prisma.js';
import { ensureAuditHead } from './audit.js';

export const DEFAULT_LEAVE_TYPES = [
  { name: 'Casual Leave', isPaid: true, annualQuota: 12, carryForward: 0, allowHalfDay: true },
  { name: 'Sick Leave', isPaid: true, annualQuota: 8, carryForward: 0, allowHalfDay: true },
  { name: 'Earned Leave', isPaid: true, annualQuota: 15, carryForward: 15, allowHalfDay: true },
  { name: 'Paid Leave', isPaid: true, annualQuota: 0, carryForward: 0, allowHalfDay: true },
  { name: 'Unpaid Leave', isPaid: false, annualQuota: 0, carryForward: 0, allowHalfDay: true },
];
export const DEFAULT_COMPONENTS = [
  ['BASIC', 'Basic Salary', 'EARNING'], ['HRA', 'House Rent Allowance', 'EARNING'], ['DA', 'Dearness Allowance', 'EARNING'], ['CONVEYANCE', 'Conveyance Allowance', 'EARNING'],
  ['SPECIAL', 'Special Allowance', 'EARNING'], ['MEDICAL', 'Medical Allowance', 'EARNING'], ['BONUS', 'Bonus', 'EARNING'], ['INCENTIVE', 'Incentives', 'EARNING'], ['OTHER_EARN', 'Other Earnings', 'EARNING'],
  ['PF', 'Provident Fund', 'DEDUCTION'], ['ESI', 'ESI', 'DEDUCTION'], ['PT', 'Professional Tax', 'DEDUCTION'], ['TDS', 'TDS', 'DEDUCTION'], ['ADVANCE', 'Advance Salary Recovery', 'DEDUCTION'], ['OTHER_DED', 'Other Deductions', 'DEDUCTION'],
];
export const DEFAULT_SHIFTS = [{ name: 'General (09:30-18:30)', officeStart: '09:30', officeEnd: '18:30', lateThreshold: '09:45' }];

/** Idempotent reference data. Creates NO users and NO passwords. */
export async function seedBaseData(db = prisma) {
  await ensureAuditHead(db);
  for (const t of DEFAULT_LEAVE_TYPES) await db.leaveType.upsert({ where: { name: t.name }, update: {}, create: t });
  for (const [i, [code, name, type]] of DEFAULT_COMPONENTS.entries()) await db.salaryComponent.upsert({ where: { code }, update: {}, create: { code, name, type, sortOrder: i } });
  for (const s of DEFAULT_SHIFTS) await db.shift.upsert({ where: { name: s.name }, update: {}, create: s });
}
