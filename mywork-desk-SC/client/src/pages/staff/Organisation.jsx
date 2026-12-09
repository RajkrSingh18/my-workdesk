import { useState } from 'react';
import api from '../../api.js';
import { useFetch } from '../../hooks.js';
import { useAuth, useUI } from '../../context.jsx';
import { Card, PageHead, Tabs, Loading, Modal, Field, Pill, DataTable } from '../../components/ui.jsx';
import { can } from '../../lib.js';

function Simple({ kind, title, fields, columns }) {
  const { user } = useAuth(); const ui = useUI(); const q = useFetch(`/org/${kind}`); const [m, setM] = useState(null); const manage = can(user, 'department.manage');
  const stats = useFetch(kind === 'departments' ? '/org/departments/stats' : null);
  const save = async (e) => { e.preventDefault(); const b = { ...m }; delete b.id; delete b.employees; delete b.department; delete b.createdAt; delete b.updatedAt; for (const k of ['departmentId']) if (k in b) b[k] = b[k] === '' || b[k] == null ? null : Number(b[k]); try { m.id ? await api.put(`/org/${kind}/${m.id}`, b) : await api.post(`/org/${kind}`, b); ui.ok('Saved'); setM(null); q.reload(); stats.reload?.(); } catch (x) { ui.err(x); } };
  const depts = useFetch('/org/departments');
  return (<Card><div className="flex justify-end p-3">{manage && <button className="btn-primary btn-sm" onClick={() => setM(fields.blank)}>Add {title}</button>}</div>
    {q.loading ? <Loading /> : <DataTable rows={q.data || []} searchKeys={['name']} columns={[...columns(stats.data), ...(manage ? [{ key: 'x', label: '', render: (r) => <button className="btn-ghost btn-sm" onClick={() => setM({ ...r })}>Edit</button> }] : [])]} />}
    {m && (<Modal title={`${m.id ? 'Edit' : 'Add'} ${title}`} onClose={() => setM(null)}><form onSubmit={save} className="space-y-3">
      <Field label="Name"><input required minLength={2} className="inp" value={m.name || ''} onChange={(e) => setM({ ...m, name: e.target.value })} /></Field>
      {kind === 'departments' && <Field label="Code"><input className="inp" value={m.code || ''} onChange={(e) => setM({ ...m, code: e.target.value })} /></Field>}
      {kind === 'designations' && <Field label="Department"><select className="inp" value={m.departmentId ?? ''} onChange={(e) => setM({ ...m, departmentId: e.target.value })}><option value="">Any</option>{(depts.data || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>}
      {kind === 'shifts' && <div className="grid grid-cols-3 gap-2"><Field label="Start"><input type="time" required className="inp" value={m.officeStart || ''} onChange={(e) => setM({ ...m, officeStart: e.target.value })} /></Field><Field label="End"><input type="time" required className="inp" value={m.officeEnd || ''} onChange={(e) => setM({ ...m, officeEnd: e.target.value })} /></Field><Field label="Late after"><input type="time" required className="inp" value={m.lateThreshold || ''} onChange={(e) => setM({ ...m, lateThreshold: e.target.value })} /></Field></div>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={m.isActive ?? true} onChange={(e) => setM({ ...m, isActive: e.target.checked })} />Active</label><button className="btn-primary w-full">Save</button></form></Modal>)}</Card>);
}

export default function Organisation() {
  const [tab, setTab] = useState('departments');
  const active = (r) => <Pill tone={r.isActive ? 'green' : 'slate'}>{r.isActive ? 'Active' : 'Inactive'}</Pill>;
  return (<><PageHead title="Departments & Roles" sub="Departments, designations and shifts" /><Tabs value={tab} onChange={setTab} tabs={[['departments', 'Departments'], ['designations', 'Designations'], ['shifts', 'Shifts']]} />
    {tab === 'departments' && <Simple kind="departments" title="department" fields={{ blank: { name: '', code: '', isActive: true } }} columns={(stats) => [{ key: 'name', label: 'Department' }, { key: 'code', label: 'Code' }, { key: 'employees', label: 'Employees', render: (r) => { const s = (stats || []).find((x) => x.departmentId === r.id); return s ? `${s.active} active / ${s.total}` : r.employees; } }, { key: 'isActive', label: 'Status', render: active }]} />}
    {tab === 'designations' && <Simple kind="designations" title="designation" fields={{ blank: { name: '', departmentId: '', isActive: true } }} columns={() => [{ key: 'name', label: 'Designation' }, { key: 'dept', label: 'Department', render: (r) => r.department?.name || 'Any' }, { key: 'isActive', label: 'Status', render: active }]} />}
    {tab === 'shifts' && <Simple kind="shifts" title="shift" fields={{ blank: { name: '', officeStart: '09:30', officeEnd: '18:30', lateThreshold: '09:45', isActive: true } }} columns={() => [{ key: 'name', label: 'Shift' }, { key: 't', label: 'Hours', render: (r) => `${r.officeStart} – ${r.officeEnd}` }, { key: 'lateThreshold', label: 'Late after' }, { key: 'isActive', label: 'Status', render: active }]} />}</>);
}
