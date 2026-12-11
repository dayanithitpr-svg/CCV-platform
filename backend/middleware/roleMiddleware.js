const { beginAdministrativeAudit } = require("../services/auditService");

const authorize = (...roles) => {
  return async (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `User role '${req.user ? req.user.role : "unauthenticated"}' is not authorized to access this route`,
      });
    }

    try {
      const auditReady = await beginAdministrativeAudit(req, res);
      if (!auditReady) {
        return res.status(503).json({
          success: false,
          message: "The administrative action could not be safely acknowledged. Check its current status before retrying.",
        });
      }
      return next();
    } catch {
      console.error("Administrative audit intent could not be recorded.");
      return res.status(503).json({
        success: false,
        message: "The administrative action could not be safely acknowledged. Check its current status before retrying.",
      });
    }
  };
};

module.exports = { authorize };
