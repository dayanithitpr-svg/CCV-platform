const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const UserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ["admin", "super_admin", "college_admin", "department_admin", "department_staff", "student"],
      default: "student",
    },
    emailVerified: { type: Boolean, default: false },
    verificationToken: { type: String, default: null, select: false },
    verificationTokenExpires: { type: Date, default: null, select: false },
    verificationOtpHash: { type: String, default: null, select: false },
    verificationOtpExpires: { type: Date, default: null, select: false },
    verificationOtpAttempts: { type: Number, default: 0, select: false },
    verificationOtpLastSentAt: { type: Date, default: null, select: false },
    resetPasswordTokenHash: { type: String, default: null, select: false },
    // Retained only so old plaintext reset-token state can be cleared; it is never validated.
    resetPasswordToken: { type: String, default: null, select: false },
    resetPasswordExpires: { type: Date, default: null, select: false },
    invitationTokenHash: { type: String, default: null, select: false },
    // Legacy raw invitations remain consumable once until they expire.
    invitationToken: { type: String, default: null, select: false },
    invitationTokenExpires: { type: Date, default: null, select: false },
    institutionId: { type: String, default: "" },
    collegeRef: { type: mongoose.Schema.Types.ObjectId, ref: "College", default: null },
    departmentRef: { type: mongoose.Schema.Types.ObjectId, ref: "Department", default: null },
    studentRef: { type: mongoose.Schema.Types.ObjectId, ref: "Student", default: null },
    tokenVersion: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["ACTIVE", "PENDING", "SUSPENDED"],
      default: "ACTIVE",
    },
  },
  { timestamps: true }
);

UserSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.passwordHash);
};

UserSchema.pre("save", async function () {
  if (!this.isModified("passwordHash")) return;
  const salt = await bcrypt.genSalt(10);
  this.passwordHash = await bcrypt.hash(this.passwordHash, salt);
});

module.exports = mongoose.model("User", UserSchema);
