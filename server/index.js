// index.js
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
import authRoutes from "./routes/auth.js";

const { Pool } = pkg;

// PostgreSQL Pool
const db = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: { rejectUnauthorized: false },
});

db.on("error", (err) => {
  console.error("🔴 PostgreSQL pool error:", err);
});

const app = express();
app.use(cors());
app.use(express.json());

// 🔥 FIX: Attach DB BEFORE any routes
app.use((req, res, next) => {
  req.db = db;
  next();
});

// 🔥 ROUTES
app.use("/guardian", guardianRoutes);
app.use("/superadmin", superAdminRoutes);
app.use("/schooladmin", schoolAdminRouter);
app.use("/auth", authRoutes);
app.use("/schooladmin", schooladminSectionsRouter);
app.use("/schooladmin", schooladminCalendarRouter);
app.use("/teacher", teacherCalendarRouter);
app.use("/teacher", teacherTimetableRouter);
app.use("/teacher", teacherAttendanceRouter);

// Health
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`🔥 Server running on port ${PORT}`);
});
