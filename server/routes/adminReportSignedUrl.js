// C:\Users\otunb\openacademy\server\routes\adminReportSignedUrl.js
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Admin/Teacher/Guardian/Student signed-url handler for Academic Reports PDFs.
 *
 * IMPORTANT:
 * - guardian.js does NOT export its internal helpers (it only exports default router).
 * - So this file must NOT import named exports from guardian.js.
 * - Instead, we implement the SAME logic here, using the SAME tables/columns.
 */

/* =========================================================
   ✅ req/auth helpers (matches guardian.js pattern)
   ========================================================= */

function getTenantId(req) {
  if (!req.authUser || !req.authUser.tenant_id) {
    throw Object.assign(new Error("No tenant on auth user"), { statusCode: 500 });
  }
  return req.authUser.tenant_id;
}

function getCurrentUserId(req) {
  if (!req.authUser || !req.authUser.user_id) {
    throw Object.assign(new Error("No user_id on auth user"), { statusCode: 500 });
  }
  return req.authUser.user_id;
}

async function setCurrentTenant(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
    String(tenantId),
  ]);
}

function normalizeRole(role) {
  return String(role || "").trim().toUpperCase();
}

/* =========================================================
   ✅ S3 helpers (matches guardian.js for submissions/reports)
   ========================================================= */

function getSubmissionBucket() {
  return process.env.AWS_AVATAR_BUCKET || "";
}

function getSubmissionRegion() {
  return process.env.AWS_AVATAR_REGION || process.env.AWS_REGION || "us-east-1";
}

let _s3Submission = null;
function getS3Submissions() {
  if (_s3Submission) return _s3Submission;
  _s3Submission = new S3Client({ region: getSubmissionRegion() });
  return _s3Submission;
}

/* =========================================================
   ✅ Introspection helpers (matches guardian.js)
   ========================================================= */

async function getTableColumns(db, tableName) {
  const r = await db.query(
    `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1
    `,
    [tableName]
  );
  return new Set((r.rows || []).map((x) => x.column_name));
}

function hasCol(cols, name) {
  return cols && cols.has(name);
}

/**
 * Same resolver as guardian.js (student_academic_reports preferred),
 * supports older schemas by probing for columns.
 */
async function resolveStudentAcademicReportsMeta(db) {
  const preferred = "student_academic_reports";
  const hasPreferred = await db.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1 LIMIT 1`,
    [preferred]
  );

  const candidates = hasPreferred.rowCount
    ? [preferred]
    : [
        "student_admin_reports",
        "admin_reports",
        "student_reports",
        "report_cards",
        "student_academic_reports",
      ];

  for (const t of candidates) {
    const ok = await db.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1 LIMIT 1`,
      [t]
    );
    if (!ok.rowCount) continue;

    const cols = await getTableColumns(db, t);
    if (!hasCol(cols, "tenant_id") || !hasCol(cols, "student_id")) continue;

    const pk =
      (hasCol(cols, "report_id") && "report_id") ||
      (hasCol(cols, "id") && "id") ||
      null;

    const fileKey =
      (hasCol(cols, "pdf_s3_key") && "pdf_s3_key") ||
      (hasCol(cols, "pdf_key") && "pdf_key") ||
      (hasCol(cols, "s3_key") && "s3_key") ||
      (hasCol(cols, "file_key") && "file_key") ||
      (hasCol(cols, "file_url") && "file_url") ||
      (hasCol(cols, "url") && "url") ||
      null;

    const jsonCol =
      ["data", "report_data", "payload", "metadata", "details", "json"].find((n) =>
        hasCol(cols, n)
      ) || null;

    return { tableName: t, table: t, cols, pkCol: pk, fileKeyCol: fileKey, jsonCol };
  }

  return null;
}

/* =========================================================
   ✅ Authorization helpers (exact tables as guardian.js)
   ========================================================= */

/**
 * (tenant_id + user_id) -> guardians.guardian_id
 */
async function getGuardianIdOrThrow(db, tenantId, userId) {
  const r = await db.query(
    `
      SELECT guardian_id
      FROM guardians
      WHERE tenant_id = $1
        AND user_id = $2
      LIMIT 1
    `,
    [tenantId, userId]
  );

  if (!r.rowCount) {
    const err = new Error("Guardian not found for this tenant.");
    err.statusCode = 403;
    throw err;
  }

  return r.rows[0].guardian_id;
}

/**
 * Strong ownership check (student_guardians has tenant_id)
 * NOTE: returns boolean (same behavior as guardian.js)
 */
async function assertGuardianOwnsStudent(db, tenantId, guardianId, studentId) {
  if (!tenantId || !guardianId || !studentId) return false;

  const r = await db.query(
    `
      SELECT 1
      FROM student_guardians
      WHERE tenant_id = $1
        AND guardian_id = $2
        AND student_id = $3
      LIMIT 1
    `,
    [tenantId, guardianId, studentId]
  );

  return !!r.rows?.length;
}

/**
 * Teacher can view a student if the student is enrolled in a section
 * where sections.teacher_user_id == current teacher user_id (ACTIVE enrollment).
 */
async function assertTeacherCanViewStudent(db, tenantId, teacherUserId, studentId) {
  const r = await db.query(
    `
      SELECT 1
      FROM sections s
      JOIN enrollments e
        ON e.tenant_id = s.tenant_id
       AND e.section_id = s.section_id
      WHERE s.tenant_id = $1::uuid
        AND s.teacher_user_id = $2::uuid
        AND e.student_id = $3::uuid
        AND COALESCE(UPPER(e.status), 'ACTIVE') = 'ACTIVE'
      LIMIT 1
    `,
    [tenantId, teacherUserId, studentId]
  );

  if (!r.rowCount) {
    const err = new Error("Not authorized to view this report.");
    err.statusCode = 403;
    throw err;
  }
}

/* =========================================================
   ✅ Handler factory (same export shape you already used)
   ========================================================= */

export function makeAdminReportSignedUrlHandler() {
  return async function adminReportSignedUrlHandler(req, res) {
    req._rid =
      req._rid ||
      `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

    const c = req.db;
    const { reportId } = req.params;

    try {
      const tenantId = getTenantId(req);
      const userId = getCurrentUserId(req);

      await setCurrentTenant(c, tenantId);

      const role = normalizeRole(req?.authUser?.role);

      const meta = await resolveStudentAcademicReportsMeta(c);
      if (!meta || !meta.tableName || !meta.pkCol) {
        return res.status(500).json({ error: "Reports not configured." });
      }

      // ✅ Find the report row
      const reportRes = await c.query(
        `
          SELECT *
          FROM ${meta.tableName}
          WHERE tenant_id = $1
            AND ${meta.pkCol} = $2
          LIMIT 1
        `,
        [tenantId, reportId]
      );

      if (reportRes.rowCount === 0) {
        return res.status(404).json({ error: "Report not found." });
      }

      const report = reportRes.rows[0];
      const studentId = report.student_id;

      if (!studentId) {
        return res.status(500).json({ error: "Report record missing student_id." });
      }

      // ✅ Role-based access control (using your existing schema relationships)
      if (role === "GUARDIAN") {
        const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);
        const ok = await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
        if (!ok) return res.status(403).json({ error: "Not authorized to view this report." });
      } else if (role === "STUDENT") {
        // Student must match the report student_id
        // We try the common patterns used in your app:
        // - req.authUser.student_id (if auth middleware sets it)
        // - req.student?.student_id (if some middleware sets it)
        const myStudentId =
          req?.authUser?.student_id || req?.student?.student_id || req?.user?.student_id || null;

        if (!myStudentId || String(myStudentId) !== String(studentId)) {
          return res.status(403).json({ error: "Not authorized to view this report." });
        }
      } else if (role === "TEACHER") {
        // Teacher user id should be the logged-in user_id
        const teacherUserId = req?.authUser?.user_id;
        await assertTeacherCanViewStudent(c, tenantId, teacherUserId, studentId);
      } else if (role === "SCHOOLADMIN" || role === "SCHOOL_ADMIN" || role === "SUPERADMIN") {
        // allow
      } else {
        return res.status(403).json({ error: "Not authorized to view this report." });
      }

      // ✅ Determine "file key/url" column (same logic as guardian.js)
      const fileKeyCol = meta.fileKeyCol;
      let rawVal = fileKeyCol ? report[fileKeyCol] : null;

      const tryExtractFromJson = (val) => {
        if (!val) return null;
        let obj = val;
        if (typeof obj === "string") {
          try {
            obj = JSON.parse(obj);
          } catch {
            return null;
          }
        }
        if (!obj || typeof obj !== "object") return null;

        const direct =
          obj.pdf_s3_key ||
          obj.s3_key ||
          obj.file_key ||
          obj.key ||
          obj.pdf_key ||
          obj.report_key ||
          obj.asset_key;

        if (direct) return direct;

        const nested =
          obj.pdf?.s3_key ||
          obj.pdf?.key ||
          obj.file?.s3_key ||
          obj.file?.key ||
          obj.asset?.key ||
          obj.asset?.s3_key ||
          obj.document?.key ||
          obj.document?.s3_key;

        return nested || null;
      };

      if (!rawVal) {
        const jsonCandidate =
          (meta?.jsonCol && report[meta.jsonCol]) ||
          report.data ||
          report.report_data ||
          report.payload ||
          report.meta ||
          null;

        rawVal = tryExtractFromJson(jsonCandidate);
      }

      if (!rawVal) {
        return res.status(404).json({ error: "Report PDF not available." });
      }

      // ✅ If DB already stores a full URL, return it directly
      if (typeof rawVal === "string" && /^https?:\/\//i.test(rawVal.trim())) {
        return res.json({
          url: rawVal.trim(),
          proxy_url: rawVal.trim(),
          is_signed: false,
          source: "url",
        });
      }

      const bucket = getSubmissionBucket();
      if (!bucket) {
        return res.status(500).json({
          error:
            "Reports not configured (missing S3 bucket). Set AWS_AVATAR_BUCKET (and AWS_AVATAR_REGION if needed).",
        });
      }

      const s3 = getS3Submissions();
      const key = String(rawVal);
      const region = getSubmissionRegion();

      const cmd = new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: `inline; filename="report-${reportId}.pdf"`,
      });

      const url = await getSignedUrl(s3, cmd, { expiresIn: 60 * 15 }); // 15 min

      return res.json({
        url,
        proxy_url: url,
        is_signed: true,
        source: "s3",
        bucket,
        key,
        region,
      });
    } catch (err) {
      console.error("admin report signed url error:", err);
      const status = err.statusCode || 500;
      return res.status(status).json({
        error: err.message || "Failed to generate signed URL.",
      });
    }
  };
}
