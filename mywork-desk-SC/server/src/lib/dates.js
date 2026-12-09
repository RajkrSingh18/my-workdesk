export const TZ = 'Asia/Kolkata';
export const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
export const toStr = (d) => d.toISOString().slice(0, 10);
export const toDate = (s) => new Date(s + 'T00:00:00.000Z');
export const toDateTime = (date, time) => new Date(`${date}T${time}:00+05:30`);
export const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
export const localMinutes = (d) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  return Number(p.find((x) => x.type === 'hour').value) * 60 + Number(p.find((x) => x.type === 'minute').value);
};
export const monthRange = (month) => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0));
  return { first: new Date(Date.UTC(y, m - 1, 1)), last, days: last.getUTCDate() };
};
export const addMonths = (month, n) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

/** Inclusive list of YYYY-MM-DD strings between two dates */
export const eachDay = (from, to) => {
  const out = [];
  for (let t = toDate(from).getTime(); t <= toDate(to).getTime(); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
export const fmtLongDate = (d, tz = TZ) => new Date(d).toLocaleDateString('en-IN', { timeZone: tz, day: '2-digit', month: 'long', year: 'numeric' });
export const fmtTimeOnly = (d, tz = TZ) => new Date(d).toLocaleTimeString('en-IN', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true });
