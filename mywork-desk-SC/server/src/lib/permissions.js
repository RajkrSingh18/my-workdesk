// Single source of truth for HR permissions. Super Admin implicitly has all of them.
export const PERMISSION_GROUPS = {
  Employees: {
    'employee.view': 'View employee profiles',
    'employee.create': 'Create employees',
    'employee.edit': 'Edit employee details',
    'employee.deactivate': 'Activate / deactivate employees, set exit date',
    'employee.view_sensitive': 'View bank & identity details',
    'department.manage': 'Manage departments, designations, shifts',
  },
  Attendance: {
    'attendance.view_all': 'View attendance of all employees',
    'attendance.create': 'Add attendance manually',
    'attendance.edit': 'Edit attendance & approve corrections',
  },
  Payroll: {
    'salary.view_all': 'View salary & payroll',
    'salary.edit': 'Edit salary structure, run payroll, adjustments',
    'salary.finalize': 'Approve & finalize payroll',
    'salary.payment_manage': 'Record salary payments',
    'payslip.generate': 'Generate / publish / download payslips',
  },
  Leave: {
    'leave.view_all': 'View all leave requests & balances',
    'leave.approve': 'Approve / reject leave, add leave on behalf',
    'leave.manage_policy': 'Manage leave types & quotas',
    'holiday.manage': 'Manage company holidays',
  },
  Other: {
    'documents.manage': 'Manage employee documents',
    'worklog.view_all': 'View & review employee work logs',
    'announcement.manage': 'Publish announcements',
    'reports.view': 'View reports',
    'reports.export': 'Export reports',
    'settings.manage': 'Manage company & payroll settings',
    'audit.view': 'View audit history',
    'backup.manage': 'Create / download backups (restore is Super Admin only)',
  },
};
export const ALL_PERMISSIONS = Object.values(PERMISSION_GROUPS).flatMap((g) => Object.keys(g));
export const isValidPermission = (p) => ALL_PERMISSIONS.includes(p);

export const ROLES = ['SUPER_ADMIN', 'HR', 'EMPLOYEE'];

/** user: { role, permissions:Set|Array } */
export const hasPermission = (user, perm) => {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN') return true;
  if (user.role !== 'HR') return false; // employees never hold HR permissions
  const set = user.permissions instanceof Set ? user.permissions : new Set(user.permissions || []);
  return set.has(perm);
};
export const hasAny = (user, perms) => perms.some((p) => hasPermission(user, p));
