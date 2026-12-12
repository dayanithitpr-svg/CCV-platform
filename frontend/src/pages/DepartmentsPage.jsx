import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Modal from '../components/ui/Modal';
import EmptyState from '../components/ui/EmptyState';
import SearchableSelect from '../components/ui/SearchableSelect';
import Select from '../components/ui/Select';
import { departmentApi, collegeApi } from '../services/api';
import {
  Layers,
  Plus,
  Search,
  Building,
  Hash,
  CheckCircle,
  X,
  RefreshCw,
  BookOpen,
  Users,
  UserPlus,
} from 'lucide-react';

export default function DepartmentsPage() {
  const { user } = useAuth();
  const canCreateDepartment = ['admin', 'super_admin', 'college_admin'].includes(user?.role);
  const canManageStaff = ['admin', 'super_admin', 'college_admin', 'department_admin'].includes(user?.role);
  const assignedCollegeId = String(
    user?.collegeRef?._id || user?.collegeRef || user?.departmentRef?.college?._id || user?.departmentRef?.college || ''
  );
  const scopedCollegeUser = ['college_admin', 'department_admin'].includes(user?.role);
  const [departments, setDepartments] = useState([]);
  const [colleges, setColleges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedCollegeId, setSelectedCollegeId] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Modal & Form state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formCollegeId, setFormCollegeId] = useState('');
  const [departmentCode, setDepartmentCode] = useState('');
  const [departmentName, setDepartmentName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [staffDepartment, setStaffDepartment] = useState(null);
  const [departmentUsers, setDepartmentUsers] = useState([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState('department_staff');
  const [invitingStaff, setInvitingStaff] = useState(false);
  const [resendingUserId, setResendingUserId] = useState(null);

  useEffect(() => {
    fetchColleges();
  }, []);

  useEffect(() => {
    fetchDepartments();
  }, [search, selectedCollegeId]);

  const fetchColleges = async () => {
    try {
      if (scopedCollegeUser) {
        if (!assignedCollegeId) throw new Error('This account has no valid college assignment.');
        if (user?.collegeRef?.collegeName) {
          setColleges([user.collegeRef]);
        } else {
          const res = await collegeApi.getById(assignedCollegeId);
          if (!res.success || !res.data) throw new Error(res.message || 'Assigned college could not be loaded.');
          setColleges([res.data]);
        }
        setSelectedCollegeId(assignedCollegeId);
        setFormCollegeId(assignedCollegeId);
      } else {
        const res = await collegeApi.getAll();
        setColleges(res.success && Array.isArray(res.data) ? res.data : []);
      }
    } catch (err) {
      setColleges([]);
      setLoadError(err.message || 'Colleges could not be loaded.');
    }
  };

  const fetchDepartments = async () => {
    setLoading(true);
    setLoadError('');
    try {
      let params = [];
      if (search) params.push(`search=${encodeURIComponent(search)}`);
      if (selectedCollegeId) params.push(`collegeId=${encodeURIComponent(selectedCollegeId)}`);
      
      const queryStr = params.length > 0 ? params.join('&') : '';
      const res = await departmentApi.getAll(queryStr);
      if (res.success) {
        setDepartments(Array.isArray(res.data) ? res.data : []);
      } else {
        throw new Error(res.message || 'Departments could not be loaded.');
      }
    } catch (err) {
      setDepartments([]);
      setLoadError(err.message || 'Departments could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateDepartment = async (e) => {
    e.preventDefault();
    if (!canCreateDepartment) return;
    if (!formCollegeId || !departmentCode || !departmentName) {
      setStatusMessage({ type: 'error', text: 'Please fill in all required fields' });
      return;
    }
    setSubmitting(true);
    setStatusMessage(null);

    try {
      const res = await departmentApi.create({
        collegeId: formCollegeId,
        departmentCode: departmentCode.toUpperCase(),
        departmentName,
      });

      if (res.success) {
        setStatusMessage({ type: 'success', text: `Department ${departmentCode.toUpperCase()} created successfully` });
        setIsAddOpen(false);
        setDepartmentCode('');
        setDepartmentName('');
        setFormCollegeId('');
        fetchDepartments();
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message || 'Failed to create department' });
    } finally {
      setSubmitting(false);
    }
  };

  const openStaffManager = async (department) => {
    setStaffDepartment(department);
    setDepartmentUsers([]);
    setStaffError('');
    setStaffLoading(true);
    setStaffRole(user?.role === 'department_admin' ? 'department_staff' : 'department_staff');
    try {
      const response = await departmentApi.getUsers(department._id || department.departmentId);
      if (!response.success) throw new Error(response.message || 'Department team could not be loaded.');
      setDepartmentUsers(Array.isArray(response.data) ? response.data : []);
    } catch (err) {
      setStaffError(err.message || 'Department team could not be loaded.');
    } finally {
      setStaffLoading(false);
    }
  };

  const handleInviteStaff = async (event) => {
    event.preventDefault();
    if (!staffDepartment || !staffName.trim() || !staffEmail.trim()) return;
    setInvitingStaff(true);
    setStaffError('');
    try {
      const response = await departmentApi.createUser(staffDepartment._id || staffDepartment.departmentId, {
        name: staffName.trim(),
        email: staffEmail.trim(),
        role: user?.role === 'department_admin' ? 'department_staff' : staffRole,
      });
      if (!response.success) throw new Error(response.message || 'Staff invitation could not be sent.');
      setStaffName('');
      setStaffEmail('');
      const refreshed = await departmentApi.getUsers(staffDepartment._id || staffDepartment.departmentId);
      if (refreshed.success) setDepartmentUsers(Array.isArray(refreshed.data) ? refreshed.data : []);
      setStatusMessage({ type: 'success', text: `Invitation sent to ${response.data?.email || 'the department team member'}.` });
    } catch (err) {
      setStaffError(err.message || 'Staff invitation could not be sent.');
    } finally {
      setInvitingStaff(false);
    }
  };

  const handleResendInvitation = async (member) => {
    if (!staffDepartment) return;
    setResendingUserId(member._id);
    setStaffError('');
    try {
      const response = await departmentApi.resendUserInvitation(
        staffDepartment._id || staffDepartment.departmentId,
        member._id
      );
      if (!response.success) throw new Error(response.message || 'Invitation could not be resent.');
      setStatusMessage({ type: 'success', text: `Invitation resent to ${member.email}.` });
    } catch (err) {
      setStaffError(err.message || 'Invitation could not be resent.');
    } finally {
      setResendingUserId(null);
    }
  };

  const collegeOptions = colleges.map((c) => ({
    value: c._id || c.collegeCode,
    label: `${c.collegeName} (${c.collegeCode})`,
    searchText: `${c.collegeName} ${c.collegeCode}`,
  }));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      <Navbar onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} isSidebarOpen={sidebarOpen} />

      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 min-w-0 p-4 md:p-8 max-w-7xl mx-auto w-full">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div>
              <div className="flex items-center gap-2 text-indigo-700 font-semibold text-xs tracking-wider uppercase mb-1">
                <Layers className="w-4 h-4" /> Academic Structure
              </div>
              <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight">
                Academic Departments
              </h1>
              <p className="text-slate-600 text-sm mt-1">
                Manage academic departments across affiliated institutions.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                icon={RefreshCw}
                onClick={fetchDepartments}
                className="text-xs"
              >
                Refresh
              </Button>
              {canCreateDepartment && <Button
                variant="primary"
                icon={Plus}
                onClick={() => {
                  setFormCollegeId(scopedCollegeUser ? assignedCollegeId : '');
                  setIsAddOpen(true);
                }}
                className="text-xs font-bold"
              >
                Add Department
              </Button>}
            </div>
          </div>

          {loadError && (
            <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
              <span>{loadError}</span>
              <Button variant="outline" size="sm" onClick={() => { fetchColleges(); fetchDepartments(); }}>Try again</Button>
            </div>
          )}

          {/* Toast Notification */}
          {statusMessage && (
            <div
              className={`p-4 rounded-xl mb-6 flex items-center justify-between border ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <div className="flex items-center gap-3 text-sm">
                {statusMessage.type === 'success' ? <CheckCircle className="w-5 h-5 shrink-0" /> : <X className="w-5 h-5 shrink-0" />}
                <span>{statusMessage.text}</span>
              </div>
              <button onClick={() => setStatusMessage(null)} className="text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Filters Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 mb-6 shadow-sm flex flex-col md:flex-row items-center gap-4">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search department name or code..."
                className="w-full bg-white border border-slate-300 text-slate-900 text-xs rounded-xl pl-10 pr-4 py-2.5 focus:outline-none focus:border-indigo-500 font-sans"
              />
            </div>

            {!scopedCollegeUser && <div className="w-full md:w-80">
              <SearchableSelect
                options={collegeOptions}
                value={selectedCollegeId}
                onChange={setSelectedCollegeId}
                placeholder="Filter by College..."
                clearable
              />
            </div>}
          </div>

          {/* Department List Grid */}
          {loading ? (
            <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-2 border-indigo-500 border-t-transparent mb-3" />
              <div className="text-sm text-slate-500">Loading academic departments...</div>
            </div>
          ) : departments.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {departments.map((dept) => {
                const colName = typeof dept.college === 'object' ? dept.college?.collegeName : 'Affiliated Institution';
                const colCode = typeof dept.college === 'object' ? dept.college?.collegeCode : 'INST';

                return (
                  <div
                    key={dept._id || dept.departmentId}
                    className="bg-white border border-slate-200 hover:border-blue-200 rounded-2xl p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <span className="px-3 py-1 bg-indigo-50 border border-indigo-100 text-indigo-700 text-xs font-mono font-bold rounded-lg">
                          {dept.departmentCode}
                        </span>
                        <span className="text-[11px] font-mono text-slate-600 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200">
                          {dept.departmentId}
                        </span>
                      </div>

                      <h3 className="text-base font-bold text-slate-900 mb-2 leading-snug">
                        {dept.departmentName}
                      </h3>

                      <div className="flex items-center gap-2 text-xs text-slate-600 mb-4">
                        <Building className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <span className="truncate">{colName} ({colCode})</span>
                      </div>
                    </div>

                    <div className="pt-3.5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                      <div className="flex items-center gap-1.5 text-slate-400">
                        <BookOpen className="w-3.5 h-3.5 text-slate-500" />
                        <span>Active Courses</span>
                      </div>
                      <span className="font-bold text-slate-700 font-mono bg-slate-100 px-2 py-0.5 rounded-md text-[11px]">
                        Active
                      </span>
                    </div>
                    {canManageStaff && (
                      <Button
                        variant="outline"
                        size="sm"
                        icon={Users}
                        className="mt-3 w-full"
                        onClick={() => openStaffManager(dept)}
                      >
                        Manage department team
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              title="No Departments Found"
              description="No academic departments found matching selected filters."
            />
          )}
        </main>
      </div>

      {/* Add Department Modal */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Add Academic Department"
        subtitle="Define new department for an institution"
      >
        <form onSubmit={handleCreateDepartment} className="space-y-4">
          {scopedCollegeUser ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Assigned institution</span>
              <span className="mt-1 block font-semibold">{colleges[0]?.collegeName || 'Your assigned institution'}</span>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Affiliated Institution / College <span className="text-rose-600">*</span>
              </label>
              <SearchableSelect
                options={collegeOptions}
                value={formCollegeId}
                onChange={setFormCollegeId}
                placeholder="Select Institution..."
              />
            </div>
          )}

          <Input
            label="Department Code"
            required
            icon={Hash}
            value={departmentCode}
            onChange={(e) => setDepartmentCode(e.target.value)}
            placeholder="e.g. CSE, ECE, MECH, EEE, CIVIL"
            className="font-mono uppercase font-bold text-indigo-400"
          />

          <Input
            label="Department Name"
            required
            value={departmentName}
            onChange={(e) => setDepartmentName(e.target.value)}
            placeholder="e.g. Computer Science and Engineering"
          />

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
            <Button variant="outline" type="button" onClick={() => setIsAddOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={submitting}>
              Save Department
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(staffDepartment)}
        onClose={() => setStaffDepartment(null)}
        title="Department team"
        subtitle={staffDepartment?.departmentName || 'Manage assigned department users'}
      >
        {staffError && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{staffError}</p>}
        {staffLoading ? (
          <div role="status" className="py-6 text-center text-sm text-slate-500">Loading department team...</div>
        ) : (
          <div className="mb-5 space-y-2">
            {departmentUsers.length ? departmentUsers.map((member) => (
              <div key={member._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{member.name}</p>
                  <p className="truncate text-xs text-slate-600">{member.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  {member.status === 'PENDING' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      icon={RefreshCw}
                      isLoading={resendingUserId === member._id}
                      onClick={() => handleResendInvitation(member)}
                    >
                      Resend
                    </Button>
                  )}
                  <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold uppercase text-slate-700">{member.role.replaceAll('_', ' ')} · {member.status}</span>
                </div>
              </div>
            )) : <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">No department team members found.</p>}
          </div>
        )}
        <form onSubmit={handleInviteStaff} className="space-y-3 border-t border-slate-200 pt-4">
          <h3 className="text-sm font-bold text-slate-900">Invite a team member</h3>
          <Input label="Full name" value={staffName} onChange={(event) => setStaffName(event.target.value)} required maxLength={120} />
          <Input label="Email address" type="email" value={staffEmail} onChange={(event) => setStaffEmail(event.target.value)} required maxLength={254} />
          {user?.role !== 'department_admin' && (
            <Select
              label="Department role"
              value={staffRole}
              onChange={(event) => setStaffRole(event.target.value)}
              options={[
                { value: 'department_staff', label: 'Department Staff' },
                { value: 'department_admin', label: 'Department Admin' },
              ]}
            />
          )}
          <div className="flex justify-end pt-2">
            <Button type="submit" variant="primary" isLoading={invitingStaff} icon={UserPlus} disabled={staffLoading}>
              Send invitation
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
