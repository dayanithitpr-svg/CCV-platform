const express = require("express");
const { protect, optionalProtect } = require("../middleware/authMiddleware");
const {
  getColleges,
  getCollegeById,
  createCollege,
  createCollegeAdmin,
  resendCollegeAdminInvitation,
} = require("../controllers/collegeController");
const { getDepartments } = require("../controllers/departmentController");

const { authorize } = require("../middleware/roleMiddleware");

const router = express.Router();

router.get("/", getColleges);
router.get("/:id", getCollegeById);
router.get("/:collegeId/departments", optionalProtect, getDepartments);
router.post("/", protect, authorize("super_admin", "admin"), createCollege);
router.post("/:id/admin", protect, authorize("super_admin", "admin"), createCollegeAdmin);
router.post("/:id/admin/resend", protect, authorize("super_admin", "admin"), resendCollegeAdminInvitation);

module.exports = router;
