import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { Plus, ArrowLeft } from 'lucide-react';
import api from '../../api.js';
import { useFetch } from '../../hooks.js';
import { useAuth, useUI } from '../../context.jsx';
import { Card, PageHead, Loading, Modal, Field, Pill, DataTable, Tabs, KV, Alert, Money, StatePill, MonthNav } from '../../components/ui.jsx';
import DocumentsPanel from '../../components/DocumentsPanel.jsx';
import { CalendarGrid } from '../MyAttendance.jsx';
import { can, fmtDate, fmtDateTime, label, curMonth, today } from '../../lib.js';

const TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'PROBATION'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function EmployeeForm({ initial, onSaved, onClose }) {
  const ui = useUI(); const { user } = useAuth(); const edit = !!initial?.id;
  const depts = useFetch('/org/departments'); const desg = useFetch('/org/designations'); const shifts = useFetch('/org/shifts'); const people = useFetch('/employees/options');
  const [f, setF] = useState(() => ({ email: '', name: '', joinDate: today(), employmentType: 'FULL_TIME', departmentId: '', designationId: '', shiftId: '', managerId: '', workLocation: '', phone: '', address: '', dob: '', emergencyName: '', emergencyPhone: '', weekOffDays: '0', officeStart: '09:30', officeEnd: '18:30', lateThreshold: '09:45', lateAllowance: 3, salaryMethod: 'FIXED_30', bankName: '', bankAccount: '', ifsc: '', pan: '', initialSalary: '', reason: '', ...initial }));
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const num = (v) => (v === '' || v == null ? null : Number(v));
  const sens = can(user, 'employee.view_sensitive');
  const submit = async (e) => {
    e.preventDefault();
    const b = { name: f.name, joinDate: f.joinDate, employmentType: f.employmentType, departmentId: num(f.departmentId), designationId: num(f.designationId), shiftId: num(f.shiftId), managerId: num(f.managerId), workLocation: f.workLocation || '', phone: f.phone || '', address: f.address || '', emergencyName: f.emergencyName || '', emergencyPhone: f.emergencyPhone || '', weekOffDays: f.weekOffDays, officeStart: f.officeStart, officeEnd: f.officeEnd, lateThreshold: f.lateThreshold, lateAllowance: Number(f.lateAllowance), salaryMethod: f.salaryMethod, bankName: f.bankName || '', ifsc: f.ifsc || '' };
    if (f.dob) b.dob = f.dob; if (sens || !edit) { b.bankAccount = f.bankAccount || ''; b.pan = f.pan || ''; }
    try {
      if (edit) { const r = await api.put(`/employees/${initial.id}`, { ...b, reason: f.reason || undefined }); ui.ok(r.data.unchanged ? 'No changes' : 'Employee updated'); onSaved(); }
      else { if (f.initialSalary) b.initialSalary = { monthlyGross: Number(f.initialSalary), reason: 'Initial salary' }; const r = await api.post('/employees', { ...b, email: f.email }); onSaved(r.data); }
    } catch (x) { ui.err(x); }
  };
  const toggleDay = (d) => { const s = new Set(f.weekOffDays.split(',').filter(Boolean)); s.has(String(d)) ? s.delete(String(d)) : s.add(String(d)); setF({ ...f, weekOffDays: [...s].sort().join(',') }); };
  return (<Modal xwide title={edit ? 'Edit employee' : 'Add employee'} onClose={onClose}><form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
    <Field label="Full name"><input required minLength={2} className="inp" value={f.name} onChange={set('name')} /></Field>
    <Field label="Email (login)"><input type="email" required disabled={edit} className="inp" value={f.email} onChange={set('email')} /></Field>
    <Field label="Joining date"><input type="date" required className="inp" value={f.joinDate || ''} onChange={set('joinDate')} /></Field>
    <Field label="Department"><select className="inp" value={f.departmentId ?? ''} onChange={set('departmentId')}><option value="">—</option>{(depts.data || []).filter((d) => d.isActive).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
    <Field label="Designation"><select className="inp" value={f.designationId ?? ''} onChange={set('designationId')}><option value="">—</option>{(desg.data || []).filter((d) => d.isActive).map((d) => <option key={d.id} value={d.id}>{d.name}{d.department ? ` (${d.department.name})` : ''}</option>)}</select></Field>
    <Field label="Employment type"><select className="inp" value={f.employmentType} onChange={set('employmentType')}>{TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}</select></Field>
    <Field label="Reporting manager"><select className="inp" value={f.managerId ?? ''} onChange={set('managerId')}><option value="">—</option>{(people.data || []).filter((p) => p.id !== initial?.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
    <Field label="Work location"><input className="inp" value={f.workLocation || ''} onChange={set('workLocation')} /></Field>
    <Field label="Shift (info)"><select className="inp" value={f.shiftId ?? ''} onChange={(e) => { const s = (shifts.data || []).find((x) => String(x.id) === e.target.value); setF({ ...f, shiftId: e.target.value, ...(s ? { officeStart: s.officeStart, officeEnd: s.officeEnd, lateThreshold: s.lateThreshold } : {}) }); }}><option value="">Custom</option>{(shifts.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    <Field label="Office start"><input type="time" className="inp" value={f.officeStart} onChange={set('officeStart')} /></Field><Field label="Office end"><input type="time" className="inp" value={f.officeEnd} onChange={set('officeEnd')} /></Field><Field label="Late after"><input type="time" className="inp" value={f.lateThreshold} onChange={set('lateThreshold')} /></Field>
    <Field label="Late marks allowed / month"><input type="number" min="0" max="31" className="inp" value={f.lateAllowance} onChange={set('lateAllowance')} /></Field>
    <Field label="Salary calculation"><select className="inp" value={f.salaryMethod} onChange={set('salaryMethod')}><option value="FIXED_30">Fixed 30-day month</option><option value="CALENDAR">Actual calendar days</option><option value="WORKING_DAYS">Actual working days</option></select></Field>
    <div><span className="lbl">Weekly offs</span><div className="flex flex-wrap gap-1">{DOW.map((d, i) => <button type="button" key={d} onClick={() => toggleDay(i)} className={`rounded-lg px-2 py-1 text-xs font-semibold ${f.weekOffDays.split(',').includes(String(i)) ? 'bg-navy-700 text-white' : 'bg-slate-100 dark:bg-slate-700'}`}>{d}</button>)}</div></div>
    <Field label="Phone"><input className="inp" value={f.phone || ''} onChange={set('phone')} /></Field><Field label="Date of birth"><input type="date" className="inp" value={f.dob || ''} onChange={set('dob')} /></Field><Field label="Address"><input className="inp" value={f.address || ''} onChange={set('address')} /></Field>
    <Field label="Emergency contact"><input className="inp" value={f.emergencyName || ''} onChange={set('emergencyName')} /></Field><Field label="Emergency phone"><input className="inp" value={f.emergencyPhone || ''} onChange={set('emergencyPhone')} /></Field><span />
    <Field label="Bank name"><input className="inp" value={f.bankName || ''} onChange={set('bankName')} /></Field><Field label="IFSC"><input className="inp" value={f.ifsc || ''} onChange={set('ifsc')} /></Field>
    {(sens || !edit) && <><Field label="Bank account (encrypted)"><input className="inp" value={f.bankAccount || ''} onChange={set('bankAccount')} /></Field><Field label="PAN (encrypted)"><input className="inp" value={f.pan || ''} onChange={set('pan')} /></Field></>}
    {!edit && can(user, 'salary.edit') && <Field label="Monthly gross salary (₹)" hint="Optional. Detailed components can be set later."><input type="number" min="0" className="inp" value={f.initialSalary} onChange={set('initialSalary')} /></Field>}
    {edit && <div className="sm:col-span-3"><Field label="Reason for change (saved in audit trail)"><input className="inp" value={f.reason} onChange={set('reason')} /></Field></div>}
    <div className="sm:col-span-3"><button className="btn-primary w-full">{edit ? 'Save changes' : 'Create employee'}</button></div></form></Modal>);
}

export function Employees() {
  const { user } = useAuth(); const nav = useNavigate(); const [status, setStatus] = useState('active'); const [dept, setDept] = useState(''); const [page, setPage] = useState(1); const [q, setQ] = useState('');
  const depts = useFetch('/org/departments');
  const list = useFetch('/employees', { status, page, pageSize: 25, ...(dept ? { departmentId: dept } : {}), ...(q ? { q } : {}) });
  const [add, setAdd] = useState(false); const [created, setCreated] = useState(null);
  return (<><PageHead title="Employees" sub={list.data ? `${list.data.total} employees` : ''}>{can(user, 'employee.create') && <button className="btn-primary" onClick={() => setAdd(true)}><Plus size={16} />Add employee</button>}</PageHead>
    <Card><div className="flex flex-wrap gap-2 border-b border-slate-100 p-3 dark:border-slate-700"><input className="inp max-w-xs" placeholder="Search name or ID…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search" />
      <select className="inp max-w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option></select>
      <select className="inp max-w-52" value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }}><option value="">All departments</option>{(depts.data || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
      {list.loading ? <Loading /> : <><DataTable rows={list.data.items} pageSize={100} onRowClick={(r) => nav(`/employees/${r.id}`)} empty="No employees found" columns={[{ key: 'employeeCode', label: 'ID' }, { key: 'name', label: 'Name', render: (r) => <div><div className="font-semibold">{r.name}</div><div className="text-xs text-slate-500">{r.email}</div></div> }, { key: 'department', label: 'Department' }, { key: 'designation', label: 'Designation' }, { key: 'joinDate', label: 'Joined', render: (r) => fmtDate(r.joinDate) }, { key: 'isActive', label: 'Status', render: (r) => <Pill tone={r.isActive ? 'green' : 'red'}>{r.isActive ? 'Active' : 'Inactive'}</Pill> }]} />
        {list.data.total > 25 && <div className="flex justify-end gap-2 p-3"><button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button><button className="btn-ghost btn-sm" disabled={page * 25 >= list.data.total} onClick={() => setPage(page + 1)}>Next</button></div>}</>}</Card>
    {add && <EmployeeForm onClose={() => setAdd(false)} onSaved={(r) => { setAdd(false); setCreated(r); list.reload(); }} />}
    {created && (<Modal title="Employee created" onClose={() => setCreated(null)}><p className="text-sm">Employee ID <b>{created.employeeCode}</b></p><p className="mt-2 text-sm">Login: <b>{created.email}</b></p><div className="mt-2 text-sm">Temporary password (shown only once):</div><div className="my-2 select-all rounded-xl bg-amber-50 p-3 font-mono text-sm dark:bg-amber-900/30">{created.temporaryPassword}</div><Alert tone="amber" msg={created.note} /><Link className="btn-primary w-full" to={`/employees/${created.id}`}>Open profile</Link></Modal>)}</>);
}

function SalaryTab({ id }) {
  const { user } = useAuth(); const ui = useUI(); const q = useFetch(`/payroll/structure/${id}`); const comps = useFetch('/payroll/components'); const [m, setM] = useState(null);
  const edit = can(user, 'salary.edit');
  const open = () => { const cur = (q.data || []).find((r) => r.status === 'APPROVED'); setM({ effectiveFrom: today(), reason: '', method: '', lines: cur ? cur.components.map((c) => ({ ...c, amount: c.amount ?? '' })) : [{ code: 'BASIC', name: 'Basic Salary', type: 'EARNING', amount: '' }] }); };
  const add = (c) => setM((x) => (x.lines.some((l) => l.code === c.code) ? x : { ...x, lines: [...x.lines, { code: c.code, name: c.name, type: c.type, amount: '', rule: ['PF', 'ESI', 'PT'].includes(c.code) && c.type === 'DEDUCTION' ? c.code : undefined }] }));
  const gross = m ? m.lines.filter((l) => l.type === 'EARNING').reduce((s, l) => s + Number(l.amount || 0), 0) : 0;
  const save = async (e) => { e.preventDefault(); try { const comp = m.lines.map((l) => ({ code: l.code, name: l.name, type: l.type, ...(l.rule ? { rule: l.rule } : { amount: Number(l.amount || 0) }) })); const r = await api.post(`/payroll/structure/${id}`, { effectiveFrom: m.effectiveFrom, reason: m.reason, components: comp, ...(m.method ? { method: m.method } : {}) }); ui.ok(r.data.pendingApproval ? 'Saved – waiting for approval' : 'Salary revision saved'); setM(null); q.reload(); } catch (x) { ui.err(x); } };
  const review = async (r, approve) => { const note = approve ? undefined : await ui.confirm({ title: 'Reject salary change', askReason: true, confirmText: 'Reject', danger: true }); if (!approve && !note) return; try { await api.post(`/payroll/revisions/${r.id}/review`, { approve, note }); ui.ok('Done'); q.reload(); } catch (x) { ui.err(x); } };
  return (<><div className="mb-3 flex justify-end">{edit && <button className="btn-primary" onClick={open}>New salary revision</button>}</div>
    <Card>{q.loading ? <Loading /> : <DataTable rows={q.data || []} empty="No salary structure set" columns={[{ key: 'effectiveFrom', label: 'Effective', render: (r) => fmtDate(r.effectiveFrom) }, { key: 'previousGross', label: 'Previous', render: (r) => (r.previousGross != null ? <Money value={r.previousGross} /> : '-') }, { key: 'monthlyGross', label: 'Monthly gross', render: (r) => <b><Money value={r.monthlyGross} /></b> }, { key: 'c', label: 'Structure', render: (r) => r.components.map((c) => `${c.name}${c.amount != null ? ` ${c.amount}` : ''}`).join(' · ') }, { key: 'status', label: 'Status', render: (r) => <StatePill value={r.status} /> }, { key: 'reason', label: 'Reason' }, { key: 'a', label: '', render: (r) => r.status === 'PENDING' && can(user, 'salary.finalize') && <div className="flex gap-1"><button className="btn-primary btn-sm" onClick={() => review(r, true)}>Approve</button><button className="btn-ghost btn-sm" onClick={() => review(r, false)}>Reject</button></div> }]} />}</Card>
    {m && (<Modal xwide title="New salary revision" onClose={() => setM(null)}><form onSubmit={save} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3"><Field label="Effective from"><input type="date" required className="inp" value={m.effectiveFrom} onChange={(e) => setM({ ...m, effectiveFrom: e.target.value })} /></Field><Field label="Calculation method"><select className="inp" value={m.method} onChange={(e) => setM({ ...m, method: e.target.value })}><option value="">Employee default</option><option value="FIXED_30">Fixed 30-day</option><option value="CALENDAR">Calendar days</option><option value="WORKING_DAYS">Working days</option></select></Field><Field label="Reason (audit trail)"><input required minLength={3} className="inp" value={m.reason} onChange={(e) => setM({ ...m, reason: e.target.value })} /></Field></div>
      <table className="w-full"><thead><tr><th>Component</th><th>Type</th><th>Monthly amount (₹)</th><th /></tr></thead><tbody>{m.lines.map((l, i) => (<tr key={l.code}><td>{l.name}</td><td><Pill tone={l.type === 'EARNING' ? 'green' : 'red'}>{label(l.type)}</Pill></td><td>{l.rule ? <span className="text-xs text-slate-500">Calculated by company {l.rule} rule</span> : <input type="number" min="0" className="inp max-w-40" value={l.amount} onChange={(e) => setM({ ...m, lines: m.lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)) })} />}</td><td><button type="button" className="text-xs text-red-600" onClick={() => setM({ ...m, lines: m.lines.filter((_, j) => j !== i) })}>Remove</button></td></tr>))}</tbody></table>
      <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-slate-500">Add:</span>{(comps.data || []).filter((c) => c.isActive && !m.lines.some((l) => l.code === c.code)).map((c) => <button type="button" key={c.code} className="btn-ghost btn-sm" onClick={() => add(c)}>{c.name}</button>)}</div>
      <div className="rounded-xl bg-navy-50 p-3 text-sm font-bold dark:bg-slate-700">Monthly gross (sum of earnings): <Money value={gross} /></div><button className="btn-primary w-full">Save revision</button></form></Modal>)}</>);
}

function OverviewTab({ e, reload }) {
  const { user } = useAuth(); const ui = useUI(); const [edit, setEdit] = useState(false); const nav = useNavigate();
  const status = async () => { const r = await ui.confirm({ title: e.isActive ? `Deactivate ${e.name}?` : `Reactivate ${e.name}?`, message: e.isActive ? 'They will be signed out and cannot log in. History is kept.' : 'They will be able to log in again and the exit date is cleared.', askReason: true, confirmText: e.isActive ? 'Deactivate' : 'Reactivate', danger: e.isActive }); if (!r) return; try { await api.post(`/employees/${e.id}/status`, { active: !e.isActive, reason: r, ...(e.isActive ? { exitDate: today() } : {}) }); ui.ok('Updated'); reload(); } catch (x) { ui.err(x); } };
  const reset = async () => { if (!(await ui.confirm({ title: 'Issue a temporary password?', message: 'All their sessions end immediately.', confirmText: 'Issue password' }))) return; try { const r = await api.post(`/employees/${e.id}/reset-password`); ui.confirm({ title: 'Temporary password', message: `${r.data.temporaryPassword}  — shown once. Share it securely.`, confirmText: 'Done' }); } catch (x) { ui.err(x); } };
  const exit = async () => { const d = window.prompt('Exit date (YYYY-MM-DD)', today()); if (!d) return; const r = await ui.confirm({ title: 'Set exit date', askReason: true, confirmText: 'Save' }); if (!r) return; try { await api.post(`/employees/${e.id}/status`, { active: false, exitDate: d, reason: r }); ui.ok('Exit recorded'); reload(); } catch (x) { ui.err(x); } };
  return (<><div className="mb-3 flex flex-wrap justify-end gap-2">{can(user, 'employee.edit') && <button className="btn-ghost" onClick={() => setEdit(true)}>Edit</button>}{can(user, 'employee.edit') && !user.isDemo && <button className="btn-ghost" onClick={reset}>Reset password</button>}{can(user, 'employee.deactivate') && <button className="btn-ghost" onClick={exit}>Set exit date</button>}{can(user, 'employee.deactivate') && <button className={e.isActive ? 'btn-danger' : 'btn-primary'} onClick={status}>{e.isActive ? 'Deactivate' : 'Reactivate'}</button>}</div>
    <div className="grid gap-4 lg:grid-cols-2"><Card className="p-5"><h3 className="mb-2 font-bold">Professional</h3><KV k="Employee ID" v={e.employeeCode} /><KV k="Department" v={e.department} /><KV k="Designation" v={e.designation} /><KV k="Employment type" v={label(e.employmentType)} /><KV k="Joining date" v={fmtDate(e.joinDate)} /><KV k="Exit date" v={e.exitDate && fmtDate(e.exitDate)} /><KV k="Work location" v={e.workLocation} /><KV k="Shift" v={`${e.officeStart} – ${e.officeEnd} (late after ${e.lateThreshold})`} /><KV k="Weekly offs" v={e.weekOffDays.split(',').filter(Boolean).map((d) => DOW[d]).join(', ')} /><KV k="Salary method" v={label(e.salaryMethod)} /></Card>
      <Card className="p-5"><h3 className="mb-2 font-bold">Personal</h3><KV k="Email" v={e.email} /><KV k="Phone" v={e.phone} /><KV k="Address" v={e.address} /><KV k="Date of birth" v={e.dob && fmtDate(e.dob)} /><KV k="Emergency contact" v={[e.emergencyName, e.emergencyPhone].filter(Boolean).join(' · ')} /><KV k="Two-factor" v={e.twoFactorEnabled ? 'On' : 'Off'} /><KV k="Last login" v={e.lastLoginAt && fmtDateTime(e.lastLoginAt)} />
        <h3 className="mb-2 mt-4 font-bold">Payment details</h3><KV k="Bank" v={e.bankName} /><KV k="IFSC" v={e.ifsc} />{'bankAccount' in e ? <><KV k="Account" v={e.bankAccount} /><KV k="PAN" v={e.pan} /></> : <p className="text-xs text-slate-500">Account & PAN are hidden – you need the “view bank & identity details” permission.</p>}</Card></div>
    {edit && <EmployeeForm initial={{ ...e, bankAccount: e.bankAccount || '', pan: e.pan || '' }} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />}</>);
}

function HistoryTab({ id }) {
  const q = useFetch(`/employees/${id}/history`); const au = useFetch('/audit', { targetId: id, pageSize: 50 });
  return (<div className="grid gap-4 lg:grid-cols-2"><Card className="p-4"><h3 className="mb-2 font-bold">Employment history</h3>{q.loading ? <Loading /> : <DataTable rows={q.data || []} pageSize={8} empty="No changes recorded" columns={[{ key: 'effectiveOn', label: 'Date', render: (r) => fmtDate(r.effectiveOn) }, { key: 'field', label: 'Field' }, { key: 'oldValue', label: 'From' }, { key: 'newValue', label: 'To' }]} />}</Card>
    <Card className="p-4"><h3 className="mb-2 font-bold">Recent audit activity</h3>{au.error ? <p className="text-sm text-slate-500">You do not have access to audit history.</p> : au.loading ? <Loading /> : <DataTable rows={(au.data?.items || []).map((a) => ({ ...a, id: a.auditId }))} pageSize={8} empty="No activity" columns={[{ key: 'action', label: 'Action', render: (a) => label(a.action) }, { key: 'actorName', label: 'By' }, { key: 'date', label: 'Date' }]} />}</Card></div>);
}

function AttendanceTab({ id }) {
  const [month, setMonth] = useState(curMonth()); const q = useFetch('/attendance/month', { month, userId: id });
  return (<><div className="mb-3"><MonthNav month={month} setMonth={setMonth} /></div><Card className="p-4">{q.loading ? <Loading /> : q.error ? <Alert msg={q.error} /> : <CalendarGrid days={q.data.days} />}</Card></>);
}

export function EmployeeProfile() {
  const { id } = useParams(); const { user } = useAuth(); const [tab, setTab] = useState('overview'); const q = useFetch(`/employees/${id}`);
  if (q.loading) return <Loading />; if (q.error) return <Alert msg={q.error} />;
  const e = q.data;
  const tabs = [['overview', 'Overview'], ...(can(user, 'attendance.view_all') ? [['attendance', 'Attendance']] : []), ...(can(user, 'salary.view_all') ? [['salary', 'Salary']] : []), ...(can(user, 'documents.manage') ? [['documents', 'Documents']] : []), ['history', 'History']];
  return (<><Link to="/employees" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-navy-600 dark:text-navy-200"><ArrowLeft size={14} />Employees</Link>
    <PageHead title={e.name} sub={`${e.employeeCode} · ${e.designation || 'No designation'} · ${e.department || 'No department'}`}><Pill tone={e.isActive ? 'green' : 'red'}>{e.isActive ? 'Active' : 'Inactive'}</Pill></PageHead>
    <Tabs value={tab} onChange={setTab} tabs={tabs} />
    {tab === 'overview' && <OverviewTab e={e} reload={q.reload} />}{tab === 'attendance' && <AttendanceTab id={id} />}{tab === 'salary' && <SalaryTab id={id} />}{tab === 'documents' && <DocumentsPanel userId={id} />}{tab === 'history' && <HistoryTab id={id} />}</>);
}
