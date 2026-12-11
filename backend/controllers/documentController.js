const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const Student = require("../models/Student");
const Document = require("../models/Document");
const Certificate = require("../models/Certificate");
const { decryptIpfsPayload, isValidIpfsCid, unpinFromIPFS, uploadToIPFS } = require("../services/ipfsService");
const { generateQRCodeDataURI, getPublicVerificationUrl } = require("../services/qrService");
const { verifyCertificateOnChain } = require("../services/blockchainService");
const { getLifecycleStatus } = require("../services/certificateLifecycle");
const { updateStudentCryptoRecord } = require("../services/studentCryptoService");
const {
  combineQueries,
  getStudentAccessScope,
  handleStudentError,
} = require("../utils/studentAccess");

/**
 * Sort documents deterministically by semester and document type
 */
function sortStudentDocuments(docs) {
  const semesterOrder = {
    "Semester 1": 1,
    "Semester 2": 2,
    "Semester 3": 3,
    "Semester 4": 4,
    "Semester 5": 5,
    "Semester 6": 6,
    "Semester 7": 7,
    "Semester 8": 8,
    "N/A": 9,
  };

  return docs.sort((a, b) => {
    if (a.documentType === "Final Degree Certificate" && b.documentType !== "Final Degree Certificate") return 1;
    if (a.documentType !== "Final Degree Certificate" && b.documentType === "Final Degree Certificate") return -1;
    const orderA = semesterOrder[a.semester] || 99;
    const orderB = semesterOrder[b.semester] || 99;
    return orderA - orderB;
  });
}

function hasAllowedFileSignature(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer)) return false;
  if (mimeType === "application/pdf") return buffer.subarray(0, 5).equals(Buffer.from("%PDF-"));
  if (mimeType === "image/png") return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mimeType === "image/jpeg" || mimeType === "image/jpg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  return false;
}

async function readIpfsResponseBodyLimited(response, maxBytes) {
  const advertisedLength = Number(response.headers?.get?.("content-length") || 0);
  if (advertisedLength > maxBytes) {
    const error = new Error("Stored document is too large.");
    error.code = "IPFS_RESPONSE_TOO_LARGE";
    throw error;
  }

  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          const error = new Error("Stored document is too large.");
          error.code = "IPFS_RESPONSE_TOO_LARGE";
          throw error;
        }
        chunks.push(chunk);
      }
    } finally {
      reader.releaseLock?.();
    }
    return Buffer.concat(chunks, totalBytes);
  }

  const error = new Error("Stored document response does not support bounded streaming.");
  error.code = "IPFS_RESPONSE_STREAM_UNAVAILABLE";
  throw error;
}

// @desc Upload academic document (PDF/JPG/PNG) to IPFS, compute SHA-256 hash, and update Student Cryptographic Record
// @route POST /api/documents/upload
const uploadDocument = async (req, res, next) => {
  let createdDocument = null;
  let uploadedIpfsResult = null;
  let targetStudent = null;
  try {
    const { studentId, documentType, semester } = req.body;
    const scope = getStudentAccessScope(req);
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to upload student documents." });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, message: "Please select an academic document file to upload" });
    }

    if (!studentId || !documentType) {
      return res.status(400).json({ success: false, message: "Missing required fields: studentId and documentType" });
    }

    // 1. Fetch student
    const student = await Student.findOne(
      combineQueries(scope.filter, { _id: studentId })
    );
    if (!student) {
      return res.status(404).json({ success: false, message: "Student record not found" });
    }
    targetStudent = student;

    // 2. Validate file format (PDF, JPG, JPEG, PNG)
    const allowedMimeTypes = ["application/pdf", "image/jpeg", "image/jpg", "image/png"];
    if (!allowedMimeTypes.includes(req.file.mimetype) || !hasAllowedFileSignature(req.file.buffer, req.file.mimetype)) {
      return res.status(400).json({
        success: false,
        message: "Invalid file content. Upload a valid PDF, JPG, JPEG, or PNG file.",
      });
    }

    // 3. Calculate SHA-256 cryptographic hash from raw file buffer
    const sha256Hash = crypto.createHash("sha256").update(req.file.buffer).digest("hex");
    const documentHash = "0x" + sha256Hash;

    const existingDocument = await Document.findOne({
      student: student._id,
      sha256Hash,
      status: "ACTIVE",
    }).select("certificateId");
    if (existingDocument) {
      return res.status(409).json({
        success: false,
        message: "This exact document is already registered for the selected student.",
      });
    }

    // 4. Pin/upload actual file buffer to IPFS
    const ipfsResult = await uploadToIPFS(req.file.buffer, req.file.originalname, req.file.mimetype);
    uploadedIpfsResult = ipfsResult;

    // 5. Generate System Certificate ID (BCERT-TN-YYYY-XXXXXX)
    const year = new Date().getFullYear();
    const docCount = await Document.countDocuments();
    const certSeq = String(docCount + 1).padStart(6, "0");
    const certificateId = `BCERT-TN-${year}-${certSeq}`;
    const documentId = `DOC-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    // 6. Create Document record in DB
    const docRecord = await Document.create({
      certificateId,
      documentId,
      student: student._id,
      studentId: student.studentId || student.registerNumber,
      college: student.college,
      department: student.departmentRef,
      course: student.courseRef,
      batch: student.batchRef,
      documentType,
      semester: semester || "N/A",
      fileName: req.file.originalname,
      originalFilename: req.file.originalname,
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      sha256Hash,
      documentHash,
      ipfsCid: ipfsResult.cid,
      ipfsUrl: ipfsResult.gatewayUrl,
      localFilePath: ipfsResult.localFilePath,
      encryptionAlgorithm: ipfsResult.encryptionAlgorithm,
      encryptionIv: ipfsResult.encryptionIv,
      encryptionAuthTag: ipfsResult.encryptionAuthTag,
      uploadedBy: req.user ? req.user.name : "College Administrator",
      uploadedAt: new Date(),
      status: "ACTIVE",
      verificationStatus: "STORED",
    });
    createdDocument = docRecord;
    req.auditAction = "DOCUMENT_UPLOAD";
    req.auditResourceType = "document";
    req.auditResourceId = docRecord.certificateId;

    // 7. Update Student Cryptographic Record with aggregated document hashes
    const cryptoRecord = await updateStudentCryptoRecord(student._id, student.batchRef);

    // 8. Assign primary Certificate ID / QR Code to student if not already present
    if (!student.academicRecordId) {
      student.academicRecordId = certificateId;
    }
    const qrVerificationUrl = getPublicVerificationUrl(certificateId);
    const qrCodeDataUri = await generateQRCodeDataURI(certificateId);

    student.qrCodeUrl = qrVerificationUrl;
    student.merkleRoot = cryptoRecord.studentRecordHash;
    await student.save();

    res.status(201).json({
      success: true,
      message: "Academic document uploaded to IPFS and registered in database successfully",
      data: {
        certificateId,
        document: {
          _id: docRecord._id,
          certificateId: docRecord.certificateId,
          documentType: docRecord.documentType,
          semester: docRecord.semester,
          documentHash: docRecord.documentHash,
          downloadUrl: `/api/documents/ipfs/${encodeURIComponent(docRecord.ipfsCid)}`,
          status: docRecord.status,
        },
        sha256Hash,
        downloadUrl: `/api/documents/ipfs/${encodeURIComponent(ipfsResult.cid)}`,
        studentRecordHash: cryptoRecord.studentRecordHash,
        qrCodeUrl: qrVerificationUrl,
        qrDataUri: qrCodeDataUri,
      },
    });
  } catch (err) {
    let rollbackSafe = true;
    if (createdDocument) {
      try {
        await Document.deleteOne({ _id: createdDocument._id });
      } catch {
        rollbackSafe = false;
      }
      if (rollbackSafe && targetStudent?.batchRef) {
        try {
          await updateStudentCryptoRecord(targetStudent._id, targetStudent.batchRef);
        } catch {
          rollbackSafe = false;
        }
      }
    }
    if (rollbackSafe && uploadedIpfsResult?.cid) {
      try {
        await unpinFromIPFS(uploadedIpfsResult.cid);
      } catch {
        console.error("IPFS pin cleanup failed; provider reconciliation is required.");
      }
    }
    if (rollbackSafe && uploadedIpfsResult?.localFilePath?.startsWith("/private-uploads/ipfs-cache/")) {
      const cacheRoot = path.resolve(__dirname, "../private-uploads/ipfs-cache");
      const cachePath = path.resolve(__dirname, `..${uploadedIpfsResult.localFilePath}`);
      if (cachePath.startsWith(`${cacheRoot}${path.sep}`)) {
        await fs.promises.unlink(cachePath).catch(() => {});
      }
    }
    if (typeof err?.code === "string" && err.code.startsWith("IPFS_")) {
      const statusCode = ["IPFS_PROVIDER_UNAVAILABLE", "IPFS_PROVIDER_NOT_CONFIGURED", "IPFS_PROVIDER_CONFIG_INVALID", "IPFS_ENCRYPTION_KEY_INVALID"].includes(err.code)
        ? 503
        : 502;
      return res.status(statusCode).json({
        success: false,
        code: err.code,
        message: err.message,
      });
    }
    handleStudentError(err, res);
  }
};

// @desc Get all uploaded documents for a student
// @route GET /api/documents/student/:studentId
const getStudentDocuments = async (req, res, next) => {
  try {
    const scope = getStudentAccessScope(req, { allowStudent: true });
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to access student documents." });
    }
    const identifier = String(req.params.studentId || "").trim();
    const identifierFilter = mongoose.Types.ObjectId.isValid(identifier)
      ? { $or: [{ _id: identifier }, { studentId: identifier }, { registerNumber: identifier }] }
      : { $or: [{ studentId: identifier }, { registerNumber: identifier }] };
    const student = await Student.findOne(combineQueries(scope.filter, identifierFilter));

    if (!student) {
      return res.status(404).json({ success: false, message: "Student record not found" });
    }

    const documents = sortStudentDocuments(await Document.find({ student: student._id, status: "ACTIVE" })
      .select("_id certificateId documentType semester documentHash ipfsCid originalFilename fileName uploadedAt status"));

    res.json({
      success: true,
      count: documents.length,
      student: {
        _id: student._id,
        name: student.name,
        registerNumber: student.registerNumber,
        department: student.department,
        degree: student.degree,
        institution: student.institution,
        university: student.university,
        batch: student.batch,
        academicRecordId: student.academicRecordId,
        merkleRoot: student.merkleRoot,
        qrCodeUrl: student.qrCodeUrl,
      },
      data: documents.map((doc) => ({
        _id: doc._id,
        certificateId: doc.certificateId,
        documentType: doc.documentType,
        semester: doc.semester,
        documentHash: doc.documentHash,
        fileName: doc.originalFilename || doc.fileName,
        uploadedAt: doc.uploadedAt,
        status: doc.status,
        downloadUrl: `/api/documents/ipfs/${encodeURIComponent(doc.ipfsCid)}`,
      })),
    });
  } catch (err) {
    handleStudentError(err, res);
  }
};

// @desc Serve locally cached IPFS document file
// @route GET /api/documents/ipfs/:cid
const serveIpfsFile = async (req, res, next) => {
  try {
    const cid = req.params.cid;
    const scope = getStudentAccessScope(req, { allowStudent: true });
    if (!scope) {
      return res.status(403).send("Access forbidden");
    }
    const ownerFilter = scope.kind === "college"
      ? { college: scope.collegeId }
      : scope.kind === "department"
        ? { department: scope.departmentId }
      : scope.kind === "student"
        ? { student: scope.studentId }
        : {};
    if (!isValidIpfsCid(cid)) return res.status(404).send("File not found");
    const doc = await Document.findOne(combineQueries({ ipfsCid: cid, status: "ACTIVE" }, ownerFilter));
    if (!doc) {
      return res.status(404).send("File not found on IPFS cache gateway");
    }
    if (!isValidIpfsCid(doc.ipfsCid)) return res.status(404).send("File not found");

    // A legacy/private document can share an identifier with a certificate
    // record. Recheck that certificate before serving bytes so a stale document
    // row cannot bypass issuance or revocation state.
    if (doc.certificateId) {
      const certificate = await Certificate.findOne({ certificateId: doc.certificateId })
        .select("certificateId certificateHash transactionHash lifecycleStatus status verificationStatus");
      if (certificate) {
        if (getLifecycleStatus(certificate) !== "ISSUED" ||
            certificate.status !== "VERIFIED" || certificate.verificationStatus !== "VERIFIED") {
          return res.status(404).send("File not found");
        }
        try {
          const chainState = await verifyCertificateOnChain(
            certificate.certificateId,
            certificate.certificateHash,
            certificate.transactionHash
          );
          if (chainState.isRevoked || !chainState.isValid || !chainState.isHashMatching) {
            return res.status(404).send("File not found");
          }
        } catch {
          return res.status(503).send("Document is unavailable while blockchain verification is pending");
        }
      }
    }
    const maximumDocumentBytes = 25 * 1024 * 1024;
    const privateUploads = path.resolve(__dirname, "../private-uploads");
    let ciphertext = null;
    if (typeof doc.localFilePath === "string" && doc.localFilePath.startsWith("/private-uploads/")) {
      const localPath = path.resolve(privateUploads, doc.localFilePath.slice("/private-uploads/".length));
      if (localPath.startsWith(`${privateUploads}${path.sep}`) && fs.existsSync(localPath)) {
        if (fs.statSync(localPath).size > maximumDocumentBytes) {
          return res.status(413).send("Document is too large");
        }
        ciphertext = fs.readFileSync(localPath);
      }
    }

    if (!ciphertext && doc.encryptionAlgorithm && doc.ipfsCid) {
      const gatewayRoot = process.env.PINATA_GATEWAY || "https://gateway.pinata.cloud/ipfs/";
      let gatewayUrl;
      try {
        const parsed = new URL(gatewayRoot);
        if (parsed.protocol !== "https:" || !parsed.pathname.endsWith("/")) throw new Error("Invalid gateway");
        gatewayUrl = new URL(encodeURIComponent(doc.ipfsCid), parsed).toString();
      } catch {
        return res.status(503).send("Document storage is unavailable");
      }
      try {
        const response = await fetch(gatewayUrl, { signal: AbortSignal.timeout(15000) });
        if (!response.ok) return res.status(503).send("Document storage is unavailable");
        ciphertext = await readIpfsResponseBodyLimited(response, maximumDocumentBytes);
      } catch (error) {
        if (error?.code === "IPFS_RESPONSE_TOO_LARGE") return res.status(413).send("Document is too large");
        return res.status(503).send("Document storage is unavailable");
      }
    }

    if (!ciphertext) return res.status(404).send("File not found on IPFS cache gateway");

    let documentBytes;
    if (doc.encryptionAlgorithm) {
      documentBytes = decryptIpfsPayload(ciphertext, doc);
    } else {
      // Legacy records may point to private plaintext files; keep them scoped and integrity checked.
      const legacyName = path.basename(doc.localFilePath || "");
      const legacyRoot = path.resolve(__dirname, "../private-uploads");
      const legacyPath = path.resolve(legacyRoot, legacyName);
      if (!legacyName || !legacyPath.startsWith(`${legacyRoot}${path.sep}`) || !fs.existsSync(legacyPath)) {
        return res.status(404).send("File not found");
      }
      if (fs.statSync(legacyPath).size > maximumDocumentBytes) return res.status(413).send("Document is too large");
      documentBytes = fs.readFileSync(legacyPath);
    }

    const actualHash = crypto.createHash("sha256").update(documentBytes).digest("hex");
    if (actualHash !== String(doc.sha256Hash || "").toLowerCase()) {
      return res.status(409).send("Document integrity check failed");
    }
    const safeFilename = path.basename(String(doc.originalFilename || doc.fileName || "document"))
      .replace(/[\r\n"\\]/g, "_");
    res.set("Cache-Control", "private, no-store");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Content-Disposition", `attachment; filename="${safeFilename}"`);
    return res.type(doc.mimeType || "application/octet-stream").send(documentBytes);
  } catch (err) {
    handleStudentError(err, res);
  }
};

module.exports = {
  uploadDocument,
  getStudentDocuments,
  serveIpfsFile,
  hasAllowedFileSignature,
  readIpfsResponseBodyLimited,
};
