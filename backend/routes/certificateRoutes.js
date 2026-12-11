const express = require("express");
const router = express.Router();
const {
  prepareIssuance,
  confirmIssuance,
  getCertificates,
  getCertificateById,
  approveCertificate,
  rejectCertificate,
  downloadCertificatePdf,
  revokeCertificate,
  supersedeCertificate,
} = require("../controllers/certificateController");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/roleMiddleware");

function auditMutation(action, resourceType = "certificate", getResourceId = (req) => req.params.id || req.body?.certificateId || "") {
  return (req, res, next) => {
    req.auditAction = action;
    req.auditResourceType = resourceType;
    req.auditResourceId = getResourceId(req);
    next();
  };
}

router.use(protect);

router.get("/", authorize("admin", "super_admin", "college_admin", "department_admin", "department_staff", "student"), getCertificates);
router.get("/:id/pdf", authorize("admin", "super_admin", "college_admin", "department_admin", "department_staff", "student"), downloadCertificatePdf);
router.post("/:id/approve", auditMutation("CERTIFICATE_APPROVE"), authorize("admin", "super_admin", "college_admin", "department_admin"), approveCertificate);
router.post("/:id/reject", auditMutation("CERTIFICATE_REJECT"), authorize("admin", "super_admin", "college_admin", "department_admin"), rejectCertificate);
router.get("/:id", authorize("admin", "super_admin", "college_admin", "department_admin", "department_staff", "student"), getCertificateById);

router.post("/prepare", auditMutation("CERTIFICATE_PREPARE", "certificate", (req) => req.body?.certificateId || ""), authorize("admin", "college_admin", "super_admin", "department_admin", "department_staff"), prepareIssuance);
router.post("/confirm", auditMutation("CERTIFICATE_ISSUE"), authorize("admin", "college_admin", "super_admin", "department_admin"), confirmIssuance);
router.post("/:id/revoke", auditMutation("CERTIFICATE_REVOKE"), authorize("admin", "college_admin", "super_admin", "department_admin"), revokeCertificate);
router.post("/:id/supersede", auditMutation("CERTIFICATE_SUPERSEDE"), authorize("admin", "college_admin", "super_admin", "department_admin"), supersedeCertificate);

module.exports = router;
