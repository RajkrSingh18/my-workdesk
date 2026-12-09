import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context.jsx';
import { can, canAny } from './lib.js';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import { ForgotPassword, ResetPassword, ForcePasswordChange } from './pages/PasswordPages.jsx';
import Dashboard from './pages/Dashboard.jsx';
import MyAttendance from './pages/MyAttendance.jsx';
import MyLeaves from './pages/MyLeaves.jsx';
import MySalary from './pages/MySalary.jsx';
import MyDocuments from './pages/MyDocuments.jsx';
import MyWork from './pages/MyWork.jsx';
import MyProfile from './pages/MyProfile.jsx';
import MyReports from './pages/MyReports.jsx';
import AccountSettings from './pages/AccountSettings.jsx';
import Notifications from './pages/Notifications.jsx';
import Holidays from './pages/Holidays.jsx';
import { Employees, EmployeeProfile } from './pages/staff/Employees.jsx';
import Organisation from './pages/staff/Organisation.jsx';
import AttendanceAdmin from './pages/staff/AttendanceAdmin.jsx';
import LeavesAdmin from './pages/staff/LeavesAdmin.jsx';
import { Payroll, PayrollRun } from './pages/staff/Payroll.jsx';
import { DocumentsAdmin, WorkLogsAdmin, ChangeRequests, Announcements, StaffReports, Audit } from './pages/staff/Misc.jsx';
import HrUsers from './pages/admin/HrUsers.jsx';
import CompanySettings from './pages/admin/CompanySettings.jsx';
import Backups from './pages/admin/Backups.jsx';
import Security from './pages/admin/Security.jsx';

// UI guard only – every one of these is ALSO enforced by the API (403). Hiding a page is never the security boundary.
const Guard = ({ ok, children }) => (ok ? children : <Navigate to="/" replace />);

export default function App() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="grid min-h-screen place-items-center text-slate-500">Loading…</div>;
  if (user?.mustChangePassword) return <ForcePasswordChange />;
  const emp = user?.role === 'EMPLOYEE', staff = user && !emp;
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route element={user ? <Layout /> : <Navigate to="/login" replace />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/settings" element={<AccountSettings />} />
        <Route path="/holidays" element={<Holidays />} />
        {/* employee portal */}
        <Route path="/attendance" element={<Guard ok={emp}><MyAttendance /></Guard>} />
        <Route path="/salary" element={<Guard ok={emp}><MySalary /></Guard>} />
        <Route path="/leaves" element={<Guard ok={emp}><MyLeaves /></Guard>} />
        <Route path="/documents" element={<Guard ok={emp}><MyDocuments /></Guard>} />
        <Route path="/worklog" element={<Guard ok={emp}><MyWork /></Guard>} />
        <Route path="/profile" element={<Guard ok={emp}><MyProfile /></Guard>} />
        <Route path="/reports" element={<Guard ok={emp}><MyReports /></Guard>} />
        {/* HR / Super Admin portal */}
        <Route path="/employees" element={<Guard ok={can(user, 'employee.view')}><Employees /></Guard>} />
        <Route path="/employees/:id" element={<Guard ok={can(user, 'employee.view')}><EmployeeProfile /></Guard>} />
        <Route path="/organisation" element={<Guard ok={staff && canAny(user, ['department.manage', 'employee.view'])}><Organisation /></Guard>} />
        <Route path="/hr/attendance" element={<Guard ok={can(user, 'attendance.view_all')}><AttendanceAdmin /></Guard>} />
        <Route path="/hr/leaves" element={<Guard ok={can(user, 'leave.view_all')}><LeavesAdmin /></Guard>} />
        <Route path="/hr/payroll" element={<Guard ok={can(user, 'salary.view_all')}><Payroll /></Guard>} />
        <Route path="/hr/payroll/:id" element={<Guard ok={can(user, 'salary.view_all')}><PayrollRun /></Guard>} />
        <Route path="/hr/documents" element={<Guard ok={can(user, 'documents.manage')}><DocumentsAdmin /></Guard>} />
        <Route path="/hr/worklogs" element={<Guard ok={can(user, 'worklog.view_all')}><WorkLogsAdmin /></Guard>} />
        <Route path="/hr/change-requests" element={<Guard ok={can(user, 'employee.edit')}><ChangeRequests /></Guard>} />
        <Route path="/hr/announcements" element={<Guard ok={can(user, 'announcement.manage')}><Announcements /></Guard>} />
        <Route path="/hr/reports" element={<Guard ok={can(user, 'reports.view')}><StaffReports /></Guard>} />
        <Route path="/audit" element={<Guard ok={can(user, 'audit.view')}><Audit /></Guard>} />
        <Route path="/admin/hr" element={<Guard ok={user?.role === 'SUPER_ADMIN'}><HrUsers /></Guard>} />
        <Route path="/admin/settings" element={<Guard ok={can(user, 'settings.manage') && !user?.isDemo}><CompanySettings /></Guard>} />
        <Route path="/admin/backups" element={<Guard ok={can(user, 'backup.manage') && !user?.isDemo}><Backups /></Guard>} />
        <Route path="/admin/security" element={<Guard ok={user?.role === 'SUPER_ADMIN' && !user?.isDemo}><Security /></Guard>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
