const crypto = require("crypto");

function hashOneTimeToken(token) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

module.exports = { hashOneTimeToken };
