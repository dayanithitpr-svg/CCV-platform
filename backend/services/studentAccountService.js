const crypto = require("crypto");
const User = require("../models/User");
const emailService = require("./emailService");

const createStudentAccount = async (student) => {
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
    invitationToken,
    invitationTokenExpires,
    status: "PENDING",
  });

  return emailService.sendStudentInvitationEmail(student.email, invitationToken);
};

module.exports = createStudentAccount;