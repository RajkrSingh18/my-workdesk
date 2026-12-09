import { useState } from 'react';
import { download } from '../api.js';
import { useUI } from '../context.jsx';
import { Card, PageHead, MonthNav, ExportButtons } from '../components/ui.jsx';
import { curMonth } from '../lib.js';

export default function MyReports() {
  const ui = useUI(); const [month, setMonth] = useState(curMonth());
  const get = (path, params, name) => (f) => download(`/reports/my/${path}`, `${name}.${f}`, { params: { ...params, format: f } }).catch((e) => ui.err(e));
  return (<><PageHead title="My Reports" sub="Download your own data. Reports never include other employees." />
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="p-5"><h2 className="mb-2 font-bold">Monthly attendance</h2><div className="mb-3"><MonthNav month={month} setMonth={setMonth} /></div><div className="flex gap-2"><ExportButtons onExport={get('attendance', { month }, `my-attendance-${month}`)} /></div></Card>
      <Card className="p-5"><h2 className="mb-2 font-bold">Leave history</h2><p className="mb-3 text-sm text-slate-500">All your leave requests with status.</p><div className="flex gap-2"><ExportButtons onExport={get('leaves', {}, 'my-leaves')} /></div></Card>
    </div></>);
}
