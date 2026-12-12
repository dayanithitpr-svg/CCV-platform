const express = require("express");
const { protect, optionalProtect } = require("../middleware/authMiddleware");
const { getDepartments, createDepartment, createDepartmentUser, getDepartmentUsers, resendDepartmentUserInvitation } = require("../controllers/departmentController");
const { getCourses } = require("../controllers/courseController");
const { authorize } = require("../middleware/roleMiddleware");

const router = express.Router();

const setAuditContext = (action, resourceId = (req) => req.params.departmentId || "") => (req, res, next) => {
  req.auditAction = action;
  req.auditResourceType = action.startsWith("DEPARTMENT_USER") ? "user" : "department";
  req.auditResourceId = resourceId(req);
  next();
};

router.get("/", optionalProtect, getDepartments);
router.get("/:departmentId/courses", protect, authorize("admin", "super_admin", "college_admin", "department_admin", "department_staff"), getCourses);
router.post("/", protect, setAuditContext("DEPARTMENT_CREATE", (req) => req.body?.departmentCode || ""), authorize("admin", "college_admin", "super_admin"), createDepartment);
router.get("/:departmentId/users", protect, authorize("admin", "super_admin", "college_admin", "department_admin"), getDepartmentUsers);
router.post("/:departmentId/users", protect, setAuditContext("DEPARTMENT_USER_INVITE"), authorize("admin", "super_admin", "college_admin", "department_admin"), createDepartmentUser);
router.post("/:departmentId/users/:userId/resend", protect, setAuditContext("DEPARTMENT_USER_INVITE_RESEND"), authorize("admin", "super_admin", "college_admin", "department_admin"), resendDepartmentUserInvitation);

module.exports = router;
