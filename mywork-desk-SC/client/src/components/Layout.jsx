import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, Link, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Clock, Wallet, Plane, PartyPopper, FolderLock, ClipboardList, FileBarChart, Settings, LogOut, Eye, EyeOff, Menu, Users, Building2, Megaphone, ScrollText, Database, ShieldAlert, UserCog, Bell, Moon, Sun, UserRound, Inbox, Sliders } from 'lucide-react';
import { useAuth, usePrivacy, useTheme } from '../context.jsx';
import api from '../api.js';
import { can, canAny, fmtDateTime } from '../lib.js';

const EMPLOYEE_NAV = [
  ['/', 'Dashboard', LayoutDashboard, true], ['/attendance', 'My Attendance', Clock], ['/salary', 'My Salary', Wallet], ['/leaves', 'My Leaves', Plane],
  ['/holidays', 'Holidays', PartyPopper], ['/documents', 'My Documents', FolderLock], ['/worklog', 'My Work', ClipboardList], ['/reports', 'My Reports', FileBarChart], ['/profile', 'My Profile', UserRound], ['/settings', 'My Settings', Settings],
];
const STAFF_NAV = (u) => [
  ['Overview', [['/', 'Dashboard', LayoutDashboard, true]]],
  ['People', [
    ['/employees', 'Employees', Users, false, can(u, 'employee.view')], ['/organisation', 'Departments & Roles', Building2, false, canAny(u, ['department.manage', 'employee.view'])],
    ['/hr/change-requests', 'Change requests', Inbox, false, can(u, 'employee.edit')], ['/hr/documents', 'Documents', FolderLock, false, can(u, 'documents.manage')], ['/hr/worklogs', 'Work logs', ClipboardList, false, can(u, 'worklog.view_all')]]],
  ['Time & Leave', [['/hr/attendance', 'Attendance', Clock, false, can(u, 'attendance.view_all')], ['/hr/leaves', 'Leaves', Plane, false, can(u, 'leave.view_all')], ['/holidays', 'Holidays', PartyPopper]]],
  ['Payroll', [['/hr/payroll', 'Payroll & Payslips', Wallet, false, can(u, 'salary.view_all')]]],
  ['Insights', [['/hr/reports', 'Reports', FileBarChart, false, can(u, 'reports.view')], ['/audit', 'Audit history', ScrollText, false, can(u, 'audit.view')], ['/hr/announcements', 'Announcements', Megaphone, false, can(u, 'announcement.manage')]]],
  ['Administration', [
    ['/admin/hr', 'HR & Permissions', UserCog, false, u.role === 'SUPER_ADMIN'], ['/admin/settings', 'Company settings', Sliders, false, can(u, 'settings.manage') && !u.isDemo],
    ['/admin/backups', 'Backups', Database, false, can(u, 'backup.manage') && !u.isDemo], ['/admin/security', 'Security', ShieldAlert, false, u.role === 'SUPER_ADMIN' && !u.isDemo]]],
  ['Account', [['/settings', 'My account', Settings]]],
];
const ROLE_LABEL = { SUPER_ADMIN: 'Super Admin', HR: 'HR', EMPLOYEE: 'Employee' };

function Bell_() {
  const [open, setOpen] = useState(false); const [count, setCount] = useState(0); const [items, setItems] = useState([]); const ref = useRef();
  const nav = useNavigate();
  const poll = () => api.get('/notifications/unread-count').then((r) => setCount(r.data.unread)).catch(() => {});
  useEffect(() => { poll(); const t = setInterval(poll, 60000); return () => clearInterval(t); }, []);
  useEffect(() => { const f = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }; document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f); }, []);
  const toggle = async () => { if (!open) { const r = await api.get('/notifications', { params: { pageSize: 8 } }); setItems(r.data.items); setCount(r.data.unread); } setOpen((o) => !o); };
  const click = async (n) => { await api.post(`/notifications/${n.id}/read`); setOpen(false); poll(); if (n.link) nav(n.link); };
  const readAll = async () => { await api.post('/notifications/read-all'); setItems((i) => i.map((x) => ({ ...x, readAt: new Date() }))); setCount(0); };
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost relative !px-2.5" aria-label={`Notifications${count ? `, ${count} unread` : ''}`} onClick={toggle}><Bell size={16} />{count > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{count > 99 ? '99+' : count}</span>}</button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-800">
          <div className="flex items-center justify-between px-2 py-1"><span className="text-sm font-bold">Notifications</span><button className="text-xs font-semibold text-navy-600 dark:text-navy-200" onClick={readAll}>Mark all read</button></div>
          <div className="max-h-80 overflow-y-auto">
            {items.length === 0 && <div className="p-4 text-center text-sm text-slate-500">You are all caught up.</div>}
            {items.map((n) => <button key={n.id} onClick={() => click(n)} className={`block w-full rounded-xl px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-700 ${n.readAt ? 'opacity-60' : ''}`}><div className="text-sm font-semibold">{n.title}</div>{n.body && <div className="text-xs text-slate-500">{n.body}</div>}<div className="mt-0.5 text-[11px] text-slate-400">{fmtDateTime(n.createdAt)}</div></button>)}
          </div>
          <Link to="/notifications" onClick={() => setOpen(false)} className="block border-t border-slate-100 px-3 pt-2 text-center text-xs font-semibold text-navy-600 dark:border-slate-700 dark:text-navy-200">View all</Link>
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const { user, logout } = useAuth(); const { hide, toggle } = usePrivacy(); const { dark, toggle: toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const groups = user.role === 'EMPLOYEE' ? [[null, EMPLOYEE_NAV]] : STAFF_NAV(user);
  const itemCls = ({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition ${isActive ? 'bg-white text-navy-800' : 'hover:bg-navy-700 hover:text-white'}`;
  return (
    <div className="min-h-screen lg:flex">
      <aside aria-label="Main navigation" className={`fixed inset-y-0 left-0 z-40 w-64 overflow-y-auto bg-navy-800 p-4 text-navy-100 transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="mb-6 flex items-center gap-3 px-2 pt-2">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-white text-lg font-extrabold text-navy-800">M</div>
          <div><div className="font-extrabold leading-tight text-white">MyWork Desk</div><div className="max-w-40 truncate text-xs text-navy-300">{user.companyName}</div></div>
        </div>
        <nav>
          {groups.map(([title, items]) => {
            const vis = items.filter((i) => i[4] === undefined || i[4]);
            if (!vis.length) return null;
            return (<div key={title || 'main'} className="mb-3">{title && <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-navy-300">{title}</div>}
              <div className="space-y-0.5">{vis.map(([to, label, Icon, end]) => <NavLink key={to} to={to} end={!!end} onClick={() => setOpen(false)} className={itemCls}><Icon size={17} />{label}</NavLink>)}</div></div>);
          })}
        </nav>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="min-w-0 flex-1">
        {user.isDemo && <div className="bg-amber-400 px-4 py-1.5 text-center text-xs font-extrabold text-navy-900" role="note">DEMO MODE – fake data only. Nothing here touches real employee records.</div>}
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur dark:border-slate-700 dark:bg-slate-900/90 lg:px-8">
          <button className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-700 lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={20} /></button>
          <div className="hidden text-sm sm:block"><span className="font-bold text-navy-900 dark:text-white">{user.name}</span> <span className="ml-1 rounded-full bg-navy-50 px-2 py-0.5 text-xs font-semibold text-navy-600 dark:bg-navy-700 dark:text-navy-100">{ROLE_LABEL[user.role]}</span></div>
          <div className="ml-auto flex items-center gap-2">
            <button className="btn-ghost !px-2.5" onClick={toggleTheme} aria-label="Toggle dark mode" title="Light / dark theme">{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
            <button className="btn-ghost" onClick={toggle} title="Hide or show all amounts">{hide ? <EyeOff size={16} /> : <Eye size={16} />}<span className="hidden md:inline">{hide ? 'Show amounts' : 'Hide amounts'}</span></button>
            <Bell_ />
            <button className="btn-primary" onClick={logout}><LogOut size={16} /><span className="hidden sm:inline">Logout</span></button>
          </div>
        </header>
        <main className="mx-auto max-w-7xl p-4 lg:p-8"><Outlet /></main>
      </div>
    </div>
  );
}
