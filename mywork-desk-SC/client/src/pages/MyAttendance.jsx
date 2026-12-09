import { useState } from 'react';
import { LogIn, LogOut } from 'lucide-react';
import api from '../api.js';
import { useFetch } from '../hooks.js';
import { useUI } from '../context.jsx';
import { Card, Badge, PageHead, MonthNav, Tabs, Loading, Modal, Field, StatePill, DataTable, StatCard } from '../components/ui.jsx';
import { curMonth, fmtTime, fmtDate, STATUS, STATUS_KEYS, today } from '../lib.js';

export function CalendarGrid({ days, onPick }) {
  const first = days[0]?.dow ?? 0;
  return (<div><div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-slate-500">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}</div>
    <div className="mt-1 grid grid-cols-7 gap-1">{Array.from({ length: first }).map((_, i) => <div key={`b${i}`} />)}
      {days.map((d) => { const s = STATUS[d.status]; return (<button key={d.date} type="button" disabled={!onPick} onClick={() => onPick?.(d)} title={d.holiday || s?.label || ''} className={`min-h-16 rounded-xl border border-slate-200 p-1.5 text-left dark:border-slate-700 ${s ? s.bg : 'bg-white dark:bg-slate-800'} ${onPick ? 'hover:ring-2 hover:ring-navy-300' : ''}`}>
        <div className="text-xs font-bold">{Number(d.date.slice(8))}</div>{s && <div className={`text-[10px] font-semibold leading-tight ${s.text}`}>{s.label}</div>}{d.isLate && <div className="text-[10px] font-semibold text-amber-700">Late</div>}{d.holiday && <div className="truncate text-[10px] text-purple-700">{d.holiday}</div>}</button>); })}</div>
    <div className="mt-3 flex flex-wrap gap-2 text-xs">{STATUS_KEYS.map((k) => <span key={k} className="flex items-center gap-1"><i className="inline-block h-3 w-3 rounded" style={{ background: STATUS[k].hex }} />{STATUS[k].label}</span>)}</div></div>);
}

export default function MyAttendance() {
  const ui = useUI(); const [tab, setTab] = useState('today'); const [month, setMonth] = useState(curMonth());
  const todayQ = useFetch('/attendance/today'); const monthQ = useFetch('/attendance/month', { month }); const corr = useFetch('/attendance/corrections/mine');
  const [modal, setModal] = useState(null); const [busy, setBusy] = useState(false);
  const act = async (path, ok) => { setBusy(true); try { await api.post(path); ui.ok(ok); todayQ.reload(); monthQ.reload(); } catch (e) { ui.err(e); } finally { setBusy(false); } };
  const rec = todayQ.data?.record; const s = monthQ.data?.summary;
  const submit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { await api.post('/attendance/corrections', { date: f.date, requestedStatus: f.requestedStatus, requestedIn: f.requestedIn || null, requestedOut: f.requestedOut || null, reason: f.reason }); ui.ok('Correction request submitted'); setModal(null); corr.reload(); } catch (x) { ui.err(x); }
  };
  const cancel = async (c) => { if (!(await ui.confirm({ title: 'Cancel this request?', confirmText: 'Cancel request', danger: true }))) return; try { await api.post(`/attendance/corrections/${c.id}/cancel`); ui.ok('Cancelled'); corr.reload(); } catch (x) { ui.err(x); } };
  return (<>
    <PageHead title="My Attendance" sub="Check in, view your month and request corrections" />
    <Tabs value={tab} onChange={setTab} tabs={[['today', 'Today'], ['month', 'Calendar'], ['corrections', 'Corrections']]} />
    {tab === 'today' && (todayQ.loading ? <Loading /> : (
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-6"><div className="text-sm text-slate-500">{fmtDate(todayQ.data.date)}</div>
          <div className="my-3 flex items-center gap-3"><div className="text-3xl font-extrabold text-navy-800 dark:text-white">{rec?.checkIn ? fmtTime(rec.checkIn) : '--:--'}</div>{rec?.status && <Badge status={rec.status} />}</div>
          <div className="text-sm text-slate-500">Check-out: {rec?.checkOut ? fmtTime(rec.checkOut) : '--'}</div>
          <div className="mt-5 flex gap-2"><button className="btn-primary" disabled={busy || !!rec?.checkIn} onClick={() => act('/attendance/check-in', 'Checked in')}><LogIn size={16} />Check in</button><button className="btn-ghost" disabled={busy || !rec?.checkIn || !!rec?.checkOut} onClick={() => act('/attendance/check-out', 'Checked out')}><LogOut size={16} />Check out</button></div></Card>
        <Card className="p-6"><h2 className="mb-2 font-bold">Your rules</h2><ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300"><li>Office hours: {todayQ.data.rules.officeStart} – {todayQ.data.rules.officeEnd}</li><li>Late after: {todayQ.data.rules.lateThreshold}</li><li>Late marks allowed per month: {todayQ.data.rules.lateAllowance} (after that the day counts as a half day)</li></ul></Card>
      </div>))}
    {tab === 'month' && (<><div className="mb-3"><MonthNav month={month} setMonth={setMonth} /></div>
      {s && <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6"><StatCard title="Present" value={s.present} /><StatCard title="Absent" value={s.absent} tone="red" /><StatCard title="Half days" value={s.half} tone="amber" /><StatCard title="Late marks" value={`${s.lates}/${s.lateAllowance}`} tone="amber" /><StatCard title="Paid leave" value={s.paidLeave} /><StatCard title="Unpaid leave" value={s.unpaidLeave} /></div>}
      <Card className="p-4">{monthQ.loading ? <Loading /> : <CalendarGrid days={monthQ.data.days} onPick={(d) => d.date <= today() && d.status !== 'NOT_EMPLOYED' && setModal({ date: d.date })} />}<p className="mt-3 text-xs text-slate-500">Tip: tap a past day to request a correction.</p></Card></>)}
    {tab === 'corrections' && (<Card><div className="flex justify-end p-3"><button className="btn-primary btn-sm" onClick={() => setModal({ date: today() })}>New request</button></div>
      <DataTable rows={corr.data || []} empty="No correction requests yet" columns={[{ key: 'date', label: 'Date', render: (r) => fmtDate(r.date) }, { key: 'requestedStatus', label: 'Requested', render: (r) => <Badge status={r.requestedStatus} /> }, { key: 'requestedIn', label: 'In / Out', render: (r) => `${r.requestedIn || '-'} / ${r.requestedOut || '-'}` }, { key: 'reason', label: 'Reason' }, { key: 'status', label: 'Status', render: (r) => <StatePill value={r.status} /> }, { key: 'reviewNote', label: 'HR note' }, { key: 'x', label: '', render: (r) => r.status === 'PENDING' && <button className="btn-ghost btn-sm" onClick={() => cancel(r)}>Cancel</button> }]} /></Card>)}
    {modal && (<Modal title="Request attendance correction" onClose={() => setModal(null)}><form onSubmit={submit} className="space-y-3">
      <Field label="Date"><input name="date" type="date" required max={today()} defaultValue={modal.date} className="inp" /></Field>
      <Field label="Correct status"><select name="requestedStatus" className="inp" defaultValue="PRESENT">{STATUS_KEYS.map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}</select></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Check-in"><input name="requestedIn" type="time" className="inp" /></Field><Field label="Check-out"><input name="requestedOut" type="time" className="inp" /></Field></div>
      <Field label="Reason"><textarea name="reason" required minLength={3} rows={3} className="inp" /></Field><button className="btn-primary w-full">Submit request</button></form></Modal>)}
  </>);
}
