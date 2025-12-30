// backend/routes/studentreport.js
// Student-facing endpoints for Academic Reports (PDFs)
// - Lists the authenticated student's reports
// - Returns a signed S3 URL for a specific report (only if it belongs to the student)

import express from "express";
import { requireStudent } from "../middleware/authMiddleware.js";

import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const router = express.Router();

/* ---------------- S3 ----------------
   Keep config aligned with schooladminreport.js
*/

const AWS_REGION = process.env.AWS_AVATAR_REGION ||
  "af-south-1";

const AWS_ACCESS_KEY_ID =
  process.env.AWS_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY || "";
const AWS_SECRET_ACCESS_KEY =
  process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY || "";

const REPORT_PDF_BUCKET =
  process.env.AWS_AVATAR_BUCKET ||
  "";

const s3 =
  REPORT_PDF_BUCKET && AWS_ACCESS_KEY_ID && AWS_SECRET_ACCESS_KEY
    ? new S3Client({
        region: AWS_REGION,
        credentials: {
          accessKeyId: AWS_ACCESS_KEY_ID,
          secretAccessKey: AWS_SECRET_ACCESS_KEY,
        },
      })
    : null;

function assertS3Configured() {
  if (!REPORT_PDF_BUCKET)
    throw new Error("REPORT bucket not configured. Missing AWS_AVATAR_BUCKET (report PDF bucket).");
  if (!AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
    throw new Error(
      "AWS credentials missing. Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY."
    );
  }
  if (!s3) throw new Error("S3 client not initialized.");
}

function safeText(v) {
  if (v === null || v === undefined) return "";
  return String(v);
}

function requireCurrentUserId(req) {
  const userId = req.authUser?.user_id || req.user?.user_id || req.app_user?.user_id;
  if (!userId) {
    const err = new Error("Missing user_id on request user.");
    err.statusCode = 401;
    throw err;
  }
  return userId;
}

async function setRlsTenantLocal(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, true);", [
    tenantId,
  ]);
}

async function ensureStudentContextTx(req) {
  const db = req.db;
  if (!db?.query) return;

  // Standardize where we read auth from
  if (!req.user) req.user = { ...(req.authUser || {}) };
  else req.user = { ...(req.authUser || {}), ...req.user };

  const userId = req.user?.user_id || req.authUser?.user_id || null;
  if (!userId) return;

  // Derive tenant_id if missing
  if (!req.user?.tenant_id) {
    const { rows } = await db.query(
      `
        SELECT DISTINCT tenant_id
        FROM students
        WHERE user_id = $1::uuid
          AND COALESCE(active, true) = true
        LIMIT 3
      `,
      [userId]
    );

    if (rows?.length === 1) req.user.tenant_id = rows[0].tenant_id;
    else if (rows?.length > 1) req.user._tenant_ambiguous = true;
  }

  const tenantId = req.user?.tenant_id || null;
  if (!tenantId) return;

  await setRlsTenantLocal(db, tenantId);

  // Derive student_id if missing
  if (!req.user?.student_id) {
    const { rows } = await db.query(
      `
        SELECT student_id
        FROM students
        WHERE tenant_id = $1::uuid
          AND user_id = $2::uuid
          AND COALESCE(active, true) = true
        LIMIT 1
      `,
      [tenantId, userId]
    );
    if (rows?.[0]?.student_id) req.user.student_id = rows[0].student_id;
  }
}

function requireTenant(req) {
  const tenantId =
    req.authUser?.tenant_id ||
    req.user?.tenant_id ||
    req.app_user?.tenant_id ||
    req.authUser?.tenantId ||
    req.user?.tenantId;

  if (!tenantId) {
    const err = new Error("Missing tenant_id on request user.");
    err.statusCode = 401;
    throw err;
  }
  return tenantId;
}

function requireStudentId(req) {
  const studentId = req.user?.student_id || req.authUser?.student_id;
  if (!studentId) {
    const err = new Error("Missing student_id on request user.");
    err.statusCode = 401;
    throw err;
  }
  return studentId;
}

async function presignPdf({
  key,
  filename,
  disposition = "inline", // "inline" | "attachment"
  expiresInSeconds = 60 * 30,
}) {
  assertS3Configured();

  const safeDisposition = disposition === "attachment" ? "attachment" : "inline";
  const safeFilename = filename ? String(filename) : "";

  const cmd = new GetObjectCommand({
    Bucket: REPORT_PDF_BUCKET,
    Key: key,
    // Force browser behavior explicitly:
    // - inline => opens in new tab (if PDF viewer available)
    // - attachment => downloads
    ResponseContentDisposition: safeFilename
      ? `${safeDisposition}; filename*=UTF-8''${encodeURIComponent(safeFilename)}`
      : `${safeDisposition}`,
    ResponseContentType: "application/pdf",
  });

  return getSignedUrl(s3, cmd, { expiresIn: expiresInSeconds });
}

function buildFilenameFromReportRow(row) {
  // best-effort filename: report_{academicYear}_{term}.pdf
  const academicYear = safeText(row?.academic_year || "");
  const term = safeText(row?.term || "");
  const reportType = (() => {
    // term stored as TERM_{n}_{MIDTERM|TERM}
    const parts = term.split("_");
    return parts?.[2] ? String(parts[2]).toLowerCase() : "report";
  })();

  const termNo = (() => {
    const parts = term.split("_");
    return parts?.[1] ? String(parts[1]) : "";
  })();

  const pieces = ["report", academicYear, termNo ? `term${termNo}` : "", reportType]
    .filter(Boolean)
    .join("_")
    .replace(/[^a-zA-Z0-9._-]+/g, "_");

  return `${pieces}.pdf`;
}


function parseReportTerm(term) {
  const raw = safeText(term).trim();
  if (!raw) return { termNo: "", termType: "" };

  // Expected: TERM_{n}_{MIDTERM|TERM}
  const m = raw.match(/TERM_(\d+)_(MIDTERM|TERM)/i);
  if (m) {
    return { termNo: safeText(m[1]), termType: safeText(m[2]).toUpperCase() };
  }

  // Fallback patterns (best-effort)
  const n = raw.match(/term\s*(\d+)/i);
  const type = raw.match(/mid/i) ? "MIDTERM" : raw.match(/term/i) ? "TERM" : "";
  return { termNo: n?.[1] ? safeText(n[1]) : "", termType: type };
}

function buildTermLabel(term) {
  const { termNo, termType } = parseReportTerm(term);
  const typeLabel =
    termType === "MIDTERM" ? "Midterm" : termType === "TERM" ? "Term" : "";
  const termLabel = termNo ? `Term ${termNo}` : "";

  // Examples:
  // - TERM_1_MIDTERM => "Midterm Term 1"
  // - TERM_1_TERM    => "Term 1"
  if (typeLabel === "Midterm" && termLabel) return `${typeLabel} ${termLabel}`;
  if (termLabel) return termLabel;
  return typeLabel || safeText(term) || "Report";
}

function withDerivedTermFields(row) {
  const { termNo, termType } = parseReportTerm(row?.term);
  return {
    ...row,
    term_no: termNo ? Number(termNo) : null,
    term_type: termType || null,
    term_label: buildTermLabel(row?.term),
  };
}

/* ---------------- Routes ---------------- */

// ✅ List ALL reports for the current student
// GET /student/reports
router.get("/", requireStudent, async (req, res) => {
  const db = req.db;
  try {
    requireCurrentUserId(req);
    await ensureStudentContextTx(req);

    if (req.user?._tenant_ambiguous) {
      return res.status(400).json({
        error: "Ambiguous tenant for this student. Provide tenant_id in token/context.",
      });
    }

    const tenantId = requireTenant(req);
    const studentId = requireStudentId(req);

    const { rows } = await db.query(
      `
        SELECT
          report_id,
          academic_year,
          term,
          generated_at,
          overall_grade,
          principal_comment
        FROM student_academic_reports
        WHERE tenant_id = $1::uuid
          AND student_id = $2::uuid
        ORDER BY generated_at DESC
      `,
      [tenantId, studentId]
    );

    const enriched = (rows || []).map(withDerivedTermFields);

    return res.json({ ok: true, reports: enriched });
  } catch (err) {
    console.error("[studentreport] list error:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: "Failed to list reports", detail: err.message });
  }
});

// ✅ Get ONE report details (JSON payload, if you need it)
// GET /student/reports/:reportId
router.get("/:reportId", requireStudent, async (req, res) => {
  const db = req.db;
  try {
    requireCurrentUserId(req);
    await ensureStudentContextTx(req);

    const tenantId = requireTenant(req);
    const studentId = requireStudentId(req);
    const { reportId } = req.params;

    const { rows } = await db.query(
      `
        SELECT
          report_id,
          academic_year,
          term,
          generated_at,
          overall_grade,
          class_teacher_comment,
          overall_comment,
          principal_comment,
          data
        FROM student_academic_reports
        WHERE tenant_id = $1::uuid
          AND student_id = $2::uuid
          AND report_id = $3::uuid
        LIMIT 1
      `,
      [tenantId, studentId, reportId]
    );

    if (!rows?.length) return res.status(404).json({ error: "Report not found" });
    return res.json({ ok: true, report: withDerivedTermFields(rows[0]) });
  } catch (err) {
    console.error("[studentreport] get error:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: "Failed to fetch report", detail: err.message });
  }
});

// ✅ Get a SIGNED URL for the PDF (only if report belongs to current student)
// GET /student/reports/:reportId/signed-url
// Query:
//   - download=1  => attachment (download)
//   - (default)   => inline (open in new tab)
router.get("/:reportId/signed-url", requireStudent, async (req, res) => {
  const db = req.db;
  try {
    requireCurrentUserId(req);
    await ensureStudentContextTx(req);

    const tenantId = requireTenant(req);
    const studentId = requireStudentId(req);
    const { reportId } = req.params;

    const { rows } = await db.query(
      `
        SELECT term, academic_year, data
        FROM student_academic_reports
        WHERE tenant_id = $1::uuid
          AND student_id = $2::uuid
          AND report_id = $3::uuid
        LIMIT 1
      `,
      [tenantId, studentId, reportId]
    );

    if (!rows?.length) return res.status(404).json({ error: "Report not found" });

    const row = rows[0];
    const data = row?.data || {};
    const key = data.key || data.s3_key || data.s3Key;
    if (!key) return res.status(400).json({ error: "Report record missing S3 key" });

    const wantsDownload = String(req.query?.download || "").trim() === "1";
    const filename = buildFilenameFromReportRow(row);

    const url = await presignPdf({
      key,
      filename,
      disposition: wantsDownload ? "attachment" : "inline",
    });

    return res.json({ ok: true, url, key });
  } catch (err) {
    console.error("[studentreport] signed-url error:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: "Failed to create signed url", detail: err.message });
  }
});

export default router;
