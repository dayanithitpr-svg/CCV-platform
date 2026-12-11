const crypto = require("crypto");
const mongoose = require("mongoose");
const VerificationLog = require("../models/VerificationLog");

const AUDITED_ROLES = new Set([
  "admin",
  "super_admin",
  "college_admin",
  "department_admin",
  "department_staff",
]);
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const AUDIT_FAILURE_BODY = {
  success: false,
  message: "The administrative action could not be safely acknowledged. Check its current status before retrying.",
};
const AUDIT_WRITE_TIMEOUT_MS = 5000;
let cachedMongoClient = null;
let cachedAuditWriteConcern = null;

function getAuditWriteConcernFromHello(hello) {
  if (!hello || hello.ok !== 1) throw new Error("MongoDB topology could not be confirmed for audit persistence.");
  if (hello.setName || hello.msg === "isdbgrid") {
    return { w: "majority", j: true, wtimeout: AUDIT_WRITE_TIMEOUT_MS };
  }
  return { w: 1, j: true, wtimeout: AUDIT_WRITE_TIMEOUT_MS };
}

async function getAuditWriteConcern() {
  const client = mongoose.connection.client;
  if (!client) {
    // Unit tests may invoke the audit service without an open database. The
    // application readiness guard prevents this fallback from being used by
    // live request handlers.
    return { w: "majority", j: true, wtimeout: AUDIT_WRITE_TIMEOUT_MS };
  }
  if (client !== cachedMongoClient) {
    cachedMongoClient = client;
    cachedAuditWriteConcern = null;
  }
  if (!cachedAuditWriteConcern) {
    cachedAuditWriteConcern = mongoose.connection.db.admin()
      .command({ hello: 1 })
      .then(getAuditWriteConcernFromHello);
  }
  return cachedAuditWriteConcern;
}

function isAdministrativeMutation(req) {
  return Boolean(
    req?.user && AUDITED_ROLES.has(req.user.role) && MUTATING_METHODS.has(req.method)
  );
}

function getReferenceId(value) {
  return value?._id || value || null;
}

function getRoutePath(req) {
  if (req?.route?.path) return `${req.baseUrl || ""}${req.route.path}`;
  return typeof req?.path === "string" ? req.path : "";
}

function getAuditFields(req, phase, correlationId, statusCode) {
  const routePath = getRoutePath(req);
  const segments = String(routePath || "").split("/").filter(Boolean);
  const resourceType = req.auditResourceType || segments[1] || "api";
  const candidateResourceId = req.params?.id || req.params?.certificateId || req.params?.studentId || req.params?.batchId;
  const resolvedResourceId = req.auditResourceId ?? candidateResourceId;
  const resourceId = resolvedResourceId === undefined || resolvedResourceId === null
    ? ""
    : String(resolvedResourceId).slice(0, 160);
  const successful = Number.isInteger(statusCode) && statusCode >= 200 && statusCode < 300;

  return {
    eventType: "ADMINISTRATIVE",
    phase,
    correlationId,
    result: "ADMIN_ACTION",
    requesterType: "admin",
    actorId: req.user._id,
    actorRole: req.user.role,
    collegeRef: getReferenceId(req.user.collegeRef),
    departmentRef: getReferenceId(req.user.departmentRef),
    action: String(req.auditAction || `${req.method} ${routePath}`).slice(0, 180),
    resourceType: String(resourceType).slice(0, 80),
    resourceId,
    httpMethod: req.method,
    route: String(routePath).slice(0, 240),
    outcome: phase === "INTENT" ? null : successful ? "SUCCESS" : "FAILURE",
    statusCode: phase === "INTENT" ? null : statusCode,
  };
}

function getAuditEventId(correlationId, phase) {
  const digest = crypto.createHash("sha256")
    .update(`blockcert-audit:${phase}:${correlationId}`)
    .digest("hex");
  return new mongoose.Types.ObjectId(digest.slice(0, 24));
}

function auditReconciliationError(message, code, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function isSafeEvidenceReference(value) {
  return typeof value === "string" && value.length <= 160 &&
    /^[A-Za-z0-9][A-Za-z0-9._:/#-]{0,159}$/.test(value);
}

async function listPendingAdministrativeAudits({ olderThanMinutes = 10, limit = 100, now = new Date() } = {}) {
  const staleMinutes = Number(olderThanMinutes);
  const pageLimit = Number(limit);
  if (!Number.isFinite(staleMinutes) || staleMinutes < 0 || staleMinutes > 10080) {
    throw auditReconciliationError("The pending audit age must be between 0 and 10080 minutes.", "AUDIT_RECONCILIATION_INPUT_INVALID");
  }
  if (!Number.isInteger(pageLimit) || pageLimit < 1 || pageLimit > 500) {
    throw auditReconciliationError("The pending audit limit must be between 1 and 500.", "AUDIT_RECONCILIATION_INPUT_INVALID");
  }

  const cutoff = new Date(now.getTime() - staleMinutes * 60 * 1000);
  const intents = await VerificationLog.find({
    eventType: "ADMINISTRATIVE",
    phase: "INTENT",
    createdAt: { $lte: cutoff },
  }).sort({ createdAt: 1 }).limit(pageLimit).lean();
  if (!intents.length) return [];

  const correlationIds = intents.map((intent) => intent.correlationId).filter(Boolean);
  const outcomes = correlationIds.length
    ? await VerificationLog.find({
      eventType: "ADMINISTRATIVE",
      phase: "OUTCOME",
      correlationId: { $in: correlationIds },
    }).select("correlationId").lean()
    : [];
  const resolvedIds = new Set(outcomes.map((event) => event.correlationId));

  return intents
    .filter((intent) => intent.correlationId && !resolvedIds.has(intent.correlationId))
    .map((intent) => ({
      correlationId: intent.correlationId,
      createdAt: intent.createdAt,
      actorId: intent.actorId ? String(intent.actorId) : null,
      actorRole: intent.actorRole,
      action: intent.action,
      resourceType: intent.resourceType,
      resourceId: intent.resourceId,
      route: intent.route,
    }));
}

async function reconcileAdministrativeAudit({ correlationId, outcome, evidenceReference, operatorId }) {
  if (typeof correlationId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(correlationId)) {
    throw auditReconciliationError("A valid audit correlation ID is required.", "AUDIT_RECONCILIATION_INPUT_INVALID");
  }
  if (!new Set(["SUCCESS", "FAILURE"]).has(outcome)) {
    throw auditReconciliationError("The observed outcome must be SUCCESS or FAILURE.", "AUDIT_RECONCILIATION_INPUT_INVALID");
  }
  if (!isSafeEvidenceReference(evidenceReference)) {
    throw auditReconciliationError("A structured evidence reference is required; free-text notes are not accepted.", "AUDIT_RECONCILIATION_INPUT_INVALID");
  }
  if (!mongoose.isValidObjectId(operatorId)) {
    throw auditReconciliationError("A valid operator user ID is required.", "AUDIT_RECONCILIATION_INPUT_INVALID");
  }

  const intent = await VerificationLog.findOne({
    eventType: "ADMINISTRATIVE",
    phase: "INTENT",
    correlationId,
  }).lean();
  if (!intent) {
    throw auditReconciliationError("The audit intent was not found.", "AUDIT_INTENT_NOT_FOUND", 404);
  }

  const existingOutcome = await VerificationLog.findOne({
    eventType: "ADMINISTRATIVE",
    phase: "OUTCOME",
    correlationId,
  }).lean();
  if (existingOutcome) {
    return { reconciled: false, alreadyReconciled: true, event: existingOutcome };
  }

  const eventId = getAuditEventId(correlationId, "OUTCOME");
  const reconciledEvent = {
    _id: eventId,
    eventType: "ADMINISTRATIVE",
    phase: "OUTCOME",
    correlationId,
    result: "ADMIN_ACTION",
    requesterType: "admin",
    actorId: intent.actorId || null,
    actorRole: intent.actorRole || "",
    collegeRef: intent.collegeRef || null,
    departmentRef: intent.departmentRef || null,
    action: intent.action || "",
    resourceType: intent.resourceType || "",
    resourceId: intent.resourceId || "",
    httpMethod: intent.httpMethod || "",
    route: intent.route || "",
    outcome,
    statusCode: null,
    reconciledBy: new mongoose.Types.ObjectId(String(operatorId)),
    reconciliationEvidence: evidenceReference,
    reconciledAt: new Date(),
  };

  try {
    const writeConcern = await getAuditWriteConcern();
    const [event] = await VerificationLog.create([reconciledEvent], writeConcern);
    return { reconciled: true, alreadyReconciled: false, event };
  } catch (error) {
    if (error?.code !== 11000) throw error;

    // Every OUTCOME for a correlation ID uses the same MongoDB _id. The built-in
    // _id uniqueness constraint makes concurrent reconciliation attempts safe
    // without creating an application index on the existing database.
    const winner = await VerificationLog.findById(eventId).lean();
    if (!winner) throw error;
    if (winner.outcome !== outcome || winner.reconciliationEvidence !== evidenceReference) {
      throw auditReconciliationError(
        "This audit intent was reconciled with different evidence; operator review is required.",
        "AUDIT_RECONCILIATION_CONFLICT",
        409
      );
    }
    return { reconciled: false, alreadyReconciled: true, event: winner };
  }
}

async function recordAdministrativeAudit({ req, statusCode, phase = "OUTCOME", correlationId }) {
  if (!isAdministrativeMutation(req)) return null;
  const eventPhase = phase === "INTENT" ? "INTENT" : "OUTCOME";
  const eventId = correlationId || req.administrativeAudit?.correlationId || crypto.randomUUID();
  const fields = getAuditFields(req, eventPhase, eventId, statusCode);
  const intentFields = req.administrativeAudit?.intentFields;
  if (eventPhase === "OUTCOME" && intentFields) {
    ["actorId", "actorRole", "collegeRef", "departmentRef", "action", "resourceType", "resourceId", "httpMethod", "route"]
      .forEach((key) => { fields[key] = intentFields[key]; });
  }
  const writeConcern = await getAuditWriteConcern();
  const [event] = await VerificationLog.create(
    [{ ...fields, _id: getAuditEventId(eventId, eventPhase) }],
    writeConcern
  );
  return event;
}

function installOutcomeResponseGate(req, res, state) {
  const originalJson = res.json;
  const originalSend = res.send;
  const originalEnd = res.end;

  const finalize = (sendResponse, statusCode, jsonResponse) => {
    if (state.outcomePromise) return state.outcomePromise;

    state.finalizing = true;
    state.outcomePromise = (async () => {
      try {
        await recordAdministrativeAudit({
          req,
          statusCode,
          phase: "OUTCOME",
          correlationId: state.correlationId,
        });
        state.outcomePersisted = true;
        return sendResponse();
      } catch {
        console.error("Administrative audit outcome could not be recorded.");
        if (res.headersSent) return originalEnd.call(res);
        res.statusCode = 503;
        if (jsonResponse) return originalJson.call(res, AUDIT_FAILURE_BODY);
        if (typeof res.setHeader === "function") {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
        }
        return originalEnd.call(res, JSON.stringify(AUDIT_FAILURE_BODY));
      }
    })();
    return state.outcomePromise;
  };

  if (typeof originalJson === "function") {
    res.json = function auditedJson(body) {
      if (state.finalizing || state.outcomePersisted) return originalJson.call(this, body);
      return finalize(
        () => originalJson.call(this, body),
        this.statusCode,
        true
      );
    };
  }

  if (typeof originalSend === "function") {
    res.send = function auditedSend(body) {
      if (state.finalizing || state.outcomePersisted) return originalSend.call(this, body);
      return finalize(
        () => originalSend.call(this, body),
        this.statusCode,
        false
      );
    };
  }

  if (typeof originalEnd === "function") {
    res.end = function auditedEnd(...args) {
      if (state.finalizing || state.outcomePersisted) return originalEnd.apply(this, args);
      return finalize(
        () => originalEnd.apply(this, args),
        this.statusCode,
        false
      );
    };
  }
}

async function beginAdministrativeAudit(req, res) {
  if (!isAdministrativeMutation(req)) return true;
  if (req.administrativeAudit?.intentPersisted) return true;

  const state = {
    correlationId: crypto.randomUUID(),
    intentPersisted: false,
    outcomePersisted: false,
    outcomePromise: null,
    finalizing: false,
  };
  req.administrativeAudit = state;
  state.intentFields = getAuditFields(req, "INTENT", state.correlationId);

  try {
    await recordAdministrativeAudit({
      req,
      phase: "INTENT",
      correlationId: state.correlationId,
    });
    state.intentPersisted = true;
    installOutcomeResponseGate(req, res, state);
    return true;
  } catch {
    console.error("Administrative audit intent could not be recorded.");
    return false;
  }
}

module.exports = {
  beginAdministrativeAudit,
  getAuditWriteConcernFromHello,
  isAdministrativeMutation,
  listPendingAdministrativeAudits,
  reconcileAdministrativeAudit,
  recordAdministrativeAudit,
};
