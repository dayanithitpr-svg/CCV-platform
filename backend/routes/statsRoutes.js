const express = require("express");
const router = express.Router();
const { getDashboardStats, getAuditLogs } = require("../controllers/statsController");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/roleMiddleware");

router.get("/stats", protect, authorize("admin", "college_admin", "super_admin", "department_admin", "department_staff"), getDashboardStats);
router.get("/audit-logs", protect, authorize("admin", "super_admin", "college_admin", "department_admin"), getAuditLogs);

module.exports = router;
