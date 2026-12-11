const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const TEST_PASSWORD = "Isolated-Test-Password-2026!";
const PRIVATE_UPLOADS_ROOT = path.resolve(__dirname, "../private-uploads");

function makeTestMongoUri(server, databaseName, username, password) {
  if (!databaseName || databaseName === "blockcert_db") {
    throw new Error("Refusing to use the protected database as an integration-test target.");
  }

  const parsed = new URL(server.getUri());
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "::1") {
    throw new Error("The integration-test MongoDB server must bind to loopback.");
  }
  parsed.pathname = `/${encodeURIComponent(databaseName)}`;
  parsed.username = username;
  parsed.password = password;
  parsed.searchParams.set("authSource", "admin");

  const resolvedDatabase = decodeURIComponent(parsed.pathname.slice(1));
  if (resolvedDatabase !== databaseName || resolvedDatabase === "blockcert_db") {
    throw new Error("The resolved integration-test database did not pass isolation checks.");
  }
  return parsed.toString();
}

function safeTestPdfPath(pdfUrl, certificateId) {
  if (typeof pdfUrl !== "string" || !pdfUrl.startsWith("/private-uploads/")) return null;
  const filename = path.basename(pdfUrl);
  const safeId = certificateId.replace(/[^A-Za-z0-9_-]/g, "_");
  if (!filename.startsWith(`cert_${safeId}_`) || !filename.endsWith(".pdf")) return null;
  const fullPath = path.resolve(PRIVATE_UPLOADS_ROOT, filename);
  return fullPath.startsWith(`${PRIVATE_UPLOADS_ROOT}${path.sep}`) ? fullPath : null;
}

test("isolated MongoDB and Express integration exercises authentication, ownership, lifecycle, privacy, and audit persistence", { timeout: 120_000 }, async (t) => {
  const dotenv = require("dotenv");
  dotenv.config({ path: path.resolve(__dirname, "../../.env") });
  const { resolveDatabaseConfig } = require("../config/db");
  const configuredApplicationDatabase = resolveDatabaseConfig().expectedDatabaseName;

  const priorEnvironment = new Map();
  for (const key of ["NODE_ENV", "JWT_SECRET", "FRONTEND_URL", "CORS_ORIGIN"]) {
    priorEnvironment.set(key, Object.hasOwn(process.env, key) ? process.env[key] : undefined);
  }
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = crypto.randomBytes(48).toString("hex");
  process.env.FRONTEND_URL = "http://127.0.0.1:5173";
  process.env.CORS_ORIGIN = process.env.FRONTEND_URL;

  const testDbName = `blockcert_test_${crypto.randomBytes(8).toString("hex")}`;
  const testDbUser = `integration_${crypto.randomBytes(8).toString("hex")}`;
  const testDbPassword = crypto.randomBytes(32).toString("hex");
  const { getMongoTestBinaryOptions } = require("./support/mongoTestBinary");
  const binary = getMongoTestBinaryOptions();

  let mongoServer;
  let appServer;
  const createdCertificateIds = [];
  let responseBaseUrl = "";

  try {
    assert.notEqual(testDbName, "blockcert_db");
    assert.notEqual(testDbName, configuredApplicationDatabase);

    mongoServer = await MongoMemoryServer.create({
      binary,
      instance: { ip: "127.0.0.1" },
      auth: {
        enable: true,
        customRootName: testDbUser,
        customRootPwd: testDbPassword,
      },
    });

    const testMongoUri = makeTestMongoUri(mongoServer, testDbName, testDbUser, testDbPassword);
    const verifiedTestUri = new URL(testMongoUri);
    assert.equal(decodeURIComponent(verifiedTestUri.pathname.slice(1)), testDbName);
    assert.equal(decodeURIComponent(verifiedTestUri.username), testDbUser);
    assert.notEqual(decodeURIComponent(verifiedTestUri.pathname.slice(1)), configuredApplicationDatabase);
    assert.equal(verifiedTestUri.hostname, "127.0.0.1");

    await mongoose.connect(testMongoUri, {
      serverSelectionTimeoutMS: 5000,
      autoCreate: false,
      autoIndex: false,
    });
    assert.equal(mongoose.connection.name, testDbName);
    assert.equal(mongoose.connection.host, "127.0.0.1");
    assert.equal((await mongoose.connection.db.admin().command({ ping: 1 })).ok, 1);
    assert.equal((await mongoose.connection.db.listCollections().toArray()).length, 0);

    // Importing app does not call startServer or connectDB; requests use the already-verified test connection.
    const { app } = require("../server");
    appServer = await new Promise((resolve, reject) => {
      const server = app.listen(0, "127.0.0.1", () => resolve(server));
      server.once("error", reject);
    });
    responseBaseUrl = `http://127.0.0.1:${appServer.address().port}`;

    const College = require("../models/College");
    const Department = require("../models/Department");
    const Student = require("../models/Student");
    const Course = require("../models/Course");
    const User = require("../models/User");
    const AuthSession = require("../models/AuthSession");
    const Certificate = require("../models/Certificate");
    const VerificationLog = require("../models/VerificationLog");

    const suffix = crypto.randomBytes(5).toString("hex").toUpperCase();
    const collegeA = await College.create({
      collegeId: `COL-INT-A-${suffix}`,
      collegeCode: `INTA-${suffix}`,
      collegeName: `Integration College A ${suffix}`,
      university: "Integration University",
    });
    const collegeB = await College.create({
      collegeId: `COL-INT-B-${suffix}`,
      collegeCode: `INTB-${suffix}`,
      collegeName: `Integration College B ${suffix}`,
      university: "Integration University",
    });
    const departmentA = await Department.create({
      departmentId: `DEPT-INT-A-${suffix}`,
      college: collegeA._id,
      departmentCode: `CS-${suffix}`,
      departmentName: "Computer Science",
    });
    const departmentB = await Department.create({
      departmentId: `DEPT-INT-B-${suffix}`,
      college: collegeB._id,
      departmentCode: `IT-${suffix}`,
      departmentName: "Information Technology",
    });
    const courseA = await Course.create({
      courseId: `COURSE-INT-A-${suffix}`,
      college: collegeA._id,
      department: departmentA._id,
      courseName: "Integration Computing",
    });
    const courseB = await Course.create({
      courseId: `COURSE-INT-B-${suffix}`,
      college: collegeB._id,
      department: departmentB._id,
      courseName: "Integration Systems",
    });
    const studentA = await Student.create({
      studentId: `STU-INT-A-${suffix}`,
      registerNumber: `REG-INT-A-${suffix}`,
      name: "Integration Student A",
      email: `student-a-${suffix}@example.invalid`,
      phone: "5550101001",
      college: collegeA._id,
      departmentRef: departmentA._id,
      courseRef: courseA._id,
      department: departmentA.departmentName,
      degree: "B.E. Computer Science",
      institution: collegeA.collegeName,
      batch: "2023-2027",
    });
    const studentB = await Student.create({
      studentId: `STU-INT-B-${suffix}`,
      registerNumber: `REG-INT-B-${suffix}`,
      name: "Integration Student B",
      email: `student-b-${suffix}@example.invalid`,
      phone: "5550101002",
      college: collegeB._id,
      departmentRef: departmentB._id,
      courseRef: courseB._id,
      department: departmentB.departmentName,
      degree: "B.E. Information Technology",
      institution: collegeB.collegeName,
      batch: "2023-2027",
    });

    async function createUser(role, email, scope = {}) {
      return User.create({
        name: `Integration ${role}`,
        email,
        passwordHash: TEST_PASSWORD,
        role,
        emailVerified: true,
        status: "ACTIVE",
        collegeRef: scope.college || null,
        departmentRef: scope.department || null,
        studentRef: scope.student || null,
      });
    }

    const superAdmin = await createUser("super_admin", `root-${suffix}@example.invalid`);
    const browserSessionUser = await createUser("super_admin", `browser-session-${suffix}@example.invalid`);
    await createUser("college_admin", `college-a-${suffix}@example.invalid`, { college: collegeA._id });
    const departmentAdmin = await createUser("department_admin", `dept-admin-${suffix}@example.invalid`, { department: departmentA._id });
    await createUser("department_staff", `dept-staff-${suffix}@example.invalid`, { department: departmentA._id });
    await createUser("student", `student-a-user-${suffix}@example.invalid`, { student: studentA._id });
    await createUser("student", `student-b-user-${suffix}@example.invalid`, { student: studentB._id });

    async function request(route, { method = "GET", token, body, cookie, origin, csrfToken, headers: extraHeaders } = {}) {
      const headers = {};
      if (extraHeaders) Object.assign(headers, extraHeaders);
      if (cookie) headers.Cookie = cookie;
      if (origin) headers.Origin = origin;
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(`${responseBaseUrl}${route}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      return { response, payload };
    }

    function applySetCookies(cookieJar, response) {
      const cookies = new Map((cookieJar || "").split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
        const separator = part.indexOf("=");
        return [part.slice(0, separator), part.slice(separator + 1)];
      }));
      const setCookies = response.headers.getSetCookie?.() || [response.headers.get("set-cookie")].filter(Boolean);
      for (const setCookie of setCookies) {
        const [pair, ...attributes] = setCookie.split(";");
        const separator = pair.indexOf("=");
        if (separator < 1) continue;
        const name = pair.slice(0, separator).trim();
        const value = pair.slice(separator + 1).trim();
        if (/max-age=0/i.test(attributes.join(";"))) cookies.delete(name);
        else cookies.set(name, value);
      }
      return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    }

    async function login(email) {
      const { response, payload } = await request("/api/auth/login", {
        method: "POST",
        body: { email, password: TEST_PASSWORD },
      });
      assert.equal(response.status, 200, payload.message);
      assert.equal(typeof payload.data?.token, "string");
      return payload.data.token;
    }

    await t.test("connection and login use the isolated, authenticated database", async () => {
      const token = await login(`root-${suffix}@example.invalid`);
      const { response, payload } = await request("/api/auth/me", { token });
      assert.equal(response.status, 200);
      assert.equal(payload.data?.role, "super_admin");
      assert.equal(Object.hasOwn(payload.data || {}, "passwordHash"), false);
    });

    await t.test("browser login uses HttpOnly cookies, CSRF protection, and single-use refresh rotation", async () => {
      const origin = process.env.FRONTEND_URL;
      const csrf = await request("/api/auth/csrf", { origin });
      assert.equal(csrf.response.status, 200);
      const csrfToken = csrf.payload.data?.csrfToken;
      assert.match(csrfToken, /^[A-Za-z0-9_-]{43}$/);
      const csrfCookieJar = applySetCookies("", csrf.response);

      const csrfDenied = await request("/api/auth/login", {
        method: "POST",
        origin,
        body: { email: `browser-session-${suffix}@example.invalid`, password: TEST_PASSWORD },
      });
      assert.equal(csrfDenied.response.status, 403);

      const loginResponse = await request("/api/auth/login", {
        method: "POST",
        origin,
        cookie: csrfCookieJar,
        csrfToken,
        body: { email: `browser-session-${suffix}@example.invalid`, password: TEST_PASSWORD },
      });
      assert.equal(loginResponse.response.status, 200, loginResponse.payload.message);
      assert.equal(Object.hasOwn(loginResponse.payload.data || {}, "token"), false);
      const loginSetCookies = loginResponse.response.headers.getSetCookie();
      assert.ok(loginSetCookies.some((value) => value.startsWith("blockcert_access=") && /HttpOnly/i.test(value)));
      assert.ok(loginSetCookies.some((value) => value.startsWith("blockcert_refresh=") && /HttpOnly/i.test(value)));
      assert.ok(loginSetCookies.every((value) => /SameSite=Lax/i.test(value)));

      const oldCookieJar = applySetCookies(csrfCookieJar, loginResponse.response);
      const authenticated = await request("/api/auth/me", { origin, cookie: oldCookieJar });
      assert.equal(authenticated.response.status, 200);
      assert.equal(authenticated.payload.data?.role, "super_admin");

      const refreshWithoutOrigin = await request("/api/auth/refresh", {
        method: "POST", cookie: oldCookieJar, csrfToken, body: {},
      });
      assert.equal(refreshWithoutOrigin.response.status, 403, "refresh cookies require a browser Origin and CSRF token");

      const firstRefresh = await request("/api/auth/refresh", {
        method: "POST", origin, cookie: oldCookieJar, csrfToken, body: {},
      });
      assert.equal(firstRefresh.response.status, 200, firstRefresh.payload.message);
      assert.equal(firstRefresh.payload.data?.authenticated, true);
      const newCookieJar = applySetCookies(oldCookieJar, firstRefresh.response);
      const oldRefreshValue = oldCookieJar.split("; ").find((value) => value.startsWith("blockcert_refresh="));
      const newRefreshValue = newCookieJar.split("; ").find((value) => value.startsWith("blockcert_refresh="));
      assert.notEqual(newRefreshValue, oldRefreshValue);

      const replayedRefresh = await request("/api/auth/refresh", {
        method: "POST", origin, cookie: oldCookieJar, csrfToken, body: {},
      });
      assert.equal(replayedRefresh.response.status, 401);
      const revokedAccess = await request("/api/auth/me", { origin, cookie: newCookieJar });
      assert.equal(revokedAccess.response.status, 401, "refresh-token reuse revokes access and refresh sessions");

      const usedRefreshRows = await AuthSession.countDocuments({ user: browserSessionUser._id, usedAt: { $ne: null } });
      assert.ok(usedRefreshRows >= 1, "used refresh tokens remain available until TTL cleanup for reuse detection");

      const preResetLogin = await request("/api/auth/login", {
        method: "POST", origin, cookie: csrfCookieJar, csrfToken,
        body: { email: `browser-session-${suffix}@example.invalid`, password: TEST_PASSWORD },
      });
      assert.equal(preResetLogin.response.status, 200, preResetLogin.payload.message);
      const preResetCookieJar = applySetCookies(csrfCookieJar, preResetLogin.response);

      const resetToken = crypto.randomBytes(32).toString("hex");
      const { hashOneTimeToken } = require("../utils/oneTimeToken");
      await User.updateOne({ _id: browserSessionUser._id }, {
        $set: {
          resetPasswordTokenHash: hashOneTimeToken(resetToken),
          resetPasswordExpires: new Date(Date.now() + 60_000),
        },
      });
      const resetPassword = await request("/api/auth/reset-password", {
        method: "POST", origin, cookie: preResetCookieJar, csrfToken,
        body: { token: resetToken, password: "Reset-Isolated-Password-2026!" },
      });
      assert.equal(resetPassword.response.status, 200, resetPassword.payload.message);
      const refreshAfterPasswordReset = await request("/api/auth/refresh", {
        method: "POST", origin, cookie: preResetCookieJar, csrfToken, body: {},
      });
      assert.equal(refreshAfterPasswordReset.response.status, 401, "password reset invalidates existing refresh sessions");

      const relogin = await request("/api/auth/login", {
        method: "POST", origin, cookie: csrfCookieJar, csrfToken,
        body: { email: `browser-session-${suffix}@example.invalid`, password: "Reset-Isolated-Password-2026!" },
      });
      assert.equal(relogin.response.status, 200, relogin.payload.message);
      const reloginCookieJar = applySetCookies(csrfCookieJar, relogin.response);
      const logout = await request("/api/auth/logout", {
        method: "POST", origin, cookie: reloginCookieJar, csrfToken, body: {},
      });
      assert.equal(logout.response.status, 200);
      const afterLogout = await request("/api/auth/me", { origin, cookie: reloginCookieJar });
      assert.equal(afterLogout.response.status, 401, "logout invalidates the cookie access session");
      const refreshAfterLogout = await request("/api/auth/refresh", {
        method: "POST", origin, cookie: reloginCookieJar, csrfToken, body: {},
      });
      assert.equal(refreshAfterLogout.response.status, 401, "logout revokes the refresh session");
    });

    await t.test("college, department, and student scopes deny cross-boundary reads", async () => {
      const collegeToken = await login(`college-a-${suffix}@example.invalid`);
      const collegeList = await request("/api/students", { token: collegeToken });
      assert.equal(collegeList.response.status, 200);
      assert.deepEqual(collegeList.payload.data.map((student) => student.registerNumber), [studentA.registerNumber]);

      const crossCollegeFilter = await request(`/api/students?collegeId=${collegeB._id}`, { token: collegeToken });
      assert.equal(crossCollegeFilter.response.status, 403);

      const departmentToken = await login(`dept-admin-${suffix}@example.invalid`);
      const departmentList = await request("/api/students", { token: departmentToken });
      assert.equal(departmentList.response.status, 200);
      assert.deepEqual(departmentList.payload.data.map((student) => student.registerNumber), [studentA.registerNumber]);
      const crossDepartmentStudent = await request(`/api/students/${studentB._id}`, { token: departmentToken });
      assert.equal(crossDepartmentStudent.response.status, 404);

      const studentToken = await login(`student-a-user-${suffix}@example.invalid`);
      const ownRecord = await request(`/api/students/${studentA._id}`, { token: studentToken });
      assert.equal(ownRecord.response.status, 200);
      assert.equal(ownRecord.payload.data.phone, studentA.phone);
      const otherRecord = await request(`/api/students/${studentB._id}`, { token: studentToken });
      assert.equal(otherRecord.response.status, 404);
      const studentDirectory = await request("/api/students", { token: studentToken });
      assert.equal(studentDirectory.response.status, 403);
    });

    await t.test("a requester cannot approve their own certificate and an assigned reviewer can approve it", async () => {
      const certificateId = `BCERT-INT-${suffix}-APPROVE`;
      createdCertificateIds.push(certificateId);
      const requesterToken = await login(`root-${suffix}@example.invalid`);
      const prepared = await request("/api/certificates/prepare", {
        method: "POST",
        token: requesterToken,
        body: {
          studentId: String(studentA._id),
          courseId: String(courseA._id),
          certificateId,
          grade: "A",
          completionDate: "2026-05-20",
        },
      });
      assert.equal(prepared.response.status, 200, prepared.payload.message);
      assert.equal(prepared.payload.data?.qrVerificationUrl, `http://127.0.0.1:5173/verify/${certificateId}`);

      const pendingCertificate = await Certificate.findOne({ certificateId });
      assert.equal(pendingCertificate.lifecycleStatus, "PENDING_APPROVAL");
      assert.equal(String(pendingCertificate.requestedBy), String(superAdmin._id));
      const pdfPath = safeTestPdfPath(pendingCertificate.pdfUrl, certificateId);
      assert.ok(pdfPath && fs.existsSync(pdfPath), "generated draft PDF must stay inside private-uploads");

      const selfApproval = await request(`/api/certificates/${encodeURIComponent(certificateId)}/approve`, {
        method: "POST",
        token: requesterToken,
        body: {},
      });
      assert.equal(selfApproval.response.status, 403);
      assert.match(selfApproval.payload.message, /cannot review their own certificate/i);
      assert.equal((await Certificate.findOne({ certificateId })).lifecycleStatus, "PENDING_APPROVAL");

      const reviewerToken = await login(`dept-admin-${suffix}@example.invalid`);
      const approval = await request(`/api/certificates/${encodeURIComponent(certificateId)}/approve`, {
        method: "POST",
        token: reviewerToken,
        body: {},
      });
      assert.equal(approval.response.status, 200, approval.payload.message);
      const approvedCertificate = await Certificate.findOne({ certificateId });
      assert.equal(approvedCertificate.lifecycleStatus, "APPROVED");
      assert.equal(String(approvedCertificate.approvedBy), String(departmentAdmin._id));
    });

    await t.test("rejected certificate state persists and public verification exposes only safe pending data", async () => {
      const certificateId = `BCERT-INT-${suffix}-REJECT`;
      createdCertificateIds.push(certificateId);
      const requesterToken = await login(`root-${suffix}@example.invalid`);
      const prepared = await request("/api/certificates/prepare", {
        method: "POST",
        token: requesterToken,
        body: {
          studentId: String(studentA._id),
          courseId: String(courseA._id),
          certificateId,
          grade: "B",
          completionDate: "2026-05-21",
        },
      });
      assert.equal(prepared.response.status, 200, prepared.payload.message);

      const selfRejection = await request(`/api/certificates/${encodeURIComponent(certificateId)}/reject`, {
        method: "POST",
        token: requesterToken,
        body: { reason: "Self-rejection regression fixture" },
      });
      assert.equal(selfRejection.response.status, 403);
      assert.match(selfRejection.payload.message, /cannot review their own certificate/i);
      assert.equal((await Certificate.findOne({ certificateId })).lifecycleStatus, "PENDING_APPROVAL");

      const reviewerToken = await login(`dept-admin-${suffix}@example.invalid`);
      const rejected = await request(`/api/certificates/${encodeURIComponent(certificateId)}/reject`, {
        method: "POST",
        token: reviewerToken,
        body: { reason: "Integration fixture rejection" },
      });
      assert.equal(rejected.response.status, 200, rejected.payload.message);
      const rejectedCertificate = await Certificate.findOne({ certificateId });
      assert.equal(rejectedCertificate.lifecycleStatus, "REJECTED");

      const publicResult = await request(`/api/verify/${encodeURIComponent(certificateId)}`);
      assert.equal(publicResult.response.status, 200);
      assert.equal(publicResult.payload.status, "INVALID");
      assert.equal(publicResult.payload.isVerified, false);
      const serialized = JSON.stringify(publicResult.payload);
      for (const sensitiveField of ["email", "phone", "passwordHash", "pdfUrl", "localFilePath", "studentRef"]) {
        assert.equal(serialized.includes(`\"${sensitiveField}\"`), false, `public response must not include ${sensitiveField}`);
      }
      assert.equal(await VerificationLog.countDocuments({ certificateId, requesterType: "public" }), 1);
    });

    await t.test("pending PDFs remain inaccessible and audit intents and outcomes persist", async () => {
      const pendingId = `BCERT-INT-${suffix}-PRIVATE`;
      createdCertificateIds.push(pendingId);
      const staffToken = await login(`dept-staff-${suffix}@example.invalid`);
      const prepared = await request("/api/certificates/prepare", {
        method: "POST",
        token: staffToken,
        body: {
          studentId: String(studentA._id),
          courseId: String(courseA._id),
          certificateId: pendingId,
          grade: "A-",
          completionDate: "2026-05-22",
        },
      });
      assert.equal(prepared.response.status, 200, prepared.payload.message);
      const studentToken = await login(`student-a-user-${suffix}@example.invalid`);
      const privatePdf = await fetch(`${responseBaseUrl}/api/certificates/${encodeURIComponent(pendingId)}/pdf`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.notEqual(privatePdf.status, 200);
      assert.doesNotMatch(privatePdf.headers.get("content-type") || "", /application\/pdf/i);

      const adminToken = await login(`root-${suffix}@example.invalid`);
      const createdCollege = await request("/api/colleges", {
        method: "POST",
        token: adminToken,
        body: { collegeCode: `AUD-${suffix}`, collegeName: `Audit Integration ${suffix}` },
      });
      assert.equal(createdCollege.response.status, 201, createdCollege.payload.message);
      const auditEvents = await VerificationLog.find({
        eventType: "ADMINISTRATIVE",
        actorId: superAdmin._id,
        httpMethod: "POST",
        route: { $regex: "^/api/colleges" },
      }).sort({ phase: 1 });
      assert.deepEqual(auditEvents.map((event) => event.phase).sort(), ["INTENT", "OUTCOME"]);
      assert.ok(auditEvents.every((event) => event.actorRole === "super_admin"));
      const outcome = auditEvents.find((event) => event.phase === "OUTCOME");
      assert.equal(outcome.action, "POST /api/colleges/");
      assert.equal(outcome.outcome, "SUCCESS");
      assert.equal(outcome.statusCode, 201);
    });

    await t.test("logout revokes a persisted user's JWT by tokenVersion", async () => {
      const token = await login(`student-b-user-${suffix}@example.invalid`);
      const logout = await request("/api/auth/logout", { method: "POST", token, body: {} });
      assert.equal(logout.response.status, 200);
      const reused = await request("/api/auth/me", { token });
      assert.equal(reused.response.status, 401);
      const loggedOutUser = await User.findOne({ email: `student-b-user-${suffix}@example.invalid` });
      assert.equal(loggedOutUser.tokenVersion, 1);
    });
  } finally {
    if (appServer) {
      appServer.closeAllConnections?.();
      await new Promise((resolve) => appServer.close(resolve));
    }

    if (mongoose.connection.readyState === 1 && mongoose.connection.name === testDbName && testDbName !== "blockcert_db") {
      const Certificate = mongoose.models.Certificate || require("../models/Certificate");
      const ownedCertificates = await Certificate.find({ certificateId: { $in: createdCertificateIds } }).select("certificateId pdfUrl").lean();
      for (const certificate of ownedCertificates) {
        const pdfPath = safeTestPdfPath(certificate.pdfUrl, certificate.certificateId);
        if (pdfPath) await fs.promises.unlink(pdfPath).catch(() => {});
      }
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect().catch(() => {});
    if (mongoServer) await mongoServer.stop();
    for (const [key, value] of priorEnvironment) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
