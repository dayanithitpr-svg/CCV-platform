const mongoose = require("mongoose");

const CertificateSchema = new mongoose.Schema(
  {
    certificateId: { type: String, required: true, unique: true, trim: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    grade: { type: String, required: true },
    completionDate: { type: String, required: true },
    institutionId: { type: String, default: "" },
    certificateType: { type: String, default: "Certificate of Completion" },
    
    // Cryptographic Hashes & Off-chain files
    certificateHash: { type: String, required: true }, // SHA-256 hex string starting with 0x
    pdfSha256: { type: String, default: "" },
    pdfUrl: { type: String, default: "" },
    qrVerificationUrl: { type: String, default: "" },

    // Merkle Tree Batch Attributes
    batchId: { type: String, default: "" },
    merkleRoot: { type: String, default: "" },
    merkleProof: [
      {
        position: { type: String, enum: ["left", "right"] },
        data: { type: String },
      },
    ],
    
    // Blockchain On-Chain Transaction Metadata
    transactionHash: { type: String, default: "" },
    blockNumber: { type: Number, default: 0 },
    issuerAddress: { type: String, default: "" },
    issuanceOperationId: { type: String, default: "" },
    issuanceLockExpiresAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ["VERIFIED", "REVOKED", "PENDING", "SUPERSEDED"],
      default: "PENDING",
    },
    lifecycleStatus: {
      type: String,
      enum: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PENDING_BLOCKCHAIN", "ISSUED", "REVOKED", "REJECTED", "FAILED", "SUPERSEDED"],
      default() {
        if (this.status === "VERIFIED") return "ISSUED";
        if (this.status === "REVOKED") return "REVOKED";
        if (this.status === "SUPERSEDED") return "SUPERSEDED";
        if (this.status === "PENDING") return "PENDING_APPROVAL";
        return "DRAFT";
      },
    },
    verificationStatus: {
      type: String,
      enum: ["VERIFIED", "INVALID", "REVOKED", "PENDING", "BLOCKCHAIN_UNAVAILABLE"],
      default() {
        if (this.status === "VERIFIED") return "VERIFIED";
        if (this.status === "REVOKED") return "REVOKED";
        return "PENDING";
      },
    },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    rejectedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: "" },
    issuedAt: { type: Date, default: null },
    pdfIssuedAt: { type: Date, default: null },
    revocationReason: { type: String, default: "" },
    revocationTransactionHash: { type: String, default: "" },
    revocationStatus: { type: String, enum: ["NONE", "PENDING", "FAILED", "CONFIRMED"], default: "NONE" },
    supersededByCertificateId: { type: String, default: "", maxlength: 100 },
    supersededAt: { type: Date, default: null },
    supersessionTransactionHash: { type: String, default: "" },
    supersessionStatus: { type: String, enum: ["NONE", "PENDING", "FAILED", "CONFIRMED"], default: "NONE" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Certificate", CertificateSchema);
