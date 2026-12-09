import fs from 'node:fs';
import path from 'node:path';
import prisma from './prisma.js';
import { getSettings } from './settings.js';
import { itemView, paidFor } from './payrollService.js';
import { toStr } from './dates.js';

export const BRANDING_DIR = path.resolve('storage', 'branding');
export const payslipNoFor = (month, code, version) => `PS-${month.replace('-', '')}-${(code || 'EMP').replace(/[^A-Z0-9]/gi, '')}${version > 1 ? `-R${version}` : ''}`;

/** Everything the PDF needs, built only from the stored snapshot (never from live attendance). */
export async function buildPayslipData(item, { payslip, preview = false } = {}) {
  const [settings, user, paid, lastPay] = await Promise.all([
    getSettings(),
    prisma.user.findUnique({ where: { id: item.userId }, include: { profile: { include: { department: true, designation: true } } } }),
    paidFor(item.userId, item.month),
    prisma.salaryPayment.findFirst({ where: { userId: item.userId, month: item.month }, orderBy: [{ paidOn: 'desc' }, { id: 'desc' }] }),
  ]);
  const p = user.profile, it = itemView(item);
  const logo = settings.company.logoFile ? path.join(BRANDING_DIR, settings.company.logoFile) : null;
  return {
    preview, company: settings.company, logoPath: logo && fs.existsSync(logo) ? logo : null,
    employee: { name: p.name, employeeCode: p.employeeCode, department: p.department?.name, designation: p.designation?.name, joinDate: p.joinDate ? toStr(p.joinDate) : null, employmentType: p.employmentType },
    item: { month: it.month, gross: it.gross, totalDeductions: it.totalDeductions, net: it.net, snapshot: it.snapshot },
    payslip: payslip ? { payslipNo: payslip.payslipNo, version: payslip.version } : { payslipNo: payslipNoFor(it.month, p.employeeCode, it.version) + '-DRAFT', version: it.version },
    payment: { status: paid >= it.net && it.net > 0 ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'PENDING', mode: lastPay?.mode || null, paidOn: lastPay ? toStr(lastPay.paidOn) : null, paid },
  };
}
