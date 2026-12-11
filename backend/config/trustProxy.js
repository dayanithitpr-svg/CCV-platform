function resolveTrustProxyHops(value, nodeEnvironment = process.env.NODE_ENV) {
  if (value === undefined || value === null || String(value).trim() === "") {
    if (nodeEnvironment === "production") {
      throw new Error("TRUST_PROXY_HOPS must be set explicitly in production (use 0 when there is no trusted proxy).");
    }
    return 0;
  }

  const normalized = String(value).trim();
  if (!/^(0|[1-9]\d?)$/.test(normalized)) {
    throw new Error("TRUST_PROXY_HOPS must be an integer from 0 to 10.");
  }

  const hops = Number(normalized);
  if (hops > 10) throw new Error("TRUST_PROXY_HOPS must be an integer from 0 to 10.");
  return hops;
}

module.exports = { resolveTrustProxyHops };
