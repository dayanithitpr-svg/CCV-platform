import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WalletProvider } from './context/WalletContext';
import { ToastProvider } from './context/ToastContext';
import { ShieldAlert } from 'lucide-react';

const LandingPage = lazy(() => import('./pages/LandingPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const VerifyEmailPage = lazy(() => import('./pages/VerifyEmailPage'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));
const SetupPasswordPage = lazy(() => import('./pages/SetupPasswordPage'));
const EmployerVerify = lazy(() => import('./pages/EmployerVerify'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const CollegesPage = lazy(() => import('./pages/CollegesPage'));
const DepartmentsPage = lazy(() => import('./pages/DepartmentsPage'));
const BatchManagementPage = lazy(() => import('./pages/BatchManagementPage'));
const StudentsPage = lazy(() => import('./pages/StudentsPage'));
const CoursesPage = lazy(() => import('./pages/CoursesPage'));
const IssueCertificatePage = lazy(() => import('./pages/IssueCertificatePage'));
const CertificatesListPage = lazy(() => import('./pages/CertificatesListPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const BlockchainPage = lazy(() => import('./pages/BlockchainPage'));
const StudentDashboard = lazy(() => import('./pages/StudentDashboard'));
const CertificateDetailPage = lazy(() => import('./pages/CertificateDetailPage'));

const ADMIN_ROLES = ['admin', 'super_admin', 'college_admin', 'department_admin', 'department_staff'];

function getHomePath(user) {
  if (user?.role === 'student') return '/student/dashboard';
  if (user?.role === 'super_admin') return '/admin/colleges';
  if (ADMIN_ROLES.includes(user?.role)) return '/admin/dashboard';
  return '/';
}

function SessionLoading() {
  return (
    <div role="status" aria-live="polite" className="min-h-screen bg-slate-50 text-slate-700 flex items-center justify-center">
      Loading session...
    </div>
  );
}

function RouteLoading() {
  return (
    <div role="status" aria-live="polite" className="min-h-screen bg-slate-50 text-slate-700 flex items-center justify-center">
      Loading page...
    </div>
  );
}

function ProtectedAdminRoute({ children, allowedRoles = ADMIN_ROLES }) {
  const { user, loading, sessionExpired } = useAuth();
  if (loading) return <SessionLoading />;
  if (!user) return <Navigate to={sessionExpired ? '/login?reason=session-expired' : '/login'} replace />;
  if (!allowedRoles.includes(user.role)) return <Navigate to="/access-denied" replace />;
  return children;
}

function ProtectedStudentRoute({ children }) {
  const { user, loading, sessionExpired } = useAuth();
  if (loading) return <SessionLoading />;
  if (!user) return <Navigate to={sessionExpired ? '/login?reason=session-expired' : '/login'} replace />;
  if (user.role !== 'student') return <Navigate to="/access-denied" replace />;
  return children;
}

function ProtectedSystemAdminRoute({ children }) {
  const { user, loading, sessionExpired } = useAuth();
  if (loading) return <SessionLoading />;
  if (!user) return <Navigate to={sessionExpired ? '/login?reason=session-expired' : '/login'} replace />;
  if (!['admin', 'super_admin'].includes(user.role)) return <Navigate to="/access-denied" replace />;
  return children;
}

function AccessDeniedPage() {
  const { user } = useAuth();
  const homePath = getHomePath(user);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm" aria-labelledby="access-denied-title">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </span>
        <p className="mt-5 text-xs font-bold uppercase tracking-wider text-amber-800">403 · Access denied</p>
        <h1 id="access-denied-title" className="mt-2 text-2xl font-bold tracking-tight">This page is outside your workspace</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Your current account does not have access to this area. Return to your workspace or contact an administrator if you need access.
        </p>
        <Link to={homePath} className="mt-6 inline-flex items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">
          Return to your workspace
        </Link>
      </section>
    </main>
  );
}

function NotFoundPage() {
  const { user } = useAuth();
  const homePath = getHomePath(user);
  const homeLabel = homePath === '/'
    ? 'Return to BlockCert home'
    : user?.role === 'student'
      ? 'Return to student dashboard'
      : user?.role === 'super_admin'
        ? 'Return to admin portal'
        : 'Return to admin dashboard';

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">404</p>
        <h1 className="mt-2 text-2xl font-black">Page not found</h1>
        <p className="mt-2 text-sm text-slate-600">The address may be incorrect or the page may have moved.</p>
        <Link to={homePath} className="inline-flex mt-6 items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2">
          {homeLabel}
        </Link>
      </div>
    </main>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <WalletProvider>
          <ToastProvider>
          <Suspense fallback={<RouteLoading />}>
          <Routes>
            {/* Public Auth & Verification Routes */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/setup-password" element={<SetupPasswordPage />} />
            <Route path="/access-denied" element={<AccessDeniedPage />} />
            <Route path="/verify" element={<EmployerVerify />} />
            <Route path="/verify/:certificateId" element={<EmployerVerify />} />

            {/* Admin Routes */}
            <Route path="/admin/dashboard" element={<ProtectedAdminRoute><AdminDashboard /></ProtectedAdminRoute>} />
            <Route path="/admin/colleges" element={<ProtectedSystemAdminRoute><CollegesPage /></ProtectedSystemAdminRoute>} />
            <Route path="/admin/departments" element={<ProtectedAdminRoute allowedRoles={['admin', 'super_admin', 'college_admin', 'department_admin']}><DepartmentsPage /></ProtectedAdminRoute>} />
            <Route path="/admin/batches" element={<ProtectedAdminRoute><BatchManagementPage /></ProtectedAdminRoute>} />
            <Route path="/admin/students" element={<ProtectedAdminRoute><StudentsPage /></ProtectedAdminRoute>} />
            <Route path="/admin/courses" element={<ProtectedAdminRoute><CoursesPage /></ProtectedAdminRoute>} />
            <Route path="/admin/issue" element={<ProtectedAdminRoute allowedRoles={['admin', 'super_admin', 'college_admin', 'department_admin', 'department_staff']}><IssueCertificatePage /></ProtectedAdminRoute>} />
            <Route path="/admin/certificates" element={<ProtectedAdminRoute><CertificatesListPage /></ProtectedAdminRoute>} />
            <Route path="/admin/reports" element={<ProtectedSystemAdminRoute><ReportsPage /></ProtectedSystemAdminRoute>} />
            <Route path="/admin/audit-logs" element={<ProtectedAdminRoute allowedRoles={['admin', 'super_admin', 'college_admin', 'department_admin']}><AuditLogsPage /></ProtectedAdminRoute>} />
            <Route path="/admin/settings" element={<ProtectedAdminRoute allowedRoles={['admin', 'super_admin', 'college_admin']}><SettingsPage /></ProtectedAdminRoute>} />
            <Route path="/admin/blockchain" element={<ProtectedSystemAdminRoute><BlockchainPage /></ProtectedSystemAdminRoute>} />
            <Route path="/admin/certificates/:id" element={<ProtectedAdminRoute><CertificateDetailPage /></ProtectedAdminRoute>} />

            {/* Student Portal Routes */}
            <Route path="/student/dashboard" element={<ProtectedStudentRoute><StudentDashboard /></ProtectedStudentRoute>} />
            <Route path="/student/certificates/:id" element={<ProtectedStudentRoute><CertificateDetailPage /></ProtectedStudentRoute>} />

            {/* Clear fallback for unknown routes */}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
          </Suspense>
          </ToastProvider>
        </WalletProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

