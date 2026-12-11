const crypto = require("crypto");

const OTP_LENGTH = 6;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function generateVerificationOtp(randomInt = crypto.randomInt) {
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
}

function hashVerificationOtp(email, otp, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${String(email).trim().toLowerCase()}\0${otp}`)
    .digest("hex");
}

function verifyVerificationOtp(email, otp, expectedHash, secret) {
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp) || typeof expectedHash !== "string") return false;
  const suppliedHash = Buffer.from(hashVerificationOtp(email, otp, secret), "hex");
  const storedHash = Buffer.from(expectedHash, "hex");
  return suppliedHash.length === storedHash.length && crypto.timingSafeEqual(suppliedHash, storedHash);
}

module.exports = {
  OTP_LENGTH,
  OTP_TTL_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_MAX_ATTEMPTS,
  generateVerificationOtp,
  hashVerificationOtp,
  verifyVerificationOtp,
};
