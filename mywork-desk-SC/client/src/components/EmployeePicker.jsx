import { useFetch } from '../hooks.js';

/** value: userId string | '' ; onChange(userId string) */
export default function EmployeePicker({ value, onChange, allowAll = true, className = 'inp max-w-xs' }) {
  const q = useFetch('/employees/options');
  return (<select aria-label="Employee" className={className} value={value} onChange={(e) => onChange(e.target.value)}>
    {allowAll && <option value="">All employees</option>}{!allowAll && !value && <option value="">Select employee…</option>}
    {(q.data || []).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.employeeCode})</option>)}</select>);
}
