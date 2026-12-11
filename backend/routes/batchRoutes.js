const express = require("express");
const router = express.Router();
const {
  getBatches,
  getBatchById,
  createBatch,
  generateBatchMerkleRoot,
  anchorBatchOnPolygon,
} = require("../controllers/batchController");
const { getStudents } = require("../controllers/studentController");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/roleMiddleware");

router.get(
  "/:batchId/students",
  protect,
  authorize("admin", "super_admin", "college_admin", "department_admin", "department_staff"),
  getStudents
);

router.use(protect);

const batchReaders = ["admin", "super_admin", "college_admin", "department_admin", "department_staff"];

router.route("/").get(authorize(...batchReaders), getBatches).post(authorize("admin", "college_admin", "super_admin"), createBatch);

router.get("/:batchId", authorize(...batchReaders), getBatchById);
router.post("/:batchId/generate-root", authorize("admin", "college_admin", "super_admin"), generateBatchMerkleRoot);
router.post("/:batchId/generate-merkle", authorize("admin", "college_admin", "super_admin"), generateBatchMerkleRoot);
router.post("/:batchId/anchor", authorize("admin", "college_admin", "super_admin"), anchorBatchOnPolygon);

module.exports = router;
