import { useState } from 'react';
import { Download, Eye } from 'lucide-react';
import { download, blobUrl } from '../api.js';
import { useFetch } from '../hooks.js';
import { useUI } from '../context.jsx';
import { Card, PageHead, Tabs, Loading, Modal, Money, StatePill, DataTable, KV, Alert } from '../components/ui.jsx';
import { fmtDate, monthLabel, curMonth } from '../lib.js';
import { MonthNav } from '../components/ui.jsx';

function Slip({ id, onClose }) {
  const ui = useUI(); const { data, loading } = useFetch(`/payroll/my/payslips/${id}`);
  const pdf = async () => { try { await download(`/payroll/my/payslips/${id}/pdf`, 'payslip.pdf'); } catch (e) { ui.err('Could not download the payslip'); } };
  const preview = async () => { try { window.open(await blobUrl(`/payroll/my/payslips/${id}/pdf`), '_blank', 'noopener'); } catch { ui.err('Could not open the preview'); } };
  return (<Modal wide title={data ? `Payslip – ${monthLabel(data.month)}` : 'Payslip'} onClose={onClose}>{loading || !data ? <Loading /> : (<>
    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">No. {data.payslipNo}{data.version > 1 && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800">Revised v{data.version}</span>}</div>
    <div className="grid gap-4 sm:grid-cols-2"><div><h4 className="mb-1 text-sm font-bold">Earnings</h4>{data.earnings.map((e, i) => <KV key={i} k={e.name} v={<Money value={e.amount} />} />)}<KV k="Gross earnings" v={<Money value={data.gross} />} /></div>
      <div><h4 className="mb-1 text-sm font-bold">Deductions</h4>{data.deductions.length ? data.deductions.map((e, i) => <KV key={i} k={e.name} v={<Money value={e.amount} />} />) : <p className="text-sm text-slate-500">None</p>}<KV k="Total deductions" v={<Money value={data.totalDeductions} />} /></div></div>
    <div className="mt-4 rounded-2xl bg-navy-800 p-4 text-white"><div className="text-xs text-navy-200">Net salary</div><div className="text-2xl font-extrabold"><Money value={data.net} /></div><div className="mt-1 text-xs text-navy-200">Paid <Money value={data.paid} /> · Pending <Money value={data.pending} /></div></div>
    {data.attendance && <div className="mt-3 text-xs text-slate-500">Working days {data.attendance.scheduled} · Present {data.attendance.present} · Absent {data.attendance.absent} · Paid leave {data.attendance.paidLeave} · Unpaid leave {data.attendance.unpaidLeave} · Half days {data.attendance.half}</div>}
    {data.payments.length > 0 && <div className="mt-3"><h4 className="mb-1 text-sm font-bold">Payments</h4>{data.payments.map((p) => <KV key={p.id} k={`${fmtDate(p.paidOn)} · ${p.mode || ''}`} v={<Money value={p.amount} />} />)}</div>}
    <div className="mt-4 flex gap-2"><button className="btn-primary" onClick={pdf}><Download size={16} />Download PDF</button><button className="btn-ghost" onClick={preview}><Eye size={16} />Preview</button></div></>)}</Modal>);
}

export default function MySalary() {
  const [tab, setTab] = useState('slips'); const [open, setOpen] = useState(null); const [month, setMonth] = useState(curMonth());
  const slips = useFetch('/payroll/my/payslips'); const est = useFetch('/payroll/my/estimate', { month }); const pays = useFetch('/payroll/my/payments'); const st = useFetch('/payroll/my/structure');
  return (<>
    <PageHead title="My Salary" sub="Published payslips, payments and salary history" />
    <Tabs value={tab} onChange={setTab} tabs={[['slips', 'Payslips'], ['estimate', 'This month (estimate)'], ['payments', 'Payment history'], ['history', 'Salary history']]} />
    {tab === 'slips' && <Card>{slips.loading ? <Loading /> : <DataTable rows={slips.data || []} empty="No payslip has been published for you yet" columns={[{ key: 'month', label: 'Month', render: (r) => monthLabel(r.month) }, { key: 'gross', label: 'Gross', render: (r) => <Money value={r.gross} /> }, { key: 'deductions', label: 'Deductions', render: (r) => <Money value={r.deductions} /> }, { key: 'net', label: 'Net', render: (r) => <b><Money value={r.net} /></b> }, { key: 'status', label: 'Payment', render: (r) => <StatePill value={r.status} /> }, { key: 'payslipNo', label: 'Payslip no.' }, { key: 'x', label: '', render: (r) => <button className="btn-ghost btn-sm" onClick={() => setOpen(r.id)}>View</button> }]} />}</Card>}
    {tab === 'estimate' && (<><div className="mb-3"><MonthNav month={month} setMonth={setMonth} /></div>{est.loading ? <Loading /> : !est.data?.available ? <Alert tone="amber" msg={est.data?.reason || 'Not available'} /> : (<Card className="p-5"><Alert tone="amber" msg="This is an estimate only, not a payslip. Final amounts appear when HR publishes your payslip." />
      <div className="grid gap-4 sm:grid-cols-2"><div>{est.data.earnings.map((e, i) => <KV key={i} k={e.name} v={<Money value={e.amount} />} />)}<KV k="Gross" v={<Money value={est.data.gross} />} /></div><div>{est.data.deductions.length ? est.data.deductions.map((e, i) => <KV key={i} k={e.name} v={<Money value={e.amount} />} />) : <p className="text-sm text-slate-500">No deductions so far</p>}<KV k="Total deductions" v={<Money value={est.data.totalDeductions} />} /></div></div>
      <div className="mt-3 text-xl font-extrabold text-navy-800 dark:text-white">Estimated net: <Money value={est.data.net} /></div></Card>)}</>)}
    {tab === 'payments' && <Card>{pays.loading ? <Loading /> : <DataTable rows={pays.data || []} empty="No payments recorded yet" columns={[{ key: 'paidOn', label: 'Paid on', render: (r) => fmtDate(r.paidOn) }, { key: 'month', label: 'For', render: (r) => monthLabel(r.month) }, { key: 'amount', label: 'Amount', render: (r) => <Money value={r.amount} /> }, { key: 'mode', label: 'Mode' }, { key: 'reference', label: 'Reference' }]} />}</Card>}
    {tab === 'history' && <Card>{st.loading ? <Loading /> : <DataTable rows={st.data || []} empty="No salary history" columns={[{ key: 'effectiveFrom', label: 'Effective from', render: (r) => fmtDate(r.effectiveFrom) }, { key: 'previousGross', label: 'Previous', render: (r) => (r.previousGross ? <Money value={r.previousGross} /> : '-') }, { key: 'monthlyGross', label: 'Monthly gross', render: (r) => <b><Money value={r.monthlyGross} /></b> }, { key: 'c', label: 'Components', render: (r) => r.components.filter((c) => c.type === 'EARNING').map((c) => c.name).join(', ') }]} />}</Card>}
    {open && <Slip id={open} onClose={() => setOpen(null)} />}
  </>);
}
