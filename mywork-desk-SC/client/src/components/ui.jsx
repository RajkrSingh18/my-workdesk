import { useEffect, useMemo, useState } from 'react';
import { X, ChevronLeft, ChevronRight, Search, Loader2, Download } from 'lucide-react';
import { usePrivacy } from '../context.jsx';
import { STATUS, monthLabel, shiftMonth, label } from '../lib.js';

export const Card = ({ className = '', children }) => (
  <div className={`rounded-2xl border border-slate-200/80 bg-white shadow-soft dark:border-slate-700 dark:bg-slate-800 ${className}`}>{children}</div>
);

export const Money = ({ value, signed }) => {
  const { hide } = usePrivacy();
  const n = Number(value || 0);
  return <span className="tabular-nums">{hide ? '₹ ••••••' : `${signed && n > 0 ? '+' : ''}₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}</span>;
};

export const Badge = ({ status }) => {
  const s = STATUS[status];
  return s ? <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.bg} ${s.text}`}>{s.label}</span> : <span className="text-slate-400">-</span>;
};

const TONES = { slate: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200', green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200', red: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200', amber: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200', blue: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200', purple: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200' };
export const Pill = ({ children, tone = 'slate' }) => <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
const STATE_TONE = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red', CANCELLED: 'slate', DRAFT: 'slate', HR_REVIEW: 'amber', FINALIZED: 'blue', PAYMENT_RECORDED: 'purple', PUBLISHED: 'green', SUPERSEDED: 'slate', PAID: 'green', PARTIALLY_PAID: 'amber', SUCCESS: 'green', FAILED: 'red', COMPLETED: 'green', IN_PROGRESS: 'blue', NOT_REVIEWED: 'slate', NEEDS_CHANGES: 'amber', INFO: 'slate', WARN: 'amber', HIGH: 'red' };
export const StatePill = ({ value }) => <Pill tone={STATE_TONE[value] || 'slate'}>{label(value)}</Pill>;

export const Modal = ({ title, onClose, children, wide, xwide }) => {
  useEffect(() => { const f = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-800 ${xwide ? 'max-w-5xl' : wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold text-navy-900 dark:text-white">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
};

export const Drawer = ({ title, onClose, children }) => {
  useEffect(() => { const f = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-navy-900/40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" aria-label={title} className="absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-2xl dark:bg-slate-800">
        <div className="mb-4 flex items-center justify-between"><h3 className="text-lg font-bold text-navy-900 dark:text-white">{title}</h3><button onClick={onClose} aria-label="Close" className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-700"><X size={18} /></button></div>
        {children}
      </aside>
    </div>
  );
};

export const Field = ({ label: l, children, hint }) => (<label className="block"><span className="lbl">{l}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}</label>);

export const PageHead = ({ title, sub, children }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
    <div><h1 className="text-2xl font-extrabold text-navy-900 dark:text-white">{title}</h1>{sub && <p className="text-sm text-slate-500 dark:text-slate-400">{sub}</p>}</div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);

export const MonthNav = ({ month, setMonth }) => (
  <div className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white p-1 dark:border-slate-600 dark:bg-slate-800">
    <button aria-label="Previous month" className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} /></button>
    <span className="min-w-36 text-center text-sm font-bold text-navy-900 dark:text-white">{monthLabel(month)}</span>
    <button aria-label="Next month" className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={18} /></button>
  </div>
);

export const Alert = ({ msg, tone = 'red' }) => msg ? (
  <div role="alert" className={`mb-3 rounded-xl px-3 py-2 text-sm font-medium ${tone === 'red' ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-200' : tone === 'amber' ? 'bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200'}`}>{msg}</div>
) : null;

export const Empty = ({ children }) => <div className="px-4 py-10 text-center text-sm text-slate-500">{children}</div>;
export const Loading = ({ text = 'Loading…' }) => <div className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-slate-500"><Loader2 className="animate-spin" size={16} />{text}</div>;
export const Busy = ({ busy, children }) => (busy ? <Loader2 className="animate-spin" size={16} /> : children);

export const StatCard = ({ title, value, sub, icon: Icon, tone = 'navy' }) => (
  <Card className="p-4">
    <div className="flex items-start justify-between"><div><div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{title}</div><div className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">{value ?? '-'}</div>{sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}</div>
      {Icon && <div className={`grid h-9 w-9 place-items-center rounded-xl ${tone === 'red' ? 'bg-red-100 text-red-700' : tone === 'amber' ? 'bg-amber-100 text-amber-700' : tone === 'green' ? 'bg-emerald-100 text-emerald-700' : 'bg-navy-50 text-navy-600'}`}><Icon size={18} /></div>}</div>
  </Card>
);

export const Tabs = ({ tabs, value, onChange }) => (
  <div className="mb-4 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800" role="tablist">
    {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${value === k ? 'bg-white text-navy-800 shadow-sm dark:bg-slate-600 dark:text-white' : 'text-slate-600 hover:text-navy-800 dark:text-slate-300'}`}>{l}</button>)}
  </div>
);

/** Client-side searchable, paginated table. columns: [{key,label,render?,sortable?,className?}] */
export function DataTable({ columns, rows, pageSize = 15, searchKeys, empty = 'Nothing to show', onRowClick, toolbar }) {
  const [q, setQ] = useState(''); const [page, setPage] = useState(1); const [sort, setSort] = useState(null);
  const filtered = useMemo(() => {
    let r = rows || [];
    if (q && searchKeys) { const s = q.toLowerCase(); r = r.filter((x) => searchKeys.some((k) => String(x[k] ?? '').toLowerCase().includes(s))); }
    if (sort) r = [...r].sort((a, b) => { const x = a[sort.key], y = b[sort.key]; return (x > y ? 1 : x < y ? -1 : 0) * sort.dir; });
    return r;
  }, [rows, q, sort, searchKeys]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  useEffect(() => { setPage(1); }, [q, rows]);
  const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
  return (
    <div>
      {(searchKeys || toolbar) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3 dark:border-slate-700">
          {searchKeys && <div className="relative w-full max-w-xs"><Search size={15} className="absolute left-3 top-2.5 text-slate-400" /><input aria-label="Search" className="inp pl-9" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
          <div className="ml-auto flex flex-wrap gap-2">{toolbar}</div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px]">
          <thead><tr>{columns.map((c) => <th key={c.key} className={c.className}>{c.sortable ? <button className="font-semibold" onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: -s.dir } : { key: c.key, dir: 1 }))}>{c.label}{sort?.key === c.key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button> : c.label}</th>)}</tr></thead>
          <tbody>{slice.map((r, i) => <tr key={r.id ?? r.key ?? i} className={onRowClick ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700/50' : ''} onClick={onRowClick ? () => onRowClick(r) : undefined}>{columns.map((c) => <td key={c.key} className={c.className}>{c.render ? c.render(r) : r[c.key] ?? '-'}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {!filtered.length && <Empty>{empty}</Empty>}
      {filtered.length > pageSize && <Pager page={page} pages={pages} setPage={setPage} total={filtered.length} />}
    </div>
  );
}
export const Pager = ({ page, pages, setPage, total }) => (
  <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-700">
    <span>{total} records</span>
    <div className="flex items-center gap-1"><button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button><span className="px-2">Page {page} / {pages}</span><button className="btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div>
  </div>
);

export const ExportButtons = ({ onExport, formats = ['csv', 'xlsx', 'pdf'] }) => (
  <>{formats.map((f) => <button key={f} className="btn-ghost btn-sm" onClick={() => onExport(f)}><Download size={13} />{f.toUpperCase()}</button>)}</>
);

export const KV = ({ k, v }) => (<div className="flex justify-between gap-4 border-b border-slate-100 py-1.5 text-sm dark:border-slate-700"><span className="text-slate-500">{k}</span><span className="text-right font-semibold">{v ?? '-'}</span></div>);
