import { useState } from 'react';
import api from '../api.js';
import { useFetch } from '../hooks.js';
import { useUI } from '../context.jsx';
import { Card, PageHead, Loading, KV, Field, Modal, StatePill, DataTable, Alert } from '../components/ui.jsx';
import { fmtDate, label } from '../lib.js';

const FIELDS = [['name', 'Full name'], ['dob', 'Date of birth (YYYY-MM-DD)'], ['bankName', 'Bank name'], ['bankAccount', 'Bank account number'], ['ifsc', 'IFSC'], ['pan', 'PAN']];
export default function MyProfile() {
  const ui = useUI(); const { data: p, loading, reload } = useFetch('/me/profile'); const reqs = useFetch('/me/change-requests');
  const [edit, setEdit] = useState(null); const [chg, setChg] = useState(null);
  if (loading) return <Loading />;
  const save = async (e) => { e.preventDefault(); try { await api.put('/me/profile', edit); ui.ok('Profile updated'); setEdit(null); reload(); } catch (x) { ui.err(x); } };
  const send = async (e) => { e.preventDefault(); try { await api.post('/me/change-requests', chg); ui.ok('Request sent to HR'); setChg(null); reqs.reload(); } catch (x) { ui.err(x); } };
  return (<>
    <PageHead title="My Profile" sub="Your personal and professional information"><button className="btn-ghost" onClick={() => setEdit({ phone: p.phone || '', address: p.address || '', emergencyName: p.emergencyName || '', emergencyPhone: p.emergencyPhone || '' })}>Edit contact details</button><button className="btn-primary" onClick={() => setChg({ field: 'name', newValue: '', reason: '' })}>Request a change</button></PageHead>
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="p-5"><h2 className="mb-2 font-bold">Personal</h2><KV k="Full name" v={p.name} /><KV k="Email" v={p.email} /><KV k="Phone" v={p.phone} /><KV k="Address" v={p.address} /><KV k="Date of birth" v={p.dob && fmtDate(p.dob)} /><KV k="Emergency contact" v={[p.emergencyName, p.emergencyPhone].filter(Boolean).join(' · ')} /></Card>
      <Card className="p-5"><h2 className="mb-2 font-bold">Professional <span className="text-xs font-normal text-slate-500">(managed by HR)</span></h2><KV k="Employee ID" v={p.employeeCode} /><KV k="Department" v={p.department} /><KV k="Designation" v={p.designation} /><KV k="Reporting manager" v={p.managerName} /><KV k="Employment type" v={label(p.employmentType)} /><KV k="Work location" v={p.workLocation} /><KV k="Shift" v={p.shift || `${p.officeStart} – ${p.officeEnd}`} /><KV k="Joining date" v={p.joinDate && fmtDate(p.joinDate)} /><KV k="Exit date" v={p.exitDate && fmtDate(p.exitDate)} /></Card>
      <Card className="p-5"><h2 className="mb-2 font-bold">Payment details</h2><KV k="Bank" v={p.bankName} /><KV k="Account" v={p.bankAccountMasked} /><KV k="IFSC" v={p.ifsc} /><KV k="PAN" v={p.panMasked} /><p className="mt-2 text-xs text-slate-500">Sensitive fields are masked. To change them, use "Request a change".</p></Card>
      <Card><div className="p-5 pb-0"><h2 className="font-bold">My change requests</h2></div><DataTable rows={reqs.data || []} pageSize={5} empty="No requests" columns={[{ key: 'field', label: 'Field', render: (r) => label(r.field) }, { key: 'status', label: 'Status', render: (r) => <StatePill value={r.status} /> }, { key: 'reviewNote', label: 'Note' }]} /></Card>
    </div>
    {edit && (<Modal title="Edit contact details" onClose={() => setEdit(null)}><form onSubmit={save} className="space-y-3">{[['phone', 'Phone'], ['address', 'Address'], ['emergencyName', 'Emergency contact name'], ['emergencyPhone', 'Emergency contact phone']].map(([k, l]) => <Field key={k} label={l}><input className="inp" value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>)}<button className="btn-primary w-full">Save</button></form></Modal>)}
    {chg && (<Modal title="Request a change" onClose={() => setChg(null)}><form onSubmit={send} className="space-y-3"><Alert tone="amber" msg="HR will review this request. Salary, designation, department and joining date can only be changed by HR." />
      <Field label="Field"><select className="inp" value={chg.field} onChange={(e) => setChg({ ...chg, field: e.target.value })}>{FIELDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field><Field label="New value"><input required className="inp" value={chg.newValue} onChange={(e) => setChg({ ...chg, newValue: e.target.value })} /></Field><Field label="Reason"><textarea className="inp" rows={2} value={chg.reason} onChange={(e) => setChg({ ...chg, reason: e.target.value })} /></Field><button className="btn-primary w-full">Send request</button></form></Modal>)}
  </>);
}
