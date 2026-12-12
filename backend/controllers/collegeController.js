const crypto = require("crypto");
const mongoose = require("mongoose");
const College = require("../models/College");
const User = require("../models/User");
const emailService = require("../services/emailService");
const { hashOneTimeToken } = require("../utils/oneTimeToken");

function safeSearch(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100);
}

// @desc Get all registered colleges (Searchable, Sorted A-Z)
// @route GET /api/colleges
const getColleges = async (req, res, next) => {
  try {
    const search = safeSearch(req.query.search);
    const state = safeSearch(req.query.state);
    const district = safeSearch(req.query.district);
    let query = { status: "ACTIVE" };

    if (search) {
      query.$or = [
        { collegeName: { $regex: search, $options: "i" } },
        { collegeCode: { $regex: search, $options: "i" } },
        { university: { $regex: search, $options: "i" } },
        { district: { $regex: search, $options: "i" } },
      ];
    }

    if (state) query.state = { $regex: state, $options: "i" };
    if (district) query.district = { $regex: district, $options: "i" };

    const colleges = await College.find(query).sort({ collegeName: 1 });
    res.json({ success: true, count: colleges.length, data: colleges });
  } catch (err) {
    next(err);
  }
};

// @desc Get single college
// @route GET /api/colleges/:id
const getCollegeById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "College record not found" });
    }
    const college = await College.findById(req.params.id);
    if (!college) return res.status(404).json({ success: false, message: "College record not found" });
    res.json({ success: true, data: college });
  } catch (err) {
    next(err);
  }
};

// @desc Create new college (Super Admin)
// @route POST /api/colleges
const createCollege = async (req, res, next) => {
  try {
    const { collegeCode, collegeName, university, state, district, address, location } = req.body || {};
    if (typeof collegeCode !== "string" || !collegeCode.trim() || typeof collegeName !== "string" || !collegeName.trim()) {
      return res.status(400).json({ success: false, message: "Please provide collegeCode and collegeName" });
    }

    if ([university, state, district, address, location].some((value) => value !== undefined && typeof value !== "string")) {
      return res.status(400).json({ success: false, message: "College fields must be strings." });
    }
    const normalizedCode = collegeCode.trim().toUpperCase();

    const existing = await College.findOne({
      $or: [{ collegeCode: normalizedCode }, { collegeName: collegeName.trim() }],
    });
    if (existing) {
      return res.status(400).json({ success: false, message: "College with this code or name already exists" });
    }

    const collegeId = `COL-${normalizedCode}`;
    const college = await College.create({
      collegeId,
      collegeCode: normalizedCode,
      collegeName: collegeName.trim(),
      state: state || "",
      district: district || "",
      university: university || "",
      address: address || "",
      location: location || "",
    });
    req.auditAction = "COLLEGE_CREATE";
    req.auditResourceType = "college";
    req.auditResourceId = college._id;

    res.status(201).json({ success: true, data: college });
  } catch (err) {
    next(err);
  }
};

// @desc Onboard College Admin account (Super Admin)
// @route POST /api/colleges/:id/admin
const createCollegeAdmin = async (req, res, next) => {
  try {
    const { name, email } = req.body || {};
    if (typeof name !== "string" || !name.trim() || typeof email !== "string") {
      return res.status(400).json({ success: false, message: "Name and Email are required" });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Please provide a valid email address." });
    }
    if (!emailService.isSmtpConfigured()) {
      return res.status(503).json({ success: false, message: "College invitations are unavailable until SMTP is configured." });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "College not found" });
    }
    const college = await College.findById(req.params.id);
    if (!college) return res.status(404).json({ success: false, message: "College not found" });

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(409).json({ success: false, message: "User email already registered" });
    }

    const invitationToken = crypto.randomBytes(32).toString("hex");
    const invitationTokenExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const user = await User.create({
      name: name.trim(),
      email: cleanEmail,
      passwordHash: crypto.randomBytes(32).toString("hex"),
      role: "college_admin",
      institutionId: college.collegeName,
      collegeRef: college._id,
      emailVerified: false,
      invitationTokenHash: hashOneTimeToken(invitationToken),
      invitationTokenExpires,
      status: "PENDING",
    });

    const emailResult = await emailService.sendAdminInvitationEmail(cleanEmail, college.collegeName, invitationToken);
    if (!emailResult.success) {
      await User.deleteOne({ _id: user._id });
      return res.status(502).json({ success: false, message: "College invitation email could not be delivered." });
    }

    req.auditAction = "COLLEGE_ADMIN_INVITE";
    req.auditResourceType = "user";
    req.auditResourceId = user._id;

    res.status(201).json({
      success: true,
      message: "College Admin invitation sent.",
      data: { _id: user._id, name: user.name, email: user.email, role: user.role, collegeRef: user.collegeRef },
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ success: false, message: "User email already registered" });
    }
    next(err);
  }
};

// @desc Resend a pending College Admin invitation
// @route POST /api/colleges/:id/admin/resend
const resendCollegeAdminInvitation = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "College not found" });
    }
    const college = await College.findById(req.params.id);
    if (!college) return res.status(404).json({ success: false, message: "College not found" });
    if (!emailService.isSmtpConfigured()) {
      return res.status(503).json({ success: false, message: "College invitations are unavailable until SMTP is configured." });
    }

    const body = req.body || {};
    const userId = body.userId;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if ((!mongoose.Types.ObjectId.isValid(userId) && !email) || (email && email.length > 254)) {
      return res.status(400).json({ success: false, message: "A pending invitation user or valid email is required." });
    }

    const filter = { collegeRef: college._id, role: "college_admin", status: "PENDING" };
    if (mongoose.Types.ObjectId.isValid(userId)) filter._id = userId;
    if (email) filter.email = email;
    const user = await User.findOne(filter);
    if (!user) return res.status(404).json({ success: false, message: "Pending college invitation not found." });

    const invitationToken = crypto.randomBytes(32).toString("hex");
    const invitationTokenExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await User.updateOne(
      { _id: user._id, status: "PENDING", role: "college_admin", collegeRef: college._id },
      { $set: {
        invitationToken: null,
        invitationTokenHash: hashOneTimeToken(invitationToken),
        invitationTokenExpires,
      } }
    );

    const emailResult = await emailService.sendAdminInvitationEmail(user.email, college.collegeName, invitationToken);
    if (!emailResult.success) {
      await User.updateOne(
        { _id: user._id, invitationTokenHash: hashOneTimeToken(invitationToken) },
        { $set: { invitationToken: null, invitationTokenHash: null, invitationTokenExpires: null } }
      );
      return res.status(502).json({ success: false, message: "College invitation email could not be delivered." });
    }

    req.auditAction = "COLLEGE_ADMIN_INVITE_RESEND";
    req.auditResourceType = "user";
    req.auditResourceId = user._id;
    return res.json({ success: true, message: "College Admin invitation resent.", data: {
      _id: user._id,
      email: user.email,
      role: user.role,
      status: "PENDING",
    } });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getColleges,
  getCollegeById,
  createCollege,
  createCollegeAdmin,
  resendCollegeAdminInvitation,
};
