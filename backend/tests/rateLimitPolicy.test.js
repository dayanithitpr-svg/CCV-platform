const assert = require("node:assert/strict");
const test = require("node:test");
const { authRateLimit, isHighFrequencySessionRoute, sessionRateLimit } = require("../config/rateLimitPolicy");

test("session bootstrap and refresh endpoints bypass the tighter credential-attempt limiter", () => {
  for (const pathname of ["/csrf", "/refresh", "/me", "/logout"]) {
    assert.equal(isHighFrequencySessionRoute(pathname), true);
  }
  for (const pathname of ["/login", "/register", "/forgot-password", "/reset-password"]) {
    assert.equal(isHighFrequencySessionRoute(pathname), false);
  }
});

test("production rate limits distinguish credential attempts from session traffic", () => {
  assert.equal(authRateLimit("production"), 15);
  assert.equal(sessionRateLimit("production"), 600);
  assert.equal(authRateLimit("test"), 1000);
  assert.equal(sessionRateLimit("test"), 5000);
});
