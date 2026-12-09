import prisma from './prisma.js';
import { J } from './jsonf.js';

// Defaults. Statutory rates are PLACEHOLDERS and DISABLED – HR/Admin must configure them for their company & jurisdiction.
export const DEFAULT_SETTINGS = {
  company: { name: 'Your Company Pvt Ltd', address: '', phone: '', email: '', website: '', gstin: '', logoFile: null },
  payroll: {
    defaultMethod: 'FIXED_30',
    requireApproval: true,       // Draft -> HR Review -> Approval -> Finalized
    payDay: 5,
    statutory: {
      PF: { enabled: false, type: 'PERCENT', base: 'BASIC', rate: 12, cap: null, label: 'Provident Fund' },
      ESI: { enabled: false, type: 'PERCENT', base: 'GROSS', rate: 0.75, maxGross: 21000, label: 'ESI' },
      PT: { enabled: false, type: 'SLAB', base: 'GROSS', slabs: [{ upTo: 999999999, amount: 0 }], label: 'Professional Tax' },
    },
    lateDeduction: { enabled: false, graceCount: 3, type: 'DAYS', value: 0.5 },
    overtime: { enabled: false, multiplier: 1.5, minMinutes: 30 },
  },
  attendance: { defaultOfficeStart: '09:30', defaultOfficeEnd: '18:30', defaultLateThreshold: '09:45', defaultLateAllowance: 3 },
  security: { autoLockMinutes: 5 },
};

const merge = (d, o) => {
  if (o === undefined || o === null) return d;
  if (d && typeof d === 'object' && !Array.isArray(d)) { const out = { ...d }; for (const k of Object.keys(o)) out[k] = k in d ? merge(d[k], o[k]) : o[k]; return out; }
  return o;
};

export async function getSettings(db = prisma) {
  const rows = await db.companySetting.findMany();
  const stored = Object.fromEntries(rows.map((r) => [r.key, J.p(r.value, {})]));
  return Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, merge(DEFAULT_SETTINGS[k], stored[k])]));
}
export async function saveSettingSection(db, key, value, userId) {
  await db.companySetting.upsert({ where: { key }, update: { value: J.s(value), updatedBy: userId }, create: { key, value: J.s(value), updatedBy: userId } });
}
export { merge as mergeSettings };
