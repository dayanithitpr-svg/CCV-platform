const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const AES_GCM_ALGORITHM = "aes-256-gcm";

function ipfsError(message, code = "IPFS_UNAVAILABLE") {
  const error = new Error(message);
  error.code = code;
  return error;
}

function decodeBase32(value) {
  let accumulator = 0;
  let bitCount = 0;
  const bytes = [];
  for (const character of value) {
    const digit = BASE32_ALPHABET.indexOf(character);
    if (digit < 0) return null;
    accumulator = (accumulator << 5) | digit;
    bitCount += 5;
    if (bitCount >= 8) {
      bitCount -= 8;
      bytes.push((accumulator >> bitCount) & 0xff);
      accumulator &= (1 << bitCount) - 1;
    }
  }
  if (bitCount > 0 && accumulator !== 0) return null;
  return Buffer.from(bytes);
}

function readVarint(buffer, start) {
  let value = 0n;
  let shift = 0n;
  for (let index = start; index < buffer.length && shift < 64n; index++) {
    const byte = buffer[index];
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      if (value > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      return { value: Number(value), next: index + 1 };
    }
    shift += 7n;
  }
  return null;
}

function decodeBase58(value) {
  let number = 0n;
  for (const character of value) {
    const digit = BASE58_ALPHABET.indexOf(character);
    if (digit < 0) return null;
    number = number * 58n + BigInt(digit);
  }
  let hex = number.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const leadingZeroBytes = value.match(/^1+/)?.[0].length || 0;
  return Buffer.concat([Buffer.alloc(leadingZeroBytes), Buffer.from(hex, "hex")]);
}

function isValidIpfsCid(cid) {
  if (typeof cid !== "string" || cid.length > 120) return false;
  if (/^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(cid)) {
    const bytes = decodeBase58(cid);
    return Boolean(bytes && bytes.length === 34 && bytes[0] === 0x12 && bytes[1] === 0x20);
  }
  if (!/^b[a-z2-7]+$/.test(cid)) return false;
  const bytes = decodeBase32(cid.slice(1));
  if (!bytes) return false;
  const version = readVarint(bytes, 0);
  if (!version || version.value !== 1) return false;
  const codec = readVarint(bytes, version.next);
  if (!codec || codec.value <= 0) return false;
  const hashCode = readVarint(bytes, codec.next);
  if (!hashCode || hashCode.value <= 0) return false;
  const digestLength = readVarint(bytes, hashCode.next);
  if (!digestLength || digestLength.value <= 0) return false;
  return digestLength.next + digestLength.value === bytes.length;
}

function getDocumentEncryptionKey() {
  const value = process.env.IPFS_ENCRYPTION_KEY;
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/i.test(value)) {
    throw ipfsError("IPFS_ENCRYPTION_KEY must be configured as 32 random bytes in hexadecimal.", "IPFS_ENCRYPTION_KEY_INVALID");
  }
  return Buffer.from(value, "hex");
}

function isPlaceholderCredential(value) {
  return /(?:your[_ -]|change.?me|placeholder|example|<[^>]+>)/i.test(value);
}

function isSafeProviderCredential(value, maximumLength = 2048) {
  return typeof value === "string" && value.length > 0 && value.length <= maximumLength &&
    !/[\r\n\0]/.test(value) && !isPlaceholderCredential(value);
}

function encryptIpfsPayload(buffer) {
  if (!Buffer.isBuffer(buffer)) throw ipfsError("Document content must be a byte buffer.", "IPFS_CONTENT_INVALID");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(AES_GCM_ALGORITHM, getDocumentEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return {
    content: encrypted,
    encryptionAlgorithm: AES_GCM_ALGORITHM,
    encryptionIv: iv.toString("base64url"),
    encryptionAuthTag: cipher.getAuthTag().toString("base64url"),
  };
}

function decryptIpfsPayload(buffer, metadata) {
  if (!Buffer.isBuffer(buffer) || metadata?.encryptionAlgorithm !== AES_GCM_ALGORITHM ||
      typeof metadata.encryptionIv !== "string" || typeof metadata.encryptionAuthTag !== "string") {
    throw ipfsError("Encrypted document metadata is invalid.", "IPFS_CIPHERTEXT_INVALID");
  }
  try {
    const iv = Buffer.from(metadata.encryptionIv, "base64url");
    const authTag = Buffer.from(metadata.encryptionAuthTag, "base64url");
    if (iv.length !== 12 || authTag.length !== 16) throw new Error("Invalid encryption parameters");
    const decipher = crypto.createDecipheriv(AES_GCM_ALGORITHM, getDocumentEncryptionKey(), iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(buffer), decipher.final()]);
  } catch {
    throw ipfsError("Document decryption or integrity validation failed.", "IPFS_DECRYPTION_FAILED");
  }
}

function getPinataConfig() {
  const jwt = [process.env.IPFS_JWT, process.env.PINATA_JWT]
    .find((value) => typeof value === "string" && value.trim());
  const apiKey = typeof process.env.PINATA_API_KEY === "string" ? process.env.PINATA_API_KEY.trim() : "";
  const secretKey = typeof process.env.PINATA_SECRET_KEY === "string" ? process.env.PINATA_SECRET_KEY.trim() : "";
  if (jwt) {
    const trimmedJwt = jwt.trim();
    if (!isSafeProviderCredential(trimmedJwt) ||
        !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(trimmedJwt)) {
      throw ipfsError("Pinata JWT configuration is invalid.", "IPFS_PROVIDER_CONFIG_INVALID");
    }
    return { authorization: `Bearer ${trimmedJwt}` };
  }
  if (apiKey && secretKey) {
    if (!isSafeProviderCredential(apiKey, 512) || !isSafeProviderCredential(secretKey, 2048)) {
      throw ipfsError("Pinata API credential configuration is invalid.", "IPFS_PROVIDER_CONFIG_INVALID");
    }
    return { apiKey, secretKey };
  }
  if (apiKey || secretKey) {
    throw ipfsError("Pinata API credentials are incomplete.", "IPFS_PROVIDER_CONFIG_INVALID");
  }
  throw ipfsError("Pinata credentials are not configured.", "IPFS_PROVIDER_NOT_CONFIGURED");
}

async function uploadToIPFS(fileBuffer, originalFilename, mimeType) {
  const encrypted = encryptIpfsPayload(fileBuffer);
  const pinata = getPinataConfig();
  const formData = new globalThis.FormData();
  const contentDigest = crypto.createHash("sha256").update(encrypted.content).digest("hex").slice(0, 20);
  const safeFilename = `blockcert-encrypted-${contentDigest}.bin`;
  formData.append("file", new globalThis.Blob([encrypted.content], { type: "application/octet-stream" }), safeFilename);
  formData.append("pinataMetadata", JSON.stringify({ name: safeFilename }));

  const headers = pinata.authorization
    ? { Authorization: pinata.authorization }
    : { pinata_api_key: pinata.apiKey, pinata_secret_api_key: pinata.secretKey };

  let response;
  try {
    response = await globalThis.fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
      method: "POST",
      headers,
      body: formData,
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw ipfsError("Pinata could not be reached. No IPFS upload was confirmed.", "IPFS_PROVIDER_UNAVAILABLE");
  }
  if (!response.ok) {
    throw ipfsError("Pinata rejected the document upload.", "IPFS_PROVIDER_REJECTED");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw ipfsError("Pinata returned an invalid upload response.", "IPFS_PROVIDER_RESPONSE_INVALID");
  }
  const cid = payload?.IpfsHash;
  if (!isValidIpfsCid(cid)) {
    throw ipfsError("Pinata did not return a valid content identifier.", "IPFS_CID_INVALID");
  }

  const cacheDir = path.join(__dirname, "../private-uploads/ipfs-cache");
  let localFilePath = "";
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, `${cid}.bin`), encrypted.content, { flag: "wx" });
    localFilePath = `/private-uploads/ipfs-cache/${cid}.bin`;
  } catch {
    // A verified Pinata CID remains the source of truth when the optional local cache is unavailable.
  }

  return {
    cid,
    gatewayUrl: `/api/documents/ipfs/${cid}`,
    localGatewayUrl: `/api/documents/ipfs/${cid}`,
    localFilePath,
    isPinata: true,
    encryptionAlgorithm: encrypted.encryptionAlgorithm,
    encryptionIv: encrypted.encryptionIv,
    encryptionAuthTag: encrypted.encryptionAuthTag,
  };
}

async function unpinFromIPFS(cid) {
  if (!isValidIpfsCid(cid)) {
    throw ipfsError("A valid IPFS content identifier is required for cleanup.", "IPFS_CID_INVALID");
  }
  const pinata = getPinataConfig();
  const headers = pinata.authorization
    ? { Authorization: pinata.authorization }
    : { pinata_api_key: pinata.apiKey, pinata_secret_api_key: pinata.secretKey };

  let response;
  try {
    response = await globalThis.fetch(
      `https://api.pinata.cloud/pinning/unpin/${encodeURIComponent(cid)}`,
      { method: "DELETE", headers, signal: AbortSignal.timeout(15000) }
    );
  } catch {
    throw ipfsError("Pinata could not confirm removal of the orphaned upload.", "IPFS_PROVIDER_UNAVAILABLE");
  }
  if (!response.ok && response.status !== 404) {
    throw ipfsError("Pinata rejected cleanup of the orphaned upload.", "IPFS_PROVIDER_REJECTED");
  }
  return { success: true, cid };
}

module.exports = {
  AES_GCM_ALGORITHM,
  decryptIpfsPayload,
  encryptIpfsPayload,
  getDocumentEncryptionKey,
  isValidIpfsCid,
  uploadToIPFS,
  unpinFromIPFS,
};
