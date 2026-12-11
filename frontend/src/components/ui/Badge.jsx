import React from 'react';
import { CheckCircle2, Clock, Ban, AlertTriangle, ShieldCheck } from 'lucide-react';

export default function Badge({ status = 'VERIFIED', text = null, variant = null, icon: CustomIcon = null, children }) {
  if (variant) {
    const variantStyles = {
      emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      indigo: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      amber: 'bg-amber-50 text-amber-800 border-amber-200',
      rose: 'bg-rose-50 text-rose-800 border-rose-200',
      slate: 'bg-slate-100 text-slate-700 border-slate-200',
      success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      warning: 'bg-amber-50 text-amber-800 border-amber-200',
      danger: 'bg-rose-50 text-rose-800 border-rose-200',
    };
    const IconComponent = CustomIcon;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold tracking-tight ${variantStyles[variant] || variantStyles.slate}`}>
        {IconComponent && <IconComponent className="w-3 h-3 shrink-0" aria-hidden="true" />}
        <span>{children || text || variant.toUpperCase()}</span>
      </span>
    );
  }

  const normStatus = (status || '').toUpperCase();

  const configs = {
    VERIFIED: {
      label: text || 'BLOCKCHAIN VERIFIED',
      bg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      icon: CheckCircle2,
      dot: 'bg-emerald-500',
    },
    CONFIRMED: {
      label: text || 'CONFIRMED ON POLYGON',
      bg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      icon: CheckCircle2,
      dot: 'bg-emerald-500',
    },
    ANCHORED: {
      label: text || 'ANCHORED ON POLYGON',
      bg: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      icon: ShieldCheck,
      dot: 'bg-indigo-500',
    },
    ISSUED: {
      label: text || 'ISSUED',
      bg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      icon: CheckCircle2,
      dot: 'bg-emerald-500',
    },
    APPROVED: {
      label: text || 'APPROVED',
      bg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      icon: CheckCircle2,
      dot: 'bg-emerald-500',
    },
    GENERATED: {
      label: text || 'MERKLE ROOT GENERATED',
      bg: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      icon: ShieldCheck,
      dot: 'bg-indigo-500',
    },
    PENDING: {
      label: text || 'PENDING ANCHOR',
      bg: 'bg-amber-50 text-amber-800 border-amber-200',
      icon: Clock,
      dot: 'bg-amber-500',
    },
    REQUESTED: {
      label: text || 'REQUESTED',
      bg: 'bg-amber-50 text-amber-800 border-amber-200',
      icon: Clock,
      dot: 'bg-amber-500',
    },
    UNDER_REVIEW: {
      label: text || 'UNDER REVIEW',
      bg: 'bg-amber-50 text-amber-800 border-amber-200',
      icon: Clock,
      dot: 'bg-amber-500',
    },
    PENDING_CHAIN: {
      label: text || 'PENDING ON CHAIN',
      bg: 'bg-violet-50 text-violet-800 border-violet-200',
      icon: Clock,
      dot: 'bg-violet-500',
    },
    REJECTED: {
      label: text || 'REJECTED',
      bg: 'bg-rose-50 text-rose-800 border-rose-200',
      icon: Ban,
      dot: 'bg-rose-500',
    },
    FAILED_CHAIN: {
      label: text || 'BLOCKCHAIN FAILED',
      bg: 'bg-rose-50 text-rose-800 border-rose-200',
      icon: AlertTriangle,
      dot: 'bg-rose-500',
    },
    BLOCKCHAIN_UNAVAILABLE: {
      label: text || 'BLOCKCHAIN UNAVAILABLE',
      bg: 'bg-amber-50 text-amber-800 border-amber-200',
      icon: AlertTriangle,
      dot: 'bg-amber-500',
    },
    SUPERSEDED: {
      label: text || 'SUPERSEDED',
      bg: 'bg-violet-50 text-violet-800 border-violet-200',
      icon: ShieldCheck,
      dot: 'bg-violet-500',
    },
    DRAFT: {
      label: text || 'DRAFT',
      bg: 'bg-slate-100 text-slate-700 border-slate-200',
      icon: Clock,
      dot: 'bg-slate-500',
    },
    REVOKED: {
      label: text || 'REVOKED',
      bg: 'bg-rose-50 text-rose-800 border-rose-200',
      icon: Ban,
      dot: 'bg-rose-500',
    },
    INVALID: {
      label: text || 'INVALID RECORD',
      bg: 'bg-rose-50 text-rose-800 border-rose-200',
      icon: AlertTriangle,
      dot: 'bg-rose-500',
    },
  };

  const config = configs[normStatus] || {
    label: text || normStatus || 'UNKNOWN',
    bg: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: CheckCircle2,
    dot: 'bg-slate-500',
  };

  const IconComponent = config.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold tracking-tight ${config.bg}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${config.dot}`} />
      <IconComponent className="w-3 h-3 shrink-0" />
      <span>{config.label}</span>
    </span>
  );
}
