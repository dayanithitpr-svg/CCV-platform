const HIGH_FREQUENCY_SESSION_PATHS = new Set(["/csrf", "/refresh", "/me", "/logout"]);

function isHighFrequencySessionRoute(pathname) {
  return HIGH_FREQUENCY_SESSION_PATHS.has(pathname);
}

function authRateLimit(environment = process.env.NODE_ENV) {
  return environment === "test" ? 1000 : 15;
}

function sessionRateLimit(environment = process.env.NODE_ENV) {
  return environment === "test" ? 5000 : 600;
}

module.exports = { authRateLimit, isHighFrequencySessionRoute, sessionRateLimit };
