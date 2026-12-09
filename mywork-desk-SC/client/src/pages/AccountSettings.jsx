import { useState } from 'react';
import api from '../api.js';
import { useFetch } from '../hooks.js';
import { useAuth, useUI } from '../context.jsx';
import { Card, PageHead, Loading, Field, Pill, Alert, DataTable } from '../components/ui.jsx';
import { fmtDateTime, label } from '../lib.js';
import { PASSWORD_HINT } from './PasswordPages.jsx';

function Password() {
  const ui = useUI(); const [f, setF] = useState({ currentPassword: '', newPassword: '', again: '' });
  const submit = async (e) => { e.preventDefault(); if (f.newPassword !== f.again) return ui.err('Passwords do not match'); try { await api.post('/me/password', { currentPassword: f.currentPassword, newPassword: f.newPassword }); ui.ok('Password changed. Your other devices were signed out.'); setF({ currentPassword: '', newPassword: '', again: '' }); } catch (x) { ui.err(x); } };
  return (<Card className="p-5"><h2 className="mb-3 font-bold">Change password</h2><form onSubmit={submit} className="space-y-3">
    <Field label="Current password"><input type="password" autoComplete="current-password" required className="inp" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} /></Field>
    <Field label="New password" hint={PASSWORD_HINT}><input type="password" autoComplete="new-password" required className="inp" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} /></Field>
    <Field label="Repeat new password"><input type="password" autoComplete="new-password" required className="inp" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} /></Field><button className="btn-primary">Change password</button></form></Card>);
}

function TwoFactor() {
  const { user, reloadMe } = useAuth(); const ui = useUI(); const [setup, setSetup] = useState(null); const [code, setCode] = useState(''); const [pw, setPw] = useState('');
  const start = async () => { try { setSetup((await api.post('/me/2fa/setup')).data); } catch (x) { ui.err(x); } };
  const enable = async () => { try { await api.post('/me/2fa/enable', { code }); ui.ok('Two-factor authentication is on'); setSetup(null); setCode(''); reloadMe(); } catch (x) { ui.err(x); } };
  const disable = async () => { try { await api.post('/me/2fa/disable', { password: pw, code }); ui.ok('Two-factor authentication is off'); setCode(''); setPw(''); reloadMe(); } catch (x) { ui.err(x); } };
  return (<Card className="p-5"><div className="mb-2 flex items-center justify-between"><h2 className="font-bold">Two-factor authentication</h2><Pill tone={user.twoFactorEnabled ? 'green' : 'slate'}>{user.twoFactorEnabled ? 'On' : 'Off'}</Pill></div>
    <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Use an authenticator app (Google Authenticator, Microsoft Authenticator, Authy…) to protect your account with a 6-digit code.</p>
    {!user.twoFactorEnabled && !setup && <button className="btn-primary" onClick={start}>Set up</button>}
    {setup && (<div className="space-y-3"><Alert tone="amber" msg="In your authenticator app choose “Enter a setup key” and type the key below (account: your email, type: time-based)." />
      <div className="select-all break-all rounded-xl bg-slate-100 p-3 font-mono text-sm dark:bg-slate-700">{setup.secret}</div><a className="text-xs font-semibold text-navy-600" href={setup.otpauthUri}>Open in authenticator app (on this device)</a>
      <Field label="Enter the 6-digit code to confirm"><input inputMode="numeric" maxLength={6} className="inp w-40 tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} /></Field><button className="btn-primary" onClick={enable}>Turn on</button></div>)}
    {user.twoFactorEnabled && (<div className="space-y-3"><Field label="Password"><input type="password" className="inp" value={pw} onChange={(e) => setPw(e.target.value)} /></Field><Field label="Current 6-digit code"><input inputMode="numeric" maxLength={6} className="inp w-40 tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} /></Field><button className="btn-danger" onClick={disable}>Turn off</button></div>)}</Card>);
}

function Sessions() {
  const { logoutAll } = useAuth(); const ui = useUI(); const q = useFetch('/me/sessions');
  const revoke = async (s) => { try { await api.delete(`/me/sessions/${s.id}`); ui.ok('Session ended'); q.reload(); } catch (x) { ui.err(x); } };
  const all = async () => { if (await ui.confirm({ title: 'Log out from all devices?', message: 'You will have to sign in again everywhere, including here.', confirmText: 'Log out everywhere', danger: true })) logoutAll(); };
  return (<Card className="p-5"><div className="mb-2 flex items-center justify-between"><h2 className="font-bold">Active sessions</h2><button className="btn-ghost btn-sm" onClick={all}>Log out from all devices</button></div>
    {q.loading ? <Loading /> : <DataTable rows={q.data || []} pageSize={6} columns={[{ key: 'userAgent', label: 'Device', render: (s) => <span className="text-xs">{(s.userAgent || 'Unknown').slice(0, 60)}</span> }, { key: 'ip', label: 'IP' }, { key: 'lastUsedAt', label: 'Last active', render: (s) => fmtDateTime(s.lastUsedAt) }, { key: 'x', label: '', render: (s) => (s.current ? <Pill tone="green">This device</Pill> : <button className="btn-ghost btn-sm" onClick={() => revoke(s)}>End</button>) }]} />}</Card>);
}

function Prefs() {
  const ui = useUI(); const q = useFetch('/me/notification-prefs');
  const save = async (k, v) => { try { const next = { ...q.data, [k]: v }; await api.put('/me/notification-prefs', next); q.setData(next); ui.ok('Saved'); } catch (x) { ui.err(x); } };
  if (q.loading) return <Card className="p-5"><Loading /></Card>;
  return (<Card className="p-5"><h2 className="mb-3 font-bold">Notification preferences</h2>
    <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={q.data.inApp} onChange={(e) => save('inApp', e.target.checked)} />In-app notifications</label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={q.data.email} onChange={(e) => save('email', e.target.checked)} />Also send emails <span className="text-xs text-slate-500">(works only if the company has configured email on the server)</span></label></Card>);
}

function Activity() {
  const q = useFetch('/me/activity');
  return (<Card className="p-5"><h2 className="mb-2 font-bold">Recent account activity</h2>{q.loading ? <Loading /> : <DataTable rows={(q.data || []).map((r, i) => ({ ...r, id: i }))} pageSize={8} columns={[{ key: 'eventType', label: 'Event', render: (r) => label(r.eventType) }, { key: 'ip', label: 'IP' }, { key: 'createdAt', label: 'When', render: (r) => fmtDateTime(r.createdAt) }]} />}</Card>);
}

export default function AccountSettings() {
  const { user } = useAuth();
  return (<><PageHead title="My Settings" sub={`${user.name} · ${user.email}`} />
    <div className="grid gap-4 lg:grid-cols-2">{!user.isDemo && <Password />}{!user.isDemo && <TwoFactor />}<Sessions /><Prefs /><div className="lg:col-span-2"><Activity /></div></div></>);
}
