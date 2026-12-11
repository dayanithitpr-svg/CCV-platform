import React, { useCallback, useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import Button from '../components/ui/Button';
import { dashboardApi } from '../services/api';
import {
  Activity,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  Download,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';

const metricDefinitions = [
  { key: 'totalCertificates', label: 'Recorded credentials', icon: Award, tone: 'text-blue-700 bg-blue-50' },
  { key: 'verifiedCount', label: 'Verified certificates', icon: ShieldCheck, tone: 'text-emerald-700 bg-emerald-50' },
  { key: 'revokedCount', label: 'Revoked certificates', icon: Activity, tone: 'text-rose-700 bg-rose-50' },
  { key: 'totalVerifications', label: 'Verification requests', icon: BarChart3, tone: 'text-cyan-700 bg-cyan-50' },
  { key: 'totalColleges', label: 'Colleges', icon: Building2, tone: 'text-indigo-700 bg-indigo-50' },
  { key: 'totalStudents', label: 'Students', icon: Users, tone: 'text-sky-700 bg-sky-50' },
  { key: 'totalCourses', label: 'Courses', icon: BookOpen, tone: 'text-amber-700 bg-amber-50' },
  { key: 'batchesCount', label: 'Batches', icon: Activity, tone: 'text-violet-700 bg-violet-50' },
];

function MetricCard({ metric, value }) {
  const Icon = metric.icon;
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-600">{metric.label}</p>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${metric.tone}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-5 text-3xl font-bold tracking-tight text-slate-950">{value.toLocaleString()}</p>
    </article>
  );
}

export default function ReportsPage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  const fetchStats = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const response = await dashboardApi.getStats();
      if (!response.success || !response.stats) {
        throw new Error(response.message || 'Report data is unavailable.');
      }
      setStats({
        totalStudents: response.stats.totalStudents || 0,
        totalColleges: response.stats.totalColleges || 0,
        totalCourses: response.stats.totalCourses || 0,
        totalCertificates: response.stats.totalIssued || 0,
        verifiedCount: response.stats.activeCertificates || 0,
        revokedCount: response.stats.revokedCertificates || 0,
        totalVerifications: response.stats.totalVerifications || 0,
        batchesCount: response.stats.batchesCount || 0,
      });
    } catch (error) {
      setErrorMessage(error.message || 'Failed to load report data.');
      setStats(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  const handleExportCSV = () => {
    if (!stats) return;
    const rows = [
      ['Metric', 'Value'],
      ...metricDefinitions.map((metric) => [metric.label, stats[metric.key]]),
    ];
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
    const link = document.createElement('a');
    link.href = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
    link.download = `blockcert-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 font-sans text-slate-900">
      <Navbar onToggleSidebar={() => setSidebarOpen((open) => !open)} isSidebarOpen={sidebarOpen} />
      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <main className="mx-auto w-full min-w-0 max-w-7xl space-y-7 p-4 sm:p-6 lg:p-8">
          <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-blue-700"><BarChart3 className="h-4 w-4" aria-hidden="true" /> Reports</div>
              <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">Credential activity</h1>
              <p className="mt-1 text-sm text-slate-600">Current counts returned by the BlockCert reporting API.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" icon={RefreshCw} onClick={fetchStats} isLoading={loading}>Refresh</Button>
              <Button variant="primary" size="sm" icon={Download} onClick={handleExportCSV} disabled={!stats || loading}>Export CSV</Button>
            </div>
          </header>

          {errorMessage && (
            <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
              <span>{errorMessage}</span>
              <Button variant="outline" size="sm" onClick={fetchStats} isLoading={loading}>Try again</Button>
            </div>
          )}

          {loading ? (
            <div role="status" aria-live="polite" className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading report data…</div>
          ) : stats ? (
            <>
              <section aria-label="Current report metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {metricDefinitions.map((metric) => <MetricCard key={metric.key} metric={metric} value={stats[metric.key]} />)}
              </section>
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <h2 className="text-base font-bold text-slate-950">About these figures</h2>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
                  Counts are provided by the reporting endpoint and reflect its current database query scope. The page does not infer blockchain health or calculate success rates from these totals.
                </p>
              </section>
            </>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">No report data is available yet.</div>
          )}
        </main>
      </div>
    </div>
  );
}
