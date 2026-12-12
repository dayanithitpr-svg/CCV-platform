const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const test = require("node:test");
const College = require("../models/College");
const Department = require("../models/Department");
const User = require("../models/User");
const authController = require("../controllers/authController");
const collegeController = require("../controllers/collegeController");
const departmentController = require("../controllers/departmentController");
const createStudentAccount = require("../services/studentAccountService");
const emailService = require("../services/emailService");
const { hashOneTimeToken } = require("../utils/oneTimeToken");

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("all new invitation paths persist only a SHA-256 digest and email the raw token", async () => {
  const originals = {
    userFindOne: User.findOne,
    userCreate: User.create,
    userDeleteOne: User.deleteOne,
    collegeFindById: College.findById,
    departmentFindById: Department.findById,
    departmentFindOne: Department.findOne,
    smtpConfigured: emailService.isSmtpConfigured,
    sendAdminInvitation: emailService.sendAdminInvitationEmail,
    sendDepartmentInvitation: emailService.sendDepartmentInvitationEmail,
    sendStudentInvitation: emailService.sendStudentInvitationEmail,
  };
  const collegeId = "111111111111111111111111";
  const departmentId = "222222222222222222222222";
  const createdUsers = [];
  const mailedTokens = [];

  try {
    User.findOne = async () => null;
    User.create = async (user) => {
      createdUsers.push(user);
      return { _id: `synthetic-user-${createdUsers.length}`, ...user };
    };
    User.deleteOne = async () => ({ deletedCount: 1 });
    College.findById = async () => ({ _id: collegeId, collegeName: "Synthetic College" });
    Department.findById = async () => ({
      _id: departmentId,
      college: collegeId,
      departmentName: "Synthetic Department",
    });
    Department.findOne = async () => null;
    emailService.isSmtpConfigured = () => true;
    emailService.sendAdminInvitationEmail = async (_email, _college, token) => {
      mailedTokens.push(token);
      return { success: true };
    };
    emailService.sendDepartmentInvitationEmail = async (_email, _department, _role, token) => {
      mailedTokens.push(token);
      return { success: true };
    };
    emailService.sendStudentInvitationEmail = async (_email, token) => {
      mailedTokens.push(token);
      return { success: true };
    };

    const collegeResponse = createResponse();
    await collegeController.createCollegeAdmin({
      params: { id: collegeId },
      body: { name: "College Admin", email: "college-admin@example.test" },
    }, collegeResponse, (error) => { throw error; });
    assert.equal(collegeResponse.statusCode, 201);
    assert.doesNotMatch(JSON.stringify(collegeResponse.body), /token/i);

    const departmentResponse = createResponse();
    await departmentController.createDepartmentUser({
      params: { departmentId },
      body: { name: "Department Staff", email: "staff@example.test", role: "department_staff" },
      user: { _id: "college-admin-id", role: "college_admin", collegeRef: collegeId },
    }, departmentResponse, (error) => { throw error; });
    assert.equal(departmentResponse.statusCode, 201);
    assert.doesNotMatch(JSON.stringify(departmentResponse.body), /token/i);

    const studentResult = await createStudentAccount({
      _id: "synthetic-student-id",
      name: "Student",
      email: "student@example.test",
      college: collegeId,
      institution: "Synthetic College",
    });
    assert.equal(studentResult.success, true);

    assert.equal(createdUsers.length, 3);
    assert.equal(mailedTokens.length, 3);
    createdUsers.forEach((user, index) => {
      assert.equal(Object.hasOwn(user, "invitationToken"), false, "new user records must not contain a raw invitation token");
      assert.equal(user.invitationTokenHash, hashOneTimeToken(mailedTokens[index]));
      assert.match(mailedTokens[index], /^[a-f0-9]{64}$/);
    });
    assert.equal(User.schema.path("invitationTokenHash").options.select, false);
  } finally {
    User.findOne = originals.userFindOne;
    User.create = originals.userCreate;
    User.deleteOne = originals.userDeleteOne;
    College.findById = originals.collegeFindById;
    Department.findById = originals.departmentFindById;
    Department.findOne = originals.departmentFindOne;
    emailService.isSmtpConfigured = originals.smtpConfigured;
    emailService.sendAdminInvitationEmail = originals.sendAdminInvitation;
    emailService.sendDepartmentInvitationEmail = originals.sendDepartmentInvitation;
    emailService.sendStudentInvitationEmail = originals.sendStudentInvitation;
  }
});

test("hashed invitation setup is atomic, single use, and stores a bcrypt password", async () => {
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const token = "a".repeat(64);
  const password = "synthetic-invitation-password";
  let storedHash = hashOneTimeToken(token);
  let storedRawToken = null;
  let tokenVersion = 4;
  const filters = [];
  const updates = [];

  try {
    User.findOneAndUpdate = async (filter, update) => {
      filters.push(filter);
      updates.push(update);
      if (filter.invitationTokenHash === storedHash && filter.invitationTokenExpires.$gt instanceof Date) {
        storedHash = null;
        storedRawToken = null;
        tokenVersion += update.$inc.tokenVersion;
        return { _id: "synthetic-user-id", tokenVersion };
      }
      if (filter.invitationToken === storedRawToken && storedRawToken && filter.invitationTokenExpires.$gt instanceof Date) {
        storedRawToken = null;
        tokenVersion += update.$inc.tokenVersion;
        return { _id: "legacy-user-id", tokenVersion };
      }
      return null;
    };

    const firstResponse = createResponse();
    await authController.setupPassword({ body: { token, password } }, firstResponse, (error) => { throw error; });
    assert.equal(firstResponse.statusCode, 200);
    assert.equal(filters.length, 1, "new credentials are consumed by one conditional update");
    assert.equal(filters[0].invitationTokenHash, hashOneTimeToken(token));
    assert.equal(Object.hasOwn(filters[0], "invitationToken"), false);
    assert.equal(await bcrypt.compare(password, updates[0].$set.passwordHash), true);
    assert.equal(updates[0].$set.invitationTokenHash, null);
    assert.equal(updates[0].$set.invitationToken, null);
    assert.equal(updates[0].$inc.tokenVersion, 1);
    assert.equal(JSON.stringify(updates[0]).includes(token), false);

    const replayResponse = createResponse();
    await authController.setupPassword({ body: { token, password } }, replayResponse, (error) => { throw error; });
    assert.equal(replayResponse.statusCode, 400, "a consumed invitation cannot be replayed");
    assert.equal(tokenVersion, 5);
  } finally {
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("college admin invitation resend invalidates the old digest and persists only the new digest", async () => {
  const originals = {
    smtpConfigured: emailService.isSmtpConfigured,
    sendAdminInvitation: emailService.sendAdminInvitationEmail,
    collegeFindById: College.findById,
    userFindOne: User.findOne,
    userUpdateOne: User.updateOne,
  };
  let mailedToken = null;
  let storedDigest = null;
  let oldDigest = null;
  try {
    emailService.isSmtpConfigured = () => true;
    emailService.sendAdminInvitationEmail = async (_email, _collegeName, token) => {
      mailedToken = token;
      return { success: true, configured: true };
    };
    College.findById = async () => ({
      _id: "507f1f77bcf86cd799439011",
      collegeName: "Resend College",
    });
    User.findOne = async () => ({
      _id: "507f191e810c19729de860ea",
      email: "pending@example.test",
      role: "college_admin",
      status: "PENDING",
    });
    User.updateOne = async (_filter, update) => {
      storedDigest = update.$set.invitationTokenHash;
      oldDigest = hashOneTimeToken("old-token");
      assert.equal(update.$set.invitationToken, null);
      return { acknowledged: true };
    };

    const response = createResponse();
    await collegeController.resendCollegeAdminInvitation({
      params: { id: "507f1f77bcf86cd799439011" },
      body: { userId: "507f191e810c19729de860ea" },
      user: { role: "super_admin" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.success, true);
    assert.match(mailedToken, /^[a-f0-9]{64}$/);
    assert.equal(storedDigest, hashOneTimeToken(mailedToken));
    assert.notEqual(storedDigest, oldDigest);
  } finally {
    emailService.isSmtpConfigured = originals.smtpConfigured;
    emailService.sendAdminInvitationEmail = originals.sendAdminInvitation;
    College.findById = originals.collegeFindById;
    User.findOne = originals.userFindOne;
    User.updateOne = originals.userUpdateOne;
  }
});

test("previously issued raw invitation links remain usable once and are cleared", async () => {
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const token = "b".repeat(64);
  let legacyToken = token;
  let callCount = 0;
  let consumedUpdate;

  try {
    User.findOneAndUpdate = async (filter, update) => {
      callCount += 1;
      assert.ok(filter.invitationTokenExpires.$gt instanceof Date);
      if (callCount === 1) {
        assert.equal(filter.invitationTokenHash, hashOneTimeToken(token));
        return null;
      }
      assert.equal(filter.invitationToken, token);
      consumedUpdate = update;
      if (legacyToken !== token) return null;
      legacyToken = null;
      return { _id: "legacy-user-id" };
    };

    const response = createResponse();
    await authController.setupPassword({ body: { token, password: "legacy-invitation-password" } }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 200);
    assert.equal(callCount, 2);
    assert.equal(consumedUpdate.$set.invitationToken, null);
    assert.equal(consumedUpdate.$set.invitationTokenHash, null);
    assert.equal(JSON.stringify(consumedUpdate).includes(token), false);
  } finally {
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});
