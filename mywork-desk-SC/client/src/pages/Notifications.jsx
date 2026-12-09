import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api.js';
import { useFetch } from '../hooks.js';
import { Card, PageHead, Loading, Empty, Pager } from '../components/ui.jsx';
import { fmtDateTime } from '../lib.js';

export default function Notifications() {
  const [page, setPage] = useState(1); const [unread, setUnread] = useState(false); const nav = useNavigate();
  const q = useFetch('/notifications', { page, pageSize: 20, ...(unread ? { unread: 'true' } : {}) });
  const open = async (n) => { if (!n.readAt) await api.post(`/notifications/${n.id}/read`); q.reload(); if (n.link) nav(n.link); };
  const all = async () => { await api.post('/notifications/read-all'); q.reload(); };
  return (<><PageHead title="Notifications" sub={q.data ? `${q.data.unread} unread` : ''}><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={unread} onChange={(e) => { setUnread(e.target.checked); setPage(1); }} />Unread only</label><button className="btn-ghost" onClick={all}>Mark all as read</button></PageHead>
    <Card>{q.loading ? <Loading /> : !q.data.items.length ? <Empty>No notifications</Empty> : q.data.items.map((n) => (<button key={n.id} onClick={() => open(n)} className="flex w-full items-start gap-3 border-b border-slate-100 px-4 py-3 text-left last:border-0 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-700/40"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-navy-500'}`} /><span><span className="block text-sm font-semibold">{n.title}</span>{n.body && <span className="block text-sm text-slate-600 dark:text-slate-300">{n.body}</span>}<span className="text-xs text-slate-400">{fmtDateTime(n.createdAt)}</span></span></button>))}
      {q.data && q.data.total > 20 && <Pager page={page} pages={Math.ceil(q.data.total / 20)} setPage={setPage} total={q.data.total} />}</Card></>);
}
