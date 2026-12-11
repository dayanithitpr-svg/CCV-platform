import React, { useState, useEffect } from 'react';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import CascadingSelector from '../components/CascadingSelector';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import Badge from '../components/ui/Badge';
import { studentApi, certificateApi } from '../services/api';
import {
  Award,
  Sparkles,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  ExternalLink,
  FileCheck,
  User,
  Hash,
  Lock,
} from 'lucide-react';

export default function IssueCertificatePage() {
  const [students, setStudents] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(false);

  // Cascading Selector State
  const [selectedCollege, setSelectedCollege] = useState(null);
  const [selectedDept, setSelectedDept] = useState(null);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [selectedBatch, setSelectedBatch] = useState(null);

  // Form State
  const [studentId, setStudentId] = useState('');
  const [certificateId, setCertificateId] = useState(`BCERT-2026-${Math.floor(100000 + Math.random() * 900000)}`);
  const [certificateType, setCertificateType] = useState('Final Degree Certificate');
  const [grade, setGrade] = useState('');
  const [completionDate, setCompletionDate] = useState('');

  // Processing State
  const [issuanceStep, setIssuanceStep] = useState(0); // 0: Idle, 1: Processing, 2: Success
  const [resultData, setResultData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    fetchFilteredStudents();
  }, [selectedCollege, selectedDept, selectedCourse, selectedBatch]);

  const fetchFilteredStudents = async () => {
    setLoadingStudents(true);
    try {
      let queryParams = 'limit=100';
      if (selectedCollege) queryParams += `&collegeId=${selectedCollege._id}`;
      if (selectedDept) queryParams += `&departmentId=${selectedDept._id}`;
      if (selectedCourse) queryParams += `&courseId=${selectedCourse._id}`;
      if (selectedBatch) queryParams += `&batchId=${selectedBatch._id}`;

      const res = await studentApi.getAll(queryParams);
      if (res.success) {
        setStudents(res.data);
        if (res.data.length > 0) {
          setStudentId(res.data[0]._id);
        } else {
          setStudentId('');
        }
      }
    } catch (err) {
      console.error('Fetch filtered students error:', err);
    } finally {
      setLoadingStudents(false);
    }
  };

  const selectedStudentObj = students.find((s) => s._id === studentId);

  const handleIssueSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!studentId || !selectedCourse?._id) {
      setErrorMsg('Select a student and an assigned course before preparing a certificate.');
      return;
    }
    if (!grade.trim() || !completionDate) {
      setErrorMsg('Enter the approved grade and completion date from the academic record.');
      return;
    }

    if (!selectedStudentObj) return;

    try {
      setIssuanceStep(1);

      // Prepare certificate record via backend API
      const res = await certificateApi.prepare({
        studentId: selectedStudentObj._id,
        courseId: selectedCourse._id,
        certificateId,
        grade: grade.trim(),
        completionDate,
        certificateType,
      });

      if (!res.success || !res.data?.certificateId) throw new Error(res.message || 'Certificate request could not be prepared.');

      setResultData({
        certificateId: res.data.certificateId,
        studentName: selectedStudentObj.name,
        registerNumber: selectedStudentObj.registerNumber,
        qrVerificationUrl: res.data.qrVerificationUrl,
        lifecycleStatus: 'PENDING_APPROVAL',
      });

      setIssuanceStep(2);
    } catch (err) {
      console.error('Issuance error:', err);
      setErrorMsg(err.message || 'Issuance failed');
      setIssuanceStep(0);
    }
  };

  const workflowSteps = [
    { num: 1, title: 'Roster and course', icon: User },
    { num: 2, title: 'Private draft and hash', icon: FileCheck },
    { num: 3, title: 'Institutional approval', icon: ShieldCheck },
    { num: 4, title: 'Blockchain confirmation', icon: Lock },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <Navbar onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} isSidebarOpen={sidebarOpen} />

      <div className="flex-1 flex">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 min-w-0 p-6 max-w-5xl mx-auto w-full space-y-6">
          {/* Header Card */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
            <div>
              <div className="text-xs font-bold text-indigo-600 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Institutional Issuance Engine</span>
              </div>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
                <Award className="w-6 h-6 text-indigo-600" />
                Prepare Academic Certificate Request
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Prepare an access-scoped certificate request. Approval and blockchain issuance happen as separate recorded steps.
              </p>
            </div>
          </div>

          {/* Cascading Hierarchy Selector */}
          <CascadingSelector
            selectedCollege={selectedCollege}
            setSelectedCollege={setSelectedCollege}
            selectedDept={selectedDept}
            setSelectedDept={setSelectedDept}
            selectedCourse={selectedCourse}
            setSelectedCourse={setSelectedCourse}
            selectedBatch={selectedBatch}
            setSelectedBatch={setSelectedBatch}
          />

          {/* Certificate lifecycle */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
            <div className="flex items-center justify-between min-w-[560px] gap-2">
              {workflowSteps.map((step, index) => {
                const IconComp = step.icon;
                const currentStep = issuanceStep === 1 ? 2 : issuanceStep === 2 ? 3 : 1;
                const isActive = issuanceStep > 0 && step.num === currentStep;
                const isComplete = step.num < currentStep;

                return (
                  <React.Fragment key={step.num}>
                    <div className="flex flex-col items-center text-center space-y-1.5 flex-1">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs transition ${
                          isComplete
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : isActive
                            ? 'bg-indigo-600 text-white animate-pulse'
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        <IconComp className="w-4 h-4" />
                      </div>
                      <span className="text-[10px] font-bold text-slate-700 leading-tight">
                        {step.title}
                      </span>
                    </div>
                    {index < workflowSteps.length - 1 && (
                      <div className="w-6 h-[2px] bg-slate-200 shrink-0 self-center mb-4" />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {errorMsg && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-900 text-xs flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              <div>
                <div className="font-bold">Issuance Error</div>
                <div className="text-rose-700 mt-0.5">{errorMsg}</div>
              </div>
            </div>
          )}

          {/* Stepper Processing State */}
          {issuanceStep === 1 && (
            <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 shadow-xs space-y-3">
              <RefreshCw className="w-10 h-10 text-indigo-600 animate-spin mx-auto" />
              <div className="text-base font-black text-slate-900">
                Preparing a private certificate draft...
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Validating the selected roster records and hashing canonical certificate data. No blockchain transaction is submitted at this step.
              </p>
            </div>
          )}

          {/* Success Result Step */}
          {issuanceStep === 2 && resultData && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 sm:p-8 shadow-xs text-amber-950 space-y-5">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0 shadow-md">
                  <AlertCircle className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-900">
                    Certificate request prepared; approval is still required.
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Student <span className="font-bold text-slate-900">{resultData.studentName} ({resultData.registerNumber})</span> • Certificate ID <span className="font-mono font-bold text-indigo-600">{resultData.certificateId}</span>
                  </p>
                </div>
              </div>

              <div className="bg-white p-4 rounded-xl border border-amber-200 text-xs grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Lifecycle Status</span>
                  <span className="font-mono font-bold text-amber-700">{resultData.lifecycleStatus}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Next step</span>
                  <span className="font-mono text-slate-700 font-bold">Review, approve, then issue on-chain</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <Button
                  variant="outline"
                  size="md"
                  className="flex-1"
                  icon={ExternalLink}
                  to={`/verify/${encodeURIComponent(resultData.certificateId)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View Current Status
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => {
                    setIssuanceStep(0);
                    setCertificateId(`BCERT-2026-${Math.floor(100000 + Math.random() * 900000)}`);
                    setGrade('');
                    setCompletionDate('');
                  }}
                  icon={RefreshCw}
                >
                  Prepare Another Request
                </Button>
              </div>
            </div>
          )}

          {/* Main Issuance Form */}
          {issuanceStep === 0 && (
            <form onSubmit={handleIssueSubmit} className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200 shadow-xs space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
                <Select
                  label={`Select Target Student (${students.length} in selected batch)`}
                  required
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  disabled={loadingStudents || students.length === 0}
                >
                  {students.length > 0 ? (
                    students.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.registerNumber} – {s.name}
                      </option>
                    ))
                  ) : (
                    <option value="">No students found in selected batch</option>
                  )}
                </Select>

                <Input
                  label="Academic Certificate / Credential ID"
                  required
                  value={certificateId}
                  onChange={(e) => setCertificateId(e.target.value)}
                  icon={Hash}
                  className="font-mono font-bold text-indigo-600"
                />
              </div>

              {/* Selected Student Detail Card */}
              {selectedStudentObj && (
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-slate-900 text-sm">{selectedStudentObj.name}</span>
                      <Badge variant="indigo">{selectedStudentObj.registerNumber}</Badge>
                    </div>
                    <p className="text-slate-500 text-[11px]">
                      {selectedStudentObj.degree || 'Degree not provided'} • {selectedStudentObj.institution || 'Institution not provided'} ({selectedStudentObj.batch})
                    </p>
                  </div>
                  <Badge variant="emerald" icon={ShieldCheck}>
                    Roster Record
                  </Badge>
                </div>
              )}

              <Select
                label="Credential Document Type"
                value={certificateType}
                onChange={(e) => setCertificateType(e.target.value)}
                options={[
                  'Final Degree Certificate',
                  'Consolidated Academic Marksheet',
                  'Provisional Degree Certificate',
                ]}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
                <Input
                  label="Approved grade or result"
                  required
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  maxLength={40}
                  placeholder="Enter from the verified academic record"
                />
                <Input
                  label="Completion date"
                  type="date"
                  required
                  value={completionDate}
                  onChange={(e) => setCompletionDate(e.target.value)}
                />
              </div>

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="w-full"
                  disabled={!studentId || !selectedCourse?._id}
                  icon={Award}
                >
                  Prepare Certificate for Approval
                </Button>
              </div>
            </form>
          )}
        </main>
      </div>
    </div>
  );
}
