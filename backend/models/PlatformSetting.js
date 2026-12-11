const mongoose = require("mongoose");

const PlatformSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: "platform" },
    universityName: { type: String, default: "" },
    platformCode: { type: String, default: "" },
    contactEmail: { type: String, default: "" },
    supportPhone: { type: String, default: "" },
    autoAnchorEnabled: { type: Boolean, default: false },
    emailNotifications: { type: Boolean, default: false },
    verificationPublicAccess: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("PlatformSetting", PlatformSettingSchema);
