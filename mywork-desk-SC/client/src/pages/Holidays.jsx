import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import api from '../api.js';
import { useFetch } from '../hooks.js';
import { useAuth, useUI } from '../context.jsx';
import { Card, PageHead, Loading, Modal, Field, DataTable } from '../components/ui.jsx';
import { fmtDate, can } from '../lib.js';

export default function Holidays() {
  const { user } = useAuth(); const ui = useUI(); const q = useFetch('/holidays'); const [m, setM] = useState(null); const manage = can(user, 'holiday.manage');
  const save = async (e) => { e.preventDefault(); const b = { name: m.name, date: m.date, description: m.description || '' }; try { m.id ? await api.put(`/holidays/${m.id}`, b) : await api.post('/holidays', b); ui.ok('Saved'); setM(null); q.reload(); } catch (x) { ui.err(x); } };
  const del = async (h) => { if (!(await ui.confirm({ title: `Delete ${h.name}?`, message: 'Attendance and payroll of that day will treat it as a normal working day again.', danger: true, confirmText: 'Delete' }))) return; try { await api.delete(`/holidays/${h.id}`); q.reload(); } catch (x) { ui.err(x); } };
  const upcoming = (q.data || []).filter((h) => h.date >= new Date().toISOString().slice(0, 10)).length;
  return (<><PageHead title="Company Holidays" sub={`${upcoming} upcoming`}>{manage && <button className="btn-primary" onClick={() => setM({ name: '', date: '', description: '' })}>Add holiday</button>}</PageHead>
    <Card>{q.loading ? <Loading /> : <DataTable rows={q.data || []} searchKeys={['name']} empty="No holidays added yet" columns={[{ key: 'date', label: 'Date', sortable: true, render: (h) => fmtDate(h.date) }, { key: 'name', label: 'Holiday' }, { key: 'description', label: 'Notes' }, ...(manage ? [{ key: 'x', label: '', render: (h) => (<div className="flex gap-1"><button className="btn-ghost btn-sm" aria-label="Edit" onClick={() => setM(h)}><Pencil size={14} /></button><button className="btn-ghost btn-sm text-red-600" aria-label="Delete" onClick={() => del(h)}><Trash2 size={14} /></button></div>) }] : [])]} />}</Card>
    {m && (<Modal title={m.id ? 'Edit holiday' : 'Add holiday'} onClose={() => setM(null)}><form onSubmit={save} className="space-y-3"><Field label="Name"><input required minLength={2} className="inp" value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} /></Field><Field label="Date"><input type="date" required className="inp" value={m.date} onChange={(e) => setM({ ...m, date: e.target.value })} /></Field><Field label="Notes"><input className="inp" value={m.description || ''} onChange={(e) => setM({ ...m, description: e.target.value })} /></Field><button className="btn-primary w-full">Save</button></form></Modal>)}</>);
}
