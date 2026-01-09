//C:\Users\otunb\openacademy\server\routes\adminReportSignedUrl.js
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * You already have equivalents of these in guardian.js.
 * Import them from wherever they live in your codebase.
 * (Below are names matching the style in guardian.js)
 */
import {
  setCurrentTenant,
  getTenantId,
  getCurrentUserId,
  resolveStudentAcademicReportsMeta,
  getSubmissionBucket,
  getSubmissionRegion,
  getS3Submissions,
  getGuardianIdOrThrow,
  assertGuardianOwnsStudent,
} from "../guardian.js"; // <-- adjust: ideally move these helpers to /shared too

// Minimal teacher/student access checks (DB-only, safe, no frontend changes)
async function assertTeacherCanViewStudent(db, tenantId, teacherUserId, studentId) {
  // Student is enrolled in a section where the teacher is the teacher_user_id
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

function normalizeRole(role) {
  return String(role || "").trim().toUpperCase();
}

export function makeAdminReportSignedUrlHandler() {
  return async function adminReportSignedUrlHandler(req, res) {
    req._rid = req._rid || `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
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

      // Find report row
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

      // ✅ Role-based access control
      if (role === "GUARDIAN") {
        const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);
        await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
      } else if (role === "STUDENT") {
        const myStudentId = req?.user?.student_id;
        if (!myStudentId || String(myStudentId) !== String(studentId)) {
          return res.status(403).json({ error: "Not authorized to view this report." });
        }
      } else if (role === "TEACHER") {
        const teacherUserId = req?.user?.teacher_user_id || req?.authUser?.user_id;
        await assertTeacherCanViewStudent(c, tenantId, teacherUserId, studentId);
      } else if (role === "SCHOOLADMIN" || role === "SCHOOL_ADMIN" || role === "SUPERADMIN") {
        // allow
      } else {
        return res.status(403).json({ error: "Not authorized to view this report." });
      }

      // Determine file key/url
      const fileKeyCol = meta.fileKeyCol;
      let rawVal = fileKeyCol ? report[fileKeyCol] : null;

      const tryExtractFromJson = (val) => {
        if (!val) return null;
        let obj = val;
        if (typeof obj === "string") {
          try { obj = JSON.parse(obj); } catch { return null; }
        }
        if (!obj || typeof obj !== "object") return null;

        return (
          obj.pdf_s3_key ||
          obj.s3_key ||
          obj.file_key ||
          obj.key ||
          obj.pdf_key ||
          obj.report_key ||
          obj.asset_key ||
          obj.pdf?.s3_key ||
          obj.pdf?.key ||
          obj.file?.s3_key ||
          obj.file?.key ||
          obj.asset?.key ||
          obj.asset?.s3_key ||
          obj.document?.key ||
          obj.document?.s3_key ||
          null
        );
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

      // If DB stores full URL, return directly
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

      const url = await getSignedUrl(s3, cmd, { expiresIn: 60 * 15 });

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
      return res.status(status).json({ error: err.message || "Failed to generate signed URL." });
    }
  };
}
