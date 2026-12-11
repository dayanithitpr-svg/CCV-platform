const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const { protect } = require("../middleware/authMiddleware");
const {
  uploadDocument,
  getStudentDocuments,
  serveIpfsFile,
} = require("../controllers/documentController");
const { verifyByUploadedPdf } = require("../controllers/verifyController");
const { authorize } = require("../middleware/roleMiddleware");

const router = express.Router();

// Memory storage for calculating SHA-256 buffer hashes & IPFS uploading
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB max file size
});
const fileVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many file verification requests. Please try again later." },
});
const documentUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many document uploads. Please try again later." },
});

// Admin-only document upload
router.post("/upload", protect, authorize("admin", "super_admin", "college_admin", "department_admin"), documentUploadLimiter, upload.single("file"), uploadDocument);

// Get student documents
router.get(
  "/student/:studentId",
  protect,
  authorize("admin", "super_admin", "college_admin", "department_admin", "department_staff", "student"),
  getStudentDocuments
);

// Public / Employer test file integrity check
router.post("/verify-file", fileVerifyLimiter, upload.single("file"), verifyByUploadedPdf);

// IPFS Local Gateway viewer
router.get(
  "/ipfs/:cid",
  protect,
  authorize("admin", "super_admin", "college_admin", "department_admin", "department_staff", "student"),
  serveIpfsFile
);

module.exports = router;
