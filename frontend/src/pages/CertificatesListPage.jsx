import React, { useState, useEffect } from 'react';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import StatusBadge from '../components/StatusBadge';
import QRModal from '../components/QRModal';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import Modal from '../components/ui/Modal';
import EmptyState from '../components/ui/EmptyState';
import { TableSkeleton } from '../components/ui/Skeleton';
import { certificateApi } from '../services/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import {
  Award,
  Search,
  Download,
  QrCode,
  Ban,
  Eye,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Send,
  Replace,
} from 'lucide-react';

export default function CertificatesListPage() {
  const { user } = useAuth();
  const canManageCredentials = ['admin', 'super_admin', 'college_admin', 'department_admin'].includes(user?.role);
  const canSubmitCredentials = ['admin', 'super_admin', 'college_admin', 'department_admin', 'department_staff'].includes(user?.role);
  const { showToast } = useToast();
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [selectedQrCertId, setSelectedQrCertId] = useState(null);

  // Revocation Modal State
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revokeReason, setRevokeReason] = useState('Administrative Audit Correction');
  const [revoking, setRevoking] = useState(false);
  const [processingCertificateId, setProcessingCertificateId] = useState('');
  const [supersedeTarget, setSupersedeTarget] = useState(null);
  const [replacementCertificateId, setReplacementCertificateId] = useState('');
  const [replacementCandidates, setReplacementCandidates] = useState([]);
  const [superseding, setSuperseding] = useState(false);

  const getLifecycleStatus = (certificate) => certificate?.lifecycleStatus || (
    certificate?.status === 'VERIFIED' ? 'ISSUED' : certificate?.status === 'PENDING' ? 'PENDING_APPROVAL' : certificate?.status
  );

  useEffect(() => {
    fetchCertificates();
  }, [search, statusFilter]);

  const fetchCertificates = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      const res = await certificateApi.getAll(params.toString());
      if (res.success) {
        setCertificates(Array.isArray(res.data) ? res.data : []);
      } else {
        throw new Error(res.message || 'Certificates could not be loaded.');
      }
    } catch (err) {
      console.error("Fetch certificates error:", err);
      setCertificates([]);
      setErrorMessage(err.message || 'Certificates could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmRevoke = async (e) => {
    e.preventDefault();
    if (!revokeTarget) return;

    setRevoking(true);
    try {
      const res = await certificateApi.revoke(revokeTarget.certificateId, { reason: revokeReason });
      if (res.success) {
        setRevokeTarget(null);
        fetchCertificates();
      } else {
        throw new Error(res.message || "Revocation failed.");
      }
    } catch (err) {
      console.error("Revocation error:", err);
      showToast(err.message || "Revocation failed.", 'error');
    } finally {
      setRevoking(false);
    }
  };

  const handleApprove = async (certificate) => {
    setProcessingCertificateId(certificate.certificateId);
    try {
      const response = await certificateApi.approve(certificate.certificateId);
      if (!response.success) throw new Error(response.message || 'Approval failed.');
      showToast('Certificate approved. Issue it on-chain as a separate step.', 'success');
      await fetchCertificates();
    } catch (err) {
      showToast(err.message || 'Certificate approval failed.', 'error');
    } finally {
      setProcessingCertificateId('');
    }
  };

  const handleIssue = async (certificate) => {
    setProcessingCertificateId(certificate.certificateId);
    try {
      const response = await certificateApi.confirm({ certificateId: certificate.certificateId });
      if (!response.success || response.data?.lifecycleStatus !== 'ISSUED') {
        throw new Error(response.message || 'Blockchain issuance is not yet confirmed.');
      }
      showToast('Certificate issued after blockchain confirmation.', 'success');
      await fetchCertificates();
    } catch (err) {
      showToast(err.message || 'Blockchain issuance could not be confirmed.', 'error');
      await fetchCertificates();
    } finally {
      setProcessingCertificateId('');
    }
  };

  const handleReject = async (certificate) => {
    const reason = window.prompt(`Reason for rejecting ${certificate.certificateId}:`);
    if (!reason?.trim()) return;
    setProcessingCertificateId(certificate.certificateId);
    try {
      const response = await certificateApi.reject(certificate.certificateId, { reason: reason.trim() });
      if (!response.success) throw new Error(response.message || 'Rejection failed.');
      showToast('Certificate request rejected.', 'success');
      await fetchCertificates();
    } catch (err) {
      showToast(err.message || 'Certificate rejection failed.', 'error');
    } finally {
      setProcessingCertificateId('');
    }
  };

  const getReferenceId = (value) => String(value?._id || value || '');
  const getReplacementCandidates = (certificate) => certificates.filter((candidate) => (
    candidate.certificateId !== certificate.certificateId &&
    getLifecycleStatus(candidate) === 'ISSUED' &&
    candidate.status === 'VERIFIED' &&
    getReferenceId(candidate.student) === getReferenceId(certificate.student) &&
    getReferenceId(candidate.course) === getReferenceId(certificate.course)
  ));

  const openSupersedeDialog = async (certificate) => {
    let candidates = getReplacementCandidates(certificate);
    if (!candidates.length && certificate.student?._id && certificate.course?._id) {
      setSuperseding(true);
      try {
        const params = new URLSearchParams({
          studentId: certificate.student._id,
          courseId: certificate.course._id,
          status: 'ISSUED',
        });
        const response = await certificateApi.getAll(params.toString());
        if (response.success && Array.isArray(response.data)) {
          candidates = response.data.filter((candidate) => (
            candidate.certificateId !== certificate.certificateId &&
            getLifecycleStatus(candidate) === 'ISSUED' && candidate.status === 'VERIFIED'
          ));
        }
      } catch (err) {
        showToast(err.message || 'Replacement certificates could not be loaded.', 'error');
        return;
      } finally {
        setSuperseding(false);
      }
    }
    if (!candidates.length) {
      showToast('No other issued certificate for the same student and course is available as a replacement.', 'error');
      return;
    }
    setSupersedeTarget(certificate);
    setReplacementCandidates(candidates);
    setReplacementCertificateId(candidates[0].certificateId);
  };

  const handleConfirmSupersede = async (event) => {
    event.preventDefault();
    if (!supersedeTarget || !replacementCertificateId) return;
    setSuperseding(true);
    try {
      const response = await certificateApi.supersede(supersedeTarget.certificateId, {
        replacementCertificateId,
      });
      if (!response.success) throw new Error(response.message || 'Certificate could not be superseded.');
      setSupersedeTarget(null);
      showToast(`Certificate superseded by ${replacementCertificateId}.`, 'success');
      await fetchCertificates();
    } catch (err) {
      showToast(err.message || 'Certificate could not be superseded.', 'error');
    } finally {
      setSuperseding(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <Navbar onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} isSidebarOpen={sidebarOpen} />

      <div className="flex-1 flex">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 min-w-0 p-6 max-w-7xl mx-auto w-full space-y-6">
          {/* Header Card */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
            <div>
                <div className="text-xs font-bold text-indigo-600 uppercase tracking-wider mb-1">
                Certificate Lifecycle
              </div>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
                <Award className="w-6 h-6 text-indigo-600" />
                Certificate Requests and Issuance
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Review certificate requests, record approval or rejection, then submit approved records for blockchain issuance.
              </p>
            </div>

            {canSubmitCredentials && <Button variant="primary" size="md" icon={Award} to="/admin/issue">
              Issue New Certificate
            </Button>}
          </div>

          {errorMessage && (
            <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
              <span>{errorMessage}</span>
              <Button variant="outline" size="sm" onClick={fetchCertificates} isLoading={loading}>Try again</Button>
            </div>
          )}

          {/* Search & Filter Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="relative flex-1 w-full">
              <Input
                icon={Search}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by certificate ID, student name, or course..."
              />
            </div>

            <div className="w-full sm:w-64">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: '', label: 'All Credential Statuses' },
                  { value: 'PENDING_APPROVAL', label: 'PENDING APPROVAL' },
                  { value: 'APPROVED', label: 'APPROVED' },
                  { value: 'PENDING_BLOCKCHAIN', label: 'PENDING BLOCKCHAIN' },
                  { value: 'ISSUED', label: 'ISSUED' },
                  { value: 'FAILED', label: 'FAILED' },
                  { value: 'REJECTED', label: 'REJECTED' },
                  { value: 'REVOKED', label: 'REVOKED' },
                  { value: 'SUPERSEDED', label: 'SUPERSEDED' },
                ]}
              />
            </div>
          </div>

          {/* Certificates Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="p-3.5 pl-5">Certificate ID</th>
                    <th className="p-3.5">Student Name</th>
                    <th className="p-3.5">Course / Degree</th>
                    <th className="p-3.5">Grade</th>
                    <th className="p-3.5">Issue Date</th>
                    <th className="p-3.5">Lifecycle Status</th>
                    <th className="p-3.5 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {loading ? (
                    <tr>
                      <td colSpan="7" className="p-6">
                        <TableSkeleton rows={6} />
                      </td>
                    </tr>
                  ) : errorMessage ? (
                    <tr><td colSpan="7" className="p-8 text-center text-sm text-slate-500">Registry data is unavailable.</td></tr>
                  ) : certificates.length > 0 ? (
                    certificates.map((cert) => (
                      <tr key={cert._id} className="hover:bg-slate-50/80 transition">
                        <td className="p-3.5 pl-5 font-mono text-indigo-600 font-bold">
                          {cert.certificateId}
                        </td>
                        <td className="p-3.5 font-bold text-slate-900">
                          {cert.student ? cert.student.name : 'N/A'}
                        </td>
                        <td className="p-3.5 text-slate-600">
                          {cert.course ? (cert.course.courseName || cert.course.name || 'N/A') : 'N/A'}
                        </td>
                        <td className="p-3.5 font-bold text-slate-900">{cert.grade}</td>
                        <td className="p-3.5 text-slate-500">{cert.completionDate}</td>
                        <td className="p-3.5">
                          <StatusBadge status={getLifecycleStatus(cert)} />
                        </td>
                        <td className="p-3.5 pr-5 text-right space-x-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={Eye}
                            to={`/admin/certificates/${encodeURIComponent(cert.certificateId)}`}
                            title="View certificate details"
                            aria-label={`View details for ${cert.certificateId}`}
                          />
                          <button
                            onClick={() => setSelectedQrCertId(cert.certificateId)}
                            className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                            title="Show Verification QR Code"
                          >
                            <QrCode className="w-4 h-4" />
                          </button>

                          {cert.pdfUrl && (
                            <button
                              type="button"
                              onClick={() => certificateApi.downloadPdf(cert.certificateId)
                                .catch((err) => showToast(err.message || 'Certificate download failed.', 'error'))}
                              className="inline-block p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                              title="Download PDF"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                          )}

                          {canManageCredentials && getLifecycleStatus(cert) === 'PENDING_APPROVAL' && (
                            <>
                              <button
                                type="button"
                                disabled={Boolean(processingCertificateId)}
                                onClick={() => handleApprove(cert)}
                                className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition disabled:opacity-50"
                                title="Approve certificate request"
                              ><CheckCircle2 className="w-4 h-4" /></button>
                              <button
                                type="button"
                                disabled={Boolean(processingCertificateId)}
                                onClick={() => handleReject(cert)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition disabled:opacity-50"
                                title="Reject certificate request"
                              ><XCircle className="w-4 h-4" /></button>
                            </>
                          )}

                          {canManageCredentials && (
                            ['APPROVED', 'FAILED'].includes(getLifecycleStatus(cert)) ||
                            (getLifecycleStatus(cert) === 'PENDING_BLOCKCHAIN' && Boolean(cert.transactionHash))
                          ) && (
                            <button
                              type="button"
                              disabled={Boolean(processingCertificateId)}
                              onClick={() => handleIssue(cert)}
                              className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition disabled:opacity-50"
                              title={getLifecycleStatus(cert) === 'PENDING_BLOCKCHAIN' ? 'Reconcile pending blockchain issuance' : 'Submit or reconcile blockchain issuance'}
                            ><Send className="w-4 h-4" /></button>
                          )}

                          {canManageCredentials && getLifecycleStatus(cert) === 'ISSUED' && (
                            <button
                              onClick={() => setRevokeTarget(cert)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                              title="Revoke Certificate On-Chain"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          )}

                          {canManageCredentials && getLifecycleStatus(cert) === 'ISSUED' && (
                            <button
                              type="button"
                              disabled={Boolean(processingCertificateId) || Boolean(superseding)}
                              onClick={() => openSupersedeDialog(cert)}
                              className="p-1.5 text-violet-700 hover:bg-violet-50 rounded-lg transition disabled:opacity-50"
                              title="Supersede with another issued certificate for the same student and course"
                              aria-label={`Supersede ${cert.certificateId}`}
                            ><Replace className="w-4 h-4" /></button>
                          )}
                          {cert.supersededByCertificateId && (
                            <span className="ml-1 text-[10px] font-semibold text-violet-800" title="Replacement certificate ID">
                              → {cert.supersededByCertificateId}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="7" className="p-8">
                        <EmptyState
                          title="No Certificates Found"
                          description="No certificate records match your search or status criteria."
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      </div>

      {/* QR Code Verification Modal */}
      <QRModal
        certificateId={selectedQrCertId}
        isOpen={Boolean(selectedQrCertId)}
        onClose={() => setSelectedQrCertId(null)}
      />

      {/* Revocation Confirmation Modal */}
      <Modal
        isOpen={!!revokeTarget}
        onClose={() => setRevokeTarget(null)}
        title="Revoke Academic Certificate On-Chain"
        subtitle={revokeTarget ? `Target: ${revokeTarget.certificateId} (${revokeTarget.student?.name || 'Student'})` : ''}
      >
        {revokeTarget && (
          <form onSubmit={handleConfirmRevoke} className="space-y-4 text-xs">
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-xs">Irreversible Blockchain Action</div>
                <div className="text-[11px] text-rose-700 mt-0.5">
                  Revoking this certificate updates the Polygon smart contract state to REVOKED. All future public QR scans and employer verifications will mark this document as invalid.
                </div>
              </div>
            </div>

            <Select
              label="Select Official Reason for Revocation"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              options={[
                'Administrative Audit Correction',
                'Fraudulent Document Submission',
                'Degree Requirement Incomplete',
                'Administrative Recall by Registrar',
              ]}
            />

            <div className="pt-2 flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => setRevokeTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="danger"
                isLoading={revoking}
                icon={Ban}
              >
                Confirm On-Chain Revocation
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(supersedeTarget)}
        onClose={() => setSupersedeTarget(null)}
        title="Supersede certificate"
        subtitle={supersedeTarget ? `Original: ${supersedeTarget.certificateId}` : ''}
      >
        {supersedeTarget && (
          <form onSubmit={handleConfirmSupersede} className="space-y-4 text-xs">
            <div className="rounded-xl border border-violet-200 bg-violet-50 p-3.5 text-violet-950">
              This changes the original certificate's current status. The replacement must be issued for the same student and course.
            </div>
            <Select
              label="Issued replacement certificate"
              value={replacementCertificateId}
              onChange={(event) => setReplacementCertificateId(event.target.value)}
              options={replacementCandidates.map((candidate) => ({
                value: candidate.certificateId,
                label: `${candidate.certificateId} · ${candidate.student?.name || 'Student'}`,
              }))}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setSupersedeTarget(null)}>Cancel</Button>
              <Button type="submit" variant="primary" icon={Replace} isLoading={superseding} disabled={!replacementCertificateId}>
                Confirm supersession
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
