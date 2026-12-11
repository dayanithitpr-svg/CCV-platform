const mongoose = require("mongoose");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const Certificate = require("../models/Certificate");
const Student = require("../models/Student");
const Course = require("../models/Course");
const College = require("../models/College");
const { generateCertificateHash } = require("../services/hashService");
const { generateCertificatePDF } = require("../services/pdfService");
const { generateQRCodeDataURI, getPublicVerificationUrl } = require("../services/qrService");
const blockchainService = require("../services/blockchainService");
const {
  issueCertificateOnChain,
  verifyCertificateOnChain,
  revokeCertificateOnChain,
  verifyRevocationOnChain,
} = blockchainService;
const { combineQueries, getStudentAccessScope } = require("../utils/studentAccess");
const { getLifecycleStatus, setLifecycleStatus } = require("../services/certificateLifecycle");
const {
  belongsToAuthenticatedCollege,
  belongsToAuthenticatedDepartment,
  getAuthenticatedCollegeId,
  getAuthenticatedDepartmentId,
} = require("../utils/collegeScope");

const CERTIFICATE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const ISSUANCE_LOCK_MS = 2 * 60 * 1000;

function publicCertificateDto(certificate) {
  const dto = typeof certificate?.toObject === "function" ? certificate.toObject() : { ...certificate };
  delete dto.issuanceOperationId;
  delete dto.issuanceLockExpiresAt;
  dto.pdfUrl = certificate?.certificateId
    ? `/api/certificates/${encodeURIComponent(certificate.certificateId)}/pdf`
    : "";
  return dto;
}

async function getCertificateStudentScope(req) {
  const scope = getStudentAccessScope(req, { allowStudent: true });
  if (!scope) return null;
  if (scope.kind === "student") return { student: scope.studentId };
  if (scope.kind === "college") {
    const students = await Student.find({ college: scope.collegeId }, "_id");
    return { student: { $in: students.map((student) => student._id) } };
  }
  if (scope.kind === "department") {
    const students = await Student.find({ departmentRef: scope.departmentId }, "_id");
    return { student: { $in: students.map((student) => student._id) } };
  }
  return {};
}

async function findCertificateForUser(req, identifier, { includeIssuanceLock = false } = {}) {
  const studentScope = await getCertificateStudentScope(req);
  if (!studentScope) return null;
  const value = String(identifier || "").trim();
  if (!value) return null;
  const identifierFilter = mongoose.Types.ObjectId.isValid(value)
    ? { $or: [{ _id: value }, { certificateId: value }] }
    : { certificateId: value };
  const query = Certificate.findOne(combineQueries(studentScope, identifierFilter));
  if (includeIssuanceLock && typeof query.select === "function") {
    query.select("+issuanceLockExpiresAt");
  }
  return query
    .populate({ path: "student", select: "_id name email registerNumber college departmentRef" })
    .populate({ path: "course", select: "_id courseId courseName name college department" });
}

function isCertificateRequester(certificate, user) {
  const requesterId = certificate?.requestedBy?._id || certificate?.requestedBy;
  return requesterId != null && user?._id != null && String(requesterId) === String(user._id);
}

function resolveCertificatePdfPath(pdfUrl) {
  if (typeof pdfUrl !== "string") return null;
  const privateRoot = path.resolve(__dirname, "../private-uploads");
  const legacyRoot = path.resolve(__dirname, "../uploads");
  let root;
  if (pdfUrl.startsWith("/private-uploads/")) root = privateRoot;
  else if (pdfUrl.startsWith("/uploads/cert_") && /^\/uploads\/cert_[A-Za-z0-9_-]+\.pdf$/.test(pdfUrl)) root = legacyRoot;
  else return null;

  const filename = path.basename(pdfUrl);
  if (!/^cert_[A-Za-z0-9_-]+\.pdf$/.test(filename)) return null;
  const fullPath = path.resolve(root, filename);
  return fullPath.startsWith(`${root}${path.sep}`) && fs.existsSync(fullPath) ? fullPath : null;
}

function sendCertificatePdf(res, certificate, { publicAccess = false } = {}) {
  const filePath = resolveCertificatePdfPath(certificate.pdfUrl);
  if (!filePath) return res.status(404).json({ success: false, message: "Certificate document is unavailable." });
  const actualPdfHash = crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
  if (!certificate.pdfSha256 || actualPdfHash !== String(certificate.pdfSha256).toLowerCase()) {
    return res.status(409).json({ success: false, message: "Certificate document integrity check failed." });
  }
  res.set("Cache-Control", "no-store");
  res.set("X-Content-Type-Options", "nosniff");
  return res.download(filePath, `${certificate.certificateId}.pdf`, (error) => {
    if (error && !res.headersSent) {
      res.status(404).json({ success: false, message: "Certificate document is unavailable." });
    }
  });
}

function isCertificatePdfIntact(certificate) {
  const filePath = resolveCertificatePdfPath(certificate?.pdfUrl);
  if (!filePath || !/^[a-f0-9]{64}$/i.test(certificate?.pdfSha256 || "")) return false;
  const actualHash = crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
  return actualHash === certificate.pdfSha256.toLowerCase();
}

function safeSearch(value) {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().slice(0, 100);
}

// @desc Prepare certificate payload and calculate canonical hash
// @route POST /api/certificates/prepare
const prepareIssuance = async (req, res, next) => {
  let generatedDraftPdfPath = null;
  let certificateCreated = false;
  try {
    const { studentId, courseId, certificateId, grade, completionDate, certificateType, institutionId } = req.body || {};
    const normalizedCertificateId = typeof certificateId === "string" ? certificateId.trim() : "";

    if (typeof studentId !== "string" || !mongoose.Types.ObjectId.isValid(studentId) ||
        typeof courseId !== "string" || !mongoose.Types.ObjectId.isValid(courseId) ||
        typeof certificateId !== "string" || !CERTIFICATE_ID_PATTERN.test(normalizedCertificateId) ||
        typeof grade !== "string" || !grade.trim() || grade.trim().length > 40 ||
        typeof completionDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(completionDate) ||
        Number.isNaN(Date.parse(`${completionDate}T00:00:00.000Z`)) ||
        new Date(`${completionDate}T00:00:00.000Z`).toISOString().slice(0, 10) !== completionDate ||
        [certificateType, institutionId]
          .some((value) => value !== undefined && typeof value !== "string")) {
      return res.status(400).json({
        success: false,
        message: "Provide valid student, course, certificate ID, grade, and completion date values.",
      });
    }
    if (req.body?.customPdfBase64 !== undefined) {
      return res.status(400).json({
        success: false,
        message: "Certificate PDFs are generated from verified academic records and cannot be supplied by the client.",
      });
    }

    const existing = await Certificate.findOne({ certificateId: normalizedCertificateId });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: "This certificate identifier has already been used.",
      });
    }

    const [studentObj, courseObj] = await Promise.all([
      Student.findById(studentId),
      Course.findById(courseId),
    ]);
    if (!studentObj) {
      return res.status(404).json({ success: false, message: "Student record not found" });
    }
    if (!courseObj) {
      return res.status(404).json({ success: false, message: "Course record not found" });
    }

    const studentCollegeId = studentObj.college?._id || studentObj.college;
    const courseCollegeId = courseObj.college?._id || courseObj.college;
    if (!studentCollegeId || !courseCollegeId || String(studentCollegeId) !== String(courseCollegeId)) {
      return res.status(400).json({ success: false, message: "Student and course must belong to the same assigned college." });
    }
    const studentDepartmentId = studentObj.departmentRef?._id || studentObj.departmentRef;
    const courseDepartmentId = courseObj.department?._id || courseObj.department;
    const studentCourseId = studentObj.courseRef?._id || studentObj.courseRef;
    if (studentCourseId && String(studentCourseId) !== String(courseObj._id)) {
      return res.status(400).json({ success: false, message: "Selected course is not the student's assigned course." });
    }
    if (courseObj.status && courseObj.status !== "ACTIVE") {
      return res.status(400).json({ success: false, message: "Inactive courses cannot be used for certificate preparation." });
    }
    if (studentDepartmentId && courseDepartmentId && String(studentDepartmentId) !== String(courseDepartmentId)) {
      return res.status(400).json({ success: false, message: "Student and course must belong to the same department." });
    }
    const college = await College.findById(studentCollegeId).select("collegeName");
    if (!college) {
      return res.status(400).json({ success: false, message: "Student college assignment is invalid." });
    }

    if (req.user.role === "college_admin") {
      const ownCollegeId = req.user.collegeRef?._id || req.user.collegeRef;
      if (!ownCollegeId || String(studentCollegeId) !== String(ownCollegeId)) {
        return res.status(403).json({
          success: false,
          message: "Access forbidden. Student or course belongs to another college.",
        });
      }
    }
    if (["department_admin", "department_staff"].includes(req.user.role)) {
      const ownDepartmentId = req.user.departmentRef?._id || req.user.departmentRef;
      if (!ownDepartmentId ||
          String(studentDepartmentId || "") !== String(ownDepartmentId) ||
          String(courseDepartmentId || "") !== String(ownDepartmentId)) {
        return res.status(403).json({
          success: false,
          message: "Access forbidden. Student and course must belong to your assigned department.",
        });
      }
    }

    const instName = college.collegeName;

    // 1. Calculate deterministic SHA-256 hash
    const canonicalHash = generateCertificateHash({
      certificateId: normalizedCertificateId,
      studentId: studentObj.registerNumber || studentObj.studentId,
      courseId: courseObj.courseId || courseObj._id,
      grade,
      completionDate,
      institutionId: instName,
    });

    // 2. Generate QR Code verification URL
    const qrDataUri = await generateQRCodeDataURI(normalizedCertificateId);
    const qrVerificationUrl = getPublicVerificationUrl(normalizedCertificateId);

    const pdfUrl = await generateCertificatePDF({
      certificateId: normalizedCertificateId,
      studentName: studentObj.name,
      courseName: courseObj.courseName || courseObj.name,
      grade: grade.trim(),
      completionDate,
      institutionName: instName,
      certificateHash: canonicalHash,
      statusLabel: "PENDING APPROVAL — NOT ISSUED",
    });
    const pdfPath = resolveCertificatePdfPath(pdfUrl);
    if (!pdfPath) throw new Error("Generated certificate PDF path is invalid.");
    generatedDraftPdfPath = pdfPath;
    const pdfSha256 = crypto.createHash("sha256").update(await fs.promises.readFile(pdfPath)).digest("hex");

    const cert = await Certificate.create({
      certificateId: normalizedCertificateId,
      student: studentId,
      course: courseId,
      grade: grade.trim(),
      completionDate,
      institutionId: instName,
      certificateType: certificateType?.trim().slice(0, 80) || "Certificate of Completion",
      certificateHash: canonicalHash,
      pdfSha256,
      pdfUrl,
      qrVerificationUrl,
      status: "PENDING",
      lifecycleStatus: "PENDING_APPROVAL",
      verificationStatus: "PENDING",
      requestedBy: req.user._id,
    });
    certificateCreated = true;
    req.auditAction = "CERTIFICATE_PREPARE";
    req.auditResourceType = "certificate";
    req.auditResourceId = cert.certificateId;

    res.json({
      success: true,
      message: "Certificate hash and PDF prepared successfully",
      data: {
        certificateId: cert.certificateId,
        certificateHash: cert.certificateHash,
        studentName: studentObj.name,
        courseName: courseObj.courseName || courseObj.name,
        grade: cert.grade,
        completionDate: cert.completionDate,
        pdfUrl: `/api/certificates/${encodeURIComponent(cert.certificateId)}/pdf`,
        qrDataUri,
        qrVerificationUrl: cert.qrVerificationUrl,
      },
    });
  } catch (err) {
    if (!certificateCreated && generatedDraftPdfPath) {
      await fs.promises.unlink(generatedDraftPdfPath).catch(() => {});
    }
    if (err?.code === 11000) {
      return res.status(409).json({ success: false, message: "This certificate identifier has already been used." });
    }
    next(err);
  }
};

// @desc Approve a prepared certificate
// @route POST /api/certificates/:id/approve
const approveCertificate = async (req, res, next) => {
  try {
    const cert = await findCertificateForUser(req, req.params.id);
    if (!cert) return res.status(404).json({ success: false, message: "Certificate record not found" });
    if (req.user.role === "college_admin") {
      const studentCollegeId = cert.student?.college?._id || cert.student?.college;
      const ownCollegeId = req.user.collegeRef?._id || req.user.collegeRef;
      if (!studentCollegeId || !ownCollegeId || String(studentCollegeId) !== String(ownCollegeId)) {
        return res.status(404).json({ success: false, message: "Certificate record not found" });
      }
    }
    if (!cert.requestedBy) {
      return res.status(409).json({
        success: false,
        message: "Certificate requester identity is missing; manual review is required.",
      });
    }
    if (isCertificateRequester(cert, req.user)) {
      return res.status(403).json({ success: false, message: "The certificate requester cannot review their own certificate." });
    }
    if (getLifecycleStatus(cert) !== "PENDING_APPROVAL") {
      return res.status(409).json({ success: false, message: "Only certificates pending approval can be approved." });
    }
    req.auditAction = "CERTIFICATE_APPROVE";
    req.auditResourceType = "certificate";
    req.auditResourceId = cert.certificateId;
    const pendingCondition = cert.lifecycleStatus
      ? { lifecycleStatus: "PENDING_APPROVAL" }
      : { lifecycleStatus: { $exists: false }, status: "PENDING" };
    const approved = await Certificate.findOneAndUpdate(
      { _id: cert._id, ...pendingCondition, requestedBy: { $exists: true, $nin: [null, req.user._id] } },
      {
        $set: {
          lifecycleStatus: "APPROVED",
          status: "PENDING",
          verificationStatus: "PENDING",
          approvedBy: req.user._id,
          approvedAt: new Date(),
          rejectedBy: null,
          rejectedAt: null,
          rejectionReason: "",
        },
      },
      { returnDocument: "after", runValidators: true }
    );
    if (!approved) {
      return res.status(409).json({ success: false, message: "Certificate approval or rejection was already processed." });
    }
    return res.json({ success: true, message: "Certificate approved.", data: publicCertificateDto(approved) });
  } catch (err) {
    next(err);
  }
};

// @desc Reject a prepared certificate
// @route POST /api/certificates/:id/reject
const rejectCertificate = async (req, res, next) => {
  try {
    const reason = req.body?.reason;
    if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
      return res.status(400).json({ success: false, message: "A rejection reason of at most 500 characters is required." });
    }
    const cert = await findCertificateForUser(req, req.params.id);
    if (!cert) return res.status(404).json({ success: false, message: "Certificate record not found" });
    if (!cert.requestedBy) {
      return res.status(409).json({
        success: false,
        message: "Certificate requester identity is missing; manual review is required.",
      });
    }
    if (isCertificateRequester(cert, req.user)) {
      return res.status(403).json({ success: false, message: "The certificate requester cannot review their own certificate." });
    }
    if (getLifecycleStatus(cert) !== "PENDING_APPROVAL") {
      return res.status(409).json({ success: false, message: "Only certificates pending approval can be rejected." });
    }
    req.auditAction = "CERTIFICATE_REJECT";
    req.auditResourceType = "certificate";
    req.auditResourceId = cert.certificateId;
    const pendingCondition = cert.lifecycleStatus
      ? { lifecycleStatus: "PENDING_APPROVAL" }
      : { lifecycleStatus: { $exists: false }, status: "PENDING" };
    const rejected = await Certificate.findOneAndUpdate(
      { _id: cert._id, ...pendingCondition, requestedBy: { $exists: true, $nin: [null, req.user._id] } },
      {
        $set: {
          lifecycleStatus: "REJECTED",
          status: "PENDING",
          verificationStatus: "INVALID",
          approvedBy: null,
          approvedAt: null,
          rejectedBy: req.user._id,
          rejectedAt: new Date(),
          rejectionReason: reason.trim(),
        },
      },
      { returnDocument: "after", runValidators: true }
    );
    if (!rejected) {
      return res.status(409).json({ success: false, message: "Certificate approval or rejection was already processed." });
    }
    return res.json({ success: true, message: "Certificate rejected.", data: publicCertificateDto(rejected) });
  } catch (err) {
    next(err);
  }
};

// @desc Confirm certificate issuance with a verified on-chain receipt
// @route POST /api/certificates/confirm
const confirmIssuance = async (req, res, next) => {
  let generatedFinalPdfPath = null;
  let certificateFinalized = false;
  try {
    const certificateId = req.body?.certificateId;
    if (typeof certificateId !== "string" || !CERTIFICATE_ID_PATTERN.test(certificateId.trim())) {
      return res.status(400).json({ success: false, message: "Please provide a valid certificate identifier." });
    }

    let cert = await findCertificateForUser(req, certificateId.trim(), { includeIssuanceLock: true });
    if (!cert) return res.status(404).json({ success: false, message: "Certificate record not found" });
    req.auditAction = "CERTIFICATE_ISSUE";
    req.auditResourceType = "certificate";
    req.auditResourceId = cert.certificateId;

    const lifecycleStatus = getLifecycleStatus(cert);
    if (lifecycleStatus === "ISSUED") {
      return res.status(409).json({ success: false, message: "Certificate is already issued." });
    }
    if (!["APPROVED", "PENDING_BLOCKCHAIN", "FAILED"].includes(lifecycleStatus)) {
      return res.status(409).json({ success: false, message: "Certificate must be approved before issuance." });
    }

    const expectedCertificateHash = generateCertificateHash({
      certificateId: cert.certificateId,
      studentId: cert.student?.registerNumber || cert.student?.studentId,
      courseId: cert.course?.courseId || cert.course?._id,
      grade: cert.grade,
      completionDate: cert.completionDate,
      institutionId: cert.institutionId,
    });
    if (expectedCertificateHash.toLowerCase() !== String(cert.certificateHash || "").toLowerCase() ||
        !isCertificatePdfIntact(cert)) {
      return res.status(409).json({
        success: false,
        message: "The approved certificate record or prepared PDF failed its integrity check.",
      });
    }

    const operationId = crypto.randomUUID();
    const lockNow = new Date();
    const lockExpiresAt = new Date(lockNow.getTime() + ISSUANCE_LOCK_MS);
    const lockFilter = lifecycleStatus === "PENDING_BLOCKCHAIN"
      ? {
          _id: cert._id,
          lifecycleStatus: "PENDING_BLOCKCHAIN",
          $or: [
            { issuanceLockExpiresAt: { $lte: lockNow } },
            { issuanceLockExpiresAt: { $exists: false } },
            { issuanceLockExpiresAt: null },
          ],
        }
      : {
        _id: cert._id,
        $or: [
          { lifecycleStatus },
          { lifecycleStatus: { $exists: false }, status: cert.status },
        ],
      };
    const lockUpdate = lifecycleStatus === "PENDING_BLOCKCHAIN"
      ? { $set: { issuanceOperationId: operationId, issuanceLockExpiresAt: lockExpiresAt } }
      : {
        $set: {
          lifecycleStatus: "PENDING_BLOCKCHAIN",
          status: "PENDING",
          verificationStatus: "PENDING",
          issuanceOperationId: operationId,
          issuanceLockExpiresAt: lockExpiresAt,
        },
      };
    const lock = await Certificate.findOneAndUpdate(lockFilter, lockUpdate, { returnDocument: "after" });
    if (!lock) {
      return res.status(lifecycleStatus === "PENDING_BLOCKCHAIN" ? 202 : 409).json({
        success: false,
        message: lifecycleStatus === "PENDING_BLOCKCHAIN"
          ? "An issuance operation is already being reconciled. Retry after its reconciliation window."
          : "Certificate issuance is already being processed.",
        data: { certificateId: cert.certificateId, lifecycleStatus },
      });
    }
    cert = await findCertificateForUser(req, certificateId.trim(), { includeIssuanceLock: true });
    if (!cert) return res.status(404).json({ success: false, message: "Certificate record not found" });

    const operationFilter = {
      _id: cert._id,
      lifecycleStatus: "PENDING_BLOCKCHAIN",
      issuanceOperationId: operationId,
    };

    let chainResult;
    try {
      chainResult = cert.transactionHash
        ? await verifyCertificateOnChain(cert.certificateId, cert.certificateHash, cert.transactionHash)
        : await issueCertificateOnChain(cert.certificateId, cert.certificateHash);
    } catch (error) {
      if (error?.code === "BLOCKCHAIN_CONFIRMATION_PENDING" ||
          (error?.transactionHash && error.code !== "BLOCKCHAIN_TRANSACTION_REVERTED")) {
        const pendingFields = {
          verificationStatus: "PENDING",
          issuanceLockExpiresAt: new Date(0),
        };
        if (error.transactionHash) pendingFields.transactionHash = error.transactionHash;
        await Certificate.findOneAndUpdate(operationFilter, { $set: pendingFields }, { returnDocument: "after" }).catch(() => null);
        return res.status(202).json({
          success: false,
          message: "The blockchain transaction is awaiting reconciliation. No issued certificate is being reported.",
          data: { certificateId: cert.certificateId, lifecycleStatus: cert.lifecycleStatus, verificationStatus: cert.verificationStatus },
        });
      }
      const failedFields = {
        lifecycleStatus: "FAILED",
        status: "PENDING",
        verificationStatus: "BLOCKCHAIN_UNAVAILABLE",
        issuanceLockExpiresAt: null,
      };
      if (error?.code === "BLOCKCHAIN_TRANSACTION_REVERTED") failedFields.transactionHash = "";
      await Certificate.findOneAndUpdate(operationFilter, {
        $set: failedFields,
        $unset: { issuanceOperationId: 1 },
      }, { returnDocument: "after" }).catch(() => null);
      return res.status(502).json({
        success: false,
        message: "Blockchain issuance could not be confirmed. The certificate remains unavailable for public verification.",
        data: { certificateId: cert.certificateId, lifecycleStatus: "FAILED", verificationStatus: "BLOCKCHAIN_UNAVAILABLE" },
      });
    }

    if (!chainResult.isHashMatching) {
      await Certificate.findOneAndUpdate(operationFilter, {
        $set: { lifecycleStatus: "FAILED", status: "PENDING", verificationStatus: "INVALID", issuanceLockExpiresAt: null },
        $unset: { issuanceOperationId: 1 },
      }, { returnDocument: "after" });
      return res.status(409).json({ success: false, message: "On-chain certificate hash does not match the approved record." });
    }
    if (chainResult.isRevoked || !chainResult.isValid) {
      await Certificate.findOneAndUpdate(operationFilter, {
        $set: { lifecycleStatus: "REVOKED", status: "REVOKED", verificationStatus: "REVOKED", issuanceLockExpiresAt: null },
        $unset: { issuanceOperationId: 1 },
      }, { returnDocument: "after" });
      return res.status(409).json({ success: false, message: "The on-chain certificate is revoked and cannot be issued." });
    }

    const confirmedTransactionHash = chainResult.transactionHash || cert.transactionHash;
    const confirmedBlockNumber = chainResult.blockNumber || cert.blockNumber || 0;
    const confirmedIssuerAddress = chainResult.issuerAddress || cert.issuerAddress || "";
    if (!confirmedTransactionHash || !confirmedBlockNumber) {
      await Certificate.findOneAndUpdate(operationFilter, {
        $set: {
          transactionHash: confirmedTransactionHash,
          blockNumber: confirmedBlockNumber,
          issuerAddress: confirmedIssuerAddress,
          verificationStatus: "PENDING",
          issuanceLockExpiresAt: new Date(0),
        },
      }, { returnDocument: "after" });
      return res.status(202).json({ success: false, message: "The blockchain transaction is awaiting a confirmed receipt.", data: { certificateId: cert.certificateId, lifecycleStatus: "PENDING_BLOCKCHAIN" } });
    }

    const receiptSaved = await Certificate.findOneAndUpdate(operationFilter, {
      $set: {
        transactionHash: confirmedTransactionHash,
        blockNumber: confirmedBlockNumber,
        issuerAddress: confirmedIssuerAddress,
        issuanceLockExpiresAt: new Date(Date.now() + ISSUANCE_LOCK_MS),
      },
    }, { returnDocument: "after" });
    if (!receiptSaved) {
      return res.status(409).json({ success: false, message: "Certificate state changed before issuance could be finalized." });
    }
    const previousPdfPath = resolveCertificatePdfPath(cert.pdfUrl);
    const finalPdfUrl = await generateCertificatePDF({
      certificateId: cert.certificateId,
      studentName: cert.student.name,
      courseName: cert.course.courseName || cert.course.name,
      grade: cert.grade,
      completionDate: cert.completionDate,
      institutionName: cert.institutionId,
      certificateHash: cert.certificateHash,
      transactionHash: confirmedTransactionHash,
      statusLabel: "ISSUED — BLOCKCHAIN CONFIRMED",
    });
    const finalPdfPath = resolveCertificatePdfPath(finalPdfUrl);
    if (!finalPdfPath) throw new Error("Generated certificate PDF path is invalid.");
    generatedFinalPdfPath = finalPdfPath;
    const issuanceDate = new Date();
    const finalPdfSha256 = crypto.createHash("sha256").update(await fs.promises.readFile(finalPdfPath)).digest("hex");
    const finalFields = {
      lifecycleStatus: "ISSUED",
      status: "VERIFIED",
      verificationStatus: "VERIFIED",
      transactionHash: confirmedTransactionHash,
      blockNumber: confirmedBlockNumber,
      issuerAddress: confirmedIssuerAddress,
      pdfUrl: finalPdfUrl,
      pdfSha256: finalPdfSha256,
      pdfIssuedAt: issuanceDate,
      issuedAt: issuanceDate,
      issuanceLockExpiresAt: null,
    };
    const finalized = await Certificate.findOneAndUpdate({
      ...operationFilter,
      transactionHash: confirmedTransactionHash,
    }, {
      $set: finalFields,
      $unset: { issuanceOperationId: 1 },
    }, { returnDocument: "after", runValidators: true });
    if (!finalized) {
      await fs.promises.unlink(generatedFinalPdfPath).catch(() => {});
      generatedFinalPdfPath = null;
      return res.status(409).json({ success: false, message: "Certificate state changed before issuance could be finalized." });
    }
    Object.assign(cert, finalFields);
    certificateFinalized = true;
    if (previousPdfPath && previousPdfPath !== finalPdfPath) {
      await fs.promises.unlink(previousPdfPath).catch(() => {});
    }

    return res.json({
      success: true,
      message: "Certificate issued after blockchain receipt and event verification.",
      data: publicCertificateDto(cert),
    });
  } catch (err) {
    if (!certificateFinalized && generatedFinalPdfPath) {
      await fs.promises.unlink(generatedFinalPdfPath).catch(() => {});
    }
    next(err);
  }
};

const downloadCertificatePdf = async (req, res, next) => {
  try {
    const cert = await findCertificateForUser(req, req.params.id);
    if (!cert) return res.status(404).json({ success: false, message: "Certificate document not found." });
    const lifecycleStatus = getLifecycleStatus(cert);
    if (["REJECTED", "REVOKED", "SUPERSEDED"].includes(lifecycleStatus) ||
        (req.user.role === "student" && lifecycleStatus !== "ISSUED")) {
      return res.status(404).json({ success: false, message: "Certificate document not found." });
    }
    if (lifecycleStatus === "ISSUED") {
      if (cert.status !== "VERIFIED" || cert.verificationStatus !== "VERIFIED") {
        return res.status(404).json({ success: false, message: "Certificate document not found." });
      }
      try {
        const chainState = await verifyCertificateOnChain(
          cert.certificateId,
          cert.certificateHash,
          cert.transactionHash
        );
        if (chainState.isRevoked || !chainState.isValid || !chainState.isHashMatching) {
          return res.status(404).json({ success: false, message: "Certificate document not found." });
        }
      } catch {
        return res.status(503).json({
          success: false,
          message: "Certificate document is unavailable while blockchain verification is pending.",
        });
      }
    }
    return sendCertificatePdf(res, cert);
  } catch (err) {
    next(err);
  }
};

const downloadPublicCertificatePdf = async (req, res, next) => {
  try {
    if (!req.user) return res.status(404).json({ success: false, message: "Certificate document not found." });
    const certificateId = String(req.params.certificateId || "").trim();
    if (!CERTIFICATE_ID_PATTERN.test(certificateId)) {
      return res.status(404).json({ success: false, message: "Certificate document not found." });
    }
    const cert = await findCertificateForUser(req, certificateId);
    if (!cert || getLifecycleStatus(cert) !== "ISSUED" || cert.status !== "VERIFIED" ||
        cert.verificationStatus !== "VERIFIED" || !cert.pdfIssuedAt ||
        !/^0x[a-f0-9]{64}$/i.test(cert.transactionHash || "") || !Number.isSafeInteger(cert.blockNumber) || cert.blockNumber <= 0) {
      return res.status(404).json({ success: false, message: "Certificate document not found." });
    }
    try {
      const chainState = await verifyCertificateOnChain(cert.certificateId, cert.certificateHash, cert.transactionHash);
      if (!chainState.isValid || !chainState.isHashMatching) {
        return res.status(404).json({ success: false, message: "Certificate document not found." });
      }
    } catch {
      return res.status(503).json({ success: false, message: "Certificate document is unavailable while blockchain verification is pending." });
    }
    return sendCertificatePdf(res, cert, { publicAccess: true });
  } catch (err) {
    next(err);
  }
};

// @desc Get list of certificates
// @route GET /api/certificates
const getCertificates = async (req, res, next) => {
  try {
    const search = safeSearch(req.query.search);
    const { status, studentId, courseId } = req.query;
    const lifecycleStatuses = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PENDING_BLOCKCHAIN", "ISSUED", "REVOKED", "REJECTED", "FAILED", "SUPERSEDED"];
    const legacyStatuses = ["PENDING", "VERIFIED", "REVOKED", "SUPERSEDED"];
    if (status !== undefined && ![...lifecycleStatuses, ...legacyStatuses].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid certificate status." });
    }
    if (studentId !== undefined && (typeof studentId !== "string" || !mongoose.Types.ObjectId.isValid(studentId))) {
      return res.status(400).json({ success: false, message: "Invalid student reference." });
    }
    if (courseId !== undefined && (typeof courseId !== "string" || !mongoose.Types.ObjectId.isValid(courseId))) {
      return res.status(400).json({ success: false, message: "Invalid course reference." });
    }
    const scope = getStudentAccessScope(req, { allowStudent: true });
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to access certificates." });
    }
    let query = {};

    if (scope.kind === "student") {
      query.student = scope.studentId;
    } else if (scope.kind === "college") {
      if (studentId) {
        const studentInCollege = await Student.exists({ _id: studentId, college: scope.collegeId });
        if (!studentInCollege) {
          return res.status(404).json({ success: false, message: "Student record not found" });
        }
        query.student = studentId;
      } else {
      const scopedStudents = await Student.find(
        { college: scope.collegeId },
        "_id"
      );
      query.student = { $in: scopedStudents.map((student) => student._id) };
      }
    } else if (scope.kind === "department") {
      if (studentId) {
        if (!mongoose.Types.ObjectId.isValid(studentId)) {
          return res.status(404).json({ success: false, message: "Student record not found" });
        }
        const studentInDepartment = await Student.exists({ _id: studentId, departmentRef: scope.departmentId });
        if (!studentInDepartment) {
          return res.status(404).json({ success: false, message: "Student record not found" });
        }
        query.student = studentId;
      } else {
        const scopedStudents = await Student.find({ departmentRef: scope.departmentId }, "_id");
        query.student = { $in: scopedStudents.map((student) => student._id) };
      }
    } else if (studentId) {
      query.student = studentId;
    }

    if (courseId) {
      if (!mongoose.Types.ObjectId.isValid(courseId)) {
        return res.status(400).json({ success: false, message: "Invalid course reference." });
      }
      query.course = courseId;
    }
    if (status) {
      if (status === "ISSUED") {
        query.$or = [
          { lifecycleStatus: "ISSUED" },
          { lifecycleStatus: { $exists: false }, status: "VERIFIED" },
        ];
      } else if (["REVOKED", "SUPERSEDED"].includes(status)) {
        query.$or = [
          { lifecycleStatus: status },
          { lifecycleStatus: { $exists: false }, status },
        ];
      } else if (lifecycleStatuses.includes(status)) {
        query.lifecycleStatus = status;
      } else {
        query.status = status;
      }
    }

    let certs = await Certificate.find(query)
      .populate({ path: "student", select: "name" })
      .populate({ path: "course", select: "courseName name" })
      .sort({ createdAt: -1 });

    if (search) {
      const searchLower = search;
      certs = certs.filter(
        (c) =>
          c.certificateId.toLowerCase().includes(searchLower) ||
          (c.student && c.student.name.toLowerCase().includes(searchLower)) ||
          (c.course && c.course.name.toLowerCase().includes(searchLower))
      );
    }

    res.json({ success: true, count: certs.length, data: certs.map(publicCertificateDto) });
  } catch (err) {
    return res.status(500).json({ success: false, message: "Certificate records could not be loaded." });
  }
};

// @desc Get single certificate details
// @route GET /api/certificates/:id
const getCertificateById = async (req, res, next) => {
  try {
    const scope = getStudentAccessScope(req, { allowStudent: true });
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to access certificates." });
    }

    let studentScope = {};
    if (scope.kind === "student") {
      studentScope = { student: scope.studentId };
    } else if (scope.kind === "college") {
      const scopedStudents = await Student.find({ college: scope.collegeId }, "_id");
      studentScope = { student: { $in: scopedStudents.map((student) => student._id) } };
    } else if (scope.kind === "department") {
      const scopedStudents = await Student.find({ departmentRef: scope.departmentId }, "_id");
      studentScope = { student: { $in: scopedStudents.map((student) => student._id) } };
    }

    const identifier = String(req.params.id || "").trim();
    const identifierFilter = mongoose.Types.ObjectId.isValid(identifier)
      ? { $or: [{ _id: identifier }, { certificateId: identifier }] }
      : { certificateId: identifier };
    const cert = await Certificate.findOne(combineQueries(studentScope, identifierFilter))
      .populate({ path: "student", select: "name" })
      .populate({ path: "course", select: "courseName name" });

    if (!cert) {
      return res.status(404).json({ success: false, message: "Certificate not found" });
    }

    const previousCertificate = await Certificate.findOne(combineQueries(studentScope, {
      supersededByCertificateId: cert.certificateId,
    })).select("certificateId");
    const data = publicCertificateDto(cert);
    data.supersedesCertificateId = previousCertificate?.certificateId || "";
    res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: "Certificate details could not be loaded." });
  }
};

const supersedeCertificate = async (req, res, next) => {
  try {
    const replacementId = typeof req.body?.replacementCertificateId === "string"
      ? req.body.replacementCertificateId.trim()
      : "";
    if (!CERTIFICATE_ID_PATTERN.test(replacementId)) {
      return res.status(400).json({ success: false, message: "A valid replacement certificate identifier is required." });
    }

    const cert = await findCertificateForUser(req, req.params.id);
    const replacement = await findCertificateForUser(req, replacementId);
    if (!cert || !replacement) return res.status(404).json({ success: false, message: "Certificate record not found." });
    if (String(cert._id) === String(replacement._id)) {
      return res.status(400).json({ success: false, message: "A certificate cannot supersede itself." });
    }

    const currentStatus = getLifecycleStatus(cert);
    const replacementStatus = getLifecycleStatus(replacement);
    if (currentStatus === "SUPERSEDED" && cert.supersededByCertificateId === replacement.certificateId) {
      if (cert.supersessionStatus === "CONFIRMED" && cert.supersessionTransactionHash) {
        try {
          const chainState = await blockchainService.verifySupersessionOnChain(
            cert.certificateId,
            replacement.certificateId,
            cert.supersessionTransactionHash
          );
          if (!chainState.success || chainState.pending) {
            return res.status(202).json({ success: false, message: "Certificate supersession is awaiting blockchain reconciliation." });
          }
        } catch {
          return res.status(503).json({ success: false, message: "Certificate supersession could not be confirmed on the configured blockchain." });
        }
      }
      return res.json({ success: true, alreadySuperseded: true, data: publicCertificateDto(cert) });
    }
    if (currentStatus !== "ISSUED" || cert.status !== "VERIFIED") {
      return res.status(409).json({ success: false, message: "Only an issued certificate can be superseded." });
    }
    if (replacementStatus !== "ISSUED" || replacement.status !== "VERIFIED") {
      return res.status(409).json({ success: false, message: "The replacement certificate must already be issued." });
    }

    const referenceId = (value) => String(value?._id || value || "");
    if (referenceId(cert.student) !== referenceId(replacement.student) ||
        referenceId(cert.course) !== referenceId(replacement.course)) {
      return res.status(409).json({ success: false, message: "The replacement must belong to the same student and course." });
    }

    req.auditAction = "CERTIFICATE_SUPERSEDE";
    req.auditResourceType = "certificate";
    req.auditResourceId = cert.certificateId;
    const lifecycleFilter = cert.lifecycleStatus
      ? { lifecycleStatus: "ISSUED" }
      : { lifecycleStatus: { $exists: false }, status: "VERIFIED" };
    const supersessionFilter = {
      _id: cert._id,
      status: "VERIFIED",
      ...lifecycleFilter,
      supersededByCertificateId: { $in: ["", null] },
    };

    req.auditAction = "CERTIFICATE_SUPERSEDE";
    req.auditResourceType = "certificate";
    req.auditResourceId = cert.certificateId;
    let chainResult;
    try {
      chainResult = cert.supersessionStatus === "PENDING" && cert.supersessionTransactionHash
        ? await blockchainService.verifySupersessionOnChain(
          cert.certificateId,
          replacement.certificateId,
          cert.supersessionTransactionHash
        )
        : await blockchainService.supersedeCertificateOnChain(cert.certificateId, replacement.certificateId);
    } catch (error) {
      if (error?.transactionHash && error.code !== "BLOCKCHAIN_TRANSACTION_REVERTED") {
        await Certificate.findOneAndUpdate(supersessionFilter, {
          $set: {
            supersessionTransactionHash: error.transactionHash,
            supersessionStatus: "PENDING",
          },
        }, { returnDocument: "after" });
        return res.status(202).json({
          success: false,
          message: "The supersession transaction is awaiting confirmation. Certificate status has not been changed.",
          data: { certificateId: cert.certificateId, supersessionStatus: "PENDING" },
        });
      }
      return res.status(502).json({
        success: false,
        message: "Blockchain supersession could not be confirmed. Certificate status has not been changed.",
      });
    }

    if (!chainResult?.success || chainResult.pending || !chainResult.transactionHash ||
        !Number.isSafeInteger(chainResult.blockNumber) || chainResult.blockNumber <= 0) {
      if (chainResult?.pending && chainResult.transactionHash) {
        await Certificate.findOneAndUpdate(supersessionFilter, {
          $set: {
            supersessionTransactionHash: chainResult.transactionHash,
            supersessionStatus: "PENDING",
          },
        }, { returnDocument: "after" });
        return res.status(202).json({
          success: false,
          message: "The supersession transaction is awaiting confirmation. Certificate status has not been changed.",
          data: { certificateId: cert.certificateId, supersessionStatus: "PENDING" },
        });
      }
      return res.status(502).json({
        success: false,
        message: "Blockchain supersession did not return a confirmed transaction. Certificate status has not been changed.",
      });
    }

    const superseded = await Certificate.findOneAndUpdate(supersessionFilter, {
      $set: {
        lifecycleStatus: "SUPERSEDED",
        status: "SUPERSEDED",
        verificationStatus: "INVALID",
        supersededByCertificateId: replacement.certificateId,
        supersededAt: new Date(),
        supersessionTransactionHash: chainResult.transactionHash,
        supersessionStatus: "CONFIRMED",
      },
    }, { returnDocument: "after", runValidators: true });

    if (!superseded) {
      const latest = await Certificate.findById(cert._id).catch(() => null);
      if (latest && getLifecycleStatus(latest) === "SUPERSEDED" &&
          latest.supersededByCertificateId === replacement.certificateId &&
          latest.supersessionTransactionHash === chainResult.transactionHash) {
        return res.json({ success: true, alreadySuperseded: true, data: publicCertificateDto(latest) });
      }
      return res.status(409).json({ success: false, message: "Certificate status changed before it could be superseded." });
    }
    return res.json({
      success: true,
      message: "Certificate superseded after its on-chain event and replacement state were confirmed.",
      data: publicCertificateDto(superseded),
    });
  } catch (err) {
    next(err);
  }
};

// @desc Revoke an issued certificate
// @route POST /api/certificates/:id/revoke
const revokeCertificate = async (req, res, next) => {
  try {
    const role = req.user?.role;
    if (!["admin", "super_admin", "college_admin", "department_admin"].includes(role)) {
      return res.status(403).json({ success: false, message: "Access forbidden. This account cannot revoke certificates." });
    }
    if (role === "college_admin" && !getAuthenticatedCollegeId(req)) {
      return res.status(403).json({ success: false, message: "Access forbidden. This College Admin account has no college assignment." });
    }
    if (role === "department_admin" && !getAuthenticatedDepartmentId(req)) {
      return res.status(403).json({ success: false, message: "Access forbidden. This Department Admin account has no department assignment." });
    }

    const { reason } = req.body || {};
    if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
      return res.status(400).json({ success: false, message: "A revocation reason of at most 500 characters is required." });
    }
    const certId = req.params.id;
    const Document = require("../models/Document");

    let cert = null;
    if (require("mongoose").Types.ObjectId.isValid(certId)) {
      cert = await Certificate.findById(certId);
    }
    if (!cert) {
      cert = await Certificate.findOne({ certificateId: certId });
    }

    let doc = null;
    if (!cert) {
      doc = await Document.findOne({
        $or: [{ certificateId: certId }, { documentId: certId }],
      });
    }

    if (!cert && !doc) {
      return res.status(404).json({ success: false, message: "Certificate record not found" });
    }

    const targetRecord = cert || doc;
    if (role === "college_admin" || role === "department_admin") {
      const studentId = cert?.student || doc?.student;
      const studentQuery = studentId ? Student.findById(studentId) : null;
      const ownerStudent = studentQuery && typeof studentQuery.select === "function"
        ? await studentQuery.select("college departmentRef")
        : await studentQuery;
      const ownershipReferences = cert
        ? [role === "college_admin" ? ownerStudent?.college : ownerStudent?.departmentRef]
        : role === "college_admin"
          ? [doc.college, ownerStudent?.college]
          : [doc.department, ownerStudent?.departmentRef];
      const scopedReferences = ownershipReferences.filter((reference) => reference !== undefined && reference !== null && reference !== "");
      const belongsToScope = role === "college_admin"
        ? (reference) => belongsToAuthenticatedCollege(req, reference)
        : (reference) => belongsToAuthenticatedDepartment(req, reference);

      if (!scopedReferences.length || !scopedReferences.every(belongsToScope)) {
        const scopeName = role === "college_admin" ? "college" : "department";
        return res.status(403).json({
          success: false,
          message: `Access forbidden. Certificate belongs to another ${scopeName}.`,
        });
      }
    }

    if (targetRecord.status === "REVOKED") {
      return res.status(400).json({ success: false, message: "Certificate is already revoked" });
    }
    if (cert && getLifecycleStatus(cert) !== "ISSUED") {
      return res.status(409).json({ success: false, message: "Only issued certificates can be revoked." });
    }
    if (doc && doc.status !== "ACTIVE") {
      return res.status(409).json({ success: false, message: "Only active documents can be revoked." });
    }

    // Submit revocation transaction via backend RPC signer
    const targetCertId = targetRecord.certificateId || certId;
    req.auditAction = "CERTIFICATE_REVOKE";
    req.auditResourceType = cert ? "certificate" : "document";
    req.auditResourceId = targetCertId;
    let chainRes;
    try {
      chainRes = targetRecord.revocationTransactionHash
        ? await verifyRevocationOnChain(targetCertId, targetRecord.revocationTransactionHash)
        : await revokeCertificateOnChain(targetCertId);
    } catch (error) {
      if (error?.transactionHash && error.code !== "BLOCKCHAIN_TRANSACTION_REVERTED") {
        targetRecord.revocationTransactionHash = error.transactionHash;
        targetRecord.revocationStatus = "PENDING";
        await targetRecord.save().catch(() => {});
        return res.status(202).json({
          success: false,
          message: "The revocation transaction is awaiting reconciliation. Database status has not been changed to revoked.",
          data: { certificateId: targetCertId, revocationStatus: "PENDING" },
        });
      }
      targetRecord.revocationTransactionHash = "";
      targetRecord.revocationStatus = "FAILED";
      await targetRecord.save().catch(() => {});
      return res.status(502).json({
        success: false,
        message: "Blockchain revocation could not be confirmed. Database status has not been changed to revoked.",
        data: { certificateId: targetCertId, revocationStatus: "FAILED" },
      });
    }
    if (chainRes?.pending) {
      targetRecord.revocationTransactionHash = chainRes.transactionHash;
      targetRecord.revocationStatus = "PENDING";
      await targetRecord.save();
      return res.status(202).json({
        success: false,
        message: "The revocation transaction is awaiting confirmation.",
        data: { certificateId: targetCertId, revocationStatus: "PENDING" },
      });
    }
    if (!chainRes || !chainRes.success || !chainRes.transactionHash) {
      return res.status(502).json({
        success: false,
        message: "Blockchain revocation could not be confirmed. Database state was not changed.",
      });
    }

    targetRecord.status = "REVOKED";
    if (reason) targetRecord.revocationReason = reason.trim();
    targetRecord.revocationTransactionHash = chainRes.transactionHash;
    targetRecord.revocationStatus = "CONFIRMED";
    if (cert) {
      setLifecycleStatus(cert, "REVOKED");
      cert.verificationStatus = "REVOKED";
    }
    await targetRecord.save();

    res.json({
      success: true,
      message: "Certificate has been marked as REVOKED on-chain and in database",
      data: cert
        ? publicCertificateDto(targetRecord)
        : {
            certificateId: targetRecord.certificateId,
            status: targetRecord.status,
            revocationStatus: targetRecord.revocationStatus,
            revocationTransactionHash: targetRecord.revocationTransactionHash,
          },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  approveCertificate,
  rejectCertificate,
  prepareIssuance,
  confirmIssuance,
  getCertificates,
  getCertificateById,
  downloadCertificatePdf,
  downloadPublicCertificatePdf,
  revokeCertificate,
  supersedeCertificate,
};
