const crypto = require("crypto");
const User = require("../models/User");
const emailService = require("./emailService");
const { hashOneTimeToken } = require("../utils/oneTimeToken");

const createStudentAccount = async (student) => {
  const existingUser = await User.findOne({ email: student.email });
  if (existingUser) {
    return { success: false, accountCreated: false, reason: "DUPLICATE_EMAIL" };
  }

  const invitationToken = crypto.randomBytes(32).toString("hex");
  const invitationTokenExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await User.create({
    name: student.name,
    email: student.email,
    passwordHash: crypto.randomBytes(32).toString("hex"),
    role: "student",
    emailVerified: false,
    studentRef: student._id,
    collegeRef: student.college,
    institutionId: student.institution,
    invitationTokenHash: hashOneTimeToken(invitationToken),
    invitationTokenExpires,
    status: "PENDING",
  });

  if (!emailService.isSmtpConfigured()) {
    return {
      success: false,
      accountCreated: true,
      configured: false,
      reason: "SMTP_UNAVAILABLE",
    };
  }

  const result = await emailService.sendStudentInvitationEmail(student.email, invitationToken);
  if (!result.success) {
    return {
      success: false,
      accountCreated: true,
      configured: Boolean(result.configured),
      reason: "EMAIL_DELIVERY_FAILED",
    };
  }

  return { ...result, accountCreated: true };
};

module.exports = createStudentAccount;
