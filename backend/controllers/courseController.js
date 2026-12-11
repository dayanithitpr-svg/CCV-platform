const mongoose = require("mongoose");
const Course = require("../models/Course");
const College = require("../models/College");
const Department = require("../models/Department");
const {
  getAuthenticatedCollegeId,
  belongsToAuthenticatedCollege,
  getAuthenticatedDepartmentId,
  belongsToAuthenticatedDepartment,
} = require("../utils/collegeScope");

function safeSearch(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100);
}

// @desc Get courses (strictly filtered by departmentId or collegeId)
// @route GET /api/courses or GET /api/departments/:departmentId/courses
const getCourses = async (req, res, next) => {
  try {
    const departmentId = req.params.departmentId || req.query.departmentId;
    let collegeId = req.query.collegeId;
    const ownCollegeId = getAuthenticatedCollegeId(req);
    const ownDepartmentId = getAuthenticatedDepartmentId(req);
    if (ownCollegeId) collegeId = ownCollegeId;
    const search = safeSearch(req.query.search);
    let query = {};

    if ((departmentId !== undefined && typeof departmentId !== "string") ||
        (collegeId !== undefined && typeof collegeId !== "string")) {
      return res.status(400).json({ success: false, message: "Invalid academic reference." });
    }

    if (departmentId) {
      let dept = null;
      if (mongoose.Types.ObjectId.isValid(departmentId)) {
        dept = await Department.findById(departmentId);
      }
      if (!dept) {
        dept = await Department.findOne({ $or: [{ departmentId }, { departmentCode: departmentId }] });
      }
      if (dept && ownDepartmentId && String(dept._id) !== ownDepartmentId) {
        return res.status(404).json({ success: false, message: "Department not found" });
      }
      if (dept) query.department = dept._id;
      else return res.json({ success: true, count: 0, data: [] });
    }

    if (ownDepartmentId) query.department = ownDepartmentId;

    if (collegeId) {
      let col = null;
      if (mongoose.Types.ObjectId.isValid(collegeId)) {
        col = await College.findById(collegeId);
      }
      if (!col) {
        col = await College.findOne({ $or: [{ collegeId }, { collegeCode: collegeId }] });
      }
      if (col) query.college = col._id;
      else return res.json({ success: true, count: 0, data: [] });
    }

    if (search) {
      query.$or = [
        { courseName: { $regex: search, $options: "i" } },
        { name: { $regex: search, $options: "i" } },
        { courseId: { $regex: search, $options: "i" } },
        { degreeType: { $regex: search, $options: "i" } },
      ];
    }

    const courses = await Course.find(query).populate("college department").sort({ courseName: 1 });
    res.json({ success: true, count: courses.length, data: courses });
  } catch (err) {
    next(err);
  }
};

// @desc Get single course
// @route GET /api/courses/:id
const getCourseById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }
    const course = await Course.findById(req.params.id).populate("college department");
    if (!course) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }
    if (!belongsToAuthenticatedCollege(req, course.college)) {
      return res.status(403).json({ success: false, message: "Access forbidden. Course belongs to another college." });
    }
    if (!belongsToAuthenticatedDepartment(req, course.department)) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }
    res.json({ success: true, data: course });
  } catch (err) {
    next(err);
  }
};

// @desc Create course
// @route POST /api/courses
const createCourse = async (req, res, next) => {
  try {
    let { courseId, name, courseName, collegeId, departmentId, degreeType, duration, credits, description, instructor } = req.body || {};
    if ([courseId, name, courseName, collegeId, departmentId, degreeType, duration, description, instructor]
      .some((value) => value !== undefined && typeof value !== "string")) {
      return res.status(400).json({ success: false, message: "Course fields contain invalid values." });
    }
    if (credits !== undefined && (typeof credits !== "number" || !Number.isFinite(credits) || credits < 0)) {
      return res.status(400).json({ success: false, message: "Course credits must be a non-negative number." });
    }
    const ownCollegeId = getAuthenticatedCollegeId(req);
    if (ownCollegeId) collegeId = ownCollegeId;

    const cName = courseName || name;
    if (!cName) {
      return res.status(400).json({ success: false, message: "Course name is required" });
    }

    const cId = courseId || `CRS-${Date.now()}`;

    let collegeRef = null;
    if (collegeId) {
      if (mongoose.Types.ObjectId.isValid(collegeId)) {
        const col = await College.findById(collegeId);
        if (col) collegeRef = col._id;
      } else {
        const col = await College.findOne({ $or: [{ collegeId }, { collegeCode: collegeId }] });
        if (col) collegeRef = col._id;
      }
      if (!collegeRef) return res.status(404).json({ success: false, message: "College not found" });
    }

    let deptRef = null;
    if (departmentId) {
      if (mongoose.Types.ObjectId.isValid(departmentId)) {
        const dept = await Department.findById(departmentId);
        if (dept) deptRef = dept._id;
      } else {
        const dept = await Department.findOne({ $or: [{ departmentId }, { departmentCode: departmentId }] });
        if (dept) deptRef = dept._id;
      }
      if (!deptRef) return res.status(404).json({ success: false, message: "Department not found" });
    }
    if (deptRef) {
      const department = await Department.findById(deptRef).select("college");
      if (!department) return res.status(404).json({ success: false, message: "Department not found" });
      if (collegeRef && String(department.college) !== String(collegeRef)) {
        return res.status(400).json({ success: false, message: "Department does not belong to the selected college." });
      }
      if (!collegeRef) collegeRef = department.college;
    }
    if (!collegeRef || !deptRef) {
      return res.status(400).json({ success: false, message: "Select the owning college and department for this course." });
    }

    const course = await Course.create({
      courseId: cId,
      courseName: cName,
      name: cName,
      college: collegeRef,
      department: deptRef,
      degreeType: degreeType || "",
      duration: duration || "",
      credits: credits === undefined ? 0 : credits,
      description: description || "",
      instructor: instructor || "",
    });
    req.auditAction = "COURSE_CREATE";
    req.auditResourceType = "course";
    req.auditResourceId = course._id;

    res.status(201).json({ success: true, data: course });
  } catch (err) {
    next(err);
  }
};

// @desc Update course
// @route PUT /api/courses/:id
const updateCourse = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id) || !req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ success: false, message: "Invalid course update." });
    }
    const allowedFields = new Set(["name", "courseName", "degreeType", "duration", "credits", "description", "instructor"]);
    if (Object.keys(req.body).some((field) => !allowedFields.has(field))) {
      return res.status(400).json({ success: false, message: "Course ownership and identifiers cannot be changed here." });
    }
    const existing = await Course.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }
    if (!belongsToAuthenticatedCollege(req, existing.college)) {
      return res.status(403).json({ success: false, message: "Access forbidden. Course belongs to another college." });
    }
    const update = { ...req.body };
    if (update.courseName && !update.name) update.name = update.courseName;
    if (update.name && !update.courseName) update.courseName = update.name;
    const course = await Course.findByIdAndUpdate(req.params.id, { $set: update }, {
      returnDocument: "after",
      runValidators: true,
    });
    if (!course) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }
    req.auditAction = "COURSE_UPDATE";
    req.auditResourceType = "course";
    req.auditResourceId = course._id;
    res.json({ success: true, data: course });
  } catch (err) {
    next(err);
  }
};

// @desc Delete course
// @route DELETE /api/courses/:id
const deleteCourse = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }
    const existing = await Course.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }
    if (!belongsToAuthenticatedCollege(req, existing.college)) {
      return res.status(403).json({ success: false, message: "Access forbidden. Course belongs to another college." });
    }
    const course = await Course.findByIdAndDelete(req.params.id);
    if (!course) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }
    req.auditAction = "COURSE_DELETE";
    req.auditResourceType = "course";
    req.auditResourceId = course._id;
    res.json({ success: true, message: "Course deleted successfully" });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getCourses,
  getCourseById,
  createCourse,
  updateCourse,
  deleteCourse,
};
