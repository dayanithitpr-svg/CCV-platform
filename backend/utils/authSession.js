const crypto = require("crypto");

const ACCESS_COOKIE = "blockcert_access";
const REFRESH_COOKIE = "blockcert_refresh";
const CSRF_COOKIE = "blockcert_csrf";
const ACCESS_TOKEN_TTL = "15m";
const ACCESS_COOKIE_MAX_AGE = 15 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CSRF_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function parseCookies(cookieHeader) {
  const cookies = Object.create(null);
  if (typeof cookieHeader !== "string") return cookies;
  for (const pair of cookieHeader.split(";")) {
    const separator = pair.indexOf("=");
    if (separator < 1) continue;
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (name && !Object.hasOwn(cookies, name)) cookies[name] = value;
  }
  return cookies;
}

function getCookieSameSite() {
  const configured = (process.env.AUTH_COOKIE_SAME_SITE || "lax").trim().toLowerCase();
  if (!["strict", "lax", "none"].includes(configured)) {
    throw new Error("AUTH_COOKIE_SAME_SITE must be Strict, Lax, or None.");
  }
  return configured;
}

function cookieOptions(path, { httpOnly = true, maxAge } = {}) {
  const secure = process.env.NODE_ENV === "production";
  const sameSite = getCookieSameSite();
  if (sameSite === "none" && !secure) {
    throw new Error("SameSite=None auth cookies require production HTTPS.");
  }
  return {
    httpOnly,
    secure,
    sameSite,
    path,
    ...(maxAge ? { maxAge } : {}),
  };
}

function setAuthCookies(res, accessToken, refreshToken) {
  if (typeof res.cookie !== "function") return;
  res.cookie(ACCESS_COOKIE, accessToken, cookieOptions("/api", { maxAge: ACCESS_COOKIE_MAX_AGE }));
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions("/api/auth", { maxAge: REFRESH_TOKEN_TTL_MS }));
}

function clearAuthCookies(res) {
  if (typeof res.clearCookie !== "function") return;
  res.clearCookie(ACCESS_COOKIE, cookieOptions("/api"));
  res.clearCookie(REFRESH_COOKIE, cookieOptions("/api/auth"));
}

function setCsrfCookie(res, token) {
  if (typeof res.cookie !== "function") return;
  res.cookie(CSRF_COOKIE, token, cookieOptions("/", { httpOnly: false, maxAge: REFRESH_TOKEN_TTL_MS }));
}

function getCsrfToken(req, res) {
  const current = parseCookies(req.headers?.cookie)[CSRF_COOKIE];
  const token = CSRF_TOKEN_PATTERN.test(current || "") ? current : crypto.randomBytes(32).toString("base64url");
  if (token !== current) setCsrfCookie(res, token);
  if (typeof res.setHeader === "function") res.setHeader("Cache-Control", "no-store");
  return token;
}

function csrfIsValid(req, { requireOrigin = false } = {}) {
  const origin = req.headers?.origin;
  if (!origin) return !requireOrigin;
  if (req.headers?.["sec-fetch-site"] === "cross-site") return false;

  const cookies = parseCookies(req.headers?.cookie);
  const cookieToken = cookies[CSRF_COOKIE];
  const headerToken = req.headers?.["x-csrf-token"];
  if (!CSRF_TOKEN_PATTERN.test(cookieToken || "") || typeof headerToken !== "string") return false;
  const cookieBytes = Buffer.from(cookieToken);
  const headerBytes = Buffer.from(headerToken);
  return cookieBytes.length === headerBytes.length && crypto.timingSafeEqual(cookieBytes, headerBytes);
}

function requireBrowserCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (csrfIsValid(req)) return next();
  return res.status(403).json({ success: false, message: "Request origin or CSRF token is invalid." });
}

function requireCookieCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (csrfIsValid(req, { requireOrigin: true })) return next();
  return res.status(403).json({ success: false, message: "Request origin or CSRF token is invalid." });
}

module.exports = {
  ACCESS_COOKIE,
  ACCESS_TOKEN_TTL,
  CSRF_COOKIE,
  REFRESH_COOKIE,
  REFRESH_TOKEN_TTL_MS,
  csrfIsValid,
  clearAuthCookies,
  cookieOptions,
  getCsrfToken,
  parseCookies,
  requireBrowserCsrf,
  requireCookieCsrf,
  setAuthCookies,
};
