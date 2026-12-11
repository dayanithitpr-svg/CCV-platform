const assert = require("node:assert/strict");
const test = require("node:test");
const {
  csrfIsValid,
  cookieOptions,
  parseCookies,
  requireBrowserCsrf,
  requireCookieCsrf,
} = require("../utils/authSession");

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

test("auth cookies are HttpOnly, path-scoped, host-only, and Secure in production", () => {
  withEnvironment({ NODE_ENV: "production", AUTH_COOKIE_SAME_SITE: undefined }, () => {
    const options = cookieOptions("/api/auth");
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.sameSite, "lax");
    assert.equal(options.path, "/api/auth");
    assert.equal(Object.hasOwn(options, "domain"), false);
  });
});

test("cross-site SameSite=None is accepted only with production Secure cookies", () => {
  withEnvironment({ NODE_ENV: "production", AUTH_COOKIE_SAME_SITE: "none" }, () => {
    assert.equal(cookieOptions("/api").sameSite, "none");
    assert.equal(cookieOptions("/api").secure, true);
  });
  withEnvironment({ NODE_ENV: "test", AUTH_COOKIE_SAME_SITE: "none" }, () => {
    assert.throws(() => cookieOptions("/api"), /require production HTTPS/);
  });
  withEnvironment({ NODE_ENV: "production", AUTH_COOKIE_SAME_SITE: "invalid" }, () => {
    assert.throws(() => cookieOptions("/api"), /Strict, Lax, or None/);
  });
});

test("cookie parser preserves opaque base64url cookie values", () => {
  const cookies = parseCookies("blockcert_access=access.token_value; blockcert_csrf=csrf_token; flag=x");
  assert.equal(cookies.blockcert_access, "access.token_value");
  assert.equal(cookies.blockcert_csrf, "csrf_token");
});

test("double-submit CSRF validation requires a same-origin browser token match", () => {
  const token = "A".repeat(43);
  const valid = {
    headers: {
      origin: "https://credentials.example.edu",
      cookie: `blockcert_csrf=${token}`,
      "x-csrf-token": token,
      "sec-fetch-site": "same-origin",
    },
  };
  assert.equal(csrfIsValid(valid, { requireOrigin: true }), true);
  assert.equal(csrfIsValid({ headers: { ...valid.headers, "x-csrf-token": `${token}x` } }, { requireOrigin: true }), false);
  assert.equal(csrfIsValid({ headers: { ...valid.headers, "sec-fetch-site": "cross-site" } }, { requireOrigin: true }), false);
  assert.equal(csrfIsValid({ headers: { cookie: `blockcert_csrf=${token}`, "x-csrf-token": token } }, { requireOrigin: true }), false);
});

test("browser auth mutations require CSRF while non-browser API clients remain compatible", () => {
  let nextCalls = 0;
  let statusCode = null;
  const response = { status(code) { statusCode = code; return this; }, json() { return this; } };
  requireBrowserCsrf({ method: "POST", headers: {} }, response, () => { nextCalls += 1; });
  assert.equal(nextCalls, 1);

  requireBrowserCsrf({ method: "POST", headers: { origin: "https://credentials.example.edu" } }, response, () => { nextCalls += 1; });
  assert.equal(statusCode, 403);
  assert.equal(nextCalls, 1);

  const token = "B".repeat(43);
  const validRequest = {
    method: "POST",
    headers: {
      origin: "https://credentials.example.edu",
      cookie: `blockcert_csrf=${token}`,
      "x-csrf-token": token,
    },
  };
  requireBrowserCsrf(validRequest, response, () => { nextCalls += 1; });
  assert.equal(nextCalls, 2);

  let cookieNextCalls = 0;
  requireCookieCsrf(validRequest, response, () => { cookieNextCalls += 1; });
  assert.equal(cookieNextCalls, 1);
  requireCookieCsrf({ method: "POST", headers: {} }, response, () => { cookieNextCalls += 1; });
  assert.equal(statusCode, 403);
  assert.equal(cookieNextCalls, 1);

  requireCookieCsrf({
    method: "POST",
    headers: {
      cookie: `blockcert_refresh=${"R".repeat(43)}; blockcert_csrf=${token}`,
      "x-csrf-token": token,
    },
  }, response, () => { cookieNextCalls += 1; });
  assert.equal(statusCode, 403, "a refresh cookie without a browser Origin is rejected");
  assert.equal(cookieNextCalls, 1);
});
