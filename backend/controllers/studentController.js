const mongoose = require("mongoose");
const Student = require("../models/Student");
const User = require("../models/User");
const Batch = require("../models/Batch");
const createStudentAccount = require("../services/studentAccountService");
const {
  combineQueries,
  getStudentAccessScope,
  handleStudentError,
  hasReferenceValue,
  resolveStudentReferences,
  toStudentDto,
} = require("../utils/studentAccess");

const STUDENT_RESPONSE_FIELDS = [
  "name",
  "email",
  "registerNumber",
  "department",
  "degree",
  "institution",
  "batch",
  "academicRecordId",
  "merkleRoot",
  "college",
].join(" ");

async function populateStudentCollege(student) {
  if (student) await student.populate({ path: "college", select: "collegeName collegeCode" });
  return student;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function invalidStudentRequest(res, message = "Invalid student request.") {
  return res.status(400).json({ success: false, message });
}

// @desc Get students with cascading query filters & server-side pagination for 8000+ records
// @route GET /api/students or GET /api/batches/:batchId/students
const getStudents = async (req, res, next) => {
  try {
    const scope = getStudentAccessScope(req);
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to access the student directory." });
    }

    let batchIdParam = req.params.batchId || req.query.batchId;
    if (req.params.batchId) {
      const routeBatchId = String(req.params.batchId).trim();
      let routeBatch = mongoose.Types.ObjectId.isValid(routeBatchId)
        ? await Batch.findById(routeBatchId)
        : null;
      if (!routeBatch) routeBatch = await Batch.findOne({ batchId: routeBatchId });
      if (!routeBatch) {
        return res.status(404).json({ success: false, message: "Batch record not found" });
      }
      if (scope.kind === "college" && String(routeBatch.college || "") !== scope.collegeId) {
        return res.status(404).json({ success: false, message: "Batch record not found" });
      }
      batchIdParam = String(routeBatch._id);
    }
    const { search, collegeId, departmentId, courseId, page = 1, limit = 50 } = req.query;
    const references = await resolveStudentReferences(req, {
      college: collegeId,
      department: departmentId,
      course: courseId,
      batch: batchIdParam,
    });

    const query = { ...scope.filter };
    if (scope.kind === "college") query.college = scope.collegeId;
    if (references.college && collegeId) query.college = references.college._id;
    if (references.department) query.departmentRef = references.department._id;
    if (references.course) query.courseRef = references.course._id;
    if (references.batch) query.batchRef = references.batch._id;

    if (search) {
      const escapedSearch = String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { name: { $regex: escapedSearch, $options: "i" } },
        { registerNumber: { $regex: escapedSearch, $options: "i" } },
        { studentId: { $regex: escapedSearch, $options: "i" } },
        { email: { $regex: escapedSearch, $options: "i" } },
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(500, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const total = await Student.countDocuments(query);
    const students = await Student.find(query)
      .select(STUDENT_RESPONSE_FIELDS)
      .populate({ path: "college", select: "collegeName collegeCode" })
      .sort({ registerNumber: 1 })
      .skip(skip)
      .limit(limitNum);

    res.json({
      success: true,
      count: students.length,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      data: students.map((student) => toStudentDto(student)),
    });
  } catch (err) {
    handleStudentError(err, res);
  }
};

// @desc Get single student
// @route GET /api/students/:id
const getStudentById = async (req, res, next) => {
  try {
    const scope = getStudentAccessScope(req, { allowStudent: true });
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to access this student record." });
    }

    const identifier = String(req.params.id || "").trim();
    const identifierFilter = mongoose.Types.ObjectId.isValid(identifier)
      ? { $or: [{ _id: identifier }, { studentId: identifier }, { registerNumber: identifier }] }
      : { $or: [{ studentId: identifier }, { registerNumber: identifier }] };
    const query = combineQueries(scope.filter, identifierFilter);
    let student = await Student.findOne(query)
      .select(`${STUDENT_RESPONSE_FIELDS} phone`)
      .populate({ path: "college", select: "collegeName collegeCode" });

    if (!student) {
      return res.status(404).json({ success: false, message: "Student record not found" });
    }

    res.json({
      success: true,
      data: toStudentDto(student, { includePhone: scope.kind === "student" }),
    });
  } catch (err) {
    handleStudentError(err, res);
  }
};

// @desc Create new student manually
// @route POST /api/students
const createStudent = async (req, res, next) => {
  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return invalidStudentRequest(res);
    }
    const scope = getStudentAccessScope(req);
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to create student records." });
    }
    const {
      studentId,
      registerNumber,
      name,
      email,
      phone,
    } = req.body;
    if (![registerNumber, name, email].every((value) => typeof value === "string" && value.trim())) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields: registerNumber, name, and email are required.",
      });
    }

    const cleanReg = registerNumber.trim().toUpperCase();
    const cleanStudentId = typeof studentId === "string" && studentId.trim()
      ? studentId.trim()
      : `STU-${cleanReg}`;

    const existing = await Student.findOne({
      $or: [{ studentId: cleanStudentId }, { registerNumber: cleanReg }],
    });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: `Student with Register Number '${cleanReg}' already exists in database`,
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return invalidStudentRequest(res, "Please provide a valid student email address.");
    }
    if (await User.findOne({ email: cleanEmail })) {
      return res.status(400).json({
        success: false,
        message: "An account with this email address already exists",
      });
    }

    const references = await resolveStudentReferences(req, {
      college: req.body.collegeId ?? req.body.college,
      department: req.body.departmentId ?? req.body.departmentRef,
      course: req.body.courseId ?? req.body.courseRef,
      batch: req.body.batchId ?? req.body.batchRef,
    });

    if (!references.college || !references.department || !references.course || !references.batch) {
      return res.status(400).json({
        success: false,
        message: "Select an existing college, department, course, and batch for the student roster record.",
      });
    }
    if ([references.college, references.department, references.course, references.batch]
      .some((reference) => reference.status && reference.status !== "ACTIVE")) {
      return res.status(400).json({ success: false, message: "Inactive academic records cannot be assigned to a student." });
    }

    if (phone !== undefined && typeof phone !== "string") {
      return invalidStudentRequest(res, "Phone must be a string.");
    }

    const student = await Student.create({
      studentId: cleanStudentId,
      registerNumber: cleanReg,
      name: name.trim(),
      email: cleanEmail,
      phone: phone || "",
      college: references.college?._id || null,
      departmentRef: references.department?._id || null,
      courseRef: references.course?._id || null,
      batchRef: references.batch?._id || null,
      department: references.department.departmentName,
      degree: references.course.courseName,
      institution: references.college.collegeName,
      university: references.college.university || "",
      batch: references.batch.name,
      graduationYear: references.batch.endYear,
    });
    req.auditAction = "STUDENT_CREATE";
    req.auditResourceType = "student";
    req.auditResourceId = student._id;

    let invitation;
    try {
      invitation = await createStudentAccount(student);
    } catch (err) {
      await Student.deleteOne({ _id: student._id });
      throw err;
    }

    if (!invitation?.accountCreated) {
      await Student.deleteOne({ _id: student._id });
      return res.status(409).json({
        success: false,
        message: invitation?.reason === "DUPLICATE_EMAIL"
          ? "An account with this email address already exists"
          : "Student account could not be created",
      });
    }

    await populateStudentCollege(student);
    res.status(201).json({
      success: true,
      message: invitation.success
        ? "Student record and login account created. Invitation email sent."
        : "Student record and login account created, but the invitation email could not be sent.",
      data: toStudentDto(student),
      account: {
        email: student.email,
        accountCreated: true,
        invitationSent: Boolean(invitation.success),
        deliveryStatus: invitation.success
          ? "SENT"
          : invitation.reason === "SMTP_UNAVAILABLE"
            ? "SMTP_UNAVAILABLE"
            : "EMAIL_DELIVERY_FAILED",
      },
    });
  } catch (err) {
    handleStudentError(err, res);
  }
};

// @desc Bulk Import Student List via CSV / JSON text with preview stats
// @route POST /api/students/import
const importStudentsCsv = async (req, res, next) => {
  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return invalidStudentRequest(res);
    }
    const scope = getStudentAccessScope(req);
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to import student records." });
    }
    const { csvData, studentsList } = req.body;

    let recordsToProcess = [];

    if (Array.isArray(studentsList) && studentsList.length > 0) {
      recordsToProcess = studentsList;
    } else if (typeof csvData === "string" && csvData.trim()) {
      const lines = csvData.trim().split(/\r?\n/);
      if (lines.length === 0) {
        return res.status(400).json({ success: false, message: "CSV content is empty" });
      }

      const firstLine = lines[0].toLowerCase();
      const hasHeader = firstLine.includes("reg") || firstLine.includes("name") || firstLine.includes("email");
      const startIndex = hasHeader ? 1 : 0;

      for (let i = startIndex; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const parts = line.split(",").map((p) => p.trim().replace(/^["']|["']$/g, ""));
        if (parts.length >= 2) {
          recordsToProcess.push({
            registerNumber: parts[0],
            name: parts[1],
            email: parts[2] || "",
            phone: parts[3] || "",
          });
        }
      }
    }

    if (recordsToProcess.length === 0) {
      return res.status(400).json({ success: false, message: "No valid student records found in import data" });
    }
    if (recordsToProcess.some((record) => !record || typeof record !== "object" || Array.isArray(record))) {
      return invalidStudentRequest(res, "Every imported student row must be an object.");
    }

    const references = await resolveStudentReferences(req, {
      college: req.body.collegeId ?? req.body.college,
      department: req.body.departmentId ?? req.body.departmentRef,
      course: req.body.courseId ?? req.body.courseRef,
      batch: req.body.batchId ?? req.body.batchRef,
    });

    if (!references.college || !references.department || !references.course || !references.batch) {
      return res.status(400).json({
        success: false,
        message: "Select an existing college, department, course, and batch before importing students.",
      });
    }
    if ([references.college, references.department, references.course, references.batch]
      .some((reference) => reference.status && reference.status !== "ACTIVE")) {
      return res.status(400).json({ success: false, message: "Inactive academic records cannot be used for student imports." });
    }

    const existingRegNumbers = new Set(
      (await Student.find({}, "registerNumber")).map((s) => s.registerNumber.toUpperCase())
    );
    const candidateEmails = recordsToProcess
      .map((record) => String(record.email || "").trim().toLowerCase())
      .filter(Boolean);
    const existingUserEmails = new Set(
      (await User.find({ email: { $in: candidateEmails } }, "email"))
        .map((user) => user.email.toLowerCase())
    );
    const importEmails = new Set();

    let validCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    const newStudentsToInsert = [];
    const previewRecords = [];

    for (const rec of recordsToProcess) {
      const reg = String(rec.registerNumber || "").trim().toUpperCase();
      const name = String(rec.name || "").trim();
      const email = String(rec.email || "").trim();

      if (!reg || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          (rec.phone !== undefined && typeof rec.phone !== "string")) {
        invalidCount++;
        previewRecords.push({ registerNumber: reg || "N/A", name: name || "N/A", status: "INVALID" });
        continue;
      }

      if (existingRegNumbers.has(reg)) {
        duplicateCount++;
        previewRecords.push({ registerNumber: reg, name, status: "DUPLICATE" });
        continue;
      }

      const cleanEmail = email.toLowerCase();
      if (existingUserEmails.has(cleanEmail) || importEmails.has(cleanEmail)) {
        duplicateCount++;
        previewRecords.push({ registerNumber: reg, name, status: "DUPLICATE" });
        continue;
      }

      existingRegNumbers.add(reg);
      importEmails.add(cleanEmail);
      validCount++;

      newStudentsToInsert.push({
        studentId: `STU-${reg}`,
        registerNumber: reg,
        name,
        email: cleanEmail,
        phone: rec.phone || "",
        college: references.college._id,
        departmentRef: references.department._id,
        courseRef: references.course._id,
        batchRef: references.batch._id,
        department: references.department.departmentName,
        degree: references.course.courseName,
        institution: references.college.collegeName,
        university: references.college.university || "",
        batch: references.batch.name,
        graduationYear: references.batch.endYear,
      });

      previewRecords.push({ registerNumber: reg, name, status: "VALID" });
    }

    let insertedDocs = [];
    let insertFailures = 0;
    for (const record of newStudentsToInsert) {
      try {
        insertedDocs.push(await Student.create(record));
      } catch (err) {
        insertFailures++;
        const preview = previewRecords.find((item) => item.registerNumber === record.registerNumber);
        if (preview) preview.status = err?.code === 11000 ? "DUPLICATE" : "FAILED_ROW";
        if (err?.code === 11000) duplicateCount++;
        else invalidCount++;
      }
    }
    if (insertedDocs.length > 0) {
      req.auditAction = "STUDENT_BULK_IMPORT";
      req.auditResourceType = "student_import";
      req.auditResourceId = `count:${insertedDocs.length}`;
    }

    const invitationResults = [];
    let successfulRows = 0;
    let accountFailures = 0;
    let deliveryFailures = 0;

    for (let index = 0; index < insertedDocs.length; index += 20) {
      const invitationBatch = await Promise.all(
        insertedDocs.slice(index, index + 20).map(async (student) => {
          try {
            const invitation = await createStudentAccount(student);
            if (!invitation?.accountCreated) {
              await Student.deleteOne({ _id: student._id });
              accountFailures++;
              return {
                email: student.email,
                registerNumber: student.registerNumber,
                status: "FAILED_DUPLICATE",
                accountCreated: false,
                invitationSent: false,
              };
            }

            if (invitation.success) {
              successfulRows++;
              return {
                email: student.email,
                registerNumber: student.registerNumber,
                status: "IMPORTED_AND_INVITED",
                accountCreated: true,
                invitationSent: true,
              };
            }

            deliveryFailures++;
            return {
              email: student.email,
              registerNumber: student.registerNumber,
              status: invitation.reason === "SMTP_UNAVAILABLE"
                ? "IMPORTED_ACCOUNT_SMTP_UNAVAILABLE"
                : "IMPORTED_ACCOUNT_DELIVERY_FAILED",
              accountCreated: true,
              invitationSent: false,
            };
          } catch {
            await Student.deleteOne({ _id: student._id });
            accountFailures++;
            return {
              email: student.email,
              registerNumber: student.registerNumber,
              status: "FAILED_ACCOUNT_CREATION",
              accountCreated: false,
              invitationSent: false,
            };
          }
        })
      );
      invitationResults.push(...invitationBatch);
    }

    const insertedAccountCount = successfulRows + deliveryFailures;
    res.json({
      success: true,
      message: accountFailures > 0
        ? `Bulk import completed with ${accountFailures} account failure(s). ${insertedAccountCount} student account(s) remain provisioned.`
        : `Bulk import completed! ${insertedAccountCount} student account(s) provisioned.`,
      stats: {
        totalRecords: recordsToProcess.length,
        validCount,
        duplicateCount,
        invalidCount,
        insertedCount: insertedAccountCount,
        insertFailures,
        accountFailures,
        deliveryFailures,
      },
      invitations: invitationResults,
      accountFailures,
      deliveryFailures,
      preview: previewRecords.slice(0, 50),
    });
  } catch (err) {
    handleStudentError(err, res);
  }
};

// @desc Update student
// @route PUT /api/students/:id
const updateStudent = async (req, res, next) => {
  try {
    const scope = getStudentAccessScope(req, { allowStudent: true });
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to update this student record." });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "Student record not found" });
    }

    const studentQuery = combineQueries(scope.filter, { _id: req.params.id });
    const existing = await Student.findOne(studentQuery).select(
      `${STUDENT_RESPONSE_FIELDS} phone departmentRef courseRef batchRef`
    );
    if (!existing) {
      return res.status(404).json({ success: false, message: "Student record not found" });
    }

    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return invalidStudentRequest(res);
    }

    const bodyKeys = Object.keys(req.body);
    if (scope.kind === "student") {
      if (bodyKeys.some((key) => key !== "phone")) {
        return res.status(403).json({ success: false, message: "Students may update only their contact phone number." });
      }
      if (typeof req.body.phone !== "string") {
        return invalidStudentRequest(res, "Phone must be a string.");
      }
      const student = await Student.findOneAndUpdate(
        studentQuery,
        { $set: { phone: req.body.phone.trim() } },
        { returnDocument: "after", runValidators: true }
      ).select(`${STUDENT_RESPONSE_FIELDS} phone`)
        .populate({ path: "college", select: "collegeName collegeCode" });
      if (!student) return res.status(404).json({ success: false, message: "Student record not found" });
      return res.json({ success: true, data: toStudentDto(student, { includePhone: true }) });
    }

    const referenceKeys = {
      department: ["departmentId", "departmentRef"],
      course: ["courseId", "courseRef"],
      batch: ["batchId", "batchRef"],
    };
    const editableTextFields = new Set([
      "name",
      "phone",
    ]);
    const allowedKeys = new Set([
      ...editableTextFields,
      ...Object.values(referenceKeys).flat(),
    ]);
    const forbiddenOwnershipKeys = new Set(["college", "collegeId", "collegeRef"]);

    if (bodyKeys.some((key) => forbiddenOwnershipKeys.has(key))) {
      return res.status(403).json({ success: false, message: "Student college ownership cannot be changed through this endpoint." });
    }
    if (bodyKeys.some((key) => !allowedKeys.has(key))) {
      return invalidStudentRequest(res, "One or more student fields cannot be updated.");
    }
    if (bodyKeys.length === 0) return invalidStudentRequest(res, "No editable student fields were provided.");

    const patch = {};
    for (const field of editableTextFields) {
      if (!hasOwn(req.body, field)) continue;
      if (typeof req.body[field] !== "string") {
        return invalidStudentRequest(res, `${field} must be a string.`);
      } else {
        patch[field] = req.body[field].trim();
      }
    }

    const hasReferenceUpdate = Object.values(referenceKeys)
      .flat()
      .some((key) => hasOwn(req.body, key));
    if (hasReferenceUpdate) {
      if (!existing.college) {
        return invalidStudentRequest(res, "Assign a college before changing academic references.");
      }
      const referenceValues = {};
      for (const [reference, keys] of Object.entries(referenceKeys)) {
        const providedKey = keys.find((key) => hasOwn(req.body, key));
        const storedValue = reference === "department"
          ? existing.departmentRef
          : reference === "course"
            ? existing.courseRef
            : existing.batchRef;
        referenceValues[reference] = providedKey ? req.body[providedKey] : storedValue;
        if (providedKey && !hasReferenceValue(referenceValues[reference])) {
          return invalidStudentRequest(res, `A valid ${reference} reference is required.`);
        }
      }

      const references = await resolveStudentReferences(req, {
        college: existing.college,
        ...referenceValues,
      });
      for (const [reference, keys] of Object.entries(referenceKeys)) {
        if (!keys.some((key) => hasOwn(req.body, key))) continue;
        const modelField = reference === "department"
          ? "departmentRef"
          : reference === "course"
            ? "courseRef"
            : "batchRef";
        patch[modelField] = references[reference]?._id;
      }
      if (referenceKeys.department.some((key) => hasOwn(req.body, key)) && !hasOwn(req.body, "department")) {
        patch.department = references.department.departmentName;
      }
      if (referenceKeys.course.some((key) => hasOwn(req.body, key)) && !hasOwn(req.body, "degree")) {
        patch.degree = references.course.courseName;
      }
      if (referenceKeys.batch.some((key) => hasOwn(req.body, key)) && !hasOwn(req.body, "batch")) {
        patch.batch = references.batch.name;
      }
    }

    const student = await Student.findOneAndUpdate(studentQuery, { $set: patch }, {
      returnDocument: "after",
      runValidators: true,
    }).select(`${STUDENT_RESPONSE_FIELDS} phone`)
      .populate({ path: "college", select: "collegeName collegeCode" });
    if (!student) {
      return res.status(404).json({ success: false, message: "Student record not found" });
    }
    req.auditAction = "STUDENT_UPDATE";
    req.auditResourceType = "student";
    req.auditResourceId = student._id;
    res.json({ success: true, data: toStudentDto(student) });
  } catch (err) {
    handleStudentError(err, res);
  }
};

// @desc Delete student
// @route DELETE /api/students/:id
const deleteStudent = async (req, res, next) => {
  try {
    const scope = getStudentAccessScope(req);
    if (!scope) {
      return res.status(403).json({ success: false, message: "You are not authorized to delete student records." });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "Student record not found" });
    }
    const student = await Student.findOneAndDelete(
      combineQueries(scope.filter, { _id: req.params.id })
    );
    if (!student) {
      return res.status(404).json({ success: false, message: "Student record not found" });
    }
    req.auditAction = "STUDENT_DELETE";
    req.auditResourceType = "student";
    req.auditResourceId = student._id;
    res.json({ success: true, message: "Student deleted successfully" });
  } catch (err) {
    handleStudentError(err, res);
  }
};

module.exports = {
  getStudents,
  getStudentById,
  createStudent,
  importStudentsCsv,
  updateStudent,
  deleteStudent,
};
