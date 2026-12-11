const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const nodemailer = require("nodemailer");
const test = require("node:test");
const User = require("../models/User");
const AuthSession = require("../models/AuthSession");
const Student = require("../models/Student");
const emailService = require("../services/emailService");
const authController = require("../controllers/authController");
const security = require("../config/security");
const {
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  generateVerificationOtp,
  hashVerificationOtp,
  verifyVerificationOtp,
} = require("../utils/verificationOtp");
const { getStudentAccessScope } = require("../utils/studentAccess");
const { belongsToAuthenticatedCollege, belongsToAuthenticatedDepartment } = require("../utils/collegeScope");
const { hasAllowedFileSignature } = require("../controllers/documentController");
const { protect } = require("../middleware/authMiddleware");
const network = require("../config/network");
const blockchainService = require("../services/blockchainService");

function withEnvironment(overrides, callback) {
  const previous = new Map();
  for (const [key, value] of Object.entries(overrides)) {
    previous.set(key, Object.hasOwn(process.env, key) ? process.env[key] : undefined);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const restore = () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  try {
    const result = callback();
    if (result && typeof result.then === "function") return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function hashResetToken(token) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

async function callResetPassword(token, password = "new-password-value") {
  const response = createResponse();
  let nextError;
  await authController.resetPassword({ body: { token, password } }, response, (error) => { nextError = error; });
  if (nextError) throw nextError;
  return response;
}

test("SMTP configuration validates host, credentials, and port before delivery", () => {
  withEnvironment({ SMTP_HOST: "smtp.example.test", SMTP_PORT: "465", SMTP_USER: "user", SMTP_PASSWORD: "local-test-password" }, () => {
    assert.equal(emailService.isSmtpConfigured(), true);
    assert.equal(emailService.getSmtpConfig().secure, true);
    assert.equal(emailService.getSmtpConfig().requireTLS, false);
  });

  withEnvironment({ SMTP_HOST: "smtp.example.test", SMTP_PORT: "58x", SMTP_USER: "user", SMTP_PASSWORD: "local-test-password" }, () => {
    assert.equal(emailService.isSmtpConfigured(), false);
    assert.equal(emailService.getSmtpConfig(), null);
  });

  withEnvironment({ SMTP_HOST: "smtp.example.test", SMTP_PORT: undefined, SMTP_USER: "user", SMTP_PASSWORD: "local-test-password" }, () => {
    assert.equal(emailService.getSmtpConfig().port, 587);
    assert.equal(emailService.getSmtpConfig().requireTLS, true);
  });
});

test("production SMTP requires a valid explicit sender address", () => {
  const smtpConfig = {
    NODE_ENV: "production",
    SMTP_HOST: "smtp.example.test",
    SMTP_PORT: "587",
    SMTP_USER: "blockcert-test-user",
    SMTP_PASSWORD: "synthetic-test-smtp-password",
      EMAIL_FROM: "BlockCert <security@example.test>",
    EMAIL_FROM: undefined,
  };

  withEnvironment(smtpConfig, () => {
    assert.equal(emailService.isSmtpConfigured(), false);
  });
  withEnvironment({ ...smtpConfig, EMAIL_FROM: "BlockCert <security@example.test>" }, () => {
    assert.equal(emailService.isSmtpConfigured(), true);
  });
  withEnvironment({ ...smtpConfig, EMAIL_FROM: "BlockCert <security@example.test>\r\nBcc: attacker@example.test" }, () => {
    assert.equal(emailService.isSmtpConfigured(), false);
  });
});

test("OTP email success and transport failures are bounded, generic, and not retried", async () => {
  const originalCreateTransport = nodemailer.createTransport;
  const originalLog = console.log;
  const originalError = console.error;
  const logs = [];
  let transportOptions;
  let sendAttempts = 0;
  const recipient = "student@example.test";
  const otp = "987321";
  try {
    console.log = (...values) => logs.push(values.join(" "));
    console.error = (...values) => logs.push(values.join(" "));
    await withEnvironment({
      NODE_ENV: "development",
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: "587",
      SMTP_USER: "mock-user",
      SMTP_PASSWORD: "mock-password",
    }, async () => {
      nodemailer.createTransport = (options) => {
        transportOptions = options;
        return {
          async sendMail(message) {
            sendAttempts += 1;
            assert.equal(message.to, recipient);
            assert.match(message.text, new RegExp(otp));
            return { messageId: "mock-message-id" };
          },
        };
      };
      const delivered = await emailService.sendVerificationOtpEmail(recipient, otp);
      assert.equal(delivered.success, true);
      assert.equal(sendAttempts, 1);
      assert.equal(transportOptions.connectionTimeout, 10000);
      assert.equal(transportOptions.greetingTimeout, 10000);
      assert.equal(transportOptions.socketTimeout, 15000);

      nodemailer.createTransport = () => ({
        async sendMail() {
          sendAttempts += 1;
          throw new Error("mock SMTP authentication detail");
        },
      });
      const failed = await emailService.sendVerificationOtpEmail(recipient, otp);
      assert.equal(failed.success, false);
      assert.equal(failed.error, "Email delivery failed.");
      assert.equal(sendAttempts, 2, "a failed message is not automatically resent");
    });
    assert.doesNotMatch(logs.join("\n"), /student@example\.test|987321|mock-password|authentication detail/);
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    console.log = originalLog;
    console.error = originalError;
  }
});

test("OTP generation, storage hashing, expiry, cooldown, and attempt limits follow policy", () => {
  assert.equal(generateVerificationOtp(() => 7), "000007");
  assert.match(generateVerificationOtp(), /^\d{6}$/);
  assert.equal(OTP_TTL_MS, 5 * 60 * 1000);
  assert.equal(OTP_RESEND_COOLDOWN_MS, 60 * 1000);
  assert.equal(OTP_MAX_ATTEMPTS, 5);

  const hash = hashVerificationOtp("Student@Example.Test", "012345", "test-hmac-secret");
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, "012345");
  assert.equal(hash, hashVerificationOtp("student@example.test", "012345", "test-hmac-secret"));
  assert.equal(verifyVerificationOtp("student@example.test", "012345", hash, "test-hmac-secret"), true);
  assert.equal(verifyVerificationOtp("student@example.test", "112345", hash, "test-hmac-secret"), false);
  assert.equal(verifyVerificationOtp("student@example.test", "12345", hash, "test-hmac-secret"), false);
});

test("registration creates only pending student accounts and returns no OTP or bearer link", async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  const originalStudentFind = Student.find;
  const originalSmtpCheck = emailService.isSmtpConfigured;
  const originalSendOtp = emailService.sendVerificationOtpEmail;
  let created;
  let deliveredOtp;
  const rosterStudent = { _id: "synthetic-student-id", college: "synthetic-college-id", institution: "Synthetic College" };
  User.findOne = async () => null;
  User.create = async (value) => {
    created = value;
    return { _id: "synthetic-user-id", ...value };
  };
  Student.find = () => ({
    select() { return this; },
    async limit() { return [rosterStudent]; },
  });
  emailService.isSmtpConfigured = () => true;
  emailService.sendVerificationOtpEmail = async (_email, otp) => {
    deliveredOtp = otp;
    return { success: true, configured: true };
  };

  try {
    await withEnvironment({ NODE_ENV: "test", JWT_SECRET: "day1-test-secret" }, async () => {
      const response = createResponse();
      await authController.registerUser({ body: {
        name: " Test Student ",
        email: "Student@Example.Test",
        password: "correct horse battery",
        role: "super_admin",
        collegeRef: "untrusted-reference",
      } }, response, (error) => { throw error; });

      assert.equal(response.statusCode, 201);
      assert.equal(created.email, "student@example.test");
      assert.equal(created.name, "Test Student");
      assert.equal(created.role, "student");
      assert.equal(String(created.studentRef), rosterStudent._id);
      assert.equal(String(created.collegeRef), rosterStudent.college);
      assert.equal(created.verificationOtpAttempts, 0);
      assert.ok(created.verificationOtpExpires instanceof Date);
      assert.match(created.verificationOtpHash, /^[a-f0-9]{64}$/);
      assert.equal(created.verificationOtpHash, hashVerificationOtp(created.email, deliveredOtp, "day1-test-secret"));
      assert.match(deliveredOtp, /^\d{6}$/);
      assert.equal(JSON.stringify(response.body).includes(deliveredOtp), false);
      assert.doesNotMatch(JSON.stringify(response.body), /verifyLink|token|otp/i);
    });
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
    Student.find = originalStudentFind;
    emailService.isSmtpConfigured = originalSmtpCheck;
    emailService.sendVerificationOtpEmail = originalSendOtp;
  }
});

test("duplicate registration returns HTTP 409 and missing SMTP does not create an account", async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  const originalStudentFind = Student.find;
  const originalSmtpCheck = emailService.isSmtpConfigured;
  let createCalls = 0;
  try {
    User.create = async () => { createCalls++; };
    emailService.isSmtpConfigured = () => true;
    User.findOne = async () => ({ _id: "existing" });
    const duplicate = createResponse();
    await authController.registerUser({ body: { name: "Student", email: "s@example.test", password: "long-enough-password" } }, duplicate, (error) => { throw error; });
    assert.equal(duplicate.statusCode, 409);

    User.findOne = async () => null;
    Student.find = () => ({ select() { return this; }, async limit() { return []; } });
    const unrostered = createResponse();
    await authController.registerUser({ body: { name: "Student", email: "s@example.test", password: "long-enough-password" } }, unrostered, (error) => { throw error; });
    assert.equal(unrostered.statusCode, 403);
    assert.equal(createCalls, 0);

    emailService.isSmtpConfigured = () => false;
    User.findOne = async () => { throw new Error("database lookup must not run without SMTP"); };
    const unavailable = createResponse();
    await authController.registerUser({ body: { name: "Student", email: "s@example.test", password: "long-enough-password" } }, unavailable, (error) => { throw error; });
    assert.equal(unavailable.statusCode, 503);
    assert.equal(createCalls, 0);
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
    Student.find = originalStudentFind;
    emailService.isSmtpConfigured = originalSmtpCheck;
  }
});

test("OTP verification consumes the stored code and never returns it", async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const otp = "438210";
  let updateFilter;
  let updateDocument;
  try {
    await withEnvironment({ NODE_ENV: "test", JWT_SECRET: "day1-test-secret" }, async () => {
      const fakeUser = {
        _id: "synthetic-user-id",
        verificationOtpHash: hashVerificationOtp("student@example.test", otp, "day1-test-secret"),
        verificationOtpExpires: new Date(Date.now() + 60_000),
        verificationOtpAttempts: 0,
      };
      User.findOne = () => ({ select: async () => fakeUser });
      User.findOneAndUpdate = async (filter, update) => {
        updateFilter = filter;
        updateDocument = update;
        return { _id: fakeUser._id };
      };
      const response = createResponse();
      await authController.verifyRegistrationOtp({ body: { email: "Student@Example.Test", otp } }, response, (error) => { throw error; });
      assert.equal(response.statusCode, 200);
      assert.equal(updateFilter.verificationOtpAttempts.$lt, OTP_MAX_ATTEMPTS);
      assert.equal(updateDocument.$set.emailVerified, true);
      assert.ok(updateDocument.$unset.verificationOtpHash);
      assert.equal(JSON.stringify(response.body).includes(otp), false);
    });
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("failed OTP attempts are incremented and the sixth attempt is rejected", async () => {
  const originalFindOne = User.findOne;
  const originalUpdateOne = User.updateOne;
  let updateCalls = 0;
  try {
    await withEnvironment({ NODE_ENV: "test", JWT_SECRET: "day1-test-secret" }, async () => {
      let attempts = 0;
      User.findOne = () => ({
        select: async () => ({
          _id: "synthetic-user-id",
          verificationOtpHash: hashVerificationOtp("student@example.test", "123456", "day1-test-secret"),
          verificationOtpExpires: new Date(Date.now() + 60_000),
          get verificationOtpAttempts() { return attempts; },
        }),
      });
      User.updateOne = async () => { updateCalls++; attempts++; };

      const invalid = createResponse();
      await authController.verifyRegistrationOtp({ body: { email: "student@example.test", otp: "654321" } }, invalid, (error) => { throw error; });
      assert.equal(invalid.statusCode, 400);
      assert.equal(updateCalls, 1);

      attempts = OTP_MAX_ATTEMPTS;
      const locked = createResponse();
      await authController.verifyRegistrationOtp({ body: { email: "student@example.test", otp: "654321" } }, locked, (error) => { throw error; });
      assert.equal(locked.statusCode, 429);
      assert.equal(updateCalls, 1);
    });
  } finally {
    User.findOne = originalFindOne;
    User.updateOne = originalUpdateOne;
  }
});

test("failed verification OTP resend clears the undelivered code without claiming delivery", async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const originalUpdateOne = User.updateOne;
  const originalSmtpCheck = emailService.isSmtpConfigured;
  const originalSendOtp = emailService.sendVerificationOtpEmail;
  const fakeUser = {
    _id: "pending-user-id",
    verificationOtpLastSentAt: new Date(Date.now() - OTP_RESEND_COOLDOWN_MS - 1),
  };
  let issuedOtpHash;
  let rollbackFilter;
  let rollbackUpdate;

  try {
    User.findOne = () => ({ select: async () => fakeUser });
    User.findOneAndUpdate = async (_filter, update) => {
      issuedOtpHash = update.$set.verificationOtpHash;
      return { _id: fakeUser._id };
    };
    User.updateOne = async (filter, update) => {
      rollbackFilter = filter;
      rollbackUpdate = update;
      return {};
    };
    emailService.isSmtpConfigured = () => true;
    emailService.sendVerificationOtpEmail = async () => ({ success: false, configured: true });

    await withEnvironment({ NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex") }, async () => {
      const response = createResponse();
      await authController.resendRegistrationOtp(
        { body: { email: "pending@example.test" } },
        response,
        (error) => { throw error; }
      );
      assert.equal(response.statusCode, 200);
      assert.equal(response.body.success, true);
      assert.doesNotMatch(response.body.message, /sent|delivered/i);
      assert.equal(rollbackFilter._id, fakeUser._id);
      assert.equal(rollbackFilter.verificationOtpHash, issuedOtpHash);
      assert.ok(rollbackUpdate.$unset.verificationOtpHash);
      assert.ok(rollbackUpdate.$unset.verificationOtpExpires);
    });
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
    User.updateOne = originalUpdateOne;
    emailService.isSmtpConfigured = originalSmtpCheck;
    emailService.sendVerificationOtpEmail = originalSendOtp;
  }
});

test("JWT logout version is signed into short-lived HS256 tokens", () => {
  withEnvironment({ NODE_ENV: "test", JWT_SECRET: "day1-test-secret" }, () => {
    const token = authController.generateToken("synthetic-user-id", 3);
    const decoded = jwt.verify(token, security.getJwtSecret(), { algorithms: ["HS256"] });
    assert.equal(decoded.id, "synthetic-user-id");
    assert.equal(decoded.ver, 3);
    assert.ok(decoded.exp - decoded.iat <= 8 * 60 * 60);
  });
});

test("logout increments token version and protect rejects logged-out sessions", async () => {
  const originalFindByIdAndUpdate = User.findByIdAndUpdate;
  const originalFindById = User.findById;
  const originalAuthSessionUpdateMany = AuthSession.updateMany;
  let logoutUpdate;
  try {
    await withEnvironment({ NODE_ENV: "test", JWT_SECRET: "day1-test-secret" }, async () => {
      User.findByIdAndUpdate = async (_id, update) => { logoutUpdate = update; };
      AuthSession.updateMany = async () => ({});
      const logoutResponse = createResponse();
      await authController.logoutUser({ user: { _id: "synthetic-user-id" } }, logoutResponse, (error) => { throw error; });
      assert.equal(logoutUpdate.$inc.tokenVersion, 1);

      let nextCalls = 0;
      User.findById = () => ({ select: async () => ({ status: "ACTIVE", emailVerified: true, tokenVersion: 2 }) });
      const token = authController.generateToken("synthetic-user-id", 1);
      const rejected = createResponse();
      await protect({ headers: { authorization: `Bearer ${token}` } }, rejected, () => { nextCalls++; });
      assert.equal(rejected.statusCode, 401);
      assert.equal(nextCalls, 0);

      User.findById = () => ({ select: async () => ({ status: "ACTIVE", emailVerified: true, tokenVersion: 1 }) });
      const accepted = createResponse();
      await protect({ headers: { authorization: `Bearer ${token}` } }, accepted, () => { nextCalls++; });
      assert.equal(nextCalls, 1);
    });
  } finally {
    User.findByIdAndUpdate = originalFindByIdAndUpdate;
    User.findById = originalFindById;
    AuthSession.updateMany = originalAuthSessionUpdateMany;
  }
});

test("protected routes reject expired or invalidly signed JWTs and inactive accounts", async () => {
  const originalFindById = User.findById;
  try {
    await withEnvironment({ NODE_ENV: "test", JWT_SECRET: "day1-test-secret" }, async () => {
      let userLookupCount = 0;
      User.findById = () => {
        userLookupCount += 1;
        return { select: async () => ({ status: "ACTIVE", emailVerified: true, tokenVersion: 0 }) };
      };
      const expiredToken = jwt.sign({ id: "synthetic-user-id", ver: 0 }, security.getJwtSecret(), {
        algorithm: "HS256",
        expiresIn: -1,
      });
      const expiredResponse = createResponse();
      await protect({ headers: { authorization: `Bearer ${expiredToken}` } }, expiredResponse, () => assert.fail("expired token must not pass"));
      assert.equal(expiredResponse.statusCode, 401);

      const wrongSignatureToken = jwt.sign({ id: "synthetic-user-id", ver: 0 }, "different-test-secret", {
        algorithm: "HS256",
        expiresIn: "1h",
      });
      const invalidResponse = createResponse();
      await protect({ headers: { authorization: `Bearer ${wrongSignatureToken}` } }, invalidResponse, () => assert.fail("invalid signature must not pass"));
      assert.equal(invalidResponse.statusCode, 401);
      assert.equal(userLookupCount, 0, "invalid tokens must fail before database lookup");

      for (const account of [
        { status: "SUSPENDED", emailVerified: true, tokenVersion: 0 },
        { status: "PENDING", emailVerified: true, tokenVersion: 0 },
        { status: "ACTIVE", emailVerified: false, tokenVersion: 0 },
      ]) {
        User.findById = () => ({ select: async () => account });
        const token = authController.generateToken("synthetic-user-id", 0);
        const response = createResponse();
        await protect({ headers: { authorization: `Bearer ${token}` } }, response, () => assert.fail("inactive account must not pass"));
        assert.equal(response.statusCode, 401);
      }
    });
  } finally {
    User.findById = originalFindById;
  }
});

test("authentication failure logs carry request IDs without bearer material", async () => {
  const originalWarn = console.warn;
  const logged = [];
  console.warn = (...args) => logged.push(args);

  try {
    await withEnvironment({ NODE_ENV: "test", JWT_SECRET: crypto.randomBytes(32).toString("hex") }, async () => {
      const response = createResponse();
      await protect({
        headers: { authorization: "Bearer synthetic-bearer-token" },
        requestId: "request-correlation-test-id",
      }, response, () => assert.fail("invalid bearer material must not authenticate"));
      assert.equal(response.statusCode, 401);
    });

    const serializedLogs = JSON.stringify(logged);
    assert.match(serializedLogs, /request-correlation-test-id/);
    assert.match(serializedLogs, /token_validation_failed/);
    assert.doesNotMatch(serializedLogs, /synthetic-bearer-token|authorization|@/i);
  } finally {
    console.warn = originalWarn;
  }
});

test("password reset atomically changes the password and invalidates existing sessions", async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const originalFindById = User.findById;
  let updateFilter;
  let updateDocument;
  let tokenVersion = 4;
  const rawResetToken = "a".repeat(64);
  const resetTokenHash = hashResetToken(rawResetToken);
  let storedPasswordHash = await bcrypt.hash("old-password-value", 4);
  try {
    await withEnvironment({ NODE_ENV: "test", JWT_SECRET: "day1-test-secret" }, async () => {
      User.findOne = () => ({ select: async () => ({ _id: "synthetic-user-id" }) });
      User.findOneAndUpdate = async (filter, update) => {
        updateFilter = filter;
        updateDocument = update;
        storedPasswordHash = update.$set.passwordHash;
        tokenVersion += update.$inc.tokenVersion;
        return { _id: "synthetic-user-id", tokenVersion };
      };

      const resetResponse = createResponse();
      await authController.resetPassword({
        body: { token: rawResetToken, password: "new-password-value" },
      }, resetResponse, (error) => { throw error; });

      assert.equal(resetResponse.statusCode, 200);
      assert.equal(updateFilter._id, "synthetic-user-id");
      assert.equal(updateFilter.resetPasswordTokenHash, resetTokenHash);
      assert.equal(Object.hasOwn(updateFilter, "resetPasswordToken"), false);
      assert.ok(updateFilter.resetPasswordExpires.$gt instanceof Date);
      assert.equal(updateDocument.$inc.tokenVersion, 1);
      assert.equal(updateDocument.$set.resetPasswordTokenHash, null);
      assert.equal(updateDocument.$set.resetPasswordToken, null);
      assert.equal(updateDocument.$set.resetPasswordExpires, null);
      assert.equal(await bcrypt.compare("new-password-value", storedPasswordHash), true);
      assert.equal(tokenVersion, 5);
      assert.equal(JSON.stringify(resetResponse.body).includes(rawResetToken), false);
      assert.equal(JSON.stringify(resetResponse.body).includes(resetTokenHash), false);

      User.findById = () => ({ select: async () => ({
        status: "ACTIVE",
        emailVerified: true,
        tokenVersion,
      }) });
      const previousToken = authController.generateToken("synthetic-user-id", 4);
      const rejected = createResponse();
      let nextCalls = 0;
      await protect({ headers: { authorization: `Bearer ${previousToken}` } }, rejected, () => { nextCalls++; });
      assert.equal(rejected.statusCode, 401);
      assert.equal(nextCalls, 0);
    });
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
    User.findById = originalFindById;
  }
});

test("password reset request stores only a SHA-256 digest, emails the raw token, and does not log token material", async () => {
  const originalRandomBytes = crypto.randomBytes;
  const originalFindOne = User.findOne;
  const originalUpdateOne = User.updateOne;
  const originalIsSmtpConfigured = emailService.isSmtpConfigured;
  const originalSendPasswordResetEmail = emailService.sendPasswordResetEmail;
  const originalConsole = { log: console.log, warn: console.warn, error: console.error };
  const rawResetToken = "b".repeat(64);
  const resetTokenHash = hashResetToken(rawResetToken);
  const logs = [];
  const sentEmail = [];
  const legacyUser = {
    resetPasswordToken: "old-plaintext-reset-token",
    async save() {},
  };

  try {
    crypto.randomBytes = (size) => {
      assert.equal(size, 32);
      return Buffer.from(rawResetToken, "hex");
    };
    User.findOne = async (filter) => {
      assert.deepEqual(filter, { email: "person@example.test" });
      return legacyUser;
    };
    emailService.isSmtpConfigured = () => true;
    emailService.sendPasswordResetEmail = async (...args) => { sentEmail.push(args); return { success: true }; };
    for (const method of ["log", "warn", "error"]) {
      console[method] = (...args) => logs.push(args.map(String).join(" "));
    }

    const response = createResponse();
    await authController.forgotPassword({ body: { email: "Person@Example.Test" } }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(legacyUser.resetPasswordTokenHash, resetTokenHash);
    assert.equal(legacyUser.resetPasswordToken, null, "legacy plaintext state is cleared when a new reset is issued");
    assert.ok(legacyUser.resetPasswordExpires instanceof Date);
    assert.equal(sentEmail.length, 1);
    assert.equal(sentEmail[0][0], "person@example.test");
    assert.equal(sentEmail[0][1], rawResetToken);
    assert.equal(Object.values(legacyUser).includes(rawResetToken), false);
    assert.equal(JSON.stringify(response.body).includes(rawResetToken), false);
    assert.equal(JSON.stringify(response.body).includes(resetTokenHash), false);
    assert.equal(logs.some((line) => line.includes(rawResetToken) || line.includes(resetTokenHash)), false);
  } finally {
    crypto.randomBytes = originalRandomBytes;
    User.findOne = originalFindOne;
    User.updateOne = originalUpdateOne;
    emailService.isSmtpConfigured = originalIsSmtpConfigured;
    emailService.sendPasswordResetEmail = originalSendPasswordResetEmail;
    console.log = originalConsole.log;
    console.warn = originalConsole.warn;
    console.error = originalConsole.error;
  }
});

test("failed password reset email clears only the digest generated by that request", async () => {
  const originalRandomBytes = crypto.randomBytes;
  const originalFindOne = User.findOne;
  const originalUpdateOne = User.updateOne;
  const originalIsSmtpConfigured = emailService.isSmtpConfigured;
  const originalSendPasswordResetEmail = emailService.sendPasswordResetEmail;
  const rawResetToken = "d".repeat(64);
  const resetTokenHash = hashResetToken(rawResetToken);
  const user = { _id: "synthetic-user-id", async save() {} };
  let cleanupFilter;
  let cleanupUpdate;

  try {
    crypto.randomBytes = (size) => {
      assert.equal(size, 32);
      return Buffer.from(rawResetToken, "hex");
    };
    User.findOne = async () => user;
    User.updateOne = async (filter, update) => {
      cleanupFilter = filter;
      cleanupUpdate = update;
      return { matchedCount: 1 };
    };
    emailService.isSmtpConfigured = () => true;
    emailService.sendPasswordResetEmail = async () => ({ success: false, error: "Email delivery failed." });

    const response = createResponse();
    await authController.forgotPassword({ body: { email: "person@example.test" } }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200, "the endpoint keeps its account-enumeration-safe response");
    assert.deepEqual(cleanupFilter, { _id: user._id, resetPasswordTokenHash: resetTokenHash });
    assert.deepEqual(cleanupUpdate, {
      $set: { resetPasswordToken: null },
      $unset: { resetPasswordTokenHash: 1, resetPasswordExpires: 1 },
    });
    assert.equal(JSON.stringify(response.body).includes(rawResetToken), false);
    assert.equal(JSON.stringify(response.body).includes(resetTokenHash), false);
  } finally {
    crypto.randomBytes = originalRandomBytes;
    User.findOne = originalFindOne;
    User.updateOne = originalUpdateOne;
    emailService.isSmtpConfigured = originalIsSmtpConfigured;
    emailService.sendPasswordResetEmail = originalSendPasswordResetEmail;
  }
});

test("password reset email uses a fragment link and never logs token material", async () => {
  const originalCreateTransport = nodemailer.createTransport;
  const originalConsoleLog = console.log;
  const rawResetToken = "c".repeat(64);
  const resetTokenHash = hashResetToken(rawResetToken);
  const logs = [];
  let capturedMail;

  try {
    nodemailer.createTransport = () => ({
      async sendMail(mailOptions) {
        capturedMail = mailOptions;
        return { messageId: "mock-message-id" };
      },
    });
    console.log = (...args) => logs.push(args.map(String).join(" "));

    await withEnvironment({
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: "587",
      SMTP_USER: "mailer@example.test",
      SMTP_PASSWORD: "mock-smtp-password",
    }, async () => {
      const result = await emailService.sendPasswordResetEmail("person@example.test", rawResetToken);
      assert.equal(result.success, true);
    });

    assert.ok(capturedMail.html.includes(`/reset-password#token=${rawResetToken}`));
    assert.equal(capturedMail.html.includes(resetTokenHash), false);
    assert.equal(logs.some((line) => line.includes(rawResetToken) || line.includes(resetTokenHash)), false);
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    console.log = originalConsoleLog;
  }
});

test("all emailed bearer links use URL fragments rather than request query strings", async () => {
  const originalCreateTransport = nodemailer.createTransport;
  const messages = [];
  const linkTokens = ["verification-fixture", "college-invite-fixture", "student-invite-fixture", "department-invite-fixture", "reset-fixture"];

  try {
    nodemailer.createTransport = () => ({
      async sendMail(message) {
        messages.push(message);
        return { messageId: "fixture-message-id" };
      },
    });

    await withEnvironment({
      NODE_ENV: "test",
      FRONTEND_URL: "https://credentials.example.test",
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: "587",
      SMTP_USER: "blockcert-test-user",
      SMTP_PASSWORD: "synthetic-test-smtp-password",
      EMAIL_FROM: undefined,
    }, async () => {
      await emailService.sendVerificationEmail("student@example.test", linkTokens[0]);
      await emailService.sendAdminInvitationEmail("college@example.test", "Test College", linkTokens[1]);
      await emailService.sendStudentInvitationEmail("student@example.test", linkTokens[2]);
      await emailService.sendDepartmentInvitationEmail("staff@example.test", "Test Department", "department_staff", linkTokens[3]);
      await emailService.sendPasswordResetEmail("student@example.test", linkTokens[4]);
    });

    assert.equal(messages.length, linkTokens.length);
    messages.forEach((message, index) => {
      assert.ok(message.html.includes(`#token=${linkTokens[index]}`));
      assert.doesNotMatch(message.html, /\?token=/);
    });
  } finally {
    nodemailer.createTransport = originalCreateTransport;
  }
});

test("production password reset email links use the configured HTTPS frontend", async () => {
  const originalCreateTransport = nodemailer.createTransport;
  let capturedMail;
  try {
    nodemailer.createTransport = () => ({
      async sendMail(mailOptions) {
        capturedMail = mailOptions;
        return { messageId: "mock-message-id" };
      },
    });

    await withEnvironment({
      NODE_ENV: "production",
      FRONTEND_URL: "https://credentials.example.test/",
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: "587",
      SMTP_USER: "mailer@example.test",
      SMTP_PASSWORD: "mock-smtp-password",
      EMAIL_FROM: "BlockCert <security@example.test>",
    }, async () => {
      const result = await emailService.sendPasswordResetEmail("person@example.test", "reset-token");
      assert.equal(result.success, true);
    });

    assert.ok(capturedMail.html.includes("https://credentials.example.test/reset-password#token=reset-token"));
  } finally {
    nodemailer.createTransport = originalCreateTransport;
  }
});

test("password reset rejects an incorrect token using its digest", async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const rawToken = "d".repeat(64);
  let lookupFilter;
  let updateCalls = 0;
  try {
    User.findOne = (filter) => {
      lookupFilter = filter;
      return { select: async () => null };
    };
    User.findOneAndUpdate = async () => { updateCalls += 1; return null; };

    const response = await callResetPassword(rawToken);
    assert.equal(response.statusCode, 400);
    assert.equal(lookupFilter.resetPasswordTokenHash, hashResetToken(rawToken));
    assert.equal(Object.hasOwn(lookupFilter, "resetPasswordToken"), false);
    assert.equal(updateCalls, 0);
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("password reset rejects expired tokens", async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const rawToken = "e".repeat(64);
  const alreadyExpiredAt = new Date(Date.now() - 1000);
  let lookupFilter;
  let updateCalls = 0;
  try {
    User.findOne = (filter) => {
      lookupFilter = filter;
      return {
        select: async () => (lookupFilter.resetPasswordExpires.$gt > alreadyExpiredAt ? null : { _id: "expired-user-id" }),
      };
    };
    User.findOneAndUpdate = async () => { updateCalls += 1; return null; };

    const response = await callResetPassword(rawToken);
    assert.equal(response.statusCode, 400);
    assert.equal(lookupFilter.resetPasswordTokenHash, hashResetToken(rawToken));
    assert.ok(lookupFilter.resetPasswordExpires.$gt instanceof Date);
    assert.equal(updateCalls, 0);
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("password reset rejects legacy plaintext tokens", async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const legacyPlaintextToken = "f".repeat(64);
  let lookupFilter;
  let updateCalls = 0;
  try {
    User.findOne = (filter) => {
      lookupFilter = filter;
      return { select: async () => null };
    };
    User.findOneAndUpdate = async () => { updateCalls += 1; return null; };

    const response = await callResetPassword(legacyPlaintextToken);
    assert.equal(response.statusCode, 400);
    assert.equal(lookupFilter.resetPasswordTokenHash, hashResetToken(legacyPlaintextToken));
    assert.equal(Object.hasOwn(lookupFilter, "resetPasswordToken"), false);
    assert.equal(updateCalls, 0);
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("password reset consumes a token once and prevents its reuse", async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const rawToken = "1".repeat(64);
  let available = true;
  let updateCalls = 0;
  try {
    User.findOne = () => ({ select: async () => available ? { _id: "single-use-user-id" } : null });
    User.findOneAndUpdate = async (filter, update) => {
      updateCalls += 1;
      assert.equal(filter.resetPasswordTokenHash, hashResetToken(rawToken));
      assert.equal(update.$set.resetPasswordTokenHash, null);
      available = false;
      return { _id: "single-use-user-id" };
    };

    const firstResponse = await callResetPassword(rawToken);
    const secondResponse = await callResetPassword(rawToken);
    assert.equal(firstResponse.statusCode, 200);
    assert.equal(secondResponse.statusCode, 400);
    assert.equal(updateCalls, 1);
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("concurrent password reset attempts cannot both consume one token", async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const rawToken = "2".repeat(64);
  let lookupCalls = 0;
  let updateAttempts = 0;
  let successfulUpdates = 0;
  let consumed = false;
  let tokenVersion = 8;
  try {
    User.findOne = (filter) => {
      assert.equal(filter.resetPasswordTokenHash, hashResetToken(rawToken));
      lookupCalls += 1;
      return { select: async () => lookupCalls <= 2 ? { _id: "concurrent-user-id" } : null };
    };
    User.findOneAndUpdate = async (filter, update) => {
      updateAttempts += 1;
      if (consumed) return null;
      consumed = true;
      successfulUpdates += 1;
      tokenVersion += update.$inc.tokenVersion;
      assert.equal(filter.resetPasswordTokenHash, hashResetToken(rawToken));
      return { _id: "concurrent-user-id", tokenVersion };
    };

    const responses = await Promise.all([
      callResetPassword(rawToken),
      callResetPassword(rawToken),
    ]);
    assert.deepEqual(responses.map((response) => response.statusCode).sort(), [200, 400]);
    assert.equal(updateAttempts, 2);
    assert.equal(successfulUpdates, 1);
    assert.equal(tokenVersion, 9);
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("department roles are limited to their assigned department and document types are signature checked", () => {
  const departmentId = "65b0c6f653a003b4c6f7d123";
  const collegeId = "65b0c6f653a003b4c6f7d124";
  for (const role of ["department_admin", "department_staff"]) {
    const scope = getStudentAccessScope({ user: { role, departmentRef: departmentId } });
    assert.equal(scope.kind, "department");
    assert.equal(String(scope.filter.departmentRef), departmentId);
    assert.equal(belongsToAuthenticatedDepartment({ user: { role, departmentRef: departmentId } }, departmentId), true);
    assert.equal(belongsToAuthenticatedDepartment({ user: { role, departmentRef: departmentId } }, "65b0c6f653a003b4c6f7d125"), false);
    assert.equal(getStudentAccessScope({ user: { role } }), null);
  }
  assert.equal(belongsToAuthenticatedCollege({ user: { role: "college_admin" } }, collegeId), false);
  assert.equal(belongsToAuthenticatedCollege({ user: { role: "college_admin", collegeRef: collegeId } }, "65b0c6f653a003b4c6f7d125"), false);

  assert.equal(hasAllowedFileSignature(Buffer.from("%PDF-test"), "application/pdf"), true);
  assert.equal(hasAllowedFileSignature(Buffer.from("not-a-pdf"), "application/pdf"), false);
  assert.equal(hasAllowedFileSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png"), true);
  assert.equal(hasAllowedFileSignature(crypto.randomBytes(16), "image/png"), false);
});

test("blockchain access has no implicit RPC, contract, signing-key, or fake-stat fallback", async () => {
  await withEnvironment({
    NODE_ENV: "development",
    CHAIN_ID: "80002",
    POLYGON_RPC_URL: undefined,
    BLOCKCHAIN_PRIVATE_KEY: undefined,
  }, async () => {
    assert.throws(network.getProvider, /POLYGON_RPC_URL is required/);
    await assert.rejects(blockchainService.anchorBatchOnChain("test-batch", `0x${"aa".repeat(32)}`), /BLOCKCHAIN_PRIVATE_KEY is required/);
    const stats = await blockchainService.getOnChainStats();
    assert.equal(stats.available, false);
    assert.equal(stats.blockNumber, null);
    assert.equal(stats.totalOnChainBatches, null);
    assert.notEqual(stats.blockNumber, 123456);
  });

  await withEnvironment({ NODE_ENV: "development", CHAIN_ID: "80002", POLYGON_RPC_URL: "ftp://rpc.example.test" }, async () => {
    assert.throws(network.getProvider, /must use HTTP or HTTPS/);
  });
  await withEnvironment({ NODE_ENV: "production", CHAIN_ID: "80002", POLYGON_RPC_URL: "http://rpc.example.test" }, async () => {
    assert.throws(network.getProvider, /HTTPS in production/);
  });
  await withEnvironment({ NODE_ENV: "development", CHAIN_ID: "137", POLYGON_RPC_URL: "https://rpc.example.test" }, async () => {
    assert.throws(network.getProvider, /CHAIN_ID must be explicitly configured as 80002/);
  });
});

test("contract address environment settings override checked-in deployment metadata", () => {
  const batchAddress = "0x00000000000000000000000000000000000000a1";
  const credentialAddress = "0x00000000000000000000000000000000000000b2";

  withEnvironment({
    NODE_ENV: "test",
    CHAIN_ID: "80002",
    CONTRACT_ADDRESS: batchAddress,
    CREDENTIAL_CONTRACT_ADDRESS: credentialAddress,
  }, () => {
    const batch = network.getContractMetadata("batch");
    const credential = network.getContractMetadata("credential");
    assert.equal(batch.address.toLowerCase(), batchAddress.toLowerCase());
    assert.equal(batch.chainId, 80002);
    assert.equal(batch.abi.length > 0, true);
    assert.equal(credential.address.toLowerCase(), credentialAddress.toLowerCase());
    assert.equal(credential.chainId, 80002);
    assert.equal(credential.abi.length > 0, true);
  });
});

test("credential contract configuration cannot reuse the batch registry address", () => {
  const batchAddress = "0x00000000000000000000000000000000000000a1";

  withEnvironment({
    NODE_ENV: "test",
    CHAIN_ID: "80002",
    CONTRACT_ADDRESS: batchAddress,
    CREDENTIAL_CONTRACT_ADDRESS: batchAddress,
  }, () => {
    assert.throws(
      () => network.getContractMetadata("credential"),
      /must be distinct from the batch registry address/
    );
  });
});
