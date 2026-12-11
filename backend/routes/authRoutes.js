const express = require("express");
const router = express.Router();
const {
  registerUser,
  verifyRegistrationOtp,
  resendRegistrationOtp,
  verifyEmail,
  loginUser,
  csrfToken,
  refreshSession,
  forgotPassword,
  resetPassword,
  setupPassword,
  getMe,
  logoutUser,
} = require("../controllers/authController");
const { protect } = require("../middleware/authMiddleware");
const { requireBrowserCsrf, requireCookieCsrf } = require("../utils/authSession");

router.post("/register", registerUser);
router.post("/verify-otp", verifyRegistrationOtp);
router.post("/resend-verification-otp", resendRegistrationOtp);
router.post("/verify-email", verifyEmail);
router.get("/csrf", csrfToken);
router.post("/login", requireBrowserCsrf, loginUser);
router.post("/refresh", requireCookieCsrf, refreshSession);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);
router.post("/setup-password", setupPassword);
router.get("/me", protect, getMe);
router.post("/logout", protect, logoutUser);

module.exports = router;
