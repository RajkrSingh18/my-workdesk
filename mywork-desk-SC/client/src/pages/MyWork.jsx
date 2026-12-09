import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import api from '../api.js';
import { useFetch } from '../hooks.js';
import { useUI } from '../context.jsx';
import { Card, PageHead, Loading, Modal, Field, StatePill, DataTable } from '../components/ui.jsx';
import { fmtDate, today, label } from '../lib.js';

export default function MyWork() {
  const ui = useUI(); const { data, loading, reload } = useFetch('/worklogs'); const [m, setM] = useState(null);
  const open = (w) => setM(w ? { ...w } : { workDate: today(), title: '', description: '', startTime: '', endTime: '', status: 'PENDING', notes: '' });
  const save = async (e) => { e.preventDefault(); const b = { workDate: m.workDate, title: m.title, description: m.description || '', startTime: m.startTime || '', endTime: m.endTime || '', status: m.status, notes: m.notes || '' };
    try { m.id ? await api.put(`/worklogs/${m.id}`, b) : await api.post('/worklogs', b); ui.ok('Saved'); setM(null); reload(); } catch (x) { ui.err(x); } };
  const del = async (w) => { if (!(await ui.confirm({ title: 'Delete this work log?', danger: true, confirmText: 'Delete' }))) return; try { await api.delete(`/worklogs/${w.id}`); ui.ok('Deleted'); reload(); } catch (x) { ui.err(x); } };
  const f = (k) => (e) => setM((x) => ({ ...x, [k]: e.target.value }));
  return (<>
    <PageHead title="My Work" sub="Daily work log"><button className="btn-primary" onClick={() => open()}>Add work entry</button></PageHead>
    <Card>{loading ? <Loading /> : <DataTable rows={data || []} searchKeys={['title', 'description']} empty="No work entries yet" columns={[{ key: 'workDate', label: 'Date', sortable: true, render: (r) => fmtDate(r.workDate) }, { key: 'title', label: 'Work', render: (r) => <div><div className="font-semibold">{r.title}</div><div className="max-w-md truncate text-xs text-slate-500">{r.description}</div></div> }, { key: 't', label: 'Time', render: (r) => [r.startTime, r.endTime].filter(Boolean).join(' – ') || '-' }, { key: 'status', label: 'Status', render: (r) => <StatePill value={r.status} /> }, { key: 'reviewStatus', label: 'HR review', render: (r) => <div><StatePill value={r.reviewStatus} />{r.reviewNote && <div className="text-xs text-slate-500">{r.reviewNote}</div>}</div> }, { key: 'x', label: '', render: (r) => r.reviewStatus !== 'APPROVED' && (<div className="flex gap-1"><button className="btn-ghost btn-sm" aria-label="Edit" onClick={() => open(r)}><Pencil size={14} /></button><button className="btn-ghost btn-sm text-red-600" aria-label="Delete" onClick={() => del(r)}><Trash2 size={14} /></button></div>) }]} />}</Card>
    {m && (<Modal wide title={m.id ? 'Edit work entry' : 'Add work entry'} onClose={() => setM(null)}><form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <Field label="Date"><input type="date" required className="inp" value={m.workDate} onChange={f('workDate')} /></Field><Field label="Status"><select className="inp" value={m.status} onChange={f('status')}>{['PENDING', 'IN_PROGRESS', 'COMPLETED'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></Field>
      <div className="sm:col-span-2"><Field label="Title"><input required minLength={2} className="inp" value={m.title} onChange={f('title')} /></Field></div>
      <Field label="Start time"><input type="time" className="inp" value={m.startTime || ''} onChange={f('startTime')} /></Field><Field label="End time"><input type="time" className="inp" value={m.endTime || ''} onChange={f('endTime')} /></Field>
      <div className="sm:col-span-2"><Field label="Description"><textarea rows={4} className="inp" value={m.description || ''} onChange={f('description')} /></Field></div>
      <div className="sm:col-span-2"><button className="btn-primary w-full">Save</button></div></form></Modal>)}
  </>);
}
