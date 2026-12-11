const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const AuthSession = require("../models/AuthSession");
const Student = require("../models/Student");
const emailService = require("../services/emailService");
const { getJwtSecret } = require("../config/security");
const { hashOneTimeToken } = require("../utils/oneTimeToken");
const {
  ACCESS_TOKEN_TTL,
  REFRESH_TOKEN_TTL_MS,
  clearAuthCookies,
  getCsrfToken,
  parseCookies,
  setAuthCookies,
} = require("../utils/authSession");
const {
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  generateVerificationOtp,
  hashVerificationOtp,
  verifyVerificationOtp,
} = require("../utils/verificationOtp");
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_BYTES = 72;

const generateToken = (id, tokenVersion = 0, expiresIn = "8h") => {
  return jwt.sign(
    { id: String(id), ver: tokenVersion },
    getJwtSecret(),
    { algorithm: "HS256", expiresIn }
  );
};

function sessionProfile(user) {
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    institutionId: user.institutionId || (user.collegeRef ? user.collegeRef.collegeName : ""),
    collegeRef: user.collegeRef,
    departmentRef: user.departmentRef,
    studentRef: user.studentRef,
  };
}

async function createAuthSession(user, res, familyId = crypto.randomUUID()) {
  const refreshToken = crypto.randomBytes(32).toString("base64url");
  const refreshTokenHash = hashOneTimeToken(refreshToken);
  const now = Date.now();
  await AuthSession.create({
    user: user._id,
    familyId,
    tokenHash: refreshTokenHash,
    tokenVersion: user.tokenVersion || 0,
    expiresAt: new Date(now + REFRESH_TOKEN_TTL_MS),
  });
  const accessToken = generateToken(user._id, user.tokenVersion || 0, ACCESS_TOKEN_TTL);
  setAuthCookies(res, accessToken, refreshToken);
  return { accessToken, refreshTokenHash };
}

function setNoStore(res) {
  if (typeof res.setHeader === "function") {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
  }
}

function csrfToken(req, res) {
  setNoStore(res);
  return res.json({ success: true, data: { csrfToken: getCsrfToken(req, res) } });
}

async function refreshSession(req, res, next) {
  try {
    setNoStore(res);
    const refreshToken = parseCookies(req.headers?.cookie).blockcert_refresh;
    if (!refreshToken) {
      clearAuthCookies(res);
      return res.json({ success: true, data: { authenticated: false } });
    }
    if (!/^[A-Za-z0-9_-]{43}$/.test(refreshToken)) {
      clearAuthCookies(res);
      return res.status(401).json({ success: false, message: "Session expired. Please sign in again." });
    }

    const tokenHash = hashOneTimeToken(refreshToken);
    const now = new Date();
    const session = await AuthSession.findOneAndUpdate({
      tokenHash,
      usedAt: null,
      revokedAt: null,
      expiresAt: { $gt: now },
    }, { $set: { usedAt: now } }, { returnDocument: "after" });

    if (!session) {
      const previous = await AuthSession.findOne({ tokenHash }).select("user familyId usedAt");
      if (previous?.usedAt) {
        await AuthSession.updateMany(
          { user: previous.user, revokedAt: null },
          { $set: { revokedAt: now } }
        );
        await User.findByIdAndUpdate(previous.user, { $inc: { tokenVersion: 1 } });
      }
      clearAuthCookies(res);
      return res.status(401).json({ success: false, message: "Session expired. Please sign in again." });
    }

    const user = await User.findById(session.user)
      .populate({ path: "studentRef", select: "_id name email registerNumber" })
      .populate({ path: "collegeRef", select: "_id collegeId collegeCode collegeName university state district" })
      .populate({ path: "departmentRef", select: "_id departmentId departmentCode departmentName college" });
    if (!user || user.status !== "ACTIVE" || !user.emailVerified || user.tokenVersion !== session.tokenVersion) {
      await AuthSession.updateMany(
        { user: session.user, revokedAt: null },
        { $set: { revokedAt: now } }
      );
      clearAuthCookies(res);
      return res.status(401).json({ success: false, message: "Session expired. Please sign in again." });
    }

    const nextSession = await createAuthSession(user, res, session.familyId);
    await AuthSession.updateOne(
      { _id: session._id, usedAt: now },
      { $set: { replacedByTokenHash: nextSession.refreshTokenHash } }
    );
    return res.json({ success: true, data: { authenticated: true, user: sessionProfile(user) } });
  } catch (err) {
    next(err);
  }
}

function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

// @desc Register real user account
// @route POST /api/auth/register
const registerUser = async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {};

    if (typeof name !== "string" || !name.trim() || typeof password !== "string" || !password || !email) {
      return res.status(400).json({ success: false, message: "Please provide Name, Email, and Password" });
    }

    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || name.trim().length > 120) {
      return res.status(400).json({ success: false, message: "Please provide a valid email address" });
    }

    if (password.length < MIN_PASSWORD_LENGTH || Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
      return res.status(400).json({ success: false, message: `Password must contain at least ${MIN_PASSWORD_LENGTH} characters and no more than ${MAX_PASSWORD_BYTES} UTF-8 bytes.` });
    }

    if (!emailService.isSmtpConfigured()) {
      return res.status(503).json({ success: false, message: "Email verification is unavailable until SMTP is configured." });
    }

    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(409).json({ success: false, message: "Account with this email address already exists" });
    }

    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rosterMatches = await Student.find({ email: new RegExp(`^${escapedEmail}$`, "i") })
      .select("_id college institution")
      .limit(2);
    if (rosterMatches.length !== 1) {
      return res.status(403).json({
        success: false,
        message: "Student registration requires one matching institution roster record. Public verification does not require an account.",
      });
    }
    const rosterStudent = rosterMatches[0];

    const otp = generateVerificationOtp();
    const now = Date.now();

    const user = await User.create({
      name: name.trim(),
      email: cleanEmail,
      passwordHash: password, // Pre-save hook hashes password using bcrypt
      role: "student",
      studentRef: rosterStudent._id,
      collegeRef: rosterStudent.college || null,
      institutionId: rosterStudent.institution || "",
      emailVerified: false,
      verificationOtpHash: hashVerificationOtp(cleanEmail, otp, getJwtSecret()),
      verificationOtpExpires: new Date(now + OTP_TTL_MS),
      verificationOtpAttempts: 0,
      verificationOtpLastSentAt: new Date(now),
      status: "PENDING",
    });

    const emailResult = await emailService.sendVerificationOtpEmail(cleanEmail, otp);
    if (!emailResult.success) {
      return res.status(503).json({
        success: false,
        accountCreated: true,
        message: "Account created, but verification email delivery failed. Request a new code after the resend cooldown.",
      });
    }

    res.status(201).json({
      success: true,
      message: "Account created. A verification code has been sent to your email inbox.",
      data: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        emailVerified: user.emailVerified,
      },
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ success: false, message: "Account with this email address already exists" });
    }
    next(err);
  }
};

// @desc Verify a newly registered account with a short-lived email OTP.
const verifyRegistrationOtp = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const otp = req.body?.otp;
    if (!email || typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ success: false, message: "A valid email and six-digit code are required." });
    }

    const user = await User.findOne({ email, emailVerified: false, status: "PENDING" })
      .select("+verificationOtpHash +verificationOtpExpires +verificationOtpAttempts");
    if (!user) return res.status(400).json({ success: false, message: "Invalid or expired verification code." });
    if ((user.verificationOtpAttempts || 0) >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({ success: false, message: "Verification attempts exceeded. Request a new code." });
    }
    if (!user.verificationOtpExpires || user.verificationOtpExpires.getTime() <= Date.now()) {
      return res.status(400).json({ success: false, message: "Invalid or expired verification code." });
    }

    const matches = verifyVerificationOtp(email, otp, user.verificationOtpHash, getJwtSecret());
    if (!matches) {
      await User.updateOne(
        { _id: user._id, emailVerified: false, verificationOtpAttempts: { $lt: OTP_MAX_ATTEMPTS } },
        { $inc: { verificationOtpAttempts: 1 } }
      );
      return res.status(400).json({ success: false, message: "Invalid or expired verification code." });
    }

    const verifiedUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        emailVerified: false,
        verificationOtpHash: user.verificationOtpHash,
        verificationOtpExpires: { $gt: new Date() },
        verificationOtpAttempts: { $lt: OTP_MAX_ATTEMPTS },
      },
      {
        $set: { emailVerified: true, status: "ACTIVE" },
        $unset: {
          verificationOtpHash: 1,
          verificationOtpExpires: 1,
          verificationOtpAttempts: 1,
          verificationOtpLastSentAt: 1,
          verificationToken: 1,
          verificationTokenExpires: 1,
        },
      },
      { returnDocument: "after" }
    );
    if (!verifiedUser) return res.status(400).json({ success: false, message: "Invalid or expired verification code." });

    return res.json({ success: true, message: "Email address verified successfully. You can now log in." });
  } catch (err) {
    next(err);
  }
};

const resendRegistrationOtp = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!email) return res.status(400).json({ success: false, message: "A valid email address is required." });
    if (!emailService.isSmtpConfigured()) {
      return res.status(503).json({ success: false, message: "Email verification is temporarily unavailable." });
    }

    const now = Date.now();
    const user = await User.findOne({ email, emailVerified: false, status: "PENDING" })
      .select("+verificationOtpLastSentAt");
    if (user) {
      const lastSentAt = user.verificationOtpLastSentAt?.getTime() || 0;
      if (now - lastSentAt >= OTP_RESEND_COOLDOWN_MS) {
        const otp = generateVerificationOtp();
        const otpHash = hashVerificationOtp(email, otp, getJwtSecret());
        const updated = await User.findOneAndUpdate(
          {
            _id: user._id,
            emailVerified: false,
            status: "PENDING",
            $or: [
              { verificationOtpLastSentAt: null },
              { verificationOtpLastSentAt: { $lte: new Date(now - OTP_RESEND_COOLDOWN_MS) } },
            ],
          },
          {
            $set: {
              verificationOtpHash: otpHash,
              verificationOtpExpires: new Date(now + OTP_TTL_MS),
              verificationOtpAttempts: 0,
              verificationOtpLastSentAt: new Date(now),
            },
          },
          { returnDocument: "after" }
        );
        if (updated) {
          const delivery = await emailService.sendVerificationOtpEmail(email, otp);
          if (!delivery?.success) {
            await User.updateOne(
              { _id: user._id, verificationOtpHash: otpHash },
              { $unset: { verificationOtpHash: 1, verificationOtpExpires: 1, verificationOtpAttempts: 1 } }
            ).catch(() => {});
          }
        }
      }
    }

    return res.json({
      success: true,
      message: "If an account is awaiting verification, a new code will be attempted. This response does not confirm email delivery.",
    });
  } catch (err) {
    next(err);
  }
};

// @desc Verify email address using token link
// @route POST /api/auth/verify-email
const verifyEmail = async (req, res, next) => {
  try {
    const token = req.body?.token;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
      return res.status(400).json({ success: false, message: "Verification token is required" });
    }

    const user = await User.findOne({
      verificationToken: token,
      verificationTokenExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ success: false, message: "Invalid or expired email verification token" });
    }

    user.emailVerified = true;
    user.verificationToken = null;
    user.verificationTokenExpires = null;
    user.status = "ACTIVE";
    await user.save();

    res.json({
      success: true,
      message: "Email address verified successfully! You can now log in to your account.",
    });
  } catch (err) {
    next(err);
  }
};

// @desc Login user with email & password
// @route POST /api/auth/login
const loginUser = async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || typeof password !== "string" || !password) {
      return res.status(400).json({ success: false, message: "Please enter your email and password" });
    }

    const user = await User.findOne({ email: cleanEmail })
      .select("+passwordHash")
      .populate({ path: "studentRef", select: "_id name email registerNumber" })
      .populate({ path: "collegeRef", select: "_id collegeId collegeCode collegeName university state district" })
      .populate({ path: "departmentRef", select: "_id departmentId departmentCode departmentName college" });

    if (!user || !(await user.comparePassword(password))) {
      console.warn("Login rejected:", { requestId: req.requestId || null, reason: "invalid_credentials" });
      return res.status(401).json({ success: false, message: "Invalid email address or password" });
    }

    if (!user.emailVerified) {
      return res.status(403).json({
        success: false,
        message: "Your email address has not been verified yet. Please check your email inbox to verify your account.",
        emailVerified: false,
      });
    }

    if (user.status === "SUSPENDED") {
      return res.status(403).json({ success: false, message: "Your account has been suspended by system administrator" });
    }
    if (user.status !== "ACTIVE") {
      return res.status(403).json({ success: false, message: "This account is not active." });
    }

    if (user.role === "college_admin" && !user.collegeRef) {
      return res.status(403).json({
        success: false,
        message: "This college administrator account is not assigned to an approved college.",
      });
    }
    if (["department_admin", "department_staff"].includes(user.role) && !user.departmentRef) {
      return res.status(403).json({ success: false, message: "This department account is not assigned to an approved department." });
    }
    if (user.role === "student" && !user.studentRef) {
      return res.status(403).json({ success: false, message: "This student account is not linked to an academic record." });
    }

    const session = await createAuthSession(user, res);
    const data = sessionProfile(user);
    // Preserve the established token response for non-browser API clients.
    // Browser requests carry Origin and receive only HttpOnly session cookies.
    if (!req.headers?.origin) data.token = generateToken(user._id, user.tokenVersion || 0);
    return res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// @desc Request password reset email link
// @route POST /api/auth/forgot-password
const forgotPassword = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!email) {
      return res.status(400).json({ success: false, message: "Please enter your email address" });
    }

    if (!emailService.isSmtpConfigured()) {
      return res.status(503).json({ success: false, message: "Password reset email is temporarily unavailable." });
    }
    const user = await User.findOne({ email });

    if (!user) {
      // Do not disclose whether email exists for security
      return res.json({
        success: true,
        message: "If an account exists with this email, the password reset request has been processed.",
      });
    }

    const resetToken = crypto.randomBytes(32).toString("hex");
    const resetTokenHash = hashOneTimeToken(resetToken);
    user.resetPasswordTokenHash = resetTokenHash;
    user.resetPasswordToken = null;
    user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await user.save();

    const delivery = await emailService.sendPasswordResetEmail(email, resetToken);
    if (!delivery?.success) {
      // Clear only the token created by this request. A concurrent newer reset
      // request must remain usable if this email delivery fails afterward.
      await User.updateOne(
        { _id: user._id, resetPasswordTokenHash: resetTokenHash },
        {
          $set: { resetPasswordToken: null },
          $unset: { resetPasswordTokenHash: 1, resetPasswordExpires: 1 },
        }
      ).catch(() => {});
    }

    res.json({
      success: true,
      message: "If an account exists with this email, the password reset request has been processed.",
    });
  } catch (err) {
    next(err);
  }
};

// @desc Reset password using token link
// @route POST /api/auth/reset-password
const resetPassword = async (req, res, next) => {
  try {
    const { token, password } = req.body || {};

    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token) || typeof password !== "string" || !password) {
      return res.status(400).json({ success: false, message: "Token and new password are required" });
    }

    if (password.length < MIN_PASSWORD_LENGTH || Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
      return res.status(400).json({ success: false, message: `Password must contain at least ${MIN_PASSWORD_LENGTH} characters and no more than ${MAX_PASSWORD_BYTES} UTF-8 bytes.` });
    }

    const now = new Date();
    const resetTokenHash = hashOneTimeToken(token);
    const existing = await User.findOne({
      resetPasswordTokenHash: resetTokenHash,
      resetPasswordExpires: { $gt: now },
    }).select("_id");
    if (!existing) {
      return res.status(400).json({ success: false, message: "Invalid or expired password reset token" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.findOneAndUpdate({
      _id: existing._id,
      resetPasswordTokenHash: resetTokenHash,
      resetPasswordExpires: { $gt: now },
    }, {
      $set: {
        passwordHash,
        resetPasswordTokenHash: null,
        resetPasswordToken: null,
        resetPasswordExpires: null,
      },
      $inc: { tokenVersion: 1 },
    }, {
      returnDocument: "after",
      runValidators: true,
    });
    if (!user) {
      return res.status(400).json({ success: false, message: "Invalid or expired password reset token" });
    }

    clearAuthCookies(res);

    res.json({
      success: true,
      message: "Your password has been updated successfully! You can now log in with your new password.",
    });
  } catch (err) {
    next(err);
  }
};

// @desc Setup initial password for onboarded College Admin / Student
// @route POST /api/auth/setup-password
const setupPassword = async (req, res, next) => {
  try {
    const { token, password } = req.body || {};

    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token) || typeof password !== "string" || !password) {
      return res.status(400).json({ success: false, message: "Invitation token and password are required" });
    }

    if (password.length < MIN_PASSWORD_LENGTH || Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
      return res.status(400).json({ success: false, message: `Password must contain at least ${MIN_PASSWORD_LENGTH} characters and no more than ${MAX_PASSWORD_BYTES} UTF-8 bytes.` });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const updatePassword = () => ({
      $set: {
        passwordHash,
        emailVerified: true,
        invitationTokenHash: null,
        invitationToken: null,
        invitationTokenExpires: null,
        status: "ACTIVE",
      },
      $inc: { tokenVersion: 1 },
    });
    const updateOptions = { returnDocument: "after", runValidators: true };
    const invitationTokenHash = hashOneTimeToken(token);
    const expiresFilter = { $gt: new Date() };

    // findOneAndUpdate consumes the credential and changes the account state
    // in one atomic operation, so concurrent submissions cannot both succeed.
    let user = await User.findOneAndUpdate({
      invitationTokenHash,
      invitationTokenExpires: expiresFilter,
    }, updatePassword(), updateOptions);

    // Support invitations created before digests were introduced. This path
    // also consumes the legacy raw token atomically and clears it immediately.
    if (!user) {
      user = await User.findOneAndUpdate({
        invitationToken: token,
        invitationTokenExpires: expiresFilter,
      }, updatePassword(), updateOptions);
    }

    if (!user) {
      return res.status(400).json({ success: false, message: "Invalid or expired invitation token" });
    }

    clearAuthCookies(res);

    res.json({
      success: true,
      message: "Account password set successfully! You can now log in to your account.",
    });
  } catch (err) {
    next(err);
  }
};

// @desc Get current user profile
// @route GET /api/auth/me
const getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id)
      .select("name email role emailVerified institutionId collegeRef departmentRef studentRef status createdAt updatedAt tokenVersion")
      .populate({ path: "studentRef", select: "_id name email registerNumber" })
      .populate({ path: "collegeRef", select: "_id collegeId collegeCode collegeName university state district" })
      .populate({ path: "departmentRef", select: "_id departmentId departmentCode departmentName college" });
    if (!user) {
      return res.status(401).json({ success: false, message: "User session not found" });
    }
    res.json({ success: true, data: user });
  } catch (err) {
    next(err);
  }
};

const logoutUser = async (req, res, next) => {
  try {
    await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });
    await AuthSession.updateMany(
      { user: req.user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    ).catch(() => {});
    clearAuthCookies(res);
    setNoStore(res);
    return res.json({ success: true, message: "Session ended." });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  registerUser,
  verifyRegistrationOtp,
  resendRegistrationOtp,
  verifyEmail,
  loginUser,
  csrfToken,
  refreshSession,
  forgotPassword,
  resetPassword,
  setupPassword,
  getMe,
  logoutUser,
  generateToken,
  normalizeEmail,
};
