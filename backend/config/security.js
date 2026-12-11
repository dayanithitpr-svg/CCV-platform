const crypto = require("crypto");

let developmentJwtSecret = null;

const SUPPORTED_NODE_ENVS = new Set(["development", "test", "production"]);
const MIN_PRODUCTION_JWT_SECRET_BYTES = 32;
const MAX_SHORT_JWT_PERIOD_BYTES = 16;
const PRODUCTION_JWT_SECRET_POLICY_ERROR =
  "Production JWT_SECRET must be at least 32 bytes encoded as hexadecimal and generated with a cryptographically secure random source.";
const PLACEHOLDER_JWT_SECRETS = new Set([
  "change-me",
  "changeme",
  "secret",
  "your-secret",
  "your_secret",
  "example",
  "example-secret",
  "placeholder",
]);

function shortestBytePeriod(bytes) {
  const prefixLengths = new Uint32Array(bytes.length);

  for (let index = 1, prefixLength = 0; index < bytes.length;) {
    if (bytes[index] === bytes[prefixLength]) {
      prefixLengths[index++] = ++prefixLength;
    } else if (prefixLength > 0) {
      prefixLength = prefixLengths[prefixLength - 1];
    } else {
      prefixLengths[index++] = 0;
    }
  }

  return bytes.length - prefixLengths[bytes.length - 1];
}

function hasRepeatedBytePattern(bytes) {
  if (bytes.length < 2) return false;
  return bytes.every((byte) => byte === bytes[0]);
}

function hasRepeatedBlockPattern(bytes, period) {
  return period < bytes.length && bytes.length % period === 0;
}

function hasShortPeriodPattern(bytes, period) {
  return period <= MAX_SHORT_JWT_PERIOD_BYTES && bytes.length >= period * 2;
}

// Evaluate decoded bytes so odd-nibble text patterns are checked across byte
// boundaries. Format checks cannot prove CSPRNG entropy; deployments must still
// generate production keys with a cryptographically secure random source.
function isStrongProductionJwtSecret(secret) {
  if (typeof secret !== "string" || secret !== secret.trim()) return false;
  if (PLACEHOLDER_JWT_SECRETS.has(secret.toLowerCase())) return false;
  if (!/^[0-9a-f]+$/i.test(secret) || secret.length % 2 !== 0) return false;

  const secretBytes = Buffer.from(secret, "hex");
  if (secretBytes.length < MIN_PRODUCTION_JWT_SECRET_BYTES) return false;
  if (hasRepeatedBytePattern(secretBytes)) return false;

  const period = shortestBytePeriod(secretBytes);
  return !hasRepeatedBlockPattern(secretBytes, period) && !hasShortPeriodPattern(secretBytes, period);
}

function validateNodeEnv() {
  const nodeEnv = process.env.NODE_ENV;
  if (!SUPPORTED_NODE_ENVS.has(nodeEnv)) {
    throw new Error("NODE_ENV must be explicitly set to development, test, or production.");
  }
  return nodeEnv;
}

function validateJwtConfig() {
  const nodeEnv = validateNodeEnv();
  const jwtSecret = process.env.JWT_SECRET;
  if (typeof jwtSecret === "string" && jwtSecret.trim()) {
    if (nodeEnv === "production" && !isStrongProductionJwtSecret(jwtSecret)) {
      throw new Error(PRODUCTION_JWT_SECRET_POLICY_ERROR);
    }
    return jwtSecret;
  }

  if (nodeEnv !== "development") {
    throw new Error("JWT_SECRET is required outside explicit development mode.");
  }

  if (!developmentJwtSecret) {
    developmentJwtSecret = crypto.randomBytes(48).toString("hex");
  }
  return developmentJwtSecret;
}

function getJwtSecret() {
  return validateJwtConfig();
}

module.exports = {
  getJwtSecret,
  validateJwtConfig,
  validateNodeEnv,
  isStrongProductionJwtSecret,
};
