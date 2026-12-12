const mongoose = require("mongoose");
const connectDB = require("../config/db");

async function main() {
  const apply = process.argv.includes("--apply");
  await connectDB();
  const { inspectMigrations, runMigrations } = require("../config/databaseMigrations");
  if (!apply) {
    console.log(JSON.stringify(await inspectMigrations()));
    await mongoose.disconnect();
    return;
  }
  console.log("Applying explicit BlockCert database migrations.");
  console.log(JSON.stringify(await runMigrations({ apply: true })));
  await mongoose.disconnect();
}

main().catch(async (error) => {
  await mongoose.disconnect().catch(() => {});
  console.error(error?.message || "Migration failed.");
  process.exitCode = 1;
});
