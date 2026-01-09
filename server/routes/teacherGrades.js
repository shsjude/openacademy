//C:\Users\otunb\openacademy\server\routes\teacherGrades.js
import express from "express";
import { requireTeacherOrSchoolAdmin } from "../middleware/authMiddleware.js";
import PDFDocument from "pdfkit";
import { ChartJSNodeCanvas } from "chartjs-node-canvas";
import "chart.js/auto";

import { S3Client, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
//import { requireTeacherOrSchoolAdmin } from "./middleware/authMiddleware.js";
import { makeAdminReportSignedUrlHandler } from "../routes/adminReportSignedUrl.js";


const router = express.Router();

/* =========================================================
   TX + RLS helpers
   ========================================================= */
async function withTx(db, fn) {
  await db.query("BEGIN");
  try {
    const out = await fn();
    await db.query("COMMIT");
    return out;
  } catch (e) {
    try {
      await db.query("ROLLBACK");
    } catch (_) {}
    throw e;
  }
}

function httpError(status, message) {
  const err = new Error(message);
  err.statusCode = status;
  return err;
}

function getTenantId(req) {
  if (!req.authUser?.tenant_id) throw httpError(500, "No tenant on auth user");
  return req.authUser.tenant_id;
}

function getCurrentUserId(req) {
  if (!req.authUser?.user_id) throw httpError(500, "No user_id on auth user");
  return req.authUser.user_id;
}

function getCurrentUserRole(req) {
  return String(req.authUser?.role || req.authUser?.user_role || "").toUpperCase();
}

function isAdminRole(req) {
  const r = getCurrentUserRole(req);
  return r === "ADMIN" || r === "SUPER_ADMIN" || r === "SCHOOL_ADMIN" || r === "SCHOOLADMIN";
}


async function setRlsTenantLocal(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, true);", [
    tenantId,
  ]);
}

function toBoolean(v) {
  if (v === undefined || v === null || v === "") return false;
  if (typeof v === "boolean") return v;
  const s = String(v).toLowerCase().trim();
  return ["1", "true", "yes", "y", "on"].includes(s);
}

function clampScore0to100(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  if (x < 0) return 0;
  if (x > 100) return 100;
  return x;
}



/* =========================================================
   SchoolAdmin-generated report PDFs (S3)
   - Teachers need to view/download these reports on student profile.
   - Uses same bucket/region envs as schooladminreport.js
   ========================================================= */

const AWS_REGION =
  process.env.UNIT_PDF_REGION ||
  process.env.REPORT_PDF_REGION ||
  process.env.AWS_AVATAR_REGION ||
  process.env.AWS_REGION ||
  process.env.AWS_S3_REGION ||
  process.env.AWS_DEFAULT_REGION ||
  "af-south-1";

const AWS_ACCESS_KEY_ID =
  process.env.AWS_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY || "";
const AWS_SECRET_ACCESS_KEY =
  process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY || "";

// Same bucket used elsewhere in app (schooladminreport.js)
const REPORT_PDF_BUCKET = process.env.AWS_AVATAR_BUCKET || "";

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
    throw httpError(500, "REPORT bucket not configured. Missing AWS_AVATAR_BUCKET.");
  if (!AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
    throw httpError(
      500,
      "AWS credentials missing. Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY."
    );
  }
  if (!s3) throw httpError(500, "S3 client not initialized.");
}

async function s3ObjectExists(key) {
  try {
    assertS3Configured();
    await s3.send(new HeadObjectCommand({ Bucket: REPORT_PDF_BUCKET, Key: key }));
    return true;
  } catch (e) {
    return false;
  }
}

async function presignPdf({ key, expiresInSeconds = 60 * 30, downloadFilename }) {
  assertS3Configured();
  const cmd = new GetObjectCommand({
    Bucket: REPORT_PDF_BUCKET,
    Key: key,
    ...(downloadFilename
      ? {
          ResponseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(
            downloadFilename
          )}`,
        }
      : {}),
  });
  return getSignedUrl(s3, cmd, { expiresIn: expiresInSeconds });
}

async function ensureTeacherCanViewStudent(db, tenantId, teacherUserId, studentId, req) {
  // School admins can view any student in tenant.
  // Teachers can only view students enrolled in at least one of their active sections.
  if (isAdminRole(req)) return true;

  const r = await db.query(
    `
    SELECT 1
    FROM enrollments e
    JOIN sections s ON s.tenant_id=e.tenant_id AND s.section_id=e.section_id
    WHERE e.tenant_id=$1::uuid
      AND e.student_id=$2::uuid
      AND COALESCE(e.status,'ACTIVE')='ACTIVE'
      AND s.is_archived=false
      AND s.teacher_user_id=$3::uuid
    LIMIT 1
    `,
    [tenantId, studentId, teacherUserId]
  );

  if (!r.rowCount) throw httpError(404, "Student not found (or you do not have access).");
  return true;
}


/**
 * Your grading rule:
 * - Term is 100 total points.
 * - Each task weight = points toward the 100.
 * - Contribution points = (score_raw / 100) * weight
 */
function computeContributionPoints(scoreRaw, weight) {
  const s = Number(scoreRaw);
  const w = Number(weight);
  if (!Number.isFinite(s) || !Number.isFinite(w)) return null;
  return (s / 100) * w; // points out of 100
}

/* =========================================================
   Ownership guards
   ========================================================= */
async function ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId, req) {
  // Teachers can only access their own sections; school admins can access any section in their tenant.
  const isAdmin = !!req && isAdminRole(req);

  const r = await db.query(
    `
    SELECT s.section_id, s.code AS section_code, s.academic_year,
           c.class_id, c.name AS class_name, c.year_level, c.subject_id
    FROM sections s
    JOIN classes c ON c.tenant_id=s.tenant_id AND c.class_id=s.class_id
    WHERE s.tenant_id=$1::uuid
      AND s.section_id=$2::uuid
      AND s.is_archived=false
      AND ( $3::boolean = true OR s.teacher_user_id=$4::uuid )
    LIMIT 1
    `,
    [tenantId, sectionId, isAdmin, teacherUserId]
  );

  if (!r.rowCount) throw httpError(404, "Class not found");
  return r.rows[0];
}


async function ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId, req) {
  const isAdmin = !!req && isAdminRole(req);
  const r = await db.query(
    `
    SELECT u.*, s.teacher_user_id
    FROM units u
    JOIN sections s ON s.tenant_id=u.tenant_id AND s.section_id=u.section_id
    WHERE u.tenant_id=$1::uuid AND u.unit_id=$2::uuid AND ( $4::boolean = true OR s.teacher_user_id=$3::uuid )
    LIMIT 1
    `,
    [tenantId, unitId, teacherUserId, isAdmin]
  );
  if (!r.rowCount) throw httpError(404, "Unit not found");
  return r.rows[0];
}

async function ensureTeacherOwnsTask(db, tenantId, teacherUserId, taskId, req) {
  // Teachers can only access their own tasks; school admins can access any task in their tenant.
  const isAdmin = !!req && isAdminRole(req);

  const r = await db.query(
    `
    SELECT
      t.task_id,
      t.unit_id,
      t.section_id,
      COALESCE(t.weight, 1) AS weight,
      t.due_at,
      t.allow_dropbox_submission,
      t.title,
      t.type
    FROM tasks t
    JOIN sections s ON s.tenant_id=t.tenant_id AND s.section_id=t.section_id
    WHERE t.tenant_id=$1::uuid
      AND t.task_id=$2::uuid
      AND ( $3::boolean = true OR s.teacher_user_id=$4::uuid )
    LIMIT 1
    `,
    [tenantId, taskId, isAdmin, teacherUserId]
  );

  if (!r.rowCount) throw httpError(404, "Task not found");
  return r.rows[0];
}


/* =========================================================
   Roster helper (used by section/unit gradebooks)
   ========================================================= */
async function fetchSectionRoster(db, tenantId, sectionId) {
  return db.query(
    `
    SELECT
      s.student_id,
      s.student_no,
      s.year_level,
      COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name,
      u.first_name,
      u.last_name,
      u.avatar_url,
      u.email
    FROM enrollments e
    JOIN students s ON s.tenant_id=e.tenant_id AND s.student_id=e.student_id
    LEFT JOIN users u ON u.tenant_id=s.tenant_id AND u.user_id=s.user_id
    WHERE e.tenant_id=$1::uuid
      AND e.section_id=$2::uuid
      AND COALESCE(e.status,'ACTIVE')='ACTIVE'
    ORDER BY COALESCE(u.full_name, CONCAT('Student ', s.student_no)), s.student_no
    `,
    [tenantId, sectionId]
  );
}

/* =========================================================
   TERM helpers (FK-safe comment upsert)
   ========================================================= */

/**
 * Ensures a school_terms row exists for (tenant_id, academic_year, term_number)
 * to satisfy FK: section_term_gradebook(tenant_id, academic_year, term_number)
 *   -> school_terms(tenant_id, academic_year, term_number)
 *
 * Strategy:
 * - If exists: ok
 * - Else: infer start/end dates from units in that section/year/term
 * - If still not possible: throw 400 with clean message
 */
async function ensureSchoolTermExists(db, { tenantId, academicYear, termNumber, sectionId }) {
  // exists?
  const existing = await db.query(
    `
    SELECT term_id
    FROM school_terms
    WHERE tenant_id=$1::uuid
      AND academic_year=$2::text
      AND term_number=$3::int
    LIMIT 1
    `,
    [tenantId, academicYear, termNumber]
  );
  if (existing.rowCount) return existing.rows[0].term_id;

  // infer dates from units
  const inferred = await db.query(
    `
    SELECT
      MIN(u.start_date)::date AS start_date,
      MAX(u.end_date)::date   AS end_date
    FROM units u
    WHERE u.tenant_id=$1::uuid
      AND u.section_id=$2::uuid
      AND u.academic_year=$3::text
      AND u.term_number=$4::int
    `,
    [tenantId, sectionId, academicYear, termNumber]
  );

  const startDate = inferred.rows?.[0]?.start_date || null;
  const endDate = inferred.rows?.[0]?.end_date || null;

  if (!startDate || !endDate) {
    throw httpError(
      400,
      "Term is not configured in school_terms and could not infer start/end from units. Create the term in school_terms (or ensure units have start_date/end_date)."
    );
  }

  // insert term (upsert-safe)
  const ins = await db.query(
    `
    INSERT INTO school_terms (
      tenant_id, academic_year, term_number,
      name, start_date, end_date, is_current,
      created_at, updated_at
    )
    VALUES (
      $1::uuid, $2::text, $3::int,
      $4::text, $5::date, $6::date, false,
      now(), now()
    )
    ON CONFLICT (tenant_id, academic_year, term_number)
    DO UPDATE SET updated_at=now()
    RETURNING term_id
    `,
    [tenantId, academicYear, termNumber, `Term ${termNumber}`, startDate, endDate]
  );

  return ins.rows[0].term_id;
}

/* =========================================================
   1) Grade a submission
   PUT /teacher/grades/submissions/:submissionId
   Body: { score_raw, feedback?, is_locked? }
   ========================================================= */
router.put(
  "/submissions/:submissionId",
  requireTeacherOrSchoolAdmin,
  express.json({ limit: "1mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { submissionId } = req.params;

    console.log("🟦 [PUT /teacher/grades/submissions/:submissionId] start", {
      tenantId,
      teacherUserId,
      submissionId,
      body: req.body,
    });

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const body = req.body || {};
        const scoreRaw = clampScore0to100(body.score_raw);
        if (scoreRaw === null)
          throw httpError(400, "score_raw is required (number).");

        const feedback =
          body.feedback === undefined
            ? undefined
            : body.feedback === null
            ? null
            : String(body.feedback);

        const lockTouched = body.is_locked !== undefined;
        const isLocked = lockTouched ? toBoolean(body.is_locked) : undefined;

        const metaRes = await db.query(
          `
          SELECT
            ts.submission_id,
            ts.tenant_id,
            ts.task_id,
            ts.student_id,
            ts.is_locked AS submission_is_locked,
            ts.created_at AS submitted_at,
            t.unit_id,
            t.section_id,
            COALESCE(t.weight, 1) AS task_weight
          FROM task_submissions ts
          JOIN tasks t ON t.tenant_id=ts.tenant_id AND t.task_id=ts.task_id
          JOIN sections s ON s.tenant_id=t.tenant_id AND s.section_id=t.section_id
          WHERE ts.tenant_id=$1::uuid
            AND ts.submission_id=$2::uuid
            AND ( $4::boolean = true OR s.teacher_user_id=$3::uuid )
          LIMIT 1
          `,
          [tenantId, submissionId, teacherUserId, isAdminRole(req)]
        );

        if (!metaRes.rowCount)
          throw httpError(
            404,
            "Submission not found (or you do not have access)."
          );

        const meta = metaRes.rows[0];

        await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, meta.unit_id, req);

        const taskWeight = Number(meta.task_weight ?? 1);

        const contributionPoints = computeContributionPoints(scoreRaw, taskWeight);
        const scoreScaledText =
          contributionPoints === null ? null : String(contributionPoints);

        console.log("🟩 [GRADE_SUBMISSION] computed", {
          task_id: meta.task_id,
          student_id: meta.student_id,
          scoreRaw,
          taskWeight,
          contributionPoints,
          scoreScaledText,
        });

        const gradeUpsert = await db.query(
          `
          INSERT INTO grades (
            tenant_id, task_id, student_id,
            score_raw, score_scaled, feedback, graded_at
          )
          VALUES ($1::uuid,$2::uuid,$3::uuid,$4::numeric,$5::text,$6::text,now())
          ON CONFLICT (tenant_id, task_id, student_id)
          DO UPDATE SET
            score_raw=EXCLUDED.score_raw,
            score_scaled=EXCLUDED.score_scaled,
            feedback=CASE
              WHEN $7::bool THEN EXCLUDED.feedback
              ELSE grades.feedback
            END,
            graded_at=now()
          RETURNING grade_id, tenant_id, task_id, student_id, score_raw, score_scaled, feedback, graded_at
          `,
          [
            tenantId,
            meta.task_id,
            meta.student_id,
            scoreRaw,
            scoreScaledText,
            feedback === undefined ? null : feedback,
            feedback !== undefined,
          ]
        );

        const grade = gradeUpsert.rows[0];

        let submission = {
          submission_id: meta.submission_id,
          task_id: meta.task_id,
          student_id: meta.student_id,
          submitted_at: meta.submitted_at,
          is_locked: meta.submission_is_locked,
        };

        if (lockTouched) {
          const subUpd = await db.query(
            `
            UPDATE task_submissions
            SET is_locked=$3::bool
            WHERE tenant_id=$1::uuid AND submission_id=$2::uuid
            RETURNING submission_id, task_id, student_id, created_at AS submitted_at, is_locked
            `,
            [tenantId, submissionId, isLocked]
          );
          if (subUpd.rowCount) submission = subUpd.rows[0];
        }

        return {
          ok: true,
          submission,
          grade,
          task: {
            task_id: meta.task_id,
            unit_id: meta.unit_id,
            section_id: meta.section_id,
            weight: taskWeight,
          },
        };
      });

      console.log("🟦 [PUT /teacher/grades/submissions/:submissionId] done", {
        ok: out?.ok,
        grade_id: out?.grade?.grade_id,
      });

      return res.json(out);
    } catch (err) {
      console.error("❌ PUT /teacher/grades/submissions/:submissionId error", {
        message: err.message,
        statusCode: err.statusCode,
        code: err.code,
        detail: err.detail,
        constraint: err.constraint,
        table: err.table,
      });
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to grade submission" });
    }
  }
);

/* =========================================================
   1b) Grade WITHOUT submission
   PUT /teacher/grades/tasks/:taskId/students/:studentId
   Body: { score_raw, feedback? }
   ========================================================= */
router.put(
  "/tasks/:taskId/students/:studentId",
  requireTeacherOrSchoolAdmin,
  express.json({ limit: "1mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { taskId, studentId } = req.params;

    console.log("🟦 [PUT /teacher/grades/tasks/:taskId/students/:studentId] start", {
      tenantId,
      teacherUserId,
      taskId,
      studentId,
      body: req.body,
    });

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const task = await ensureTeacherOwnsTask(db, tenantId, teacherUserId, taskId, req);

        const scoreRaw = clampScore0to100(req.body?.score_raw);
        if (scoreRaw === null)
          throw httpError(400, "score_raw is required (number).");

        const feedback =
          req.body?.feedback === undefined
            ? undefined
            : req.body?.feedback === null
            ? null
            : String(req.body.feedback);

        const contributionPoints = computeContributionPoints(scoreRaw, task.weight);
        const scoreScaledText =
          contributionPoints === null ? null : String(contributionPoints);

        console.log("🟩 [GRADE_TASK_STUDENT] computed", {
          task_id: task.task_id,
          student_id: studentId,
          scoreRaw,
          taskWeight: task.weight,
          contributionPoints,
        });

        const gradeUpsert = await db.query(
          `
          INSERT INTO grades (
            tenant_id, task_id, student_id,
            score_raw, score_scaled, feedback, graded_at
          )
          VALUES ($1::uuid,$2::uuid,$3::uuid,$4::numeric,$5::text,$6::text,now())
          ON CONFLICT (tenant_id, task_id, student_id)
          DO UPDATE SET
            score_raw=EXCLUDED.score_raw,
            score_scaled=EXCLUDED.score_scaled,
            feedback=CASE
              WHEN $7::bool THEN EXCLUDED.feedback
              ELSE grades.feedback
            END,
            graded_at=now()
          RETURNING grade_id, tenant_id, task_id, student_id, score_raw, score_scaled, feedback, graded_at
          `,
          [
            tenantId,
            task.task_id,
            studentId,
            scoreRaw,
            scoreScaledText,
            feedback === undefined ? null : feedback,
            feedback !== undefined,
          ]
        );

        return { ok: true, task, grade: gradeUpsert.rows[0] };
      });

      console.log("🟦 [PUT /teacher/grades/tasks/:taskId/students/:studentId] done", {
        ok: out?.ok,
        grade_id: out?.grade?.grade_id,
      });

      return res.json(out);
    } catch (err) {
      console.error(
        "❌ PUT /teacher/grades/tasks/:taskId/students/:studentId error",
        {
          message: err.message,
          statusCode: err.statusCode,
          code: err.code,
          detail: err.detail,
          constraint: err.constraint,
          table: err.table,
        }
      );
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to grade student task" });
    }
  }
);



/* =========================================================
   2) Gradebook for a task (roster + latest submission + grade)
   GET /teacher/grades/tasks/:taskId/gradebook
   ========================================================= */
router.get("/tasks/:taskId/gradebook", requireTeacherOrSchoolAdmin, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { taskId } = req.params;

  console.log("🟦 [GET /teacher/grades/tasks/:taskId/gradebook] start", {
    tenantId,
    teacherUserId,
    taskId,
  });

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const task = await ensureTeacherOwnsTask(db, tenantId, teacherUserId, taskId, req);

      const r = await db.query(
        `
        WITH roster AS (
          SELECT
            s.student_id, s.student_no, s.year_level,
            COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name,
            u.first_name, u.last_name, u.avatar_url, u.email
          FROM enrollments e
          JOIN students s ON s.tenant_id=e.tenant_id AND s.student_id=e.student_id
          LEFT JOIN users u ON u.tenant_id=s.tenant_id AND u.user_id=s.user_id
          WHERE e.tenant_id=$1::uuid AND e.section_id=$2::uuid AND COALESCE(e.status,'ACTIVE')='ACTIVE'
        ),
        latest_sub AS (
          SELECT DISTINCT ON (ts.student_id)
            ts.student_id,
            ts.submission_id,
            ts.file_key, ts.file_name, ts.file_size, ts.content_type,
            ts.created_at AS submitted_at,
            ts.is_locked
          FROM task_submissions ts
          WHERE ts.tenant_id=$1::uuid AND ts.task_id=$3::uuid
          ORDER BY ts.student_id, ts.created_at DESC
        ),
        g AS (
          SELECT grade_id, student_id, task_id, score_raw, score_scaled, feedback, graded_at
          FROM grades
          WHERE tenant_id=$1::uuid AND task_id=$3::uuid
        )
        SELECT
          ro.*,
          ls.submission_id, ls.submitted_at, ls.file_key, ls.file_name, ls.file_size, ls.content_type,
          ls.is_locked,
          g.grade_id, g.score_raw, g.score_scaled, g.feedback, g.graded_at,
          (g.grade_id IS NOT NULL) AS is_graded,
          $4::numeric AS task_weight,
          CASE
            WHEN g.score_raw IS NULL THEN 0
            ELSE (g.score_raw / 100.0) * $4::numeric
          END AS contribution_points
        FROM roster ro
        LEFT JOIN latest_sub ls ON ls.student_id=ro.student_id
        LEFT JOIN g ON g.student_id=ro.student_id AND g.task_id=$3::uuid
        ORDER BY ro.full_name, ro.student_no
        `,
        [tenantId, task.section_id, task.task_id, task.weight]
      );

      const scores = r.rows
        .map((x) =>
          x.score_raw === null || x.score_raw === undefined ? NaN : Number(x.score_raw)
        )
        .filter((n) => Number.isFinite(n));

      const stats = {
        students: r.rows.length,
        graded: scores.length,
        avg_score_raw: scores.length
          ? scores.reduce((a, b) => a + b, 0) / scores.length
          : null,
        min_score_raw: scores.length ? Math.min(...scores) : null,
        max_score_raw: scores.length ? Math.max(...scores) : null,
        task_weight: Number(task.weight),
      };

      console.log("🟩 [TASK_GRADEBOOK] summary", stats);

      return { task, stats, rows: r.rows };
    });

    console.log("🟦 [GET /teacher/grades/tasks/:taskId/gradebook] done", {
      students: out?.rows?.length,
    });

    return res.json(out);
  } catch (err) {
    console.error("❌ GET /teacher/grades/tasks/:taskId/gradebook error", {
      message: err.message,
      statusCode: err.statusCode,
      code: err.code,
      detail: err.detail,
      constraint: err.constraint,
      table: err.table,
    });
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to load gradebook" });
  }
});

/* =========================================================
   3) Gradebook for a unit (tasks + grades + roster)
   GET /teacher/grades/units/:unitId/gradebook
   ========================================================= */
router.get("/units/:unitId/gradebook", requireTeacherOrSchoolAdmin, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  console.log("🟦 [GET /teacher/grades/units/:unitId/gradebook] start", {
    tenantId,
    teacherUserId,
    unitId,
  });

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const unit = await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId, req);

      const rosterRes = await fetchSectionRoster(db, tenantId, unit.section_id);

      const tasksRes = await db.query(
        `
        SELECT task_id, unit_id, section_id, title, type, due_at,
               COALESCE(weight,1) AS weight,
               allow_dropbox_submission, created_at
        FROM tasks
        WHERE tenant_id=$1::uuid AND unit_id=$2::uuid AND section_id=$3::uuid
        ORDER BY (due_at IS NULL) ASC, due_at ASC, created_at DESC
        `,
        [tenantId, unit.unit_id, unit.section_id]
      );

      const gradesRes = await db.query(
        `
        SELECT g.grade_id, g.task_id, g.student_id, g.score_raw, g.score_scaled, g.feedback, g.graded_at
        FROM grades g
        JOIN tasks t ON t.tenant_id=g.tenant_id AND t.task_id=g.task_id
        WHERE g.tenant_id=$1::uuid AND t.unit_id=$2::uuid AND t.section_id=$3::uuid
        `,
        [tenantId, unit.unit_id, unit.section_id]
      );

      console.log("🟩 [UNIT_GRADEBOOK] fetched", {
        students: rosterRes.rows.length,
        tasks: tasksRes.rows.length,
        grades: gradesRes.rows.length,
      });

      return {
        unit: {
          unit_id: unit.unit_id,
          section_id: unit.section_id,
          title: unit.title,
          academic_year: unit.academic_year,
          term_number: unit.term_number,
          start_date: unit.start_date,
          end_date: unit.end_date,
        },
        students: rosterRes.rows,
        tasks: tasksRes.rows,
        grades: gradesRes.rows,
      };
    });

    console.log("🟦 [GET /teacher/grades/units/:unitId/gradebook] done", {
      students: out?.students?.length,
      tasks: out?.tasks?.length,
      grades: out?.grades?.length,
    });

    return res.json(out);
  } catch (err) {
    console.error("❌ GET /teacher/grades/units/:unitId/gradebook error", {
      message: err.message,
      statusCode: err.statusCode,
      code: err.code,
      detail: err.detail,
      constraint: err.constraint,
      table: err.table,
    });
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to load unit gradebook" });
  }
});

/* =========================================================
   4) Gradebook for a section (units + tasks + grades + roster)
   GET /teacher/grades/sections/:sectionId/gradebook
   ========================================================= */
router.get("/sections/:sectionId/gradebook", requireTeacherOrSchoolAdmin, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  console.log("🟦 [GET /teacher/grades/sections/:sectionId/gradebook] start", {
    tenantId,
    teacherUserId,
    sectionId,
  });

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const section = await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId, req);

      const rosterRes = await fetchSectionRoster(db, tenantId, sectionId);

      const unitsRes = await db.query(
        `
        SELECT unit_id, section_id, title, academic_year, term_number, start_date, end_date, updated_at, created_at
        FROM units
        WHERE tenant_id=$1::uuid AND section_id=$2::uuid
        ORDER BY COALESCE(updated_at, created_at) DESC NULLS LAST
        `,
        [tenantId, sectionId]
      );

      const tasksRes = await db.query(
        `
        SELECT
          t.task_id, t.unit_id, t.section_id, t.title, t.type, t.due_at,
          COALESCE(t.weight,1) AS weight,
          t.allow_dropbox_submission, t.created_at,
          u.term_number
        FROM tasks t
        LEFT JOIN units u ON u.tenant_id=t.tenant_id AND u.unit_id=t.unit_id
        WHERE t.tenant_id=$1::uuid AND t.section_id=$2::uuid
        ORDER BY (t.due_at IS NULL) ASC, t.due_at ASC, t.created_at DESC
        `,
        [tenantId, sectionId]
      );

      const taskIds = tasksRes.rows.map((t) => t.task_id);

      const gradesRes =
        taskIds.length === 0
          ? { rows: [] }
          : await db.query(
              `
              SELECT grade_id, task_id, student_id, score_raw, score_scaled, feedback, graded_at
              FROM grades
              WHERE tenant_id=$1::uuid AND task_id = ANY($2::uuid[])
              `,
              [tenantId, taskIds]
            );

      console.log("🟩 [SECTION_GRADEBOOK] fetched", {
        students: rosterRes.rows.length,
        units: unitsRes.rows.length,
        tasks: tasksRes.rows.length,
        grades: (gradesRes.rows || []).length,
      });

      return {
        section,
        students: rosterRes.rows,
        units: unitsRes.rows,
        tasks: tasksRes.rows,
        grades: gradesRes.rows || [],
      };
    });

    console.log("🟦 [GET /teacher/grades/sections/:sectionId/gradebook] done", {
      students: out?.students?.length,
      tasks: out?.tasks?.length,
      grades: out?.grades?.length,
    });

    return res.json(out);
  } catch (err) {
    console.error("❌ GET /teacher/grades/sections/:sectionId/gradebook error", {
      message: err.message,
      statusCode: err.statusCode,
      code: err.code,
      detail: err.detail,
      constraint: err.constraint,
      table: err.table,
    });
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to load section gradebook" });
  }
});

/* =========================================================
   5) TERM SUMMARY (matches your grading rule exactly)
   GET /teacher/grades/sections/:sectionId/terms/:termNumber/summary?academic_year=YYYY
   ========================================================= */
router.get(
  "/sections/:sectionId/terms/:termNumber/summary",
  requireTeacherOrSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { sectionId, termNumber } = req.params;
    const academicYearParam = req.query?.academic_year;

    console.log("🟦 [GET term summary] start", {
      tenantId,
      teacherUserId,
      sectionId,
      termNumber,
      academicYearParam,
    });

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const section = await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId, req);

        const academicYear = academicYearParam || section.academic_year;

        const r = await db.query(
          `
          WITH roster AS (
            SELECT
              s.student_id,
              s.student_no,
              COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name
            FROM enrollments e
            JOIN students s ON s.tenant_id=e.tenant_id AND s.student_id=e.student_id
            LEFT JOIN users u ON u.tenant_id=s.tenant_id AND u.user_id=s.user_id
            WHERE e.tenant_id=$1::uuid
              AND e.section_id=$2::uuid
              AND COALESCE(e.status,'ACTIVE')='ACTIVE'
          ),
          term_tasks AS (
            SELECT
              t.task_id,
              COALESCE(t.weight,1)::numeric AS weight
            FROM tasks t
            JOIN units un ON un.tenant_id=t.tenant_id AND un.unit_id=t.unit_id
            WHERE t.tenant_id=$1::uuid
              AND t.section_id=$2::uuid
              AND un.academic_year=$3::text
              AND un.term_number=$4::int
          ),
          grades_for_term AS (
            SELECT
              g.student_id,
              g.task_id,
              g.score_raw::numeric AS score_raw
            FROM grades g
            WHERE g.tenant_id=$1::uuid
              AND g.task_id IN (SELECT task_id FROM term_tasks)
          )
          SELECT
            ro.student_id,
            ro.student_no,
            ro.full_name,
            COALESCE(SUM( (COALESCE(gft.score_raw,0) / 100.0) * tt.weight ), 0)::numeric AS term_grade_percent,
            COALESCE(SUM(tt.weight), 0)::numeric AS total_term_weight
          FROM roster ro
          CROSS JOIN term_tasks tt
          LEFT JOIN grades_for_term gft
            ON gft.student_id=ro.student_id AND gft.task_id=tt.task_id
          GROUP BY ro.student_id, ro.student_no, ro.full_name
          ORDER BY ro.full_name, ro.student_no
          `,
          [tenantId, sectionId, academicYear, Number(termNumber)]
        );

        const w = await db.query(
          `
          SELECT COALESCE(SUM(COALESCE(t.weight,1)::numeric),0)::numeric AS sum_weight
          FROM tasks t
          JOIN units un ON un.tenant_id=t.tenant_id AND un.unit_id=t.unit_id
          WHERE t.tenant_id=$1::uuid
            AND t.section_id=$2::uuid
            AND un.academic_year=$3::text
            AND un.term_number=$4::int
          `,
          [tenantId, sectionId, academicYear, Number(termNumber)]
        );

        const totals = {
          students: r.rows.length,
          term_number: Number(termNumber),
          academic_year: academicYear,
          total_term_weight_distinct: w.rows?.[0]?.sum_weight ?? 0,
        };

        console.log("🟩 [TERM_SUMMARY] totals", totals);
        console.log("🟩 [TERM_SUMMARY] sample rows", r.rows.slice(0, 3));

        return { section, totals, rows: r.rows };
      });

      console.log("🟦 [GET term summary] done", {
        students: out?.rows?.length,
        total_term_weight: out?.totals?.total_term_weight_distinct,
      });

      return res.json(out);
    } catch (err) {
      console.error("❌ GET term summary error", {
        message: err.message,
        statusCode: err.statusCode,
        code: err.code,
        detail: err.detail,
        constraint: err.constraint,
        table: err.table,
      });
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to load term summary" });
    }
  }
);

/* =========================================================
   6) TERM COMMENTS (section_term_gradebook.teacher_comment)
   - GET all comments for a term
   - PUT (upsert) one student's comment  ✅ FK-safe
   ========================================================= */

/**
 * GET /teacher/grades/sections/:sectionId/terms/:termNumber/comments?academic_year=YYYY
 * Returns comments for ALL students in roster (ACTIVE), plus existing saved comments.
 */
router.get(
  "/sections/:sectionId/terms/:termNumber/comments",
  requireTeacherOrSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { sectionId, termNumber } = req.params;
    const academicYearParam = req.query?.academic_year;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const section = await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId, req);

        const academicYear = academicYearParam || section.academic_year;
        const tn = Number(termNumber);
        if (!Number.isFinite(tn)) throw httpError(400, "Invalid termNumber");

        const r = await db.query(
          `
          WITH roster AS (
            SELECT
              s.student_id,
              s.student_no,
              COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name
            FROM enrollments e
            JOIN students s ON s.tenant_id=e.tenant_id AND s.student_id=e.student_id
            LEFT JOIN users u ON u.tenant_id=s.tenant_id AND u.user_id=s.user_id
            WHERE e.tenant_id=$1::uuid
              AND e.section_id=$2::uuid
              AND COALESCE(e.status,'ACTIVE')='ACTIVE'
          )
          SELECT
            ro.student_id,
            ro.student_no,
            ro.full_name,
            stg.teacher_comment,
            stg.updated_at
          FROM roster ro
          LEFT JOIN section_term_gradebook stg
            ON stg.tenant_id=$1::uuid
           AND stg.section_id=$2::uuid
           AND stg.student_id=ro.student_id
           AND stg.academic_year=$3::text
           AND stg.term_number=$4::int
          ORDER BY ro.full_name, ro.student_no
          `,
          [tenantId, sectionId, academicYear, tn]
        );

        return {
          ok: true,
          section,
          academic_year: academicYear,
          term_number: tn,
          comments: r.rows,
        };
      });

      return res.json(out);
    } catch (err) {
      console.error("❌ GET term comments error", {
        message: err.message,
        statusCode: err.statusCode,
        code: err.code,
        detail: err.detail,
        constraint: err.constraint,
        table: err.table,
      });
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to load term comments" });
    }
  }
);

/**
 * PUT /teacher/grades/sections/:sectionId/terms/:termNumber/students/:studentId/comment
 * Body: { teacher_comment, academic_year? }
 *
 * ✅ Fixes the FK failure by ensuring school_terms exists for the term.
 * ✅ Respects locking (if row locked by another user => 409).
 */
router.put(
  "/sections/:sectionId/terms/:termNumber/students/:studentId/comment",
  requireTeacherOrSchoolAdmin,
  express.json({ limit: "1mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { sectionId, termNumber, studentId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const section = await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId, req);

        const tn = Number(termNumber);
        if (!Number.isFinite(tn) || tn < 1 || tn > 3)
          throw httpError(400, "Invalid termNumber (must be 1..3)");

        // 1) Prefer request academic_year if provided and non-empty
        let academicYear =
          req.body?.academic_year === undefined || req.body?.academic_year === null
            ? ""
            : String(req.body.academic_year).trim();

        // 2) Fallback to section.academic_year if present
        if (!academicYear) {
          academicYear =
            section?.academic_year === undefined || section?.academic_year === null
              ? ""
              : String(section.academic_year).trim();
        }

        // 3) If still missing, fallback to units table for this section+term
        if (!academicYear) {
          const yrRes = await db.query(
            `
            SELECT un.academic_year
            FROM units un
            WHERE un.tenant_id=$1::uuid
              AND un.section_id=$2::uuid
              AND un.term_number=$3::int
              AND un.academic_year IS NOT NULL
              AND un.academic_year <> ''
            ORDER BY COALESCE(un.updated_at, un.created_at) DESC NULLS LAST
            LIMIT 1
            `,
            [tenantId, sectionId, tn]
          );

          academicYear = yrRes.rowCount ? String(yrRes.rows[0].academic_year).trim() : "";
        }

        if (!academicYear) {
          throw httpError(
            400,
            "academic_year is required but missing. Set section.academic_year or send academic_year in request."
          );
        }

        const teacherComment =
          req.body?.teacher_comment === null || req.body?.teacher_comment === undefined
            ? ""
            : String(req.body.teacher_comment);

        // Ensure student is actually in this section (ACTIVE)
        const rosterCheck = await db.query(
          `
          SELECT 1
          FROM enrollments e
          WHERE e.tenant_id=$1::uuid
            AND e.section_id=$2::uuid
            AND e.student_id=$3::uuid
            AND COALESCE(e.status,'ACTIVE')='ACTIVE'
          LIMIT 1
          `,
          [tenantId, sectionId, studentId]
        );
        if (!rosterCheck.rowCount) throw httpError(404, "Student not found in this class");

        // ✅ Ensure term exists in school_terms (prevents FK error)
        await ensureSchoolTermExists(db, {
          tenantId,
          academicYear,
          termNumber: tn,
          sectionId,
        });

        // Optional lock guard (if another user locked the row, block)
        const lockCheck = await db.query(
          `
          SELECT term_gradebook_id, is_locked, locked_by_user_id
          FROM section_term_gradebook
          WHERE tenant_id=$1::uuid
            AND section_id=$2::uuid
            AND student_id=$3::uuid
            AND academic_year=$4::text
            AND term_number=$5::int
          LIMIT 1
          `,
          [tenantId, sectionId, studentId, academicYear, tn]
        );

        if (lockCheck.rowCount) {
          const row = lockCheck.rows[0];
          if (row.is_locked && row.locked_by_user_id && row.locked_by_user_id !== teacherUserId) {
            throw httpError(409, "This comment is locked by another user");
          }
        }

        const up = await db.query(
          `
          INSERT INTO section_term_gradebook (
            tenant_id,
            section_id,
            student_id,
            academic_year,
            term_number,
            teacher_comment,
            last_edited_by_user_id,
            is_locked,
            created_at,
            updated_at
          )
          VALUES (
            $1::uuid,
            $2::uuid,
            $3::uuid,
            $4::text,
            $5::int,
            $6::text,
            $7::uuid,
            false,
            now(),
            now()
          )
          ON CONFLICT (tenant_id, section_id, student_id, academic_year, term_number)
          DO UPDATE SET
            teacher_comment=EXCLUDED.teacher_comment,
            last_edited_by_user_id=EXCLUDED.last_edited_by_user_id,
            updated_at=now()
          RETURNING
            term_gradebook_id,
            tenant_id,
            section_id,
            student_id,
            academic_year,
            term_number,
            teacher_comment,
            last_edited_by_user_id,
            is_locked,
            locked_by_user_id,
            locked_at,
            created_at,
            updated_at
          `,
          [tenantId, sectionId, studentId, academicYear, tn, teacherComment, teacherUserId]
        );

        return { ok: true, row: up.rows[0] };
      });

      return res.json(out);
    } catch (err) {
      // super useful for the exact FK/rls failure reason
      console.error("❌ PUT term comment error", {
        message: err.message,
        statusCode: err.statusCode,
        code: err.code,
        detail: err.detail,
        constraint: err.constraint,
        table: err.table,
      });

      // FK violation on school_terms composite FK (common)
      if (err.code === "23503" && err.constraint === "section_term_gradebook_term_fk") {
        return res.status(400).json({
          error:
            "Cannot save comment because the referenced term does not exist in school_terms for (tenant_id, academic_year, term_number).",
          code: err.code,
          constraint: err.constraint,
        });
      }

      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to save term comment" });
    }
  }
);


/* =========================================================
   CLASS TERM REPORT PDF (COVER + EXACTLY 1 PAGE PER STUDENT)
   GET /teacher/grades/sections/:sectionId/reports/term-report.pdf?academic_year=YYYY

   ✅ Updated to your request:
     - NO Override card (removed)
     - NO Standards/Strands section (removed + no DB query)
     - Chart is FULL WIDTH (nothing beside it)
     - Teacher comment is BELOW chart as a paragraph card
     - PDF is BLACK & WHITE everywhere (cover + layout)
     - ONLY the CHART is colored
     - Spacing tuned so nothing touches / overlaps

   ✅ REQUIRED TOP-OF-FILE IMPORTS (IN YOUR FILE):
      import fs from "fs";
      import path from "path";
      import { ChartJSNodeCanvas } from "chartjs-node-canvas";
      import "chart.js/auto";

import { S3Client, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

   ✅ Assumes your file ALREADY has these helpers:
      withTx, httpError, setRlsTenantLocal, getTenantId, getCurrentUserId, ensureTeacherOwnsSection
      clampScore0to100
      requireTeacher
      PDFDocument
   ========================================================= */

/* =========================
   HELPERS (paste above the route)
   ========================= */

// filename safe
function safeFileNamePart(s) {
  return (
    String(s ?? "")
      .trim()
      .replace(/[^\w\-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "x"
  );
}

// date format YYYY-MM-DD
function fmtDate(d) {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return "—";
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// your file has clampScore0to100; this PDF code expects clamp0to100
function clamp0to100(v) {
  return clampScore0to100(v);
}

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}

function pctFmt(v) {
  const n = toNum(v);
  if (n === null) return "—";
  return `${Math.round(n * 10) / 10}%`;
}

function truncateLabel(s, max = 20) {
  const t = (s ?? "").toString().trim();
  if (!t) return "Task";
  if (t.length <= max) return t;
  return `${t.slice(0, max)}…`;
}

/**
 * ✅ MATCH FRONTEND EXACTLY (GradebookTermView.jsx)
 *
 * Frontend:
 *   totalWeight = sum(task.weight)
 *   earnedPoints += (score_raw/100)*weight   (only if graded)
 *   termPercent = (earnedPoints/totalWeight)*100
 *
 * Notes:
 * - If nothing graded, earnedPoints=0 => 0%
 * - If totalWeight<=0 => null
 */
function computeTermPercentFromTasks(tasks, gradeByTaskId) {
  const list = tasks || [];
  const totalWeight = list.reduce((a, t) => a + (toNum(t?.weight) ?? 0), 0);
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) return null;

  let earnedPoints = 0;
  for (const t of list) {
    const w = toNum(t?.weight) ?? 0;
    if (w <= 0) continue;

    const raw = gradeByTaskId.get(String(t.task_id));
    const s = clamp0to100(raw);
    if (s === null) continue;

    earnedPoints += (Number(s) / 100) * w;
  }

  return (earnedPoints / totalWeight) * 100;
}

function safeText(s) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Hard truncate to fit inside a fixed-height box (prevents overlay).
 * Uses a simple binary search on length for speed.
 */
function fitTextToBox(doc, text, { width, height, font, fontSize, lineGap = 2 }) {
  const t = safeText(text);
  if (!t) return "";

  doc.font(font).fontSize(fontSize);

  const fits = (str) => {
    const h = doc.heightOfString(str, { width, lineGap });
    return h <= height;
  };

  if (fits(t)) return t;

  let lo = 0;
  let hi = t.length;
  let best = "";

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = `${t.slice(0, mid).trim()}…`;
    if (candidate.length <= 1) {
      hi = mid - 1;
      continue;
    }
    if (fits(candidate)) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return best || "…";
}

/**
 * Resolve academic year for PDF.
 */
async function resolveAcademicYear(db, { tenantId, sectionAcademicYear, academicYearParam }) {
  const param = String(academicYearParam ?? "").trim();
  if (param) return param;

  const sec = String(sectionAcademicYear ?? "").trim();
  if (sec) return sec;

  const cur = await db.query(
    `
    SELECT academic_year
    FROM school_terms
    WHERE tenant_id=$1::uuid
      AND is_current=true
    ORDER BY term_number::int ASC
    LIMIT 1
    `,
    [tenantId]
  );
  if (cur.rowCount) return String(cur.rows[0].academic_year || "").trim() || null;

  const latest = await db.query(
    `
    SELECT academic_year
    FROM school_terms
    WHERE tenant_id=$1::uuid
    ORDER BY start_date DESC NULLS LAST, created_at DESC
    LIMIT 1
    `,
    [tenantId]
  );
  if (latest.rowCount) return String(latest.rows[0].academic_year || "").trim() || null;

  return null;
}

async function fetchDistinctTermsForSectionYear(db, { tenantId, sectionId, academicYear }) {
  const inUnits = await db.query(
    `
    SELECT DISTINCT un.term_number::int AS term_number
    FROM units un
    WHERE un.tenant_id=$1::uuid
      AND un.section_id=$2::uuid
      AND un.academic_year=$3::text
      AND un.term_number IS NOT NULL
    ORDER BY un.term_number::int ASC
    `,
    [tenantId, sectionId, academicYear]
  );

  const unitTerms = inUnits.rows.map((r) => Number(r.term_number)).filter((n) => Number.isFinite(n));
  if (unitTerms.length) return unitTerms;

  const st = await db.query(
    `
    SELECT DISTINCT term_number::int AS term_number
    FROM school_terms
    WHERE tenant_id=$1::uuid
      AND academic_year=$2::text
    ORDER BY term_number::int ASC
    `,
    [tenantId, academicYear]
  );

  return st.rows.map((r) => Number(r.term_number)).filter((n) => Number.isFinite(n));
}

/* =========================
   PDF THEME (MATCH SchoolAdmin Term Report STYLE)
   ========================= */

const BRAND = {
  blue: "#0B63B6",
  blue2: "#1E88E5",
  text: "#111827",
  muted: "#4B5563",
  light: "#E5E7EB",
  veryLight: "#F3F4F6",
};

const PDF_UI = {
  ink: BRAND.text,
  muted: BRAND.muted,
  subtle: BRAND.muted,
  line: BRAND.light,
  panel: "#FFFFFF",
  panelAlt: BRAND.veryLight,
  accent: BRAND.blue,
};

/* =========================
   Chart rendering (professional, brand-aligned)
   ========================= */

const CHART_COLORS = {
  earned: BRAND.blue2,          // brand blue
  remaining: "#E5E7EB",         // light gray
  trend: BRAND.blue,            // darker brand blue
  grid: "rgba(17,24,39,0.12)",
  tick: "#475569",
  legend: "#334155",
};

const CHART_W = 1600;
const CHART_H = 620;

const chartCanvas = new ChartJSNodeCanvas({
  width: CHART_W,
  height: CHART_H,
  backgroundColour: "white",
  devicePixelRatio: 2,
});

async function renderPerformanceChartPng({ tasks, gradeByTaskId }) {
  const maxBars = 14;
  const slice = (tasks || []).slice(0, maxBars);

  const labels = slice.map((t) => truncateLabel(t.title || "Task", 18));

  const score = slice.map((t) => {
    const s = clamp0to100(gradeByTaskId.get(String(t.task_id)));
    return s === null ? null : s;
  });

  const earned = score.map((s) => (s === null ? 0 : s));
  const remaining = score.map((s) => (s === null ? 100 : Math.max(0, 100 - s)));
  const lineData = score;

  const config = {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          type: "bar",
          label: "Earned",
          data: earned,
          stack: "a",
          backgroundColor: CHART_COLORS.earned,
          borderWidth: 0,
          borderRadius: { topLeft: 12, topRight: 12, bottomLeft: 0, bottomRight: 0 },
          barThickness: 34,
          maxBarThickness: 52,
        },
        {
          type: "bar",
          label: "Remaining",
          data: remaining,
          stack: "a",
          backgroundColor: CHART_COLORS.remaining,
          borderWidth: 0,
          borderRadius: { topLeft: 0, topRight: 0, bottomLeft: 12, bottomRight: 12 },
          barThickness: 34,
          maxBarThickness: 52,
        },
        {
          type: "line",
          label: "Trend",
          data: lineData,
          borderColor: CHART_COLORS.trend,
          backgroundColor: CHART_COLORS.trend,
          tension: 0.35,
          pointRadius: 5,
          pointHoverRadius: 6,
          spanGaps: false,
          borderWidth: 4,
        },
      ],
    },
    options: {
      responsive: false,
      maintainAspectRatio: false,
      animation: false,
      layout: { padding: { top: 12, left: 16, right: 20, bottom: 10 } },
      plugins: {
        legend: {
          display: true,
          position: "top",
          align: "start",
          labels: {
            boxWidth: 14,
            boxHeight: 10,
            usePointStyle: true,
            pointStyle: "rectRounded",
            font: { size: 14, weight: "600" },
            color: CHART_COLORS.legend,
            padding: 18,
          },
        },
        tooltip: {
          enabled: true,
          backgroundColor: "rgba(15,23,42,0.92)",
          titleColor: "#fff",
          bodyColor: "#fff",
          padding: 12,
          cornerRadius: 10,
          callbacks: {
            title: (items) => {
              const idx = items?.[0]?.dataIndex ?? 0;
              const full = (slice[idx]?.title ?? "").toString().trim();
              return full || items?.[0]?.label || "Task";
            },
            label: (ctx) => {
              const v = ctx.raw;
              if (v === null || v === undefined) return `${ctx.dataset.label}: —`;
              return `${ctx.dataset.label}: ${Math.round(Number(v) * 10) / 10}%`;
            },
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
          ticks: {
            color: CHART_COLORS.tick,
            font: { size: 13 },
            maxRotation: 22,
            minRotation: 22,
            autoSkip: false,
          },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          min: 0,
          max: 100,
          ticks: {
            color: CHART_COLORS.tick,
            font: { size: 13 },
            callback: (v) => `${v}%`,
          },
          grid: { color: CHART_COLORS.grid, borderDash: [4, 6] },
        },
      },
    },
  };

  return chartCanvas.renderToBuffer(config, "image/png");
}

/* =========================
   Drawing primitives + header (match SchoolAdmin report)
   ========================= */

function setFont(doc, { bold = false } = {}) {
  doc.font(bold ? "Helvetica-Bold" : "Helvetica");
}

function drawSchoolIcon(doc, x, y, size) {
  const w = size;
  const h = size;
  const capY = y + h * 0.3;

  doc.save();
  doc.fillColor(BRAND.blue);

  doc
    .moveTo(x + w * 0.5, capY)
    .lineTo(x + w * 0.95, capY + h * 0.18)
    .lineTo(x + w * 0.5, capY + h * 0.36)
    .lineTo(x + w * 0.05, capY + h * 0.18)
    .closePath()
    .fill();

  doc.fillColor(BRAND.blue2);
  doc.roundedRect(x + w * 0.25, capY + h * 0.38, w * 0.5, h * 0.12, 2).fill();

  doc.lineWidth(1);
  doc.strokeColor(BRAND.blue2);
  doc.moveTo(x + w * 0.72, capY + h * 0.21).lineTo(x + w * 0.86, capY + h * 0.5).stroke();
  doc.circle(x + w * 0.86, capY + h * 0.52, w * 0.03).fill(BRAND.blue2);

  doc.restore();
}

function drawTopHeaderBar(doc, { schoolName, title, subtitle }) {
  const { left, right } = doc.page.margins;
  const pageW = doc.page.width;
  const x0 = left;
  const x1 = pageW - right;
  const y = 34;
  const h = 54;

  doc.save();
  doc.rect(0, 0, pageW, 96).fill(BRAND.veryLight);
  doc.rect(0, 96, pageW, 1).fill(BRAND.light);

  const iconSize = 28;
  const ix = x0;
  const iy = y + (h - iconSize) / 2;
  drawSchoolIcon(doc, ix, iy, iconSize);

  const tx = ix + iconSize + 10;
  const ty = y + 8;

  setFont(doc, { bold: true });
  doc.fillColor(BRAND.text).fontSize(14).text(schoolName || "School", tx, ty, { width: x1 - tx, align: "left" });

  setFont(doc, { bold: false });
  doc.fillColor(BRAND.muted).fontSize(9.5).text(title || "", tx, ty + 18, { width: x1 - tx, align: "left" });

  if (subtitle) {
    doc.fillColor(BRAND.muted).fontSize(9).text(subtitle, tx, ty + 34, { width: x1 - tx, align: "left" });
  }

  doc.restore();
}

function roundRect(doc, x, y, w, h, r, fill, stroke) {
  doc.save();
  if (fill) doc.roundedRect(x, y, w, h, r).fill(fill);
  if (stroke) doc.roundedRect(x, y, w, h, r).strokeColor(stroke).stroke();
  doc.restore();
}

function strokeLine(doc, x1, y1, x2, y2, color = PDF_UI.line) {
  doc.save();
  doc.strokeColor(color);
  doc.moveTo(x1, y1).lineTo(x2, y2).stroke();
  doc.restore();
}

/* =========================
   COVER (match SchoolAdmin report)
   ========================= */
function drawSkoolHarborCover(doc, { schoolName, academicYear, className, sectionCode, subjectName, teacherName, termLabel }) {
  // Use the same header bar style
  drawTopHeaderBar(doc, {
    schoolName,
    title: `Class Term Report • ${termLabel}`,
    subtitle: `Academic Year: ${academicYear}`,
  });

  const { left, right } = doc.page.margins;
  const cardX = left;
  const cardW = doc.page.width - left - right;

  doc.y = 120;
  doc.moveDown(0.8);

  setFont(doc, { bold: true });
  doc.fillColor(BRAND.text).fontSize(20).text("Section Term Report", { align: "center" });

  doc.moveDown(0.4);
  setFont(doc, { bold: false });
  doc.fillColor(BRAND.muted).fontSize(10).text(
    "A term summary for this class, subject, and enrolled students.",
    { align: "center" }
  );

  doc.moveDown(1.3);

  const y0 = doc.y;
  const cardH = 150;

  doc.save();
  doc.roundedRect(cardX, y0, cardW, cardH, 10).stroke(BRAND.light);
  doc.restore();

  const padX = cardX + 18;
  const rowW = cardW - 36;

  // helper row
  const drawRow = (label, value, y) => {
    doc.save();
    setFont(doc, { bold: false });
    doc.fillColor(BRAND.muted).fontSize(9.5).text(label, padX, y, { width: 110 });
    setFont(doc, { bold: true });
    doc.fillColor(BRAND.text).fontSize(10).text(value || "—", padX + 110, y, { width: rowW - 110 });
    doc.restore();

    doc.save();
    doc.strokeColor(BRAND.light).lineWidth(1).moveTo(padX, y + 16).lineTo(padX + rowW, y + 16).stroke();
    doc.restore();
  };

  drawRow("Class:", `${className || "Class"}${sectionCode ? ` (${sectionCode})` : ""}`, y0 + 24);
  drawRow("Subject:", subjectName || "N/A", y0 + 52);
  drawRow("Teacher:", teacherName || "—", y0 + 80);
  drawRow("Prepared:", new Date().toLocaleDateString(), y0 + 108);

  doc.y = y0 + cardH + 22;

  doc.save();
  setFont(doc, { bold: false });
  doc.fillColor("#9CA3AF").fontSize(9).text("Powered by SkoolHarbor", 0, doc.page.height - 48, {
    width: doc.page.width,
    align: "center",
  });
  doc.restore();
}

/* =========================
   STUDENT PAGE (ONE PAGE, CLEAN)
   ========================= */
function drawStudentPageFrame(doc, { schoolName, rightMeta, title }) {
  // Match the SchoolAdmin report header bar and keep a clean content area below.
  drawTopHeaderBar(doc, {
    schoolName,
    title: title || "Student Term Report",
    subtitle: rightMeta || "",
  });

  // Content margins consistent with the rest of this PDF (doc.margin = 28 in route)
  const M = doc.page.margins.left;
  const W = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  // Start content below the header bar
  doc.y = 120;

  return { M, W };
}



function drawStudentHeader(doc, { M, W, studentName, studentNo, sectionCode, termLabel }) {
  const cardY = doc.y;
  const cardH = 96;

  doc.save();
  doc.roundedRect(M, cardY, W, cardH, 10).stroke(BRAND.light);
  doc.restore();

  // Student name
  setFont(doc, { bold: true });
  doc.fillColor(BRAND.blue).fontSize(14).text(String(studentName || "Student"), M + 18, cardY + 16, {
    width: W - 36,
    align: "left",
  });

  // Info line (keep compact to preserve 1-page/student)
  setFont(doc, { bold: false });
  doc.fillColor(BRAND.muted).fontSize(9.5).text(
    `Student No: ${studentNo || "—"}   •   Section: ${sectionCode || "—"}   •   ${termLabel || ""}`,
    M + 18,
    cardY + 40,
    { width: W - 36, align: "left" }
  );

  // Note line
  doc.fillColor(BRAND.muted).fontSize(9).text(
    "Overall grade is computed from weighted assessments in this section.",
    M + 18,
    cardY + 62,
    { width: W - 36, align: "left" }
  );

  doc.y = cardY + cardH;
  return doc.y;
}

 
function drawGradeStrip(doc, { M, W, y, overallPct, tasksCount }) {
  const boxH = 64;
  const gap = 12;
  const colW = Math.floor((W - gap) / 2);

  const boxY = y + 14;

  // Box 1: Overall Grade
  roundRect(doc, M, boxY, colW, boxH, 12, "#FFFFFF", BRAND.light);
  doc.save();
  doc.rect(M, boxY, 8, boxH).fill(BRAND.blue);

  setFont(doc, { bold: false });
  doc.fillColor(BRAND.muted).fontSize(10).text("Overall Grade", M + 16, boxY + 14);

  setFont(doc, { bold: true });
  doc.fillColor(BRAND.text).fontSize(22).text(pctFmt(overallPct), M + 16, boxY + 34);
  doc.restore();

  // Box 2: Assessments
  const x2 = M + colW + gap;
  roundRect(doc, x2, boxY, colW, boxH, 12, "#FFFFFF", BRAND.light);

  doc.save();
  doc.rect(x2, boxY, 8, boxH).fill(BRAND.blue2);

  setFont(doc, { bold: false });
  doc.fillColor(BRAND.muted).fontSize(10).text("Assessments", x2 + 16, boxY + 14);

  setFont(doc, { bold: true });
  doc.fillColor(BRAND.text).fontSize(22).text(String(tasksCount ?? 0), x2 + 16, boxY + 34);
  doc.restore();

  doc.y = boxY + boxH;
  return doc.y;
}

/* =========================
   FULL-WIDTH CHART (nothing beside it)
   ========================= */ 
   
function drawChartFullWidth(doc, { M, W, y, chartPng }) {
  const top = y + 18;

  doc.save();
  doc.font("Helvetica-Bold").fontSize(11).fillColor(PDF_UI.ink);
  doc.text("Performance", M, top, { width: W });
  doc.font("Helvetica").fontSize(9).fillColor(PDF_UI.muted);
  doc.text("Earned vs Remaining • Trend", M, top + 13, { width: W });
  doc.restore();

  // IMPORTANT: keep the chart compact so the Teacher Comment + Assessments
  // table can fit on the SAME page (1 page per student).
  // Tuned for A4 with margin=28.
  const boxY = top + 26;
  const boxH = 180;
  roundRect(doc, M, boxY, W, boxH, 18, PDF_UI.panel, PDF_UI.line);

  if (chartPng) {
    const pad = 12;
    doc.image(chartPng, M + pad, boxY + pad, {
      fit: [W - pad * 2, boxH - pad * 2],
      align: "center",
      valign: "center",
    });
  } else {
    doc.save();
    doc.font("Helvetica").fontSize(10).fillColor(PDF_UI.muted);
    doc.text("Chart unavailable", M + 14, boxY + 16, { width: W - 28 });
    doc.restore();
  }

  return boxY + boxH;
}

/* =========================
   COMMENT BELOW CHART (paragraph)
   ========================= */
function drawCommentParagraph(doc, { M, W, y, teacherComment }) {
  const top = y + 18;

  doc.save();
  doc.font("Helvetica-Bold").fontSize(11).fillColor(PDF_UI.ink);
  doc.text("Teacher Comment", M, top, { width: W });
  doc.restore();

  const boxY = top + 16;
  // Keep compact to preserve 1-page/student layout
  const boxH = 84;
  roundRect(doc, M, boxY, W, boxH, 18, PDF_UI.panel, PDF_UI.line);

  const pad = 14;
  const innerW = W - pad * 2;
  const innerH = boxH - pad * 2;

  const txt = (teacherComment && String(teacherComment).trim()) ? String(teacherComment) : "No comment yet.";
  const fitted = fitTextToBox(doc, txt, {
    width: innerW,
    height: innerH,
    font: "Helvetica",
    fontSize: 10,
    lineGap: 2,
  });

  doc.save();
  doc.font("Helvetica").fontSize(10).fillColor(PDF_UI.ink);
  doc.text(fitted, M + pad, boxY + pad, { width: innerW, lineGap: 2 });
  doc.restore();

  return boxY + boxH;
}

/* =========================
   Assessments table (B/W)
   ========================= */
function drawAssessmentsTable(doc, { M, W, y, rows }) {
  const titleY = y + 14;
  doc.save();
  doc.font("Helvetica-Bold").fontSize(10.8).fillColor(PDF_UI.ink);
  doc.text("Assessments", M, titleY, { width: W });
  doc.restore();

  const tableY = titleY + 14;

  // Fixed table height, tuned so it ALWAYS fits below the chart+comment on A4.
  const tableH = 145;
  roundRect(doc, M, tableY, W, tableH, 18, PDF_UI.panel, PDF_UI.line);

  const headerH = 26;
  doc.save();
  doc.roundedRect(M, tableY, W, headerH, 18).fill(PDF_UI.panelAlt);
  doc.strokeColor(PDF_UI.line).roundedRect(M, tableY, W, headerH, 18).stroke();
  doc.restore();

  const cols = [
    { key: "title", title: "Task", wPct: 48, align: "left" },
    { key: "type", title: "Type", wPct: 16, align: "left" },
    { key: "due", title: "Due", wPct: 14, align: "left" },
    { key: "weight", title: "Weight", wPct: 11, align: "right" }, // % of total
    { key: "score", title: "Score", wPct: 11, align: "right" },
  ];

  const colWidths = cols.map((c) => Math.floor((c.wPct * W) / 100));
  const colXs = [];
  let acc = M;
  for (let i = 0; i < cols.length; i++) {
    colXs.push(acc);
    acc += colWidths[i];
  }

  // header text
  doc.save();
  doc.font("Helvetica-Bold").fontSize(8.8).fillColor(PDF_UI.ink);
  for (let i = 0; i < cols.length; i++) {
    doc.text(cols[i].title, colXs[i] + 10, tableY + 9, {
      width: colWidths[i] - 20,
      align: cols[i].align,
      ellipsis: true,
    });
  }
  doc.restore();

  // rows (hard limit)
  // Keep rows readable while fitting the page.
  const maxRows = 6;
  const data = (rows || []).slice(0, maxRows);

  let yy = tableY + headerH;
  const rowH = Math.floor((tableH - headerH) / maxRows);

  for (let r = 0; r < maxRows; r++) {
    const row = data[r] || null;

    doc.save();
    doc.fillColor(r % 2 === 0 ? "#FFFFFF" : "#FAFAFB");
    doc.rect(M, yy, W, rowH).fill();
    doc.restore();

    strokeLine(doc, M, yy, M + W, yy, "#EEF2F7");

    if (row) {
      doc.save();
      doc.font("Helvetica").fontSize(8.6).fillColor(PDF_UI.ink);

      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const cx = colXs[i];
        const cw = colWidths[i];
        const raw = String(row[c.key] ?? "");

        // One-line cell: avoid height-based truncation (which can collapse to just "…")
        const maxChars = c.key === "title" ? 60 : 24;
        const cell = raw.length > maxChars ? `${raw.slice(0, maxChars - 1)}…` : raw;

        doc.text(cell, cx + 10, yy + 6, {
          width: cw - 20,
          align: c.align,
          ellipsis: true,
          lineBreak: false,
        });
      }

      doc.restore();
    }

    yy += rowH;
  }

  strokeLine(doc, M, tableY + tableH, M + W, tableY + tableH, PDF_UI.line);
  return tableY + tableH;
}

/* =========================================================
   ROUTE: term-report.pdf  ✅ NO BLANK PAGES  ✅ 1 PAGE/STUDENT
   ========================================================= */

router.get("/sections/:sectionId/reports/term-report.pdf", requireTeacherOrSchoolAdmin, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  const academicYearParam = req.query?.academic_year ?? req.query?.academicYear ?? null;

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const section = await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId, req);

      const academicYear = await resolveAcademicYear(db, {
        tenantId,
        sectionAcademicYear: section?.academic_year,
        academicYearParam,
      });
      if (!academicYear) throw httpError(400, "academic_year is required but missing.");

      const terms = await fetchDistinctTermsForSectionYear(db, { tenantId, sectionId, academicYear });

      // School name
      let schoolName = "School";
      {
        const schRes = await db.query(
          `
          SELECT COALESCE(NULLIF(name,''), NULLIF(code,''), 'School') AS school_name
          FROM tenants
          WHERE tenant_id=$1::uuid
          LIMIT 1
          `,
          [tenantId]
        );
        if (schRes.rowCount) schoolName = String(schRes.rows[0].school_name || "School").trim() || "School";
      }

      // Class + Subject
      let className = "Class";
      let subjectName = "";
      if (section?.class_id) {
        const classRes = await db.query(
          `
          SELECT c.name AS class_name, c.subject_id
          FROM classes c
          WHERE c.tenant_id=$1::uuid
            AND c.class_id=$2::uuid
          LIMIT 1
          `,
          [tenantId, section.class_id]
        );

        if (classRes.rowCount) {
          className = String(classRes.rows[0].class_name || "").trim() || "Class";

          const subjId = classRes.rows[0].subject_id;
          if (subjId) {
            const subjRes = await db.query(
              `
              SELECT s.name
              FROM subjects s
              WHERE s.tenant_id=$1::uuid
                AND s.subject_id=$2::uuid
              LIMIT 1
              `,
              [tenantId, subjId]
            );
            if (subjRes.rowCount) subjectName = String(subjRes.rows[0].name || "").trim();
          }
        }
      }

      // Fallback A (from tasks.standard_id) — kept ONLY to resolve subject name if your DB uses it.
      // (This does NOT render any standards/strands in PDF.)
      if (!subjectName) {
        const subjFromStd = await db.query(
          `
          SELECT DISTINCT s.name AS subject_name
          FROM tasks t
          JOIN units un ON un.tenant_id=t.tenant_id AND un.unit_id=t.unit_id
          JOIN standards st ON st.tenant_id=t.tenant_id AND st.standard_id=t.standard_id
          JOIN subjects s ON s.tenant_id=st.tenant_id AND s.subject_id=st.subject_id
          WHERE t.tenant_id=$1::uuid
            AND t.section_id=$2::uuid
            AND un.academic_year=$3::text
            AND un.term_number IS NOT NULL
          ORDER BY s.name ASC
          LIMIT 1
          `,
          [tenantId, sectionId, academicYear]
        );
        if (subjFromStd.rowCount) subjectName = String(subjFromStd.rows[0].subject_name || "").trim();
      }

      // Fallback B (from tasks.strand_id) — kept ONLY to resolve subject name if your DB uses it.
      if (!subjectName) {
        const subjFromStrand = await db.query(
          `
          SELECT DISTINCT s.name AS subject_name
          FROM tasks t
          JOIN units un ON un.tenant_id=t.tenant_id AND un.unit_id=t.unit_id
          JOIN strands sr ON sr.tenant_id=t.tenant_id AND sr.strand_id=t.strand_id
          JOIN standards st ON st.tenant_id=sr.tenant_id AND st.standard_id=sr.standard_id
          JOIN subjects s ON s.tenant_id=st.tenant_id AND s.subject_id=st.subject_id
          WHERE t.tenant_id=$1::uuid
            AND t.section_id=$2::uuid
            AND un.academic_year=$3::text
            AND un.term_number IS NOT NULL
          ORDER BY s.name ASC
          LIMIT 1
          `,
          [tenantId, sectionId, academicYear]
        );
        if (subjFromStrand.rowCount) subjectName = String(subjFromStrand.rows[0].subject_name || "").trim();
      }

      if (!subjectName) subjectName = "N/A";

      // teacher name
      let teacherName = "—";
      {
        const tRes = await db.query(
          `
          SELECT
            COALESCE(
              NULLIF(full_name,''),
              NULLIF(TRIM(CONCAT(first_name,' ',last_name)), ''),
              email,
              '—'
            ) AS teacher_name
          FROM users
          WHERE tenant_id=$1::uuid AND user_id=$2::uuid
          LIMIT 1
          `,
          [tenantId, teacherUserId]
        );
        if (tRes.rowCount) teacherName = String(tRes.rows[0].teacher_name || "—").trim() || "—";
      }

      // roster
      const rosterRes = await db.query(
        `
        SELECT
          s.student_id,
          s.student_no,
          COALESCE(u.full_name, CONCAT('Student ', COALESCE(s.student_no,'—'))) AS full_name
        FROM enrollments e
        JOIN students s ON s.tenant_id=e.tenant_id AND s.student_id=e.student_id
        LEFT JOIN users u ON u.tenant_id=s.tenant_id AND u.user_id=s.user_id
        WHERE e.tenant_id=$1::uuid
          AND e.section_id=$2::uuid
          AND COALESCE(e.status,'ACTIVE')='ACTIVE'
        ORDER BY COALESCE(u.full_name, CONCAT('Student ', COALESCE(s.student_no,'—'))), s.student_no
        `,
        [tenantId, sectionId]
      );

      // tasks (all terms in this year)
      const tasksRes = await db.query(
        `
        SELECT
          t.task_id,
          t.title,
          t.type,
          t.due_at,
          COALESCE(t.weight,1)::numeric AS weight,
          un.term_number::int AS term_number,
          un.unit_id,
          COALESCE(NULLIF(un.title,''), 'Unit') AS unit_title
        FROM tasks t
        JOIN units un ON un.tenant_id=t.tenant_id AND un.unit_id=t.unit_id
        WHERE t.tenant_id=$1::uuid
          AND t.section_id=$2::uuid
          AND un.academic_year=$3::text
          AND un.term_number IS NOT NULL
        ORDER BY un.term_number::int ASC, (t.due_at IS NULL) ASC, t.due_at ASC, t.created_at DESC
        `,
        [tenantId, sectionId, academicYear]
      );

      const taskIds = tasksRes.rows.map((t) => t.task_id);

      const gradesRes =
        taskIds.length === 0
          ? { rows: [] }
          : await db.query(
              `
              SELECT student_id, task_id, score_raw::numeric AS score_raw
              FROM grades
              WHERE tenant_id=$1::uuid
                AND task_id = ANY($2::uuid[])
              `,
              [tenantId, taskIds]
            );

      // term gradebook (comment ONLY; override removed)
      const termBookRes = await db.query(
        `
        SELECT
          student_id,
          term_number::int AS term_number,
          academic_year,
          teacher_comment
        FROM section_term_gradebook
        WHERE tenant_id=$1::uuid
          AND section_id=$2::uuid
          AND academic_year=$3::text
        `,
        [tenantId, sectionId, academicYear]
      );

      const gradeByStudentTask = new Map();
      for (const g of gradesRes.rows) {
        gradeByStudentTask.set(`${g.student_id}::${g.task_id}`, g.score_raw === null ? null : Number(g.score_raw));
      }

      const commentByStudentTerm = new Map();
      for (const r of termBookRes.rows) {
        const k = `${r.student_id}::${r.term_number}`;
        commentByStudentTerm.set(k, r.teacher_comment || "");
      }

      const tasks = tasksRes.rows.map((t) => ({
        task_id: String(t.task_id),
        title: String(t.title || ""),
        type: String(t.type || ""),
        due_at: t.due_at,
        weight: Number(t.weight || 0),
        term_number: Number(t.term_number),
        unit_title: String(t.unit_title || "Unit"),
      }));

      return {
        section,
        schoolName,
        academic_year: academicYear,
        terms,
        className,
        subjectName,
        teacherName,
        roster: rosterRes.rows,
        tasks,
        gradeByStudentTask,
        commentByStudentTerm,
      };
    });

    const schoolName = out.schoolName || "School";
    const className = out.className || "Class";
    const sectionCode = String(out.section?.code || "").trim();
    const academicYear = out.academic_year;
    const subjectName = String(out.subjectName || "").trim() || "N/A";
    const teacherName = out.teacherName || "—";
    const terms = out.terms || [];
    const termLabel = terms.length === 1 ? `Term ${terms[0]}` : `Terms ${terms.join(", ")}`;

    const filename = `${safeFileNamePart(className)}_${safeFileNamePart(sectionCode)}_${safeFileNamePart(
      academicYear
    )}_term_report.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
    res.setHeader("Cache-Control", "no-store");

    // ✅ keep it simple: NO footer system, NO ensureSpace → eliminates blank pages + overlay bugs
    const doc = new PDFDocument({ size: "A4", margin: 28, autoFirstPage: true });
    doc.pipe(res);

    // ===== COVER (page 1)
    drawSkoolHarborCover(doc, {
      schoolName,
      academicYear,
      className,
      sectionCode,
      subjectName,
      teacherName,
      termLabel,
    });

    const roster = out.roster || [];
    const allTasks = out.tasks || [];

    if (!roster.length) {
      doc.addPage();
      const frame = drawStudentPageFrame(doc, {
        schoolName,
        rightMeta: `${subjectName} • ${className}${sectionCode ? ` (${sectionCode})` : ""} • ${academicYear}`,
        title: "Student Term Report",
      });
      doc.font("Helvetica").fontSize(12).fillColor(PDF_UI.muted);
      doc.text("No active students found for this section.", frame.M, 120, { width: frame.W });
      doc.end();
      return;
    }

    // ===== STUDENT PAGES (exactly 1 per student)
    for (let i = 0; i < roster.length; i++) {
      const student = roster[i];

      doc.addPage();

      const rightMeta = `${subjectName} • ${className}${sectionCode ? ` (${sectionCode})` : ""} • ${academicYear}`;
      const frame = drawStudentPageFrame(doc, { schoolName, rightMeta, title: "Student Term Report" });

      // student header
      const afterHeader = drawStudentHeader(doc, {
        M: frame.M,
        W: frame.W,
        studentName: student.full_name,
        studentNo: student.student_no,
        sectionCode,
        termLabel,
      });

      // build grade map for student
      const gradeByTaskId = new Map();
      for (const t of allTasks) {
        const k = `${student.student_id}::${t.task_id}`;
        gradeByTaskId.set(t.task_id, out.gradeByStudentTask.get(k) ?? null);
      }

      // computed overall (frontend exact)
      const overallPct = computeTermPercentFromTasks(allTasks, gradeByTaskId);

      // latest comment from latest term (if any)
      let teacherComment = "";
      const sortedTerms = (terms || []).slice().sort((a, b) => Number(a) - Number(b));
      for (let ti = sortedTerms.length - 1; ti >= 0; ti--) {
        const tn = sortedTerms[ti];
        const k = `${student.student_id}::${tn}`;
        const cm = out.commentByStudentTerm.get(k);
        if (String(cm || "").trim()) {
          teacherComment = String(cm || "");
          break;
        }
      }

      // grade strip (NO override)
      const afterGrade = drawGradeStrip(doc, {
        M: frame.M,
        W: frame.W,
        y: afterHeader,
        overallPct,
        tasksCount: allTasks.length,
      });

      // chart (sorted by due date)
      let chartPng = null;
      try {
        chartPng = await renderPerformanceChartPng({
          tasks: allTasks
            .slice()
            .sort((a, b) => {
              const da = a.due_at ? new Date(a.due_at).getTime() : 0;
              const dbb = b.due_at ? new Date(b.due_at).getTime() : 0;
              return da - dbb;
            }),
          gradeByTaskId,
        });
      } catch (_) {
        chartPng = null;
      }

      // ✅ full width chart
      const afterChart = drawChartFullWidth(doc, {
        M: frame.M,
        W: frame.W,
        y: afterGrade,
        chartPng,
      });

      // ✅ comment below chart (paragraph)
      const afterComment = drawCommentParagraph(doc, {
        M: frame.M,
        W: frame.W,
        y: afterChart,
        teacherComment,
      });

      // assessments rows: show WEIGHT as % of totalWeight
      const totalWeight = (allTasks || []).reduce((a, t) => a + (toNum(t.weight) ?? 0), 0);
      const rows = (allTasks || []).slice(0, 10).map((t) => {
        const raw = gradeByTaskId.get(String(t.task_id));
        const s = clamp0to100(raw);

        const w = toNum(t.weight) ?? 0;
        const wPct = totalWeight > 0 ? (w / totalWeight) * 100 : null;

        return {
          title: t.title || "—",
          type: t.type || "—",
          due: t.due_at ? fmtDate(t.due_at) : "—",
          weight: wPct === null ? "—" : `${Math.round(wPct * 10) / 10}%`,
          score: s === null ? "—" : pctFmt(s),
        };
      });

      drawAssessmentsTable(doc, { M: frame.M, W: frame.W, y: afterComment + 4, rows });
    }

    doc.end();
  } catch (err) {
    console.error("❌ GET term report pdf error", {
      message: err.message,
      statusCode: err.statusCode,
      code: err.code,
      detail: err.detail,
      constraint: err.constraint,
      table: err.table,
    });

    if (!res.headersSent) {
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to generate PDF" });
    }
    try {
      res.end();
    } catch (_) {}
  }
});


/* =========================================================
   SchoolAdmin-generated term reports (stored in S3)
   - Teachers view/download these PDFs on the student profile.
   - These are NOT teacher-generated term reports.
   Endpoints:
   - GET /teacher/grades/students/:studentId/admin-reports
   - GET /teacher/grades/admin-reports/:reportId/signed-url
   ========================================================= */

router.get(
  "/students/:studentId/admin-reports",
  requireTeacherOrSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

    try {
      const tenantId = getTenantId(req);
      const teacherUserId = getCurrentUserId(req);
      const { studentId } = req.params;

      await setRlsTenantLocal(db, tenantId);
      await ensureTeacherCanViewStudent(db, tenantId, teacherUserId, studentId, req);

      const { rows } = await db.query(
        `
        SELECT
          report_id,
          academic_year,
          term,
          generated_at,
          overall_grade,
          principal_comment,
          data,
          COALESCE(data->>'reportType', data->>'report_type', 'TERM') AS report_type
        FROM student_academic_reports
        WHERE tenant_id=$1::uuid AND student_id=$2::uuid
        ORDER BY generated_at DESC
        `,
        [tenantId, studentId]
      );

      return res.json({ ok: true, reports: rows });
    } catch (err) {
      console.error("[teacherGrades] list admin-reports error:", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to list reports" });
    }
  }
);

router.get(
  "/grades/admin-reports/:reportId/signed-url",
  requireTeacherOrSchoolAdmin,
  makeAdminReportSignedUrlHandler()
);

router.get(
  "/admin-reports/:reportId/signed-url",
  requireTeacherOrSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

    try {
      const tenantId = getTenantId(req);
      const teacherUserId = getCurrentUserId(req);
      const { reportId } = req.params;

      await setRlsTenantLocal(db, tenantId);

      const { rows } = await db.query(
        `
        SELECT
          r.student_id,
          r.report_id,
          r.academic_year,
          r.term,
          r.data,
          COALESCE(u.full_name, CONCAT('Student ', COALESCE(st.student_no,'—'))) AS student_name
        FROM student_academic_reports r
        JOIN students st ON st.tenant_id=r.tenant_id AND st.student_id=r.student_id
        LEFT JOIN users u ON u.tenant_id=st.tenant_id AND u.user_id=st.user_id
        WHERE r.tenant_id=$1::uuid AND r.report_id=$2::uuid
        LIMIT 1
        `,
        [tenantId, reportId]
      );

      if (!rows.length) return res.status(404).json({ error: "Report not found" });

      const row = rows[0];
      await ensureTeacherCanViewStudent(db, tenantId, teacherUserId, row.student_id, req);

      const data = row.data || {};
      const key = data.key || data.s3_key || data.s3Key;
      if (!key) {
        return res.status(400).json({ error: "Report record missing S3 key" });
      }

      const exists = await s3ObjectExists(key);
      if (!exists) {
        return res.status(404).json({
          error: "Report PDF not found in storage (S3)",
          detail:
            "The database still has a record, but the PDF object key no longer exists.",
          key,
        });
      }

      const safeName = String(row.student_name || "student")
        .replace(/[^a-z0-9\-\s_]/gi, "")
        .trim()
        .replace(/\s+/g, "_")
        .slice(0, 80);

      const filename = `${safeName}_AY${row.academic_year}_T${row.term}.pdf`;

      const url = await presignPdf({
        key,
        expiresInSeconds: 60 * 30,
        downloadFilename: filename,
      });

      return res.json({ ok: true, url });
    } catch (err) {
      console.error("[teacherGrades] admin-reports signed-url error:", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to create signed url" });
    }
  }
);

export default router;
