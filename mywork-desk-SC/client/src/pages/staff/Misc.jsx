import { useState } from 'react';
import api, { download } from '../../api.js';
import { useFetch } from '../../hooks.js';
import { useAuth, useUI } from '../../context.jsx';
import { Card, PageHead, Tabs, Loading, Modal, Field, StatePill, DataTable, Pill, ExportButtons, Drawer, KV, Alert, Empty } from '../../components/ui.jsx';
import EmployeePicker from '../../components/EmployeePicker.jsx';
import DocumentsPanel from '../../components/DocumentsPanel.jsx';
import { can, today, fmtDate, fmtDateTime, label, curMonth } from '../../lib.js';

export function DocumentsAdmin() {
  const [uid, setUid] = useState(''); const exp = useFetch('/documents/expiring');
  return (<><PageHead title="Documents" sub="Employee documents and expiry reminders" /><Card className="mb-4 p-4"><h2 className="mb-2 font-bold">Expiring within 30 days</h2>{exp.loading ? <Loading /> : <DataTable rows={exp.data || []} pageSize={5} empty="Nothing is expiring soon" columns={[{ key: 'employee', label: 'Employee' }, { key: 'title', label: 'Document' }, { key: 'expiryDate', label: 'Expires', render: (d) => <Pill tone={d.expired ? 'red' : 'amber'}>{fmtDate(d.expiryDate)}{d.expired ? ' (expired)' : ''}</Pill> }]} />}</Card>
    <div className="mb-3"><EmployeePicker allowAll={false} value={uid} onChange={setUid} /></div>{uid ? <DocumentsPanel key={uid} userId={uid} /> : <Card className="p-6 text-sm text-slate-500">Select an employee to manage their documents.</Card>}</>);
}

export function WorkLogsAdmin() {
  const { user } = useAuth(); const ui = useUI(); const [uid, setUid] = useState(''); const [from, setFrom] = useState(today().slice(0, 8) + '01'); const [to, setTo] = useState(today()); const [page, setPage] = useState(1);
  const q = useFetch('/worklogs/all', { page, pageSize: 30, from, to, ...(uid ? { userId: uid } : {}) });
  const review = async (w, status) => { const note = status === 'NEEDS_CHANGES' ? await ui.confirm({ title: 'What needs to change?', askReason: true, confirmText: 'Send back' }) : undefined; if (status === 'NEEDS_CHANGES' && !note) return; try { await api.post(`/worklogs/${w.id}/review`, { status, note }); ui.ok('Reviewed'); q.reload(); } catch (x) { ui.err(x); } };
  return (<><PageHead title="Work logs" sub="Employee daily work entries">{can(user, 'reports.export') && <ExportButtons onExport={(f) => download('/reports/worklogs', `worklogs.${f}`, { params: { from, to, format: f, ...(uid ? { userId: uid } : {}) } }).catch((e) => ui.err(e))} />}</PageHead>
    <div className="mb-3 flex flex-wrap gap-2"><EmployeePicker value={uid} onChange={(v) => { setUid(v); setPage(1); }} /><input type="date" className="inp max-w-44" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><input type="date" className="inp max-w-44" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" /></div>
    <Card>{q.loading || !q.data ? <Loading /> : <><DataTable rows={q.data.items} pageSize={100} searchKeys={['title', 'employee']} empty="No work logs" columns={[{ key: 'workDate', label: 'Date', render: (r) => fmtDate(r.workDate) }, { key: 'employee', label: 'Employee', render: (r) => `${r.employee} (${r.employeeCode})` }, { key: 'title', label: 'Work', render: (r) => <div><div className="font-semibold">{r.title}</div><div className="max-w-md truncate text-xs text-slate-500">{r.description}</div></div> }, { key: 't', label: 'Time', render: (r) => [r.startTime, r.endTime].filter(Boolean).join(' – ') }, { key: 'status', label: 'Status', render: (r) => <StatePill value={r.status} /> }, { key: 'reviewStatus', label: 'Review', render: (r) => <StatePill value={r.reviewStatus} /> }, { key: 'x', label: '', render: (r) => (<div className="flex gap-1"><button className="btn-primary btn-sm" onClick={() => review(r, 'APPROVED')}>Approve</button><button className="btn-ghost btn-sm" onClick={() => review(r, 'NEEDS_CHANGES')}>Needs changes</button></div>) }]} />
      {q.data.total > 30 && <div className="flex justify-end gap-2 p-3"><button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button><button className="btn-ghost btn-sm" disabled={page * 30 >= q.data.total} onClick={() => setPage(page + 1)}>Next</button></div>}</>}</Card></>);
}

export function ChangeRequests() {
  const ui = useUI(); const q = useFetch('/employees/requests/changes');
  const review = async (r, approve) => { let note; if (!approve) { note = await ui.confirm({ title: 'Reject request', askReason: true, confirmText: 'Reject', danger: true }); if (!note) return; } try { await api.post(`/employees/requests/changes/${r.id}/review`, { approve, note }); ui.ok('Done'); q.reload(); } catch (x) { ui.err(x); } };
  return (<><PageHead title="Profile change requests" sub="Employees ask HR to change restricted fields" /><Card>{q.loading ? <Loading /> : <DataTable rows={q.data || []} empty="No requests" columns={[{ key: 'employee', label: 'Employee', render: (r) => `${r.employee} (${r.employeeCode})` }, { key: 'field', label: 'Field', render: (r) => label(r.field) }, { key: 'newValue', label: 'Requested value', render: (r) => (['bankAccount', 'pan'].includes(r.field) ? '••••••' + String(r.newValue).slice(-3) : r.newValue) }, { key: 'reason', label: 'Reason' }, { key: 'status', label: 'Status', render: (r) => <StatePill value={r.status} /> }, { key: 'x', label: '', render: (r) => r.status === 'PENDING' && <div className="flex gap-1"><button className="btn-primary btn-sm" onClick={() => review(r, true)}>Approve</button><button className="btn-ghost btn-sm" onClick={() => review(r, false)}>Reject</button></div> }]} />}</Card></>);
}

export function Announcements() {
  const ui = useUI(); const q = useFetch('/notifications/announcements'); const [m, setM] = useState(null);
  const save = async (e) => { e.preventDefault(); try { await api.post('/notifications/announcements', { title: m.title, body: m.body, ...(m.expiresAt ? { expiresAt: new Date(m.expiresAt + 'T23:59:59+05:30').toISOString() } : {}) }); ui.ok('Published – everyone was notified'); setM(null); q.reload(); } catch (x) { ui.err(x); } };
  const del = async (a) => { if (!(await ui.confirm({ title: 'Delete announcement?', danger: true, confirmText: 'Delete' }))) return; try { await api.delete(`/notifications/announcements/${a.id}`); q.reload(); } catch (x) { ui.err(x); } };
  return (<><PageHead title="Announcements" sub="Visible on every dashboard"><button className="btn-primary" onClick={() => setM({ title: '', body: '', expiresAt: '' })}>New announcement</button></PageHead><Card>{q.loading ? <Loading /> : !q.data.length ? <Empty>No announcements</Empty> : q.data.map((a) => <div key={a.id} className="flex items-start justify-between gap-3 border-b border-slate-100 p-4 last:border-0 dark:border-slate-700"><div><div className="font-bold">{a.title}</div><div className="text-sm text-slate-600 dark:text-slate-300">{a.body}</div><div className="mt-1 text-xs text-slate-400">{fmtDateTime(a.createdAt)}</div></div><button className="btn-ghost btn-sm text-red-600" onClick={() => del(a)}>Delete</button></div>)}</Card>
    {m && (<Modal title="New announcement" onClose={() => setM(null)}><form onSubmit={save} className="space-y-3"><Field label="Title"><input required minLength={3} className="inp" value={m.title} onChange={(e) => setM({ ...m, title: e.target.value })} /></Field><Field label="Message"><textarea required minLength={3} rows={4} className="inp" value={m.body} onChange={(e) => setM({ ...m, body: e.target.value })} /></Field><Field label="Hide after (optional)"><input type="date" className="inp" value={m.expiresAt} onChange={(e) => setM({ ...m, expiresAt: e.target.value })} /></Field><button className="btn-primary w-full">Publish</button></form></Modal>)}</>);
}

const REPORTS = [
  ['attendance-monthly', 'Monthly attendance', 'month', 'attendance.view_all'], ['payroll', 'Payroll', 'month', 'salary.view_all'], ['payments', 'Salary payments', 'range', 'salary.view_all'],
  ['leaves', 'Leaves', 'year', 'leave.view_all'], ['salary-revisions', 'Salary revisions', 'none', 'salary.view_all'], ['departments', 'Departments', 'none', null], ['worklogs', 'Employee work logs', 'range', 'worklog.view_all'],
];
export function StaffReports() {
  const { user } = useAuth(); const ui = useUI(); const [sel, setSel] = useState('attendance-monthly'); const [month, setMonth] = useState(curMonth()); const [from, setFrom] = useState(today().slice(0, 8) + '01'); const [to, setTo] = useState(today()); const [year, setYear] = useState(new Date().getFullYear());
  const list = REPORTS.filter((r) => !r[3] || can(user, r[3])); const cur = list.find((r) => r[0] === sel) || list[0];
  const params = { ...(cur[2] === 'month' ? { month } : cur[2] === 'range' ? { from, to } : cur[2] === 'year' ? { year } : {}) };
  const q = useFetch(`/reports/${cur[0]}`, { ...params, format: 'json' });
  const exp = (f) => download(`/reports/${cur[0]}`, `${cur[0]}.${f}`, { params: { ...params, format: f } }).catch((e) => ui.err(e));
  return (<><PageHead title="Reports" sub="View on screen or export">{can(user, 'reports.export') && <ExportButtons onExport={exp} />}</PageHead>
    <Tabs value={cur[0]} onChange={setSel} tabs={list.map((r) => [r[0], r[1]])} />
    <div className="mb-3 flex flex-wrap gap-2">{cur[2] === 'month' && <input type="month" className="inp max-w-44" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />}{cur[2] === 'range' && <><input type="date" className="inp max-w-44" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><input type="date" className="inp max-w-44" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" /></>}{cur[2] === 'year' && <input type="number" className="inp max-w-32" value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year" />}</div>
    <Card>{q.loading ? <Loading /> : q.error ? <Alert msg={q.error} /> : <DataTable rows={q.data.rows.map((r, i) => ({ ...r, id: i }))} pageSize={25} searchKeys={q.data.columns.map((c) => c.key)} columns={q.data.columns.map((c) => ({ key: c.key, label: c.label }))} empty="No data for this selection" />}</Card></>);
}

export function Audit() {
  const { user } = useAuth(); const ui = useUI(); const [f, setF] = useState({ module: '', targetId: '', actorId: '', from: '', to: '', q: '', group: '' }); const [page, setPage] = useState(1); const [open, setOpen] = useState(null);
  const params = { page, pageSize: 25, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) };
  const q = useFetch('/audit', params); const people = useFetch('/employees/options');
  const verify = async () => { try { const r = (await api.get('/audit/verify')).data; r.ok ? ui.ok(`Audit chain intact (${r.count} entries)`) : ui.err(`Integrity problem at entry ${r.brokenAt ?? ''}: ${r.reason}`); } catch (x) { ui.err(x); } };
  const exp = (fm) => download('/audit/export', `audit.${fm}`, { params: { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), format: fm } }).catch((e) => ui.err(e));
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPage(1); };
  const MODULES = ['EMPLOYEE', 'ATTENDANCE', 'LEAVE', 'SALARY', 'PAYROLL', 'PAYMENT', 'PAYSLIP', 'DOCUMENT', 'ORGANISATION', 'HOLIDAY', 'WORKLOG', 'REPORT', 'ANNOUNCEMENT', ...(user.role === 'SUPER_ADMIN' ? ['ADMIN', 'SETTINGS', 'BACKUP'] : [])];
  return (<><PageHead title="Audit history" sub="Who changed what, and when. Entries cannot be edited or deleted.">{can(user, 'reports.export') && <ExportButtons onExport={exp} />}{user.role === 'SUPER_ADMIN' && <button className="btn-ghost btn-sm" onClick={verify}>Verify integrity</button>}</PageHead>
    <Card className="mb-4 p-4"><div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6"><Field label="Search"><input className="inp" placeholder="Employee, editor, action" value={f.q} onChange={set('q')} /></Field>
      <Field label="Employee"><select className="inp" value={f.targetId} onChange={set('targetId')}><option value="">All</option>{(people.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <Field label="Edited by"><select className="inp" value={f.actorId} onChange={set('actorId')}><option value="">All</option>{(people.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <Field label="Module"><select className="inp" value={f.module} onChange={set('module')}><option value="">All</option>{MODULES.map((m) => <option key={m}>{m}</option>)}</select></Field>
      <Field label="From"><input type="date" className="inp" value={f.from} onChange={set('from')} /></Field><Field label="To"><input type="date" className="inp" value={f.to} onChange={set('to')} /></Field></div>
      <div className="mt-3 flex flex-wrap gap-2">{[['', 'All activity'], ['salary', 'Salary history'], ['attendance', 'Attendance changes']].map(([k, l]) => <button key={k} className={`btn-sm ${f.group === k ? 'btn-primary' : 'btn-ghost'} btn`} onClick={() => { setF({ ...f, group: k, module: '' }); setPage(1); }}>{l}</button>)}</div></Card>
    <Card>{q.loading ? <Loading /> : q.error ? <Alert msg={q.error} /> : <DataTable rows={q.data.items.map((a) => ({ ...a, id: a.auditId }))} pageSize={100} onRowClick={setOpen} empty="No audit entries match" columns={[{ key: 'date', label: 'When', render: (a) => <div><div>{a.date}</div><div className="text-xs text-slate-500">{a.time}</div></div> }, { key: 'action', label: 'Action', render: (a) => <b>{label(a.action)}</b> }, { key: 'module', label: 'Module', render: (a) => <Pill>{a.module}</Pill> }, { key: 'targetName', label: 'Employee', render: (a) => (a.targetName ? `${a.targetName} (${a.targetCode || ''})` : '-') }, { key: 'actorName', label: 'Edited by', render: (a) => `${a.actorName} · ${label(a.actorRole)}` }, { key: 'reason', label: 'Reason' }]} />}
      {q.data && q.data.total > 25 && <div className="flex items-center justify-between p-3 text-xs text-slate-500"><span>{q.data.total} entries</span><div className="flex gap-2"><button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button><span className="py-1">Page {page}</span><button className="btn-ghost btn-sm" disabled={page * 25 >= q.data.total} onClick={() => setPage(page + 1)}>Next</button></div></div>}</Card>
    {open && <Detail a={open} onClose={() => setOpen(null)} />}</>);
}

const show = (v) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
function Detail({ a, onClose }) {
  const keys = [...new Set([...Object.keys(a.previous && typeof a.previous === 'object' ? a.previous : {}), ...Object.keys(a.next && typeof a.next === 'object' ? a.next : {})])];
  return (<Drawer title={label(a.action)} onClose={onClose}>
    <div className="mb-4 rounded-2xl bg-navy-50 p-4 text-sm dark:bg-slate-700"><KV k="Employee" v={a.targetName ? `${a.targetName} (${a.targetCode})` : null} /><KV k="Module" v={a.module} /><KV k="Edited by" v={`${a.actorName} (${label(a.actorRole)})`} /><KV k="Date" v={a.date} /><KV k="Time" v={`${a.time} ${a.timezone}`} /><KV k="Reason" v={a.reason} /><KV k="IP address" v={a.ip} /><KV k="Audit ID" v={<span className="break-all text-xs">{a.auditId}</span>} /><KV k="Request ID" v={<span className="break-all text-xs">{a.requestId}</span>} /></div>
    <h4 className="mb-2 text-sm font-bold">Before / after</h4>
    {keys.length ? <table className="w-full text-sm"><thead><tr><th>Field</th><th>Previous</th><th>New</th></tr></thead><tbody>{keys.map((k) => <tr key={k}><td className="font-semibold">{label(k)}</td><td className="break-all text-red-700 dark:text-red-300">{show(a.previous?.[k])}</td><td className="break-all text-emerald-700 dark:text-emerald-300">{show(a.next?.[k])}</td></tr>)}</tbody></table> : <p className="text-sm text-slate-500">No field-level values were recorded for this action.</p>}</Drawer>);
}
