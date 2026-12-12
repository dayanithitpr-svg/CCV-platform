const mongoose = require("mongoose");
const { PROTECTED_DATABASE_NAME } = require("./db");

const MIGRATION_COLLECTION = "schema_migrations";

const MIGRATIONS = [
  {
    version: 1,
    name: "add-blockcert-core-indexes",
    apply: async (db) => {
      const indexSpecs = [
        ["users", { email: 1 }, { unique: true, name: "uniq_users_email" }],
        ["users", { resetPasswordTokenHash: 1 }, { name: "idx_users_reset_token_hash" }],
        ["users", { invitationTokenHash: 1 }, { name: "idx_users_invitation_token_hash" }],
        ["authsessions", { tokenHash: 1 }, { unique: true, name: "uniq_authsessions_token_hash" }],
        ["authsessions", { expiresAt: 1 }, { expireAfterSeconds: 0, name: "ttl_authsessions_expiry" }],
        ["verificationlogs", { correlationId: 1, phase: 1 }, { name: "idx_audit_correlation_phase" }],
        ["verificationlogs", { collegeRef: 1, createdAt: -1 }, { name: "idx_audit_college_created" }],
        ["certificates", { certificateId: 1 }, { unique: true, name: "uniq_certificates_certificate_id" }],
      ];
      for (const [collectionName, keys, options] of indexSpecs) {
        await db.collection(collectionName).createIndex(keys, options);
      }
    },
  },
];

function assertSafeMigrationTarget(db) {
  const name = db?.databaseName || mongoose.connection.name;
  if (!name) throw new Error("Migration target database is not resolved.");
  if (name === PROTECTED_DATABASE_NAME) {
    throw new Error("Refusing migration against the protected blockcert_db database.");
  }
}

async function inspectMigrations() {
  const db = mongoose.connection.db;
  if (!db) throw new Error("A database connection is required.");
  assertSafeMigrationTarget(db);
  const applied = await db.collection(MIGRATION_COLLECTION)
    .find({}, { projection: { version: 1 } })
    .toArray();
  const appliedVersions = new Set(applied.map((row) => row.version));
  return MIGRATIONS.map((migration) => ({
    version: migration.version,
    name: migration.name,
    applied: appliedVersions.has(migration.version),
  }));
}

async function runMigrations({ apply = false } = {}) {
  const db = mongoose.connection.db;
  if (!db) throw new Error("A database connection is required.");
  assertSafeMigrationTarget(db);
  const status = await inspectMigrations();
  if (!apply) return status;

  const registry = db.collection(MIGRATION_COLLECTION);
  for (const migration of MIGRATIONS) {
    if (status.find((row) => row.version === migration.version)?.applied) continue;
    await migration.apply(db);
    await registry.updateOne(
      { version: migration.version },
      { $set: { version: migration.version, name: migration.name, appliedAt: new Date() } },
      { upsert: true }
    );
  }
  return inspectMigrations();
}

module.exports = {
  MIGRATION_COLLECTION,
  MIGRATIONS,
  assertSafeMigrationTarget,
  inspectMigrations,
  runMigrations,
};
