const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const TEST_PASSWORD = "Blockcert-Live-Test-2026!";
const FRONTEND_URL = "http://127.0.0.1:4174";
const liveE2eRunId = process.env.BLOCKCERT_LIVE_E2E_RUN_ID || crypto.randomBytes(6).toString("hex").toUpperCase();
const databaseName = `blockcert_live_test_${crypto.randomBytes(8).toString("hex")}`;
const databaseUser = `live_e2e_${crypto.randomBytes(8).toString("hex")}`;
const databasePassword = crypto.randomBytes(32).toString("hex");
const { resolveDatabaseConfig } = require("../config/db");

let mongoServer;
let appServer;
let app;
let cleanupPromise;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveLiveE2ePdfPath(pdfUrl, certificateId) {
  if (typeof pdfUrl !== "string" || !pdfUrl.startsWith("/private-uploads/")) return null;
  const filename = path.basename(pdfUrl);
  const safeId = certificateId.replace(/[^A-Za-z0-9_-]/g, "_");
  if (!filename.startsWith(`cert_${safeId}_`) || !filename.endsWith(".pdf")) return null;
  const privateUploadsRoot = path.resolve(__dirname, "../private-uploads");
  const fullPath = path.resolve(privateUploadsRoot, filename);
  return fullPath.startsWith(`${privateUploadsRoot}${path.sep}`) ? fullPath : null;
}

async function cleanLiveE2ePdfs() {
  const Certificate = require("../models/Certificate");
  const prefix = `BCERT-LIVE-E2E-${liveE2eRunId}-`;
  const certificates = await Certificate.find({
    certificateId: { $regex: `^${escapeRegex(prefix)}` },
  }).select("certificateId pdfUrl");
  for (const certificate of certificates) {
    const filePath = resolveLiveE2ePdfPath(certificate.pdfUrl, certificate.certificateId);
    if (filePath) await fs.promises.unlink(filePath).catch(() => {});
  }
}

function verifiedMongoUri() {
  if (!databaseName || databaseName === "blockcert_db") {
    throw new Error("Protected database name cannot be used by the live E2E harness.");
  }

  const parsed = new URL(mongoServer.getUri());
  parsed.pathname = `/${encodeURIComponent(databaseName)}`;
  parsed.username = databaseUser;
  parsed.password = databasePassword;
  parsed.searchParams.set("authSource", "admin");

  const expectedDatabase = resolveDatabaseConfig().expectedDatabaseName;
  const actualDatabase = decodeURIComponent(parsed.pathname.slice(1));
  if (actualDatabase !== databaseName || actualDatabase === "blockcert_db" || actualDatabase === expectedDatabase) {
    throw new Error("Disposable database name did not pass isolation checks.");
  }
  if (parsed.hostname !== "127.0.0.1" || !parsed.username || !parsed.password) {
    throw new Error("Disposable MongoDB target must use loopback and test-only authentication.");
  }
  return parsed.toString();
}

async function listen(serverApp) {
  return new Promise((resolve, reject) => {
    const server = serverApp.listen(0, "127.0.0.1", () => resolve(server));
    server.once("error", reject);
  });
}

function closeHttpServer(server) {
  if (!server?.listening) return Promise.resolve();
  server.closeAllConnections?.();
  return new Promise((resolve) => server.close(resolve));
}

async function cleanup() {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    await closeHttpServer(appServer);
    if (mongoose.connection.readyState === 1 &&
        mongoose.connection.name === databaseName &&
        databaseName !== "" &&
        databaseName !== resolveDatabaseConfig().expectedDatabaseName) {
      await cleanLiveE2ePdfs().catch(() => {});
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect().catch(() => {});
    if (mongoServer) await mongoServer.stop().catch(() => {});
  })();
  return cleanupPromise;
}

async function seedDisposableData() {
  const College = require("../models/College");
  const Department = require("../models/Department");
  const Course = require("../models/Course");
  const Student = require("../models/Student");
  const User = require("../models/User");
  const suffix = crypto.randomBytes(5).toString("hex").toUpperCase();

  const college = await College.create({
    collegeId: `COL-LIVE-${suffix}`,
    collegeCode: `LIVE-${suffix}`,
    collegeName: `Live E2E College ${suffix}`,
    university: "Disposable E2E University",
  });
  const department = await Department.create({
    departmentId: `DEPT-LIVE-${suffix}`,
    college: college._id,
    departmentCode: `CS-${suffix}`,
    departmentName: "Live E2E Computer Science",
  });
  const course = await Course.create({
    courseId: `COURSE-LIVE-${suffix}`,
    college: college._id,
    department: department._id,
    courseName: "Live E2E Computing",
  });
  const outsiderCollege = await College.create({
    collegeId: `COL-LIVE-OUT-${suffix}`,
    collegeCode: `OUT-${suffix}`,
    collegeName: `Live E2E Other College ${suffix}`,
    university: "Disposable E2E University",
  });
  const outsiderDepartment = await Department.create({
    departmentId: `DEPT-LIVE-OUT-${suffix}`,
    college: outsiderCollege._id,
    departmentCode: `MATH-${suffix}`,
    departmentName: "Live E2E Other Mathematics",
  });
  const outsiderCourse = await Course.create({
    courseId: `COURSE-LIVE-OUT-${suffix}`,
    college: outsiderCollege._id,
    department: outsiderDepartment._id,
    courseName: "Live E2E Other Mathematics",
  });
  const student = await Student.create({
    studentId: `STU-LIVE-${suffix}`,
    registerNumber: `REG-LIVE-${suffix}`,
    name: "Live E2E Student",
    email: `student-${suffix}@example.invalid`,
    phone: "5550102001",
    college: college._id,
    departmentRef: department._id,
    courseRef: course._id,
    department: department.departmentName,
    degree: "B.E. Computer Science",
    institution: college.collegeName,
    batch: "2023-2027",
  });
  const outsiderStudent = await Student.create({
    studentId: `STU-LIVE-OUT-${suffix}`,
    registerNumber: `REG-LIVE-OUT-${suffix}`,
    name: "Live E2E Other Student",
    email: `student-out-${suffix}@example.invalid`,
    phone: "5550102002",
    college: outsiderCollege._id,
    departmentRef: outsiderDepartment._id,
    courseRef: outsiderCourse._id,
    department: outsiderDepartment.departmentName,
    degree: "B.E. Computer Science",
    institution: outsiderCollege.collegeName,
    batch: "2023-2027",
  });

  const accounts = [
    ["super_admin", "super-admin"],
    ["college_admin", "college-admin"],
    ["department_admin", "department-admin"],
    ["department_staff", "department-staff"],
    ["student", "student"],
  ];
  for (const [role, name] of accounts) {
    await User.create({
      name: `Live E2E ${role}`,
      email: `${name}@example.invalid`,
      passwordHash: TEST_PASSWORD,
      role,
      emailVerified: true,
      status: "ACTIVE",
      collegeRef: role === "college_admin" || role === "department_admin" || role === "department_staff" ? college._id : null,
      departmentRef: role === "department_admin" || role === "department_staff" ? department._id : null,
      studentRef: role === "student" ? student._id : null,
    });
  }
  await User.create({
    name: "Live E2E Other Student",
    email: "student-outsider@example.invalid",
    passwordHash: TEST_PASSWORD,
    role: "student",
    emailVerified: true,
    status: "ACTIVE",
    studentRef: outsiderStudent._id,
  });
  await User.create({
    name: "Live E2E Other College Admin",
    email: "outside-college-admin@example.invalid",
    passwordHash: TEST_PASSWORD,
    role: "college_admin",
    emailVerified: true,
    status: "ACTIVE",
    collegeRef: outsiderCollege._id,
    departmentRef: null,
  });
  await User.create({
    name: "Live E2E Other Department Admin",
    email: "outside-department-admin@example.invalid",
    passwordHash: TEST_PASSWORD,
    role: "department_admin",
    emailVerified: true,
    status: "ACTIVE",
    collegeRef: outsiderCollege._id,
    departmentRef: outsiderDepartment._id,
  });
}

async function main() {
  const applicationDatabase = resolveDatabaseConfig().expectedDatabaseName;
  if (databaseName === "blockcert_db" || databaseName === applicationDatabase) {
    throw new Error("Refusing to use the application database for live E2E.");
  }

  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = crypto.randomBytes(48).toString("hex");
  process.env.FRONTEND_URL = FRONTEND_URL;
  process.env.CORS_ORIGIN = FRONTEND_URL;
  process.env.PORT = "5000";

  const { getMongoTestBinaryOptions } = require("../tests/support/mongoTestBinary");
  const binary = getMongoTestBinaryOptions();
  mongoServer = await MongoMemoryServer.create({
    binary,
    instance: { ip: "127.0.0.1" },
    auth: { enable: true, customRootName: databaseUser, customRootPwd: databasePassword },
  });

  const uri = verifiedMongoUri();
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoCreate: false, autoIndex: false });
  if (mongoose.connection.name !== databaseName || mongoose.connection.host !== "127.0.0.1") {
    throw new Error("Connected MongoDB identity failed isolation verification.");
  }
  if ((await mongoose.connection.db.admin().command({ ping: 1 })).ok !== 1) {
    throw new Error("Disposable MongoDB readiness check failed.");
  }

  await seedDisposableData();
  ({ app } = require("../server"));
  appServer = await listen(app);
  process.on("message", (message) => {
    if (message?.type === "shutdown") {
      cleanup().finally(() => process.exit(0));
    }
  });
  process.once("SIGINT", () => cleanup().finally(() => process.exit(0)));
  process.once("SIGTERM", () => cleanup().finally(() => process.exit(0)));
  process.stdout.write(`READY ${appServer.address().port}\n`);
}

main().catch(async () => {
  process.stderr.write("Isolated live E2E backend failed to start.\n");
  await cleanup().catch(() => {});
  process.exitCode = 1;
});
