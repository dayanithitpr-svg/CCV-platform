const QRCode = require("qrcode");

function getFrontendBaseUrl() {
  const configuredUrl = process.env.FRONTEND_URL?.trim();
  if (!configuredUrl) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("FRONTEND_URL is required in production.");
    }
    return "http://localhost:5173";
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(configuredUrl);
  } catch {
    throw new Error("FRONTEND_URL must be a valid absolute URL.");
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol) ||
      parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw new Error("FRONTEND_URL must be an HTTP(S) URL without credentials, query, or fragment.");
  }
  if (process.env.NODE_ENV === "production" && parsedUrl.protocol !== "https:") {
    throw new Error("FRONTEND_URL must use HTTPS in production.");
  }

  return parsedUrl.toString().replace(/\/+$/, "");
}

function getPublicVerificationUrl(certificateId) {
  const normalizedId = String(certificateId || "").trim();
  if (!normalizedId) throw new Error("A certificate ID is required to build a verification URL.");
  return `${getFrontendBaseUrl()}/verify/${encodeURIComponent(normalizedId)}`;
}

/**
 * Generate QR code Data URI embedding the verification URL
 * @param {string} certificateId
 * @returns {Promise<string>} Base64 Data URL
 */
async function generateQRCodeDataURI(certificateId) {
  const verifyUrl = getPublicVerificationUrl(certificateId);
  
  try {
    const dataUri = await QRCode.toDataURL(verifyUrl, {
      errorCorrectionLevel: "H",
      type: "image/png",
      quality: 0.92,
      margin: 1,
      color: {
        dark: "#1e1b4b", // Deep indigo
        light: "#ffffff",
      },
    });
    return dataUri;
  } catch (err) {
    console.error("QR Generation error:", err);
    throw err;
  }
}

module.exports = {
  generateQRCodeDataURI,
  getFrontendBaseUrl,
  getPublicVerificationUrl,
};
