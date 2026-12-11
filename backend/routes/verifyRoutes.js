const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();
const multer = require("multer");
const { verifyByCertificateId, verifyByUploadedPdf } = require("../controllers/verifyController");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB max
});
const fileVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many file verification requests. Please try again later." },
});

// Method 1: Public verification by Certificate ID - NO auth required
router.get("/:certificateId", verifyByCertificateId);

// Method 2: Public verification by PDF File Upload - NO auth required
router.post("/upload", fileVerifyLimiter, upload.single("file"), verifyByUploadedPdf);

module.exports = router;
