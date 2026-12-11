const mongoose = require("mongoose");
const College = require("../models/College");
const Department = require("../models/Department");
const Course = require("../models/Course");
const Batch = require("../models/Batch");

const GLOBAL_STUDENT_ADMIN_ROLES = new Set(["admin", "super_admin"]);

class StudentAccessError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function getReferenceId(value) {
  if (value && typeof value === "object" && value._id) return value._id;
  return value;
}

function hasReferenceValue(value) {
  return value !== undefined && value !== null && value !== "";
}

function getStudentAccessScope(req, { allowStudent = false } = {}) {
  const role = req?.user?.role;

  if (GLOBAL_STUDENT_ADMIN_ROLES.has(role)) {
    return { role, kind: "global", filter: {} };
  }

  if (role === "college_admin") {
    const collegeId = getReferenceId(req.user.collegeRef);
    if (!collegeId || !mongoose.Types.ObjectId.isValid(String(collegeId))) return null;
    return {
      role,
      kind: "college",
      collegeId: String(collegeId),
      filter: { college: collegeId },
    };
  }

  if (role === "department_admin" || role === "department_staff") {
    const departmentId = getReferenceId(req.user.departmentRef);
    if (!departmentId || !mongoose.Types.ObjectId.isValid(String(departmentId))) return null;
    return {
      role,
      kind: "department",
      departmentId: String(departmentId),
      filter: { departmentRef: departmentId },
    };
  }

  if (allowStudent && role === "student") {
    const studentId = getReferenceId(req.user.studentRef);
    if (!studentId || !mongoose.Types.ObjectId.isValid(String(studentId))) return null;
    return {
      role,
      kind: "student",
      studentId: String(studentId),
      filter: { _id: studentId },
    };
  }

  return null;
}

function combineQueries(...filters) {
  const activeFilters = filters.filter((filter) => filter && Object.keys(filter).length > 0);
  if (activeFilters.length === 0) return {};
  if (activeFilters.length === 1) return activeFilters[0];
  return { $and: activeFilters };
}

async function findByIdentifier(Model, value, identifierFields, label) {
  const identifier = getReferenceId(value);
  if (!hasReferenceValue(identifier)) return null;
  if (typeof identifier !== "string" && !mongoose.Types.ObjectId.isValid(identifier)) {
    throw new StudentAccessError(400, `Invalid ${label} reference.`);
  }

  const stringIdentifier = String(identifier);
  let record = null;
  if (mongoose.Types.ObjectId.isValid(stringIdentifier)) {
    record = await Model.findById(stringIdentifier);
  }
  if (!record) {
    record = await Model.findOne({
      $or: identifierFields.map((field) => ({ [field]: stringIdentifier })),
    });
  }
  if (!record) throw new StudentAccessError(400, `Selected ${label} was not found.`);
  return record;
}

async function resolveStudentReferences(req, values = {}) {
  const role = req?.user?.role;
  const collegeAdmin = role === "college_admin";
  const departmentUser = role === "department_admin" || role === "department_staff";
  let college = null;
  let department = null;

  if (collegeAdmin) {
    const ownCollegeId = getReferenceId(req.user.collegeRef);
    if (!ownCollegeId || !mongoose.Types.ObjectId.isValid(String(ownCollegeId))) {
      throw new StudentAccessError(403, "This College Admin account has no valid college assignment.");
    }
    college = await College.findById(ownCollegeId);
    if (!college) throw new StudentAccessError(403, "This College Admin account has no valid college assignment.");

    if (hasReferenceValue(values.college)) {
      const requestedCollege = await findByIdentifier(
        College,
        values.college,
        ["collegeId", "collegeCode"],
        "college"
      );
      if (String(requestedCollege._id) !== String(college._id)) {
        throw new StudentAccessError(403, "College Admins may manage students only in their assigned college.");
      }
    }
  } else if (departmentUser) {
    const ownDepartmentId = getReferenceId(req.user.departmentRef);
    if (!ownDepartmentId || !mongoose.Types.ObjectId.isValid(String(ownDepartmentId))) {
      throw new StudentAccessError(403, "This department account has no valid department assignment.");
    }
    department = await Department.findById(ownDepartmentId);
    if (!department) throw new StudentAccessError(403, "This department account has no valid department assignment.");
    college = await College.findById(getReferenceId(department.college));
    if (!college) throw new StudentAccessError(403, "This department account has no valid college assignment.");

    if (hasReferenceValue(values.department)) {
      const requestedDepartment = await findByIdentifier(
        Department,
        values.department,
        ["departmentId", "departmentCode"],
        "department"
      );
      if (String(requestedDepartment._id) !== String(department._id)) {
        throw new StudentAccessError(403, "Department accounts may manage students only in their assigned department.");
      }
    }
    if (hasReferenceValue(values.college)) {
      const requestedCollege = await findByIdentifier(College, values.college, ["collegeId", "collegeCode"], "college");
      if (String(requestedCollege._id) !== String(college._id)) {
        throw new StudentAccessError(403, "Department accounts may manage students only in their assigned college.");
      }
    }
  } else if (hasReferenceValue(values.college)) {
    college = await findByIdentifier(
      College,
      values.college,
      ["collegeId", "collegeCode"],
      "college"
    );
  }

  const [resolvedDepartment, course, batch] = await Promise.all([
    department || findByIdentifier(Department, values.department, ["departmentId", "departmentCode"], "department"),
    findByIdentifier(Course, values.course, ["courseId"], "course"),
    findByIdentifier(Batch, values.batch, ["batchId"], "batch"),
  ]);
  department = resolvedDepartment;

  const referencedCollegeIds = [department?.college, course?.college, batch?.college]
    .filter(Boolean)
    .map((id) => String(getReferenceId(id)));

  if (departmentUser) {
    for (const reference of [course, batch]) {
      if (reference && String(getReferenceId(reference.department)) !== String(department._id)) {
        throw new StudentAccessError(403, "Department accounts may use only courses and batches assigned to their department.");
      }
    }
  }

  if (!college && referencedCollegeIds.length > 0) {
    const firstCollegeId = referencedCollegeIds[0];
    if (referencedCollegeIds.some((id) => id !== firstCollegeId)) {
      throw new StudentAccessError(400, "Department, course, and batch must belong to the same college.");
    }
    college = await College.findById(firstCollegeId);
    if (!college) throw new StudentAccessError(400, "The selected academic references have no valid college.");
  }

  if (college) {
    const collegeId = String(college._id);
    for (const reference of [department, course, batch]) {
      if (reference && String(getReferenceId(reference.college)) !== collegeId) {
        const statusCode = collegeAdmin ? 403 : 400;
        throw new StudentAccessError(statusCode, "College, department, course, and batch references must belong to the same college.");
      }
    }
  }

  if (department && course?.department && String(getReferenceId(course.department)) !== String(department._id)) {
    throw new StudentAccessError(400, "The selected course does not belong to the selected department.");
  }
  if (department && batch?.department && String(getReferenceId(batch.department)) !== String(department._id)) {
    throw new StudentAccessError(400, "The selected batch does not belong to the selected department.");
  }
  if (course && batch?.course && String(getReferenceId(batch.course)) !== String(course._id)) {
    throw new StudentAccessError(400, "The selected batch does not belong to the selected course.");
  }

  return { college, department, course, batch };
}

function toStudentDto(student, { includePhone = false } = {}) {
  const record = typeof student?.toObject === "function" ? student.toObject() : student;
  const college = record.college && typeof record.college === "object" && record.college.collegeName
    ? {
        _id: String(record.college._id),
        collegeName: record.college.collegeName,
        collegeCode: record.college.collegeCode,
      }
    : null;

  return {
    _id: String(record._id),
    name: record.name,
    email: record.email,
    registerNumber: record.registerNumber,
    department: record.department,
    degree: record.degree,
    institution: record.institution,
    batch: record.batch,
    academicRecordId: record.academicRecordId || "",
    merkleRoot: record.merkleRoot || "",
    college,
    ...(includePhone ? { phone: record.phone || "" } : {}),
  };
}

function handleStudentError(err, res) {
  if (err instanceof StudentAccessError) {
    return res.status(err.statusCode).json({ success: false, message: err.message });
  }
  if (err?.code === 11000) {
    return res.status(400).json({ success: false, message: "A student record or account with those details already exists." });
  }
  if (err?.name === "ValidationError" || err?.name === "CastError") {
    return res.status(400).json({ success: false, message: "Student request contains invalid data." });
  }
  return res.status(500).json({ success: false, message: "Student operation could not be completed." });
}

module.exports = {
  StudentAccessError,
  combineQueries,
  findByIdentifier,
  getReferenceId,
  getStudentAccessScope,
  handleStudentError,
  hasReferenceValue,
  resolveStudentReferences,
  toStudentDto,
};
