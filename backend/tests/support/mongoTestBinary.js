const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function compareVersions(left, right) {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const difference = (leftParts[index] || 0) - (rightParts[index] || 0);
    if (difference) return difference;
  }
  return 0;
}

function getMongoTestBinaryOptions() {
  const requestedVersion = process.env.BLOCKCERT_TEST_MONGODB_VERSION || "6.0.14";
  const configuredBinary = process.env.BLOCKCERT_TEST_MONGOD_BINARY;
  if (configuredBinary) return { version: requestedVersion, systemBinary: configuredBinary };

  const cacheDirectory = process.env.MONGOMS_DOWNLOAD_DIR || path.join(os.homedir(), ".cache", "mongodb-binaries");
  let cachedBinaries = [];
  try {
    cachedBinaries = fs.readdirSync(cacheDirectory)
      .map((fileName) => {
        const match = /^mongod-x64-win32-(\d+\.\d+\.\d+)\.exe$/.exec(fileName);
        return match ? { version: match[1], systemBinary: path.join(cacheDirectory, fileName) } : null;
      })
      .filter((entry) => entry && fs.statSync(entry.systemBinary).isFile());
  } catch {
    // The memory server can still use its normal configured download behavior when no cache exists.
  }

  const selected = cachedBinaries.find((entry) => entry.version === requestedVersion)
    || cachedBinaries.sort((left, right) => compareVersions(right.version, left.version))[0];
  return selected
    ? { version: selected.version, systemBinary: selected.systemBinary }
    : { version: requestedVersion };
}

module.exports = { getMongoTestBinaryOptions };
