// C:\Users\otunb\openacademy\server\server.js
import dotenv from "dotenv";
import { readFileSync } from "node:fs";
dotenv.config();

import express from "express";
import demoRoutes, { demoRequestContext } from "./routes/demo.js";
import { privateAvatars } from "./middleware/privateAvatars.js";
import cors from "cors";
import pkg from "pg";

import schooladminSectionsRouter from "./routes/schooladminSections.js";
import guardianRoutes from "./routes/guardian.js";
import superAdminRoutes from "./routes/superadmin.js";
import schoolAdminRouter from "./routes/schooladmin.js";
import schooladminCalendarRouter from "./routes/schooladminCalendar.js";
import teacherCalendarRouter from "./routes/teacherCalendar.js";
import teacherTimetableRouter from "./routes/teacherTimetable.js";
import teacherAttendanceRouter from "./routes/teacherAttendance.js";
import teacherUnitPlanning from "./routes/teacherUnitPlanning.js";
import teacherCatalog from "./routes/teacherCatalog.js";
import authRoutes from "./routes/auth.js";
import schoolAdminUnitPlanning from "./routes/schoolAdminUnitPlanning.js";
import studentRouter from "./routes/student.js";
import studentTimetableRouter from "./routes/studentTimetable.js";
import teacherGradesRouter from "./routes/teacherGrades.js";
import schooladminTaskSubmissions from "./routes/schooladminTaskSubmissions.js";
import teacherMessages from "./routes/teacherMessages.js";
import studentMessagesRouter from "./routes/studentMessages.js";
import studentReportRouter from "./routes/studentreport.js";
import guardianMessagesRouter from "./routes/guardianMessages.js";
import notificationsRouter from "./routes/notifications.js";

// ✅ FIX: import name matches what we use below (case-sensitive)
import schoolAdminReportRouter from "./routes/schooladminreport.js";

import { attachDbClient } from "./middleware/authMiddleware.js";

const { Pool } = pkg;

// --------------------------------------
// ENV helpers
// --------------------------------------
function mustEnv(key) {
  const v = process.env[key];
  if (!v || String(v).trim().length === 0) {
    console.error(`❌ Missing required env var: ${key}`);
  }
  return v;
}

mustEnv("DB_HOST");
mustEnv("DB_PORT");
mustEnv("DB_USER");
mustEnv("DB_PASSWORD");
mustEnv("DB_NAME");

// --------------------------------------
// ✅ DB Error detection
// --------------------------------------
function isDbDisconnect(err) {
  const msg = String(err?.message || "").toLowerCase();
  const code = String(err?.code || "").toUpperCase();
  return (
    msg.includes("connection terminated unexpectedly") ||
    msg.includes("connection terminated") ||
    msg.includes("client was closed and is not queryable") ||
    msg.includes("server closed the connection unexpectedly") ||
    msg.includes("socket hang up") ||
    msg.includes("econnreset") ||
    msg.includes("timeout exceeded when trying to connect") ||
    msg.includes("etimedout") ||
    ["57P01", "57P02", "57P03", "08006", "08003", "ECONNRESET", "ETIMEDOUT"].includes(code)
  );
}

function isDbConnectTimeout(err) {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("timeout exceeded when trying to connect");
}

// --------------------------------------
// ✅ Pool Factory (real pg.Pool)
// --------------------------------------
function createPool() {
  const useSsl = String(process.env.DB_SSL || "true").toLowerCase() !== "false";

  const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: (process.env.DB_NAME || "").trim(),

    ssl: useSsl ? { rejectUnauthorized: true, ...(process.env.DB_SSL_CA_PATH ? { ca: readFileSync(process.env.DB_SSL_CA_PATH, "utf8") } : {}) } : false,

    max: Number(process.env.PG_POOL_MAX || 20),
    idleTimeoutMillis: Number(process.env.PG_IDLE_TIMEOUT_MS || 30000),

    connectionTimeoutMillis: Number(process.env.PG_CONN_TIMEOUT_MS || 30000),

    keepAlive: true,
    keepAliveInitialDelayMillis: Number(process.env.PG_KEEPALIVE_DELAY_MS || 10000),
    allowExitOnIdle: false,
  });

  pool.on("connect", async (client) => {
    try {
      const statementTimeoutMs = Number(process.env.PG_STATEMENT_TIMEOUT_MS || 60000);
      const idleInTxMs = Number(process.env.PG_IDLE_IN_TX_TIMEOUT_MS || 60000);

      await client.query(`SET statement_timeout = ${statementTimeoutMs}`);
      await client.query(`SET idle_in_transaction_session_timeout = ${idleInTxMs}`);
    } catch (e) {
      console.warn("🟠 Warning: could not apply session timeouts:", e?.message || e);
    }
  });

  pool.on("error", (err) => {
    console.error("🔴 PostgreSQL pool error:", {
      message: err?.message,
      code: err?.code,
      stack: err?.stack,
    });
  });

  return pool;
}

// Current live pool (we can swap it safely)
let _pool = createPool();

// Recreate guard (prevents stampede)
let _recreating = null;
let _lastRecreateAt = 0;

async function recreatePool(reason) {
  const now = Date.now();
  const minGap = Number(process.env.PG_RECREATE_MIN_GAP_MS || 5000);

  if (now - _lastRecreateAt < minGap) return;
  if (_recreating) return _recreating;

  _lastRecreateAt = now;

  _recreating = (async () => {
    const old = _pool;
    console.warn("🟡 Recreating PG pool...", { reason });

    const next = createPool();

    try {
      await next.query("SELECT 1 AS ok");
      _pool = next;
      console.log("✅ PG pool recreated and verified");
    } catch (e) {
      console.error("❌ PG pool recreate failed:", e?.message || e);
      try {
        await next.end();
      } catch (_) {}
      return;
    }

    try {
      await old.end();
      console.log("✅ Old PG pool closed");
    } catch (e) {
      console.warn("🟠 Warning: error closing old PG pool:", e?.message || e);
    }
  })().finally(() => {
    _recreating = null;
  });

  return _recreating;
}

// --------------------------------------
// ✅ Pool SHIM that still passes instanceof Pool
// (so attachDbClient(pool) won't throw)
// --------------------------------------
const poolShim = Object.create(Pool.prototype);

poolShim.query = async (...args) => {
  try {
    return await _pool.query(...args);
  } catch (err) {
    if (isDbDisconnect(err) || isDbConnectTimeout(err)) {
      recreatePool(err?.message || "db_error").catch(() => {});
    }
    throw err;
  }
};

poolShim.connect = async (...args) => {
  try {
    return await _pool.connect(...args);
  } catch (err) {
    if (isDbDisconnect(err) || isDbConnectTimeout(err)) {
      recreatePool(err?.message || "db_error").catch(() => {});
    }
    throw err;
  }
};

poolShim.end = async () => {
  return _pool.end();
};

Object.defineProperty(poolShim, "totalCount", { get: () => _pool.totalCount });
Object.defineProperty(poolShim, "idleCount", { get: () => _pool.idleCount });
Object.defineProperty(poolShim, "waitingCount", { get: () => _pool.waitingCount });

// --------------------------------------
// Express setup
// --------------------------------------
const app = express();
app.set("trust proxy", "loopback");

// --------------------------------------
// ✅ CORS (FIXED for production + dev)
// --------------------------------------
function parseCorsOrigins() {
  // In App Runner, set:
  // CORS_ORIGINS=https://www.skoolharbor.com,https://skoolharbor.com
  const raw = String(process.env.CORS_ORIGINS || "").trim();

  // default allowlist for local + your prod domain
  const defaults = [
   // "http://localhost:3000",
   // "http://127.0.0.1:3000",
    "https://www.skoolharbor.com",
    "https://skoolharbor.com",
  ];

  const fromEnv = raw
    ? raw.split(",").map((s) => s.trim()).filter(Boolean)
    : [];

  // de-dupe
  return Array.from(new Set([...defaults, ...fromEnv]));
}

const allowedOrigins = parseCorsOrigins();

const corsOptions = {
  origin: (origin, cb) => {
    // allow server-to-server / curl (no Origin header)
    if (!origin) return cb(null, true);

    if (allowedOrigins.includes(origin)) return cb(null, true);

    return cb(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true,
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "Accept",
    "X-Requested-With",
    "Cache-Control",
    "Pragma",
  ],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
};

app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));

// --------------------------------------
// Body parsing (keep BEFORE routes)
// --------------------------------------
app.use(
  express.json({
    limit: process.env.JSON_BODY_LIMIT || "5mb",
  })
);

// --------------------------------------
// Request Logger (ROBUST)
// --------------------------------------
app.use((req, res, next) => {
  const start = Date.now();

  req._rid =
    "req-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

  res.on("finish", () => {
    const ms = Date.now() - start;

    if (
      req.originalUrl.startsWith("/teacher") ||
      req.originalUrl.startsWith("/auth") ||
      req.originalUrl.startsWith("/guardian") ||
      req.originalUrl.startsWith("/schooladmin") ||
      req.originalUrl.startsWith("/student") ||
      req.originalUrl.startsWith("/api/teacher") ||
      req.originalUrl.startsWith("/api/student")
    ) {
      console.log(
        `➡️ [${req._rid}] ${req.method} ${req.originalUrl.split("?")[0]} -> ${res.statusCode} (${ms}ms)`
      );
    }
  });

  next();
});

// --------------------------------------
// Attach PG client (do NOT break routes)
// --------------------------------------
app.use(attachDbClient(poolShim));
app.use(privateAvatars);
app.use(demoRequestContext);
app.use("/demo", demoRoutes);

// --------------------------------------
// Debug routes
// --------------------------------------
// --------------------------------------
// ROUTES (UNCHANGED order/prefixes)
// --------------------------------------
app.use("/auth", authRoutes);
app.use("/guardian", guardianRoutes);
app.use("/superadmin", superAdminRoutes);
app.use("/guardian/messages", guardianMessagesRouter);

// ✅ Reports router mounted on the correct prefix
app.use("/schooladmin/reports", schoolAdminReportRouter);

app.use("/schooladmin", schoolAdminRouter);
app.use("/schooladmin", schooladminSectionsRouter);
app.use("/schooladmin", schooladminCalendarRouter);
app.use("/schooladmin", schoolAdminUnitPlanning);

app.use("/teacher", teacherCalendarRouter);
app.use("/teacher", teacherTimetableRouter);
app.use("/teacher", teacherAttendanceRouter);
app.use("/teacher", teacherUnitPlanning);
app.use("/teacher", teacherCatalog);
app.use("/teacher/grades", teacherGradesRouter);
app.use("/teacher/messages", teacherMessages);
app.use("/schooladmin", schooladminTaskSubmissions);

app.use("/student", studentRouter);
app.use("/student", studentTimetableRouter);
app.use("/student/reports", studentReportRouter);
app.use("/student/messages", studentMessagesRouter);

app.use("/teacher/notifications", notificationsRouter);
app.use("/guardian/notifications", notificationsRouter);
app.use("/student/notifications", notificationsRouter);


/* Legacy alias */
app.use("/api/teacher", teacherUnitPlanning);

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.get("/health/db", async (req, res) => {
  try {
    await poolShim.query("SELECT 1");
    res.json({ status: "ok", db: "ok" });
  } catch (e) {
    res.status(503).json({ status: "degraded", db: "down", message: "Database unavailable" });
  }
});

// --------------------------------------
// GLOBAL ERROR HANDLER (GRACEFUL + ROBUST)
// --------------------------------------
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (isDbDisconnect(err) || isDbConnectTimeout(err)) {
    console.error("🔥 DB connectivity issue:", {
      rid: req?._rid,
      url: req.originalUrl.split("?")[0],
      method: req.method,
      message: err?.message,
      code: err?.code,
    });

    return res.status(503).json({
      error: "DB_UNAVAILABLE",
      message: "Temporary database connection issue. Please retry.",
      request_id: req?._rid || null,
    });
  }

  const statusCode = Number(err?.statusCode || err?.status || 500);

  console.error("🔥 Unhandled error:", {
    rid: req?._rid,
    url: req.originalUrl.split("?")[0],
    method: req.method,
    statusCode,
    message: err?.message,
    stack: err?.stack,
  });

  res.status(statusCode).json({
    error: statusCode >= 500 ? "Server error" : "Request error",
    message: statusCode >= 500 ? "Server error" : (err?.message || "Request error"),
    request_id: req?._rid || null,
  });
});

// --------------------------------------
// STARTUP (App Runner friendly)
// --------------------------------------
const PORT = process.env.PORT || 3001;

(async () => {
  try {
    await poolShim.query("SELECT now() AS now, current_database() AS db");
    console.log("✅ DB connected (startup check OK)");
  } catch (e) {
    console.error("❌ DB startup check failed:", e?.message || e);
    // still start server so you can hit /debug/env, /debug/pool, etc.
  }

  // ✅ bind 0.0.0.0 for container environments
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`🔥 Server running on port ${PORT}`);
    console.log(`✅ Allowed CORS origins:`, allowedOrigins);
  });

  process.on("unhandledRejection", (reason) => {
    console.error("🔴 Unhandled Promise Rejection:", reason);
  });

  process.on("uncaughtException", (err) => {
    console.error("🔴 Uncaught Exception:", { message: err?.message, stack: err?.stack });
    process.exit(1);
  });
})();
