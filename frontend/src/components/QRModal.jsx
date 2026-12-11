import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { X, Copy, Check, ExternalLink, QrCode } from 'lucide-react';

export default function QRModal({ certificateId, isOpen, onClose }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll('button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen || !certificateId) return null;

  const verifyUrl = `${window.location.origin}/verify/${encodeURIComponent(certificateId)}`;

  const copyToClipboard = async () => {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError('Copy is unavailable in this browser. You can select the address above the QR code.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-fade-in">
      <div ref={dialogRef} className="bg-white rounded-2xl shadow-2xl border border-slate-100 max-w-sm w-full p-6 relative" role="dialog" aria-modal="true" aria-labelledby="certificate-qr-title" tabIndex={-1}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close QR code dialog"
          className="absolute top-4 right-4 rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-center">
          <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3">
            <QrCode className="w-6 h-6" />
          </div>

          <h3 id="certificate-qr-title" className="text-lg font-bold text-slate-900">Certificate QR Code</h3>
          <p className="text-xs text-slate-500 mt-1">
            Scan this code to open the public verification page for this certificate.
          </p>

          <div className="my-5 p-4 bg-slate-50 border border-slate-200 rounded-xl inline-block shadow-inner">
            <QRCodeSVG
              value={verifyUrl}
              size={180}
              level="H"
              includeMargin={true}
              fgColor="#1e3a8a"
            />
          </div>

          <div className="bg-slate-100 p-2.5 rounded-lg text-[10px] font-mono text-slate-700 break-all mb-4" aria-label="Public verification link">
            {verifyUrl}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={copyToClipboard}
              className="flex-1 flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2 rounded-xl text-xs transition"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Copied Link' : 'Copy Verification Link'}</span>
            </button>

            <a
              href={`/verify/${encodeURIComponent(certificateId)}`}
              target="_blank"
              rel="noreferrer"
              className="flex-1 flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 rounded-xl text-xs transition shadow-sm"
            >
              <span>Verify Now</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
          {copyError && <p role="alert" className="mt-3 text-left text-[11px] text-rose-700">{copyError}</p>}
          <p aria-live="polite" className="sr-only">{copied ? 'Verification link copied.' : ''}</p>
        </div>
      </div>
    </div>
  );
}
