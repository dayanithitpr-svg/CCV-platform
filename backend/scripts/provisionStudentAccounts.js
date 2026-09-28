const mongoose = require("mongoose");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../../.env") });

const Student = require("../models/Student");
const User = require("../models/User");
const createStudentAccount = require("../services/studentAccountService");

async function provisionStudentAccounts() {
  const mongoUri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/blockcert_db";
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });

  const students = await Student.find().select("name email college institution");
  const existingEmails = new Set(
    (await User.find({}, "email")).map((user) => user.email.toLowerCase())
  );
  let provisioned = 0;
  let skipped = 0;
  let failed = 0;

  for (const student of students) {
    const email = student.email.trim().toLowerCase();
    if (!email || existingEmails.has(email)) {
      skipped++;
      continue;
    }

    try {
      student.email = email;
      const invitation = await createStudentAccount(student);
      existingEmails.add(email);
      provisioned++;
      if (invitation.setupLink) {
        console.log(`Student setup link for ${email}: ${invitation.setupLink}`);
      }
    } catch (err) {
      failed++;
      console.error(`Failed to provision ${email}: ${err.message}`);
    }
  }

  console.log(`Provisioned ${provisioned}; skipped ${skipped}; failed ${failed}.`);
  if (failed) process.exitCode = 1;
}

if (require.main === module) {
  provisionStudentAccounts()
    .catch((err) => {
      console.error("Student account provisioning failed:", err.message);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}

module.exports = provisionStudentAccounts;