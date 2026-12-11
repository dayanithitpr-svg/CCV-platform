import React, { useCallback, useState, useEffect } from 'react';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import { CardSkeleton, TableSkeleton } from '../components/ui/Skeleton';
import EmptyState from '../components/ui/EmptyState';
import { batchApi, certificateApi, courseApi, dashboardApi, studentApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import {
  Users,
  Building,
  Layers,
  BookOpen,
  Award,
  ShieldCheck,
  Ban,
  Clock,
  TrendingUp,
  RefreshCw,
  PlusCircle,
} from 'lucide-react';

export default function AdminDashboard() {
  const { user } = useAuth();
  const isCollegeAdmin = user?.role === 'college_admin';
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const fetchStats = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      if (isCollegeAdmin) {
        const [students, courses, certificates, batches] = await Promise.all([
          studentApi.getAll('page=1&limit=1'),
          courseApi.getAll(),
          certificateApi.getAll(),
          batchApi.getAll(),
        ]);
        const scopedCertificates = Array.isArray(certificates.data) ? certificates.data : [];
        if (![students, courses, certificates, batches].every((response) => response.success)) {
          throw new Error('College dashboard data is unavailable.');
        }
        setStats({
          scope: 'college',
          stats: {
            totalStudents: students.total ?? 0,
            totalCourses: Array.isArray(courses.data) ? courses.data.length : 0,
            totalIssued: scopedCertificates.length,
            totalBatches: Array.isArray(batches.data) ? batches.data.length : 0,
            activeCertificates: scopedCertificates.filter((certificate) => certificate.status === 'VERIFIED').length,
            pendingCertificates: scopedCertificates.filter((certificate) => certificate.status === 'PENDING').length,
            revokedCertificates: scopedCertificates.filter((certificate) => certificate.status === 'REVOKED').length,
          },
          chartData: [],
          recentActivity: scopedCertificates.slice(0, 10),
        });
        return;
      }

      const res = await dashboardApi.getStats();
      if (res.success) {
        setStats(res);
      } else {
        setStats(null);
        setErrorMessage(res.message || 'Dashboard data is unavailable.');
      }
    } catch (err) {
      console.error("Fetch stats error:", err);
      setStats(null);
      setErrorMessage(err.message || 'Dashboard data is unavailable.');
    } finally {
      setLoading(false);
    }
  }, [isCollegeAdmin]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <Navbar onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} isSidebarOpen={sidebarOpen} />

      <div className="flex-1 flex">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 min-w-0 p-4 sm:p-6 max-w-7xl mx-auto w-full space-y-6 overflow-x-hidden">
          {/* Header Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs">
            <div>
              <div className="text-xs font-bold text-indigo-600 uppercase tracking-wider mb-1">
                {user?.role === 'super_admin' || user?.role === 'admin' ? 'Platform overview' : 'Institution overview'}
              </div>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight">Credential operations</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Live record counts and recent credential activity from the reporting service.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={fetchStats}
                isLoading={loading}
                icon={RefreshCw}
              >
                Refresh
              </Button>
              <Button
                variant="primary"
                size="sm"
                to="/admin/issue"
                icon={PlusCircle}
              >
                Issue Certificate
              </Button>
            </div>
          </div>

          {errorMessage && (
            <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
              <span>{errorMessage}</span>
              <Button variant="outline" size="sm" onClick={fetchStats} isLoading={loading}>Try again</Button>
            </div>
          )}

          {/* Metric Cards Grid */}
          {loading ? (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {Array.from({ length: isCollegeAdmin ? 7 : 8 }).map((_, i) => <CardSkeleton key={i} />)}
            </div>
          ) : stats ? (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {(isCollegeAdmin ? [
                { label: 'Students', value: stats.stats.totalStudents, icon: Users, color: 'text-indigo-600' },
                { label: 'Courses', value: stats.stats.totalCourses, icon: BookOpen, color: 'text-indigo-600' },
                { label: 'Certificate records', value: stats.stats.totalIssued, icon: Award, color: 'text-indigo-600' },
                { label: 'Batches', value: stats.stats.totalBatches, icon: Layers, color: 'text-amber-600' },
                { label: 'Verified certificates', value: stats.stats.activeCertificates, icon: ShieldCheck, color: 'text-emerald-600' },
                { label: 'Pending certificates', value: stats.stats.pendingCertificates, icon: Clock, color: 'text-amber-600' },
                { label: 'Revoked certificates', value: stats.stats.revokedCertificates, icon: Ban, color: 'text-rose-600' },
              ] : [
                { label: 'Total students', value: stats.stats.totalStudents, icon: Users, color: 'text-indigo-600' },
                { label: 'Total colleges', value: stats.stats.totalColleges, icon: Building, color: 'text-indigo-600' },
                { label: 'Total departments', value: stats.stats.totalDepartments, icon: Layers, color: 'text-indigo-600' },
                { label: 'Total courses', value: stats.stats.totalCourses, icon: BookOpen, color: 'text-indigo-600' },
                { label: 'Credentials recorded', value: stats.stats.totalIssued, icon: Award, color: 'text-indigo-600' },
                { label: 'Certificate batches', value: stats.stats.totalBatches, icon: Layers, color: 'text-amber-600' },
                { label: 'Revoked certificates', value: stats.stats.revokedCertificates, icon: Ban, color: 'text-rose-600' },
                { label: 'Verification requests', value: stats.stats.totalVerifications, icon: ShieldCheck, color: 'text-emerald-600' },
              ]).map(({ label, value, icon: Icon, color }) => (
                <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="mb-2 flex items-center justify-between gap-2 text-slate-500">
                    <span className="text-xs font-semibold">{label}</span>
                    <Icon className={`h-4 w-4 shrink-0 ${color}`} aria-hidden="true" />
                  </div>
                  <div className="text-2xl font-bold text-slate-950">{Number(value ?? 0).toLocaleString()}</div>
                </div>
              ))}
            </div>
          ) : (
            <div role="status" className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Dashboard counts are unavailable until the reporting service responds.
            </div>
          )}

          {/* Chart & System Operations Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Monthly Issuance Bar Chart */}
            <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-extrabold text-slate-900 text-sm">Monthly Credential Issuances</h3>
                  <p className="text-xs text-slate-500">Historical certificate issuance statistics</p>
                </div>
                <TrendingUp className="w-4 h-4 text-indigo-600" />
              </div>

              {stats?.chartData?.length ? <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats?.chartData || []}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} tickLine={false} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#fff', borderColor: '#e2e8f0', borderRadius: '12px', color: '#0f172a', fontSize: '12px' }}
                    />
                    <Bar dataKey="issued" fill="#2563eb" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div> : <div className="flex h-64 items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">No issuance history was returned.</div>}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h3 className="text-sm font-bold text-slate-950">Common tasks</h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">Shortcuts to the available credential workflows.</p>
              <div className="mt-5 space-y-2">
                <Button variant="outline" size="md" className="w-full justify-start" icon={PlusCircle} to="/admin/issue">Issue a certificate</Button>
                <Button variant="outline" size="md" className="w-full justify-start" icon={Award} to="/admin/certificates">Open certificate registry</Button>
                <Button variant="outline" size="md" className="w-full justify-start" icon={ShieldCheck} to="/verify">Verify a certificate</Button>
              </div>
            </div>
          </div>

          {/* Recent Operations Activity Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-slate-900 text-sm">Recent Activity Log</h3>
                <p className="text-xs text-slate-500">Recent certificate issuances and student registrations</p>
              </div>
              <a
                href="/admin/certificates"
                className="text-xs font-bold text-indigo-600 hover:text-indigo-700"
              >
                View Full Registry →
              </a>
            </div>

            {loading ? (
              <TableSkeleton rows={4} />
            ) : stats?.recentActivity?.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5 pl-5">Certificate ID</th>
                      <th className="p-3.5">Student</th>
                      <th className="p-3.5">Course Program</th>
                      <th className="p-3.5">Issue Date</th>
                      <th className="p-3.5 pr-5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {stats.recentActivity.map((cert) => (
                      <tr key={cert._id} className="hover:bg-slate-50/80 transition">
                        <td className="p-3.5 pl-5 font-mono text-indigo-600 font-bold">
                          {cert.certificateId}
                        </td>
                        <td className="p-3.5 font-bold text-slate-900">
                          {cert.student ? cert.student.name : 'N/A'}
                        </td>
                        <td className="p-3.5 text-slate-600">
                          {cert.course ? (cert.course.courseName || cert.course.name || 'N/A') : 'N/A'}
                        </td>
                        <td className="p-3.5 text-slate-500">{cert.completionDate}</td>
                        <td className="p-3.5 pr-5 text-right">
                          <Badge status={cert.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title="No Recent Activity Records"
                description="No academic certificates have been issued yet. Click 'Issue Certificate' to start."
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
