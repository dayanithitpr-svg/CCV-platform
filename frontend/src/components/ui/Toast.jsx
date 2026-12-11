import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

export default function Toast({ message, type = 'info', onClose }) {
  if (!message) return null;

  const styles = {
    success: 'bg-emerald-50 text-emerald-950 border-emerald-200',
    error: 'bg-rose-50 text-rose-950 border-rose-200',
    warning: 'bg-amber-50 text-amber-950 border-amber-200',
    info: 'bg-blue-50 text-blue-950 border-blue-200',
  };

  const icons = {
    success: CheckCircle2,
    error: XCircle,
    warning: AlertTriangle,
    info: Info,
  };

  const IconComp = icons[type] || Info;

  return (
    <div className="fixed bottom-5 right-5 z-[60] animate-slide-up max-w-[calc(100vw-2.5rem)] sm:max-w-md" role={type === 'error' ? 'alert' : 'status'} aria-live={type === 'error' ? 'assertive' : 'polite'}>
      <div className={`flex items-center gap-3 px-4 py-3 rounded-xl border shadow-lg shadow-slate-900/10 ${styles[type]} text-xs`}>
        <IconComp className="w-5 h-5 shrink-0" />
        <p className="flex-1 font-medium break-words">{message}</p>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Dismiss message" className="opacity-70 hover:opacity-100 transition">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
