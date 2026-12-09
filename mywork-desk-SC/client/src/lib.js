export const STATUS = {
  PRESENT: { label: 'Present', bg: 'bg-emerald-100 dark:bg-emerald-900/40', text: 'text-emerald-800 dark:text-emerald-200', hex: '#10B981' },
  ABSENT: { label: 'Absent', bg: 'bg-red-100 dark:bg-red-900/40', text: 'text-red-800 dark:text-red-200', hex: '#EF4444' },
  HALF_DAY: { label: 'Half day', bg: 'bg-orange-100 dark:bg-orange-900/40', text: 'text-orange-800 dark:text-orange-200', hex: '#F97316' },
  LATE: { label: 'Late', bg: 'bg-yellow-100 dark:bg-yellow-900/40', text: 'text-yellow-800 dark:text-yellow-200', hex: '#EAB308' },
  PAID_LEAVE: { label: 'Paid leave', bg: 'bg-blue-100 dark:bg-blue-900/40', text: 'text-blue-800 dark:text-blue-200', hex: '#3B82F6' },
  UNPAID_LEAVE: { label: 'Unpaid leave', bg: 'bg-sky-100 dark:bg-sky-900/40', text: 'text-sky-800 dark:text-sky-200', hex: '#0EA5E9' },
  WEEKLY_OFF: { label: 'Weekly off', bg: 'bg-slate-200 dark:bg-slate-700', text: 'text-slate-700 dark:text-slate-200', hex: '#94A3B8' },
  HOLIDAY: { label: 'Holiday', bg: 'bg-purple-100 dark:bg-purple-900/40', text: 'text-purple-800 dark:text-purple-200', hex: '#A855F7' },
  NOT_EMPLOYED: { label: 'Not employed', bg: 'bg-slate-100 dark:bg-slate-800', text: 'text-slate-500', hex: '#CBD5E1' },
  NOT_MARKED: { label: 'Not marked', bg: 'bg-slate-100 dark:bg-slate-800', text: 'text-slate-500', hex: '#CBD5E1' },
};
export const STATUS_KEYS = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LATE', 'PAID_LEAVE', 'UNPAID_LEAVE', 'WEEKLY_OFF', 'HOLIDAY'];
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '-');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '-');
export const timeInput = (d) => (d ? new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
export const fmtDate = (s) => (s ? new Date(String(s).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const curMonth = () => today().slice(0, 7);
export const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
export const monthLabel = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const can = (user, perm) => !!user && (user.role === 'SUPER_ADMIN' || (user.role === 'HR' && user.permissions?.includes(perm)));
export const canAny = (user, perms) => perms.some((p) => can(user, p));
export const label = (s) => String(s || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export const RUN_FLOW = ['DRAFT', 'HR_REVIEW', 'APPROVED', 'FINALIZED', 'PAYMENT_RECORDED', 'PUBLISHED'];
