import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import api, { errMsg } from './api';

// ── privacy (hide amounts)
const Privacy = createContext();
export const PrivacyProvider = ({ children }) => {
  const [hide, setHide] = useState(localStorage.getItem('mw_hide') === '1');
  const toggle = () => setHide((h) => { localStorage.setItem('mw_hide', h ? '0' : '1'); return !h; });
  return <Privacy.Provider value={{ hide, toggle }}>{children}</Privacy.Provider>;
};
export const usePrivacy = () => useContext(Privacy);

// ── theme (light / dark) – preference only, no sensitive data
const Theme = createContext();
export const ThemeProvider = ({ children }) => {
  const [dark, setDark] = useState(localStorage.getItem('mw_theme') === 'dark' || (!localStorage.getItem('mw_theme') && matchMedia('(prefers-color-scheme: dark)').matches));
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); }, [dark]);
  const toggle = () => setDark((d) => { localStorage.setItem('mw_theme', d ? 'light' : 'dark'); return !d; });
  return <Theme.Provider value={{ dark, toggle }}>{children}</Theme.Provider>;
};
export const useTheme = () => useContext(Theme);

// ── toasts + confirm dialogs
const UI = createContext();
export const useUI = () => useContext(UI);
export const UIProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const toast = useCallback((message, tone = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'err' ? 6000 : 3500);
  }, []);
  const ok = useCallback((m) => toast(m, 'ok'), [toast]);
  const err = useCallback((e) => toast(typeof e === 'string' ? e : errMsg(e), 'err'), [toast]);
  // confirm({title, message, confirmText, danger, askReason}) -> resolves false | true | reason string
  const confirm = useCallback((opts) => new Promise((resolve) => setDialog({ ...opts, resolve })), []);
  return (
    <UI.Provider value={{ toast, ok, err, confirm }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] flex w-80 max-w-[90vw] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} role="status" className={`rounded-xl px-4 py-3 text-sm font-semibold shadow-lg ${t.tone === 'err' ? 'bg-red-600 text-white' : 'bg-navy-800 text-white'}`}>{t.message}</div>
        ))}
      </div>
      {dialog && <ConfirmDialog d={dialog} close={(v) => { dialog.resolve(v); setDialog(null); }} />}
    </UI.Provider>
  );
};
function ConfirmDialog({ d, close }) {
  const [reason, setReason] = useState('');
  const bad = d.askReason && reason.trim().length < 3;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-navy-900/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <div role="alertdialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-800">
        <h3 className="text-lg font-bold text-navy-900 dark:text-white">{d.title || 'Are you sure?'}</h3>
        {d.message && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{d.message}</p>}
        {d.askReason && <div className="mt-3"><label className="lbl">Reason (saved in the audit trail)</label><textarea autoFocus className="inp" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></div>}
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => close(false)}>Cancel</button>
          <button disabled={bad} className={d.danger ? 'btn-danger' : 'btn-primary'} onClick={() => close(d.askReason ? reason.trim() : true)}>{d.confirmText || 'Confirm'}</button>
        </div>
      </div>
    </div>
  );
}

// ── auth
const Auth = createContext();
export const AuthContext = Auth;
export const useAuth = () => useContext(Auth);
export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const loadMe = useCallback(async () => {
    try { setUser((await api.get('/auth/me')).data.user); } catch { setUser(null); }
    setReady(true);
  }, []);
  useEffect(() => { loadMe(); }, [loadMe]);

  const login = async (email, password, otp) => { const { data } = await api.post('/auth/login', { email, password, ...(otp ? { otp } : {}) }); setUser(data.user); return data.user; };
  const demoLogin = async (role) => { const { data } = await api.post('/auth/demo-login', { role }); setUser(data.user); };
  const logout = useCallback(async () => { try { await api.post('/auth/logout'); } catch { /* ignore */ } setUser(null); }, []);
  const logoutAll = async () => { await api.post('/auth/logout-all'); setUser(null); };
  useEffect(() => { const f = () => setUser(null); window.addEventListener('mwd:logout', f); return () => window.removeEventListener('mwd:logout', f); }, []);

  // auto-lock after inactivity (server session also expires)
  const timer = useRef();
  useEffect(() => {
    if (!user) return;
    const reset = () => { clearTimeout(timer.current); timer.current = setTimeout(logout, Math.max(user.autoLockMin || 5, 1) * 60000); };
    const ev = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'];
    ev.forEach((e) => window.addEventListener(e, reset)); reset();
    return () => { ev.forEach((e) => window.removeEventListener(e, reset)); clearTimeout(timer.current); };
  }, [user, logout]);

  return <Auth.Provider value={{ user, ready, login, demoLogin, logout, logoutAll, reloadMe: loadMe }}>{children}</Auth.Provider>;
};
