import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import StatusBadge from '../components/StatusBadge';
import Button from '../components/ui/Button';
import QRModal from '../components/QRModal';
import { certificateApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  Fingerprint,
  GraduationCap,
  QrCode,
  ShieldCheck,
} from 'lucide-react';

function formatDate(value) {
  if (!value) return 'Not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function DetailItem({ label, value, mono = false }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">{label}</dt>
      <dd className={`mt-1.5 break-words text-sm font-semibold text-slate-900 ${mono ? 'font-mono text-xs' : ''}`}>{value || 'Not provided'}</dd>
    </div>
  );
}

export default function CertificateDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [certificate, setCertificate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloadLoading, setDownloadLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const isStudent = user?.role === 'student';
  const backPath = isStudent ? '/student/dashboard' : '/admin/certificates';

  const loadCertificate = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const response = await certificateApi.getById(id);
      if (!response.success || !response.data) {
        throw new Error(response.message || 'Certificate details could not be loaded.');
      }
      setCertificate(response.data);
    } catch (error) {
      setCertificate(null);
      setErrorMessage(error.message || 'Certificate details could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadCertificate();
  }, [loadCertificate]);

  const studentName = certificate?.student?.name;
  const courseName = certificate?.course?.courseName || certificate?.course?.name;
  const hasTransaction = Boolean(certificate?.transactionHash);
  const lifecycleStatus = certificate?.lifecycleStatus || certificate?.status;
  const isIssued = lifecycleStatus === 'ISSUED' && certificate?.verificationStatus === 'VERIFIED';
  const canDownloadPdf = Boolean(certificate?.pdfUrl) &&
    !['REJECTED', 'REVOKED', 'SUPERSEDED'].includes(lifecycleStatus) &&
    (!isStudent || isIssued);
  const publicVerifyUrl = certificate?.certificateId ? `/verify/${encodeURIComponent(certificate.certificateId)}` : '/verify';

  const downloadPdf = async () => {
    setDownloadError('');
    setDownloadLoading(true);
    try {
      await certificateApi.downloadPdf(certificate.certificateId);
    } catch (error) {
      setDownloadError(error.message || 'Certificate download failed.');
    } finally {
      setDownloadLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar onToggleSidebar={() => setSidebarOpen((open) => !open)} isSidebarOpen={sidebarOpen} />
      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <main className="mx-auto w-full min-w-0 max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
          <Link to={backPath} className="inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-slate-600 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to {isStudent ? 'my certificates' : 'certificate registry'}
          </Link>

          {loading ? (
            <div role="status" aria-live="polite" className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading certificate details…</div>
          ) : errorMessage ? (
            <div role="alert" className="rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
              <FileCheck2 className="mx-auto h-9 w-9 text-rose-600" aria-hidden="true" />
              <h1 className="mt-3 text-lg font-bold text-slate-950">Certificate unavailable</h1>
              <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">{errorMessage}</p>
              <Button variant="outline" size="sm" onClick={loadCertificate} className="mt-5">Try again</Button>
            </div>
          ) : certificate && (
            <>
              <header className="flex flex-col justify-between gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-start sm:p-7">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={lifecycleStatus} />
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-600">{certificate.certificateId}</span>
                  </div>
                  <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-950">{courseName || certificate.certificateType || 'Academic credential'}</h1>
                  <p className="mt-1 text-sm text-slate-600">{certificate.institutionId || 'Institution not provided'}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="outline" size="sm" icon={QrCode} onClick={() => setQrOpen(true)}>Show QR</Button>
                  <Button variant="outline" size="sm" icon={ExternalLink} to={publicVerifyUrl}>Current public status</Button>
                </div>
              </header>

              <section aria-labelledby="certificate-record-heading" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><GraduationCap className="h-5 w-5" aria-hidden="true" /></span>
                  <div>
                    <h2 id="certificate-record-heading" className="text-base font-bold text-slate-950">Academic record</h2>
                    <p className="mt-0.5 text-xs text-slate-500">Information currently stored for this certificate.</p>
                  </div>
                </div>
                <dl className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <DetailItem label="Certificate ID" value={certificate.certificateId} mono />
                  <DetailItem label="Student" value={studentName} />
                  <DetailItem label="Course or program" value={courseName} />
                  <DetailItem label="Certificate type" value={certificate.certificateType} />
                  <DetailItem label="Grade" value={certificate.grade} />
                  <DetailItem label="Completion date" value={formatDate(certificate.completionDate)} />
                  <DetailItem label="Lifecycle status" value={lifecycleStatus} />
                  <DetailItem label="Verification status" value={certificate.verificationStatus} />
                </dl>
              </section>

              <div className="grid gap-6 lg:grid-cols-[1.15fr_.85fr]">
                <section aria-labelledby="proof-heading" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700"><Fingerprint className="h-5 w-5" aria-hidden="true" /></span>
                    <div>
                      <h2 id="proof-heading" className="text-base font-bold text-slate-950">Proof and chain record</h2>
                      <p className="mt-0.5 text-xs text-slate-500">Values read from the certificate record.</p>
                    </div>
                  </div>
                  <dl className="mt-5 space-y-3">
                    <DetailItem label="Certificate hash" value={certificate.certificateHash} mono />
                    <DetailItem label="Transaction hash" value={certificate.transactionHash} mono />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <DetailItem label="Block number" value={certificate.blockNumber ? String(certificate.blockNumber) : null} mono />
                      <DetailItem label="Issuer address" value={certificate.issuerAddress} mono />
                    </div>
                    {!hasTransaction && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">No transaction reference is stored on this certificate record.</p>}
                  </dl>
                </section>

                <section aria-labelledby="history-heading" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><CalendarDays className="h-5 w-5" aria-hidden="true" /></span>
                    <div>
                      <h2 id="history-heading" className="text-base font-bold text-slate-950">Record history</h2>
                      <p className="mt-0.5 text-xs text-slate-500">Available timestamps and current state.</p>
                    </div>
                  </div>
                  <ol className="mt-5 space-y-4">
                    {certificate.createdAt && (
                      <li className="flex gap-3">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700"><FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" /></span>
                        <div><p className="text-sm font-semibold text-slate-900">Record created</p><p className="mt-0.5 text-xs text-slate-500">{formatDate(certificate.createdAt)}</p></div>
                      </li>
                    )}
                    {certificate.issuedAt && certificate.status !== 'PENDING' && (
                      <li className="flex gap-3">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /></span>
                        <div><p className="text-sm font-semibold text-slate-900">Issuance recorded</p><p className="mt-0.5 text-xs text-slate-500">{formatDate(certificate.issuedAt)}</p></div>
                      </li>
                    )}
                    {certificate.status === 'REVOKED' && (
                      <li className="flex gap-3">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-700"><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /></span>
                        <div><p className="text-sm font-semibold text-rose-800">Certificate revoked</p><p className="mt-0.5 text-xs text-slate-600">{certificate.revocationReason || 'No revocation reason was recorded.'}</p></div>
                      </li>
                    )}
                  </ol>
                  {certificate.supersededByCertificateId && (
                    <p className="mt-4 rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs text-violet-950">
                      Superseded by{' '}
                      <Link className="font-bold underline" to={`${isStudent ? '/student/certificates' : '/admin/certificates'}/${encodeURIComponent(certificate.supersededByCertificateId)}`}>
                        {certificate.supersededByCertificateId}
                      </Link>
                    </p>
                  )}
                  {certificate.supersedesCertificateId && (
                    <p className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-950">
                      Replacement for{' '}
                      <Link className="font-bold underline" to={`${isStudent ? '/student/certificates' : '/admin/certificates'}/${encodeURIComponent(certificate.supersedesCertificateId)}`}>
                        {certificate.supersedesCertificateId}
                      </Link>
                    </p>
                  )}
                </section>
              </div>

              {canDownloadPdf && (
                <div className="flex flex-col items-end gap-2">
                  {downloadError && (
                    <p role="alert" className="text-right text-sm text-rose-700">{downloadError}</p>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    icon={FileCheck2}
                    disabled={downloadLoading}
                    onClick={downloadPdf}
                  >
                    {downloadLoading ? 'Downloading certificate PDF…' : isIssued ? 'Download issued certificate PDF' : 'Download private draft PDF'}
                  </Button>
                </div>
              )}
            </>
          )}
        </main>
      </div>
      <QRModal certificateId={certificate?.certificateId || null} isOpen={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}
