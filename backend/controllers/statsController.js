const Student = require("../models/Student");
const Course = require("../models/Course");
const Certificate = require("../models/Certificate");
const College = require("../models/College");
const Department = require("../models/Department");
const Batch = require("../models/Batch");
const VerificationLog = require("../models/VerificationLog");
const { getOnChainStats } = require("../services/blockchainService");

// @desc Get institution dashboard statistics and metrics
// @route GET /api/dashboard/stats
const getDashboardStats = async (req, res, next) => {
  try {
    const Document = require("../models/Document");
    const role = req.user?.role;
    let studentFilter = {};
    let courseFilter = {};
    let collegeFilter = {};
    let departmentFilter = {};
    let batchFilter = {};

    if (role === "college_admin") {
      const collegeId = req.user.collegeRef?._id || req.user.collegeRef;
      if (!collegeId) return res.status(403).json({ success: false, message: "This College Admin account has no college assignment." });
      studentFilter = { college: collegeId };
      courseFilter = { college: collegeId };
      collegeFilter = { _id: collegeId };
      departmentFilter = { college: collegeId };
      batchFilter = { college: collegeId };
    } else if (["department_admin", "department_staff"].includes(role)) {
      const departmentId = req.user.departmentRef?._id || req.user.departmentRef;
      const collegeId = req.user.collegeRef?._id || req.user.collegeRef;
      if (!departmentId) return res.status(403).json({ success: false, message: "This department account has no department assignment." });
      studentFilter = { departmentRef: departmentId };
      courseFilter = { department: departmentId };
      departmentFilter = { _id: departmentId };
      batchFilter = { department: departmentId };
      if (collegeId) collegeFilter = { _id: collegeId };
      else collegeFilter = { _id: null };
    }

    const scopedStudents = Object.keys(studentFilter).length
      ? await Student.find(studentFilter, "_id")
      : null;
    const studentIds = scopedStudents ? scopedStudents.map((student) => student._id) : null;
    const certificateFilter = studentIds ? { student: { $in: studentIds } } : {};
    const documentFilter = studentIds ? { student: { $in: studentIds } } : {};
    const verificationIds = studentIds === null
      ? null
      : [
          ...(await Certificate.find(certificateFilter, "certificateId")).map((record) => record.certificateId),
          ...(await Document.find(documentFilter, "certificateId")).map((record) => record.certificateId),
        ];
    const verificationFilter = verificationIds === null ? {} : { certificateId: { $in: verificationIds } };
    const verificationOnlyFilter = {
      $and: [
        { $or: [{ eventType: "VERIFICATION" }, { eventType: { $exists: false } }] },
        verificationFilter,
      ],
    };
    const [
      totalStudents,
      totalCourses,
      totalColleges,
      totalDepartments,
      totalBatches,
      totalCerts,
      totalDocs,
      activeCertificates,
      revokedCertificates,
      totalVerifications,
    ] = await Promise.all([
      Student.countDocuments(studentFilter),
      Course.countDocuments(courseFilter),
      College.countDocuments(collegeFilter),
      Department.countDocuments(departmentFilter),
      Batch.countDocuments(batchFilter),
      Certificate.countDocuments(certificateFilter),
      Document.countDocuments(documentFilter),
      Certificate.countDocuments({ ...certificateFilter, status: "VERIFIED" }),
      Certificate.countDocuments({ ...certificateFilter, status: "REVOKED" }),
      VerificationLog.countDocuments(verificationOnlyFilter),
    ]);

    const totalIssued = totalCerts + totalDocs;

    // Monthly Issuance Chart Data (Last 6 Months)
    const monthlyIssuance = await Certificate.aggregate([
      { $match: certificateFilter },
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
      { $limit: 6 },
    ]);

    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const chartData = monthlyIssuance.map((item) => ({
      name: `${monthNames[item._id.month - 1]} ${item._id.year}`,
      issued: item.count,
    }));

    // Recent activity list
    const recentActivity = await Certificate.find(certificateFilter)
      .populate("student", "name")
      .populate("course", "name")
      .sort({ createdAt: -1 })
      .limit(10);

    // On-Chain Node Status
    const onChainStats = await getOnChainStats();

    res.json({
      success: true,
      stats: {
        totalStudents,
        totalCourses,
        totalColleges,
        totalDepartments,
        totalBatches,
        batchesCount: totalBatches,
        totalIssued,
        activeCertificates,
        revokedCertificates,
        totalVerifications,
      },
      chartData,
      recentActivity,
      blockchain: onChainStats,
    });
  } catch (err) {
    next(err);
  }
};

const getAuditLogs = async (req, res, next) => {
  try {
    let auditFilter = { eventType: "ADMINISTRATIVE" };
    const globalReader = ["admin", "super_admin"].includes(req.user?.role);
    if (req.user?.role === "college_admin") {
      const collegeRef = req.user.collegeRef?._id || req.user.collegeRef;
      if (!collegeRef) return res.status(403).json({ success: false, message: "College assignment is required." });
      auditFilter.collegeRef = collegeRef;
    } else if (req.user?.role === "department_admin") {
      const departmentRef = req.user.departmentRef?._id || req.user.departmentRef;
      if (!departmentRef) return res.status(403).json({ success: false, message: "Department assignment is required." });
      auditFilter.departmentRef = departmentRef;
    } else if (!globalReader) {
      return res.status(403).json({ success: false, message: "Administrative audit access is required." });
    }

    const auditEvents = await VerificationLog.find(auditFilter)
      .sort({ createdAt: -1 })
      .limit(100);
    const intentCorrelationIds = auditEvents
      .filter((event) => event.phase === "INTENT" && event.correlationId)
      .map((event) => event.correlationId);
    const linkedOutcomes = intentCorrelationIds.length
      ? await VerificationLog.find({
        ...auditFilter,
        phase: "OUTCOME",
        correlationId: { $in: intentCorrelationIds },
      }).select("correlationId outcome reconciledAt reconciliationEvidence reconciledBy")
      : [];
    const outcomesByCorrelation = new Map(linkedOutcomes.map((event) => [event.correlationId, event]));
    const data = auditEvents.map((event) => ({
      id: event._id.toString(),
      action: event.action,
      description: `${event.resourceType}${event.resourceId ? ` ${event.resourceId}` : ""}`,
      actor: event.actorRole || "administrator",
      actorId: event.actorId ? String(event.actorId) : null,
      collegeId: event.collegeRef ? String(event.collegeRef) : null,
      departmentId: event.departmentRef ? String(event.departmentRef) : null,
      phase: event.phase || "OUTCOME",
      correlationId: event.correlationId || null,
      timestamp: event.createdAt,
      category: "Administrative",
      status: event.phase === "INTENT"
        ? (outcomesByCorrelation.get(event.correlationId)?.outcome === "SUCCESS" ? "SUCCESS"
          : outcomesByCorrelation.has(event.correlationId) ? "WARNING" : "IN_PROGRESS")
        : event.outcome === "SUCCESS" ? "SUCCESS" : "WARNING",
      statusCode: event.statusCode,
      outcomePending: event.phase === "INTENT" && !outcomesByCorrelation.has(event.correlationId),
      resolutionOutcome: outcomesByCorrelation.get(event.correlationId)?.outcome || null,
      reconciled: Boolean(event.reconciledAt),
      reconciledBy: event.reconciledBy ? String(event.reconciledBy) : null,
      reconciliationEvidence: event.reconciliationEvidence || "",
      reconciledAt: event.reconciledAt || null,
    }));

    let verificationEvents = [];
    if (globalReader) {
      const verificationLogs = await VerificationLog.find({
        $or: [{ eventType: "VERIFICATION" }, { eventType: { $exists: false } }],
      }).sort({ createdAt: -1 }).limit(100);
      verificationEvents = verificationLogs.map((log) => ({
        id: log._id.toString(),
        action: `CERTIFICATE_${log.result}`,
        description: `Certificate ${log.certificateId} verification result: ${log.result}`,
        actor: log.requesterType,
        timestamp: log.createdAt,
        category: "Verification",
        status: log.result === "SUCCESS" ? "SUCCESS" : "WARNING",
      }));
    }

    return res.json({
      success: true,
      count: data.length,
      data,
      verificationEvents,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = { getDashboardStats, getAuditLogs };
