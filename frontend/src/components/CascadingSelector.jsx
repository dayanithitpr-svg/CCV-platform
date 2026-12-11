import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { collegeApi, departmentApi, courseApi, batchApi } from '../services/api';
import SearchableSelect from './ui/SearchableSelect';
import { Building, Layers, BookOpen, Calendar, Filter } from 'lucide-react';

export default function CascadingSelector({
  selectedCollege,
  setSelectedCollege,
  selectedDept,
  setSelectedDept,
  selectedCourse,
  setSelectedCourse,
  selectedBatch,
  setSelectedBatch,
  onSelectionChange,
}) {
  const { user } = useAuth();
  const [colleges, setColleges] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);

  const isCollegeAdmin = user?.role === 'college_admin';

  // 1. Fetch Colleges on Load
  useEffect(() => {
    fetchColleges();
  }, []);

  const fetchColleges = async () => {
    try {
      const res = await collegeApi.getAll();
      if (res.success && res.data.length > 0) {
        setColleges(res.data);

        if (isCollegeAdmin && user.collegeRef) {
          const matched = res.data.find((c) => c._id === user.collegeRef._id || c._id === user.collegeRef);
          setSelectedCollege(matched || null);
        } else if (selectedCollege && !res.data.some((college) => college._id === selectedCollege._id)) {
          setSelectedCollege(null);
        }
      }
    } catch (err) {
      console.error('Fetch colleges error:', err);
    }
  };

  // 2. Fetch Departments when College changes
  useEffect(() => {
    if (selectedCollege) {
      fetchDepartments(selectedCollege._id);
    } else {
      setDepartments([]);
      setSelectedDept(null);
    }
  }, [selectedCollege]);

  const fetchDepartments = async (collegeId) => {
    try {
      const res = await departmentApi.getAll(`collegeId=${collegeId}`);
      if (res.success && res.data.length > 0) {
        setDepartments(res.data);
        setSelectedDept((current) => res.data.some((department) => department._id === current?._id) ? current : null);
      } else {
        setDepartments([]);
        setSelectedDept(null);
      }
    } catch (err) {
      console.error('Fetch departments error:', err);
      setDepartments([]);
    }
  };

  // 3. Fetch Courses when Department changes
  useEffect(() => {
    if (selectedCollege && selectedDept) {
      fetchCourses(selectedCollege._id, selectedDept._id);
    } else {
      setCourses([]);
      setSelectedCourse(null);
    }
  }, [selectedCollege, selectedDept]);

  const fetchCourses = async (collegeId, deptId) => {
    try {
      const res = await courseApi.getAll(`collegeId=${collegeId}&departmentId=${deptId}`);
      if (res.success && res.data.length > 0) {
        setCourses(res.data);
        setSelectedCourse((current) => res.data.some((course) => course._id === current?._id) ? current : null);
      } else {
        setCourses([]);
        setSelectedCourse(null);
      }
    } catch (err) {
      console.error('Fetch courses error:', err);
      setCourses([]);
    }
  };

  // 4. Fetch Batches when Course changes
  useEffect(() => {
    if (selectedCollege && selectedDept && selectedCourse) {
      fetchBatches(selectedCollege._id, selectedDept._id, selectedCourse._id);
    } else {
      setBatches([]);
      setSelectedBatch(null);
    }
  }, [selectedCollege, selectedDept, selectedCourse]);

  const fetchBatches = async (collegeId, deptId, courseId) => {
    try {
      const res = await batchApi.getAll(`collegeId=${collegeId}&departmentId=${deptId}&courseId=${courseId}`);
      if (res.success && res.data.length > 0) {
        setBatches(res.data);
        setSelectedBatch((current) => res.data.some((batch) => batch._id === current?._id) ? current : null);
      } else {
        setBatches([]);
        setSelectedBatch(null);
      }
    } catch (err) {
      console.error('Fetch batches error:', err);
      setBatches([]);
    }
  };

  // Trigger callback whenever selection changes
  useEffect(() => {
    if (onSelectionChange) {
      onSelectionChange({
        college: selectedCollege,
        department: selectedDept,
        course: selectedCourse,
        batch: selectedBatch,
      });
    }
  }, [selectedCollege, selectedDept, selectedCourse, selectedBatch]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
        <Filter className="h-4 w-4 text-indigo-600" />
        <span>Choose academic scope</span>
      </div>

      {isCollegeAdmin && !selectedCollege && (
        <p role="status" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          No college is assigned to this account. Contact a platform administrator before managing academic records.
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        {/* 1. Select College */}
        <div className="relative">
          <SearchableSelect
            placeholder="Choose a college..."
            icon={Building}
            disabled={isCollegeAdmin}
            options={colleges.map((c) => ({
              value: c._id,
              label: c.collegeName,
              subtitle: c.district || c.university || '',
              searchTerms: `${c.collegeName} ${c.collegeCode || ''} ${c.district || ''}`,
              original: c,
            }))}
            value={selectedCollege}
            onChange={(opt) => {
              setSelectedCollege(opt?.original || opt || null);
            }}
            typeToSearchText="Type college name (e.g. Nandha, Erode, Kongu)"
            requireQueryToOpen={false}
          />
        </div>

        {/* 2. Select Department */}
        <div className="relative">
          <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900">
            <Layers className="h-4 w-4 shrink-0 text-cyan-700" />
            <select
              aria-label="Select department"
              value={selectedDept?._id || ''}
              onChange={(e) => {
                const found = departments.find((d) => d._id === e.target.value);
                setSelectedDept(found || null);
              }}
              className="w-full cursor-pointer bg-transparent text-sm font-medium text-slate-800 focus:outline-none"
            >
              <option value="">Choose a department</option>
              {departments.length > 0 ? (
                departments.map((d) => (
                  <option key={d._id} value={d._id} className="bg-white text-slate-900">
                    {d.departmentName} ({d.departmentCode})
                  </option>
                ))
              ) : (
                <option value="" disabled className="bg-white text-slate-500">No departments available</option>
              )}
            </select>
          </div>
        </div>

        {/* 3. Select Course */}
        <div className="relative">
          <SearchableSelect
            placeholder="Choose a course..."
            icon={BookOpen}
            disabled={!selectedDept || !courses.length}
            options={courses.map((c) => ({
              value: c._id,
              label: c.courseName || c.name,
              subtitle: c.courseCode || c.degreeType || '',
              searchTerms: `${c.courseName || c.name} ${c.courseCode || ''} ${c.degreeType || ''}`,
              original: c,
            }))}
            value={selectedCourse}
            onChange={(opt) => {
              setSelectedCourse(opt?.original || opt || null);
            }}
            typeToSearchText="Type course name (e.g. CSE, IT, Information)"
            requireQueryToOpen={false}
          />
        </div>

        {/* 4. Select Batch */}
        <div className="relative">
          <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900">
            <Calendar className="h-4 w-4 shrink-0 text-emerald-700" />
            <select
              aria-label="Select batch"
              value={selectedBatch?._id || ''}
              onChange={(e) => {
                const found = batches.find((b) => b._id === e.target.value);
                setSelectedBatch(found || null);
              }}
              className="w-full cursor-pointer bg-transparent text-sm font-medium text-slate-800 focus:outline-none"
            >
              <option value="">Choose a batch</option>
              {batches.length > 0 ? (
                batches.map((b) => (
                  <option key={b._id} value={b._id} className="bg-white text-slate-900">
                    Batch {b.name}
                  </option>
                ))
              ) : (
                <option value="" disabled className="bg-white text-slate-500">No batches available</option>
              )}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
