const express = require("express");
const router = express.Router();
const {
  getStudents,
  getStudentById,
  createStudent,
  importStudentsCsv,
  updateStudent,
  deleteStudent,
} = require("../controllers/studentController");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/roleMiddleware");

const studentAdministrators = ["admin", "super_admin", "college_admin"];
const studentDirectoryRoles = [...studentAdministrators, "department_admin", "department_staff"];
const studentManagers = [...studentAdministrators, "department_admin"];

router.use(protect);

router.post("/import", authorize(...studentManagers), importStudentsCsv);

router
  .route("/")
  .get(authorize(...studentDirectoryRoles), getStudents)
  .post(authorize(...studentManagers), createStudent);

router
  .route("/:id")
  .get(authorize(...studentDirectoryRoles, "student"), getStudentById)
  .put(authorize(...studentManagers, "student"), updateStudent)
  .delete(authorize(...studentAdministrators), deleteStudent);

module.exports = router;
