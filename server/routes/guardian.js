// server/routes/guardian.js
import express from "express";

// ✅ S3 (for viewing/downloading student submissions)
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const router = express.Router();
function getSubmissionBucket() {
  return process.env.UNIT_PLAN_BUCKET || process.env.AWS_AVATAR_BUCKET || "";
}

function getSubmissionRegion() {
  return process.env.UNIT_PLAN_REGION || process.env.AWS_AVATAR_REGION || "us-east-1";
}

let _s3 = null;
function getS3() {
  if (_s3) return _s3;
  _s3 = new S3Client({ region: getSubmissionRegion() });
  return _s3;
}

function sanitizeFilename(name) {
  const raw = String(name || "file").trim() || "file";
  return raw
    .replace(/[/\\]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/[^\w.\- ()]/g, "_")
    .slice(0, 180);
}

async function signSubmissionFileUrl({ key, fileName, contentType, disposition = "inline" }) {
  const bucket = getSubmissionBucket();
  if (!bucket || !key) return null;

  const safeName = sanitizeFilename(fileName || "submission");
  const cd =
    disposition === "attachment"
      ? `attachment; filename="${safeName}"`
      : `inline; filename="${safeName}"`;

  return getSignedUrl(
    getS3(),
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: contentType || "application/octet-stream",
      ResponseContentDisposition: cd,
    }),
    { expiresIn: 60 * 10 }
  );
}

async function assertGuardianOwnsStudent(db, guardianId, studentId) {
  if (!guardianId || !studentId) return false;
  const r = await db.query(
    `SELECT 1 FROM student_guardians WHERE guardian_id = $1 AND student_id = $2 LIMIT 1`,
    [guardianId, studentId]
  );
  return !!r.rows?.length;
}


/*
  GET /guardian/dashboard?guardian_id=xxxx
  GET /guardian/calendar?guardian_id=xxxx&month=YYYY-MM
*/

function pad2(n) {
  return String(n).padStart(2, "0");
}

function parseMonthParam(month) {
  const m = String(month || "").trim();
  const match = /^(\d{4})-(\d{2})$/.exec(m);
  if (!match) return null;
  const year = Number(match[1]);
  const monthNum = Number(match[2]);
  if (!Number.isFinite(year) || !Number.isFinite(monthNum) || monthNum < 1 || monthNum > 12) return null;
  return { year, month: monthNum };
}

router.get("/dashboard", async (req, res) => {
  const db = req.db;
  const guardianId = req.query.guardian_id;

  if (!guardianId) return res.status(400).json({ error: "guardian_id is required" });

  try {
    // 1) GUARDIAN
    const guardianRow = await db.query(
      `
        SELECT g.guardian_id, g.tenant_id, u.full_name, u.email, g.phone
        FROM guardians g
        JOIN users u ON u.user_id = g.user_id
        WHERE g.guardian_id = $1
        LIMIT 1
      `,
      [guardianId]
    );

    if (guardianRow.rows.length === 0) return res.json({ guardian: null, children: [] });

    const guardian = guardianRow.rows[0];

    // 2) CHILDREN + CLASSES/SUBJECTS/TEACHERS + ATTENDANCE SUMMARY
    const rows = await db.query(
      `
        SELECT
          s.student_id,
          us.full_name AS student_name,
          s.year_level,

          c.class_id,
          c.name AS class_name,

          sub.subject_id,
          sub.name AS subject_name,

          sec.section_id,
          sec.code AS section_code,

          ut.full_name AS teacher_name,

          COALESCE(att.present, 0) AS present,
          COALESCE(att.absent, 0) AS absent,
          COALESCE(att.excused, 0) AS excused,
          COALESCE(att.late, 0) AS late

        FROM student_guardians sg
        JOIN students s ON s.student_id = sg.student_id
        JOIN users us ON us.user_id = s.user_id

        LEFT JOIN enrollments e ON e.student_id = s.student_id
        LEFT JOIN sections sec ON sec.section_id = e.section_id
        LEFT JOIN classes c ON c.class_id = sec.class_id
        LEFT JOIN subjects sub ON sub.subject_id = c.subject_id
        LEFT JOIN users ut ON ut.user_id = sec.teacher_user_id

        LEFT JOIN (
            SELECT
                student_id,
                COUNT(*) FILTER (WHERE status = 'PRESENT') AS present,
                COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent,
                COUNT(*) FILTER (WHERE status = 'EXCUSED') AS excused,
                COUNT(*) FILTER (WHERE status = 'LATE') AS late
            FROM attendance
            GROUP BY student_id
        ) att ON att.student_id = s.student_id

        WHERE sg.guardian_id = $1
        ORDER BY student_name, class_name
      `,
      [guardianId]
    );

    const childMap = new Map();
    for (const r of rows.rows) {
      if (!childMap.has(r.student_id)) {
        childMap.set(r.student_id, {
          student_id: r.student_id,
          full_name: r.student_name,
          year_level: r.year_level,
          classes: [],
          subjects: new Set(),
          teachers: new Set(),
          sections: new Set(),
          attendance: {
            present: r.present,
            absent: r.absent,
            excused: r.excused,
            late: r.late,
          },
        });
      }

      const child = childMap.get(r.student_id);
      if (r.class_name) {
        child.classes.push({
          class_name: r.class_name,
          section_code: r.section_code,
          teacher: r.teacher_name,
        });
      }
      if (r.subject_name) child.subjects.add(r.subject_name);
      if (r.teacher_name) child.teachers.add(r.teacher_name);
      if (r.section_code) child.sections.add(r.section_code);
    }

    const children = Array.from(childMap.values()).map((c) => ({
      ...c,
      subjects: Array.from(c.subjects),
      teachers: Array.from(c.teachers),
      sections: Array.from(c.sections),
    }));

    return res.json({ guardian, children });
  } catch (err) {
    console.error("❌ Guardian dashboard error:", err);
    return res.status(500).json({ error: "server_error" });
  }
});

router.get("/calendar", async (req, res) => {
  const db = req.db;
  const guardianId = String(req.query.guardian_id || "").trim();
  const month = String(req.query.month || "").trim();

  if (!guardianId) return res.status(400).json({ error: "guardian_id is required" });

  const parsed = parseMonthParam(month);
  if (!parsed) return res.status(400).json({ error: "month must be YYYY-MM" });

  const { year, month: monthNum } = parsed;

  // month bounds (UTC safe for DB timestamps)
  const monthStart = `${year}-${pad2(monthNum)}-01`;
  const nextMonthStartDate = new Date(Date.UTC(year, monthNum - 1 + 1, 1));
  const nextMonthStart = `${nextMonthStartDate.getUTCFullYear()}-${pad2(
    nextMonthStartDate.getUTCMonth() + 1
  )}-01`;

  try {
    // Resolve tenant for guardian
    const g = await db.query(
      `SELECT guardian_id, tenant_id FROM guardians WHERE guardian_id = $1 LIMIT 1`,
      [guardianId]
    );
    const tenantId = g.rows?.[0]?.tenant_id || null;
    if (!tenantId) return res.json({ month: `${year}-${pad2(monthNum)}`, days: {} });

    // Children: ids + year levels
    const childRows = await db.query(
      `
        SELECT s.student_id, s.year_level, u.full_name AS student_name
        FROM student_guardians sg
        JOIN students s ON s.student_id = sg.student_id
        JOIN users u ON u.user_id = s.user_id
        WHERE sg.guardian_id = $1
      `,
      [guardianId]
    );
    const studentIds = childRows.rows.map((r) => r.student_id).filter(Boolean);
    const yearLevels = Array.from(
      new Set(childRows.rows.map((r) => r.year_level).filter(Boolean).map(String))
    );

    // Events: ALL_SCHOOL + GUARDIANS_BY_YEAR_LEVEL (matching any child year_level)
    const eventsResult = await db.query(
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
              e.audience_type = 'GUARDIANS_BY_YEAR_LEVEL'
              AND ($2::text[] IS NOT NULL)
              AND yl.year_level = ANY($2::text[])
            )
          )
          AND e.start_at < ($4::date + interval '1 day')::timestamp
          AND (e.end_at IS NULL OR e.end_at >= $3::date::timestamp)
        GROUP BY e.event_id
        ORDER BY e.start_at ASC
      `,
      [tenantId, yearLevels, monthStart, nextMonthStart]
    );

    // Tasks due for all children in month
    let tasksResult = { rows: [] };
    if (studentIds.length) {
      tasksResult = await db.query(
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
          JOIN sections sec ON sec.section_id = t.section_id
          JOIN classes c ON c.class_id = sec.class_id
          JOIN enrollments e ON e.section_id = sec.section_id
          JOIN students s ON s.student_id = e.student_id
          JOIN users u ON u.user_id = s.user_id
          JOIN student_guardians sg ON sg.student_id = s.student_id
          WHERE sg.guardian_id = $1
            AND sec.tenant_id = $2
            AND (t.due_at IS NOT NULL)
            AND t.due_at >= $3::date::timestamp
            AND t.due_at < ($4::date::timestamp)
          ORDER BY t.due_at ASC
        `,
        [guardianId, tenantId, monthStart, nextMonthStart]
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

    return res.json({
      month: `${year}-${pad2(monthNum)}`,
      days,
    });
  } catch (err) {
    console.error("❌ Guardian calendar error:", err);
    return res.status(500).json({ error: "server_error" });
  }
});

// Get a child's timetable for guardians (defaults to first linked child)
// GET /guardian/timetable?guardian_id=<uuid>&student_id=<uuid (optional)>
router.get("/timetable", async (req, res) => {
  const db = req.db;
  const guardianId = String(req.query.guardian_id || "").trim();
  const requestedStudentId = String(req.query.student_id || "").trim();

  if (!guardianId) return res.status(400).json({ error: "guardian_id is required" });

  try {
    // Resolve tenant
    const g = await db.query(
      `SELECT guardian_id, tenant_id FROM guardians WHERE guardian_id = $1 LIMIT 1`,
      [guardianId]
    );
    const tenantId = g.rows?.[0]?.tenant_id || null;
    if (!tenantId) return res.json({ items: [] });

    // Pick student: requested or first linked
    let studentId = requestedStudentId || null;
    const linked = await db.query(
      `
        SELECT s.student_id
        FROM student_guardians sg
        JOIN students s ON s.student_id = sg.student_id
        WHERE sg.guardian_id = $1
        ORDER BY s.created_at ASC NULLS LAST
      `,
      [guardianId]
    );
    const linkedIds = linked.rows.map((r) => r.student_id).filter(Boolean);
    if (!studentId) studentId = linkedIds[0] || null;
    if (!studentId) return res.json({ items: [] });

    // Security: ensure requested student is linked to guardian
    if (requestedStudentId && !linkedIds.includes(requestedStudentId)) {
      return res.status(403).json({ error: "not_allowed" });
    }

    // Current term (fallback: most recent)
    const termRes = await db.query(
      `
        SELECT academic_year, term_number
        FROM school_terms
        WHERE tenant_id = $1
        ORDER BY is_current DESC, academic_year DESC, term_number DESC
        LIMIT 1
      `,
      [tenantId]
    );
    const academicYear = termRes.rows?.[0]?.academic_year || null;
    const termNumber = termRes.rows?.[0]?.term_number || null;
    if (!academicYear || !termNumber) return res.json({ items: [] });

    // Resolve student's section(s) for the term/year
    const sectionsRes = await db.query(
      `
        SELECT DISTINCT e.section_id
        FROM enrollments e
        JOIN sections s ON s.section_id = e.section_id
        WHERE e.student_id = $1
          AND e.tenant_id = $2
          AND e.status = 'ACTIVE'
          AND s.is_archived = FALSE
          AND s.academic_year = $3
      `,
      [studentId, tenantId, academicYear]
    );
    const sectionIds = sectionsRes.rows.map((r) => r.section_id).filter(Boolean);
    if (!sectionIds.length) return res.json({ items: [] });

    // Timetable slots
    const slots = await db.query(
      `
        SELECT
          sts.weekday,
          spt.name AS period_name,
          to_char(spt.start_time, 'HH24:MI') AS start_time,
          to_char(spt.end_time, 'HH24:MI') AS end_time,
          c.name AS class_name,
          subj.name AS subject_name,
          sts.room,
          tu.full_name AS teacher_name
        FROM section_timetable_slots sts
        JOIN school_period_templates spt
          ON spt.period_template_id = sts.period_template_id
         AND spt.tenant_id = sts.tenant_id
         AND spt.academic_year = sts.academic_year
        JOIN sections sec ON sec.section_id = sts.section_id
        JOIN classes c ON c.class_id = sec.class_id
        LEFT JOIN subjects subj ON subj.subject_id = c.subject_id
        LEFT JOIN users tu ON tu.user_id = sts.teacher_user_id
        WHERE sts.tenant_id = $1
          AND sts.academic_year = $2
          AND sts.term_number = $3
          AND sts.section_id = ANY($4::uuid[])
        ORDER BY sts.weekday ASC, spt.start_time ASC
      `,
      [tenantId, String(academicYear), Number(termNumber), sectionIds]
    );

    return res.json({ items: slots.rows || [] });
  } catch (err) {
    console.error("❌ Guardian timetable error:", err);
    return res.status(500).json({ error: "server_error" });
  }
});

// Read a task (guardian view) + child's submission + grade (read-only)
// GET /guardian/tasks/:taskId?guardian_id=<uuid>&student_id=<uuid>
router.get("/tasks/:taskId", async (req, res) => {
  const db = req.db;
  const guardianId = String(req.query.guardian_id || "").trim();
  const studentId = String(req.query.student_id || "").trim();
  const taskId = String(req.params.taskId || "").trim();

  if (!guardianId) return res.status(400).json({ error: "guardian_id is required" });
  if (!studentId) return res.status(400).json({ error: "student_id is required" });
  if (!taskId) return res.status(400).json({ error: "task_id is required" });

  try {
    const g = await db.query(
      `SELECT guardian_id, tenant_id FROM guardians WHERE guardian_id = $1 LIMIT 1`,
      [guardianId]
    );
    const tenantId = g.rows?.[0]?.tenant_id || null;
    if (!tenantId) return res.status(404).json({ error: "guardian_not_found" });

    const ok = await assertGuardianOwnsStudent(db, guardianId, studentId);
    if (!ok) return res.status(403).json({ error: "not_allowed" });

    const taskRes = await db.query(
      `
        WITH enrolled AS (
          SELECT DISTINCT e.section_id
          FROM enrollments e
          WHERE e.tenant_id = $1::uuid
            AND e.student_id = $2::uuid
            AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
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
          sec.code AS section_code,
          c.name AS class_name,
          subj.name AS subject_name
        FROM tasks t
        JOIN enrolled en ON en.section_id = t.section_id
        JOIN sections sec ON sec.section_id = t.section_id
        JOIN classes c ON c.class_id = sec.class_id
        LEFT JOIN subjects subj ON subj.subject_id = c.subject_id
        WHERE t.tenant_id = $1::uuid
          AND t.task_id   = $3::uuid
        LIMIT 1
      `,
      [tenantId, studentId, taskId]
    );

    const task = taskRes.rows?.[0] || null;
    if (!task) return res.status(404).json({ error: "task_not_found" });

    const subRes = await db.query(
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
        LIMIT 1
      `,
      [tenantId, studentId, taskId]
    );
    const submission = subRes.rows?.[0] || null;

    let submissionUrls = null;
    if (submission?.file_key) {
      const view_url = await signSubmissionFileUrl({
        key: submission.file_key,
        fileName: submission.file_name,
        contentType: submission.content_type,
        disposition: "inline",
      });
      const download_url = await signSubmissionFileUrl({
        key: submission.file_key,
        fileName: submission.file_name,
        contentType: submission.content_type,
        disposition: "attachment",
      });
      submissionUrls = { view_url, download_url };
    }

    const gradeRes = await db.query(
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
        ORDER BY graded_at DESC
        LIMIT 1
      `,
      [tenantId, studentId, taskId]
    );
    const grade = gradeRes.rows?.[0] || null;

    return res.json({
      task,
      submission: submission ? { ...submission, ...submissionUrls } : null,
      grade,
    });
  } catch (err) {
    console.error("❌ Guardian task read error:", err);
    return res.status(500).json({ error: "server_error" });
  }
});

export default router;
