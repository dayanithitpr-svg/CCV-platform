const path = require("path");
const dotenv = require("dotenv");
const { validateNodeEnv } = require("../config/security");
const connectDB = require("../config/db");
const mongoose = require("mongoose");
const emailService = require("../services/emailService");

const Student = require("../models/Student");
const User = require("../models/User");
const createStudentAccount = require("../services/studentAccountService");

const CONNECTION_FAILURE_NAMES = new Set([
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoServerSelectionError",
  "MongoTopologyClosedError",
  "MongoNotConnectedError",
  "MongooseServerSelectionError",
  "MongoOperationTimeoutError",
]);
const CONNECTION_FAILURE_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
]);

function isDatabaseConnectionFailure(error, mongooseInstance) {
  if (mongooseInstance.connection.readyState !== 1) return true;
  return CONNECTION_FAILURE_NAMES.has(error?.name) || CONNECTION_FAILURE_CODES.has(error?.code);
}

async function provisionStudentAccounts(dependencies = {}) {
  const services = {
    loadEnvironment: () => dotenv.config({ path: path.join(__dirname, "../../.env") }),
    validateNodeEnv,
    connectDB,
    mongoose,
    emailService,
    Student,
    User,
    createStudentAccount,
    ...dependencies,
  };

  let provisioned = 0;
  let skipped = 0;
  let failed = 0;

  try {
    services.loadEnvironment();
    services.validateNodeEnv();
    if (!services.emailService.isSmtpConfigured()) {
      throw new Error("SMTP must be configured before student provisioning.");
    }

    await services.connectDB();

    const students = await services.Student.find().select("name email college institution");
    const existingEmails = new Set(
      (await services.User.find({}, "email")).map((user) => user.email.toLowerCase())
    );

    for (const student of students) {
      const email = student.email.trim().toLowerCase();
      if (!email || existingEmails.has(email)) {
        skipped++;
        continue;
      }

      try {
        student.email = email;
        const invitation = await services.createStudentAccount(student);
        existingEmails.add(email);
        if (invitation?.success) {
          provisioned++;
        } else {
          failed++;
          console.error("Student invitation delivery failed; pending account retained.");
        }
      } catch (error) {
        if (isDatabaseConnectionFailure(error, services.mongoose)) {
          throw new Error("Database connection failed during student provisioning.");
        }
        failed++;
        console.error("Student account provisioning failed for one student.");
      }
    }

    console.log(`Provisioning complete; provisioned ${provisioned}; skipped ${skipped}; failed ${failed}.`);
    if (failed) process.exitCode = 1;
  } finally {
    await Promise.resolve().then(() => services.mongoose.disconnect()).catch(() => {});
  }
}

if (require.main === module) {
  provisionStudentAccounts()
    .catch(() => {
      console.error("Student account provisioning stopped because configuration, database, or delivery requirements failed.");
      process.exitCode = 1;
    });
}

module.exports = provisionStudentAccounts;
