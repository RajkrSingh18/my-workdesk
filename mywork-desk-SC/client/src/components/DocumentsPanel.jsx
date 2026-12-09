import { useRef, useState } from 'react';
import { Download, Upload, Trash2, RefreshCw, History, MessageSquare } from 'lucide-react';
import api, { download } from '../api.js';
import { useFetch } from '../hooks.js';
import { useAuth, useUI } from '../context.jsx';
import { Card, DataTable, Loading, Modal, Field, Pill } from './ui.jsx';
import { fmtDate, fmtDateTime } from '../lib.js';

/** Used by employees (own documents) and by HR (userId = the employee being managed). */
export default function DocumentsPanel({ userId }) {
  const { user } = useAuth(); const ui = useUI(); const staff = user.role !== 'EMPLOYEE';
  const cats = useFetch('/documents/categories'); const docs = useFetch('/documents', staff ? { userId } : {}, [userId]);
  const [modal, setModal] = useState(false); const [hist, setHist] = useState(null); const [busy, setBusy] = useState(false); const replaceRef = useRef(); const [replaceFor, setReplaceFor] = useState(null);
  const upload = async (e) => {
    e.preventDefault(); const fd = new FormData(e.target); if (staff) fd.append('userId', userId);
    if (!fd.get('expiryDate')) fd.delete('expiryDate'); if (staff) fd.set('hrOnly', fd.get('hrOnly') ? 'true' : 'false');
    setBusy(true); try { await api.post('/documents', fd); ui.ok('Document uploaded'); setModal(false); docs.reload(); } catch (x) { ui.err(x); } finally { setBusy(false); }
  };
  const replace = async (e) => { const file = e.target.files[0]; e.target.value = ''; if (!file || !replaceFor) return; const fd = new FormData(); fd.append('file', file); try { await api.post(`/documents/${replaceFor.id}/replace`, fd); ui.ok('File replaced (old version kept in history)'); docs.reload(); } catch (x) { ui.err(x); } };
  const del = async (d) => { if (!(await ui.confirm({ title: `Delete "${d.title}"?`, message: 'The document is hidden from lists. This action is recorded in the audit trail.', confirmText: 'Delete', danger: true }))) return; try { await api.delete(`/documents/${d.id}`); ui.ok('Deleted'); docs.reload(); } catch (x) { ui.err(x); } };
  const reqUpd = async (d) => { const note = await ui.confirm({ title: 'Request an update', message: 'Tell HR what needs to change in this document.', askReason: true, confirmText: 'Send request' }); if (!note) return; try { await api.post(`/documents/${d.id}/request-update`, { note }); ui.ok('Request sent to HR'); docs.reload(); } catch (x) { ui.err(x); } };
  const versions = async (d) => { try { setHist({ doc: d, rows: (await api.get(`/documents/${d.id}/versions`)).data }); } catch (x) { ui.err(x); } };
  const canWrite = (d) => staff || d.uploadedById === user.id;
  return (<Card>
    <input ref={replaceRef} type="file" hidden onChange={replace} accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xlsx" />
    <div className="flex justify-end p-3"><button className="btn-primary btn-sm" onClick={() => setModal(true)}><Upload size={14} />Upload</button></div>
    {docs.loading ? <Loading /> : <DataTable rows={docs.data || []} searchKeys={['title', 'category', 'originalName']} empty="No documents yet" columns={[
      { key: 'title', label: 'Title', render: (d) => <div><div className="font-semibold">{d.title}</div><div className="text-xs text-slate-500">{d.originalName}</div></div> }, { key: 'category', label: 'Category' },
      { key: 'uploadedAt', label: 'Uploaded', render: (d) => fmtDate(d.uploadedAt) }, { key: 'expiryDate', label: 'Expiry', render: (d) => (d.expiryDate ? <Pill tone={d.expiryDate < new Date().toISOString().slice(0, 10) ? 'red' : 'slate'}>{fmtDate(d.expiryDate)}</Pill> : '-') },
      { key: 'flags', label: '', render: (d) => <span className="flex gap-1">{d.hrOnly && <Pill tone="purple">HR only</Pill>}{d.updateRequest && <Pill tone="amber">Update requested</Pill>}</span> },
      { key: 'a', label: '', render: (d) => (<div className="flex flex-wrap gap-1">
        <button className="btn-ghost btn-sm" title="Download" aria-label="Download" onClick={() => download(`/documents/${d.id}/download`, d.originalName).catch((x) => ui.err(x))}><Download size={14} /></button>
        <button className="btn-ghost btn-sm" title="Version history" aria-label="History" onClick={() => versions(d)}><History size={14} /></button>
        {canWrite(d) && <button className="btn-ghost btn-sm" title="Replace file" aria-label="Replace" onClick={() => { setReplaceFor(d); replaceRef.current.click(); }}><RefreshCw size={14} /></button>}
        {!staff && !canWrite(d) && <button className="btn-ghost btn-sm" title="Request update" aria-label="Request update" onClick={() => reqUpd(d)}><MessageSquare size={14} /></button>}
        {canWrite(d) && <button className="btn-ghost btn-sm text-red-600" title="Delete" aria-label="Delete" onClick={() => del(d)}><Trash2 size={14} /></button>}</div>) }]} />}
    {modal && (<Modal title="Upload document" onClose={() => setModal(false)}><form onSubmit={upload} className="space-y-3">
      <Field label="Category"><select name="category" className="inp" required>{(cats.data || []).map((c) => <option key={c}>{c}</option>)}</select></Field>
      <Field label="Title"><input name="title" required minLength={2} className="inp" /></Field>
      <Field label="Expiry date (optional)"><input name="expiryDate" type="date" className="inp" /></Field>
      {staff && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="hrOnly" />Visible to HR only (hidden from the employee)</label>}
      <Field label="File (PDF, JPG, PNG, DOC, DOCX, XLSX – max 10 MB)"><input name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xlsx" className="inp" /></Field>
      <button className="btn-primary w-full" disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button></form></Modal>)}
    {hist && (<Modal title={`History – ${hist.doc.title}`} onClose={() => setHist(null)}>{hist.rows.length ? hist.rows.map((v) => <div key={v.id} className="border-b border-slate-100 py-2 text-sm dark:border-slate-700"><b>{v.originalName}</b><div className="text-xs text-slate-500">Uploaded {fmtDateTime(v.uploadedAt)} · replaced {fmtDateTime(v.replacedAt)}</div></div>) : <p className="text-sm text-slate-500">This document has never been replaced.</p>}</Modal>)}
  </Card>);
}
