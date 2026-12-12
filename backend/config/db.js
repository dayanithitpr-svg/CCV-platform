const mongoose = require("mongoose");
const { MongoClient } = require("mongodb");

// Database setup must not create collections or indexes before the target database is validated.
mongoose.set("autoCreate", false);
mongoose.set("autoIndex", false);

const DEVELOPMENT_DATABASE_NAME = "blockcert_dev";
const DEFAULT_DEVELOPMENT_URI = "mongodb://127.0.0.1:27017/blockcert_dev";
const PROTECTED_DATABASE_NAME = "blockcert_db";
const FORBIDDEN_DATABASE_NAME_CHARACTERS = new Set(["/", "\\", ".", '"', "$", "*", "<", ">", ":", "|", "?"]);

function databaseConfigError(message, code = "DATABASE_CONFIG_INVALID") {
  const error = new Error(message);
  error.code = code;
  return error;
}

function isValidDatabaseName(databaseName) {
  if (typeof databaseName !== "string" || !databaseName) return false;
  if (Buffer.from(databaseName, "utf8").toString("utf8") !== databaseName) return false;
  if (Buffer.byteLength(databaseName, "utf8") >= 64) return false;
  if (databaseName.includes("\0")) return false;
  return ![...databaseName].some((character) => FORBIDDEN_DATABASE_NAME_CHARACTERS.has(character));
}

function getDatabaseNameFromUri(uri) {
  if (typeof uri !== "string" || uri.includes("#")) return null;
  const schemeMatch = /^(mongodb(?:\+srv)?:\/\/)/i.exec(uri);
  if (!schemeMatch || /%(?![0-9a-f]{2})/i.test(uri)) return null;

  // MongoClient parses schemes, authorities (including host syntax), and options
  // locally. Constructing it does not establish a connection or perform DNS.
  let parsedClient;
  try {
    parsedClient = new MongoClient(uri);
  } catch {
    return null;
  }

  const isSrvUri = schemeMatch[1].toLowerCase() === "mongodb+srv://";
  if (isSrvUri) {
    const srvHost = parsedClient.options.srvHost;
    if (typeof srvHost !== "string" || !srvHost || /\s/.test(srvHost)) return null;
  } else {
    const hosts = parsedClient.options.hosts;
    if (!Array.isArray(hosts) || hosts.length === 0 || hosts.some(({ host }) => (
      typeof host !== "string" || !host || /\s/.test(host)
    ))) return null;
  }

  const authorityAndPath = uri.slice(schemeMatch[0].length);
  const slashIndex = authorityAndPath.indexOf("/");
  const queryIndex = authorityAndPath.indexOf("?");
  if (slashIndex <= 0 || (queryIndex >= 0 && queryIndex < slashIndex)) return null;

  const pathAndQuery = authorityAndPath.slice(slashIndex + 1);
  const pathQueryIndex = pathAndQuery.indexOf("?");
  const encodedDatabaseName = pathQueryIndex >= 0
    ? pathAndQuery.slice(0, pathQueryIndex)
    : pathAndQuery;
  if (!encodedDatabaseName || encodedDatabaseName.includes("/")) {
    return null;
  }

  try {
    const databaseName = decodeURIComponent(encodedDatabaseName);
    if (databaseName !== parsedClient.options.dbName) return null;
    return isValidDatabaseName(databaseName) ? databaseName : null;
  } catch {
    return null;
  }
}

function resolveDatabaseConfig() {
  const nodeEnv = process.env.NODE_ENV;
  const configuredUri = typeof process.env.MONGODB_URI === "string"
    ? process.env.MONGODB_URI.trim()
    : "";
  const configuredExpectedName = typeof process.env.MONGODB_EXPECTED_DB === "string"
    ? process.env.MONGODB_EXPECTED_DB.trim()
    : "";

  if (nodeEnv === "production" && !configuredUri) {
    throw databaseConfigError("MONGODB_URI is required in production.");
  }

  const uri = configuredUri || (nodeEnv === "development" ? DEFAULT_DEVELOPMENT_URI : "");
  if (!uri) throw databaseConfigError("MONGODB_URI is required for this environment.");

  if (nodeEnv === "production" && !configuredExpectedName) {
    throw databaseConfigError("MONGODB_EXPECTED_DB is required in production.");
  }

  const expectedDatabaseName = configuredExpectedName || (
    nodeEnv === "development" ? DEVELOPMENT_DATABASE_NAME : ""
  );
  if (!expectedDatabaseName) {
    throw databaseConfigError("MONGODB_EXPECTED_DB is required for this environment.");
  }
  if (!isValidDatabaseName(expectedDatabaseName)) {
    throw databaseConfigError("MONGODB_EXPECTED_DB must be a valid database name.");
  }
  const uriDatabaseName = getDatabaseNameFromUri(uri);
  if (!uriDatabaseName) {
    throw databaseConfigError("MONGODB_URI must include a valid database path.");
  }
  if (uriDatabaseName !== expectedDatabaseName) {
    throw databaseConfigError(
      "MONGODB_URI database does not match MONGODB_EXPECTED_DB.",
      "DATABASE_URI_NAME_MISMATCH"
    );
  }

  return { uri, expectedDatabaseName };
}

const connectDB = async () => {
  const { uri, expectedDatabaseName } = resolveDatabaseConfig();
  if (expectedDatabaseName === PROTECTED_DATABASE_NAME) {
    throw databaseConfigError(
      "The protected blockcert_db database is not allowed for application startup.",
      "PROTECTED_DATABASE_NAME"
    );
  }
  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 2000,
      autoCreate: false,
      autoIndex: false,
    });
  } catch {
    const error = new Error("MongoDB connection failed.");
    error.code = "DATABASE_CONNECTION_FAILED";
    throw error;
  }

  if (mongoose.connection.name !== expectedDatabaseName) {
    await mongoose.disconnect().catch(() => {});
    const error = new Error("Connected database does not match MONGODB_EXPECTED_DB.");
    error.code = "DATABASE_IDENTITY_MISMATCH";
    throw error;
  }

  console.log("MongoDB connection established.");
};

module.exports = connectDB;
connectDB.getDatabaseNameFromUri = getDatabaseNameFromUri;
connectDB.resolveDatabaseConfig = resolveDatabaseConfig;
connectDB.PROTECTED_DATABASE_NAME = PROTECTED_DATABASE_NAME;
