const mongoose = require("mongoose");
const Batch = require("../models/Batch");
const Student = require("../models/Student");
const Document = require("../models/Document");
const StudentCryptographicRecord = require("../models/StudentCryptographicRecord");
const BatchAnchor = require("../models/BatchAnchor");
const College = require("../models/College");
const Department = require("../models/Department");
const Course = require("../models/Course");
const { buildMerkleTree, getMerkleProof } = require("../services/merkleService");
const { anchorBatchOnChain, verifyBatchAnchorOnChain } = require("../services/blockchainService");
const {
  getAuthenticatedCollegeId,
  belongsToAuthenticatedCollege,
  getAuthenticatedDepartmentId,
  belongsToAuthenticatedDepartment,
} = require("../utils/collegeScope");

function safeSearch(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100);
}

// @desc Get all certificate batches with cascading query support
// @route GET /api/batches or GET /api/courses/:courseId/batches
const getBatches = async (req, res, next) => {
  try {
    const courseId = req.params.courseId || req.query.courseId;
    let { collegeId, departmentId } = req.query;
    const search = safeSearch(req.query.search);
    if ([courseId, collegeId, departmentId].some((value) => value !== undefined && typeof value !== "string")) {
      return res.status(400).json({ success: false, message: "Invalid academic reference." });
    }
    const ownCollegeId = getAuthenticatedCollegeId(req);
    const ownDepartmentId = getAuthenticatedDepartmentId(req);
    if (ownCollegeId) collegeId = ownCollegeId;
    let query = {};

    if (courseId) {
      let crs = null;
      if (mongoose.Types.ObjectId.isValid(courseId)) crs = await Course.findById(courseId);
      if (!crs) crs = await Course.findOne({ $or: [{ courseId }] });
      if (crs) query.course = crs._id;
      else return res.json({ success: true, count: 0, data: [] });
    }

    if (collegeId) {
      let col = null;
      if (mongoose.Types.ObjectId.isValid(collegeId)) col = await College.findById(collegeId);
      if (!col) col = await College.findOne({ $or: [{ collegeId }, { collegeCode: collegeId }] });
      if (col) query.college = col._id;
      else return res.json({ success: true, count: 0, data: [] });
    }

    if (departmentId) {
      let dept = null;
      if (mongoose.Types.ObjectId.isValid(departmentId)) dept = await Department.findById(departmentId);
      if (!dept) dept = await Department.findOne({ $or: [{ departmentId }, { departmentCode: departmentId }] });
      if (dept && ownDepartmentId && String(dept._id) !== ownDepartmentId) {
        return res.status(404).json({ success: false, message: "Department not found" });
      }
      if (dept) query.department = dept._id;
      else return res.json({ success: true, count: 0, data: [] });
    }

    if (ownDepartmentId) query.department = ownDepartmentId;

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: "i" } },
        { academicYear: { $regex: search, $options: "i" } },
        { batchId: { $regex: search, $options: "i" } },
      ];
    }

    const batches = await Batch.find(query).populate("college department course").sort({ createdAt: -1 });
    res.json({ success: true, count: batches.length, data: batches });
  } catch (err) {
    next(err);
  }
};

// @desc Get single batch details with student & anchor stats
// @route GET /api/batches/:batchId
const getBatchById = async (req, res, next) => {
  try {
    let batch = null;
    if (mongoose.Types.ObjectId.isValid(req.params.batchId)) {
      batch = await Batch.findById(req.params.batchId).populate("college department course");
    }
    if (!batch) {
      batch = await Batch.findOne({ batchId: req.params.batchId }).populate("college department course");
    }

    if (!batch) {
      return res.status(404).json({ success: false, message: "Batch record not found" });
    }
    if (!belongsToAuthenticatedCollege(req, batch.college)) {
      return res.status(403).json({ success: false, message: "Access forbidden. Batch belongs to another college." });
    }
    if (!belongsToAuthenticatedDepartment(req, batch.department)) {
      return res.status(404).json({ success: false, message: "Batch not found" });
    }

    const studentsCount = await Student.countDocuments({ batchRef: batch._id });
    const documentsCount = await Document.countDocuments({ batch: batch._id });
    const anchors = await BatchAnchor.find({ batchId: batch._id }).sort({ createdAt: -1 });

    res.json({
      success: true,
      data: {
        batch,
        studentsCount,
        documentsCount,
        latestAnchor: anchors[0] || null,
        anchorsCount: anchors.length,
      },
    });
  } catch (err) {
    next(err);
  }
};

// @desc Create a new batch
// @route POST /api/batches
const createBatch = async (req, res, next) => {
  try {
    let { batchId, name, academicYear, collegeId, departmentId, courseId, startYear, endYear } = req.body || {};
    if ([batchId, name, academicYear, collegeId, departmentId, courseId]
      .some((value) => value !== undefined && typeof value !== "string")) {
      return res.status(400).json({ success: false, message: "Batch fields contain invalid values." });
    }
    if (typeof name !== "string" || !name.trim() || typeof academicYear !== "string" || !academicYear.trim() ||
        !Number.isSafeInteger(Number(startYear)) || !Number.isSafeInteger(Number(endYear)) ||
        Number(startYear) < 1900 || Number(endYear) < Number(startYear)) {
      return res.status(400).json({ success: false, message: "Batch name, academic year, and valid start and end years are required." });
    }
    const ownCollegeId = getAuthenticatedCollegeId(req);
    if (ownCollegeId) collegeId = ownCollegeId;

    const bName = name.trim();
    const bId = batchId || `BATCH-${Date.now()}`;

    let colRef = null, deptRef = null, crsRef = null;
    if (collegeId) {
      if (mongoose.Types.ObjectId.isValid(collegeId)) colRef = await College.findById(collegeId);
      if (!colRef) colRef = await College.findOne({ $or: [{ collegeId }, { collegeCode: collegeId }] });
      if (colRef) colRef = colRef._id;
      if (!colRef) return res.status(404).json({ success: false, message: "College not found" });
    }
    if (departmentId) {
      if (mongoose.Types.ObjectId.isValid(departmentId)) deptRef = await Department.findById(departmentId);
      if (!deptRef) deptRef = await Department.findOne({ $or: [{ departmentId }, { departmentCode: departmentId }] });
      if (deptRef) deptRef = deptRef._id;
      if (!deptRef) return res.status(404).json({ success: false, message: "Department not found" });
    }
    if (courseId) {
      if (mongoose.Types.ObjectId.isValid(courseId)) crsRef = await Course.findById(courseId);
      if (!crsRef) crsRef = await Course.findOne({ $or: [{ courseId }] });
      if (crsRef) crsRef = crsRef._id;
      if (!crsRef) return res.status(404).json({ success: false, message: "Course not found" });
    }

    if (deptRef && !colRef) {
      const department = await Department.findById(deptRef).select("college");
      colRef = department?.college || null;
    }
    if (crsRef && !colRef) {
      const course = await Course.findById(crsRef).select("college");
      colRef = course?.college || null;
    }
    if (deptRef && colRef && !(await Department.exists({ _id: deptRef, college: colRef }))) {
      return res.status(400).json({ success: false, message: "Department does not belong to the selected college." });
    }
    if (crsRef && colRef && !(await Course.exists({ _id: crsRef, college: colRef }))) {
      return res.status(400).json({ success: false, message: "Course does not belong to the selected college." });
    }
    if (deptRef && crsRef && !(await Course.exists({ _id: crsRef, department: deptRef }))) {
      return res.status(400).json({ success: false, message: "Course does not belong to the selected department." });
    }

    if (ownCollegeId && colRef) {
      if (deptRef && !(await Department.exists({ _id: deptRef, college: colRef }))) {
        return res.status(400).json({ success: false, message: "Department does not belong to the authenticated college." });
      }
      if (crsRef && !(await Course.exists({ _id: crsRef, college: colRef }))) {
        return res.status(400).json({ success: false, message: "Course does not belong to the authenticated college." });
      }
    }
    if (!colRef || !deptRef || !crsRef) {
      return res.status(400).json({ success: false, message: "Select the owning college, department, and course for this batch." });
    }

    const batch = await Batch.create({
      batchId: bId,
      name: bName,
      academicYear: academicYear.trim(),
      college: colRef,
      department: deptRef,
      course: crsRef,
      startYear: Number(startYear),
      endYear: Number(endYear),
      merkleVersion: 1,
      status: "ACTIVE",
    });

    req.auditAction = "BATCH_CREATE";
    req.auditResourceType = "batch";
    req.auditResourceId = batch.batchId;

    res.status(201).json({ success: true, data: batch });
  } catch (err) {
    next(err);
  }
};

// @desc Build Merkle Tree from Student Cryptographic Records, compute Root & Update Version
// @route POST /api/batches/:batchId/generate-root
const generateBatchMerkleRoot = async (req, res, next) => {
  try {
    const param = req.params.batchId;
    let batch = null;
    if (mongoose.Types.ObjectId.isValid(param)) {
      batch = await Batch.findById(param);
    }
    if (!batch) {
      batch = await Batch.findOne({ batchId: param });
    }

    if (!batch) {
      return res.status(404).json({ success: false, message: "Batch not found" });
    }
    if (!belongsToAuthenticatedCollege(req, batch.college)) {
      return res.status(403).json({ success: false, message: "Access forbidden. Batch belongs to another college." });
    }

    // Get all student crypto records for this batch
    const students = await Student.find({ batchRef: batch._id });
    if (students.length === 0) {
      return res.status(400).json({
        success: false,
        message: `No students assigned to batch '${batch.name}'. Please add students first.`,
      });
    }

    const studentIds = students.map((s) => s._id);
    const cryptoRecords = await StudentCryptographicRecord.find({ studentId: { $in: studentIds } });

    // Collect studentRecordHashes
    const leafHashes = cryptoRecords.map((r) => r.studentRecordHash).filter(Boolean);

    if (leafHashes.length === 0) {
      return res.status(409).json({
        success: false,
        message: "No verified student cryptographic records are available to anchor for this batch.",
      });
    }
    if (cryptoRecords.length !== studentIds.length || leafHashes.length !== studentIds.length) {
      return res.status(409).json({
        success: false,
        message: "Every student in the batch must have a current cryptographic record before root generation.",
      });
    }

    const tree = buildMerkleTree(leafHashes);
    const merkleRoot = tree.root;

    // Check if merkleRoot changed to increment version
    if (batch.merkleRoot && batch.merkleRoot !== merkleRoot) {
      batch.merkleVersion = (batch.merkleVersion || 1) + 1;
    }

    batch.merkleRoot = merkleRoot;
    batch.totalCertificates = await Document.countDocuments({ batch: batch._id });
    batch.status = "GENERATED";
    await batch.save();
    req.auditAction = "BATCH_MERKLE_ROOT_GENERATE";
    req.auditResourceType = "batch";
    req.auditResourceId = batch.batchId;

    res.json({
      success: true,
      message: `Successfully constructed Merkle Tree (Version ${batch.merkleVersion}) for ${students.length} students`,
      data: {
        batchId: batch.batchId,
        merkleRoot: batch.merkleRoot,
        merkleVersion: batch.merkleVersion,
        totalStudents: students.length,
        totalDocuments: batch.totalCertificates,
        treeLayersCount: tree.layers.length,
      },
    });
  } catch (err) {
    next(err);
  }
};

// @desc Submit Polygon blockchain anchoring transaction via backend wallet signer
// @route POST /api/batches/:batchId/anchor
const anchorBatchOnPolygon = async (req, res, next) => {
  try {
    const param = req.params.batchId;
    let batch = null;
    if (mongoose.Types.ObjectId.isValid(param)) {
      batch = await Batch.findById(param);
    }
    if (!batch) {
      batch = await Batch.findOne({ batchId: param });
    }

    if (batch && !belongsToAuthenticatedCollege(req, batch.college)) {
      return res.status(403).json({ success: false, message: "Access forbidden. Batch belongs to another college." });
    }

    if (!batch || !batch.merkleRoot) {
      return res.status(400).json({
        success: false,
        message: "Please generate a Merkle Root for this batch before anchoring to Polygon blockchain",
      });
    }

    const students = await Student.find({ batchRef: batch._id }, "_id");
    const studentIds = students.map((student) => student._id);
    const cryptoRecords = await StudentCryptographicRecord.find({
      batchId: batch._id,
      studentId: { $in: studentIds },
    });
    if (students.length === 0 || cryptoRecords.length !== students.length) {
      return res.status(409).json({ success: false, message: "Batch cryptographic records are incomplete. Regenerate the root after all records are ready." });
    }
    const currentRoot = buildMerkleTree(cryptoRecords.map((record) => record.studentRecordHash)).root;
    if (String(currentRoot).toLowerCase() !== String(batch.merkleRoot).toLowerCase()) {
      return res.status(409).json({ success: false, message: "Batch records changed after root generation. Regenerate the Merkle root before anchoring." });
    }
    const studentCount = cryptoRecords.length;
    const documentCount = await Document.countDocuments({ batch: batch._id });

    const merkleVersion = batch.merkleVersion || 1;
    let anchorReceipt = await BatchAnchor.findOne({
      batchId: batch._id,
      merkleRoot: batch.merkleRoot,
      merkleVersion,
      status: "CONFIRMED",
    }).sort({ createdAt: -1 });

    if (anchorReceipt) {
      let verified;
      try {
        verified = await verifyBatchAnchorOnChain(
          batch.batchId,
          batch.merkleRoot,
          studentCount,
          merkleVersion,
          anchorReceipt.transactionHash
        );
      } catch {
        return res.status(503).json({ success: false, message: "The saved batch anchor could not be reconciled with the configured blockchain." });
      }
      if (!verified.success) return res.status(202).json({ success: false, message: "The saved batch anchor is awaiting blockchain confirmation." });
      batch.anchored = true;
      batch.transactionHash = verified.transactionHash;
      batch.blockNumber = verified.blockNumber;
      batch.status = "ANCHORED";
      await batch.save();
      return res.json({ success: true, message: "Existing batch anchor receipt was reconciled.", data: { batch, anchorReceipt, chainResult: verified } });
    }

    anchorReceipt = await BatchAnchor.findOne({
      batchId: batch._id,
      merkleRoot: batch.merkleRoot,
      merkleVersion,
      status: "PENDING",
    }).sort({ createdAt: -1 });
    if (anchorReceipt?.transactionHash) {
      let verified;
      try {
        verified = await verifyBatchAnchorOnChain(
          batch.batchId,
          batch.merkleRoot,
          studentCount,
          merkleVersion,
          anchorReceipt.transactionHash
        );
      } catch {
        return res.status(503).json({ success: false, message: "The pending batch transaction could not be reconciled." });
      }
      if (!verified.success) return res.status(202).json({ success: false, message: "The batch transaction is awaiting blockchain confirmation." });
      anchorReceipt.status = "CONFIRMED";
      anchorReceipt.contractAddress = verified.contractAddress;
      anchorReceipt.blockNumber = verified.blockNumber;
      anchorReceipt.anchoredAt = new Date();
      await anchorReceipt.save();
      batch.anchored = true;
      batch.transactionHash = verified.transactionHash;
      batch.blockNumber = verified.blockNumber;
      batch.status = "ANCHORED";
      await batch.save();
      return res.json({ success: true, message: "Pending batch anchor receipt was reconciled.", data: { batch, anchorReceipt, chainResult: verified } });
    }
    if (anchorReceipt) {
      return res.status(202).json({ success: false, message: "A previous batch anchor operation has no saved transaction receipt and requires reconciliation." });
    }

    anchorReceipt = await BatchAnchor.create({
      batchId: batch._id,
      merkleRoot: batch.merkleRoot,
      studentCount,
      documentCount,
      network: "Polygon Amoy Testnet",
      chainId: 80002,
      status: "PENDING",
      merkleVersion,
    });

    let chainResult;
    try {
      chainResult = await anchorBatchOnChain(batch.batchId, batch.merkleRoot, studentCount, merkleVersion);
      if (!chainResult?.success || !/^0x[a-f0-9]{64}$/i.test(chainResult.transactionHash || "") ||
          !Number.isSafeInteger(chainResult.blockNumber) || chainResult.blockNumber <= 0 ||
          !chainResult.contractAddress || chainResult.chainId !== 80002) {
        throw new Error("Blockchain batch anchoring was not fully confirmed.");
      }
      anchorReceipt.contractAddress = chainResult.contractAddress;
      anchorReceipt.transactionHash = chainResult.transactionHash;
      anchorReceipt.blockNumber = chainResult.blockNumber;
      anchorReceipt.anchoredAt = new Date();
      anchorReceipt.status = "CONFIRMED";
      await anchorReceipt.save();
    } catch (error) {
      if (error?.transactionHash && /^0x[a-f0-9]{64}$/i.test(error.transactionHash)) {
        anchorReceipt.transactionHash = error.transactionHash;
        anchorReceipt.status = error.code === "BLOCKCHAIN_TRANSACTION_REVERTED" ? "FAILED" : "PENDING";
      } else {
        anchorReceipt.status = "FAILED";
      }
      await anchorReceipt.save().catch(() => {});
      return res.status(anchorReceipt.status === "PENDING" ? 202 : 502).json({
        success: false,
        message: anchorReceipt.status === "PENDING"
          ? "Batch anchoring was submitted but is awaiting a confirmed receipt. Retry to reconcile the saved transaction."
          : "Batch anchoring failed. No blockchain success was recorded.",
        data: { batchId: batch.batchId, status: anchorReceipt.status },
      });
    }

    batch.anchored = true;
    batch.transactionHash = chainResult.transactionHash;
    batch.blockNumber = chainResult.blockNumber;
    batch.status = "ANCHORED";
    await batch.save();
    req.auditAction = "BATCH_BLOCKCHAIN_ANCHOR";
    req.auditResourceType = "batch";
    req.auditResourceId = batch.batchId;

    res.json({
      success: true,
      message: `Batch Merkle Root anchored on Polygon Amoy blockchain! Transaction: ${chainResult.transactionHash}`,
      data: {
        batch,
        anchorReceipt,
        chainResult,
      },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getBatches,
  getBatchById,
  createBatch,
  generateBatchMerkleRoot,
  anchorBatchOnPolygon,
};
