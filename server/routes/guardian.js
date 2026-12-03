
// server/routes/guardian.js
import express from "express";
import { requireGuardian } from "../middleware/authMiddleware.js";

// ✅ S3 (for viewing/downloading student submissions + reports)
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const router = express.Router();

/* =========================================================
   ✅ NORMAL DEBUG (SAFE / NOT NOISY)
   ========================================================= */
// Toggle with GUARDIAN_DEBUG=true
const DEBUG_GUARDIAN = String(process.env.GUARDIAN_DEBUG || "").toLowerCase() === "true";

function makeRid() {
  return (
    "gua-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2, 8)
  );
}
function glog(req, label, obj) {
  if (!DEBUG_GUARDIAN) return;
  const id = req?._rid || "no-rid";
  if (obj === undefined) console.log(`[guardian][${id}] ${label}`);
  else console.log(`[guardian][${id}] ${label}`, obj);
}

/* =========================================================
   ✅ MATCH YOUR EXISTING PATTERN
   - use req.db as "c"
   - use req.authUser for tenant/user/role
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

/**
 * Set tenant for RLS helpers (if you use them in policies).
 */
async function setCurrentTenant(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
    String(tenantId),
  ]);
}

/* =========================================================
   ✅ S3 Helpers
   ========================================================= */

// NOTE:
// - Unit Plan PDFs should come from UNIT_PLAN_BUCKET/UNIT_PLAN_REGION (preferred)
// - Student submissions / avatars / reports live in AWS_AVATAR_BUCKET/REGION
// Keeping these separate prevents "wrong bucket" bugs.

function getUnitPlanBucket() {
  // Unit plan PDFs MUST come from the same bucket/region the school-admin PDF generator uses.
  // Supported env names (in priority order):
  //  - UNIT_PLAN_BUCKET (explicit)
  //  - UNIT_PDF_BUCKET  (schooladmin report)
  //  - AWS_AVATAR_BUCKET (shared bucket, e.g. skoolharbor-avatars)
  //  - AWS_S3_BUCKET / AWS_BUCKET (legacy)
  return String(
    process.env.UNIT_PLAN_BUCKET ||
      process.env.UNIT_PDF_BUCKET ||
      process.env.AWS_AVATAR_BUCKET ||
      process.env.AWS_S3_BUCKET ||
      process.env.AWS_BUCKET ||
      ""
  ).trim();
}

function getUnitPlanRegion() {
  // Mirror schoolAdminUnitPlanning.js: prefer AWS_AVATAR_REGION (or AWS_REGION)
  return (
    process.env.UNIT_PLAN_REGION ||
    process.env.UNIT_PDF_REGION ||
    process.env.AWS_AVATAR_REGION ||
    process.env.AWS_REGION ||
    "us-east-1"
  );
}

function getSubmissionBucket() {
  return process.env.AWS_AVATAR_BUCKET || "";
}

function getSubmissionRegion() {
  return process.env.AWS_AVATAR_REGION || process.env.AWS_REGION || "us-east-1";
}

let _s3Submission = null;
let _s3UnitPlan = null;

function getS3Submissions() {
  if (_s3Submission) return _s3Submission;
  _s3Submission = new S3Client({ region: getSubmissionRegion() });
  return _s3Submission;
}

function getS3UnitPlans() {
  if (_s3UnitPlan) return _s3UnitPlan;
  _s3UnitPlan = new S3Client({ region: getUnitPlanRegion() });
  return _s3UnitPlan;
}

function sanitizeFilename(name) {
  const raw = String(name || "file").trim() || "file";
  return raw
    .replace(/[/\\]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/[^\w.\- ()]/g, "_")
    .slice(0, 180);
}

async function signSubmissionFileUrl({
  key,
  fileName,
  contentType,
  disposition = "inline",
}) {
  const bucket = getSubmissionBucket();
  if (!bucket || !key) return null;

  const safeName = sanitizeFilename(fileName || "file");
  const cd =
    disposition === "attachment"
      ? `attachment; filename="${safeName}"`
      : `inline; filename="${safeName}"`;

  return getSignedUrl(
    getS3Submissions(),
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: contentType || "application/octet-stream",
      ResponseContentDisposition: cd,
    }),
    { expiresIn: 60 * 10 }
  );
}

async function signUnitPlanPdfUrl({ key, fileName, disposition = "inline" }) {
  const bucket = getUnitPlanBucket();
  if (!bucket || !key) return null;

  const safeName = sanitizeFilename(fileName || "unit-plan.pdf");
  const cd =
    disposition === "attachment"
      ? `attachment; filename="${safeName}"`
      : `inline; filename="${safeName}"`;

  return getSignedUrl(
    getS3UnitPlans(),
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: "application/pdf",
      ResponseContentDisposition: cd,
    }),
    { expiresIn: 60 * 10 }
  );
}

/* =========================================================
   ✅ Guardrails / Introspection Helpers
   ========================================================= */

function safeIdent(name) {
  const n = String(name || "").trim();
  if (!/^[a-zA-Z0-9_]+$/.test(n)) return null;
  return `"${n}"`;
}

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

/* =========================================================
   ✅ Authorization helpers
   ========================================================= */

/**
 * Resolve guardian_id for current logged in GUARDIAN user.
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
 * Strong ownership check (your schema: student_guardians has tenant_id)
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
 * Ensure student is enrolled in section (active)
 * NOTE: status values sometimes vary by casing; normalize.
 */
async function assertStudentEnrolledInSection(db, tenantId, studentId, sectionId) {
  if (!tenantId || !studentId || !sectionId) return false;

  const r = await db.query(
    `
      SELECT 1
      FROM enrollments e
      WHERE e.tenant_id = $1::uuid
        AND e.student_id = $2::uuid
        AND e.section_id = $3::uuid
        AND COALESCE(UPPER(e.status), 'ACTIVE') = 'ACTIVE'
      LIMIT 1
    `,
    [tenantId, studentId, sectionId]
  );

  return !!r.rows?.length;
}

/* =========================================================
   ✅ Date helpers
   ========================================================= */

function pad2(n) {
  return String(n).padStart(2, "0");
}

function parseMonthParam(month) {
  const m = String(month || "").trim();
  const match = /^(\d{4})-(\d{2})$/.exec(m);
  if (!match) return null;
  const year = Number(match[1]);
  const monthNum = Number(match[2]);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(monthNum) ||
    monthNum < 1 ||
    monthNum > 12
  )
    return null;
  return { year, month: monthNum };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(v) {
  return UUID_RE.test(String(v || "").trim());
}

/* =========================================================
   ✅ Everything in this file is guardian-authenticated
   ========================================================= */
router.use(requireGuardian);

/*
  GET /guardian/dashboard
  GET /guardian/calendar?month=YYYY-MM
  GET /guardian/timetable?student_id=<uuid optional>
  GET /guardian/tasks/:taskId?student_id=<uuid>
  GET /guardian/units/:unitId/standards?student_id=<uuid>

  Student profile extras:
  GET /guardian/students/:studentId/profile
  GET /guardian/students/:studentId/attendance
  GET /guardian/students/:studentId/health-profile
  GET /guardian/students/:studentId/incidents
  GET /guardian/students/:studentId/incidents/:incidentId
  GET /guardian/students/:studentId/admin-reports
  GET /guardian/grades/admin-reports/:reportId/signed-url
*/

/* =========================================================
   GET /guardian/dashboard
   ========================================================= */
router.get("/dashboard", requireGuardian, async (req, res) => {
  const rid = makeRid();
  req._rid = rid;

  const tenantId = req?.authUser?.tenant_id;
  const authUserId = req?.authUser?.user_id;

  if (!tenantId || !authUserId) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  let c;
  try {
    c = req.db;

    // ✅ Resolve guardian_id for the logged-in GUARDIAN user
    const guardianQ = await c.query(
      `
      SELECT
        g.guardian_id,
        g.user_id,
        COALESCE(u.full_name, '') AS full_name,
        COALESCE(u.first_name, '') AS first_name,
        COALESCE(u.last_name, '') AS last_name,
        COALESCE(u.email, '') AS email,
        COALESCE(u.avatar_url, '') AS avatar_url,
        COALESCE(g.phone, '') AS phone,
        COALESCE(g.occupation, '') AS occupation,
        COALESCE(g.address, '') AS address
      FROM guardians g
      JOIN users u
        ON u.tenant_id = g.tenant_id
       AND u.user_id = g.user_id
      WHERE g.tenant_id = $1
        AND g.user_id = $2
      LIMIT 1
      `,
      [tenantId, authUserId]
    );

    if (!guardianQ.rows.length) {
      return res.status(404).json({ error: "Guardian not found" });
    }
    const guardian = guardianQ.rows[0];

    // ✅ Children linked to this guardian
    const childrenQ = await c.query(
      `
      SELECT
        s.student_id,
        s.user_id,
        s.student_no,
        s.year_level,
        s.active,
        COALESCE(u.full_name, '') AS full_name,
        COALESCE(u.first_name, '') AS first_name,
        COALESCE(u.last_name, '') AS last_name,
        COALESCE(u.email, '') AS email,
        COALESCE(u.avatar_url, '') AS avatar_url
      FROM student_guardians sg
      JOIN students s
        ON s.tenant_id = sg.tenant_id
       AND s.student_id = sg.student_id
      JOIN users u
        ON u.tenant_id = s.tenant_id
       AND u.user_id = s.user_id
      WHERE sg.tenant_id = $1
        AND sg.guardian_id = $2
      ORDER BY u.full_name ASC
      `,
      [tenantId, guardian.guardian_id]
    );

    const children = childrenQ.rows.map((r) => ({ ...r, classes: [] }));

    // ✅ Classes (sections) for each child, using ACTIVE enrollments (same source of truth as timetable)
    for (const child of children) {
      const classesQ = await c.query(
        `
        SELECT
          e.section_id,
          e.enrollment_id,
          e.status AS enrollment_status,

          sec.code AS section_code,
          sec.academic_year,
          sec.is_archived,
          sec.teacher_user_id,

          cls.class_id,
          cls.name AS class_name,
          cls.year_level AS class_year_level,

          subj.subject_id,
          subj.name AS subject_name,

          COALESCE(tu.full_name, '') AS teacher_name
        FROM enrollments e
        JOIN sections sec
          ON sec.tenant_id = e.tenant_id
         AND sec.section_id = e.section_id
        JOIN classes cls
          ON cls.tenant_id = sec.tenant_id
         AND cls.class_id = sec.class_id
        LEFT JOIN subjects subj
          ON subj.tenant_id = cls.tenant_id
         AND subj.subject_id = cls.subject_id
        LEFT JOIN users tu
          ON tu.tenant_id = sec.tenant_id
         AND tu.user_id = sec.teacher_user_id
        WHERE e.tenant_id = $1
          AND e.student_id = $2
          AND COALESCE(UPPER(e.status), 'ACTIVE') = 'ACTIVE'
          AND COALESCE(sec.is_archived, false) = false
        ORDER BY
          subj.name NULLS LAST,
          cls.name ASC,
          sec.code ASC
        `,
        [tenantId, child.student_id]
      );

      child.classes = classesQ.rows.map((r) => ({
        section_id: r.section_id,
        section_code: r.section_code,
        academic_year: r.academic_year,
        class_id: r.class_id,
        class_name: r.class_name,
        year_level: r.class_year_level ?? child.year_level ?? null,
        subject_id: r.subject_id,
        subject_name: r.subject_name,
        teacher_user_id: r.teacher_user_id,
        teacher_name: r.teacher_name,
      }));
    }


    // ✅ Attendance summary (for dashboard homepage charts)
    // We compute counts for each child once, then attach: child.attendance = { present, absent, late, other, total }
    try {
      const studentIds = (children || [])
        .map((ch) => ch.student_id)
        .filter(Boolean);

      if (studentIds.length) {
        const attAgg = await c.query(
          `
            SELECT
              a.student_id,
              SUM(CASE WHEN UPPER(a.status) = 'PRESENT' THEN 1 ELSE 0 END)::int AS present,
              SUM(CASE WHEN UPPER(a.status) = 'ABSENT'  THEN 1 ELSE 0 END)::int AS absent,
              SUM(CASE WHEN UPPER(a.status) = 'LATE'    THEN 1 ELSE 0 END)::int AS late,
              SUM(CASE WHEN UPPER(a.status) NOT IN ('PRESENT','ABSENT','LATE') THEN 1 ELSE 0 END)::int AS other,
              COUNT(*)::int AS total
            FROM attendance a
            WHERE a.tenant_id = $1::uuid
              AND a.student_id = ANY($2::uuid[])
            GROUP BY a.student_id
          `,
          [tenantId, studentIds]
        );

        const byStudent = new Map();
        for (const r of attAgg.rows || []) {
          byStudent.set(r.student_id, {
            present: Number(r.present || 0),
            absent: Number(r.absent || 0),
            late: Number(r.late || 0),
            other: Number(r.other || 0),
            total: Number(r.total || 0),
          });
        }

        for (const ch of children) {
          ch.attendance = byStudent.get(ch.student_id) || {
            present: 0,
            absent: 0,
            late: 0,
            other: 0,
            total: 0,
          };
        }
      }
    } catch (e) {
      // Safe: attendance is optional for dashboard; never break the whole page
      glog(req, "attendance_summary_error", e?.message || e);
    }

    return res.json({ rid, guardian, children });
  } catch (err) {
    console.error("guardian dashboard error:", err);
    return res.status(500).json({ error: "Internal Server Error" });
  } finally {
    try {
      c?.release?.();
    } catch (e) {}
  }
});

/* =========================================================
   GET /guardian/calendar?month=YYYY-MM
   NOTE: school_calendar_events.tenant_id is TEXT in your schema.
   We still pass tenantId as string and DO NOT cast tenant_id to uuid.
   ========================================================= */
router.get("/calendar", async (req, res) => {
  req._rid = makeRid();
  const c = req.db;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(c, tenantId);

    const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);

    const month = String(req.query.month || "").trim();
    const parsed = parseMonthParam(month);
    if (!parsed) return res.status(400).json({ error: "month must be YYYY-MM" });

    const { year, month: monthNum } = parsed;

    const monthStart = `${year}-${pad2(monthNum)}-01`;
    const nextMonthStartDate = new Date(Date.UTC(year, monthNum - 1 + 1, 1));
    const nextMonthStart = `${nextMonthStartDate.getUTCFullYear()}-${pad2(
      nextMonthStartDate.getUTCMonth() + 1
    )}-01`;

    glog(req, "calendar bounds", { monthStart, nextMonthStart });

    // Children (ids + year_levels)
    const childRows = await c.query(
      `
        SELECT s.student_id, s.year_level, u.full_name AS student_name
        FROM student_guardians sg
        JOIN students s ON s.student_id = sg.student_id AND s.tenant_id = sg.tenant_id
        JOIN users u ON u.user_id = s.user_id AND u.tenant_id = s.tenant_id
        WHERE sg.tenant_id = $1
          AND sg.guardian_id = $2
      `,
      [tenantId, guardianId]
    );

    const studentIds = childRows.rows.map((r) => r.student_id).filter(Boolean);
    const yearLevels = Array.from(
      new Set(childRows.rows.map((r) => String(r.year_level || "")).filter(Boolean))
    );

    // Events (ALL_SCHOOL + GUARDIANS_BY_YEAR_LEVEL)
    const eventsResult = await c.query(
      `
        SELECT
          e.event_id,
          e.title,
          e.description,
          e.location,
          e.start_at,
          e.end_at,
          e.audience_type
        FROM school_calendar_events e
        LEFT JOIN school_calendar_event_year_levels yl
          ON yl.event_id = e.event_id
         AND yl.tenant_id = e.tenant_id
        WHERE e.tenant_id = $1
          AND (
            e.audience_type = 'ALL_SCHOOL'
            OR (
              e.audience_type IN ('GUARDIANS_BY_YEAR','GUARDIANS_BY_YEAR_LEVEL')
              AND yl.year_level = ANY($2::text[])
            )
          )
          AND e.start_at >= $3::date::timestamp
          AND e.start_at <  $4::date::timestamp
        GROUP BY e.event_id
        ORDER BY e.start_at ASC
      `,
      [
        String(tenantId),
        yearLevels.length ? yearLevels : ["__none__"],
        monthStart,
        nextMonthStart,
      ]
    );

    // Tasks due in month for all children
    let tasksResult = { rows: [] };
    if (studentIds.length) {
      tasksResult = await c.query(
        `
          SELECT
            t.task_id,
            t.title,
            t.type,
            t.due_at,
            s.student_id,
            u.full_name AS student_name,
            c.name AS class_name,
            sec.code AS section_code
          FROM tasks t
          JOIN sections sec
            ON sec.section_id = t.section_id
           AND sec.tenant_id = t.tenant_id
          JOIN classes c
            ON c.class_id = sec.class_id
           AND c.tenant_id = sec.tenant_id
          JOIN enrollments e
            ON e.section_id = sec.section_id
           AND e.tenant_id = sec.tenant_id
           AND COALESCE(UPPER(e.status), 'ACTIVE') = 'ACTIVE'
          JOIN students s
            ON s.student_id = e.student_id
           AND s.tenant_id = e.tenant_id
          JOIN users u
            ON u.user_id = s.user_id
           AND u.tenant_id = s.tenant_id
          JOIN student_guardians sg
            ON sg.student_id = s.student_id
           AND sg.tenant_id = s.tenant_id
          WHERE sg.tenant_id = $1
            AND sg.guardian_id = $2
            AND t.due_at IS NOT NULL
            AND t.due_at >= $3::date::timestamp
            AND t.due_at <  $4::date::timestamp
          ORDER BY t.due_at ASC
        `,
        [tenantId, guardianId, monthStart, nextMonthStart]
      );
    }

    // Bucket by day key YYYY-MM-DD
    const days = {};
    const addBucket = (key) => {
      if (!days[key]) days[key] = { events: [], tasks: [] };
      return days[key];
    };

    for (const e of eventsResult.rows) {
      const key = e.start_at ? new Date(e.start_at).toISOString().slice(0, 10) : null;
      if (!key) continue;
      addBucket(key).events.push(e);
    }

    for (const t of tasksResult.rows) {
      const key = t.due_at ? new Date(t.due_at).toISOString().slice(0, 10) : null;
      if (!key) continue;
      addBucket(key).tasks.push(t);
    }

    return res.json({ month: `${year}-${pad2(monthNum)}`, days });
  } catch (err) {
    console.error("❌ Guardian calendar error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "server_error" });
  }
});

/* =========================================================
   GET /guardian/timetable?student_id=<uuid optional>
   ========================================================= */

router.get("/timetable", async (req, res) => {
  req._rid = makeRid();
  const c = req.db;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(c, tenantId);

    const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);

    const requestedStudentId = String(req.query.student_id || "").trim();
    let studentId = requestedStudentId || null;

    // pick first linked if none requested
    const linked = await c.query(
      `
        SELECT s.student_id
        FROM student_guardians sg
        JOIN students s ON s.student_id = sg.student_id AND s.tenant_id = sg.tenant_id
        WHERE sg.tenant_id = $1
          AND sg.guardian_id = $2
        ORDER BY s.student_id ASC
      `,
      [tenantId, guardianId]
    );

    const linkedIds = linked.rows.map((r) => r.student_id).filter(Boolean);

    if (!studentId) studentId = linkedIds[0] || null;
    if (!studentId) return res.json({ items: [] });

    // ✅ Ownership check (guardian must own student)
    const owns = await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
    if (!owns) {
      return res.status(403).json({ error: "Not authorized to view this student." });
    }

    // ✅ Return ManageBac-style grid rows:
    //    day_of_week (1-5) + block_number (1..N) + class/subject/teacher info
    const result = await c.query(
      `
        WITH student_sections AS (
          SELECT
            sec.section_id,
            sec.code AS section_code,
            c.name AS class_name,
            c.year_level,
            subj.name AS subject_name,
            subj.code AS subject_code,
            tu.full_name AS teacher_name,
            tu.email AS teacher_email
          FROM enrollments e
          JOIN sections sec
            ON sec.section_id = e.section_id
           AND sec.tenant_id  = e.tenant_id
           AND sec.is_archived = false
          JOIN classes c
            ON c.class_id  = sec.class_id
           AND c.tenant_id = sec.tenant_id
          LEFT JOIN subjects subj
            ON subj.subject_id = c.subject_id
           AND subj.tenant_id  = c.tenant_id
          LEFT JOIN users tu
            ON tu.user_id   = sec.teacher_user_id
           AND tu.tenant_id = sec.tenant_id
          WHERE e.tenant_id = $1::uuid
            AND e.student_id = $2::uuid
            AND COALESCE(UPPER(e.status), 'ACTIVE') = 'ACTIVE'
        ),
        blocks AS (
          -- If section_timetables is used:
          SELECT
            st.section_id,
            st.day_of_week,
            st.block_number
          FROM section_timetables st
          JOIN student_sections ss
            ON ss.section_id = st.section_id
          WHERE st.tenant_id = $1::uuid

          UNION

          -- Legacy slots are a fallback; canonical timetable rows take precedence.
          SELECT
            sts.section_id,
            sts.weekday AS day_of_week,
            pt.display_order AS block_number
          FROM section_timetable_slots sts
          JOIN school_period_templates pt
            ON pt.tenant_id = sts.tenant_id AND pt.period_template_id = sts.period_template_id
          JOIN student_sections ss
            ON ss.section_id = sts.section_id
          WHERE sts.tenant_id = $1::uuid
            AND NOT EXISTS (SELECT 1 FROM section_timetables canonical WHERE canonical.tenant_id=sts.tenant_id AND canonical.section_id=sts.section_id)
        )
        SELECT
          b.day_of_week,
          b.block_number,
          ss.section_id,
          ss.section_code,
          ss.class_name,
          ss.year_level,
          ss.subject_name,
          ss.subject_code,
          ss.teacher_name,
          ss.teacher_email
        FROM blocks b
        JOIN student_sections ss
          ON ss.section_id = b.section_id
        WHERE b.day_of_week IS NOT NULL
          AND b.block_number IS NOT NULL
        ORDER BY b.day_of_week, b.block_number, ss.section_code
      `,
      [tenantId, studentId]
    );

    return res.json({ items: result.rows });
  } catch (err) {
    console.error("❌ Guardian timetable error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "server_error" });
  }
});

router.get("/units/:unitId/standards", async (req, res) => {
  req._rid = makeRid();
  const c = req.db;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(c, tenantId);

    const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);

    const unitId = String(req.params.unitId || "").trim();
    const studentId = String(req.query.student_id || "").trim();

    if (!unitId) return res.status(400).json({ error: "unit_id is required" });
    if (!studentId) return res.status(400).json({ error: "student_id is required" });

    const ok = await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
    if (!ok) return res.status(403).json({ error: "not_allowed" });

    const unitRes = await c.query(
      `
        SELECT unit_id, section_id
        FROM units
        WHERE tenant_id = $1::uuid
          AND unit_id = $2::uuid
        LIMIT 1
      `,
      [tenantId, unitId]
    );

    const unit = unitRes.rows?.[0] || null;
    if (!unit) return res.json({ standards: [] });

    const enrolled = await assertStudentEnrolledInSection(
      c,
      tenantId,
      studentId,
      unit.section_id
    );
    if (!enrolled) return res.status(403).json({ error: "not_allowed" });

    const rows = await c.query(
      `
        SELECT
          st.code AS standard_code,
          st.title AS standard_title,
          st.description AS standard_description,
          sr.code AS strand_code,
          sr.title AS strand_title,
          sr.description AS strand_description
        FROM unit_standards us
        LEFT JOIN standards st
          ON st.standard_id = us.standard_id
         AND st.tenant_id = us.tenant_id
        LEFT JOIN strands sr
          ON sr.strand_id = us.strand_id
         AND sr.tenant_id = us.tenant_id
        WHERE us.tenant_id = $1::uuid
          AND us.unit_id = $2::uuid
        ORDER BY st.code ASC NULLS LAST, sr.code ASC NULLS LAST
      `,
      [tenantId, unitId]
    );

    return res.json({ standards: rows.rows || [] });
  } catch (err) {
    console.error("❌ Guardian unit standards error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "server_error" });
  }
});

/* =========================================================
   GET /guardian/tasks/:taskId?student_id=<uuid>
   Read-only: task + submission history + grade/feedback
   ========================================================= */
router.get("/tasks/:taskId", async (req, res) => {
  req._rid = makeRid();
  const c = req.db;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(c, tenantId);

    const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);

    const studentId = String(req.query.student_id || "").trim();
    const taskId = String(req.params.taskId || "").trim();

    if (!studentId) return res.status(400).json({ error: "student_id is required" });
if (!taskId) return res.status(400).json({ error: "task_id is required" });

// ✅ Guard against bad params like "[object Object]" which will crash UUID casts
if (!isUuid(studentId)) {
  return res.status(400).json({ error: "invalid_student_id", student_id: studentId });
}
if (!isUuid(taskId)) {
  return res.status(400).json({ error: "invalid_task_id", task_id: taskId });
}

const ok = await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
    if (!ok) return res.status(403).json({ error: "not_allowed" });

    const taskRes = await c.query(
      `
        WITH enrolled AS (
          SELECT DISTINCT e.section_id
          FROM enrollments e
          WHERE e.tenant_id = $1::uuid
            AND e.student_id = $2::uuid
            AND COALESCE(UPPER(e.status), 'ACTIVE') = 'ACTIVE'
        )
        SELECT
          t.task_id,
          t.title,
          t.type,
          t.description,
          t.due_at,
          t.weight,
          t.allow_dropbox_submission,
          t.section_id,
          t.unit_id,

          sec.code AS section_code,
          c.name AS class_name,
          subj.name AS subject_name,

          u.title AS unit_title
        FROM tasks t
        JOIN enrolled en ON en.section_id = t.section_id
        JOIN sections sec ON sec.section_id = t.section_id AND sec.tenant_id = t.tenant_id
        JOIN classes c ON c.class_id = sec.class_id AND c.tenant_id = sec.tenant_id
        LEFT JOIN subjects subj ON subj.subject_id = c.subject_id AND subj.tenant_id = c.tenant_id
        LEFT JOIN units u
          ON u.unit_id = t.unit_id
         AND u.tenant_id = t.tenant_id
        WHERE t.tenant_id = $1::uuid
          AND t.task_id   = $3::uuid
        LIMIT 1
      `,
      [tenantId, studentId, taskId]
    );

    const task = taskRes.rows?.[0] || null;
    if (!task) return res.status(404).json({ error: "task_not_found" });

    // Submission history (your table: task_submissions)
    const subsRes = await c.query(
      `
        SELECT
          submission_id,
          task_id,
          student_id,
          file_key,
          file_name,
          file_size,
          content_type,
          created_at,
          is_locked
        FROM task_submissions
        WHERE tenant_id = $1::uuid
          AND student_id = $2::uuid
          AND task_id = $3::uuid
        ORDER BY created_at DESC
      `,
      [tenantId, studentId, taskId]
    );

    const files = [];
    for (const s of subsRes.rows || []) {
      let preview_url = null;
      let download_url = null;

      if (s?.file_key) {
        preview_url = await signSubmissionFileUrl({
          key: s.file_key,
          fileName: s.file_name,
          contentType: s.content_type,
          disposition: "inline",
        });

        download_url = await signSubmissionFileUrl({
          key: s.file_key,
          fileName: s.file_name,
          contentType: s.content_type,
          disposition: "attachment",
        });
      }

      files.push({
        submission_id: s.submission_id,
        file_name: s.file_name,
        file_size: s.file_size,
        content_type: s.content_type,
        created_at: s.created_at,
        submitted_at: s.created_at,
        is_locked: !!s.is_locked,
        preview_url,
        download_url,
      });
    }

    const latest_submitted_at = files.length
      ? files[0]?.submitted_at || files[0]?.created_at || null
      : null;

    // Grade (includes feedback)
    const gradeRes = await c.query(
      `
        SELECT
          grade_id,
          score_raw,
          score_scaled,
          feedback,
          graded_at
        FROM grades
        WHERE tenant_id = $1::uuid
          AND student_id = $2::uuid
          AND task_id = $3::uuid
        ORDER BY graded_at DESC NULLS LAST
        LIMIT 1
      `,
      [tenantId, studentId, taskId]
    );

    const grade = gradeRes.rows?.[0] || null;

    return res.json({
      task,
      files,
      latest_submitted_at,
      grade,
    });
  } catch (err) {
    console.error("❌ Guardian task read error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "server_error" });
  }
});


/* =========================================================
   ✅ CLASS WORKSPACE (Guardian Read-only)
   Mirrors student.js endpoints, but enforces:
   - guardian owns student
   - student enrolled in section
   ========================================================= */

async function assertGuardianAccessToSection(db, tenantId, guardianId, studentId, sectionId) {
  const owns = await assertGuardianOwnsStudent(db, tenantId, guardianId, studentId);
  if (!owns) return false;
  const enrolled = await assertStudentEnrolledInSection(db, tenantId, studentId, sectionId);
  if (!enrolled) return false;
  return true;
}

async function getLatestUnitPlanDoc(db, tenantId, unitId) {
  // Prefer DB record (unit_plan_documents) if present; otherwise fall back to conventional S3 key.
  const r = await db.query(
    `
      SELECT s3_key, content_type, byte_size, etag, created_at, updated_at
      FROM unit_plan_documents
      WHERE tenant_id = $1::uuid
        AND unit_id   = $2::uuid
      ORDER BY COALESCE(updated_at, created_at) DESC NULLS LAST
      LIMIT 1
    `,
    [tenantId, unitId]
  );

  if (r.rowCount) {
    const row = r.rows[0];
    return {
      key: row.s3_key,
      contentType: row.content_type || "application/pdf",
      byteSize: row.byte_size || null,
      etag: row.etag || null,
      updatedAt: row.updated_at || row.created_at || null,
    };
  }

  // Conventional fallback (matches teacher unit plan generation behavior)
  return {
    key: `unit-plans/${tenantId}/${unitId}/latest.pdf`,
    contentType: "application/pdf",
    byteSize: null,
    etag: null,
    updatedAt: null,
  };
}

async function streamS3ToResponse(
  res,
  { s3, bucket, key, fileName, contentType, download }
) {
  if (!s3) {
    return res.status(500).json({ error: "s3_client_missing" });
  }
  const safeName = sanitizeFilename(fileName || "unit-plan.pdf");
  const cd = download
    ? `attachment; filename="${safeName}"`
    : `inline; filename="${safeName}"`;

  const obj = await s3.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: contentType || "application/pdf",
      ResponseContentDisposition: cd,
    })
  );

  res.setHeader("Content-Type", contentType || "application/pdf");
  res.setHeader("Content-Disposition", cd);
  if (obj?.ContentLength) res.setHeader("Content-Length", String(obj.ContentLength));
  if (obj?.ETag) res.setHeader("ETag", obj.ETag);

  // AWS SDK v3 returns a stream in Body
  if (!obj?.Body || typeof obj.Body.pipe !== "function") {
    return res.status(500).json({ error: "s3_body_missing" });
  }

  obj.Body.on("error", (e) => {
    console.error("❌ Guardian S3 stream error:", e);
    try {
      res.status(500).end();
    } catch (_) {}
  });

  return obj.Body.pipe(res);
}

/**
 * GET /guardian/classes/:sectionId/units?student_id=<uuid>
 */
router.get("/classes/:sectionId/units", async (req, res) => {
  req._rid = makeRid();
  const db = req.db;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(db, tenantId);

    const guardianId = await getGuardianIdOrThrow(db, tenantId, userId);

    const sectionId = String(req.params.sectionId || "").trim();
    const studentId = String(req.query.student_id || "").trim();

    if (!sectionId) return res.status(400).json({ error: "section_id is required" });
    if (!studentId) return res.status(400).json({ error: "student_id is required" });

    const ok = await assertGuardianAccessToSection(db, tenantId, guardianId, studentId, sectionId);
    if (!ok) return res.status(403).json({ error: "not_allowed" });

    const r = await db.query(
      `
        SELECT
          u.unit_id,
          u.section_id,
          u.title,
          u.overview,
          u.global_context,
          u.statement_of_inquiry,
          u.start_date,
          u.end_date,
          u.term_number,
          u.academic_year,
          u.created_at,
          u.updated_at
        FROM units u
        WHERE u.tenant_id = $1::uuid
          AND u.section_id = $2::uuid
        ORDER BY u.start_date DESC NULLS LAST, COALESCE(u.updated_at, u.created_at) DESC
      `,
      [tenantId, sectionId]
    );

    return res.json({ units: r.rows || [] });
  } catch (err) {
    console.error("❌ Guardian class units error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "server_error" });
  }
});

/**
 * GET /guardian/classes/:sectionId/tasks?student_id=<uuid>
 */
router.get("/classes/:sectionId/tasks", async (req, res) => {
  req._rid = makeRid();
  const db = req.db;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(db, tenantId);

    const guardianId = await getGuardianIdOrThrow(db, tenantId, userId);

    const sectionId = String(req.params.sectionId || "").trim();
    const studentId = String(req.query.student_id || "").trim();

    if (!sectionId) return res.status(400).json({ error: "section_id is required" });
    if (!studentId) return res.status(400).json({ error: "student_id is required" });

    const ok = await assertGuardianAccessToSection(db, tenantId, guardianId, studentId, sectionId);
    if (!ok) return res.status(403).json({ error: "not_allowed" });

    const r = await db.query(
      `
        WITH subs AS (
          SELECT
            ts.task_id,
            COUNT(*) AS submission_count,
            MAX(ts.created_at) AS latest_submitted_at
          FROM task_submissions ts
          WHERE ts.tenant_id = $1::uuid
            AND ts.student_id = $2::uuid
          GROUP BY ts.task_id
        )
        SELECT
          t.task_id,
          t.section_id,
          t.unit_id,
          t.title,
          t.type,
          t.description,
          t.due_at,
          t.weight,
          t.allow_dropbox_submission,
          u.title AS unit_title,

          g.grade_id,
          g.score_raw,
          g.score_scaled,
          g.feedback,
          g.graded_at,

          COALESCE(s.submission_count, 0)::int AS submission_count,
          s.latest_submitted_at
        FROM tasks t
        LEFT JOIN units u
          ON u.unit_id = t.unit_id
         AND u.tenant_id = t.tenant_id
        LEFT JOIN grades g
          ON g.task_id = t.task_id
         AND g.tenant_id = t.tenant_id
         AND g.student_id = $2::uuid
        LEFT JOIN subs s
          ON s.task_id = t.task_id
        WHERE t.tenant_id = $1::uuid
          AND t.section_id = $3::uuid
        ORDER BY t.due_at ASC NULLS LAST, t.created_at DESC
      `,
      [tenantId, studentId, sectionId]
    );

    return res.json({ tasks: r.rows || [] });
  } catch (err) {
    console.error("❌ Guardian class tasks error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "server_error" });
  }
});

/**
 * GET /guardian/classes/:sectionId/unit-plan?student_id=<uuid>
 * Returns list of units with unit plan pdf availability + proxy endpoints.
 */
router.get("/classes/:sectionId/unit-plan", async (req, res) => {
  req._rid = makeRid();
  const db = req.db;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(db, tenantId);

    const guardianId = await getGuardianIdOrThrow(db, tenantId, userId);

    const sectionId = String(req.params.sectionId || "").trim();
    const studentId = String(req.query.student_id || "").trim();

    if (!sectionId) return res.status(400).json({ error: "section_id is required" });
    if (!studentId) return res.status(400).json({ error: "student_id is required" });

    const ok = await assertGuardianAccessToSection(db, tenantId, guardianId, studentId, sectionId);
    if (!ok) return res.status(403).json({ error: "not_allowed" });

    const unitsRes = await db.query(
      `
        SELECT unit_id, title, start_date, end_date, academic_year, term_number
        FROM units
        WHERE tenant_id = $1::uuid
          AND section_id = $2::uuid
        ORDER BY start_date DESC NULLS LAST, created_at DESC
      `,
      [tenantId, sectionId]
    );

    const units = [];
    for (const u of unitsRes.rows || []) {
      const doc = await getLatestUnitPlanDoc(db, tenantId, u.unit_id);

      let signed_url = null;
      if (doc?.key) {
        // IMPORTANT: Unit plan PDFs live in UNIT_PLAN_BUCKET (not the submissions bucket)
        signed_url = await signUnitPlanPdfUrl({
          key: doc.key,
          fileName: `${u.title || "Unit Plan"}.pdf`,
          disposition: "inline",
        });
      }

      units.push({
        unit_id: u.unit_id,
        title: u.title,
        start_date: u.start_date,
        end_date: u.end_date,
        academic_year: u.academic_year,
        term_number: u.term_number,
        pdf: {
          url: signed_url,
          proxy_url: `/guardian/units/${u.unit_id}/unit-plan/pdf?student_id=${encodeURIComponent(
            studentId
          )}&stream=1`,
          download_proxy_url: `/guardian/units/${u.unit_id}/unit-plan/pdf?student_id=${encodeURIComponent(
            studentId
          )}&download=1&stream=1`,
          key: doc?.key || null,
          updated_at: doc?.updatedAt || null,
        },
      });
    }

    return res.json({ section_id: sectionId, units });
  } catch (err) {
    console.error("❌ Guardian class unit-plan error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "server_error" });
  }
});

/**
 * GET /guardian/units/:unitId/unit-plan/pdf?student_id=<uuid>&stream=1|json=1|download=1
 */

async function guardianUnitPlanPdfHandler(req, res) {
  req._rid = makeRid();
  const db = req.db;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(db, tenantId);

    const guardianId = await getGuardianIdOrThrow(db, tenantId, userId);

    const unitId = String(req.params.unitId || "").trim();
    const studentId = String(req.query.student_id || "").trim();
    const wantJson = String(req.query.json || "").trim() === "1";
    const stream = String(req.query.stream || "").trim() === "1";
    const download = String(req.query.download || "").trim() === "1";

    if (!unitId) return res.status(400).json({ error: "unit_id is required" });
    if (!studentId) return res.status(400).json({ error: "student_id is required" });

    const okOwn = await assertGuardianOwnsStudent(db, tenantId, guardianId, studentId);
    if (!okOwn) return res.status(403).json({ error: "not_allowed" });

    const unitRes = await db.query(
      `
        SELECT unit_id, section_id, title
        FROM units
        WHERE tenant_id = $1::uuid
          AND unit_id   = $2::uuid
        LIMIT 1
      `,
      [tenantId, unitId]
    );

    const unit = unitRes.rows?.[0] || null;
    if (!unit) return res.status(404).json({ error: "unit_not_found" });

    const enrolled = await assertStudentEnrolledInSection(db, tenantId, studentId, unit.section_id);
    if (!enrolled) return res.status(403).json({ error: "not_allowed" });

    const doc = await getLatestUnitPlanDoc(db, tenantId, unitId);

    // IMPORTANT: Unit plan PDFs live in UNIT_PLAN_BUCKET.
    const bucket = getUnitPlanBucket();
    if (!bucket) {
      glog(req, "unit-plan.pdf missing bucket", {
        hint:
          "Set UNIT_PDF_BUCKET/UNIT_PDF_REGION (schooladmin), or AWS_AVATAR_BUCKET/AWS_AVATAR_REGION (preferred), or UNIT_PLAN_BUCKET/UNIT_PLAN_REGION on the backend.",
        env_present: {
          UNIT_PLAN_BUCKET: Boolean(process.env.UNIT_PLAN_BUCKET),
          UNIT_PLAN_REGION: Boolean(process.env.UNIT_PLAN_REGION),
          UNIT_PDF_BUCKET: Boolean(process.env.UNIT_PDF_BUCKET),
          UNIT_PDF_REGION: Boolean(process.env.UNIT_PDF_REGION),
          AWS_AVATAR_BUCKET: Boolean(process.env.AWS_AVATAR_BUCKET),
          AWS_AVATAR_REGION: Boolean(process.env.AWS_AVATAR_REGION),
          AWS_S3_BUCKET: Boolean(process.env.AWS_S3_BUCKET),
          AWS_REGION: Boolean(process.env.AWS_REGION),
        },
      });
      return res.status(500).json({ error: "unit_plan_bucket_missing" });
    }
    if (!doc?.key) {
      glog(req, "unit-plan.pdf missing key", { unitId, doc });
      return res.status(404).json({ error: "unit_plan_pdf_not_found" });
    }

    if (wantJson && !stream) {
      const url = await signUnitPlanPdfUrl({
        key: doc.key,
        fileName: `${unit.title || "Unit Plan"}.pdf`,
        disposition: download ? "attachment" : "inline",
      });

      return res.json({
        unit_id: unitId,
        url,
        proxy_url: `/guardian/units/${unitId}/unit-plan/pdf?student_id=${encodeURIComponent(
          studentId
        )}&stream=1`,
      });
    }

    // Stream bytes (avoids S3 CORS issues)
    if (stream) {
      return streamS3ToResponse(res, {
        s3: getS3UnitPlans(),
        bucket,
        key: doc.key,
        fileName: `${unit.title || "Unit Plan"}.pdf`,
        contentType: doc.contentType || "application/pdf",
        download,
      });
    }

    // Default: signed URL JSON
    const url = await signUnitPlanPdfUrl({
      key: doc.key,
      fileName: `${unit.title || "Unit Plan"}.pdf`,
      disposition: download ? "attachment" : "inline",
    });

    return res.json({ unit_id: unitId, url });
  } catch (err) {
    console.error("❌ Guardian unit-plan pdf error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "server_error" });
  }
}

router.get("/units/:unitId/unit-plan/pdf", guardianUnitPlanPdfHandler);
// ✅ Backward-compat alias (some frontends call /guardian/units/:unitId/pdf)
router.get("/units/:unitId/pdf", guardianUnitPlanPdfHandler);

/**
 * (Optional) One-call endpoint some UIs use:
 * GET /guardian/classes/:sectionId/workspace?student_id=<uuid>
 * Also mounted as /guardian/classes/:sectionId/class-workspace for compatibility.
 */
async function handleGuardianClassWorkspace(req, res) {
  req._rid = req._rid || makeRid();
  const db = req.db;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(db, tenantId);

    const guardianId = await getGuardianIdOrThrow(db, tenantId, userId);

    const sectionId = String(req.params.sectionId || "").trim();
    const studentId = String(req.query.student_id || "").trim();

    if (!sectionId) return res.status(400).json({ error: "section_id is required" });
    if (!studentId) return res.status(400).json({ error: "student_id is required" });

    const ok = await assertGuardianAccessToSection(db, tenantId, guardianId, studentId, sectionId);
    if (!ok) return res.status(403).json({ error: "not_allowed" });

    const sectionRes = await db.query(
      `
        SELECT
          sec.section_id,
          sec.code AS section_code,
          c.name AS class_name,
          subj.name AS subject_name,
          teacher.full_name AS teacher_name
        FROM sections sec
        JOIN classes c
          ON c.class_id = sec.class_id
         AND c.tenant_id = sec.tenant_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
         AND subj.tenant_id = c.tenant_id
        LEFT JOIN users teacher
          ON teacher.user_id = sec.teacher_user_id
         AND teacher.tenant_id = sec.tenant_id
        WHERE sec.tenant_id = $1::uuid
          AND sec.section_id = $2::uuid
        LIMIT 1
      `,
      [tenantId, sectionId]
    );

    const section = sectionRes.rows?.[0] || null;

    // Reuse the other endpoints' queries
    const [unitsRes, tasksRes, unitPlanRes] = await Promise.all([
      db.query(
        `
          SELECT
            u.unit_id,
            u.section_id,
            u.title,
            u.overview,
            u.start_date,
            u.end_date,
            u.term_number,
            u.academic_year
          FROM units u
          WHERE u.tenant_id = $1::uuid
            AND u.section_id = $2::uuid
          ORDER BY u.start_date DESC NULLS LAST, u.created_at DESC
        `,
        [tenantId, sectionId]
      ),
      db.query(
        `
          WITH subs AS (
            SELECT
              ts.task_id,
              COUNT(*) AS submission_count,
              MAX(ts.created_at) AS latest_submitted_at
            FROM task_submissions ts
            WHERE ts.tenant_id = $1::uuid
              AND ts.student_id = $2::uuid
            GROUP BY ts.task_id
          )
          SELECT
            t.task_id,
            t.section_id,
            t.unit_id,
            t.title,
            t.type,
            t.due_at,
            t.weight,
            t.allow_dropbox_submission,
            u.title AS unit_title,
            g.grade_id,
            g.score_raw,
            g.score_scaled,
            g.feedback,
            g.graded_at,
            COALESCE(s.submission_count, 0)::int AS submission_count,
            s.latest_submitted_at
          FROM tasks t
          LEFT JOIN units u
            ON u.unit_id = t.unit_id
           AND u.tenant_id = t.tenant_id
          LEFT JOIN grades g
            ON g.task_id = t.task_id
           AND g.tenant_id = t.tenant_id
           AND g.student_id = $2::uuid
          LEFT JOIN subs s
            ON s.task_id = t.task_id
          WHERE t.tenant_id = $1::uuid
            AND t.section_id = $3::uuid
          ORDER BY t.due_at ASC NULLS LAST, t.created_at DESC
        `,
        [tenantId, studentId, sectionId]
      ),
      (async () => {
        const units = [];
        const urows = await db.query(
          `
            SELECT unit_id, title, start_date, end_date, academic_year, term_number
            FROM units
            WHERE tenant_id = $1::uuid
              AND section_id = $2::uuid
            ORDER BY start_date DESC NULLS LAST, created_at DESC
          `,
          [tenantId, sectionId]
        );

        for (const u of urows.rows || []) {
          const doc = await getLatestUnitPlanDoc(db, tenantId, u.unit_id);

          let url = null;
          if (doc?.key) {
            // IMPORTANT: Unit plan PDFs live in UNIT_PLAN_BUCKET (not the submissions bucket)
            url = await signUnitPlanPdfUrl({
              key: doc.key,
              fileName: `${u.title || "Unit Plan"}.pdf`,
              disposition: "inline",
            });
          }

units.push({
            unit_id: u.unit_id,
            title: u.title,
            start_date: u.start_date,
            end_date: u.end_date,
            academic_year: u.academic_year,
            term_number: u.term_number,
            pdf: {
              url,
              proxy_url: `/guardian/units/${u.unit_id}/unit-plan/pdf?student_id=${encodeURIComponent(
                studentId
              )}&stream=1`,
            },
          });
        }

        return { units };
      })(),
    ]);

    return res.json({
      section,
      units: unitsRes.rows || [],
      tasks: tasksRes.rows || [],
      unit_plan: unitPlanRes.units || [],
      resources: [], // future expansion
    });
  } catch (err) {
    console.error("❌ Guardian class workspace error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "server_error" });
  }
}

router.get("/classes/:sectionId/workspace", handleGuardianClassWorkspace);
router.get("/classes/:sectionId/class-workspace", handleGuardianClassWorkspace);


/* =========================================================
   Student Profile (Read-only)
   GET /guardian/students/:studentId/profile
   Includes:
   - student core (name/email/avatar)
   - guardians linked to the student
   - sections/classes/subjects/teachers (active enrollments)
   ========================================================= */
router.get("/students/:studentId/profile", async (req, res) => {
  req._rid = makeRid();
  const db = req.db;
  const { studentId } = req.params;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);

    await setCurrentTenant(db, tenantId);

    const guardianId = await getGuardianIdOrThrow(db, tenantId, userId);

    const linkOk = await assertGuardianOwnsStudent(db, tenantId, guardianId, studentId);
    if (!linkOk) {
      return res.status(403).json({ error: "Not authorized to view this student." });
    }

    // 1) Student + user
    const studentRes = await db.query(
      `
        SELECT
          s.student_id,
          s.tenant_id,
          s.user_id,
          s.student_no,
          s.year_level,
          s.active,
          u.full_name,
          u.first_name,
          u.last_name,
          u.email,
          u.avatar_url
        FROM students s
        JOIN users u
          ON u.user_id   = s.user_id
         AND u.tenant_id = s.tenant_id
        WHERE s.tenant_id  = $1
          AND s.student_id = $2
      `,
      [tenantId, studentId]
    );

    if (studentRes.rowCount === 0) {
      return res.status(404).json({ error: "Student not found for this school" });
    }

    const student = studentRes.rows[0];

    // 2) Guardians (all linked)
    const guardiansPromise = db.query(
      `
        SELECT
          g.guardian_id,
          g.phone,
          g.address,
          gu.user_id,
          gu.full_name,
          gu.email,
          gu.avatar_url
        FROM student_guardians sg
        JOIN guardians g
          ON g.guardian_id = sg.guardian_id
         AND g.tenant_id   = sg.tenant_id
        JOIN users gu
          ON gu.user_id    = g.user_id
         AND gu.tenant_id  = g.tenant_id
        WHERE sg.tenant_id  = $1
          AND sg.student_id = $2
        ORDER BY gu.full_name
      `,
      [tenantId, studentId]
    );

    // 3) Enrollments (guardian can see ALL active-ish sections)
    const enrollmentsPromise = db.query(
      `
        SELECT
          e.enrollment_id,
          e.section_id,
          e.status,
          sec.code        AS section_code,
          c.name          AS class_name,
          c.year_level    AS year_level,
          subj.name       AS subject_name,
          subj.code       AS subject_code,
          tu.full_name    AS teacher_name,
          tu.email        AS teacher_email
        FROM enrollments e
        JOIN sections sec
          ON sec.section_id = e.section_id
         AND sec.tenant_id  = e.tenant_id
         AND sec.is_archived = false
        JOIN classes c
          ON c.class_id     = sec.class_id
         AND c.tenant_id    = sec.tenant_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
         AND subj.tenant_id  = c.tenant_id
        LEFT JOIN users tu
          ON tu.user_id     = sec.teacher_user_id
         AND tu.tenant_id   = sec.tenant_id
        WHERE e.tenant_id = $1
          AND e.student_id = $2
          AND COALESCE(UPPER(e.status),'ACTIVE') IN ('ACTIVE','ENROLLED')
        ORDER BY c.year_level, sec.code
      `,
      [tenantId, studentId]
    );

    // 4) Attendance (across all sections student is/was in)
    const attendancePromise = db.query(
      `
        SELECT
          a.att_id,
          a.date,
          a.status,
          a.remark,
          a.section_id,
          sec.code        AS section_code,
          c.class_id,
          c.name          AS class_name
        FROM attendance a
        JOIN sections sec
          ON sec.section_id = a.section_id
         AND sec.tenant_id  = a.tenant_id
        JOIN classes c
          ON c.class_id     = sec.class_id
         AND c.tenant_id    = sec.tenant_id
        WHERE a.tenant_id = $1
          AND a.student_id = $2
        ORDER BY a.date DESC
        LIMIT 100
      `,
      [tenantId, studentId]
    );

    // 5) Grades (guardian can view across all sections via tasks->sections)
    const gradesPromise = db.query(
      `
        SELECT
          g.grade_id,
          g.score_raw,
          g.score_scaled,
          g.graded_at,
          g.feedback,
          t.task_id,
          t.title       AS task_title,
          t.type        AS task_type,
          t.weight,
          t.due_at,
          sec.section_id,
          sec.code      AS section_code,
          c.class_id,
          c.name        AS class_name,
          subj.subject_id,
          subj.name     AS subject_name,
          subj.code     AS subject_code,
          teacher.user_id   AS teacher_user_id,
          teacher.full_name AS teacher_name,
          teacher.email     AS teacher_email
        FROM grades g
        JOIN tasks t
          ON t.task_id   = g.task_id
         AND t.tenant_id = g.tenant_id
        JOIN sections sec
          ON sec.section_id = t.section_id
         AND sec.tenant_id  = t.tenant_id
         AND sec.is_archived = false
        JOIN classes c
          ON c.class_id     = sec.class_id
         AND c.tenant_id    = sec.tenant_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
         AND subj.tenant_id  = c.tenant_id
        LEFT JOIN users teacher
          ON teacher.user_id   = sec.teacher_user_id
         AND teacher.tenant_id = sec.tenant_id
        WHERE g.tenant_id = $1
          AND g.student_id = $2
        ORDER BY g.graded_at DESC NULLS LAST
        LIMIT 100
      `,
      [tenantId, studentId]
    );

    // 6) Health profile (guardian can view only)
    const healthProfilePromise = db.query(
      `
        SELECT
          health_id,
          tenant_id,
          student_id,
          medical_conditions,
          medications,
          allergies,
          blood_group,
          genotype,
          notes,
          created_at,
          updated_at
        FROM student_health_profiles
        WHERE tenant_id  = $1
          AND student_id = $2
        ORDER BY updated_at DESC, created_at DESC
        LIMIT 1
      `,
      [tenantId, studentId]
    );

    // 7) Incidents (guardian can view)
    const incidentsPromise = db.query(
      `
        SELECT
          sir.incident_id,
          sir.tenant_id,
          sir.student_id,
          sir.title,
          sir.location,
          sir.severity,
          sir.incident_type,
          sir.incident_date,
          sir.description,
          sir.actions_taken,
          sir.follow_up,
          sir.created_at,
          u.user_id      AS recorded_by_user_id,
          u.full_name    AS recorded_by_name,
          u.email        AS recorded_by_email
        FROM student_incident_reports sir
        LEFT JOIN users u
          ON u.user_id   = sir.recorded_by_user_id
         AND u.tenant_id = sir.tenant_id
        WHERE sir.tenant_id  = $1
          AND sir.student_id = $2
        ORDER BY sir.incident_date DESC, sir.created_at DESC
        LIMIT 100
      `,
      [tenantId, studentId]
    );

    const [
      guardiansRes,
      enrollmentsRes,
      attendanceRes,
      gradesRes,
      healthProfileRes,
      incidentsRes,
    ] = await Promise.all([
      guardiansPromise,
      enrollmentsPromise,
      attendancePromise,
      gradesPromise,
      healthProfilePromise,
      incidentsPromise,
    ]);

    return res.json({
      student,
      guardians: guardiansRes.rows,
      enrollments: enrollmentsRes.rows,
      attendance: attendanceRes.rows,
      grades: gradesRes.rows,
      health_profile: healthProfileRes.rows[0] || null,
      incident_reports: incidentsRes.rows,
      health_incidents: [],
    });
  } catch (err) {
    console.error("guardian student profile error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "Failed to load student profile." });
  }
});


/* =========================================================
   ✅ GUARDIAN STUDENT TIMETABLE (alias of teacher logic, read-only)
   ========================================================= */
router.get("/students/:studentId/timetable", async (req, res) => {
  req._rid = makeRid();
  const db = req.db;
  const tenantId = getTenantId(req);
  const userId = getCurrentUserId(req);
  const { studentId } = req.params;

  try {
    await setCurrentTenant(db, tenantId);

    // ✅ guardian must be linked to student
    const guardianId = await getGuardianIdOrThrow(db, tenantId, userId);
    await assertGuardianOwnsStudent(db, tenantId, guardianId, studentId);

    // ✅ current term (optional)
    const termRes = await db.query(
      `
      SELECT academic_year, term_number
      FROM school_terms
      WHERE tenant_id = $1
        AND is_current = true
      ORDER BY start_date DESC NULLS LAST, created_at DESC NULLS LAST
      LIMIT 1
    `,
      [tenantId]
    );

    const academicYear = termRes.rows?.[0]?.academic_year || null;
    const termNumber = termRes.rows?.[0]?.term_number || null;

    // ✅ mimic /student/timetable slot shape (uses section_timetables + school_period_templates)
    const sql = `
      SELECT
        ROW_NUMBER() OVER (
          ORDER BY st.day_of_week,
                   st.block_number,
                   c.year_level,
                   c.name,
                   s.code
        )                               AS slot_id,
        st.day_of_week                  AS weekday,
        st.block_number                 AS block_number,
        $3::integer                     AS term_number,
        $4::text                        AS academic_year,
        NULL::text                      AS room,
        NULL::text                      AS notes,
        s.section_id,
        s.code                          AS section_code,
        c.class_id,
        c.name                          AS class_name,
        c.year_level,
        subj.subject_id,
        subj.name                       AS subject_name,
        pt.period_template_id,
        pt.name                         AS period_name,
        pt.start_time,
        pt.end_time
      FROM enrollments e
      JOIN sections s
        ON s.section_id = e.section_id
       AND s.tenant_id  = e.tenant_id
      JOIN classes c
        ON c.class_id = s.class_id
       AND c.tenant_id = s.tenant_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
       AND subj.tenant_id  = s.tenant_id
      JOIN section_timetables st
        ON st.section_id = s.section_id
       AND st.tenant_id  = s.tenant_id
      LEFT JOIN school_period_templates pt
        ON pt.tenant_id      = s.tenant_id
       AND pt.display_order  = st.block_number
       AND ($4::text IS NULL OR pt.academic_year = $4)
      WHERE s.tenant_id   = $1
        AND e.student_id  = $2
        AND e.status      = 'ACTIVE'
        AND s.is_archived = false
      ORDER BY
        st.day_of_week,
        st.block_number,
        c.year_level,
        c.name,
        s.code
    `;

    const result = await db.query(sql, [tenantId, studentId, termNumber, academicYear]);

    return res.json({
      tenant_id: tenantId,
      student_id: studentId,
      academic_year: academicYear,
      term_number: termNumber,
      items: result.rows,
    });
  } catch (err) {
    console.error("❌ guardian student timetable error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "Failed to load timetable" });
  }
});

router.get("/students/:studentId/attendance", async (req, res) => {
  req._rid = makeRid();
  const c = req.db;
  const { studentId } = req.params;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(c, tenantId);

    const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);

    const ok = await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
    if (!ok) return res.status(403).json({ error: "Not authorized for this student." });

    // include section code + class name for context (if present)
    const { rows } = await c.query(
      `
        SELECT
          a.att_id,
          a.date,
          a.status,
          a.remark,
          a.updated_at,
          a.entered_by,
          sec.code AS section_code,
          cls.name AS class_name
        FROM attendance a
        LEFT JOIN sections sec
          ON sec.section_id = a.section_id
         AND sec.tenant_id = a.tenant_id
        LEFT JOIN classes cls
          ON cls.class_id = sec.class_id
         AND cls.tenant_id = sec.tenant_id
        WHERE a.tenant_id = $1::uuid
          AND a.student_id = $2::uuid
        ORDER BY a.date DESC NULLS LAST, a.updated_at DESC NULLS LAST
        LIMIT 500
      `,
      [tenantId, studentId]
    );

    return res.json({ attendance: rows || [] });
  } catch (err) {
    console.error("guardian attendance error:", err);
    const status = err.statusCode || 500;
    return res
      .status(status)
      .json({ error: err.message || "Failed to load attendance." });
  }
});

/* =========================================================
   Health Profile (Read-only)
   GET /guardian/students/:studentId/health-profile
   ========================================================= */
router.get("/students/:studentId/health-profile", async (req, res) => {
  req._rid = makeRid();
  const c = req.db;
  const { studentId } = req.params;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(c, tenantId);

    const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);

    const ok = await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
    if (!ok) return res.status(403).json({ error: "Not authorized for this student." });

    const { rows } = await c.query(
      `
        SELECT
          health_id,
          tenant_id,
          student_id,
          medical_conditions,
          medications,
          allergies,
          blood_group,
          genotype,
          notes,
          updated_at,
          created_at
        FROM student_health_profiles
        WHERE tenant_id = $1::uuid
          AND student_id = $2::uuid
        ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST
        LIMIT 1;
      `,
      [tenantId, studentId]
    );

    return res.json({ health_profile: rows?.[0] || null });
  } catch (err) {
    console.error("guardian health profile error:", err);
    const status = err.statusCode || 500;
    return res
      .status(status)
      .json({ error: err.message || "Failed to load health profile." });
  }
});

/* =========================================================
   Incident Reports (Read-only)
   GET /guardian/students/:studentId/incidents
   GET /guardian/students/:studentId/incidents/:incidentId
   ✅ Adds reported_by (full name/email) from recorded_by_user_id
   ========================================================= */
router.get("/students/:studentId/incidents", async (req, res) => {
  req._rid = makeRid();
  const c = req.db;
  const { studentId } = req.params;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(c, tenantId);

    const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);

    const ok = await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
    if (!ok) return res.status(403).json({ error: "Not authorized for this student." });

    const { rows } = await c.query(
      `
        SELECT
          ir.incident_id,
          ir.student_id,
          ir.tenant_id,
          ir.incident_date,
          ir.incident_type,
          ir.severity,
          ir.location,
          ir.title,
          ir.description,
          ir.actions_taken,
          ir.follow_up,
          ir.recorded_by_user_id,
          ir.created_at,
          u.full_name AS reported_by_name,
          u.email     AS reported_by_email
        FROM student_incident_reports ir
        LEFT JOIN users u
          ON u.user_id = ir.recorded_by_user_id
         AND u.tenant_id = ir.tenant_id
        WHERE ir.tenant_id = $1::uuid
          AND ir.student_id = $2::uuid
        ORDER BY ir.incident_date DESC NULLS LAST, ir.created_at DESC
        LIMIT 200;
      `,
      [tenantId, studentId]
    );

    return res.json({ incidents: rows || [] });
  } catch (err) {
    console.error("guardian incidents error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "Failed to load incidents." });
  }
});

router.get("/students/:studentId/incidents/:incidentId", async (req, res) => {
  req._rid = makeRid();
  const c = req.db;
  const { studentId, incidentId } = req.params;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(c, tenantId);

    const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);

    const ok = await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
    if (!ok) return res.status(403).json({ error: "Not authorized for this student." });

    const { rows } = await c.query(
      `
        SELECT
          ir.incident_id,
          ir.student_id,
          ir.tenant_id,
          ir.incident_date,
          ir.incident_type,
          ir.severity,
          ir.location,
          ir.title,
          ir.description,
          ir.actions_taken,
          ir.follow_up,
          ir.recorded_by_user_id,
          ir.created_at,
          u.full_name AS reported_by_name,
          u.email     AS reported_by_email
        FROM student_incident_reports ir
        LEFT JOIN users u
          ON u.user_id = ir.recorded_by_user_id
         AND u.tenant_id = ir.tenant_id
        WHERE ir.tenant_id = $1::uuid
          AND ir.student_id = $2::uuid
          AND ir.incident_id = $3::uuid
        LIMIT 1;
      `,
      [tenantId, studentId, incidentId]
    );

    const incident = rows?.[0] || null;
    if (!incident) return res.status(404).json({ error: "Incident not found." });

    return res.json({ incident });
  } catch (err) {
    console.error("guardian incident detail error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "Failed to load incident." });
  }
});

/* =========================================================
   Admin Reports (Read-only)
   - Your actual table: student_academic_reports
   GET /guardian/students/:studentId/admin-reports
   (plus backward-compatible alias)
   ========================================================= */

// Backward-compatible alias (if any older frontend calls it)
router.get("/grades/students/:studentId/admin-reports", async (req, res, next) => {
  // Re-map to the canonical route without re-entering auth middleware.
  req.url = `/students/${req.params.studentId}/admin-reports`;
  return router.handle(req, res, next);
});

async function resolveStudentAcademicReportsMeta(db) {
  // Prefer the known table first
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

    // Try common file key columns (if your PDF is stored in S3)
    const fileKey =
      (hasCol(cols, "pdf_s3_key") && "pdf_s3_key") ||
      (hasCol(cols, "pdf_key") && "pdf_key") ||
      (hasCol(cols, "s3_key") && "s3_key") ||
      (hasCol(cols, "file_key") && "file_key") ||
      (hasCol(cols, "file_url") && "file_url") ||
      (hasCol(cols, "url") && "url") ||
      null;

    const jsonCol = (['data','report_data','payload','metadata','details','json'].find((n)=>hasCol(cols,n))) || null;
return { tableName: t, table: t, cols, pkCol: pk, fileKeyCol: fileKey, jsonCol };
  }

  return null;
}

router.get("/students/:studentId/admin-reports", requireGuardian, async (req, res) => {
  req._rid = makeRid();
  const db = req.db;
  const { studentId } = req.params;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(db, tenantId);

    // ✅ guardian must be linked to student
    const guardianId = await getGuardianIdOrThrow(db, tenantId, userId);
    await assertGuardianOwnsStudent(db, tenantId, guardianId, studentId);

    // ✅ Determine which table/columns exist (supports older schemas)
    const meta = await resolveStudentAcademicReportsMeta(db);
    if (!meta?.tableName) {
      return res.json({ ok: true, reports: [] });
    }

    const cols = meta.cols; // Set
    const t = meta.tableName;
    const pk = meta.pkCol || "report_id";

    // Select fields that exist; fallback to NULLs so frontend stays stable.
    const sel = [];
    sel.push(`${pk} AS report_id`);
    sel.push(`${hasCol(cols, "student_id") ? "student_id" : "$2::uuid"} AS student_id`);
    sel.push(`${hasCol(cols, "academic_year") ? "academic_year" : "NULL::text"} AS academic_year`);
    sel.push(`${hasCol(cols, "term") ? "term" : "NULL::text"} AS term`);
    sel.push(`${hasCol(cols, "report_type") ? "report_type" : (hasCol(cols, "type") ? "type" : "NULL::text")} AS type`);
    sel.push(`${hasCol(cols, "overall_grade") ? "overall_grade" : "NULL::numeric"} AS overall_grade`);
    sel.push(`${hasCol(cols, "generated_at") ? "generated_at" : (hasCol(cols, "created_at") ? "created_at" : "NULL::timestamptz")} AS generated_at`);
    sel.push(`${hasCol(cols, "principal_comment") ? "principal_comment" : "NULL::text"} AS principal_comment`);
    sel.push(`${hasCol(cols, "data") ? "data" : (hasCol(cols, meta.jsonCol || "") ? (meta.jsonCol) : "NULL::jsonb")} AS data`);

    // IMPORTANT: do NOT require an S3 key column; signed-url endpoint extracts from data if needed.
    const sql = `
      SELECT ${sel.join(",\n             ")}
      FROM ${t}
      WHERE tenant_id = $1::uuid
        AND ${hasCol(cols, "student_id") ? "student_id = $2::uuid" : "TRUE"}
      ORDER BY ${hasCol(cols, "generated_at") ? "generated_at" : (hasCol(cols, "created_at") ? "created_at" : pk)} DESC NULLS LAST
      LIMIT 200
    `;

    const { rows } = await db.query(sql, [tenantId, studentId]);

    // Light normalization: derive TERM_* fields if your studentreport expects them
    const reports = (rows || []).map((r) => {
      // keep existing shape; do not mutate unknown fields
      return r;
    });

    return res.json({ ok: true, reports });
  } catch (err) {
    console.error("❌ guardian admin-reports list error:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load reports",
      detail: err.detail,
    });
  }
});

router.get("/grades/admin-reports/:reportId/signed-url", async (req, res) => {
  req._rid = makeRid();
  const c = req.db;
  const { reportId } = req.params;

  try {
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    await setCurrentTenant(c, tenantId);

    const guardianId = await getGuardianIdOrThrow(c, tenantId, userId);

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

    // ✅ Access control: guardian must own the report's student_id
    const studentId = report.student_id;
    if (!studentId) {
      return res.status(500).json({ error: "Report record missing student_id." });
    }

    const linkOk = await assertGuardianOwnsStudent(c, tenantId, guardianId, studentId);
    if (!linkOk) {
      return res.status(403).json({ error: "Not authorized to view this report." });
    }

    // ✅ Determine "file key/url" column
    const fileKeyCol = meta.fileKeyCol;

    // ✅ Prefer a dedicated "file key" column if it exists, but also support JSON storage.
    // Some deployments store the PDF key in a JSON column (e.g. data->>'pdf_s3_key' / data->>'s3_key' / data->>'file_key').
    let rawVal = fileKeyCol ? report[fileKeyCol] : null;

    // Fallback: try to extract from common JSON shapes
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

      // nested patterns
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
      // Prefer meta.jsonCol if resolver found it, else probe common columns
      const jsonCandidate =
        (meta?.jsonCol && report[meta.jsonCol]) ||
        report.data ||
        report.report_data ||
        report.payload ||
        report.meta ||
        null;

      rawVal = tryExtractFromJson(jsonCandidate);
    }

    // If we still don't have it, the report cannot be opened (backend must store the key somewhere)
    if (!rawVal) {
      return res.status(404).json({ error: "Report PDF not available." });
    }

    // ✅ If DB already stores a full URL, return it directly (no S3 signing needed)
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
    console.error("guardian admin report signed url error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "Failed to generate signed URL." });
  }
});


export default router;
