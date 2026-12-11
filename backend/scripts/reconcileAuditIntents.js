const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "../../.env") });

const connectDB = require("../config/db");
const auditService = require("../services/auditService");
const User = require("../models/User");

const USAGE = [
  "List stale intents (read only):",
  "  node scripts/reconcileAuditIntents.js --list --target-db <expected-db> [--older-than-minutes 10] [--limit 100]",
  "",
  "Append a fact-based outcome after the service is quiesced:",
  "  node scripts/reconcileAuditIntents.js --correlation-id <uuid> --outcome SUCCESS|FAILURE --evidence-reference <ticket-or-record-ref> --operator-id <user-object-id> --target-db <expected-db> --confirm-write --confirm-quiesced",
].join("\n");

function commandInputError(message) {
  const error = new Error(message);
  error.code = "COMMAND_INPUT_INVALID";
  return error;
}

function parseArguments(args) {
  const options = {};
  const valueOptions = new Set([
    "--correlation-id",
    "--outcome",
    "--evidence-reference",
    "--operator-id",
    "--target-db",
    "--older-than-minutes",
    "--limit",
  ]);
  const booleanOptions = new Set(["--list", "--confirm-write", "--confirm-quiesced", "--help"]);

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (booleanOptions.has(argument)) {
      if (options[argument] !== undefined) throw commandInputError("Duplicate command option.");
      options[argument] = true;
      continue;
    }
    if (!valueOptions.has(argument) || options[argument] !== undefined || !args[index + 1] || args[index + 1].startsWith("--")) {
      throw commandInputError("Invalid command options.");
    }
    options[argument] = args[index + 1];
    index += 1;
  }
  return options;
}

function printPending(events) {
  if (!events.length) {
    console.log("No stale administrative audit intents are pending reconciliation.");
    return;
  }
  console.log(JSON.stringify(events, null, 2));
}

async function run(args) {
  const options = parseArguments(args);
  if (options["--help"]) {
    console.log(USAGE);
    return 0;
  }

  const isList = options["--list"] === true;
  const hasCorrelation = typeof options["--correlation-id"] === "string";
  if (isList === hasCorrelation) throw commandInputError("Choose either --list or --correlation-id.");
  const targetDatabase = options["--target-db"];
  if (!targetDatabase) throw commandInputError("--target-db is required to prevent writing to an unexpected database.");

  const configured = connectDB.resolveDatabaseConfig();
  if (configured.expectedDatabaseName !== targetDatabase) {
    throw commandInputError("--target-db does not match the configured expected database.");
  }

  if (!isList && (!options["--confirm-write"] || !options["--confirm-quiesced"])) {
    throw commandInputError("Reconciliation requires --confirm-write and --confirm-quiesced.");
  }
  if (isList) {
    const olderThan = options["--older-than-minutes"] === undefined ? 10 : Number(options["--older-than-minutes"]);
    const limit = options["--limit"] === undefined ? 100 : Number(options["--limit"]);
    if (!Number.isFinite(olderThan) || olderThan < 0 || olderThan > 10080 || !Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw commandInputError("List age or limit is outside its allowed range.");
    }
  } else if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(options["--correlation-id"] || "") ||
      !["SUCCESS", "FAILURE"].includes(options["--outcome"]) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:/#-]{0,159}$/.test(options["--evidence-reference"] || "") ||
      !/^[0-9a-f]{24}$/i.test(options["--operator-id"] || "")) {
    throw commandInputError("A valid correlation ID, outcome, evidence reference, and operator ID are required.");
  }

  await connectDB();
  try {
    if (mongoose.connection.name !== targetDatabase) {
      throw new Error("The connected database does not match --target-db.");
    }

    if (isList) {
      const pending = await auditService.listPendingAdministrativeAudits({
        olderThanMinutes: options["--older-than-minutes"] === undefined ? 10 : Number(options["--older-than-minutes"]),
        limit: options["--limit"] === undefined ? 100 : Number(options["--limit"]),
      });
      printPending(pending);
      return 0;
    }

    const operator = await User.findById(options["--operator-id"])
      .select("role status")
      .lean();
    if (!operator || operator.status !== "ACTIVE" || !["admin", "super_admin"].includes(operator.role)) {
      throw new Error("--operator-id must identify an active platform administrator.");
    }

    const result = await auditService.reconcileAdministrativeAudit({
      correlationId: options["--correlation-id"],
      outcome: options["--outcome"],
      evidenceReference: options["--evidence-reference"],
      operatorId: options["--operator-id"],
    });
    console.log(JSON.stringify({
      reconciled: result.reconciled,
      alreadyReconciled: result.alreadyReconciled,
      correlationId: result.event.correlationId,
      outcome: result.event.outcome,
      reconciliationEvidence: result.event.reconciliationEvidence,
    }, null, 2));
    return 0;
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}

if (require.main === module) {
  run(process.argv.slice(2)).then((exitCode) => {
    process.exitCode = exitCode;
  }).catch((error) => {
    console.error(`Audit reconciliation failed (${error.code || "COMMAND_FAILED"}).`);
    if (error.code === "COMMAND_INPUT_INVALID") {
      console.error(error.message);
      console.error(USAGE);
    }
    process.exitCode = 1;
  });
}

module.exports = { parseArguments, run };
