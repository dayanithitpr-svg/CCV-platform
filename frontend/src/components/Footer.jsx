import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

export default function Footer() {
  return (
    <footer className="mt-auto border-t border-slate-200 bg-white py-8 text-xs text-slate-500">
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><ShieldCheck className="h-5 w-5" aria-hidden="true" /></span>
          <div>
            <p className="font-bold text-slate-900">BlockCert</p>
            <p className="mt-0.5">Academic credential verification</p>
          </div>
        </div>
        <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-5 gap-y-2 font-medium">
          <Link to="/verify" className="hover:text-blue-700">Verify a certificate</Link>
          <Link to="/login" className="hover:text-blue-700">Institution sign in</Link>
        </nav>
        <p>© {new Date().getFullYear()} BlockCert</p>
      </div>
    </footer>
  );
}
