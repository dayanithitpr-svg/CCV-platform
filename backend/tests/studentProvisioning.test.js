const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const Student = require("../models/Student");
const User = require("../models/User");
const AuthSession = require("../models/AuthSession");
const emailService = require("../services/emailService");
const authController = require("../controllers/authController");
const { hashOneTimeToken } = require("../utils/oneTimeToken");

const studentAccess = require("../utils/studentAccess");
const originalGetScope = studentAccess.getStudentAccessScope;
const originalResolve = studentAccess.resolveStudentReferences;

studentAccess.getStudentAccessScope = () => ({
  kind: "college",
  collegeId: "synthetic-college-id",
  filter: { college: "synthetic-college-id" },
});
studentAccess.resolveStudentReferences = async () => ({
  college: { _id: "synthetic-college-id", collegeName: "Synthetic College", university: "Synthetic University", status: "ACTIVE" },
  department: { _id: "synthetic-department-id", departmentName: "Computer Science", status: "ACTIVE" },
  course: { _id: "synthetic-course-id", courseName: "B.E. CSE", status: "ACTIVE" },
  batch: { _id: "synthetic-batch-id", name: "2026-2030", endYear: 2030, status: "ACTIVE" },
});

const controllerPath = require.resolve("../controllers/studentController");
delete require.cache[controllerPath];
const studentController = require("../controllers/studentController");

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
  };
}

function makeStudent(body, suffix = "1") {
  return {
    _id: `synthetic-student-${suffix}`,
    studentId: `STU-${body.registerNumber || "REG1"}`,
    registerNumber: body.registerNumber || "REG1",
    name: body.name,
    email: body.email,
    college: "synthetic-college-id",
    institution: "Synthetic College",
    populate: async () => {},
  };
}

const manualRequest = (body) => ({
  body,
  user: { role: "college_admin", collegeRef: "synthetic-college-id" },
  auditAction: null,
});

test.after(() => {
  studentAccess.getStudentAccessScope = originalGetScope;
  studentAccess.resolveStudentReferences = originalResolve;
  delete require.cache[controllerPath];
});

test("manual student creation creates and links a pending student login account", async () => {
  const originals = {
    studentFindOne: Student.findOne,
    studentCreate: Student.create,
    studentDeleteOne: Student.deleteOne,
    userFindOne: User.findOne,
    userCreate: User.create,
    smtp: emailService.isSmtpConfigured,
    send: emailService.sendStudentInvitationEmail,
  };
  const createdUsers = [];

  try {
    Student.findOne = async () => null;
    Student.create = async (value) => makeStudent(value);
    Student.deleteOne = async () => ({ deletedCount: 0 });
    User.findOne = async () => null;
    User.create = async (value) => {
      createdUsers.push(value);
      return { _id: "synthetic-user-1", ...value };
    };
    emailService.isSmtpConfigured = () => true;
    emailService.sendStudentInvitationEmail = async () => ({ success: true, configured: true });

    const response = createResponse();
    await studentController.createStudent(manualRequest({
      registerNumber: "REG1",
      name: "Test Student",
      email: "Student@Example.Test",
    }), response, (error) => { throw error; });

    assert.equal(response.statusCode, 201);
    assert.equal(createdUsers.length, 1);
    assert.equal(createdUsers[0].role, "student");
    assert.equal(createdUsers[0].email, "student@example.test");
    assert.equal(createdUsers[0].studentRef, "synthetic-student-1");
    assert.equal(createdUsers[0].emailVerified, false);
    assert.equal(createdUsers[0].status, "PENDING");
    assert.equal(response.body.account.accountCreated, true);
    assert.equal(response.body.account.invitationSent, true);
    assert.doesNotMatch(JSON.stringify(response.body), /[a-f0-9]{64}/);
  } finally {
    Student.findOne = originals.studentFindOne;
    Student.create = originals.studentCreate;
    Student.deleteOne = originals.studentDeleteOne;
    User.findOne = originals.userFindOne;
    User.create = originals.userCreate;
    emailService.isSmtpConfigured = originals.smtp;
    emailService.sendStudentInvitationEmail = originals.send;
  }
});

test("manual student account remains pending when SMTP is unavailable", async () => {
  const originals = { studentFindOne: Student.findOne, studentCreate: Student.create, userFindOne: User.findOne, userCreate: User.create, smtp: emailService.isSmtpConfigured };
  const createdUsers = [];

  try {
    Student.findOne = async () => null;
    Student.create = async (value) => makeStudent(value, "smtp");
    User.findOne = async () => null;
    User.create = async (value) => { createdUsers.push(value); return { _id: "smtp-user", ...value }; };
    emailService.isSmtpConfigured = () => false;

    const response = createResponse();
    await studentController.createStudent(manualRequest({ registerNumber: "SMTP1", name: "SMTP Student", email: "smtp@example.test" }), response, (error) => { throw error; });

    assert.equal(response.statusCode, 201);
    assert.equal(createdUsers.length, 1);
    assert.equal(createdUsers[0].status, "PENDING");
    assert.equal(response.body.account.invitationSent, false);
    assert.equal(response.body.account.deliveryStatus, "SMTP_UNAVAILABLE");
  } finally {
    Student.findOne = originals.studentFindOne;
    Student.create = originals.studentCreate;
    User.findOne = originals.userFindOne;
    User.create = originals.userCreate;
    emailService.isSmtpConfigured = originals.smtp;
  }
});

test("mail delivery failure retains the pending Student and User", async () => {
  const originals = { studentFindOne: Student.findOne, studentCreate: Student.create, studentDeleteOne: Student.deleteOne, userFindOne: User.findOne, userCreate: User.create, smtp: emailService.isSmtpConfigured, send: emailService.sendStudentInvitationEmail };
  let createdUser;
  let studentDeletes = 0;

  try {
    Student.findOne = async () => null;
    Student.create = async (value) => makeStudent(value, "mail");
    Student.deleteOne = async () => { studentDeletes++; return { deletedCount: 1 }; };
    User.findOne = async () => null;
    User.create = async (value) => { createdUser = value; return { _id: "mail-user", ...value }; };
    emailService.isSmtpConfigured = () => true;
    emailService.sendStudentInvitationEmail = async () => ({ success: false, configured: true, error: "delivery failed" });

    const response = createResponse();
    await studentController.createStudent(manualRequest({ registerNumber: "MAIL1", name: "Mail Student", email: "mail@example.test" }), response, (error) => { throw error; });

    assert.equal(response.statusCode, 201);
    assert.ok(createdUser);
    assert.equal(createdUser.status, "PENDING");
    assert.equal(studentDeletes, 0);
    assert.equal(response.body.account.deliveryStatus, "EMAIL_DELIVERY_FAILED");
  } finally {
    Student.findOne = originals.studentFindOne;
    Student.create = originals.studentCreate;
    Student.deleteOne = originals.studentDeleteOne;
    User.findOne = originals.userFindOne;
    User.create = originals.userCreate;
    emailService.isSmtpConfigured = originals.smtp;
    emailService.sendStudentInvitationEmail = originals.send;
  }
});

test("duplicate email preserves existing user and rolls back only the new student", async () => {
  const originals = { studentFindOne: Student.findOne, studentCreate: Student.create, studentDeleteOne: Student.deleteOne, userFindOne: User.findOne };
  let deletedFilter;

  try {
    Student.findOne = async () => null;
    Student.create = async (value) => makeStudent(value, "duplicate");
    Student.deleteOne = async (filter) => { deletedFilter = filter; return { deletedCount: 1 }; };
    User.findOne = async (filter) => filter?.email === "existing@example.test" ? { _id: "existing-user", email: filter.email } : null;

    const response = createResponse();
    await studentController.createStudent(manualRequest({ registerNumber: "DUP1", name: "Duplicate Student", email: "existing@example.test" }), response, (error) => { throw error; });

    assert.equal(response.statusCode, 400);
  } finally {
    Student.findOne = originals.studentFindOne;
    Student.create = originals.studentCreate;
    Student.deleteOne = originals.studentDeleteOne;
    User.findOne = originals.userFindOne;
  }

  assert.equal(deletedFilter, undefined, "controller rejects duplicate before creating the student");
});

test("account creation failure rolls back only the new student", async () => {
  const originals = { studentFindOne: Student.findOne, studentCreate: Student.create, studentDeleteOne: Student.deleteOne, userFindOne: User.findOne, userCreate: User.create };
  let deletedFilter;

  try {
    Student.findOne = async () => null;
    Student.create = async (value) => makeStudent(value, "failure");
    Student.deleteOne = async (filter) => { deletedFilter = filter; return { deletedCount: 1 }; };
    User.findOne = async () => null;
    User.create = async () => { throw new Error("account write failed"); };

    const response = createResponse();
    await studentController.createStudent(manualRequest({ registerNumber: "FAIL1", name: "Failed Student", email: "fail@example.test" }), response, (error) => { throw error; });

    assert.equal(response.statusCode, 500);
    assert.deepEqual(deletedFilter, { _id: "synthetic-student-failure" });
  } finally {
    Student.findOne = originals.studentFindOne;
    Student.create = originals.studentCreate;
    Student.deleteOne = originals.studentDeleteOne;
    User.findOne = originals.userFindOne;
    User.create = originals.userCreate;
  }
});

test("CSV import reports successful, delivery-failed, duplicate, invalid, and account-failed rows", async () => {
  const originals = {
    studentFind: Student.find,
    studentCreate: Student.create,
    studentDeleteOne: Student.deleteOne,
    userFind: User.find,
    userFindOne: User.findOne,
    userCreate: User.create,
    smtp: emailService.isSmtpConfigured,
    send: emailService.sendStudentInvitationEmail,
  };
  const deletedIds = [];

  try {
    Student.find = () => ({
      async then(resolve) { return resolve([]); },
    });
    let csvCreateIndex = 0;
    Student.create = async (record) => {
      csvCreateIndex++;
      return {
        _id: `csv-student-${csvCreateIndex}`,
        registerNumber: record.registerNumber,
        name: record.name,
        email: record.email,
        institution: record.institution,
        college: record.college,
      };
    };
    Student.deleteOne = async (filter) => { deletedIds.push(filter._id); return { deletedCount: 1 }; };
    User.find = async () => [];
    User.findOne = async (filter) => null;
    User.create = async (value) => {
      if (value.email === "accountfail@example.test") throw new Error("account write failed");
      return { _id: `user-${value.email}`, ...value };
    };
    emailService.isSmtpConfigured = () => true;
    emailService.sendStudentInvitationEmail = async (email) => email === "delivery@example.test"
      ? { success: false, configured: true, error: "delivery failed" }
      : { success: true, configured: true };

    const response = createResponse();
    await studentController.importStudentsCsv({
      body: {
        studentsList: [
          { registerNumber: "CSV1", name: "CSV Success", email: "success@example.test" },
          { registerNumber: "CSV2", name: "CSV Delivery", email: "delivery@example.test" },
          { registerNumber: "CSV3", name: "CSV Account Failure", email: "accountfail@example.test" },
          { registerNumber: "", name: "Invalid", email: "invalid" },
        ],
        collegeId: "synthetic-college-id",
        departmentId: "synthetic-department-id",
        courseId: "synthetic-course-id",
        batchId: "synthetic-batch-id",
      },
      user: { role: "college_admin", collegeRef: "synthetic-college-id" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.stats.validCount, 3);
    assert.equal(response.body.stats.invalidCount, 1);
    assert.equal(response.body.stats.insertedCount, 2);
    assert.equal(response.body.stats.accountFailures, 1);
    assert.equal(response.body.stats.deliveryFailures, 1);
    assert.equal(response.body.invitations.length, 3);
    assert.deepEqual(deletedIds, ["csv-student-3"]);
    assert.equal(response.body.invitations.find((row) => row.email === "success@example.test").status, "IMPORTED_AND_INVITED");
    assert.equal(response.body.invitations.find((row) => row.email === "delivery@example.test").status, "IMPORTED_ACCOUNT_DELIVERY_FAILED");
    assert.equal(response.body.invitations.find((row) => row.email === "accountfail@example.test").status, "FAILED_ACCOUNT_CREATION");
  } finally {
    Student.find = originals.studentFind;
    Student.create = originals.studentCreate;
    Student.deleteOne = originals.studentDeleteOne;
    User.find = originals.userFind;
    User.findOne = originals.userFindOne;
    User.create = originals.userCreate;
    emailService.isSmtpConfigured = originals.smtp;
    emailService.sendStudentInvitationEmail = originals.send;
  }
});

test("duplicate CSV email is excluded and existing user is preserved", async () => {
  const originals = { studentFind: Student.find, studentCreate: Student.create, userFind: User.find };
  let insertCalls = 0;

  try {
    Student.find = () => ({
      async then(resolve) { return resolve([]); },
    });
    Student.create = async () => { insertCalls++; return {}; };
    User.find = async () => [{ _id: "existing-user", email: "duplicate@example.test" }];

    const response = createResponse();
    await studentController.importStudentsCsv({
      body: {
        studentsList: [{ registerNumber: "CSV-DUP", name: "Duplicate", email: "Duplicate@Example.Test" }],
        collegeId: "synthetic-college-id",
        departmentId: "synthetic-department-id",
        courseId: "synthetic-course-id",
        batchId: "synthetic-batch-id",
      },
      user: { role: "college_admin", collegeRef: "synthetic-college-id" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.stats.validCount, 0);
    assert.equal(response.body.stats.duplicateCount, 1);
    assert.equal(insertCalls, 0);
  } finally {
    Student.find = originals.studentFind;
    Student.create = originals.studentCreate;
    User.find = originals.userFind;
  }
});

test("complete onboarding setup is single-use and student login succeeds", async () => {
  const originals = {
    findOneAndUpdate: User.findOneAndUpdate,
    findOne: User.findOne,
    authSessionCreate: AuthSession.create,
  };
  const token = "a".repeat(64);
  const password = "isolated-student-password";
  let storedHash = hashOneTimeToken(token);
  let setupCount = 0;
  const priorSecret = process.env.JWT_SECRET;
  const priorNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = "isolated-test-secret-at-least-32-characters-long";

  try {
    User.findOneAndUpdate = async (filter) => {
      setupCount++;
      if (filter.invitationTokenHash === storedHash && filter.invitationTokenExpires?.$gt instanceof Date) {
        storedHash = null;
        return { _id: "onboarded-user", role: "student", studentRef: "onboarded-student", tokenVersion: 1 };
      }
      return null;
    };

    const setupResponse = createResponse();
    await authController.setupPassword({ body: { token, password } }, setupResponse, (error) => { throw error; });
    assert.equal(setupResponse.statusCode, 200);
    assert.equal(setupCount, 1);

    const replayResponse = createResponse();
    await authController.setupPassword({ body: { token, password } }, replayResponse, (error) => { throw error; });
    assert.equal(replayResponse.statusCode, 400);

    const studentUser = {
      _id: "onboarded-user",
      name: "Onboarded Student",
      email: "onboarded@example.test",
      role: "student",
      status: "ACTIVE",
      emailVerified: true,
      tokenVersion: 1,
      studentRef: { _id: "onboarded-student", name: "Onboarded Student", registerNumber: "OBD1" },
      collegeRef: { collegeName: "Synthetic College" },
      departmentRef: null,
      comparePassword: async (candidate) => candidate === password,
    };

    User.findOne = () => {
      const query = {
        select() { return query; },
        populate() { return query; },
        then(resolve) { return Promise.resolve(studentUser).then(resolve); },
      };
      return query;
    };
    AuthSession.create = async () => ({ _id: "synthetic-session" });

    const loginResponse = createResponse();
    await authController.loginUser({
      body: { email: "Onboarded@Example.Test", password },
      headers: {},
      requestId: "student-onboarding-test",
    }, loginResponse, (error) => { throw error; });

    assert.equal(loginResponse.statusCode, 200);
    assert.equal(loginResponse.body.data.role, "student");
    assert.equal(loginResponse.body.data.studentRef._id, "onboarded-student");

    const loginPage = fs.readFileSync(path.resolve(__dirname, "../../frontend/src/pages/LoginPage.jsx"), "utf8");
    const appPage = fs.readFileSync(path.resolve(__dirname, "../../frontend/src/App.jsx"), "utf8");
    assert.match(loginPage, /student:\s*['"]\/student\/dashboard['"]/);
    assert.match(appPage, /path="\/student\/dashboard"/);
  } finally {
    User.findOneAndUpdate = originals.findOneAndUpdate;
    User.findOne = originals.findOne;
    AuthSession.create = originals.authSessionCreate;
    if (priorSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = priorSecret;
    if (priorNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = priorNodeEnv;
  }
});

test("expired invitation is rejected", async () => {
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  try {
    User.findOneAndUpdate = async (filter) => {
      assert.ok(filter.invitationTokenExpires.$gt instanceof Date);
      return null;
    };
    const response = createResponse();
    await authController.setupPassword({ body: { token: "b".repeat(64), password: "expired-invitation-password" } }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 400);
  } finally {
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});
