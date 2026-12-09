import { useState } from 'react';
import api from '../api.js';
import { useFetch } from '../hooks.js';
import { useUI } from '../context.jsx';
import { Card, PageHead, Tabs, Loading, Modal, Field, StatePill, DataTable, MonthNav } from '../components/ui.jsx';
import { fmtDate, today, curMonth } from '../lib.js';

export default function MyLeaves() {
  const ui = useUI(); const year = new Date().getFullYear(); const [tab, setTab] = useState('list'); const [month, setMonth] = useState(curMonth());
  const types = useFetch('/leaves/types'); const bal = useFetch('/leaves/balance', { year }); const list = useFetch('/leaves'); const cal = useFetch('/leaves/calendar', { month });
  const [modal, setModal] = useState(false); const [f, setF] = useState({ leaveTypeId: '', startDate: today(), endDate: today(), dayType: 'FULL', reason: '' });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === 'dayType' && e.target.value === 'HALF' ? { endDate: x.startDate } : {}), ...(k === 'startDate' && x.dayType === 'HALF' ? { endDate: e.target.value } : {}) }));
  const submit = async (e) => {
    e.preventDefault();
    try { await api.post('/leaves', { ...f, leaveTypeId: Number(f.leaveTypeId) }); ui.ok('Leave request sent for approval'); setModal(false); list.reload(); bal.reload(); } catch (x) { ui.err(x); }
  };
  const cancel = async (l) => { if (!(await ui.confirm({ title: 'Cancel this leave request?', confirmText: 'Cancel leave', danger: true }))) return; try { await api.post(`/leaves/${l.id}/cancel`); ui.ok('Cancelled'); list.reload(); bal.reload(); } catch (x) { ui.err(x); } };
  return (<>
    <PageHead title="My Leaves" sub="Apply, track and cancel leave"><button className="btn-primary" onClick={() => { setF({ leaveTypeId: types.data?.[0]?.id || '', startDate: today(), endDate: today(), dayType: 'FULL', reason: '' }); setModal(true); }}>Apply for leave</button></PageHead>
    <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{(bal.data || []).map((b) => (<Card key={b.leaveTypeId} className="p-4"><div className="text-xs font-semibold text-slate-500">{b.name} <span className="font-normal">({b.isPaid ? 'paid' : 'unpaid'})</span></div>
      <div className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">{b.unlimited ? '∞' : b.available}<span className="text-sm font-semibold text-slate-400">{b.unlimited ? '' : ` / ${b.quota + b.carriedForward}`}</span></div><div className="text-xs text-slate-500">Used {b.used} · Pending {b.pending}{b.carriedForward ? ` · Carried ${b.carriedForward}` : ''}</div></Card>))}</div>
    <Tabs value={tab} onChange={setTab} tabs={[['list', 'My requests'], ['calendar', 'Leave calendar']]} />
    {tab === 'list' && <Card>{list.loading ? <Loading /> : <DataTable rows={list.data || []} empty="No leave requests yet" columns={[{ key: 'startDate', label: 'From', render: (r) => fmtDate(r.startDate) }, { key: 'endDate', label: 'To', render: (r) => fmtDate(r.endDate) }, { key: 'days', label: 'Days' }, { key: 'category', label: 'Type' }, { key: 'dayType', label: 'Day type' }, { key: 'reason', label: 'Reason' }, { key: 'status', label: 'Status', render: (r) => <StatePill value={r.status} /> }, { key: 'reviewNote', label: 'HR note' }, { key: 'x', label: '', render: (r) => r.status === 'PENDING' && <button className="btn-ghost btn-sm" onClick={() => cancel(r)}>Cancel</button> }]} />}</Card>}
    {tab === 'calendar' && (<><div className="mb-3"><MonthNav month={month} setMonth={setMonth} /></div><Card>{cal.loading ? <Loading /> : <DataTable rows={cal.data || []} empty="No leave this month" columns={[{ key: 'category', label: 'Type' }, { key: 'startDate', label: 'From', render: (r) => fmtDate(r.startDate) }, { key: 'endDate', label: 'To', render: (r) => fmtDate(r.endDate) }, { key: 'status', label: 'Status', render: (r) => <StatePill value={r.status} /> }]} />}</Card></>)}
    {modal && (<Modal title="Apply for leave" onClose={() => setModal(false)}><form onSubmit={submit} className="space-y-3">
      <Field label="Leave type"><select required className="inp" value={f.leaveTypeId} onChange={set('leaveTypeId')}>{(types.data || []).map((t) => <option key={t.id} value={t.id}>{t.name}{t.isPaid ? '' : ' (unpaid)'}</option>)}</select></Field>
      <Field label="Duration"><select className="inp" value={f.dayType} onChange={set('dayType')}><option value="FULL">Full day(s)</option><option value="HALF">Half day</option></select></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="From"><input type="date" required className="inp" value={f.startDate} onChange={set('startDate')} /></Field><Field label="To"><input type="date" required disabled={f.dayType === 'HALF'} min={f.startDate} className="inp" value={f.endDate} onChange={set('endDate')} /></Field></div>
      <Field label="Reason"><textarea required minLength={3} rows={3} className="inp" value={f.reason} onChange={set('reason')} /></Field><button className="btn-primary w-full">Submit</button></form></Modal>)}
  </>);
}
