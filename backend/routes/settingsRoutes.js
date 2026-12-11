const express = require("express");
const PlatformSetting = require("../models/PlatformSetting");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/roleMiddleware");

const router = express.Router();

router.use(protect);

router.get("/", authorize("admin", "college_admin", "super_admin"), async (req, res, next) => {
  try {
    let settings = await PlatformSetting.findOne({ key: "platform" });
    if (!settings) {
      settings = new PlatformSetting({ key: "platform" }).toObject();
      delete settings._id;
      delete settings.__v;
    }
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
});

router.put("/", authorize("admin", "super_admin"), async (req, res, next) => {
  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ success: false, message: "Settings request must be an object." });
    }
    const allowed = [
      "universityName",
      "platformCode",
      "contactEmail",
      "supportPhone",
      "autoAnchorEnabled",
      "emailNotifications",
      "verificationPublicAccess",
    ];
    const booleanFields = new Set(["autoAnchorEnabled", "emailNotifications", "verificationPublicAccess"]);
    for (const key of allowed) {
      if (!Object.prototype.hasOwnProperty.call(req.body, key)) continue;
      const expectedType = booleanFields.has(key) ? "boolean" : "string";
      if (typeof req.body[key] !== expectedType) {
        return res.status(400).json({ success: false, message: `Invalid value for ${key}.` });
      }
    }
    const updates = {};
    allowed.forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) updates[key] = req.body[key];
    });
    const settings = await PlatformSetting.findOneAndUpdate(
      { key: "platform" },
      { $set: updates, $setOnInsert: { key: "platform" } },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    req.auditAction = "PLATFORM_SETTINGS_UPDATE";
    req.auditResourceType = "platform_settings";
    req.auditResourceId = "platform";
    res.json({ success: true, data: settings, message: "Platform settings saved successfully" });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
