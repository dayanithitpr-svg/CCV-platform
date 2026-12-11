const mongoose = require("mongoose");

const VerificationLogSchema = new mongoose.Schema(
  {
    eventType: { type: String, enum: ["VERIFICATION", "ADMINISTRATIVE"], default: "VERIFICATION" },
    // Administrative operations are represented by two immutable rows sharing
    // a correlation ID. An intent without an outcome is an interrupted action,
    // not evidence that the mutation succeeded.
    phase: { type: String, enum: ["INTENT", "OUTCOME"], default: null },
    correlationId: { type: String, default: null, maxlength: 64 },
    httpMethod: { type: String, default: "", maxlength: 12 },
    route: { type: String, default: "", maxlength: 240 },
    certificateId: { type: String, default: null },
    verifiedAt: { type: Date, default: Date.now },
    result: {
      type: String,
      enum: [
        "SUCCESS",
        "HASH_MISMATCH",
        "REVOKED",
        "NOT_FOUND",
        "ADMIN_ACTION",
        "PENDING",
        "BLOCKCHAIN_UNAVAILABLE",
        "SUPERSEDED",
        "INVALID",
      ],
      required: true,
    },
    requesterType: {
      type: String,
      enum: ["employer", "student", "admin", "public"],
      default: "employer",
    },
    ipAddress: { type: String, default: "" },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    actorRole: { type: String, default: "" },
    collegeRef: { type: mongoose.Schema.Types.ObjectId, ref: "College", default: null },
    departmentRef: { type: mongoose.Schema.Types.ObjectId, ref: "Department", default: null },
    action: { type: String, default: "" },
    resourceType: { type: String, default: "" },
    resourceId: { type: String, default: "" },
    outcome: { type: String, enum: ["SUCCESS", "FAILURE"], default: null },
    statusCode: { type: Number, default: null },
    reconciledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reconciliationEvidence: { type: String, default: "", maxlength: 160 },
    reconciledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

function createAppendOnlyError() {
  const error = new Error("Verification log entries are append-only.");
  error.code = "AUDIT_LOG_APPEND_ONLY";
  return error;
}

// Verification records are historical evidence. The application may append
// entries, but must not rewrite or remove an existing event. This is a
// Mongoose-level guard only; database credentials and database-side policy
// must also deny updates/deletes for an actual immutability guarantee.
VerificationLogSchema.pre("save", function preventExistingEventMutation() {
  if (!this.isNew) throw createAppendOnlyError();
});

[
  "update",
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findByIdAndUpdate",
  "replaceOne",
  "findOneAndReplace",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
  "findByIdAndDelete",
  "findOneAndRemove",
  "remove",
  "bulkWrite",
  "bulkSave",
].forEach((operation) => {
  VerificationLogSchema.pre(operation, function preventQueryMutation() {
    throw createAppendOnlyError();
  });
});

VerificationLogSchema.pre("deleteOne", { document: true, query: false }, function preventDocumentDelete() {
  throw createAppendOnlyError();
});

module.exports = mongoose.model("VerificationLog", VerificationLogSchema);
