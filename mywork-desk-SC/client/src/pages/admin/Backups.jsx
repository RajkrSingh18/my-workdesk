import { useState } from 'react';
import { DatabaseBackup, Download, ShieldCheck, RotateCcw } from 'lucide-react';
import api, { download } from '../../api.js';
import { useFetch } from '../../hooks.js';
import { useAuth, useUI } from '../../context.jsx';
import { Card, PageHead, Loading, Modal, Field, StatePill, DataTable, Alert } from '../../components/ui.jsx';
import { fmtDateTime } from '../../lib.js';

const kb = (n) => (n ? `${(n / 1024).toFixed(1)} KB` : '-');
export default function Backups() {
  const { user } = useAuth(); const ui = useUI(); const q = useFetch('/admin/backups'); const [busy, setBusy] = useState(false); const [rs, setRs] = useState(null);
  const create = async () => { setBusy(true); try { await api.post('/admin/backups'); ui.ok('Encrypted backup created and verified'); q.reload(); } catch (x) { ui.err(x); q.reload(); } finally { setBusy(false); } };
  const verify = async (b) => { try { const r = (await api.post(`/admin/backups/${b.id}/verify`)).data; r.ok ? ui.ok('Backup is intact and decryptable') : ui.err(r.reason); } catch (x) { ui.err(x); } };
  const restore = async (e) => { e.preventDefault(); setBusy(true); try { const r = await api.post(`/admin/backups/${rs.b.id}/restore`, { confirm: rs.confirm, password: rs.password, otp: rs.otp || undefined }); ui.ok(r.data.message); setRs(null); setTimeout(() => window.location.assign('/login'), 1500); } catch (x) { ui.err(x); } finally { setBusy(false); } };
  return (<><PageHead title="Backups" sub="Encrypted database backups (AES-256-GCM)"><button className="btn-primary" disabled={busy} onClick={create}><DatabaseBackup size={16} />{busy ? 'Working…' : 'Create backup now'}</button></PageHead>
    <Alert tone="amber" msg="Backups contain all employee data. Download them only to a safe place; they are encrypted with your server key (ENCRYPTION_KEY / BACKUP_KEY). Without that key a backup cannot be restored." />
    <Card>{q.loading ? <Loading /> : <DataTable rows={q.data || []} empty="No backups yet" columns={[{ key: 'createdAt', label: 'Created', render: (b) => fmtDateTime(b.createdAt) }, { key: 'trigger', label: 'Type' }, { key: 'status', label: 'Status', render: (b) => <StatePill value={b.status} /> }, { key: 'size', label: 'Size', render: (b) => kb(b.size) }, { key: 'fileName', label: 'File', render: (b) => <span className="text-xs">{b.fileName || b.error || '-'}</span> }, { key: 'x', label: '', render: (b) => b.fileName && b.status === 'SUCCESS' && (<div className="flex gap-1"><button className="btn-ghost btn-sm" onClick={() => verify(b)}><ShieldCheck size={13} />Verify</button><button className="btn-ghost btn-sm" onClick={() => download(`/admin/backups/${b.id}/download`, b.fileName).catch((x) => ui.err(x))}><Download size={13} />Download</button>{user.role === 'SUPER_ADMIN' && <button className="btn-danger btn-sm" onClick={() => setRs({ b, confirm: '', password: '', otp: '' })}><RotateCcw size={13} />Restore</button>}</div>) }]} />}</Card>
    {rs && (<Modal title="Restore database" onClose={() => setRs(null)}><form onSubmit={restore} className="space-y-3"><Alert msg="Restoring REPLACES the current database with this backup. Everything entered after the backup is lost. A safety backup of the current state is taken first, and every user is signed out afterwards." />
      <Field label={`Type exactly: RESTORE ${rs.b.fileName}`}><input required className="inp font-mono text-xs" value={rs.confirm} onChange={(e) => setRs({ ...rs, confirm: e.target.value })} /></Field><Field label="Your password"><input type="password" required className="inp" value={rs.password} onChange={(e) => setRs({ ...rs, password: e.target.value })} /></Field>
      {user.twoFactorEnabled && <Field label="Authenticator code"><input className="inp" maxLength={6} value={rs.otp} onChange={(e) => setRs({ ...rs, otp: e.target.value })} /></Field>}<button className="btn-danger w-full" disabled={busy || rs.confirm !== `RESTORE ${rs.b.fileName}`}>{busy ? 'Restoring…' : 'Restore this backup'}</button></form></Modal>)}</>);
}
