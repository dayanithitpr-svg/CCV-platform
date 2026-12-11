const express = require("express");
const path = require("path");
const crypto = require("crypto");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const { validateJwtConfig } = require("./config/security");
const { resolveCorsOrigins } = require("./config/cors");
const { resolveTrustProxyHops } = require("./config/trustProxy");
const { authRateLimit, isHighFrequencySessionRoute, sessionRateLimit } = require("./config/rateLimitPolicy");
const { getFrontendBaseUrl } = require("./services/qrService");
validateJwtConfig();

const connectDB = require("./config/db");
const errorHandler = require("./middleware/errorHandler");

const authRoutes = require("./routes/authRoutes");
const collegeRoutes = require("./routes/collegeRoutes");
const departmentRoutes = require("./routes/departmentRoutes");
const studentRoutes = require("./routes/studentRoutes");
const courseRoutes = require("./routes/courseRoutes");
const certificateRoutes = require("./routes/certificateRoutes");
const batchRoutes = require("./routes/batchRoutes");
const verifyRoutes = require("./routes/verifyRoutes");
const statsRoutes = require("./routes/statsRoutes");
const documentRoutes = require("./routes/documentRoutes");
const settingsRoutes = require("./routes/settingsRoutes");

const app = express();
app.set("trust proxy", resolveTrustProxyHops(process.env.TRUST_PROXY_HOPS, process.env.NODE_ENV));

// Generate a server-side ID for correlating safe operational logs and responses.
app.use((req, res, next) => {
  req.requestId = crypto.randomUUID();
  res.setHeader("X-Request-ID", req.requestId);
  next();
});

// Security Middlewares
app.use(helmet({ crossOriginResourcePolicy: false }));
const corsOrigins = resolveCorsOrigins(process.env.CORS_ORIGIN, process.env.NODE_ENV);
app.use(cors({
  credentials: true,
  exposedHeaders: ["X-Request-ID"],
  origin(origin, callback) {
    if (!origin || corsOrigins.includes(origin)) return callback(null, true);
    const corsError = new Error("Origin is not allowed by CORS");
    corsError.statusCode = 403;
    corsError.publicMessage = "Origin is not allowed by CORS";
    return callback(corsError);
  },
}));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Rate limiter for public verification
const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // max 100 requests per IP
  message: { success: false, message: "Too many verification requests from this IP, please try again later." },
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: authRateLimit(),
  skip: (req) => isHighFrequencySessionRoute(req.path),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many authentication requests. Please try again later." },
});
const sessionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: sessionRateLimit(),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many session requests. Please try again later." },
});

// Liveness reports only that the process is responding.
app.get("/api/health/live", (req, res) => {
  res.status(200).json({ status: "alive" });
});

// Readiness requires a connected database and a successful lightweight ping.
const readinessHandler = async (req, res) => {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return res.status(503).json({ success: false, status: "not_ready" });
  }

  try {
    await mongoose.connection.db.command({ ping: 1 });
    return res.status(200).json({ success: true, status: "ready" });
  } catch {
    return res.status(503).json({ success: false, status: "not_ready" });
  }
};

app.get("/api/health/ready", readinessHandler);
app.get("/api/health", readinessHandler);

// Keep database-dependent API handlers from running while MongoDB is disconnected.
app.use("/api", (req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ success: false, message: "Service temporarily unavailable." });
  }
  return next();
});
// API Routes
app.use("/api/auth", authLimiter, sessionLimiter, authRoutes);
app.use("/api/colleges", collegeRoutes);
app.use("/api/departments", departmentRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/certificates", certificateRoutes);
app.use("/api/batches", batchRoutes);
app.use("/api/verify", verifyLimiter, verifyRoutes);
app.use("/api/dashboard", statsRoutes);
app.use("/api/settings", settingsRoutes);

// 404 Route
app.use((req, res, next) => {
  res.status(404).json({ success: false, message: "API route not found" });
});

// Global Error Handler
app.use(errorHandler);

const parsedPort = process.env.PORT === undefined ? 5000 : Number(process.env.PORT);
if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}
const PORT = parsedPort;

async function startServer() {
  if (process.env.NODE_ENV === "production") {
    const frontendUrl = new URL(getFrontendBaseUrl());
    if (!corsOrigins.includes(frontendUrl.origin)) {
      throw new Error("CORS_ORIGIN must include the FRONTEND_URL origin in production.");
    }
  }
  await connectDB();
  return new Promise((resolve, reject) => {
    const server = app.listen(PORT, () => {
      console.log(`====================================================`);
      console.log(`BlockCert Backend API Server running on port ${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV}`);
      console.log(`CORS Allowed Origins: ${corsOrigins.join(", ")}`);
      console.log(`====================================================`);
      resolve(server);
    });
    server.once("error", reject);
  });
}

function installGracefulShutdown(server) {
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Backend received ${signal}; closing HTTP connections.`);
    const timeout = setTimeout(() => {
      server.closeAllConnections?.();
      mongoose.disconnect().finally(() => { process.exitCode = 1; });
    }, 10000);
    timeout.unref();
    server.close(async () => {
      clearTimeout(timeout);
      await mongoose.disconnect().catch(() => {});
      console.log("Backend shutdown complete.");
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return () => {
    process.removeListener("SIGINT", shutdown);
    process.removeListener("SIGTERM", shutdown);
  };
}

if (require.main === module) {
  startServer().then(installGracefulShutdown).catch(async (error) => {
    await mongoose.disconnect().catch(() => {});
    const errorCode = [
      "DATABASE_CONFIG_INVALID",
      "DATABASE_URI_NAME_MISMATCH",
      "DATABASE_CONNECTION_FAILED",
      "DATABASE_IDENTITY_MISMATCH",
    ].includes(error.code)
      ? error.code
      : "STARTUP_FAILED";
    console.error(`Backend startup failed (${errorCode}).`);
    process.exitCode = 1;
  });
}

module.exports = { app, startServer, installGracefulShutdown };
