const mongoose = require("mongoose");

const AuthSessionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  familyId: { type: String, required: true },
  tokenHash: { type: String, required: true, unique: true, select: false },
  tokenVersion: { type: Number, required: true },
  expiresAt: { type: Date, required: true },
  usedAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
  replacedByTokenHash: { type: String, default: null, select: false },
}, { timestamps: true });

AuthSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
AuthSessionSchema.index({ user: 1, familyId: 1, revokedAt: 1 });

module.exports = mongoose.model("AuthSession", AuthSessionSchema);
