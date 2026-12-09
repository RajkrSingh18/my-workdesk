import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { useAuth } from '../context.jsx';

const Shell = ({ title, children }) => (
  <div className="grid min-h-screen place-items-center bg-gradient-to-br from-navy-800 to-navy-600 p-4">
    <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-2xl dark:bg-slate-800"><h1 className="mb-4 text-xl font-extrabold text-navy-900 dark:text-white">{title}</h1>{children}</div>
  </div>
);
export const PASSWORD_HINT = 'Min 10 characters with upper & lower case, a digit and a symbol.';

export function ForgotPassword() {
  const [email, setEmail] = useState(''); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const submit = async (e) => { e.preventDefault(); setErr(''); try { setMsg((await api.post('/auth/forgot', { email })).data.message); } catch (x) { setErr(errMsg(x)); } };
  return (<Shell title="Reset your password"><Alert msg={err} /><Alert msg={msg} tone="green" />
    <form onSubmit={submit} className="space-y-4"><div><label className="lbl" htmlFor="fe">Your account email</label><input id="fe" type="email" required className="inp" value={email} onChange={(e) => setEmail(e.target.value)} /></div><button className="btn-primary w-full">Send reset link</button></form>
    <div className="mt-4 text-center text-sm"><Link className="font-semibold text-navy-600" to="/login">Back to sign in</Link></div></Shell>);
}

export function ResetPassword() {
  const [sp] = useSearchParams(); const nav = useNavigate();
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const submit = async (e) => { e.preventDefault(); setErr(''); if (pw !== pw2) return setErr('Passwords do not match'); try { await api.post('/auth/reset', { token: sp.get('token') || '', password: pw }); setDone(true); setTimeout(() => nav('/login'), 1500); } catch (x) { setErr(errMsg(x)); } };
  return (<Shell title="Choose a new password"><Alert msg={err} /><Alert msg={done ? 'Password changed. Redirecting to sign in…' : ''} tone="green" />
    <form onSubmit={submit} className="space-y-4"><div><label className="lbl" htmlFor="np">New password</label><input id="np" type="password" autoComplete="new-password" required className="inp" value={pw} onChange={(e) => setPw(e.target.value)} /><p className="mt-1 text-xs text-slate-500">{PASSWORD_HINT}</p></div>
      <div><label className="lbl" htmlFor="np2">Repeat password</label><input id="np2" type="password" autoComplete="new-password" required className="inp" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div><button className="btn-primary w-full">Change password</button></form></Shell>);
}

// shown when an administrator issued a temporary password
export function ForcePasswordChange() {
  const { reloadMe, logout } = useAuth();
  const [cur, setCur] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [err, setErr] = useState('');
  const submit = async (e) => { e.preventDefault(); setErr(''); if (pw !== pw2) return setErr('Passwords do not match'); try { await api.post('/me/password', { currentPassword: cur, newPassword: pw }); await reloadMe(); } catch (x) { setErr(errMsg(x)); } };
  return (<Shell title="Set your own password"><p className="mb-3 text-sm text-slate-600 dark:text-slate-300">You are using a temporary password. Choose a new one to continue.</p><Alert msg={err} />
    <form onSubmit={submit} className="space-y-3"><div><label className="lbl">Temporary / current password</label><input type="password" required className="inp" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
      <div><label className="lbl">New password</label><input type="password" required autoComplete="new-password" className="inp" value={pw} onChange={(e) => setPw(e.target.value)} /><p className="mt-1 text-xs text-slate-500">{PASSWORD_HINT}</p></div>
      <div><label className="lbl">Repeat new password</label><input type="password" required autoComplete="new-password" className="inp" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
      <div className="flex gap-2"><button className="btn-primary flex-1">Save password</button><button type="button" className="btn-ghost" onClick={logout}>Logout</button></div></form></Shell>);
}
