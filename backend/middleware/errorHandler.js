const errorHandler = (err, req, res, next) => {
  const requestedStatus = Number.isInteger(err.statusCode) ? err.statusCode : res.statusCode;
  const statusCode = requestedStatus >= 400 && requestedStatus < 600 ? requestedStatus : 500;
  const isClientError = statusCode >= 400 && statusCode < 500;
  const errorName = typeof err.name === "string" && /^[A-Za-z0-9_]{1,80}$/.test(err.name)
    ? err.name
    : "Error";
  const errorCode = Number.isInteger(err.code) ? err.code : undefined;

  console.error("Global API error:", {
    requestId: req.requestId || null,
    statusCode,
    errorName,
    errorCode,
  });
  res.status(statusCode).json({
    success: false,
    message: isClientError
      ? (err.publicMessage || "Request could not be completed.")
      : "Internal Server Error",
  });
};

module.exports = errorHandler;
