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




// ✅ FIX: import name matches what we use below (case-sensitive)
import schoolAdminReportRouter from "./routes/schooladminreport.js";

import { attachDbClient } from "./middleware/authMiddleware.js";

const { Pool } = pkg;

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
mustEnv("DB_NAME");

// --------------------------------------
// ✅ PostgreSQL Pool
// --------------------------------------
const db = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: (process.env.DB_NAME || "").trim(),
  ssl: { rejectUnauthorized: false },
});

db.on("error", (err) => {
  console.error("🔴 PostgreSQL pool error:", err);
});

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

// Apply CORS to all routes
app.use(cors(corsOptions));

// ✅ Preflight handler (fix: use RegExp instead of "*")
app.options(/.*/, cors(corsOptions));

app.use(express.json());

// --------------------------------------
// Request Logger
// --------------------------------------
app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    const ms = Date.now() - start;
    if (
      req.originalUrl.startsWith("/teacher") ||
      req.originalUrl.startsWith("/auth") ||
      req.originalUrl.startsWith("/schooladmin") ||
      req.originalUrl.startsWith("/student")
    ) {
      console.log(
        `➡️ ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`
      );
    }
  });
  next();
});

// --------------------------------------
// Attach PG client
// --------------------------------------
app.use(attachDbClient(db));

app.get("/debug/db", async (req, res, next) => {
  try {
    const r = await req.db.query("SELECT 1 AS ok, current_database() AS db");
    res.json({ ok: true, ...r.rows[0] });
  } catch (e) {
    next(e);
  }
});

app.get("/debug/env", (req, res) => {
  res.json({
    ok: true,
    DB_HOST: process.env.DB_HOST,
    DB_PORT: process.env.DB_PORT,
    DB_USER: process.env.DB_USER,
    DB_NAME: process.env.DB_NAME,
    SUPERADMIN_TENANT_ID: process.env.SUPERADMIN_TENANT_ID || null,
    NODE_ENV: process.env.NODE_ENV || null,
  });
});

// --------------------------------------
// ROUTES
// --------------------------------------
app.use("/auth", authRoutes);
app.use("/guardian", guardianRoutes);
app.use("/superadmin", superAdminRoutes);

// ✅ Reports router mounted on the correct prefix
// Keep this before any generic "/schooladmin" routers that might have catch-alls.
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
app.use("/student", studentTimetableRouter); // ✅ NEW (same prefix, new endpoints)
app.use("/student/reports", studentReportRouter);
app.use("/student/messages", studentMessagesRouter);
app.use("/api/student/messages", studentMessagesRouter);

/* Legacy alias */
app.use("/api/teacher", teacherUnitPlanning);

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// --------------------------------------
// GLOBAL ERROR HANDLER
// --------------------------------------
app.use((err, req, res, next) => {
  console.error("🔥 Unhandled error:", {
    url: req.originalUrl,
    method: req.method,
    message: err?.message,
    stack: err?.stack,
  });

  res.status(err.statusCode || 500).json({
    error: err.message || "Server error",
  });
});

const PORT = process.env.PORT || 3001;

// --------------------------------------
// STARTUP + DB CHECK
// --------------------------------------
(async () => {
  try {
    const r = await db.query("SELECT now() AS now, current_database() AS db");
    console.log("✅ DB connected:", r.rows[0]);
  } catch (e) {
    console.error("❌ DB startup connect failed:", e);
  }

  app.listen(PORT, () => {
    console.log(`🔥 Server running on port ${PORT}`);
  });
})();
