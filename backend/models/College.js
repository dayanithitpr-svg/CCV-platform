const mongoose = require("mongoose");

const CollegeSchema = new mongoose.Schema(
  {
    collegeId: { type: String, required: true, unique: true, trim: true, index: true },
    collegeCode: { type: String, required: true, unique: true, trim: true, index: true },
    collegeName: { type: String, required: true, trim: true, index: true },
    state: { type: String, default: "", index: true },
    district: { type: String, default: "", index: true },
    university: { type: String, default: "", index: true },
    address: { type: String, default: "" },
    location: { type: String, default: "" },
    status: { type: String, enum: ["ACTIVE", "INACTIVE"], default: "ACTIVE" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("College", CollegeSchema);
