import { ALL_PERMISSIONS } from './permissions.js';
import { getSettings } from './settings.js';

export async function userPayload(u) {
  const s = await getSettings();
  return {
    id: u.id, email: u.email, role: u.role, name: u.name, employeeCode: u.employeeCode, isDemo: u.isDemo,
    permissions: u.role === 'SUPER_ADMIN' ? ALL_PERMISSIONS : u.role === 'HR' ? [...u.permissions] : [],
    mustChangePassword: u.mustChangePassword, twoFactorEnabled: u.twoFactorEnabled,
    autoLockMin: s.security.autoLockMinutes, companyName: s.company.name,
  };
}
