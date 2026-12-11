import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Check,
  FileCheck2,
  Fingerprint,
  GraduationCap,
  Search,
  ShieldCheck,
} from 'lucide-react';

const capabilities = [
  {
    icon: Building2,
    title: 'Institution-issued records',
    description: 'Credentials start with academic records managed by participating institutions.',
  },
  {
    icon: Fingerprint,
    title: 'Tamper-evident proofs',
    description: 'Cryptographic proofs help establish whether a credential matches its registered record.',
  },
  {
    icon: Search,
    title: 'Simple public checks',
    description: 'A certificate ID or document can be checked without creating a BlockCert account.',
  },
];

const steps = [
  ['01', 'Record', 'An institution prepares and issues an academic credential.'],
  ['02', 'Anchor', 'The certificate proof is connected to the configured blockchain registry.'],
  ['03', 'Verify', 'A recipient or employer checks the record through the public verification page.'],
];

export default function LandingPage() {
  const [certificateId, setCertificateId] = useState('');
  const navigate = useNavigate();

  const handleVerifySubmit = (event) => {
    event.preventDefault();
    const value = certificateId.trim();
    if (value) navigate(`/verify/${encodeURIComponent(value)}`);
  };

  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-900">
      <Navbar />

      <main className="flex-1">
        <section className="relative isolate overflow-hidden bg-slate-50">
          <div className="absolute -right-24 -top-24 -z-10 h-80 w-80 rounded-full bg-blue-100/70 blur-3xl" aria-hidden="true" />
          <div className="absolute -bottom-32 left-1/3 -z-10 h-72 w-72 rounded-full bg-cyan-100/60 blur-3xl" aria-hidden="true" />
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[1.1fr_.9fr] lg:px-8 lg:py-24">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-800 shadow-sm">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Trusted academic credentials
              </div>
              <h1 className="mt-6 text-4xl font-bold leading-[1.08] tracking-tight text-slate-950 sm:text-5xl lg:text-6xl">
                Credentials you can trust.{' '}
                <span className="text-blue-700">Proof you can check.</span>
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-slate-600 sm:text-lg">
                BlockCert helps institutions issue academic credentials and gives recipients a clear way to verify a certificate online.
              </p>

              <form onSubmit={handleVerifySubmit} className="mt-8 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg shadow-slate-900/5 sm:flex sm:items-center sm:gap-2">
                <label className="sr-only" htmlFor="landing-certificate-id">Certificate ID</label>
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    id="landing-certificate-id"
                    type="text"
                    value={certificateId}
                    onChange={(event) => setCertificateId(event.target.value)}
                    placeholder="Enter a certificate ID"
                    autoComplete="off"
                    required
                    className="w-full rounded-xl border border-transparent bg-white py-3 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-300 focus:outline-none focus:ring-4 focus:ring-blue-100"
                  />
                </div>
                <button type="submit" className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 sm:mt-0 sm:w-auto">
                  Verify certificate <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </form>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />No account required</span>
                <Link to="/verify" className="font-semibold text-blue-700 hover:text-blue-800">Other verification options <ArrowUpRight className="inline h-3.5 w-3.5" aria-hidden="true" /></Link>
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-lg">
              <div className="absolute inset-4 rounded-[2rem] bg-blue-200/40 blur-2xl" aria-hidden="true" />
              <div className="relative rounded-[1.75rem] border border-slate-200 bg-white p-5 shadow-xl shadow-slate-900/10 sm:p-7">
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-5">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700">Credential verification</p>
                    <h2 className="mt-2 text-xl font-bold tracking-tight text-slate-950">One clear source of proof</h2>
                  </div>
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><BadgeCheck className="h-6 w-6" aria-hidden="true" /></span>
                </div>
                <div className="space-y-3 py-5">
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-blue-700 ring-1 ring-slate-200"><GraduationCap className="h-4 w-4" aria-hidden="true" /></span>
                    <div><p className="text-sm font-semibold text-slate-900">Academic record</p><p className="mt-0.5 text-xs text-slate-500">Issued by an institution</p></div>
                  </div>
                  <div className="ml-7 h-5 border-l border-dashed border-blue-300" aria-hidden="true" />
                  <div className="flex items-center gap-3 rounded-2xl border border-blue-100 bg-blue-50/70 p-4">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-blue-700 ring-1 ring-blue-100"><Fingerprint className="h-4 w-4" aria-hidden="true" /></span>
                    <div><p className="text-sm font-semibold text-slate-900">Digital proof</p><p className="mt-0.5 text-xs text-slate-500">Checked against its registered record</p></div>
                  </div>
                  <div className="ml-7 h-5 border-l border-dashed border-emerald-300" aria-hidden="true" />
                  <div className="flex items-center gap-3 rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-emerald-700 ring-1 ring-emerald-100"><FileCheck2 className="h-4 w-4" aria-hidden="true" /></span>
                    <div><p className="text-sm font-semibold text-slate-900">Public result</p><p className="mt-0.5 text-xs text-slate-500">A straightforward verification status</p></div>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
                  <span>For learners, institutions and employers</span>
                  <Link to="/verify" className="font-semibold text-blue-700 hover:text-blue-800">Learn more</Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.15em] text-blue-700">Designed around trust</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950">Academic records, easier to verify.</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">A practical workflow connects institutional issuance with transparent verification.</p>
          </div>
          <div className="mt-9 grid gap-4 md:grid-cols-3">
            {capabilities.map(({ icon: Icon, title, description }) => (
              <article key={title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <h3 className="mt-5 text-base font-bold text-slate-950">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="border-y border-slate-200 bg-slate-50">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-bold uppercase tracking-[0.15em] text-blue-700">How it works</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950">From issuance to verification</h2>
            </div>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {steps.map(([number, title, description]) => (
                <article key={number} className="relative rounded-2xl border border-slate-200 bg-white p-6">
                  <span className="font-mono text-xs font-bold text-blue-700">{number}</span>
                  <h3 className="mt-4 text-lg font-bold text-slate-950">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
                </article>
              ))}
            </div>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link to="/verify" className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-700">Verify a certificate <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
              <Link to="/login" className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">Institution sign in</Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
