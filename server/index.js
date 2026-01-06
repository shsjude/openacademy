// C:\Users\otunb\openacademy\server\server.js
import dotenv from "dotenv";
dotenv.config();

import express from "express";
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

    ssl: useSsl ? { rejectUnauthorized: false } : false,

    max: Number(process.env.PG_POOL_MAX || 20),
    idleTimeoutMillis: Number(process.env.PG_IDLE_TIMEOUT_MS || 30000),

    // ✅ 10s can be too aggressive during bursts / DB restarts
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

// Query forwards to the current pool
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

// connect forwards too (in case any route uses pool.connect())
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

// end forwards to current pool
poolShim.end = async () => {
  return _pool.end();
};

// Optional helpers for debug visibility
Object.defineProperty(poolShim, "totalCount", { get: () => _pool.totalCount });
Object.defineProperty(poolShim, "idleCount", { get: () => _pool.idleCount });
Object.defineProperty(poolShim, "waitingCount", { get: () => _pool.waitingCount });

// --------------------------------------
// Express setup
// --------------------------------------
const app = express();

// --------------------------------------
// ✅ CORS
// --------------------------------------
const corsOptions = {
  origin: "http://localhost:3000",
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
        `➡️ [${req._rid}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`
      );
    }
  });

  next();
});

// --------------------------------------
// Attach PG client (do NOT break routes)
// --------------------------------------
app.use(attachDbClient(poolShim));

// --------------------------------------
// Debug routes
// --------------------------------------
app.get("/debug/db", async (req, res, next) => {
  try {
    const r = await req.db.query("SELECT 1 AS ok, now() AS now, current_database() AS db");
    res.json({ ok: true, ...r.rows[0] });
  } catch (e) {
    next(e);
  }
});

app.get("/debug/pool", (req, res) => {
  res.json({
    ok: true,
    totalCount: poolShim.totalCount,
    idleCount: poolShim.idleCount,
    waitingCount: poolShim.waitingCount,
    max: Number(process.env.PG_POOL_MAX || 20),
    connTimeoutMs: Number(process.env.PG_CONN_TIMEOUT_MS || 30000),
  });
});

app.get("/debug/env", (req, res) => {
  res.json({
    ok: true,
    DB_HOST: process.env.DB_HOST,
    DB_PORT: process.env.DB_PORT,
    DB_USER: process.env.DB_USER,
    DB_NAME: process.env.DB_NAME,
    DB_SSL: process.env.DB_SSL || "true",
    SUPERADMIN_TENANT_ID: process.env.SUPERADMIN_TENANT_ID || null,
    NODE_ENV: process.env.NODE_ENV || null,
    PG_POOL_MAX: process.env.PG_POOL_MAX || null,
    PG_IDLE_TIMEOUT_MS: process.env.PG_IDLE_TIMEOUT_MS || null,
    PG_CONN_TIMEOUT_MS: process.env.PG_CONN_TIMEOUT_MS || null,
    PG_STATEMENT_TIMEOUT_MS: process.env.PG_STATEMENT_TIMEOUT_MS || null,
    PG_IDLE_IN_TX_TIMEOUT_MS: process.env.PG_IDLE_IN_TX_TIMEOUT_MS || null,
  });
});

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
app.use("/api/teacher/messages", teacherMessages);
app.use("/schooladmin", schooladminTaskSubmissions);

app.use("/student", studentRouter);
app.use("/student", studentTimetableRouter);
app.use("/student/reports", studentReportRouter);
app.use("/student/messages", studentMessagesRouter);
app.use("/api/student/messages", studentMessagesRouter);


app.use("/api/teacher/notifications", notificationsRouter);
app.use("/api/guardian/notifications", notificationsRouter);
app.use("/api/student/notifications", notificationsRouter);

// (optional legacy aliases if you prefer)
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
    res.status(503).json({ status: "degraded", db: "down", message: e?.message || "db error" });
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
      url: req.originalUrl,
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
    url: req.originalUrl,
    method: req.method,
    statusCode,
    message: err?.message,
    stack: err?.stack,
  });

  res.status(statusCode).json({
    error: statusCode >= 500 ? "Server error" : "Request error",
    message: err?.message || "Server error",
    request_id: req?._rid || null,
  });
});

// --------------------------------------
// STARTUP + SHUTDOWN (ROBUST)
// --------------------------------------
const PORT = process.env.PORT || 3001;
let httpServer = null;

async function shutdown(signal) {
  console.log(`🛑 Received ${signal}. Shutting down gracefully...`);

  const closeServer = () =>
    new Promise((resolve) => {
      try {
        if (!httpServer) return resolve();
        httpServer.close(() => resolve());
      } catch (_) {
        resolve();
      }
    });

  const closeDb = async () => {
    try {
      await poolShim.end();
      console.log("✅ DB pool closed");
    } catch (e) {
      console.error("❌ Error closing DB pool:", e?.message || e);
    }
  };

  try {
    await closeServer();
    await closeDb();
  } finally {
    process.exit(0);
  }
}

(async () => {
  try {
    await poolShim.query("SELECT now() AS now, current_database() AS db");
    console.log("✅ DB connected (startup check OK)");
  } catch (e) {
    console.error("❌ DB startup check failed:", e?.message || e);
    // still start server so you can hit /debug/env, /debug/pool, etc.
  }

  httpServer = app.listen(PORT, () => {
    console.log(`🔥 Server running on port ${PORT}`);
  });

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  process.on("unhandledRejection", (reason) => {
    console.error("🔴 Unhandled Promise Rejection:", reason);
  });

  process.on("uncaughtException", (err) => {
    console.error("🔴 Uncaught Exception:", { message: err?.message, stack: err?.stack });
    shutdown("uncaughtException");
  });
})();
