const assert = require("node:assert/strict");
const test = require("node:test");
const {
  getFrontendBaseUrl,
  getPublicVerificationUrl,
} = require("../services/qrService");

function withEnvironment(overrides, callback) {
  const previous = new Map();
  for (const [key, value] of Object.entries(overrides)) {
    previous.set(key, Object.hasOwn(process.env, key) ? process.env[key] : undefined);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return callback();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("verification URL defaults to localhost only outside production", () => {
  withEnvironment({ NODE_ENV: "development", FRONTEND_URL: undefined }, () => {
    assert.equal(getPublicVerificationUrl("BCERT-TN-2026-000001"), "http://localhost:5173/verify/BCERT-TN-2026-000001");
  });

  withEnvironment({ NODE_ENV: "production", FRONTEND_URL: undefined }, () => {
    assert.throws(() => getFrontendBaseUrl(), /FRONTEND_URL is required in production/);
  });
});

test("production verification URLs require HTTPS and encode certificate IDs", () => {
  withEnvironment({ NODE_ENV: "production", FRONTEND_URL: "http://credentials.example.edu" }, () => {
    assert.throws(() => getFrontendBaseUrl(), /must use HTTPS in production/);
  });

  withEnvironment({ NODE_ENV: "production", FRONTEND_URL: "https://credentials.example.edu/" }, () => {
    assert.equal(getFrontendBaseUrl(), "https://credentials.example.edu");
    assert.equal(
      getPublicVerificationUrl("BCERT / 2026"),
      "https://credentials.example.edu/verify/BCERT%20%2F%202026"
    );
  });
});

test("verification URL rejects invalid frontend and certificate values", () => {
  withEnvironment({ NODE_ENV: "development", FRONTEND_URL: "javascript:alert(1)" }, () => {
    assert.throws(() => getFrontendBaseUrl(), /HTTP\(S\) URL/);
  });
  withEnvironment({ NODE_ENV: "development", FRONTEND_URL: "http://user:pass@example.edu" }, () => {
    assert.throws(() => getFrontendBaseUrl(), /without credentials/);
  });
  withEnvironment({ NODE_ENV: "development", FRONTEND_URL: undefined }, () => {
    assert.throws(() => getPublicVerificationUrl("  "), /certificate ID is required/);
  });
});
