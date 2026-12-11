const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { getJwtSecret } = require("../config/security");
const { ACCESS_COOKIE, csrfIsValid, parseCookies } = require("../utils/authSession");
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function logAuthenticationFailure(req, reason) {
  console.warn("Authentication rejected:", {
    requestId: req.requestId || null,
    reason,
  });
}

const protect = async (req, res, next) => {
  const authorization = req.headers.authorization;
  const match = typeof authorization === "string" ? /^Bearer\s+([^\s]+)$/i.exec(authorization) : null;
  const cookieToken = parseCookies(req.headers.cookie)[ACCESS_COOKIE];
  const usesCookie = !authorization && typeof cookieToken === "string" && cookieToken.length > 0;
  const token = match?.[1] || (usesCookie ? cookieToken : null);
  if (!token) {
    logAuthenticationFailure(req, "missing_bearer_token");
    return res.status(401).json({ success: false, message: "Not authorized, no token provided" });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] });
    if (!decoded || typeof decoded.id !== "string" || !Number.isSafeInteger(decoded.ver)) {
      logAuthenticationFailure(req, "invalid_token_claims");
      return res.status(401).json({ success: false, message: "Not authorized, token failed" });
    }
    if (usesCookie && !SAFE_METHODS.has(req.method) && !csrfIsValid(req, { requireOrigin: true })) {
      return res.status(403).json({ success: false, message: "Request origin or CSRF token is invalid." });
    }
    req.user = await User.findById(decoded.id).select("-passwordHash");
    if (!req.user || req.user.status !== "ACTIVE" || !req.user.emailVerified || req.user.tokenVersion !== decoded.ver) {
      logAuthenticationFailure(req, "inactive_or_revoked_session");
      return res.status(401).json({ success: false, message: "Not authorized, token failed" });
    }
    req.authMethod = usesCookie ? "cookie" : "bearer";
    return next();
  } catch {
    logAuthenticationFailure(req, "token_validation_failed");
    return res.status(401).json({ success: false, message: "Not authorized, token failed" });
  }
};

const adminOnly = (req, res, next) => {
  const allowedRoles = ["admin", "super_admin", "college_admin"];
  if (req.user && allowedRoles.includes(req.user.role)) {
    return next();
  }
  return res.status(403).json({ success: false, message: "Access forbidden. Admin authorization required." });
};

const optionalProtect = (req, res, next) => {
  const cookies = parseCookies(req.headers?.cookie);
  if (!req.headers?.authorization && !cookies[ACCESS_COOKIE]) return next();
  return protect(req, res, next);
};

module.exports = { protect, optionalProtect, adminOnly };
