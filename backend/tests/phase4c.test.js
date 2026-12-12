const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const mongoose = require("mongoose");
const nodemailer = require("nodemailer");

const database = require("../config/db");
const { resolveCorsOrigins } = require("../config/cors");
const network = require("../config/network");
const security = require("../config/security");
const provisionStudentAccounts = require("../scripts/provisionStudentAccounts");
const emailService = require("../services/emailService");

function withEnvironment(overrides, callback) {
  const previous = new Map();
  for (const key of Object.keys(overrides)) {
    previous.set(key, Object.hasOwn(process.env, key) ? process.env[key] : undefined);
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }

  const restore = () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };

  try {
    const result = callback();
    if (result && typeof result.then === "function") return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

function captureConsole() {
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error,
  };
  const entries = [];
  for (const level of Object.keys(original)) {
    console[level] = (...args) => entries.push(`${level}: ${args.join(" ")}`);
  }

  return {
    entries,
    restore() {
      Object.assign(console, original);
    },
  };
}

test("production CORS accepts only exact HTTPS origins", () => {
  assert.deepEqual(
    resolveCorsOrigins("https://credentials.example,https://admin.example", "production"),
    ["https://credentials.example", "https://admin.example"]
  );
  assert.throws(() => resolveCorsOrigins("http://credentials.example", "production"), /HTTPS origins/);
  assert.throws(() => resolveCorsOrigins("https://credentials.example/path", "production"), /exact HTTPS origins/);
  assert.throws(() => resolveCorsOrigins("*", "production"), /valid HTTPS origins/);
  assert.throws(() => resolveCorsOrigins("", "production"), /CORS_ORIGIN is required/);
  assert.deepEqual(resolveCorsOrigins(undefined, "development"), ["http://localhost:5173"]);
});

test("development MongoDB fallback uses a disposable database name", () => {
  withEnvironment({
    NODE_ENV: "development",
    MONGODB_URI: undefined,
    MONGODB_EXPECTED_DB: undefined,
  }, () => {
    const config = database.resolveDatabaseConfig();
    assert.equal(config.expectedDatabaseName, "blockcert_dev");
    assert.notEqual(config.expectedDatabaseName, "blockcert_db");
  });
});

test("production credential blockchain access fails closed without a credential address", () => {
  withEnvironment({
    NODE_ENV: "production",
    CREDENTIAL_CONTRACT_ADDRESS: undefined,
    CHAIN_ID: undefined,
  }, () => {
    assert.throws(
      () => network.getContractMetadata("credential"),
      /CREDENTIAL_CONTRACT_ADDRESS is required for blockchain access/
    );
  });
});

test("health endpoint returns a server-generated request correlation ID", async () => {
  const { app } = require("../server");
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    instance.once("error", reject);
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/health/live`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("x-request-id") || "", /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

function createProvisioningDependencies(overrides = {}) {
  const events = [];
  const students = [{ name: "Test Student", email: "student@example.test" }];
  const fakeMongoose = {
    connection: { readyState: 1 },
    async disconnect() {
      events.push("disconnect");
    },
  };

  const dependencies = {
    loadEnvironment() {
      events.push("dotenv");
    },
    validateNodeEnv() {
      events.push("validate-environment");
    },
    emailService: { isSmtpConfigured: () => true },
    async connectDB() {
      events.push("connect");
    },
    mongoose: fakeMongoose,
    Student: {
      find() {
        events.push("student-query-start");
        return {
          async select() {
            events.push("student-query");
            return students;
          },
        };
      },
    },
    User: {
      async find() {
        events.push("user-query");
        return [];
      },
    },
    async createStudentAccount() {
      events.push("account-write");
      return { success: true, configured: true };
    },
    events,
    students,
    ...overrides,
  };
  return dependencies;
}

test("production JWT validation rejects weak patterns, malformed values, and placeholders without leaking secrets", () => {
  const repeatedBlock = Buffer.from("0123456789abcdef", "ascii");
  const repeatedBlockSecret = Buffer.concat([repeatedBlock, repeatedBlock]).toString("hex");
  const shortPeriodBytes = Buffer.from(Array.from({ length: 33 }, (_, index) => index % 8));
  const capture = captureConsole();
  const cases = [
    { secret: undefined, expected: /required outside explicit development mode/ },
    { secret: "short", expected: /at least 32 bytes/ },
    { secret: "change-me", expected: /at least 32 bytes/ },
    { secret: "example", expected: /at least 32 bytes/ },
    { secret: "0123456789abcdef0".repeat(4), expected: /at least 32 bytes/ },
    { secret: "ab".repeat(32), expected: /at least 32 bytes/ },
    { secret: repeatedBlockSecret, expected: /at least 32 bytes/ },
    { secret: shortPeriodBytes.toString("hex"), expected: /at least 32 bytes/ },
    { secret: "g".repeat(64), expected: /at least 32 bytes/ },
    { secret: `0x${"a".repeat(64)}`, expected: /at least 32 bytes/ },
    { secret: `${"a".repeat(64)}=`, expected: /at least 32 bytes/ },
    { secret: `${"a".repeat(64)} `, expected: /at least 32 bytes/ },
    { secret: ` ${"a".repeat(64)}`, expected: /at least 32 bytes/ },
  ];

  try {
    for (const item of cases) {
      withEnvironment({ NODE_ENV: "production", JWT_SECRET: item.secret }, () => {
        assert.throws(security.validateJwtConfig, (error) => {
          assert.match(error.message, item.expected);
          assert.equal(item.secret ? error.message.includes(item.secret.trim()) : false, false);
          return true;
        });
      });
    }
    assert.deepEqual(capture.entries, []);
  } finally {
    capture.restore();
  }
});

test("production JWT validation accepts random-looking 32-byte and longer secrets", () => {
  for (const secret of [crypto.randomBytes(32).toString("hex"), crypto.randomBytes(64).toString("hex")]) {
    withEnvironment({ NODE_ENV: "production", JWT_SECRET: secret }, () => {
      assert.equal(security.validateJwtConfig(), secret);
      assert.equal(security.getJwtSecret(), secret);
    });
  }
});

test("development fallback and test secret behavior remain unchanged", () => {
  withEnvironment({ NODE_ENV: "development", JWT_SECRET: undefined }, () => {
    const first = security.validateJwtConfig();
    const second = security.validateJwtConfig();
    assert.match(first, /^[0-9a-f]{96}$/);
    assert.equal(first, second);
  });

  withEnvironment({ NODE_ENV: "test", JWT_SECRET: "test-secret" }, () => {
    assert.equal(security.validateJwtConfig(), "test-secret");
  });
});

test("MongoDB URI parsing accepts standard, SRV, credentials, multi-host, IPv6, query, and encoded names", () => {
  const parse = database.getDatabaseNameFromUri;
  assert.equal(parse("mongodb://127.0.0.1:27017/blockcert_db"), "blockcert_db");
  assert.equal(parse("mongodb://user:p%40ss@host1:27017,host2:27017/blockcert_db?replicaSet=rs0"), "blockcert_db");
  assert.equal(parse("mongodb+srv://cluster.example.test/blockcert_db?retryWrites=true"), "blockcert_db");
  assert.equal(parse("mongodb://[2001:db8::1]:27017/blockcert_db"), "blockcert_db");
  assert.equal(parse("mongodb://host/blockcert%5Fdb?authSource=admin"), "blockcert_db");
  assert.equal(parse(`mongodb://host/${"a".repeat(63)}`), "a".repeat(63));
});

test("MongoDB URI parsing rejects invalid paths, encodings, authority, characters, and UTF-8 length", () => {
  const parse = database.getDatabaseNameFromUri;
  const invalidUris = [
    "mongodb://host?authSource=admin",
    "mongodb://host/",
    "mongodb://host/db/other",
    "mongodb://host/db%ZZ",
    "mongodb://user%XZ:pass@host/blockcert_db",
    "mongodb://host/blockcert_db?option=%ZZ",
    "mongodb:///blockcert_db",
    "mongodb://@/blockcert_db",
    "mongodb://user:pass@/blockcert_db",
    "mongodb://:27017/blockcert_db",
    "mongodb://,/blockcert_db",
    "mongodb://host1,,host2/blockcert_db",
    "mongodb://host name/blockcert_db",
    "mongodb://host/db%2Fother",
    "mongodb://host/db%00name",
    "mongodb://host/db%3Fname",
    "mongodb://host/db#fragment",
    `mongodb://host/${encodeURIComponent(String.fromCharCode(0x00e9).repeat(32))}`,
  ];
  for (const uri of invalidUris) assert.equal(parse(uri), null);
  assert.equal(parse("http://host/blockcert_db"), null);
});

test("hostless and empty MongoDB authorities fail before mongoose.connect", async () => {
  const originalConnect = mongoose.connect;
  let connectCalls = 0;
  mongoose.connect = async () => {
    connectCalls++;
  };

  try {
    for (const uri of ["mongodb://@/blockcert_db", "mongodb://user:pass@/blockcert_db", "mongodb:///blockcert_db"]) {
      await withEnvironment({
        NODE_ENV: "production",
        MONGODB_URI: uri,
        MONGODB_EXPECTED_DB: "blockcert_db",
      }, async () => {
        await assert.rejects(database(), /valid database path/);
      });
    }
    assert.equal(connectCalls, 0);
  } finally {
    mongoose.connect = originalConnect;
  }
});

test("database config refuses the protected database even with valid query parameters", async () => {
  const originalConnect = mongoose.connect;
  const originalConnectionName = Object.getOwnPropertyDescriptor(mongoose.connection, "name");
  const uri = "mongodb://user:pass@host/blockcert_db?authSource=admin&replicaSet=rs0";
  let capturedUri;
  let capturedOptions;
  mongoose.connect = async (receivedUri, options) => {
    capturedUri = receivedUri;
    capturedOptions = options;
  };
  Object.defineProperty(mongoose.connection, "name", {
    configurable: true,
    value: "blockcert_db",
  });

  try {
    await withEnvironment({
      NODE_ENV: "production",
      MONGODB_URI: uri,
      MONGODB_EXPECTED_DB: "blockcert_db",
    }, async () => {
      await assert.rejects(database(), /protected blockcert_db database/);
    });
    assert.equal(capturedUri, undefined);
    assert.equal(capturedOptions, undefined);
  } finally {
    mongoose.connect = originalConnect;
    if (originalConnectionName) {
      Object.defineProperty(mongoose.connection, "name", originalConnectionName);
    } else {
      delete mongoose.connection.name;
    }
  }
});

test("database config compares validated expected name before calling mongoose.connect", async () => {
  const originalConnect = mongoose.connect;
  let connectCalls = 0;
  mongoose.connect = async () => {
    connectCalls++;
  };

  try {
    await withEnvironment({
      NODE_ENV: "production",
      MONGODB_URI: "mongodb://host/other_db?authSource=admin",
      MONGODB_EXPECTED_DB: "blockcert_db",
    }, async () => {
      await assert.rejects(database(), /does not match/);
    });
    assert.equal(connectCalls, 0);
  } finally {
    mongoose.connect = originalConnect;
  }
});

test("invalid MongoDB database paths fail before mongoose.connect is called", async () => {
  const originalConnect = mongoose.connect;
  let connectCalls = 0;
  mongoose.connect = async () => {
    connectCalls++;
  };

  try {
    await withEnvironment({
      NODE_ENV: "production",
      MONGODB_URI: "mongodb://host/db%2Fother",
      MONGODB_EXPECTED_DB: "db_other",
    }, async () => {
      await assert.rejects(database(), /valid database path/);
    });
    assert.equal(connectCalls, 0);
  } finally {
    mongoose.connect = originalConnect;
  }
});

test("production database config requires valid URI and expected database values", async () => {
  const originalConnect = mongoose.connect;
  let connectCalls = 0;
  mongoose.connect = async () => {
    connectCalls++;
  };

  try {
    await withEnvironment({ NODE_ENV: "production", MONGODB_URI: undefined, MONGODB_EXPECTED_DB: undefined }, async () => {
      await assert.rejects(database(), /MONGODB_URI is required/);
    });

    await withEnvironment({
      NODE_ENV: "production",
      MONGODB_URI: "mongodb://host/blockcert_db",
      MONGODB_EXPECTED_DB: "bad/name",
    }, async () => {
      await assert.rejects(database(), /valid database name/);
    });

    assert.equal(connectCalls, 0);
  } finally {
    mongoose.connect = originalConnect;
  }
});

test("shared database config keeps automatic collection and index creation disabled", () => {
  assert.equal(mongoose.get("autoCreate"), false);
  assert.equal(mongoose.get("autoIndex"), false);
});

test("provisioning connects before queries, preserves per-student writes, and disconnects", async () => {
  const dependencies = createProvisioningDependencies();
  const priorExitCode = process.exitCode;
  try {
    await provisionStudentAccounts(dependencies);
    assert.ok(dependencies.events.indexOf("connect") < dependencies.events.indexOf("student-query"));
    assert.ok(dependencies.events.indexOf("connect") < dependencies.events.indexOf("user-query"));
    assert.ok(dependencies.events.indexOf("connect") < dependencies.events.indexOf("account-write"));
    assert.equal(dependencies.events.at(-1), "disconnect");
  } finally {
    process.exitCode = priorExitCode;
  }
});

test("SMTP absence prevents database queries and provisioning writes", async () => {
  const dependencies = createProvisioningDependencies({
    emailService: { isSmtpConfigured: () => false },
  });
  const priorExitCode = process.exitCode;
  try {
    await assert.rejects(provisionStudentAccounts(dependencies), /SMTP must be configured/);
    assert.equal(dependencies.events.includes("connect"), false);
    assert.equal(dependencies.events.includes("student-query"), false);
    assert.equal(dependencies.events.includes("account-write"), false);
    assert.equal(dependencies.events.at(-1), "disconnect");
  } finally {
    process.exitCode = priorExitCode;
  }
});

test("database connection failure prevents queries and still cleans up", async () => {
  const dependencies = createProvisioningDependencies({
    async connectDB() {
      dependencies.events.push("connect");
      throw new Error("simulated connection failure");
    },
  });
  const priorExitCode = process.exitCode;
  try {
    await assert.rejects(provisionStudentAccounts(dependencies), /simulated connection failure/);
    assert.equal(dependencies.events.includes("student-query"), false);
    assert.equal(dependencies.events.includes("account-write"), false);
    assert.equal(dependencies.events.at(-1), "disconnect");
  } finally {
    process.exitCode = priorExitCode;
  }
});

test("database connection loss during a student write aborts the remaining batch", async () => {
  const dependencies = createProvisioningDependencies();
  dependencies.students.push({ name: "Second Student", email: "second@example.test" });
  let accountAttempts = 0;
  dependencies.createStudentAccount = async () => {
    accountAttempts++;
    dependencies.mongoose.connection.readyState = 0;
    const error = new Error("simulated database disconnect");
    error.name = "MongoNotConnectedError";
    throw error;
  };
  const priorExitCode = process.exitCode;

  try {
    await assert.rejects(provisionStudentAccounts(dependencies), /Database connection failed/);
    assert.equal(accountAttempts, 1);
    assert.equal(dependencies.events.at(-1), "disconnect");
  } finally {
    process.exitCode = priorExitCode;
  }
});

test("mail delivery failure retains the pending account and logs no sensitive values", async () => {
  const pendingAccount = { created: false, deleted: false };
  const logCapture = captureConsole();
  const dependencies = createProvisioningDependencies({
    async createStudentAccount() {
      pendingAccount.created = true;
      return {
        success: false,
        setupLink: "sensitive-test-link",
        error: "sensitive-test-mail-error",
      };
    },
  });
  const priorExitCode = process.exitCode;

  try {
    await provisionStudentAccounts(dependencies);
    assert.equal(pendingAccount.created, true);
    assert.equal(pendingAccount.deleted, false);
    const logs = logCapture.entries.join("\n");
    assert.doesNotMatch(logs, /sensitive-test-link|sensitive-test-mail-error|student@example\.test/);
  } finally {
    logCapture.restore();
    process.exitCode = priorExitCode;
  }
});

test("email-service no-SMTP paths never return or log bearer links", async () => {
  const logCapture = captureConsole();
  try {
    await withEnvironment({
      SMTP_HOST: undefined,
      SMTP_USER: undefined,
      SMTP_PASSWORD: undefined,
    }, async () => {
      const admin = await emailService.sendAdminInvitationEmail("recipient@example.test", "College", "admin-token");
      const student = await emailService.sendStudentInvitationEmail("recipient@example.test", "student-token");
      const verification = await emailService.sendVerificationEmail("recipient@example.test", "verify-token");
      const reset = await emailService.sendPasswordResetEmail("recipient@example.test", "reset-token");

      assert.equal(admin.configured, false);
      assert.equal(student.configured, false);
      assert.equal(verification.configured, false);
      assert.equal(reset.configured, false);
      assert.equal(admin.setupLink, undefined);
      assert.equal(student.setupLink, undefined);
      assert.equal(verification.verifyLink, undefined);
      assert.equal(reset.resetLink, undefined);
    });

    const logs = logCapture.entries.join("\n");
    assert.doesNotMatch(logs, /recipient@example\.test|admin-token|student-token|verify-token|reset-token|https?:\/\//);
  } finally {
    logCapture.restore();
  }
});

test("SMTP student delivery remains intact and logs no recipient, token, or raw error", async () => {
  const priorCreateTransport = nodemailer.createTransport;
  const logCapture = captureConsole();
  const sentMessages = [];
  const recipient = "recipient@example.test";
  const token = "sensitive-test-token";

  try {
    await withEnvironment({
      SMTP_HOST: "smtp.example.test",
      SMTP_USER: "test-user",
      SMTP_PASSWORD: "test-password",
    }, async () => {
      nodemailer.createTransport = () => ({
        async sendMail(message) {
          sentMessages.push(message);
          return { messageId: "test-message-id" };
        },
      });

      const result = await emailService.sendStudentInvitationEmail(recipient, token);
      assert.equal(result.success, true);
      assert.equal(sentMessages.length, 1);
      assert.equal(sentMessages[0].to, recipient);
      assert.equal(sentMessages[0].html.includes(token), true);
    });

    const logs = logCapture.entries.join("\n");
    assert.doesNotMatch(logs, /recipient@example\.test|sensitive-test-token|test-password/);
  } finally {
    nodemailer.createTransport = priorCreateTransport;
    logCapture.restore();
  }
});

test("SMTP errors are returned and logged generically", async () => {
  const priorCreateTransport = nodemailer.createTransport;
  const logCapture = captureConsole();

  try {
    await withEnvironment({
      SMTP_HOST: "smtp.example.test",
      SMTP_USER: "test-user",
      SMTP_PASSWORD: "test-password",
    }, async () => {
      nodemailer.createTransport = () => ({
        async sendMail() {
          throw new Error("sensitive-test-mail-error");
        },
      });

      const result = await emailService.sendStudentInvitationEmail(
        "recipient@example.test",
        "sensitive-test-token"
      );
      assert.equal(result.success, false);
      assert.equal(result.error, "Email delivery failed.");
    });

    const logs = logCapture.entries.join("\n");
    assert.doesNotMatch(logs, /recipient@example\.test|sensitive-test-token|sensitive-test-mail-error/);
  } finally {
    nodemailer.createTransport = priorCreateTransport;
    logCapture.restore();
  }
});
