const express = require("express");
const router = express.Router();
const {
  getCourses,
  getCourseById,
  createCourse,
  updateCourse,
  deleteCourse,
} = require("../controllers/courseController");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/roleMiddleware");
const { getBatches } = require("../controllers/batchController");

router.use(protect);

const courseReaders = ["admin", "super_admin", "college_admin", "department_admin", "department_staff"];
router.get("/:courseId/batches", authorize(...courseReaders), getBatches);

router
  .route("/")
  .get(authorize(...courseReaders), getCourses)
  .post(authorize("admin", "college_admin", "super_admin"), createCourse);

router
  .route("/:id")
  .get(authorize(...courseReaders), getCourseById)
  .put(authorize("admin", "college_admin", "super_admin"), updateCourse)
  .delete(authorize("admin", "college_admin", "super_admin"), deleteCourse);

module.exports = router;
