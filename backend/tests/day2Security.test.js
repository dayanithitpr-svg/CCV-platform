const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const test = require("node:test");
const { ethers } = require("ethers");
const VerificationLog = require("../models/VerificationLog");
const Certificate = require("../models/Certificate");
const Document = require("../models/Document");
const Student = require("../models/Student");
const Course = require("../models/Course");
const College = require("../models/College");
const Department = require("../models/Department");
const User = require("../models/User");
const ipfs = require("../services/ipfsService");
const audit = require("../services/auditService");
const roleMiddleware = require("../middleware/roleMiddleware");
const certificateController = require("../controllers/certificateController");
const documentController = require("../controllers/documentController");
const verificationController = require("../controllers/verifyController");
const statsController = require("../controllers/statsController");
const lifecycle = require("../services/certificateLifecycle");
const blockchain = require("../services/blockchainService");
const merkle = require("../services/merkleService");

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
    return result && typeof result.then === "function" ? result.finally(restore) : (restore(), result);
  } catch (error) {
    restore();
    throw error;
  }
}

function createCidV1() {
  const bytes = Buffer.concat([
    Buffer.from([0x01, 0x55, 0x12, 0x20]),
    crypto.createHash("sha256").update("mocked provider content").digest(),
  ]);
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  let accumulator = 0;
  let bits = 0;
  let output = "";
  for (const byte of bytes) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += alphabet[(accumulator >> bits) & 31];
      accumulator &= (1 << bits) - 1;
    }
  }
  if (bits) output += alphabet[(accumulator << (5 - bits)) & 31];
  return `b${output}`;
}

const REVOCATION_TEST_IDS = {
  certificate: "aaaaaaaaaaaaaaaaaaaaaaaa",
  student: "333333333333333333333333",
  document: "444444444444444444444444",
  collegeA: "111111111111111111111111",
  collegeB: "222222222222222222222222",
  departmentA: "555555555555555555555555",
  departmentB: "666666666666666666666666",
};

function makeRevocationCertificate() {
  return {
    _id: REVOCATION_TEST_IDS.certificate,
    certificateId: "BCERT-REVOCATION-TEST",
    student: REVOCATION_TEST_IDS.student,
    status: "VERIFIED",
    lifecycleStatus: "ISSUED",
    verificationStatus: "VERIFIED",
    async save() {},
  };
}

async function runMockedRevocation({
  role,
  collegeRef,
  departmentRef,
  certificate = makeRevocationCertificate(),
  document = null,
  student = null,
  body = {},
}) {
  const controllerPath = require.resolve("../controllers/certificateController");
  const cachedController = require.cache[controllerPath];
  const originalMethods = {
    certificateFindById: Certificate.findById,
    certificateFindOne: Certificate.findOne,
    documentFindOne: Document.findOne,
    studentFindById: Student.findById,
    revokeCertificateOnChain: blockchain.revokeCertificateOnChain,
    verifyRevocationOnChain: blockchain.verifyRevocationOnChain,
  };
  let chainCalls = 0;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(bodyValue) { this.body = bodyValue; return this; },
  };

  try {
    Certificate.findById = async () => certificate;
    Certificate.findOne = async () => null;
    Document.findOne = async () => document;
    Student.findById = () => ({ select: async () => student });
    blockchain.revokeCertificateOnChain = async () => {
      chainCalls += 1;
      return { success: true, transactionHash: `0x${"ab".repeat(32)}` };
    };
    blockchain.verifyRevocationOnChain = blockchain.revokeCertificateOnChain;

    delete require.cache[controllerPath];
    const isolatedController = require(controllerPath);
    let nextError;
    await isolatedController.revokeCertificate({
      params: { id: REVOCATION_TEST_IDS.certificate },
      body: { reason: "Test revocation", ...body },
      user: { role, collegeRef, departmentRef },
    }, response, (error) => { nextError = error; });
    if (nextError) throw nextError;
    return { response, chainCalls, certificate, document };
  } finally {
    Certificate.findById = originalMethods.certificateFindById;
    Certificate.findOne = originalMethods.certificateFindOne;
    Document.findOne = originalMethods.documentFindOne;
    Student.findById = originalMethods.studentFindById;
    blockchain.revokeCertificateOnChain = originalMethods.revokeCertificateOnChain;
    blockchain.verifyRevocationOnChain = originalMethods.verifyRevocationOnChain;
    delete require.cache[controllerPath];
    if (cachedController) require.cache[controllerPath] = cachedController;
  }
}

test("certificate lifecycle permits only defined state transitions", () => {
  const certificate = { lifecycleStatus: "DRAFT", status: "PENDING", verificationStatus: "PENDING" };
  lifecycle.setLifecycleStatus(certificate, "PENDING_APPROVAL");
  lifecycle.setLifecycleStatus(certificate, "APPROVED");
  lifecycle.setLifecycleStatus(certificate, "PENDING_BLOCKCHAIN");
  lifecycle.setLifecycleStatus(certificate, "ISSUED");
  assert.equal(certificate.status, "VERIFIED");
  assert.equal(certificate.verificationStatus, "VERIFIED");
  assert.throws(() => lifecycle.setLifecycleStatus(certificate, "APPROVED"), { code: "CERTIFICATE_TRANSITION_INVALID" });

  const superseded = { lifecycleStatus: "ISSUED", status: "VERIFIED", verificationStatus: "VERIFIED" };
  lifecycle.setLifecycleStatus(superseded, "SUPERSEDED");
  assert.equal(superseded.status, "SUPERSEDED");
  assert.equal(superseded.verificationStatus, "INVALID");
  assert.throws(() => lifecycle.setLifecycleStatus(superseded, "ISSUED"), { code: "CERTIFICATE_TRANSITION_INVALID" });
  const revoked = { lifecycleStatus: "ISSUED", status: "VERIFIED", verificationStatus: "VERIFIED" };
  lifecycle.setLifecycleStatus(revoked, "REVOKED");
  assert.throws(() => lifecycle.setLifecycleStatus(revoked, "ISSUED"), { code: "CERTIFICATE_TRANSITION_INVALID" });
});

test("certificate approval and rejection use compare-and-set lifecycle transitions", async () => {
  const originalFindOne = Certificate.findOne;
  const originalFindOneAndUpdate = Certificate.findOneAndUpdate;
  const pendingCertificate = {
    _id: "certificate-record-id",
    certificateId: "BCERT-APPROVAL-1",
    lifecycleStatus: "PENDING_APPROVAL",
    status: "PENDING",
    verificationStatus: "PENDING",
    requestedBy: "requester-id",
  };
  const makeQuery = () => ({
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(pendingCertificate).then(resolve, reject); },
  });
  const makeResponse = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });

  try {
    Certificate.findOne = () => makeQuery();
    let capturedFilter;
    let capturedUpdate;
    Certificate.findOneAndUpdate = async (filter, update) => {
      capturedFilter = filter;
      capturedUpdate = update;
      return null;
    };
    const conflictedApproval = makeResponse();
    await certificateController.approveCertificate({
      params: { id: pendingCertificate.certificateId },
      user: { _id: "reviewer-id", role: "admin" },
    }, conflictedApproval, (error) => { throw error; });
    assert.equal(capturedFilter.lifecycleStatus, "PENDING_APPROVAL");
    assert.deepEqual(capturedFilter.requestedBy, { $exists: true, $nin: [null, "reviewer-id"] });
    assert.equal(capturedUpdate.$set.lifecycleStatus, "APPROVED");
    assert.equal(conflictedApproval.statusCode, 409, "a concurrent reviewer cannot overwrite an existing decision");

    Certificate.findOneAndUpdate = async (filter, update) => {
      capturedFilter = filter;
      capturedUpdate = update;
      return { ...pendingCertificate, ...update.$set };
    };
    const rejected = makeResponse();
    await certificateController.rejectCertificate({
      params: { id: pendingCertificate.certificateId },
      body: { reason: "Incorrect course record" },
      user: { _id: "reviewer-id", role: "admin" },
    }, rejected, (error) => { throw error; });
    assert.equal(capturedFilter.lifecycleStatus, "PENDING_APPROVAL");
    assert.deepEqual(capturedFilter.requestedBy, { $exists: true, $nin: [null, "reviewer-id"] });
    assert.equal(capturedUpdate.$set.lifecycleStatus, "REJECTED");
    assert.equal(capturedUpdate.$set.rejectedBy, "reviewer-id");
    assert.equal(rejected.body.data.lifecycleStatus, "REJECTED");
  } finally {
    Certificate.findOne = originalFindOne;
    Certificate.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("certificate requesters cannot approve or reject their own pending requests", async () => {
  const originalFindOne = Certificate.findOne;
  const originalFindOneAndUpdate = Certificate.findOneAndUpdate;
  const requesterId = "requester-id";
  const pendingCertificate = {
    _id: "self-review-certificate-id",
    certificateId: "BCERT-SELF-REVIEW-1",
    lifecycleStatus: "PENDING_APPROVAL",
    status: "PENDING",
    verificationStatus: "PENDING",
    requestedBy: requesterId,
  };
  const makeQuery = () => ({
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(pendingCertificate).then(resolve, reject); },
  });
  const makeResponse = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  let writes = 0;

  try {
    Certificate.findOne = () => makeQuery();
    Certificate.findOneAndUpdate = async () => { writes += 1; return pendingCertificate; };

    const approval = makeResponse();
    await certificateController.approveCertificate({
      params: { id: pendingCertificate.certificateId },
      user: { _id: requesterId, role: "admin" },
    }, approval, (error) => { throw error; });
    assert.equal(approval.statusCode, 403);
    assert.match(approval.body.message, /cannot review their own certificate/i);

    const rejection = makeResponse();
    await certificateController.rejectCertificate({
      params: { id: pendingCertificate.certificateId },
      body: { reason: "Self-review regression fixture" },
      user: { _id: requesterId, role: "admin" },
    }, rejection, (error) => { throw error; });
    assert.equal(rejection.statusCode, 403);
    assert.equal(writes, 0, "self-review denials must happen before a lifecycle write");

    pendingCertificate.requestedBy = null;
    const legacyApproval = makeResponse();
    await certificateController.approveCertificate({
      params: { id: pendingCertificate.certificateId },
      user: { _id: "different-reviewer-id", role: "admin" },
    }, legacyApproval, (error) => { throw error; });
    assert.equal(legacyApproval.statusCode, 409);
    assert.match(legacyApproval.body.message, /requester identity is missing/i);
    assert.equal(writes, 0, "unattributed legacy requests must fail closed");

    const legacyRejection = makeResponse();
    await certificateController.rejectCertificate({
      params: { id: pendingCertificate.certificateId },
      body: { reason: "Legacy request has no requester" },
      user: { _id: "different-reviewer-id", role: "admin" },
    }, legacyRejection, (error) => { throw error; });
    assert.equal(legacyRejection.statusCode, 409);
    assert.match(legacyRejection.body.message, /requester identity is missing/i);
    assert.equal(writes, 0);
  } finally {
    Certificate.findOne = originalFindOne;
    Certificate.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("college administrator cannot prepare a certificate for another college", async () => {
  const originalCertificateFindOne = Certificate.findOne;
  const originalStudentFindById = Student.findById;
  const originalCourseFindById = Course.findById;
  const originalCollegeFindById = College.findById;
  const collegeA = "111111111111111111111111";
  const collegeB = "222222222222222222222222";
  const studentId = "333333333333333333333333";
  const courseId = "444444444444444444444444";
  const departmentId = "555555555555555555555555";
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  try {
    Certificate.findOne = async () => null;
    Student.findById = async () => ({
      _id: studentId,
      name: "Test Student",
      registerNumber: "REG-1",
      college: collegeB,
      departmentRef: departmentId,
      courseRef: courseId,
    });
    Course.findById = async () => ({
      _id: courseId,
      courseId: "COURSE-1",
      courseName: "Computer Science",
      college: collegeB,
      department: departmentId,
      status: "ACTIVE",
    });
    College.findById = () => ({ select: async () => ({ collegeName: "Other College" }) });

    await certificateController.prepareIssuance({
      body: {
        studentId,
        courseId,
        certificateId: "BCERT-CROSS-COLLEGE-1",
        grade: "A",
        completionDate: "2026-05-20",
      },
      user: { _id: "college-admin-id", role: "college_admin", collegeRef: collegeA },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 403);
    assert.equal(response.body.success, false);
  } finally {
    Certificate.findOne = originalCertificateFindOne;
    Student.findById = originalStudentFindById;
    Course.findById = originalCourseFindById;
    College.findById = originalCollegeFindById;
  }
});

test("department administrators and staff cannot prepare certificates outside their assigned department", async () => {
  const originalCertificateFindOne = Certificate.findOne;
  const originalStudentFindById = Student.findById;
  const originalCourseFindById = Course.findById;
  const originalCollegeFindById = College.findById;
  const assignedDepartmentId = "555555555555555555555555";
  const otherDepartmentId = "666666666666666666666666";
  const collegeId = "111111111111111111111111";
  const studentId = "333333333333333333333333";
  const courseId = "444444444444444444444444";
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  try {
    Certificate.findOne = async () => null;
    Student.findById = async () => ({
      _id: studentId,
      name: "Test Student",
      registerNumber: "REG-1",
      college: collegeId,
      departmentRef: otherDepartmentId,
      courseRef: courseId,
    });
    Course.findById = async () => ({
      _id: courseId,
      courseId: "COURSE-1",
      courseName: "Computer Science",
      college: collegeId,
      department: otherDepartmentId,
      status: "ACTIVE",
    });
    College.findById = () => ({ select: async () => ({ collegeName: "Test College" }) });

    await certificateController.prepareIssuance({
      body: { studentId, courseId, certificateId: "BCERT-CROSS-DEPARTMENT-1", grade: "A", completionDate: "2026-05-20" },
      user: { _id: "department-user-id", role: "department_staff", departmentRef: assignedDepartmentId },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 403);
    assert.equal(response.body.success, false);
    assert.match(response.body.message, /assigned department/i);
  } finally {
    Certificate.findOne = originalCertificateFindOne;
    Student.findById = originalStudentFindById;
    Course.findById = originalCourseFindById;
    College.findById = originalCollegeFindById;
  }
});

test("certificate issuance rejects an already issued record before another chain operation", async () => {
  const originalFindOne = Certificate.findOne;
  let queryCalls = 0;
  const issuedCertificate = {
    _id: "certificate-record-id",
    certificateId: "BCERT-ALREADY-ISSUED-1",
    lifecycleStatus: "ISSUED",
    status: "VERIFIED",
    verificationStatus: "VERIFIED",
  };
  const query = {
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(issuedCertificate).then(resolve, reject); },
  };
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  try {
    Certificate.findOne = () => { queryCalls++; return query; };
    await certificateController.confirmIssuance({
      body: { certificateId: issuedCertificate.certificateId },
      user: { role: "admin" },
    }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /already issued/i);
    assert.equal(queryCalls, 1);
  } finally {
    Certificate.findOne = originalFindOne;
  }
});

test("rejected certificates cannot enter the blockchain issuance path", async () => {
  const originalFindOne = Certificate.findOne;
  const originalFindOneAndUpdate = Certificate.findOneAndUpdate;
  let lockAttempts = 0;
  const rejectedCertificate = {
    _id: "certificate-record-id",
    certificateId: "BCERT-REJECTED-1",
    lifecycleStatus: "REJECTED",
    status: "PENDING",
    verificationStatus: "INVALID",
  };
  const query = {
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(rejectedCertificate).then(resolve, reject); },
  };
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  try {
    Certificate.findOne = () => query;
    Certificate.findOneAndUpdate = async () => { lockAttempts++; return null; };
    await certificateController.confirmIssuance({
      body: { certificateId: rejectedCertificate.certificateId },
      user: { role: "admin" },
    }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /approved before issuance/i);
    assert.equal(lockAttempts, 0);
  } finally {
    Certificate.findOne = originalFindOne;
    Certificate.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("superseding an issued certificate preserves a forward history link and is compare-and-set", async () => {
  const originalFindOne = Certificate.findOne;
  const originalFindOneAndUpdate = Certificate.findOneAndUpdate;
  const originalSupersedeOnChain = blockchain.supersedeCertificateOnChain;
  const transactionHash = `0x${"ab".repeat(32)}`;
  const oldCertificate = {
    _id: "old-certificate-id",
    certificateId: "BCERT-OLD-1",
    lifecycleStatus: "ISSUED",
    status: "VERIFIED",
    verificationStatus: "VERIFIED",
    student: { _id: "student-record-id" },
    course: { _id: "course-record-id" },
  };
  const replacement = {
    _id: "replacement-certificate-id",
    certificateId: "BCERT-NEW-1",
    lifecycleStatus: "ISSUED",
    status: "VERIFIED",
    student: { _id: "student-record-id" },
    course: { _id: "course-record-id" },
  };
  let findCalls = 0;
  let updateFilter;
  let updateDocument;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  try {
    blockchain.supersedeCertificateOnChain = async (certificateId, replacementCertificateId) => {
      assert.equal(certificateId, oldCertificate.certificateId);
      assert.equal(replacementCertificateId, replacement.certificateId);
      return { success: true, transactionHash, blockNumber: 9 };
    };
    Certificate.findOne = () => {
      const document = findCalls++ === 0 ? oldCertificate : replacement;
      return {
        populate() { return this; },
        then(resolve, reject) { return Promise.resolve(document).then(resolve, reject); },
      };
    };
    Certificate.findOneAndUpdate = async (filter, update) => {
      updateFilter = filter;
      updateDocument = update;
      return { ...oldCertificate, ...update.$set };
    };
    await certificateController.supersedeCertificate({
      params: { id: oldCertificate.certificateId },
      body: { replacementCertificateId: replacement.certificateId },
      user: { role: "admin" },
    }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.data.lifecycleStatus, "SUPERSEDED");
    assert.equal(response.body.data.supersededByCertificateId, replacement.certificateId);
    assert.equal(updateFilter.lifecycleStatus, "ISSUED");
    assert.equal(updateFilter.status, "VERIFIED");
    assert.equal(updateDocument.$set.verificationStatus, "INVALID");
    assert.equal(updateDocument.$set.supersededByCertificateId, replacement.certificateId);
    assert.equal(updateDocument.$set.supersessionTransactionHash, transactionHash);
    assert.equal(updateDocument.$set.supersessionStatus, "CONFIRMED");
  } finally {
    Certificate.findOne = originalFindOne;
    Certificate.findOneAndUpdate = originalFindOneAndUpdate;
    blockchain.supersedeCertificateOnChain = originalSupersedeOnChain;
  }
});

test("a replacement certificate must match the original student and course", async () => {
  const originalFindOne = Certificate.findOne;
  const originalFindOneAndUpdate = Certificate.findOneAndUpdate;
  const certs = [
    { _id: "old", certificateId: "BCERT-OLD-2", lifecycleStatus: "ISSUED", status: "VERIFIED", student: "student-1", course: "course-1" },
    { _id: "new", certificateId: "BCERT-NEW-2", lifecycleStatus: "ISSUED", status: "VERIFIED", student: "student-1", course: "course-2" },
  ];
  let findCalls = 0;
  let updateCalls = 0;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  try {
    Certificate.findOne = () => {
      const document = certs[findCalls++];
      return { populate() { return this; }, then(resolve, reject) { return Promise.resolve(document).then(resolve, reject); } };
    };
    Certificate.findOneAndUpdate = async () => { updateCalls++; return null; };
    await certificateController.supersedeCertificate({
      params: { id: "BCERT-OLD-2" },
      body: { replacementCertificateId: "BCERT-NEW-2" },
      user: { role: "admin" },
    }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 409);
    assert.equal(updateCalls, 0);
  } finally {
    Certificate.findOne = originalFindOne;
    Certificate.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("department team lookup hides users assigned to another department", async () => {
  const originalDepartmentFindById = Department.findById;
  const originalUserFind = User.find;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let userQueries = 0;

  try {
    Department.findById = () => ({ select: async () => ({
      _id: "666666666666666666666666",
      college: "111111111111111111111111",
      departmentId: "DEP-OTHER",
      departmentName: "Other Department",
    }) });
    User.find = () => { userQueries++; return []; };
    await require("../controllers/departmentController").getDepartmentUsers({
      params: { departmentId: "666666666666666666666666" },
      user: { role: "department_admin", departmentRef: "555555555555555555555555" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 404);
    assert.equal(userQueries, 0);
  } finally {
    Department.findById = originalDepartmentFindById;
    User.find = originalUserFind;
  }
});

test("certificate issuance rejects changed canonical data before setting a blockchain lock", async () => {
  const originalFindOne = Certificate.findOne;
  const originalFindOneAndUpdate = Certificate.findOneAndUpdate;
  let lockAttempts = 0;
  const approvedCertificate = {
    _id: "certificate-record-id",
    certificateId: "BCERT-INTEGRITY-1",
    lifecycleStatus: "APPROVED",
    status: "PENDING",
    verificationStatus: "PENDING",
    certificateHash: `0x${"00".repeat(32)}`,
    grade: "A",
    completionDate: "2026-05-20",
    institutionId: "Test College",
    student: { registerNumber: "REG-1" },
    course: { courseId: "COURSE-1" },
    pdfUrl: "/private-uploads/cert_BCERT-INTEGRITY-1.pdf",
    pdfSha256: "00".repeat(32),
  };
  const query = {
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(approvedCertificate).then(resolve, reject); },
  };
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  try {
    Certificate.findOne = () => query;
    Certificate.findOneAndUpdate = async () => { lockAttempts++; return null; };
    await certificateController.confirmIssuance({
      body: { certificateId: approvedCertificate.certificateId },
      user: { role: "admin" },
    }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /integrity check/i);
    assert.equal(lockAttempts, 0);
  } finally {
    Certificate.findOne = originalFindOne;
    Certificate.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("public PDF verification is denied before database access without an authenticated owner", async () => {
  const originalFindOne = Certificate.findOne;
  let databaseCalls = 0;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  try {
    Certificate.findOne = async () => { databaseCalls++; return ({
      certificateId: "BCERT-PENDING-1",
      status: "PENDING",
      lifecycleStatus: "PENDING_APPROVAL",
      verificationStatus: "PENDING",
    }); };
    await certificateController.downloadPublicCertificatePdf(
      { params: { certificateId: "BCERT-PENDING-1" } },
      response,
      (error) => { throw error; }
    );
    assert.equal(response.statusCode, 404);
    assert.equal(response.body.success, false);
    assert.match(response.body.message, /not found/i);
    assert.equal(databaseCalls, 0);
  } finally {
    Certificate.findOne = originalFindOne;
  }
});

test("student certificate PDF access denies pending lifecycle states", async () => {
  const originalFindOne = Certificate.findOne;
  const studentId = "123456789012345678901234";
  const pendingCertificate = {
    _id: "certificate-record-id",
    certificateId: "BCERT-PENDING-2",
    lifecycleStatus: "PENDING_APPROVAL",
    status: "PENDING",
    verificationStatus: "PENDING",
  };
  const query = {
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(pendingCertificate).then(resolve, reject); },
  };
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  try {
    Certificate.findOne = () => query;
    await certificateController.downloadCertificatePdf(
      { params: { id: "BCERT-PENDING-2" }, user: { role: "student", studentRef: studentId } },
      response,
      (error) => { throw error; }
    );
    assert.equal(response.statusCode, 404);
    assert.equal(response.body.success, false);
  } finally {
    Certificate.findOne = originalFindOne;
  }
});

test("private issued certificate PDF fails closed when chain revocation cannot be checked", async () => {
  const originalFindOne = Certificate.findOne;
  const issuedCertificate = {
    _id: "certificate-record-id",
    certificateId: "BCERT-ISSUED-1",
    lifecycleStatus: "ISSUED",
    status: "VERIFIED",
    verificationStatus: "VERIFIED",
    certificateHash: `0x${"12".repeat(32)}`,
    transactionHash: `0x${"34".repeat(32)}`,
    blockNumber: 7,
    pdfUrl: "/private-uploads/cert_BCERT-ISSUED-1.pdf",
    pdfSha256: "ab".repeat(32),
  };
  const query = {
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(issuedCertificate).then(resolve, reject); },
  };
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  try {
    Certificate.findOne = () => query;
    await withEnvironment({ CHAIN_ID: undefined, POLYGON_RPC_URL: undefined }, async () => {
      await certificateController.downloadCertificatePdf(
        { params: { id: "BCERT-ISSUED-1" }, user: { role: "admin" } },
        response,
        (error) => { throw error; }
      );
    });
    assert.equal(response.statusCode, 503);
    assert.match(response.body.message, /blockchain verification is pending/i);
  } finally {
    Certificate.findOne = originalFindOne;
  }
});

test("private IPFS download applies student ownership scope before looking up bytes", async () => {
  const originalDocumentFindOne = Document.findOne;
  const originalFetch = globalThis.fetch;
  const studentId = "abcdefabcdefabcdefabcdef";
  let scopedQuery;
  let fetchCalls = 0;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return this; },
  };

  try {
    Document.findOne = async (query) => {
      scopedQuery = query;
      return null;
    };
    globalThis.fetch = async () => { fetchCalls++; throw new Error("unexpected private document fetch"); };
    await documentController.serveIpfsFile({
      params: { cid: createCidV1() },
      user: { role: "student", studentRef: studentId },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 404);
    assert.match(JSON.stringify(scopedQuery), new RegExp(studentId));
    assert.equal(fetchCalls, 0);
  } finally {
    Document.findOne = originalDocumentFindOne;
    globalThis.fetch = originalFetch;
  }
});

test("malformed IPFS identifiers are rejected before a document query", async () => {
  const originalDocumentFindOne = Document.findOne;
  let queryCount = 0;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return this; },
  };
  try {
    Document.findOne = async () => { queryCount++; return null; };
    await documentController.serveIpfsFile({
      params: { cid: "../../not-a-cid" },
      user: { role: "admin" },
    }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 404);
    assert.equal(queryCount, 0);
  } finally {
    Document.findOne = originalDocumentFindOne;
  }
});

test("private IPFS retrieval enforces the response size limit while streaming", async () => {
  let cancelled = false;
  const oversizedResponse = {
    headers: { get: () => "" },
    body: {
      getReader() {
        let sent = false;
        return {
          async read() {
            if (sent) return { done: true };
            sent = true;
            return { done: false, value: new Uint8Array([1, 2, 3, 4]) };
          },
          async cancel() { cancelled = true; },
          releaseLock() {},
        };
      },
    },
  };
  await assert.rejects(
    documentController.readIpfsResponseBodyLimited(oversizedResponse, 3),
    { code: "IPFS_RESPONSE_TOO_LARGE" }
  );
  assert.equal(cancelled, true);

  const validResponse = {
    headers: { get: () => "2" },
    body: {
      getReader() {
        let sent = false;
        return {
          async read() {
            if (sent) return { done: true };
            sent = true;
            return { done: false, value: new Uint8Array([7, 8]) };
          },
          releaseLock() {},
        };
      },
    },
  };
  assert.deepEqual(await documentController.readIpfsResponseBodyLimited(validResponse, 3), Buffer.from([7, 8]));

  let unboundedRead = false;
  await assert.rejects(
    documentController.readIpfsResponseBodyLimited({
      headers: { get: () => "" },
      arrayBuffer: async () => { unboundedRead = true; return new Uint8Array([1]); },
    }, 3),
    { code: "IPFS_RESPONSE_STREAM_UNAVAILABLE" }
  );
  assert.equal(unboundedRead, false, "a non-streaming response must not be buffered without a bound");
});

test("private IPFS provider failures and timeouts return generic unavailable responses", async () => {
  const originalDocumentFindOne = Document.findOne;
  const originalFetch = globalThis.fetch;
  const cid = createCidV1();
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return this; },
  };
  try {
    Document.findOne = async () => ({
      ipfsCid: cid,
      status: "ACTIVE",
      certificateId: "",
      encryptionAlgorithm: "aes-256-gcm",
      encryptionIv: "AAAAAAAAAAAAAAAA",
      encryptionAuthTag: "AAAAAAAAAAAAAAAAAAAAAA",
      localFilePath: "",
    });
    await withEnvironment({ PINATA_GATEWAY: undefined }, async () => {
      for (const providerFailure of [
        async () => ({ ok: false, status: 502 }),
        async () => { throw new Error("private provider credential detail"); },
      ]) {
        globalThis.fetch = providerFailure;
        response.statusCode = 200;
        response.body = undefined;
        await documentController.serveIpfsFile({ params: { cid }, user: { role: "admin" } }, response, (error) => { throw error; });
        assert.equal(response.statusCode, 503);
        assert.doesNotMatch(String(response.body), /private provider credential detail/);
      }
    });
  } finally {
    Document.findOne = originalDocumentFindOne;
    globalThis.fetch = originalFetch;
  }
});

test("public verification exposes only the supported status vocabulary", () => {
  const supported = new Set(["VERIFIED", "INVALID", "REVOKED", "SUPERSEDED", "PENDING", "BLOCKCHAIN_UNAVAILABLE"]);
  for (const status of ["VERIFIED", "REVOKED", "BLOCKCHAIN_UNAVAILABLE", "PENDING_BATCH_ANCHOR", "PENDING_APPROVAL", "INVALID_PROOF", "SUPERSEDED", "NOT_FOUND"]) {
    assert.equal(supported.has(verificationController.normalizePublicVerificationStatus(status)), true);
  }
  assert.equal(verificationController.normalizePublicVerificationStatus("PENDING_BATCH_ANCHOR"), "PENDING");
  assert.equal(verificationController.normalizePublicVerificationStatus("INVALID_PROOF"), "INVALID");
});

test("public supersession verification reports the replacement without exposing private document data", async () => {
  const originalCertificateFindOne = Certificate.findOne;
  const originalLogCreate = VerificationLog.create;
  const supersededCertificate = {
    certificateId: "BCERT-OLD-1",
    lifecycleStatus: "SUPERSEDED",
    status: "SUPERSEDED",
    verificationStatus: "INVALID",
    supersededByCertificateId: "BCERT-NEW-1",
    institutionId: "Test College",
    pdfUrl: "/private-uploads/cert_BCERT-OLD-1.pdf",
  };
  const query = {
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(supersededCertificate).then(resolve, reject); },
  };
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  try {
    Certificate.findOne = () => query;
    VerificationLog.create = async () => ({});
    await verificationController.verifyByCertificateId(
      { params: { certificateId: supersededCertificate.certificateId } },
      response,
      (error) => { throw error; }
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.status, "SUPERSEDED");
    assert.equal(response.body.isVerified, false);
    assert.equal(response.body.data.supersededByCertificateId, "BCERT-NEW-1");
    assert.equal(Object.hasOwn(response.body.data, "pdfUrl"), false);
    assert.equal(Object.hasOwn(response.body.data, "student"), false);
    assert.equal(Object.hasOwn(response.body.data, "institution"), false);
  } finally {
    Certificate.findOne = originalCertificateFindOne;
    VerificationLog.create = originalLogCreate;
  }
});

test("public PDF verification rejects non-PDF uploads before database lookup", async () => {
  const originalCertificateFindOne = Certificate.findOne;
  let databaseCalls = 0;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  try {
    Certificate.findOne = () => { databaseCalls++; throw new Error("database lookup must not run"); };
    await verificationController.verifyByUploadedPdf({
      body: {},
      file: { buffer: Buffer.from("not a PDF"), mimetype: "application/pdf" },
    }, response, (error) => { throw error; });
    assert.equal(response.statusCode, 400);
    assert.equal(response.body.status, "INVALID");
    assert.equal(databaseCalls, 0);
  } finally {
    Certificate.findOne = originalCertificateFindOne;
  }
});

test("anonymous public verification routes do not expose a certificate PDF endpoint", () => {
  const verifyRoutes = require("../routes/verifyRoutes");
  const registeredPaths = verifyRoutes.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);
  assert.equal(registeredPaths.includes("/:certificateId/pdf"), false);
  assert.equal(registeredPaths.includes("/:certificateId"), true);
});

test("IPFS CIDs are validated and encrypted document bytes round trip with AES-GCM", () => {
  const cid = createCidV1();
  assert.equal(ipfs.isValidIpfsCid(cid), true);
  assert.equal(ipfs.isValidIpfsCid("fake-cid-123"), false);
  assert.equal(ipfs.isValidIpfsCid("Qm" + "1".repeat(44)), false);

  withEnvironment({ IPFS_ENCRYPTION_KEY: "ab".repeat(32) }, () => {
    const original = Buffer.from("private academic document bytes");
    const encrypted = ipfs.encryptIpfsPayload(original);
    assert.notDeepEqual(encrypted.content, original);
    assert.equal(ipfs.decryptIpfsPayload(encrypted.content, encrypted).equals(original), true);
    const corrupted = Buffer.from(encrypted.content);
    corrupted[0] ^= 0xff;
    assert.throws(() => ipfs.decryptIpfsPayload(corrupted, encrypted), { code: "IPFS_DECRYPTION_FAILED" });
  });
});

test("missing Pinata configuration fails without a fabricated CID or network call", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  try {
    await withEnvironment({
      IPFS_ENCRYPTION_KEY: "cd".repeat(32),
      IPFS_JWT: undefined,
      PINATA_JWT: undefined,
      PINATA_API_KEY: undefined,
      PINATA_SECRET_KEY: undefined,
    }, async () => {
      globalThis.fetch = async () => { fetchCalls++; throw new Error("unexpected network request"); };
      await assert.rejects(ipfs.uploadToIPFS(Buffer.from("%PDF-test"), "document.pdf", "application/pdf"), {
        code: "IPFS_PROVIDER_NOT_CONFIGURED",
      });
      assert.equal(fetchCalls, 0);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("malformed Pinata credentials fail locally before network access", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  try {
    await withEnvironment({
      IPFS_ENCRYPTION_KEY: "bc".repeat(32),
      IPFS_JWT: "not-a-jwt",
      PINATA_JWT: undefined,
      PINATA_API_KEY: undefined,
      PINATA_SECRET_KEY: undefined,
    }, async () => {
      globalThis.fetch = async () => { fetchCalls++; throw new Error("unexpected network request"); };
      await assert.rejects(ipfs.uploadToIPFS(Buffer.from("payload"), "document.pdf", "application/pdf"), {
        code: "IPFS_PROVIDER_CONFIG_INVALID",
      });
      assert.equal(fetchCalls, 0);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Pinata upload timeout, rejection, and malformed provider CIDs fail closed", async () => {
  const originalFetch = globalThis.fetch;
  try {
    await withEnvironment({
      IPFS_ENCRYPTION_KEY: "34".repeat(32),
      IPFS_JWT: "mock.header.signature",
      PINATA_JWT: undefined,
      PINATA_API_KEY: undefined,
      PINATA_SECRET_KEY: undefined,
    }, async () => {
      globalThis.fetch = async () => { throw new Error("simulated timeout"); };
      await assert.rejects(
        ipfs.uploadToIPFS(Buffer.from("private bytes"), "private.pdf", "application/pdf"),
        { code: "IPFS_PROVIDER_UNAVAILABLE" }
      );

      globalThis.fetch = async () => ({ ok: false, status: 503 });
      await assert.rejects(
        ipfs.uploadToIPFS(Buffer.from("private bytes"), "private.pdf", "application/pdf"),
        { code: "IPFS_PROVIDER_REJECTED" }
      );

      globalThis.fetch = async () => ({ ok: true, json: async () => ({ IpfsHash: "synthetic-cid" }) });
      await assert.rejects(
        ipfs.uploadToIPFS(Buffer.from("private bytes"), "private.pdf", "application/pdf"),
        { code: "IPFS_CID_INVALID" }
      );
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("mocked successful Pinata response returns its actual validated CID and encrypted payload", async () => {
  const originalFetch = globalThis.fetch;
  const originalMkdirSync = fs.mkdirSync;
  const originalWriteFileSync = fs.writeFileSync;
  const cid = createCidV1();
  let uploadedBytes;
  try {
    await withEnvironment({
      IPFS_ENCRYPTION_KEY: "ef".repeat(32),
      IPFS_JWT: "mock.header.signature",
      PINATA_JWT: undefined,
      PINATA_API_KEY: undefined,
      PINATA_SECRET_KEY: undefined,
    }, async () => {
      globalThis.fetch = async (_url, options) => {
        const file = options.body.get("file");
        assert.equal(file.type, "application/octet-stream");
        uploadedBytes = Buffer.from(await file.arrayBuffer());
        return { ok: true, json: async () => ({ IpfsHash: cid }) };
      };
      // The provider response is mocked; keep this test from creating workspace files.
      fs.mkdirSync = () => {};
      fs.writeFileSync = () => {};
      const original = Buffer.from("%PDF-private-document");
      const result = await ipfs.uploadToIPFS(original, "private.pdf", "application/pdf");
      assert.equal(result.cid, cid);
      assert.equal(result.gatewayUrl, `/api/documents/ipfs/${cid}`);
      assert.notDeepEqual(uploadedBytes, original);
    });
  } finally {
    globalThis.fetch = originalFetch;
    fs.mkdirSync = originalMkdirSync;
    fs.writeFileSync = originalWriteFileSync;
  }
});

test("orphaned Pinata uploads are removed only through the provider with a validated CID", async () => {
  const originalFetch = globalThis.fetch;
  const cid = createCidV1();
  const calls = [];
  try {
    await withEnvironment({
      IPFS_JWT: "mock.header.signature",
      PINATA_JWT: undefined,
      PINATA_API_KEY: undefined,
      PINATA_SECRET_KEY: undefined,
    }, async () => {
      globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        return { ok: true, status: 200 };
      };
      const result = await ipfs.unpinFromIPFS(cid);
      assert.equal(result.success, true);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, `https://api.pinata.cloud/pinning/unpin/${cid}`);
      assert.equal(calls[0].options.method, "DELETE");
      assert.equal(calls[0].options.headers.Authorization, "Bearer mock.header.signature");

      await assert.rejects(ipfs.unpinFromIPFS("fabricated-cid"), { code: "IPFS_CID_INVALID" });
      assert.equal(calls.length, 1, "invalid identifiers must not reach Pinata");
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Pinata cleanup provider failures do not expose response details", async () => {
  const originalFetch = globalThis.fetch;
  try {
    await withEnvironment({
      IPFS_JWT: "mock.header.signature",
      PINATA_JWT: undefined,
      PINATA_API_KEY: undefined,
      PINATA_SECRET_KEY: undefined,
    }, async () => {
      globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => "secret provider response" });
      await assert.rejects(ipfs.unpinFromIPFS(createCidV1()), { code: "IPFS_PROVIDER_REJECTED" });
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("database registration failure removes the newly pinned document", async () => {
  const originalFetch = globalThis.fetch;
  const originalMkdirSync = fs.mkdirSync;
  const originalWriteFileSync = fs.writeFileSync;
  const originalStudentFindOne = Student.findOne;
  const originalDocumentFindOne = Document.findOne;
  const originalDocumentCount = Document.countDocuments;
  const originalDocumentCreate = Document.create;
  const cid = createCidV1();
  const calls = [];
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  try {
    await withEnvironment({
      IPFS_ENCRYPTION_KEY: "12".repeat(32),
      IPFS_JWT: "mock.header.signature",
      PINATA_JWT: undefined,
      PINATA_API_KEY: undefined,
      PINATA_SECRET_KEY: undefined,
    }, async () => {
      globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        if (options.method === "DELETE") return { ok: true, status: 200 };
        return { ok: true, json: async () => ({ IpfsHash: cid }) };
      };
      fs.mkdirSync = () => {};
      fs.writeFileSync = () => {};
      Student.findOne = async () => ({
        _id: "synthetic-student-id",
        studentId: "STU-1",
        college: "synthetic-college-id",
        departmentRef: null,
        courseRef: null,
        batchRef: null,
        save: async () => {},
      });
      Document.findOne = () => ({ select: async () => null });
      Document.countDocuments = async () => 0;
      Document.create = async () => { throw new Error("simulated database write failure"); };

      await documentController.uploadDocument({
        body: { studentId: "synthetic-student-id", documentType: "Transcript" },
        user: { _id: "synthetic-admin-id", name: "Admin", role: "admin" },
        file: {
          buffer: Buffer.from("%PDF-1.4 mocked private record"),
          originalname: "record.pdf",
          mimetype: "application/pdf",
          size: 30,
        },
      }, response, (error) => { throw error; });

      assert.equal(response.statusCode, 500);
      assert.equal(response.body.success, false);
      assert.equal(calls.length, 2);
      assert.equal(calls[0].options.method, "POST");
      assert.equal(calls[1].options.method, "DELETE");
      assert.equal(calls[1].url, `https://api.pinata.cloud/pinning/unpin/${cid}`);
    });
  } finally {
    globalThis.fetch = originalFetch;
    fs.mkdirSync = originalMkdirSync;
    fs.writeFileSync = originalWriteFileSync;
    Student.findOne = originalStudentFindOne;
    Document.findOne = originalDocumentFindOne;
    Document.countDocuments = originalDocumentCount;
    Document.create = originalDocumentCreate;
  }
});

test("administrative audit events capture safe context without request secrets", async () => {
  const originalCreate = VerificationLog.create;
  let savedEvent;
  let writeOptions;
  try {
    VerificationLog.create = async (events, options) => { [savedEvent] = events; writeOptions = options; return events; };
    await audit.recordAdministrativeAudit({
      req: {
        method: "POST",
        path: "/api/certificates/prepare",
        route: { path: "/prepare" },
        baseUrl: "/api/certificates",
        params: {},
        body: { password: "never-log-this", otp: "never-log-this-either" },
        ip: "192.0.2.1",
        auditAction: "CERTIFICATE_PREPARE",
        auditResourceType: "certificate",
        auditResourceId: "BCERT-TEST-1",
        user: { _id: "actor-id", role: "college_admin", collegeRef: "college-id", departmentRef: "department-id" },
      },
      statusCode: 201,
    });
    assert.equal(savedEvent.eventType, "ADMINISTRATIVE");
    assert.equal(savedEvent.phase, "OUTCOME");
    assert.equal(savedEvent.actorRole, "college_admin");
    assert.equal(savedEvent.action, "CERTIFICATE_PREPARE");
    assert.equal(savedEvent.resourceId, "BCERT-TEST-1");
    assert.equal(savedEvent.outcome, "SUCCESS");
    assert.deepEqual(writeOptions, { w: "majority", j: true, wtimeout: 5000 });
    assert.equal(Object.hasOwn(savedEvent, "body"), false);
    assert.equal(Object.hasOwn(savedEvent, "ipAddress"), false);
    assert.doesNotMatch(JSON.stringify(savedEvent), /never-log-this/);
  } finally {
    VerificationLog.create = originalCreate;
  }
});

test("administrative audit intent is durable before the handler and outcome before its response", async () => {
  const originalCreate = VerificationLog.create;
  const savedEvents = [];
  const writeOptions = [];
  let responsePromise;
  const response = {
    statusCode: 200,
    headersSent: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; this.headersSent = true; return this; },
  };

  try {
    VerificationLog.create = async (events, options) => {
      await new Promise((resolve) => setImmediate(resolve));
      savedEvents.push(...events);
      writeOptions.push(options);
      return events;
    };

    const req = {
      method: "POST",
      path: "/",
      route: { path: "/" },
      baseUrl: "/api/students",
      params: { id: "synthetic-student-id" },
      body: { password: "never-log-this" },
      ip: "192.0.2.2",
      auditResourceType: "student",
      user: { _id: "actor-id", role: "college_admin", collegeRef: "college-id" },
    };

    let handlerReached = false;
    assert.equal(await audit.beginAdministrativeAudit(req, response), true);
    assert.equal(await audit.beginAdministrativeAudit(req, response), true, "the same request reuses its single durable intent");
    handlerReached = true;
    req.auditAction = "STUDENT_CREATE";
    req.auditResourceId = "synthetic-student-id";
    responsePromise = response.status(201).json({ success: true });

    assert.equal(handlerReached, true);
    assert.equal(savedEvents.length, 1);
    assert.equal(savedEvents[0].phase, "INTENT");
    assert.equal(savedEvents[0].correlationId, req.administrativeAudit.correlationId);
    assert.equal(response.body, undefined, "JSON success must wait until the audit write completes");
    await responsePromise;
    assert.equal(response.statusCode, 201);
    assert.deepEqual(response.body, { success: true });
    assert.equal(savedEvents.length, 2);
    assert.equal(savedEvents[1].phase, "OUTCOME");
    assert.equal(savedEvents[1].correlationId, savedEvents[0].correlationId);
    assert.equal(savedEvents[1].action, "POST /api/students/");
    assert.equal(savedEvents[1].resourceId, "synthetic-student-id");
    assert.equal(savedEvents[1].outcome, "SUCCESS");
    assert.equal(writeOptions.every((options) => options.j === true && options.wtimeout === 5000), true);
    assert.doesNotMatch(JSON.stringify(savedEvents), /never-log-this/);
  } finally {
    VerificationLog.create = originalCreate;
  }
});

test("administrative mutation is blocked when its audit intent cannot be stored", async () => {
  const originalCreate = VerificationLog.create;
  const originalConsoleError = console.error;
  let nextCalled = false;
  const response = {
    statusCode: 200,
    headersSent: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; this.headersSent = true; return this; },
  };

  try {
    VerificationLog.create = async () => { throw new Error("private database detail"); };
    console.error = () => {};
    await roleMiddleware.authorize("admin")({
      method: "PATCH",
      path: "/",
      route: { path: "/" },
      baseUrl: "/api/settings",
      params: {},
      auditAction: "PLATFORM_SETTINGS_UPDATE",
      user: { _id: "actor-id", role: "admin" },
    }, response, () => { nextCalled = true; });

    assert.equal(nextCalled, false, "the mutation handler must not run without a durable intent");
    assert.equal(response.statusCode, 503);
    assert.equal(response.body.success, false);
    assert.match(response.body.message, /check its current status before retrying/i);
    assert.doesNotMatch(JSON.stringify(response.body), /private database detail/);
  } finally {
    VerificationLog.create = originalCreate;
    console.error = originalConsoleError;
  }
});

test("administrative mutation returns 503 if its outcome cannot be stored", async () => {
  const originalCreate = VerificationLog.create;
  const originalConsoleError = console.error;
  const savedEvents = [];
  let mutationRan = false;
  let responsePromise;
  const response = {
    statusCode: 200,
    headersSent: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; this.headersSent = true; return this; },
  };

  try {
    VerificationLog.create = async (events) => {
      if (events[0].phase === "OUTCOME") throw new Error("private database detail");
      savedEvents.push(...events);
      return events;
    };
    console.error = () => {};
    const req = {
      method: "PUT",
      path: "/",
      route: { path: "/" },
      baseUrl: "/api/settings",
      params: {},
      user: { _id: "actor-id", role: "admin" },
    };
    assert.equal(await audit.beginAdministrativeAudit(req, response), true);
    mutationRan = true;
    responsePromise = response.status(200).json({ success: true });
    await responsePromise;

    assert.equal(mutationRan, true);
    assert.equal(savedEvents.length, 1);
    assert.equal(savedEvents[0].phase, "INTENT");
    assert.equal(response.statusCode, 503);
    assert.equal(response.body.success, false);
    assert.match(response.body.message, /check its current status before retrying/i);
    assert.doesNotMatch(JSON.stringify(response.body), /private database detail/);
  } finally {
    VerificationLog.create = originalCreate;
    console.error = originalConsoleError;
  }
});

test("business mutation failures are recorded as failures before the error response", async () => {
  const originalCreate = VerificationLog.create;
  const savedEvents = [];
  const response = {
    statusCode: 200,
    headersSent: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; this.headersSent = true; return this; },
  };

  try {
    VerificationLog.create = async (events) => { savedEvents.push(...events); return events; };
    await roleMiddleware.authorize("admin")({
      method: "POST",
      path: "/",
      route: { path: "/" },
      baseUrl: "/api/certificates",
      params: {},
      auditAction: "CERTIFICATE_CREATE",
      user: { _id: "actor-id", role: "admin" },
    }, response, () => response.status(500).json({ success: false }));

    assert.equal(savedEvents.length, 2);
    assert.equal(savedEvents[0].phase, "INTENT");
    assert.equal(savedEvents[1].phase, "OUTCOME");
    assert.equal(savedEvents[1].outcome, "FAILURE");
    assert.equal(savedEvents[1].statusCode, 500);
    assert.equal(response.statusCode, 500);
  } finally {
    VerificationLog.create = originalCreate;
  }
});

test("interrupted administrative operations remain discoverable as pending intents", async () => {
  const originalFind = VerificationLog.find;
  const correlationId = "a1105ace-7f6c-4c67-92c1-f534200be722";
  const intent = {
    correlationId,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    actorId: "000000000000000000000001",
    actorRole: "college_admin",
    action: "CERTIFICATE_APPROVE",
    resourceType: "certificate",
    resourceId: "CERT-TEST-1",
    route: "/api/certificates/:id/approve",
  };
  const query = (value) => ({
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    lean: async () => value,
  });

  try {
    VerificationLog.find = (filter) => filter.phase === "INTENT" ? query([intent]) : query([]);
    const pending = await audit.listPendingAdministrativeAudits({
      olderThanMinutes: 10,
      now: new Date("2026-01-01T00:20:00.000Z"),
    });
    assert.equal(pending.length, 1);
    assert.equal(pending[0].correlationId, correlationId);
    assert.equal(pending[0].action, "CERTIFICATE_APPROVE");
    assert.equal(Object.hasOwn(pending[0], "outcome"), false, "discovery must not invent the operation result");
  } finally {
    VerificationLog.find = originalFind;
  }
});

test("audit reconciliation requires a factual outcome and structured evidence reference", async () => {
  await assert.rejects(audit.reconcileAdministrativeAudit({
    correlationId: "a1105ace-7f6c-4c67-92c1-f534200be722",
    outcome: "UNKNOWN",
    evidenceReference: "INC-100",
    operatorId: "000000000000000000000001",
  }), { code: "AUDIT_RECONCILIATION_INPUT_INVALID" });
  await assert.rejects(audit.reconcileAdministrativeAudit({
    correlationId: "a1105ace-7f6c-4c67-92c1-f534200be722",
    outcome: "SUCCESS",
    evidenceReference: "The certificate probably saved successfully",
    operatorId: "000000000000000000000001",
  }), { code: "AUDIT_RECONCILIATION_INPUT_INVALID" });
});

test("audit reconciliation appends one deterministic outcome and repeated calls are idempotent", async () => {
  const originalFindOne = VerificationLog.findOne;
  const originalFindById = VerificationLog.findById;
  const originalCreate = VerificationLog.create;
  const correlationId = "a1105ace-7f6c-4c67-92c1-f534200be722";
  const intent = {
    correlationId,
    actorId: "000000000000000000000001",
    actorRole: "admin",
    action: "STUDENT_UPDATE",
    resourceType: "student",
    resourceId: "STUDENT-TEST-1",
    httpMethod: "PATCH",
    route: "/api/students/:id",
  };
  let storedOutcome = null;
  let insertCount = 0;
  const query = (value) => ({ lean: async () => value });

  try {
    VerificationLog.findOne = (filter) => query(filter.phase === "INTENT" ? intent : storedOutcome);
    VerificationLog.findById = (id) => query(storedOutcome?._id?.equals(id) ? storedOutcome : null);
    VerificationLog.create = async ([event]) => {
      insertCount += 1;
      if (storedOutcome) {
        const duplicate = new Error("duplicate key");
        duplicate.code = 11000;
        throw duplicate;
      }
      storedOutcome = event;
      return [event];
    };

    const args = {
      correlationId,
      outcome: "SUCCESS",
      evidenceReference: "TICKET-1842",
      operatorId: "000000000000000000000002",
    };
    const first = await audit.reconcileAdministrativeAudit(args);
    const second = await audit.reconcileAdministrativeAudit(args);

    assert.equal(first.reconciled, true);
    assert.equal(second.alreadyReconciled, true);
    assert.equal(insertCount, 1);
    assert.equal(storedOutcome.phase, "OUTCOME");
    assert.equal(storedOutcome.outcome, "SUCCESS");
    assert.equal(storedOutcome.statusCode, null, "manual reconciliation does not fabricate an HTTP response status");
    assert.equal(storedOutcome.reconciliationEvidence, "TICKET-1842");
    assert.equal(String(storedOutcome.reconciledBy), args.operatorId);
  } finally {
    VerificationLog.findOne = originalFindOne;
    VerificationLog.findById = originalFindById;
    VerificationLog.create = originalCreate;
  }
});

test("concurrent audit reconciliation attempts converge on the built-in unique event ID", async () => {
  const originalFindOne = VerificationLog.findOne;
  const originalFindById = VerificationLog.findById;
  const originalCreate = VerificationLog.create;
  const correlationId = "a1105ace-7f6c-4c67-92c1-f534200be722";
  const intent = { correlationId, actorRole: "admin", action: "COURSE_UPDATE" };
  let storedOutcome = null;
  const query = (value) => ({ lean: async () => value });

  try {
    VerificationLog.findOne = (filter) => query(filter.phase === "INTENT" ? intent : null);
    VerificationLog.findById = (id) => query(storedOutcome?._id?.equals(id) ? storedOutcome : null);
    VerificationLog.create = async ([event]) => {
      await new Promise((resolve) => setImmediate(resolve));
      if (storedOutcome) {
        const duplicate = new Error("duplicate key");
        duplicate.code = 11000;
        throw duplicate;
      }
      storedOutcome = event;
      return [event];
    };

    const base = {
      correlationId,
      outcome: "FAILURE",
      evidenceReference: "INCIDENT-902",
      operatorId: "000000000000000000000002",
    };
    const [first, second] = await Promise.all([
      audit.reconcileAdministrativeAudit(base),
      audit.reconcileAdministrativeAudit(base),
    ]);
    assert.equal([first, second].filter((result) => result.reconciled).length, 1);
    assert.equal([first, second].filter((result) => result.alreadyReconciled).length, 1);
    assert.equal(first.event._id.equals(second.event._id), true);
  } finally {
    VerificationLog.findOne = originalFindOne;
    VerificationLog.findById = originalFindById;
    VerificationLog.create = originalCreate;
  }
});

test("audit log API distinguishes unresolved intents from reconciled outcomes", async () => {
  const originalFind = VerificationLog.find;
  const correlationId = "a1105ace-7f6c-4c67-92c1-f534200be722";
  const intent = {
    _id: { toString: () => "intent-id" },
    phase: "INTENT",
    correlationId,
    actorRole: "college_admin",
    action: "CERTIFICATE_APPROVE",
    resourceType: "certificate",
    resourceId: "CERT-TEST-1",
    collegeRef: "college-id",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  };
  const outcome = {
    _id: { toString: () => "outcome-id" },
    phase: "OUTCOME",
    correlationId,
    actorRole: "college_admin",
    action: "CERTIFICATE_APPROVE",
    resourceType: "certificate",
    resourceId: "CERT-TEST-1",
    collegeRef: "college-id",
    outcome: "SUCCESS",
    reconciledAt: new Date("2026-01-01T00:20:00.000Z"),
    reconciledBy: "000000000000000000000002",
    reconciliationEvidence: "TICKET-1842",
    createdAt: new Date("2026-01-01T00:20:00.000Z"),
  };
  const query = (rows) => ({
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    then(resolve, reject) { return Promise.resolve(rows).then(resolve, reject); },
  });
  const response = { json(body) { this.body = body; return this; } };

  try {
    VerificationLog.find = (filter) => query(filter.phase === "OUTCOME" ? [outcome] : [intent, outcome]);
    await statsController.getAuditLogs({ user: { role: "college_admin", collegeRef: "college-id" } }, response, (error) => { throw error; });
    const intentView = response.body.data.find((event) => event.phase === "INTENT");
    const outcomeView = response.body.data.find((event) => event.phase === "OUTCOME");
    assert.equal(intentView.outcomePending, false);
    assert.equal(intentView.resolutionOutcome, "SUCCESS");
    assert.equal(outcomeView.reconciled, true);
    assert.equal(outcomeView.reconciliationEvidence, "TICKET-1842");
  } finally {
    VerificationLog.find = originalFind;
  }
});

test("verification log model rejects updates and deletes without a database connection", async () => {
  await assert.rejects(
    VerificationLog.updateOne({}, { $set: { action: "rewritten" } }).exec(),
    { code: "AUDIT_LOG_APPEND_ONLY" }
  );
  await assert.rejects(
    VerificationLog.findOneAndUpdate({}, { $set: { action: "rewritten" } }).exec(),
    { code: "AUDIT_LOG_APPEND_ONLY" }
  );
  await assert.rejects(
    VerificationLog.findByIdAndUpdate("000000000000000000000000", {}).exec(),
    { code: "AUDIT_LOG_APPEND_ONLY" }
  );
  await assert.rejects(
    VerificationLog.replaceOne({}, {}).exec(),
    { code: "AUDIT_LOG_APPEND_ONLY" }
  );
  await assert.rejects(
    VerificationLog.findOneAndReplace({}, {}).exec(),
    { code: "AUDIT_LOG_APPEND_ONLY" }
  );
  await assert.rejects(
    VerificationLog.deleteOne({}).exec(),
    { code: "AUDIT_LOG_APPEND_ONLY" }
  );
  await assert.rejects(
    VerificationLog.deleteMany({}).exec(),
    { code: "AUDIT_LOG_APPEND_ONLY" }
  );
  await assert.rejects(
    VerificationLog.bulkWrite([{ updateOne: { filter: {}, update: { action: "rewritten" } } }]),
    { code: "AUDIT_LOG_APPEND_ONLY" }
  );
  await assert.rejects(
    VerificationLog.bulkSave([]),
    { code: "AUDIT_LOG_APPEND_ONLY" }
  );
});

test("audit write concern follows the connected MongoDB topology", () => {
  assert.deepEqual(audit.getAuditWriteConcernFromHello({ ok: 1 }), {
    w: 1,
    j: true,
    wtimeout: 5000,
  });
  assert.deepEqual(audit.getAuditWriteConcernFromHello({ ok: 1, setName: "rs0" }), {
    w: "majority",
    j: true,
    wtimeout: 5000,
  });
  assert.deepEqual(audit.getAuditWriteConcernFromHello({ ok: 1, msg: "isdbgrid" }), {
    w: "majority",
    j: true,
    wtimeout: 5000,
  });
  assert.throws(() => audit.getAuditWriteConcernFromHello({ ok: 0 }), /topology could not be confirmed/i);
});

test("blockchain receipt validation rejects failed or misdirected transactions", () => {
  const contractAddress = "0x0000000000000000000000000000000000000001";
  const receipt = {
    status: 1,
    hash: `0x${"12".repeat(32)}`,
    blockNumber: 7,
    to: contractAddress,
  };
  assert.equal(blockchain.assertSuccessfulReceipt(receipt, contractAddress).blockNumber, 7);
  assert.throws(() => blockchain.assertSuccessfulReceipt({ ...receipt, status: 0 }, contractAddress), /receipt is missing, failed/);
  assert.throws(() => blockchain.assertSuccessfulReceipt({ ...receipt, to: "0x0000000000000000000000000000000000000002" }, contractAddress), /unexpected contract/);
  assert.throws(() => blockchain.requireBytes32("12".repeat(32), "Merkle root"), /0x-prefixed/);
});

test("blockchain contract validation requires deployed nonempty bytecode", async () => {
  const address = "0x0000000000000000000000000000000000000001";
  assert.equal(await blockchain.assertContractBytecode({
    async getCode(receivedAddress) {
      assert.equal(receivedAddress, address);
      return "0x6001600055";
    },
  }, address, "credential"), true);

  await assert.rejects(blockchain.assertContractBytecode({ async getCode() { return "0x"; } }, address, "credential"), /No deployed credential contract bytecode/);
  await assert.rejects(blockchain.assertContractBytecode({ async getCode() { return "0x0000"; } }, address, "credential"), /No deployed credential contract bytecode/);
  await assert.rejects(blockchain.assertContractBytecode({}, address, "credential"), /bytecode could not be checked/);
});

test("blockchain write paths require the configured signer to hold contract issuer authorization", async () => {
  const walletAddress = "0x0000000000000000000000000000000000000011";
  await blockchain.assertAuthorizedIssuer({
    async owner() { return walletAddress; },
    async authorizedIssuers() { return false; },
  }, walletAddress);

  await blockchain.assertAuthorizedIssuer({
    async owner() { return "0x0000000000000000000000000000000000000022"; },
    async authorizedIssuers() { return true; },
  }, walletAddress);

  await assert.rejects(blockchain.assertAuthorizedIssuer({
    async owner() { return "0x0000000000000000000000000000000000000022"; },
    async authorizedIssuers() { return false; },
  }, walletAddress), { code: "BLOCKCHAIN_ISSUER_UNAUTHORIZED" });
});

test("Merkle leaves are deterministically ordered and altered proofs fail", () => {
  const leafA = `0x${"11".repeat(32)}`;
  const leafB = `0x${"22".repeat(32)}`;
  const firstTree = merkle.buildMerkleTree([leafB, leafA]);
  const secondTree = merkle.buildMerkleTree([leafA, leafB]);
  assert.equal(firstTree.root, secondTree.root);
  const proof = merkle.getMerkleProof(firstTree, leafA);
  assert.equal(merkle.verifyMerkleProof(leafA, proof, firstTree.root), true);
  assert.equal(merkle.verifyMerkleProof(leafB, proof, firstTree.root), false);

  const duplicateTree = merkle.buildMerkleTree([leafA, leafA, leafB]);
  assert.equal(duplicateTree.layers[0].length, 3, "duplicate leaves remain explicit batch entries");
  assert.equal(merkle.verifyMerkleProof(leafA, merkle.getMerkleProof(duplicateTree, leafA), duplicateTree.root), true);
});

test("receipt event validation accepts only a matching emitted certificate event", () => {
  const interfaceAbi = new ethers.Interface([
    "event CertificateIssued(string indexed certificateId, bytes32 indexed certificateHash, address indexed issuer, uint256 timestamp)",
  ]);
  const certificateId = "BCERT-TEST-2";
  const certificateHash = `0x${"34".repeat(32)}`;
  const contractAddress = "0x0000000000000000000000000000000000000003";
  const encoded = interfaceAbi.encodeEventLog(
    interfaceAbi.getEvent("CertificateIssued"),
    [certificateId, certificateHash, "0x0000000000000000000000000000000000000004", 1n]
  );
  const contract = { interface: interfaceAbi };
  const event = blockchain.findReceiptEvent(
    { logs: [{ address: contractAddress, ...encoded }] },
    contract,
    contractAddress,
    "CertificateIssued",
    (args) => blockchain.eventStringArgMatches(args, "certificateId", certificateId) && args.certificateHash.toLowerCase() === certificateHash
  );
  assert.equal(blockchain.eventStringArgMatches(event, "certificateId", certificateId), true);
  assert.equal(blockchain.eventStringArgMatches(event, "certificateId", "BCERT-OTHER"), false);
  assert.throws(() => blockchain.findReceiptEvent(
    { logs: [{ address: contractAddress, ...encoded }] },
    contract,
    contractAddress,
    "CertificateIssued",
    () => false
  ), /did not emit the expected CertificateIssued/);
});

test("public batch anchor verification checks chain, event, count, version, and contract state", async () => {
  const contractAddress = "0x0000000000000000000000000000000000000042";
  const merkleRoot = `0x${"ab".repeat(32)}`;
  const transactionHash = `0x${"cd".repeat(32)}`;
  let eventStudentCount = 2;
  const contract = {
    interface: {
      parseLog() {
        return {
          name: "BatchRootAnchored",
          args: { batchId: "BATCH-1", merkleRoot, studentCount: eventStudentCount, version: 1 },
        };
      },
    },
    async getAddress() { return contractAddress; },
    async getBatchAnchor() {
      return { isAnchored: true, merkleRoot, studentCount: 2, versionNumber: 1 };
    },
  };
  const provider = {
    async getNetwork() { return { chainId: 80002n }; },
    async getCode() { return "0x6001600055"; },
    async getTransactionReceipt() {
      return {
        status: 1,
        blockNumber: 7,
        hash: transactionHash,
        to: contractAddress,
        logs: [{ address: contractAddress }],
      };
    },
  };
  const anchor = {
    status: "CONFIRMED",
    batchId: { batchId: "BATCH-1" },
    merkleRoot,
    transactionHash,
    studentCount: 2,
    merkleVersion: 1,
    blockNumber: 7,
    chainId: 80002,
    contractAddress,
  };
  const dependencies = {
    getProvider: () => provider,
    getContractInstance: () => contract,
    getContractMetadata: () => ({ address: contractAddress }),
  };

  const verified = await verificationController.verifyConfirmedBatchAnchor(anchor, dependencies);
  assert.equal(verified.confirmed, true);
  assert.equal(verified.chainId, 80002);

  eventStudentCount = 1;
  const mismatchedEvent = await verificationController.verifyConfirmedBatchAnchor(anchor, dependencies);
  assert.equal(mismatchedEvent.confirmed, false);
  assert.equal(mismatchedEvent.status, "ANCHOR_NOT_CONFIRMED");

  const wrongChain = await verificationController.verifyConfirmedBatchAnchor(anchor, {
    ...dependencies,
    getProvider: () => ({ ...provider, getNetwork: async () => ({ chainId: 137n }) }),
  });
  assert.equal(wrongChain.status, "BLOCKCHAIN_UNAVAILABLE");

  const pendingReceipt = await verificationController.verifyConfirmedBatchAnchor(anchor, {
    ...dependencies,
    getProvider: () => ({
      ...provider,
      getTransactionReceipt: async () => null,
    }),
  });
  assert.equal(pendingReceipt.status, "PENDING_BATCH_ANCHOR");

  const missingBytecode = await verificationController.verifyConfirmedBatchAnchor(anchor, {
    ...dependencies,
    getProvider: () => ({
      ...provider,
      getCode: async () => "0x",
    }),
  });
  assert.equal(missingBytecode.status, "BLOCKCHAIN_UNAVAILABLE");
});

test("revocation authorization allows Super Admin and Admin global revocation", async () => {
  for (const role of ["super_admin", "admin"]) {
    const result = await runMockedRevocation({ role });
    assert.equal(result.response.statusCode, 200, `${role} retains global revocation access`);
    assert.equal(result.response.body.success, true);
    assert.equal(result.chainCalls, 1);
  }
});

test("revocation authorization allows College Admin revocation in the assigned college", async () => {
  const result = await runMockedRevocation({
    role: "college_admin",
    collegeRef: REVOCATION_TEST_IDS.collegeA,
    student: { college: REVOCATION_TEST_IDS.collegeA },
  });
  assert.equal(result.response.statusCode, 200);
  assert.equal(result.chainCalls, 1);
});

test("revocation authorization allows College Admin document revocation in the assigned college", async () => {
  const result = await runMockedRevocation({
    role: "college_admin",
    collegeRef: REVOCATION_TEST_IDS.collegeA,
    certificate: null,
    document: {
      certificateId: "BCERT-DOCUMENT-REVOCATION-TEST",
      student: REVOCATION_TEST_IDS.student,
      college: REVOCATION_TEST_IDS.collegeA,
      department: REVOCATION_TEST_IDS.departmentA,
      status: "ACTIVE",
      async save() {},
    },
    student: { college: REVOCATION_TEST_IDS.collegeA },
  });
  assert.equal(result.response.statusCode, 200);
  assert.equal(result.chainCalls, 1);
});

test("revocation authorization denies College Admin cross-college certificate revocation", async () => {
  const result = await runMockedRevocation({
    role: "college_admin",
    collegeRef: REVOCATION_TEST_IDS.collegeA,
    student: { college: REVOCATION_TEST_IDS.collegeB },
  });
  assert.equal(result.response.statusCode, 403);
  assert.equal(result.chainCalls, 0);
  assert.equal(result.certificate.status, "VERIFIED");
});

test("revocation authorization denies College Admin cross-college document revocation", async () => {
  const result = await runMockedRevocation({
    role: "college_admin",
    collegeRef: REVOCATION_TEST_IDS.collegeA,
    certificate: null,
    document: {
      certificateId: "BCERT-CROSS-COLLEGE-DOCUMENT",
      student: REVOCATION_TEST_IDS.student,
      college: REVOCATION_TEST_IDS.collegeB,
      department: REVOCATION_TEST_IDS.departmentA,
      status: "ACTIVE",
      async save() {},
    },
    student: { college: REVOCATION_TEST_IDS.collegeB },
  });
  assert.equal(result.response.statusCode, 403);
  assert.equal(result.chainCalls, 0);
});

test("revocation authorization allows Department Admin revocation in the assigned department", async () => {
  const result = await runMockedRevocation({
    role: "department_admin",
    departmentRef: REVOCATION_TEST_IDS.departmentA,
    student: { departmentRef: REVOCATION_TEST_IDS.departmentA },
  });
  assert.equal(result.response.statusCode, 200);
  assert.equal(result.chainCalls, 1);
});

test("revocation authorization allows Department Admin document revocation in the assigned department", async () => {
  const result = await runMockedRevocation({
    role: "department_admin",
    departmentRef: REVOCATION_TEST_IDS.departmentA,
    certificate: null,
    document: {
      certificateId: "BCERT-DEPARTMENT-DOCUMENT-REVOCATION",
      student: REVOCATION_TEST_IDS.student,
      college: REVOCATION_TEST_IDS.collegeA,
      department: REVOCATION_TEST_IDS.departmentA,
      status: "ACTIVE",
      async save() {},
    },
    student: { departmentRef: REVOCATION_TEST_IDS.departmentA },
  });
  assert.equal(result.response.statusCode, 200);
  assert.equal(result.chainCalls, 1);
});

test("revocation authorization denies Department Admin cross-department certificate revocation", async () => {
  const result = await runMockedRevocation({
    role: "department_admin",
    departmentRef: REVOCATION_TEST_IDS.departmentA,
    student: { departmentRef: REVOCATION_TEST_IDS.departmentB },
  });
  assert.equal(result.response.statusCode, 403);
  assert.equal(result.chainCalls, 0);
  assert.equal(result.certificate.status, "VERIFIED");
});

test("revocation authorization denies Department Admin cross-department document revocation", async () => {
  const result = await runMockedRevocation({
    role: "department_admin",
    departmentRef: REVOCATION_TEST_IDS.departmentA,
    certificate: null,
    document: {
      certificateId: "BCERT-CROSS-DEPARTMENT-DOCUMENT",
      student: REVOCATION_TEST_IDS.student,
      college: REVOCATION_TEST_IDS.collegeA,
      department: REVOCATION_TEST_IDS.departmentB,
      status: "ACTIVE",
      async save() {},
    },
    student: { departmentRef: REVOCATION_TEST_IDS.departmentB },
    body: { departmentId: REVOCATION_TEST_IDS.departmentA },
  });
  assert.equal(result.response.statusCode, 403);
  assert.equal(result.chainCalls, 0);
});

test("revocation authorization denies Department Admin without a department scope", async () => {
  const result = await runMockedRevocation({
    role: "department_admin",
    student: { departmentRef: REVOCATION_TEST_IDS.departmentA },
    body: { departmentId: REVOCATION_TEST_IDS.departmentA },
  });
  assert.equal(result.response.statusCode, 403);
  assert.equal(result.chainCalls, 0);
});

test("revocation authorization denies Student and Department Staff roles", async () => {
  for (const role of ["student", "department_staff", "public_verifier"]) {
    const result = await runMockedRevocation({
      role,
      departmentRef: REVOCATION_TEST_IDS.departmentA,
      student: { departmentRef: REVOCATION_TEST_IDS.departmentA },
    });
    assert.equal(result.response.statusCode, 403, `${role} must not revoke`);
    assert.equal(result.chainCalls, 0, `${role} must not reach the chain`);
  }
});

test("revocation authorization safely rejects a nonexistent certificate", async () => {
  const result = await runMockedRevocation({
    role: "super_admin",
    certificate: null,
  });
  assert.equal(result.response.statusCode, 404);
  assert.equal(result.response.body.success, false);
  assert.equal(result.chainCalls, 0);
});
