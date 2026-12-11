const assert = require("node:assert/strict");
const test = require("node:test");
const { resolveTrustProxyHops } = require("../config/trustProxy");

test("trust proxy hop count defaults off outside production and is explicit in production", () => {
  assert.equal(resolveTrustProxyHops(undefined, "development"), 0);
  assert.equal(resolveTrustProxyHops("0", "production"), 0);
  assert.equal(resolveTrustProxyHops("1", "production"), 1);
  assert.throws(() => resolveTrustProxyHops(undefined, "production"), /must be set explicitly/);
});

test("trust proxy setting rejects invalid and excessive hop counts", () => {
  for (const value of ["-1", "1.5", "11", "all", "true"]) {
    assert.throws(() => resolveTrustProxyHops(value, "production"), /integer from 0 to 10/);
  }
});
