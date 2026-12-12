const mongoose = require("mongoose");
const crypto = require("crypto");
const Department = require("../models/Department");
const College = require("../models/College");
const User = require("../models/User");
const emailService = require("../services/emailService");
const { getAuthenticatedCollegeId } = require("../utils/collegeScope");
const { hashOneTimeToken } = require("../utils/oneTimeToken");

function safeSearch(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100);
}

// @desc Get departments (strictly filtered by collegeId query or route parameter)
// @route GET /api/departments or GET /api/colleges/:collegeId/departments
const getDepartments = async (req, res, next) => {
  try {
    const collegeId = req.params.collegeId || req.query.collegeId;
    const ownCollegeId = getAuthenticatedCollegeId(req);
    const effectiveCollegeId = ownCollegeId || collegeId;
    const search = safeSearch(req.query.search);
    let query = {};

    const ownDepartmentId = ["department_admin", "department_staff"].includes(req.user?.role)
      ? String(req.user.departmentRef?._id || req.user.departmentRef || "")
      : null;
    if (ownDepartmentId) {
      if (!mongoose.Types.ObjectId.isValid(ownDepartmentId)) {
        return res.status(403).json({ success: false, message: "This department account has no valid assignment." });
      }
      query._id = ownDepartmentId;
      if (effectiveCollegeId) {
        const assignedDepartment = await Department.findById(ownDepartmentId).select("college");
        const requestedCollege = mongoose.Types.ObjectId.isValid(effectiveCollegeId)
          ? await College.findById(effectiveCollegeId)
          : await College.findOne({ $or: [{ collegeId: effectiveCollegeId }, { collegeCode: effectiveCollegeId }] });
        if (!assignedDepartment || !requestedCollege || String(assignedDepartment.college) !== String(requestedCollege._id)) {
          return res.status(404).json({ success: true, count: 0, data: [] });
        }
      }
    }

    if (effectiveCollegeId && !ownDepartmentId) {
      if (typeof effectiveCollegeId !== "string") {
        return res.status(400).json({ success: false, message: "Invalid college reference." });
      }
      let col = null;
      if (mongoose.Types.ObjectId.isValid(effectiveCollegeId)) {
        col = await College.findById(effectiveCollegeId);
      }
      if (!col) {
        col = await College.findOne({ $or: [{ collegeId: effectiveCollegeId }, { collegeCode: effectiveCollegeId }] });
      }
      if (col) query.college = col._id;
      else return res.json({ success: true, count: 0, data: [] });
    }

    if (search) {
      query.$or = [
        { departmentName: { $regex: search, $options: "i" } },
        { departmentCode: { $regex: search, $options: "i" } },
      ];
    }

    const departments = await Department.find(query).populate("college").sort({ departmentName: 1 });
    res.json({ success: true, count: departments.length, data: departments });
  } catch (err) {
    next(err);
  }
};

// @desc Create department for a college
// @route POST /api/departments
const createDepartment = async (req, res, next) => {
  try {
    let { collegeId, departmentCode, departmentName } = req.body || {};
    if ([collegeId, departmentCode, departmentName].some((value) => value !== undefined && typeof value !== "string")) {
      return res.status(400).json({ success: false, message: "Department fields must be strings." });
    }
    const ownCollegeId = getAuthenticatedCollegeId(req);
    if (ownCollegeId) collegeId = ownCollegeId;
    if (!collegeId || !departmentCode || !departmentName) {
      return res.status(400).json({ success: false, message: "Missing required fields: collegeId, departmentCode, departmentName" });
    }

    let collegeRef = null;
    if (mongoose.Types.ObjectId.isValid(collegeId)) {
      const college = await College.findById(collegeId);
      if (college) collegeRef = college._id;
    }
    if (!collegeRef) {
      const college = await College.findOne({ $or: [{ collegeId }, { collegeCode: collegeId }] });
      if (college) collegeRef = college._id;
    }

    if (!collegeRef) return res.status(404).json({ success: false, message: "College not found" });

    const departmentId = `DEP-${departmentCode.toUpperCase()}-${Date.now()}`;
    const department = await Department.create({
      departmentId,
      college: collegeRef,
      departmentCode: departmentCode.toUpperCase(),
      departmentName,
    });
    req.auditAction = "DEPARTMENT_CREATE";
    req.auditResourceType = "department";
    req.auditResourceId = department._id;

    res.status(201).json({ success: true, data: department });
  } catch (err) {
    next(err);
  }
};

const createDepartmentUser = async (req, res, next) => {
  try {
    const body = req.body || {};
    const { name, email, role } = body;
    if (typeof name !== "string" || !name.trim() || name.trim().length > 120 ||
        typeof email !== "string" || !["department_admin", "department_staff"].includes(role)) {
      return res.status(400).json({ success: false, message: "Name, email, and a valid department role are required." });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Please provide a valid email address." });
    }
    if (!emailService.isSmtpConfigured()) {
      return res.status(503).json({ success: false, message: "Department invitations are unavailable until SMTP is configured." });
    }

    let department = null;
    if (mongoose.Types.ObjectId.isValid(req.params.departmentId)) {
      department = await Department.findById(req.params.departmentId);
    }
    if (!department) {
      department = await Department.findOne({ departmentId: req.params.departmentId });
    }
    if (!department) return res.status(404).json({ success: false, message: "Department not found" });

    if (req.user.role === "college_admin") {
      const ownCollegeId = String(req.user.collegeRef?._id || req.user.collegeRef || "");
      if (!ownCollegeId || String(department.college) !== ownCollegeId) {
        return res.status(404).json({ success: false, message: "Department not found" });
      }
    }
    if (req.user.role === "department_admin") {
      const ownDepartmentId = String(req.user.departmentRef?._id || req.user.departmentRef || "");
      if (!ownDepartmentId || String(department._id) !== ownDepartmentId || role !== "department_staff") {
        return res.status(404).json({ success: false, message: "Department not found" });
      }
    }

    if (await User.findOne({ email: cleanEmail })) {
      return res.status(409).json({ success: false, message: "An account with this email address already exists." });
    }

    const invitationToken = crypto.randomBytes(32).toString("hex");
    const user = await User.create({
      name: name.trim(),
      email: cleanEmail,
      passwordHash: crypto.randomBytes(32).toString("hex"),
      role,
      emailVerified: false,
      status: "PENDING",
      collegeRef: department.college,
      departmentRef: department._id,
      invitationTokenHash: hashOneTimeToken(invitationToken),
      invitationTokenExpires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    const emailResult = await emailService.sendDepartmentInvitationEmail(
      cleanEmail,
      department.departmentName,
      role,
      invitationToken
    );
    if (!emailResult.success) {
      await User.deleteOne({ _id: user._id });
      return res.status(502).json({ success: false, message: "Department invitation email could not be delivered." });
    }

    req.auditAction = "DEPARTMENT_USER_INVITE";
    req.auditResourceType = "user";
    req.auditResourceId = user._id;

    return res.status(201).json({
      success: true,
      message: "Department invitation sent.",
      data: { _id: user._id, name: user.name, email: user.email, role: user.role, departmentRef: user.departmentRef },
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ success: false, message: "An account with this email address already exists." });
    }
    next(err);
  }
};

const resendDepartmentUserInvitation = async (req, res, next) => {
  try {
    let department = null;
    if (mongoose.Types.ObjectId.isValid(req.params.departmentId)) {
      department = await Department.findById(req.params.departmentId);
    }
    if (!department) department = await Department.findOne({ departmentId: req.params.departmentId });
    if (!department) return res.status(404).json({ success: false, message: "Department not found." });

    if (req.user.role === "college_admin") {
      const ownCollegeId = String(req.user.collegeRef?._id || req.user.collegeRef || "");
      if (!ownCollegeId || String(department.college) !== ownCollegeId) {
        return res.status(404).json({ success: false, message: "Department not found." });
      }
    }
    if (req.user.role === "department_admin") {
      const ownDepartmentId = String(req.user.departmentRef?._id || req.user.departmentRef || "");
      if (!ownDepartmentId || String(department._id) !== ownDepartmentId) {
        return res.status(404).json({ success: false, message: "Department not found." });
      }
    }
    if (!emailService.isSmtpConfigured()) {
      return res.status(503).json({ success: false, message: "Department invitations are unavailable until SMTP is configured." });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
      return res.status(404).json({ success: false, message: "Pending department invitation not found." });
    }

    const user = await User.findOne({
      _id: req.params.userId,
      departmentRef: department._id,
      role: { $in: ["department_admin", "department_staff"] },
      status: "PENDING",
    });
    if (!user) return res.status(404).json({ success: false, message: "Pending department invitation not found." });
    if (req.user.role === "department_admin" && user.role !== "department_staff") {
      return res.status(403).json({ success: false, message: "Department Admin accounts cannot be resent by this role." });
    }

    const invitationToken = crypto.randomBytes(32).toString("hex");
    const invitationTokenExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await User.updateOne(
      { _id: user._id, status: "PENDING", departmentRef: department._id },
      { $set: {
        invitationToken: null,
        invitationTokenHash: hashOneTimeToken(invitationToken),
        invitationTokenExpires,
      } }
    );

    const emailResult = await emailService.sendDepartmentInvitationEmail(
      user.email,
      department.departmentName,
      user.role,
      invitationToken
    );
    if (!emailResult.success) {
      await User.updateOne(
        { _id: user._id, invitationTokenHash: hashOneTimeToken(invitationToken) },
        { $set: { invitationToken: null, invitationTokenHash: null, invitationTokenExpires: null } }
      );
      return res.status(502).json({ success: false, message: "Department invitation email could not be delivered." });
    }

    req.auditAction = "DEPARTMENT_USER_INVITE_RESEND";
    req.auditResourceType = "user";
    req.auditResourceId = user._id;
    return res.json({ success: true, message: "Department invitation resent.", data: {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: "PENDING",
    } });
  } catch (err) {
    next(err);
  }
};

const getDepartmentUsers = async (req, res, next) => {
  try {
    let department = null;
    if (mongoose.Types.ObjectId.isValid(req.params.departmentId)) {
      department = await Department.findById(req.params.departmentId).select("_id college departmentId departmentName");
    }
    if (!department) {
      department = await Department.findOne({ departmentId: req.params.departmentId }).select("_id college departmentId departmentName");
    }
    if (!department) return res.status(404).json({ success: false, message: "Department not found." });

    if (req.user.role === "college_admin") {
      const ownCollegeId = String(req.user.collegeRef?._id || req.user.collegeRef || "");
      if (!ownCollegeId || String(department.college) !== ownCollegeId) {
        return res.status(404).json({ success: false, message: "Department not found." });
      }
    }
    if (req.user.role === "department_admin") {
      const ownDepartmentId = String(req.user.departmentRef?._id || req.user.departmentRef || "");
      if (!ownDepartmentId || String(department._id) !== ownDepartmentId) {
        return res.status(404).json({ success: false, message: "Department not found." });
      }
    }

    const users = await User.find({
      departmentRef: department._id,
      role: { $in: ["department_admin", "department_staff"] },
    })
      .select("_id name email role status emailVerified createdAt")
      .sort({ role: 1, name: 1 });

    return res.json({
      success: true,
      department: { _id: department._id, departmentId: department.departmentId, departmentName: department.departmentName },
      count: users.length,
      data: users,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getDepartmentUsers,
  getDepartments,
  createDepartment,
  createDepartmentUser,
  resendDepartmentUserInvitation,
};
