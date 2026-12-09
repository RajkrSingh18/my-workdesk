import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Users, UserCheck, UserX, Plane, Clock, Wallet, AlertCircle, Timer, FileWarning, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context.jsx';
import { useFetch } from '../hooks.js';
import { Card, Loading, Alert, StatCard, Money, Badge, StatePill } from '../components/ui.jsx';
import { fmtTime, monthLabel } from '../lib.js';

function Announcements({ items }) {
  if (!items?.length) return null;
  return (<Card className="mb-6 p-4"><h2 className="mb-2 text-sm font-bold">Announcements</h2><div className="space-y-2">{items.map((a) => <div key={a.id} className="rounded-xl bg-navy-50 p-3 dark:bg-slate-700"><div className="text-sm font-bold text-navy-800 dark:text-white">{a.title}</div><div className="text-sm text-slate-600 dark:text-slate-300">{a.body}</div></div>)}</div></Card>);
}

function EmployeeHome({ d, user }) {
  const t = d.today, m = d.thisMonth;
  return (<>
    <div className="mb-6"><h1 className="text-2xl font-extrabold text-navy-900 dark:text-white">Hello, {user.name.split(' ')[0]}</h1><p className="text-sm text-slate-500">Here is your day at a glance.</p></div>
    <Announcements items={d.announcements} />
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard title="Today" value={t.status ? <Badge status={t.status} /> : 'Not checked in'} sub={t.checkIn ? `In ${fmtTime(t.checkIn)}${t.checkOut ? ` · Out ${fmtTime(t.checkOut)}` : ''}` : <Link to="/attendance" className="font-semibold text-navy-600">Check in →</Link>} icon={Clock} />
      <StatCard title="Pending leave requests" value={d.pendingLeaves} icon={Plane} tone="amber" />
      <StatCard title="Pending corrections" value={d.pendingCorrections} icon={AlertCircle} tone="amber" />
      <StatCard title="Unread notifications" value={d.unread} icon={CheckCircle2} tone="green" />
    </div>
    <div className="mt-6 grid gap-4 lg:grid-cols-2">
      <Card className="p-5"><h2 className="mb-3 font-bold">This month (estimate)</h2>
        {m ? (<><div className="text-3xl font-extrabold text-navy-800 dark:text-white"><Money value={m.estimatedNet} /></div><p className="text-xs text-slate-500">Estimated net based on attendance so far. Final amounts appear on your published payslip.</p>
          <div className="mt-3 grid grid-cols-4 gap-2 text-center text-sm"><div><b>{m.attendance.present}</b><div className="text-xs text-slate-500">Present</div></div><div><b>{m.attendance.absent}</b><div className="text-xs text-slate-500">Absent</div></div><div><b>{m.attendance.half}</b><div className="text-xs text-slate-500">Half</div></div><div><b>{m.attendance.lates}</b><div className="text-xs text-slate-500">Late</div></div></div></>)
          : <p className="text-sm text-slate-500">No salary structure is set for this month yet.</p>}</Card>
      <Card className="p-5"><h2 className="mb-3 font-bold">Latest payslip</h2>
        {d.latestPayslip ? <div><div className="text-sm text-slate-500">{monthLabel(d.latestPayslip.month)}</div><div className="text-2xl font-extrabold text-navy-800 dark:text-white"><Money value={d.latestPayslip.net} /></div><div className="mt-1 text-sm">Paid: <Money value={d.latestPayslip.paid} /></div><Link to="/salary" className="btn-ghost btn-sm mt-3">Open payslips</Link></div> : <p className="text-sm text-slate-500">No payslip has been published yet.</p>}</Card>
    </div></>);
}

function StaffHome({ d, user }) {
  const charts = useFetch('/dashboard/charts');
  const tiles = [
    ['Total employees', d.total, Users], ['Active', d.active, UserCheck, 'green'], ['Inactive', d.inactive, UserX, 'red'],
    ['Present today', d.present, UserCheck, 'green'], ['Absent today', d.absent, UserX, 'red'], ['On leave today', d.onLeave, Plane], ['Late arrivals today', d.late, Timer, 'amber'],
    ['Pending leave requests', d.pendingLeaves, Plane, 'amber'], ['Pending corrections', d.pendingCorrections, AlertCircle, 'amber'], ['Open payroll runs', d.openPayroll, Wallet], ['Salary changes awaiting approval', d.pendingSalaryRevisions, Wallet, 'amber'], ['Documents expiring ≤30d', d.expiringDocs, FileWarning, 'amber'],
  ].filter((x) => x[1] !== undefined && x[1] !== null);
  return (<>
    <div className="mb-6"><h1 className="text-2xl font-extrabold text-navy-900 dark:text-white">{user.role === 'SUPER_ADMIN' ? 'Owner dashboard' : 'HR dashboard'}</h1><p className="text-sm text-slate-500">Company overview for today.</p></div>
    <Announcements items={d.announcements} />
    {d.security && (d.security.failedLogins24h > 0 || d.security.unauthorized24h > 0) && <Link to="/admin/security"><Alert tone="amber" msg={`Security: ${d.security.failedLogins24h} failed logins and ${d.security.unauthorized24h} blocked requests in the last 24 hours. Review →`} /></Link>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{tiles.map(([t, v, I, tone]) => <StatCard key={t} title={t} value={v} icon={I} tone={tone} />)}</div>
    <div className="mt-6 grid gap-4 lg:grid-cols-3">
      {charts.data?.attendance && (<Card className="p-5 lg:col-span-2"><h2 className="mb-3 font-bold">Attendance – last 14 days</h2><div className="h-64"><ResponsiveContainer><AreaChart data={charts.data.attendance}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="date" fontSize={11} /><YAxis allowDecimals={false} fontSize={11} /><Tooltip /><Area type="monotone" dataKey="present" stackId="1" stroke="#10B981" fill="#10B98133" name="Present" /><Area type="monotone" dataKey="late" stackId="1" stroke="#EAB308" fill="#EAB30833" name="Late" /><Area type="monotone" dataKey="half" stackId="1" stroke="#F97316" fill="#F9731633" name="Half day" /><Area type="monotone" dataKey="leave" stackId="1" stroke="#3B82F6" fill="#3B82F633" name="Leave" /></AreaChart></ResponsiveContainer></div></Card>)}
      {d.payroll && (<Card className="p-5"><h2 className="mb-3 font-bold">Payroll – {monthLabel(d.payroll.month)}</h2><StatePill value={d.payroll.status} /><div className="mt-3 text-3xl font-extrabold text-navy-800 dark:text-white"><Money value={d.payroll.totalNet} /></div><div className="text-xs text-slate-500">Total net payable</div>
        {d.payroll.pendingPayments !== null && <div className="mt-3 text-sm">Pending payments: <b><Money value={d.payroll.pendingPayments} /></b></div>}<Link to="/hr/payroll" className="btn-ghost btn-sm mt-4">Open payroll</Link></Card>)}
    </div></>);
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, loading, error } = useFetch('/dashboard');
  if (loading) return <Loading />;
  if (error) return <Alert msg={error} />;
  return user.role === 'EMPLOYEE' ? <EmployeeHome d={data} user={user} /> : <StaffHome d={data} user={user} />;
}
