import React from 'react';
import { ShieldCheck, AlertCircle, Ban, Clock, CheckCircle2 } from 'lucide-react';

export default function StatusBadge({ status, size = 'normal' }) {
  const isLarge = size === 'large';
  const paddingClass = isLarge ? 'px-4 py-1.5 text-sm font-bold' : 'px-2.5 py-0.5 text-xs font-semibold';

  const normalizedStatus = String(status || 'UNKNOWN').toUpperCase();
  const configs = {
    VERIFIED: { label: 'VERIFIED', icon: ShieldCheck, styles: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    ISSUED: { label: 'ISSUED', icon: CheckCircle2, styles: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    APPROVED: { label: 'APPROVED', icon: CheckCircle2, styles: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    PENDING_APPROVAL: { label: 'PENDING APPROVAL', icon: Clock, styles: 'bg-amber-50 text-amber-800 border-amber-200' },
    PENDING_BLOCKCHAIN: { label: 'PENDING BLOCKCHAIN', icon: Clock, styles: 'bg-violet-50 text-violet-800 border-violet-200' },
    FAILED: { label: 'FAILED', icon: AlertCircle, styles: 'bg-rose-50 text-rose-800 border-rose-200' },
    REVOKED: { label: 'REVOKED', icon: Ban, styles: 'bg-rose-50 text-rose-800 border-rose-200' },
    REJECTED: { label: 'REJECTED', icon: Ban, styles: 'bg-rose-50 text-rose-800 border-rose-200' },
    FAILED_CHAIN: { label: 'CHAIN FAILED', icon: AlertCircle, styles: 'bg-rose-50 text-rose-800 border-rose-200' },
    PENDING: { label: 'PENDING', icon: Clock, styles: 'bg-amber-50 text-amber-800 border-amber-200' },
    REQUESTED: { label: 'REQUESTED', icon: Clock, styles: 'bg-amber-50 text-amber-800 border-amber-200' },
    UNDER_REVIEW: { label: 'UNDER REVIEW', icon: Clock, styles: 'bg-amber-50 text-amber-800 border-amber-200' },
    PENDING_CHAIN: { label: 'PENDING CHAIN', icon: Clock, styles: 'bg-violet-50 text-violet-800 border-violet-200' },
    SUPERSEDED: { label: 'SUPERSEDED', icon: AlertCircle, styles: 'bg-violet-50 text-violet-800 border-violet-200' },
    DRAFT: { label: 'DRAFT', icon: AlertCircle, styles: 'bg-slate-100 text-slate-700 border-slate-200' },
  };
  const config = configs[normalizedStatus] || {
    label: normalizedStatus.replaceAll('_', ' '),
    icon: AlertCircle,
    styles: 'bg-slate-100 text-slate-700 border-slate-200',
  };
  const Icon = config.icon;

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border ${config.styles} ${paddingClass}`}>
      <Icon className={isLarge ? 'h-5 w-5' : 'h-3.5 w-3.5'} aria-hidden="true" />
      <span>{config.label}</span>
    </span>
  );
}
