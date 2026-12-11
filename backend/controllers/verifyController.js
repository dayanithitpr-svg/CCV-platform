const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const Certificate = require("../models/Certificate");
const Document = require("../models/Document");
const Student = require("../models/Student");
const BatchAnchor = require("../models/BatchAnchor");
const StudentCryptographicRecord = require("../models/StudentCryptographicRecord");
const VerificationLog = require("../models/VerificationLog");
const { buildMerkleTree, getMerkleProof, verifyMerkleProof } = require("../services/merkleService");
const { getProvider, getContractInstance, getContractMetadata } = require("../config/network");
const { generateCertificateHash } = require("../services/hashService");
const blockchainService = require("../services/blockchainService");
const { assertContractBytecode, eventStringArgMatches, verifyCertificateOnChain } = blockchainService;

const logVerification = async (_req, certificateId, result) => {
  await VerificationLog.create({
    eventType: "VERIFICATION",
    certificateId: certificateId || "UNKNOWN",
    result,
    requesterType: "public",
  });
};

function getVerificationLogResult(verification) {
  if (verification?.isVerified === true || verification?.verified === true) return "SUCCESS";
  const status = String(verification?.status || "").toUpperCase();
  if (status === "REVOKED") return "REVOKED";
  if (status === "NOT_FOUND") return "NOT_FOUND";
  if (status === "DOCUMENT_MODIFIED" || status === "INVALID_PROOF") return "HASH_MISMATCH";
  if (status.includes("BLOCKCHAIN_UNAVAILABLE")) return "BLOCKCHAIN_UNAVAILABLE";
  if (status.startsWith("PENDING")) return "PENDING";
  if (status === "SUPERSEDED") return "SUPERSEDED";
  return "INVALID";
}

function normalizePublicVerificationStatus(status) {
  const value = String(status || "").toUpperCase();
  if (value === "VERIFIED") return "VERIFIED";
  if (value === "REVOKED") return "REVOKED";
  if (value === "SUPERSEDED") return "SUPERSEDED";
  if (value === "BLOCKCHAIN_UNAVAILABLE") return "BLOCKCHAIN_UNAVAILABLE";
  if (value.startsWith("PENDING") || value === "ANCHOR_PENDING") return "PENDING";
  return "INVALID";
}

const normalizeHash = (value) => {
  if (typeof value !== "string") return "";
  const hash = value.trim().replace(/^0x/i, "").toLowerCase();
  return /^[a-f0-9]{64}$/.test(hash) ? `0x${hash}` : "";
};

const getId = (value) => (value && value._id ? value._id : value);

function hasPdfFileSignature(buffer) {
  return Buffer.isBuffer(buffer) && buffer.subarray(0, 5).equals(Buffer.from("%PDF-"));
}

function verifyStoredCertificatePdf(certificate) {
  const pdfUrl = certificate?.pdfUrl;
  if (typeof pdfUrl !== "string" || !/^\/private-uploads\/cert_[A-Za-z0-9_-]+\.pdf$/.test(pdfUrl) ||
      !/^[a-f0-9]{64}$/i.test(certificate?.pdfSha256 || "")) return false;
  const root = path.resolve(__dirname, "../private-uploads");
  const filePath = path.resolve(root, path.basename(pdfUrl));
  if (!filePath.startsWith(`${root}${path.sep}`) || !fs.existsSync(filePath)) return false;
  const actualHash = crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
  return actualHash === certificate.pdfSha256.toLowerCase();
}

async function verifyPublicCertificate(certificate) {
  const lifecycle = certificate.lifecycleStatus || (certificate.status === "VERIFIED" ? "ISSUED" : certificate.status);
  const issuedPublicData = {
    certificateId: certificate.certificateId,
    institution: certificate.institutionId || "",
    program: certificate.course?.courseName || "",
    certificateType: certificate.certificateType || "Academic credential",
    completionDate: certificate.completionDate || "",
    issuedAt: certificate.issuedAt || null,
  };
  if (lifecycle === "REVOKED" || certificate.status === "REVOKED") {
    return { isVerified: false, status: "REVOKED", message: "This certificate has been revoked and is not valid.", data: issuedPublicData };
  }
  if (lifecycle === "SUPERSEDED" || certificate.status === "SUPERSEDED") {
    let blockchainConfirmed = false;
    if (certificate.supersessionTransactionHash) {
      try {
        const supersession = await blockchainService.verifySupersessionOnChain(
          certificate.certificateId,
          certificate.supersededByCertificateId,
          certificate.supersessionTransactionHash
        );
        if (!supersession.success || supersession.pending) {
          return {
            isVerified: false,
            status: "PENDING",
            message: "This certificate is superseded in the institutional record; its blockchain supersession is still being confirmed.",
            data: { certificateId: certificate.certificateId },
          };
        }
        blockchainConfirmed = true;
      } catch {
        return {
          isVerified: false,
          status: "BLOCKCHAIN_UNAVAILABLE",
          message: "The supersession record was found, but blockchain confirmation could not be completed.",
          data: { certificateId: certificate.certificateId },
        };
      }
    }
    return {
      isVerified: false,
      status: "SUPERSEDED",
      message: "This certificate has been superseded and should no longer be used as the current credential.",
      data: {
        certificateId: certificate.certificateId,
        supersededByCertificateId: certificate.supersededByCertificateId || "",
        blockchainConfirmed,
      },
    };
  }
  if (lifecycle !== "ISSUED" || certificate.status !== "VERIFIED" || certificate.verificationStatus !== "VERIFIED") {
    const pending = ["PENDING_APPROVAL", "APPROVED", "PENDING_BLOCKCHAIN", "FAILED", "PENDING"].includes(lifecycle);
    return {
      isVerified: false,
      status: pending ? "PENDING" : "INVALID",
      message: pending ? "This certificate has not completed issuance." : "This certificate is not in an issuable state.",
      data: { certificateId: certificate.certificateId },
    };
  }

  const student = certificate.student;
  const course = certificate.course;
  const canonicalHash = generateCertificateHash({
    certificateId: certificate.certificateId,
    studentId: student?.registerNumber || student?.studentId,
    courseId: course?.courseId || course?._id,
    grade: certificate.grade,
    completionDate: certificate.completionDate,
    institutionId: certificate.institutionId,
  });
  if (canonicalHash.toLowerCase() !== String(certificate.certificateHash || "").toLowerCase() ||
      !verifyStoredCertificatePdf(certificate)) {
    return {
      isVerified: false,
      status: "INVALID_PROOF",
      message: "The certificate record or generated document failed its integrity check.",
      data: issuedPublicData,
    };
  }

  let chainState;
  try {
    chainState = await verifyCertificateOnChain(
      certificate.certificateId,
      certificate.certificateHash,
      certificate.transactionHash
    );
  } catch {
    return {
      isVerified: false,
      status: "BLOCKCHAIN_UNAVAILABLE",
      message: "Blockchain confirmation could not be completed for this certificate.",
      data: issuedPublicData,
    };
  }
  if (chainState.isRevoked) {
    return { isVerified: false, status: "REVOKED", message: "This certificate has been revoked on-chain.", data: issuedPublicData };
  }
  if (chainState.isSuperseded) {
    return {
      isVerified: false,
      status: "SUPERSEDED",
      message: "This certificate has been superseded on-chain and is no longer the current credential.",
      data: {
        certificateId: certificate.certificateId,
        supersededByCertificateId: chainState.supersededByCertificateId || "",
        blockchainConfirmed: true,
      },
    };
  }
  if (!chainState.isValid || !chainState.isHashMatching) {
    return { isVerified: false, status: "INVALID_PROOF", message: "The on-chain certificate state does not match this record.", data: issuedPublicData };
  }
  return {
    isVerified: true,
    status: "VERIFIED",
    message: "The certificate record, generated PDF, transaction receipt, event, and on-chain state were confirmed.",
    data: {
      ...issuedPublicData,
      documentIntegrityVerified: true,
      blockchainAnchor: {
        anchored: true,
        network: "Polygon Amoy",
        chainId: chainState.chainId,
        transactionHash: chainState.transactionHash,
        blockNumber: chainState.blockNumber,
        contractAddress: chainState.contractAddress,
      },
    },
  };
}

async function verifyConfirmedBatchAnchor(anchor, dependencies = {}) {
  if (!anchor || anchor.status !== "CONFIRMED") {
    return { confirmed: false, status: "PENDING_BATCH_ANCHOR" };
  }

  const batch = anchor.batchId;
  const batchId = batch && typeof batch === "object" ? batch.batchId : null;
  const expectedRoot = normalizeHash(anchor.merkleRoot);
  const transactionHash = typeof anchor.transactionHash === "string" ? anchor.transactionHash.trim() : "";
  const version = Number(anchor.merkleVersion || 1);
  const blockNumber = Number(anchor.blockNumber);
  const studentCount = Number(anchor.studentCount);

  if (
    !batchId ||
    !expectedRoot ||
    !/^0x[a-f0-9]{64}$/i.test(transactionHash) ||
    !Number.isSafeInteger(version) || version < 1 ||
    !Number.isSafeInteger(blockNumber) || blockNumber < 1 ||
    !Number.isSafeInteger(studentCount) || studentCount < 1
  ) {
    return { confirmed: false, status: "ANCHOR_NOT_CONFIRMED" };
  }

  try {
    const provider = (dependencies.getProvider || getProvider)();
    const contract = (dependencies.getContractInstance || getContractInstance)(provider, "batch");
    if (!contract || typeof contract.getBatchAnchor !== "function") {
      return { confirmed: false, status: "BLOCKCHAIN_UNAVAILABLE" };
    }

    const network = await provider.getNetwork();
    if (Number(network.chainId) !== 80002 || (anchor.chainId && Number(network.chainId) !== Number(anchor.chainId))) {
      return { confirmed: false, status: "BLOCKCHAIN_UNAVAILABLE" };
    }

    const contractAddress = await contract.getAddress();
    const contractMetadata = (dependencies.getContractMetadata || getContractMetadata)("batch");
    const configuredAddress = contractMetadata.address;
    if (contractMetadata.chainId !== null && contractMetadata.chainId !== undefined && Number(contractMetadata.chainId) !== 80002) {
      return { confirmed: false, status: "BLOCKCHAIN_UNAVAILABLE" };
    }
    if (!configuredAddress || contractAddress.toLowerCase() !== configuredAddress.toLowerCase()) {
      return { confirmed: false, status: "BLOCKCHAIN_UNAVAILABLE" };
    }
    await assertContractBytecode(provider, configuredAddress, "batch");
    if (anchor.contractAddress && anchor.contractAddress.toLowerCase() !== contractAddress.toLowerCase()) {
      return { confirmed: false, status: "ANCHOR_NOT_CONFIRMED" };
    }

    const receipt = await provider.getTransactionReceipt(transactionHash);
    if (!receipt) {
      return { confirmed: false, status: "PENDING_BATCH_ANCHOR" };
    }
    if (
      Number(receipt.status) !== 1 ||
      Number(receipt.blockNumber) !== blockNumber ||
      String(receipt.hash || "").toLowerCase() !== transactionHash.toLowerCase() ||
      String(receipt.to || "").toLowerCase() !== contractAddress.toLowerCase()
    ) {
      return { confirmed: false, status: "ANCHOR_NOT_CONFIRMED" };
    }

    const matchingEvent = receipt.logs.some((log) => {
      if (String(log.address || "").toLowerCase() !== contractAddress.toLowerCase()) return false;
      try {
        const parsed = contract.interface.parseLog(log);
        return Boolean(
          parsed &&
          parsed.name === "BatchRootAnchored" &&
          eventStringArgMatches(parsed.args, "batchId", batchId) &&
          normalizeHash(parsed.args.merkleRoot) === expectedRoot &&
          Number(parsed.args.studentCount) === studentCount &&
          Number(parsed.args.version) === version
        );
      } catch {
        return false;
      }
    });
    if (!matchingEvent) {
      return { confirmed: false, status: "ANCHOR_NOT_CONFIRMED" };
    }

    const onChainAnchor = await contract.getBatchAnchor(batchId, version);
    const onChainRoot = normalizeHash(onChainAnchor.merkleRoot || onChainAnchor[0]);
    const isAnchored = Boolean(onChainAnchor.isAnchored ?? onChainAnchor[5]);
    if (!isAnchored || onChainRoot !== expectedRoot ||
        Number(onChainAnchor.studentCount ?? onChainAnchor[1]) !== studentCount ||
        Number(onChainAnchor.versionNumber ?? onChainAnchor[2]) !== version) {
      return { confirmed: false, status: "ANCHOR_NOT_CONFIRMED" };
    }

    return {
      confirmed: true,
      status: "CONFIRMED",
      merkleRoot: expectedRoot,
      network: anchor.network,
      chainId: Number(network.chainId),
      transactionHash: receipt.hash,
      blockNumber: Number(receipt.blockNumber),
      anchoredAt: anchor.anchoredAt,
    };
  } catch {
    return { confirmed: false, status: "BLOCKCHAIN_UNAVAILABLE" };
  }
}

function getVerificationMessage(status) {
  const messages = {
    VERIFIED: "The certificate record, document hash, Merkle proof, and blockchain anchor were confirmed.",
    PENDING: "The institutional record was found, but the verification evidence is incomplete.",
    PENDING_BATCH_ANCHOR: "The institutional record was found, but no confirmed blockchain anchor is available.",
    BLOCKCHAIN_UNAVAILABLE: "The institutional record was found, but blockchain confirmation could not be completed.",
    ANCHOR_NOT_CONFIRMED: "The institutional record was found, but the saved blockchain anchor could not be validated.",
    INVALID_PROOF: "The institutional record was found, but its document hash or Merkle proof does not match the confirmed batch anchor.",
    SUPERSEDED: "This document has been superseded and is not the active certificate record.",
  };
  return messages[status] || "The institutional record could not be verified.";
}

async function getPublicVerificationState(document, student) {
  const documentHash = document && (document.sha256Hash || document.documentHash);
  const cryptoRecord = student
    ? await StudentCryptographicRecord.findOne({ studentId: student._id })
    : null;
  const recordDocumentHashes = Array.isArray(cryptoRecord?.documentHashes)
    ? cryptoRecord.documentHashes.map(String)
    : [];
  const normalizedDocumentHash = normalizeHash(documentHash);
  const documentHashMatched = Boolean(
    normalizedDocumentHash &&
    recordDocumentHashes.some((hash) => normalizeHash(hash) === normalizedDocumentHash)
  );

  let studentRecordHashMatchesDocuments = false;
  if (cryptoRecord?.studentRecordHash && recordDocumentHashes.length > 0) {
    const recalculatedHash = crypto
      .createHash("sha256")
      .update([...recordDocumentHashes].sort().join(""))
      .digest("hex");
    studentRecordHashMatchesDocuments =
      normalizeHash(recalculatedHash) === normalizeHash(cryptoRecord.studentRecordHash);
  }

  const cryptoBatchId = getId(cryptoRecord?.batchId);
  const batchReference = cryptoBatchId || getId(student?.batchRef) || getId(document?.batch);
  const batchAnchor = batchReference
    ? await BatchAnchor.findOne({ batchId: batchReference, status: "CONFIRMED" })
        .populate("batchId")
        .sort({ createdAt: -1 })
    : null;
  const anchorEvidence = await verifyConfirmedBatchAnchor(batchAnchor);

  let merkleProofValid = false;
  if (cryptoRecord?.studentRecordHash && batchReference && anchorEvidence.confirmed) {
    const batchRecords = await StudentCryptographicRecord.find({ batchId: batchReference });
    const leafHashes = batchRecords.map((record) => record.studentRecordHash).filter(Boolean);
    const tree = buildMerkleTree(leafHashes);
    const merkleProof = getMerkleProof(tree, cryptoRecord.studentRecordHash);
    merkleProofValid =
      documentHashMatched &&
      studentRecordHashMatchesDocuments &&
      normalizeHash(tree.root) === anchorEvidence.merkleRoot &&
      verifyMerkleProof(cryptoRecord.studentRecordHash, merkleProof, anchorEvidence.merkleRoot);
  }

  let status = "PENDING_BATCH_ANCHOR";
  if (!document) {
    status = "PENDING";
  } else if (document.status === "SUPERSEDE") {
    status = "SUPERSEDED";
  } else if (document.status !== "ACTIVE") {
    status = "INVALID_PROOF";
  } else if (!cryptoRecord || !normalizedDocumentHash || recordDocumentHashes.length === 0) {
    status = "PENDING";
  } else if (!documentHashMatched || !studentRecordHashMatchesDocuments) {
    status = "INVALID_PROOF";
  } else if (!anchorEvidence.confirmed) {
    status = anchorEvidence.status;
  } else if (!merkleProofValid) {
    status = "INVALID_PROOF";
  } else {
    status = "VERIFIED";
  }

  const verified = status === "VERIFIED";
  return {
    verified,
    status,
    message: getVerificationMessage(status),
    data: {
      certificateId: document?.certificateId || student?.academicRecordId || null,
      student: {
        institution: student?.institution || student?.college?.collegeName || "",
        degree: student?.degree || student?.courseRef?.courseName || document?.course?.courseName || "",
      },
      document: document
        ? {
            documentType: document.documentType,
            semester: document.semester,
            sha256Hash: documentHash || "",
          }
        : null,
      cryptographicProof: {
        sha256Matched: documentHashMatched && studentRecordHashMatchesDocuments,
        merkleRoot: verified ? anchorEvidence.merkleRoot : "",
        merkleProofValid: verified && merkleProofValid,
      },
      blockchainAnchor: verified
        ? {
            anchored: true,
            network: anchorEvidence.network,
            chainId: anchorEvidence.chainId,
            transactionHash: anchorEvidence.transactionHash,
            blockNumber: anchorEvidence.blockNumber,
            anchoredAt: anchorEvidence.anchoredAt,
          }
        : {
            anchored: false,
            status,
          },
    },
  };
}

async function isCertificateRevoked(document, certificateId) {
  if (document?.status === "REVOKED") return true;
  if (!certificateId) return false;
  const certificate = await Certificate.findOne({ certificateId }).select("status");
  return certificate?.status === "REVOKED";
}

// @desc Method 1: Public Employer Verification by Certificate ID
// @route GET /api/verify/:certificateId
const verifyByCertificateId = async (req, res, next) => {
  try {
    const certId = String(req.params.certificateId || "").trim();
    if (!certId || certId.length > 120) {
      return res.status(400).json({
        success: false,
        isVerified: false,
        status: "INVALID",
        message: "Please provide a certificate identifier.",
      });
    }

    const certificate = await Certificate.findOne({ certificateId: certId })
      .populate({ path: "student", select: "studentId registerNumber" })
      .populate({ path: "course", select: "courseId courseName" });
    if (certificate) {
      const verification = await verifyPublicCertificate(certificate);
      const logResult = getVerificationLogResult(verification);
      await logVerification(req, certificate.certificateId, logResult);
      return res.status(200).json({
        success: true,
        isVerified: verification.isVerified,
        status: normalizePublicVerificationStatus(verification.status),
        verificationMethod: "CERTIFICATE_ID_LOOKUP",
        message: verification.message,
        data: verification.data,
      });
    }

    let document = await Document.findOne({
      $or: [{ certificateId: certId }, { documentId: certId }, { ipfsCid: certId }],
    }).populate("student college department course batch");

    let student = document?.student || null;
    if (!document) {
      student = await Student.findOne({
        $or: [{ academicRecordId: certId }, { registerNumber: certId }],
      }).populate("college departmentRef courseRef batchRef");
    }

    if (!document && !student) {
      await logVerification(req, "UNKNOWN", "NOT_FOUND");
      return res.status(404).json({
        success: false,
        isVerified: false,
        status: "INVALID",
        message: "No academic certificate record was found for that identifier.",
      });
    }

    if (!document && student) {
      document = await Document.findOne({ student: student._id, status: "ACTIVE" })
        .populate("college department course batch")
        .sort({ createdAt: -1 });
    }

    if (!student && document?.student) student = document.student;
    if (!student) {
      await logVerification(req, "UNKNOWN", "NOT_FOUND");
      return res.status(404).json({
        success: false,
        isVerified: false,
        status: "INVALID",
        message: "No active academic certificate record was found.",
      });
    }

    const certificateId = document?.certificateId || student.academicRecordId || null;
    if (await isCertificateRevoked(document, certificateId)) {
      await logVerification(req, certificateId || "UNKNOWN", "REVOKED");
      return res.status(200).json({
        success: false,
        isVerified: false,
        status: "REVOKED",
        message: "This certificate has been revoked and is not valid.",
      });
    }

    const verification = await getPublicVerificationState(document, student);
    await logVerification(req, certificateId || "UNKNOWN", getVerificationLogResult(verification));
    return res.json({
      success: true,
      isVerified: verification.verified,
      status: normalizePublicVerificationStatus(verification.status),
      verificationMethod: "CERTIFICATE_ID_LOOKUP",
      message: verification.message,
      data: verification.data,
    });
  } catch (err) {
    next(err);
  }
};

// @desc Method 2: Public Employer Verification by Uploading PDF File Bytes
// @route POST /api/verify/upload
const verifyByUploadedPdf = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        isVerified: false,
        message: "Please select a certificate PDF file to upload for verification",
      });
    }

    if (req.file.mimetype !== "application/pdf" || !hasPdfFileSignature(req.file.buffer)) {
      return res.status(400).json({
        success: false,
        isVerified: false,
        status: "INVALID",
        message: "Please upload a valid PDF document for verification.",
      });
    }

    const certificateId = String(req.body?.certificateId || "").trim();
    const computedSha256 = crypto.createHash("sha256").update(req.file.buffer).digest("hex");
    const matchedCertificate = await Certificate.findOne({ pdfSha256: computedSha256 })
      .populate({ path: "student", select: "studentId registerNumber" })
      .populate({ path: "course", select: "courseId courseName" });
    if (matchedCertificate) {
      const verification = await verifyPublicCertificate(matchedCertificate);
      const logResult = getVerificationLogResult(verification);
      await logVerification(req, matchedCertificate.certificateId, logResult);
      return res.status(200).json({
        success: true,
        isVerified: verification.isVerified,
        status: normalizePublicVerificationStatus(verification.status),
        hashMatch: true,
        verificationMethod: "CERTIFICATE_PDF_SHA256",
        message: verification.message,
        data: verification.data,
      });
    }

    if (certificateId) {
      const knownCertificate = await Certificate.findOne({ certificateId }).select("certificateId");
      if (knownCertificate) {
        await logVerification(req, knownCertificate.certificateId, "HASH_MISMATCH");
        return res.status(200).json({
          success: true,
          isVerified: false,
          status: "INVALID",
          hashMatch: false,
          message: "The uploaded PDF does not match the issued certificate document.",
          data: { certificateId: knownCertificate.certificateId },
        });
      }
    }

    const matchedDocument = await Document.findOne({
      $or: [
        { sha256Hash: computedSha256 },
        { documentHash: computedSha256 },
        { documentHash: `0x${computedSha256}` },
      ],
    }).populate("student college department course batch");

    if (!matchedDocument && certificateId) {
      const knownDocument = await Document.findOne({ certificateId }).populate("student college");
      if (knownDocument) {
        await logVerification(req, knownDocument.certificateId, "HASH_MISMATCH");
        return res.status(200).json({
          success: false,
          isVerified: false,
          status: "INVALID",
          hashMatch: false,
          message: "DOCUMENT INTEGRITY FAILED: the uploaded PDF does not match the registered certificate hash.",
          data: {
            certificateId: knownDocument.certificateId,
            tamperReason: "File content or metadata differs from the registered certificate document.",
          },
        });
      }
    }

    if (!matchedDocument) {
      await logVerification(req, "UNKNOWN", "NOT_FOUND");
      return res.status(200).json({
        success: false,
        isVerified: false,
        status: "INVALID",
        hashMatch: false,
        message: "CERTIFICATE NOT VERIFIED: the uploaded document hash does not match a registered certificate.",
        data: null,
      });
    }

    if (matchedDocument.mimeType !== "application/pdf") {
      await logVerification(req, matchedDocument.certificateId, "INVALID");
      return res.status(200).json({
        success: false,
        isVerified: false,
        status: "INVALID",
        hashMatch: false,
        message: "The registered record is not a PDF certificate.",
      });
    }

    const student = matchedDocument.student;
    if (!student) {
      await logVerification(req, matchedDocument.certificateId, "NOT_FOUND");
      return res.status(200).json({
        success: false,
        isVerified: false,
        status: "INVALID",
        hashMatch: false,
        message: "No active academic certificate record was found for this document.",
      });
    }

    if (await isCertificateRevoked(matchedDocument, matchedDocument.certificateId)) {
      await logVerification(req, matchedDocument.certificateId, "REVOKED");
      return res.status(200).json({
        success: false,
        isVerified: false,
        status: "REVOKED",
        hashMatch: true,
        message: "This certificate has been revoked and is not valid.",
      });
    }

    const verification = await getPublicVerificationState(matchedDocument, student);
    await logVerification(req, matchedDocument.certificateId, getVerificationLogResult(verification));
    return res.json({
      success: true,
      isVerified: verification.verified,
      status: normalizePublicVerificationStatus(verification.status),
      hashMatch: true,
      verificationMethod: "PDF_BINARY_HASH_MATCH",
      message: verification.message,
      data: {
        ...verification.data,
        hashComparison: { result: "EXACT MATCH" },
      },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  verifyByCertificateId,
  verifyByUploadedPdf,
  hasPdfFileSignature,
  normalizePublicVerificationStatus,
  verifyConfirmedBatchAnchor,
};
