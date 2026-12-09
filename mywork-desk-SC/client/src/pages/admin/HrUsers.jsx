import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import api from '../../api.js';
import { useFetch } from '../../hooks.js';
import { useUI } from '../../context.jsx';
import { Card, PageHead, Loading, Modal, Field, Pill, DataTable, Alert } from '../../components/ui.jsx';
import { fmtDateTime } from '../../lib.js';

function Matrix({ groups, value, onChange }) {
  const set = new Set(value);
  const toggle = (p) => { const s = new Set(set); s.has(p) ? s.delete(p) : s.add(p); onChange([...s]); };
  const all = (g, on) => { const s = new Set(set); Object.keys(groups[g]).forEach((p) => (on ? s.add(p) : s.delete(p))); onChange([...s]); };
  return (<div className="space-y-4">{Object.entries(groups).map(([g, perms]) => (<fieldset key={g} className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700"><legend className="px-2 text-sm font-bold">{g}</legend>
    <div className="mb-2 flex gap-2"><button type="button" className="text-xs font-semibold text-navy-600" onClick={() => all(g, true)}>Select all</button><button type="button" className="text-xs font-semibold text-slate-500" onClick={() => all(g, false)}>Clear</button></div>
    <div className="grid gap-1 sm:grid-cols-2">{Object.entries(perms).map(([p, l]) => <label key={p} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={set.has(p)} onChange={() => toggle(p)} /><span>{l}<span className="block font-mono text-[10px] text-slate-400">{p}</span></span></label>)}</div></fieldset>))}</div>);
}

export default function HrUsers() {
  const ui = useUI(); const q = useFetch('/admin/hr-users'); const cat = useFetch('/admin/permissions/catalog'); const [m, setM] = useState(null); const [created, setCreated] = useState(null);
  const create = async (e) => { e.preventDefault(); try { const r = await api.post('/admin/hr-users', { email: m.email, name: m.name, permissions: m.permissions }); setM(null); setCreated({ ...r.data, email: m.email }); q.reload(); } catch (x) { ui.err(x); } };
  const savePerms = async (e) => { e.preventDefault(); try { await api.put(`/admin/hr-users/${m.id}/permissions`, { permissions: m.permissions, reason: m.reason }); ui.ok('Permissions updated'); setM(null); q.reload(); } catch (x) { ui.err(x); } };
  const status = async (u) => { const r = await ui.confirm({ title: u.isActive ? `Deactivate ${u.name}?` : `Activate ${u.name}?`, askReason: true, confirmText: u.isActive ? 'Deactivate' : 'Activate', danger: u.isActive }); if (!r) return; try { await api.post(`/admin/hr-users/${u.id}/status`, { active: !u.isActive, reason: r }); ui.ok('Updated'); q.reload(); } catch (x) { ui.err(x); } };
  return (<><PageHead title="HR accounts & permissions" sub="Only the Super Admin can create HR users and decide what each one may do"><button className="btn-primary" onClick={() => setM({ mode: 'create', email: '', name: '', permissions: ['employee.view', 'attendance.view_all', 'leave.view_all', 'reports.view'] })}>Add HR user</button></PageHead>
    <Alert tone="amber" msg="Permissions are enforced on the server. Removing a permission takes effect on the HR user's very next request." />
    <Card>{q.loading ? <Loading /> : <DataTable rows={q.data || []} empty="No HR users yet" columns={[{ key: 'name', label: 'Name', render: (u) => <div><div className="font-semibold">{u.name}</div><div className="text-xs text-slate-500">{u.email}</div></div> }, { key: 'employeeCode', label: 'ID' }, { key: 'permissions', label: 'Permissions', render: (u) => <Pill tone="blue">{u.permissions.length} of {cat.data?.all.length || '…'}</Pill> }, { key: 'lastLoginAt', label: 'Last login', render: (u) => (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never') }, { key: 'isActive', label: 'Status', render: (u) => <Pill tone={u.isActive ? 'green' : 'red'}>{u.isActive ? 'Active' : 'Inactive'}</Pill> }, { key: 'x', label: '', render: (u) => <div className="flex gap-1"><button className="btn-ghost btn-sm" onClick={() => setM({ mode: 'edit', id: u.id, name: u.name, permissions: u.permissions, reason: '' })}><ShieldCheck size={13} />Permissions</button><button className="btn-ghost btn-sm" onClick={() => status(u)}>{u.isActive ? 'Deactivate' : 'Activate'}</button></div> }]} />}</Card>
    {m && cat.data && (<Modal xwide title={m.mode === 'create' ? 'Add HR user' : `Permissions – ${m.name}`} onClose={() => setM(null)}><form onSubmit={m.mode === 'create' ? create : savePerms} className="space-y-4">
      {m.mode === 'create' && <div className="grid gap-3 sm:grid-cols-2"><Field label="Full name"><input required minLength={2} className="inp" value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} /></Field><Field label="Email (login)"><input type="email" required className="inp" value={m.email} onChange={(e) => setM({ ...m, email: e.target.value })} /></Field></div>}
      <Matrix groups={cat.data.groups} value={m.permissions} onChange={(p) => setM({ ...m, permissions: p })} />
      {m.mode === 'edit' && <Field label="Reason for this change (audit trail)"><input required minLength={3} className="inp" value={m.reason} onChange={(e) => setM({ ...m, reason: e.target.value })} /></Field>}<button className="btn-primary w-full">{m.mode === 'create' ? 'Create HR user' : 'Save permissions'}</button></form></Modal>)}
    {created && (<Modal title="HR user created" onClose={() => setCreated(null)}><p className="text-sm">Login: <b>{created.email}</b> ({created.employeeCode})</p><div className="mt-2 text-sm">Temporary password (shown only once):</div><div className="my-2 select-all rounded-xl bg-amber-50 p-3 font-mono text-sm dark:bg-amber-900/30">{created.temporaryPassword}</div><Alert tone="amber" msg={created.note} /></Modal>)}</>);
}
