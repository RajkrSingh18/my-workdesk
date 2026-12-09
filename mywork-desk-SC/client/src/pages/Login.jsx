import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../context.jsx';
import { errMsg } from '../api.js';
import { Alert } from '../components/ui.jsx';

export default function Login() {
  const { login, demoLogin } = useAuth();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [otp, setOtp] = useState('');
  const [needOtp, setNeedOtp] = useState(false); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await login(email.trim(), password, needOtp ? otp.trim() : undefined); }
    catch (x) { if (x.response?.data?.twoFactorRequired) { setNeedOtp(true); setErr(''); } else setErr(errMsg(x)); }
    finally { setBusy(false); }
  };
  const demo = async (role) => { setErr(''); try { await demoLogin(role); } catch (x) { setErr(errMsg(x)); } };
  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-navy-800 to-navy-600 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-2xl dark:bg-slate-800">
        <div className="mb-6 flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-navy-800 text-xl font-extrabold text-white">M</div><div><h1 className="text-xl font-extrabold text-navy-900 dark:text-white">MyWork Desk</h1><p className="text-sm text-slate-500">Sign in to your workspace</p></div></div>
        <Alert msg={err} />
        <form onSubmit={submit} className="space-y-4">
          <div><label className="lbl" htmlFor="email">Email</label><input id="email" type="email" autoComplete="username" required className="inp" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><label className="lbl" htmlFor="pw">Password</label><input id="pw" type="password" autoComplete="current-password" required className="inp" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          {needOtp && <div><label className="lbl" htmlFor="otp">Authenticator code</label><input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus className="inp tracking-widest" value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="6-digit code" /></div>}
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : needOtp ? 'Verify & sign in' : 'Sign in'}</button>
        </form>
        <div className="mt-3 text-center text-sm"><Link className="font-semibold text-navy-600 dark:text-navy-200" to="/forgot-password">Forgot password?</Link></div>
        {import.meta.env.VITE_ENABLE_DEMO === 'true' && (
          <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-700"><p className="mb-2 text-center text-xs font-semibold text-slate-500">Try the demo (fake data)</p>
            <div className="grid grid-cols-3 gap-2">{[['SUPER_ADMIN', 'Owner'], ['HR', 'HR'], ['EMPLOYEE', 'Employee']].map(([r, l]) => <button key={r} className="btn-ghost btn-sm" onClick={() => demo(r)}>{l}</button>)}</div></div>
        )}
        <p className="mt-6 flex items-center justify-center gap-1 text-xs text-slate-400"><ShieldCheck size={14} />Secure session · HttpOnly cookies</p>
      </div>
    </div>
  );
}
