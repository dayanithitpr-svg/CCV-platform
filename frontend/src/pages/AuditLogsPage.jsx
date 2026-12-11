import React, { useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import Button from '../components/ui/Button';
import SearchableSelect from '../components/ui/SearchableSelect';
import EmptyState from '../components/ui/EmptyState';
import { apiRequest } from '../services/api';
import {
  ClipboardList,
  Search,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Clock,
  User,
} from 'lucide-react';

export default function AuditLogsPage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  const fetchLogs = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const res = await apiRequest('/dashboard/audit-logs');
      setLogs(res.success ? res.data || [] : []);
    } catch (err) {
      setErrorMessage(err.message || 'Failed to load audit logs');
      setLogs([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const categories = [
    { value: 'Administrative', label: 'Administrative Actions' },
    { value: 'Verification', label: 'Verification Queries' },
  ];

  const filteredLogs = logs.filter((log) => {
    const matchesSearch =
      search === '' ||
      log.description.toLowerCase().includes(search.toLowerCase()) ||
      log.id.toLowerCase().includes(search.toLowerCase()) ||
      log.actor.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = categoryFilter === '' || log.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      <Navbar onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} isSidebarOpen={sidebarOpen} />

      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 min-w-0 p-4 md:p-8 max-w-7xl mx-auto w-full">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div>
              <div className="flex items-center gap-2 text-indigo-700 font-semibold text-xs tracking-wider uppercase mb-1">
                <ClipboardList className="w-4 h-4" /> System Audit Trail
              </div>
              <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight">
                Security & Activity Audit Logs
              </h1>
              <p className="text-slate-600 text-sm mt-1">
                Immutable activity logs for credential issuance, verification, and system changes.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                icon={RefreshCw}
                onClick={fetchLogs}
                isLoading={loading}
                className="text-xs"
              >
                Refresh Log
              </Button>
            </div>
          </div>

          {/* Filters Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 mb-6 shadow-sm flex flex-col md:flex-row items-center gap-4">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by event description, log ID, or actor..."
                className="w-full bg-white border border-slate-300 text-slate-900 text-xs rounded-xl pl-10 pr-4 py-2.5 focus:outline-none focus:border-indigo-500 font-sans"
              />
            </div>

            <div className="w-full md:w-64">
              <SearchableSelect
                options={categories}
                value={categoryFilter}
                onChange={setCategoryFilter}
                placeholder="Filter by Event Category..."
                clearable
              />
            </div>
          </div>

          {/* Audit Logs List */}
          <div className="space-y-3">
            {errorMessage && (
              <div role="alert" className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-sm">
                {errorMessage}
              </div>
            )}
            {loading ? (
              <div role="status" className="p-10 text-center text-slate-500 bg-white border border-slate-200 rounded-2xl">
                Loading audit events...
              </div>
            ) : filteredLogs.length === 0 ? (
              <EmptyState
                title="No Audit Logs Found"
                description="No administrative or verification events match the current filters."
              />
            ) : filteredLogs.map((log) => (
              <div
                key={log.id}
                className="bg-white border border-slate-200 hover:border-blue-200 rounded-2xl p-4 shadow-sm transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5">
                  <div className={`p-2.5 rounded-xl shrink-0 mt-0.5 ${
                    log.status !== 'SUCCESS'
                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}>
                    {log.status !== 'SUCCESS' ? <AlertTriangle className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                  </div>

                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap mb-1">
                      <span className="font-mono text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                        {log.id}
                      </span>
                      <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                        {log.action}
                      </span>
                      <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full border border-slate-200 font-medium">
                        {log.category}
                      </span>
                      {log.phase === 'INTENT' && log.outcomePending && (
                        <span className="text-[10px] bg-amber-50 text-amber-800 px-2 py-0.5 rounded-full border border-amber-200 font-semibold">
                          Outcome pending reconciliation
                        </span>
                      )}
                      {log.phase === 'INTENT' && !log.outcomePending && log.resolutionOutcome && (
                        <span className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full border border-slate-200 font-semibold">
                          Resolved: {log.resolutionOutcome}
                        </span>
                      )}
                      {log.reconciled && (
                        <span className="text-[10px] bg-blue-50 text-blue-800 px-2 py-0.5 rounded-full border border-blue-200 font-semibold">
                          Manually reconciled
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed font-sans mb-1.5">
                      {log.description}
                    </p>

                    <div className="flex items-center gap-4 text-[11px] text-slate-500">
                      <span className="flex items-center gap-1 text-slate-600">
                        <User className="w-3 h-3 text-slate-500" />
                        {log.actor}
                      </span>
                      <span className="flex items-center gap-1 text-slate-500 font-mono">
                        <Clock className="w-3 h-3 text-slate-500" />
                        {log.timestamp}
                      </span>
                    </div>
                    {log.reconciled && log.reconciliationEvidence && (
                      <p className="mt-1 text-[11px] text-blue-800">
                        Reconciliation evidence: <span className="font-mono">{log.reconciliationEvidence}</span>
                      </p>
                    )}
                  </div>
                </div>

                {log.hash && (
                  <div className="shrink-0 font-mono text-[11px] text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 flex items-center gap-2">
                    <span className="text-[10px] text-slate-500 uppercase">Proof Hash:</span>
                    <span className="text-indigo-700">{log.hash}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
