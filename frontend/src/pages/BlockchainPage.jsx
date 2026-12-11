import React, { useState } from 'react';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import Button from '../components/ui/Button';
import { AlertTriangle, ArrowRight, Blocks, FileCheck2, RadioTower, ShieldCheck } from 'lucide-react';

export default function BlockchainPage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 font-sans text-slate-900">
      <Navbar onToggleSidebar={() => setSidebarOpen((open) => !open)} isSidebarOpen={sidebarOpen} />
      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <main className="mx-auto w-full min-w-0 max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
          <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Blocks className="h-5 w-5" aria-hidden="true" /></span>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">Platform operations</p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">Blockchain integration</h1>
                <p className="mt-1 text-sm text-slate-600">Review the current limits of the node status information available to this interface.</p>
              </div>
            </div>
          </header>

          <section role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-amber-950">Live node health is not verified by the current API</h2>
                <p className="mt-2 max-w-4xl text-sm leading-6 text-amber-900">
                  The backend response can return fallback network details when its RPC request fails, without marking them as fallback. This page therefore does not show a block height, contract address, signer state, or “operational” badge as live data.
                </p>
              </div>
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700"><RadioTower className="h-5 w-5" aria-hidden="true" /></span>
                <div><h2 className="text-base font-bold text-slate-950">Runtime diagnostics</h2><p className="mt-0.5 text-xs text-slate-500">Evidence required for a trustworthy status view</p></div>
              </div>
              <ul className="mt-5 space-y-3 text-sm text-slate-700">
                <li className="flex gap-2"><span className="mt-0.5 text-amber-600">•</span><span>RPC connection state and verified chain ID</span></li>
                <li className="flex gap-2"><span className="mt-0.5 text-amber-600">•</span><span>Configured contract address confirmed against the connected network</span></li>
                <li className="flex gap-2"><span className="mt-0.5 text-amber-600">•</span><span>Recent block height sourced from a successful RPC response</span></li>
              </ul>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><ShieldCheck className="h-5 w-5" aria-hidden="true" /></span>
                <div><h2 className="text-base font-bold text-slate-950">Available workflows</h2><p className="mt-0.5 text-xs text-slate-500">Current UI entry points backed by existing API calls</p></div>
              </div>
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                <Button variant="outline" size="md" icon={FileCheck2} to="/admin/certificates">Certificate registry</Button>
                <Button variant="outline" size="md" icon={ArrowRight} to="/admin/batches">Batch management</Button>
              </div>
              <p className="mt-4 text-xs leading-5 text-slate-500">Issuance and batch anchoring can submit real transactions when an authorized operator uses those workflows. No transaction is started from this status page.</p>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
