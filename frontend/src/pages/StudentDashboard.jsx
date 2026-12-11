import React, { useState, useEffect } from 'react';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import StatusBadge from '../components/StatusBadge';
import QRModal from '../components/QRModal';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import EmptyState from '../components/ui/EmptyState';
import { certificateApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  Award,
  QrCode,
  Share2,
  Check,
  Eye,
} from 'lucide-react';

export default function StudentDashboard() {
  const { user } = useAuth();
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [selectedQrCertId, setSelectedQrCertId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    fetchStudentCertificates();
  }, []);

  const fetchStudentCertificates = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const res = await certificateApi.getAll();
      if (res.success) {
        setCertificates(Array.isArray(res.data) ? res.data : []);
      } else {
        throw new Error(res.message || 'Certificates could not be loaded.');
      }
    } catch (err) {
      if (err.status !== 401) console.error("Fetch student certificates error:", err);
      setErrorMessage(err.message || 'Certificates could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyLink = async (certId) => {
    const url = `${window.location.origin}/verify/${encodeURIComponent(certId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(certId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setErrorMessage('This browser could not copy the verification link. Open the certificate to copy it manually.');
    }
  };

  const studentRef = user?.studentRef || {};

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <Navbar onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} isSidebarOpen={sidebarOpen} />

      <div className="flex-1 flex">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 min-w-0 p-4 sm:p-6 max-w-6xl mx-auto w-full space-y-6 overflow-x-hidden">
          {/* Student Profile Banner */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-blue-100 bg-blue-50 text-xl font-bold text-blue-800">
                  {(user?.name || user?.email || 'S').trim().charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700">Student workspace</div>
                  <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">{user?.name || 'Your certificates'}</h1>
                  <p className="mt-1 text-sm text-slate-600">
                    {studentRef.registerNumber || user?.studentId || 'Your issued academic credentials'}
                  </p>
                </div>
              </div>

              {/* Profile Overview Details */}
              <div className="grid w-full grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs md:w-auto sm:grid-cols-3">
                {[
                  ['Institution', studentRef.institution],
                  ['Department', studentRef.department],
                  ['Batch', studentRef.batch],
                ].filter(([, value]) => Boolean(value)).map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">{label}</span>
                    <span className="mt-0.5 block truncate font-semibold text-slate-900">{value}</span>
                  </div>
                ))}
                {!studentRef.institution && !studentRef.department && !studentRef.batch && (
                  <p className="col-span-2 text-xs text-slate-500 sm:col-span-3">Institution details are not available in this account response.</p>
                )}
              </div>
            </div>
          </div>

          {/* Academic Credentials Section */}
          <div id="certificates" className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-black text-slate-900">My Certificates & Marksheets</h2>
                <p className="text-xs text-slate-500">Official verified degree certificates and semester marksheets</p>
              </div>
                  <Badge variant="indigo" icon={Award}>
                {certificates.length} Total Credentials
              </Badge>
            </div>

            {errorMessage && !loading && (
              <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
                <span>{errorMessage}</span>
                <Button variant="outline" size="sm" onClick={fetchStudentCertificates}>Reload</Button>
              </div>
            )}

            {loading ? (
              <div className="p-12 text-center text-slate-500 text-xs bg-white rounded-2xl border border-slate-200">
                Loading academic credentials...
              </div>
            ) : errorMessage ? null : certificates.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                {certificates.map((cert) => (
                  <div
                    key={cert._id}
                    className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 shadow-xs hover:shadow-md transition space-y-4 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <StatusBadge status={cert.lifecycleStatus || cert.status} />
                        <span className="font-mono text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200">
                          {cert.certificateId}
                        </span>
                      </div>

                      <h3 className="font-black text-slate-900 text-base">
                        {cert.course ? (cert.course.courseName || cert.course.name) : 'Degree Certificate'}
                      </h3>

                      <div className="text-xs text-slate-600 mt-2 space-y-1 font-medium">
                        <div>Type: <span className="font-bold text-slate-900">{cert.documentType || 'Semester Marksheet'}</span></div>
                        <div>Issued Date: <span className="font-bold text-slate-900">{cert.completionDate || 'Not provided'}</span></div>
                        {cert.institutionId && <div>Institution: <span className="font-bold text-slate-900">{cert.institutionId}</span></div>}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        icon={QrCode}
                        onClick={() => setSelectedQrCertId(cert.certificateId)}
                      >
                        Show QR
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        icon={Eye}
                        to={`/student/certificates/${encodeURIComponent(cert.certificateId)}`}
                      >
                        Details
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        icon={copiedId === cert.certificateId ? Check : Share2}
                        onClick={() => handleCopyLink(cert.certificateId)}
                        title="Share Verification Link"
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="bg-white rounded-2xl p-8 border border-slate-200">
                <EmptyState
                  title="No Certificates Issued Yet"
                  description="Your institution has not issued any degree certificates or consolidated marksheets to your account yet."
                />
              </div>
            )}
          </div>
        </main>
      </div>

      <QRModal
        certificateId={selectedQrCertId}
        isOpen={Boolean(selectedQrCertId)}
        onClose={() => setSelectedQrCertId(null)}
      />
    </div>
  );
}
