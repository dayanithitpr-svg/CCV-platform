function resolveCorsOrigins(configuredOrigin, nodeEnv) {
  const configured = typeof configuredOrigin === "string" ? configuredOrigin.trim() : "";
  if (nodeEnv === "production" && !configured) {
    throw new Error("CORS_ORIGIN is required in production.");
  }

  const fallback = nodeEnv === "development" ? "http://localhost:5173" : "";
  const origins = (configured || fallback)
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (nodeEnv === "production") {
    if (origins.length === 0) {
      throw new Error("CORS_ORIGIN must contain at least one HTTPS origin in production.");
    }
    for (const origin of origins) {
      let parsed;
      try {
        parsed = new URL(origin);
      } catch {
        throw new Error("CORS_ORIGIN entries must be valid HTTPS origins in production.");
      }
      if (parsed.protocol !== "https:" || parsed.origin !== origin ||
          parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") {
        throw new Error("CORS_ORIGIN entries must be exact HTTPS origins without paths or credentials in production.");
      }
    }
  }

  return origins;
}

module.exports = { resolveCorsOrigins };
