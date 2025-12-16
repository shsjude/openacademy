// C:\Users\otunb\openacademy\server\routes\teacherAttendance.js
import express from "express";
import { requireTeacher } from "../middleware/authMiddleware.js";

const router = express.Router();

/**
 * Helper to get the current tenant from the logged-in teacher.
 */
function getTenantId(req) {
  if (!req.authUser || !req.authUser.tenant_id) {
    throw Object.assign(new Error("No tenant on auth user"), {
      statusCode: 500,
    });
  }
  return req.authUser.tenant_id;
}

/**
 * Helper to get the current teacher user_id from the logged-in teacher.
 */
function getCurrentUserId(req) {
  if (!req.authUser || !req.authUser.user_id) {
    throw Object.assign(new Error("No user_id on auth user"), {
      statusCode: 500,
    });
  }
  return req.authUser.user_id;
}

/**
 * Set tenant for RLS helpers (if you use them in policies).
 */
async function setCurrentTenant(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
    tenantId,
  ]);
}

/**
 * Ensure this section belongs to the teacher and tenant.
 * Returns basic section info or throws 404.
 */
async function ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId) {
  const result = await db.query(
    `
      SELECT
        s.section_id,
        s.code           AS section_code,
        s.academic_year,
        c.class_id,
        c.name           AS class_name,
        c.year_level,
        subj.subject_id,
        subj.name        AS subject_name
      FROM sections s
      JOIN classes c
        ON c.class_id = s.class_id
       AND c.tenant_id = s.tenant_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
       AND subj.tenant_id = s.tenant_id
      WHERE s.tenant_id       = $1
        AND s.section_id      = $2
        AND s.teacher_user_id = $3
        AND s.is_archived     = false
      LIMIT 1
    `,
    [tenantId, sectionId, teacherUserId]
  );

  if (result.rowCount === 0) {
    const err = new Error("Class not found");
    err.statusCode = 404;
    throw err;
  }

  return result.rows[0];
}

/**
 * Ensure teacher can access this student (via ACTIVE enrollment in a teacher-owned section).
 */
async function ensureTeacherCanAccessStudent(
  db,
  tenantId,
  teacherUserId,
  studentId
) {
  const access = await db.query(
    `
      SELECT 1
      FROM enrollments e
      JOIN sections sec
        ON sec.section_id = e.section_id
       AND sec.tenant_id  = e.tenant_id
      WHERE e.tenant_id = $1::uuid
        AND e.student_id = $2::uuid
        AND e.status = 'ACTIVE'
        AND sec.teacher_user_id = $3::uuid
        AND sec.is_archived = false
      LIMIT 1
    `,
    [tenantId, studentId, teacherUserId]
  );

  if (access.rowCount === 0) {
    const err = new Error("Student not found");
    err.statusCode = 404;
    throw err;
  }
}

/**
 * Normalise an incoming date string (any ISO-ish) to YYYY-MM-DD.
 * Throws 400 on invalid.
 */
function normalizeDateOrThrow(rawDate) {
  if (!rawDate) {
    const today = new Date();
    return today.toISOString().slice(0, 10);
  }
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) {
    const err = new Error("Invalid date");
    err.statusCode = 400;
    throw err;
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Helper: check if a given date is on the class timetable.
 *
 * Timetable is stored in:
 *   - section_timetables.day_of_week (1=Mon,...,7=Sun)
 *   - optionally section_timetable_slots.weekday (legacy / alt table)
 *
 * We treat the date as valid if it appears in EITHER table.
 */
async function isDateOnClassScheduleDB(db, tenantId, sectionId, isoDate) {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) {
    const err = new Error("Invalid date");
    err.statusCode = 400;
    throw err;
  }

  const jsDay = d.getUTCDay(); // 0-6, Sunday=0
  const weekday = jsDay === 0 ? 7 : jsDay; // 1=Mon,...,7=Sun

  const result = await db.query(
    `
      SELECT 1
      FROM section_timetables st
      WHERE st.tenant_id   = $1
        AND st.section_id  = $2
        AND st.day_of_week = $3

      UNION ALL

      SELECT 1
      FROM section_timetable_slots sts
      WHERE sts.tenant_id  = $1
        AND sts.section_id = $2
        AND sts.weekday    = $3
      LIMIT 1
    `,
    [tenantId, sectionId, weekday]
  );

  return result.rowCount > 0;
}

/**
 * Helper: does this section have ANY attendance rows for this date?
 * We use this so old attendance (saved before timetable changes) is still visible/editable.
 */
async function hasAttendanceForDate(db, tenantId, sectionId, isoDate) {
  const result = await db.query(
    `
      SELECT 1
      FROM attendance
      WHERE tenant_id = $1
        AND section_id = $2
        AND date = $3::date
      LIMIT 1
    `,
    [tenantId, sectionId, isoDate]
  );

  return result.rowCount > 0;
}

/* =========================================================
   ✅ NEW: SECTION ROSTER (ALWAYS RETURNS STUDENTS)
   ========================================================= */

/**
 * GET /teacher/classes/:sectionId/roster
 *
 * This returns the ACTIVE enrollment roster regardless of timetable/day.
 * Perfect for Task Dropbox lists (you always want students).
 */
router.get("/classes/:sectionId/roster", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  try {
    await setCurrentTenant(db, tenantId);

    const section = await ensureTeacherOwnsSection(
      db,
      tenantId,
      teacherUserId,
      sectionId
    );

    const studentsResult = await db.query(
      `
        SELECT
          s.student_id,
          COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name,
          u.first_name,
          u.last_name,
          u.avatar_url,
          u.email,
          s.student_no,
          s.year_level,
          e.status AS enrollment_status
        FROM enrollments e
        JOIN students s
          ON s.student_id = e.student_id
         AND s.tenant_id  = e.tenant_id
        LEFT JOIN users u
          ON u.user_id    = s.user_id
         AND u.tenant_id  = s.tenant_id
        WHERE e.tenant_id  = $1::uuid
          AND e.section_id = $2::uuid
          AND e.status     = 'ACTIVE'
        ORDER BY
          COALESCE(u.full_name, s.student_no),
          s.student_no
      `,
      [tenantId, sectionId]
    );

    return res.json({
      section,
      students: studentsResult.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching class roster:", err);
    const status = err.statusCode || 500;
    return res
      .status(status)
      .json({ error: err.message || "Failed to load roster" });
  }
});

/* =========================================================
   ATTENDANCE ROUTES
   ========================================================= */

/**
 * GET /teacher/classes/:sectionId/attendance?date=YYYY-MM-DD
 */
router.get(
  "/classes/:sectionId/attendance",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { sectionId } = req.params;
    const { date: rawDate } = req.query;

    try {
      await setCurrentTenant(db, tenantId);

      const attendanceDate = normalizeDateOrThrow(rawDate);

      const section = await ensureTeacherOwnsSection(
        db,
        tenantId,
        teacherUserId,
        sectionId
      );

      const isClassDay = await isDateOnClassScheduleDB(
        db,
        tenantId,
        sectionId,
        attendanceDate
      );

      const hasExistingAttendance = await hasAttendanceForDate(
        db,
        tenantId,
        sectionId,
        attendanceDate
      );

      if (!isClassDay && !hasExistingAttendance) {
        const message =
          "No class scheduled for this date; you can only take attendance on days when this class appears on the timetable.";
        return res.json({
          section,
          date: attendanceDate,
          students: [],
          is_class_day: false,
          has_existing_attendance: false,
          message,
        });
      }

      const studentsResult = await db.query(
        `
        SELECT
          s.student_id,
          COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name,
          s.student_no,
          s.year_level,
          e.status                  AS enrollment_status,
          a.att_id,
          a.status                  AS attendance_status,
          a.remark
        FROM enrollments e
        JOIN students s
          ON s.student_id = e.student_id
         AND s.tenant_id  = e.tenant_id
        LEFT JOIN users u
          ON u.user_id    = s.user_id
         AND u.tenant_id  = e.tenant_id
        LEFT JOIN attendance a
          ON a.section_id  = e.section_id
         AND a.student_id  = e.student_id
         AND a.date        = $3::date
         AND a.tenant_id   = e.tenant_id
        WHERE e.tenant_id = $1
          AND e.section_id = $2
          AND e.status = 'ACTIVE'
        ORDER BY
          COALESCE(u.full_name, s.student_no),
          s.student_no
      `,
        [tenantId, sectionId, attendanceDate]
      );

      return res.json({
        section,
        date: attendanceDate,
        students: studentsResult.rows,
        is_class_day: true,
        has_existing_attendance: hasExistingAttendance,
      });
    } catch (err) {
      console.error("❌ Error fetching attendance:", err);
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: err.message || "Failed to load attendance" });
    }
  }
);

/**
 * POST /teacher/classes/:sectionId/attendance
 */
router.post(
  "/classes/:sectionId/attendance",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { sectionId } = req.params;
    const { date: rawDate, records } = req.body || {};

    try {
      await setCurrentTenant(db, tenantId);

      const attendanceDate = normalizeDateOrThrow(rawDate);

      await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId);

      const isClassDay = await isDateOnClassScheduleDB(
        db,
        tenantId,
        sectionId,
        attendanceDate
      );
      const hasExistingAttendance = await hasAttendanceForDate(
        db,
        tenantId,
        sectionId,
        attendanceDate
      );

      if (!isClassDay && !hasExistingAttendance) {
        const err = new Error(
          "No class scheduled for this date; you can only save attendance on days when this class appears on the timetable."
        );
        err.statusCode = 400;
        throw err;
      }

      if (!Array.isArray(records) || records.length === 0) {
        const err = new Error("No attendance records supplied");
        err.statusCode = 400;
        throw err;
      }

      const params = [tenantId, sectionId, attendanceDate, teacherUserId];
      let placeholderIndex = 5;

      const valuesSql = records
        .map((rec) => {
          if (!rec.student_id) {
            const err = new Error("Missing student_id in one of the records");
            err.statusCode = 400;
            throw err;
          }
          params.push(rec.student_id, rec.status || null, rec.remark || null);
          const rowSql = `($${placeholderIndex}::uuid, $${
            placeholderIndex + 1
          }::varchar, $${placeholderIndex + 2}::text)`;
          placeholderIndex += 3;
          return rowSql;
        })
        .join(",\n");

      const sql = `
      INSERT INTO attendance (tenant_id, section_id, student_id, date, status, remark, entered_by)
      SELECT
        $1::uuid        AS tenant_id,
        $2::uuid        AS section_id,
        v.student_id,
        $3::date        AS date,
        v.status,
        v.remark,
        $4::uuid        AS entered_by
      FROM (
        VALUES
          ${valuesSql}
      ) AS v(student_id, status, remark)
      ON CONFLICT ON CONSTRAINT attendance_tenant_id_section_id_student_id_date_key
      DO UPDATE SET
        status     = EXCLUDED.status,
        remark     = EXCLUDED.remark,
        entered_by = EXCLUDED.entered_by,
        updated_at = now()
    `;

      await db.query(sql, params);

      return res.json({
        ok: true,
        section_id: sectionId,
        date: attendanceDate,
        count: records.length,
      });
    } catch (err) {
      console.error("❌ Error saving attendance:", err);
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: err.message || "Failed to save attendance" });
    }
  }
);

/* =========================================================
   STUDENT SEARCH + BASIC (already existed)
   ========================================================= */

/**
 * GET /teacher/students/search?q=...
 */
router.get("/students/search", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);

  const q = String(req.query.q || "").trim();
  const limitRaw = parseInt(String(req.query.limit || "25"), 10);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(limitRaw, 1), 50)
    : 25;

  try {
    await setCurrentTenant(db, tenantId);

    if (!q) return res.json({ students: [] });

    const like = `%${q}%`;

    const result = await db.query(
      `
        WITH dedup AS (
          SELECT DISTINCT ON (s.student_id)
            s.student_id,
            s.student_no,
            s.year_level,
            COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name
          FROM students s
          LEFT JOIN users u
            ON u.user_id = s.user_id
           AND u.tenant_id = s.tenant_id
          JOIN enrollments e
            ON e.student_id = s.student_id
           AND e.tenant_id = s.tenant_id
           AND e.status = 'ACTIVE'
          JOIN sections sec
            ON sec.section_id = e.section_id
           AND sec.tenant_id = e.tenant_id
           AND sec.teacher_user_id = $2::uuid
           AND sec.is_archived = false
          WHERE s.tenant_id = $1::uuid
            AND (
              COALESCE(u.full_name, '') ILIKE $3
              OR COALESCE(s.student_no, '') ILIKE $3
            )
          ORDER BY s.student_id
        )
        SELECT *
        FROM dedup
        ORDER BY full_name, student_no
        LIMIT $4
      `,
      [tenantId, teacherUserId, like, limit]
    );

    return res.json({ students: result.rows });
  } catch (err) {
    console.error("❌ Error searching students:", err);
    const status = err.statusCode || 500;
    return res
      .status(status)
      .json({ error: err.message || "Failed to search students" });
  }
});

/**
 * GET /teacher/students/:studentId
 */
router.get("/students/:studentId", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { studentId } = req.params;

  try {
    await setCurrentTenant(db, tenantId);

    await ensureTeacherCanAccessStudent(db, tenantId, teacherUserId, studentId);

    const student = await db.query(
      `
        SELECT
          s.student_id,
          s.student_no,
          s.year_level,
          s.user_id,
          COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name,
          u.email
        FROM students s
        LEFT JOIN users u
          ON u.user_id = s.user_id
         AND u.tenant_id = s.tenant_id
        WHERE s.tenant_id = $1::uuid
          AND s.student_id = $2::uuid
        LIMIT 1
      `,
      [tenantId, studentId]
    );

    if (student.rowCount === 0) {
      const err = new Error("Student not found");
      err.statusCode = 404;
      throw err;
    }

    const enrollments = await db.query(
      `
        SELECT
          e.section_id,
          e.status AS enrollment_status,
          sec.code AS section_code,
          sec.academic_year,
          c.class_id,
          c.name AS class_name,
          c.year_level AS class_year_level,
          subj.name AS subject_name
        FROM enrollments e
        JOIN sections sec
          ON sec.section_id = e.section_id
         AND sec.tenant_id = e.tenant_id
         AND sec.teacher_user_id = $3::uuid
         AND sec.is_archived = false
        JOIN classes c
          ON c.class_id = sec.class_id
         AND c.tenant_id = sec.tenant_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
         AND subj.tenant_id = c.tenant_id
        WHERE e.tenant_id = $1::uuid
          AND e.student_id = $2::uuid
          AND e.status = 'ACTIVE'
        ORDER BY sec.academic_year DESC, c.name, sec.code
      `,
      [tenantId, studentId, teacherUserId]
    );

    return res.json({
      student: student.rows[0],
      enrollments: enrollments.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching student profile:", err);
    const status = err.statusCode || 500;
    return res
      .status(status)
      .json({ error: err.message || "Failed to load student" });
  }
});

/* =========================================================
   ✅ NEW: TEACHER STUDENT PROFILE (matches schooladmin shape)
   ========================================================= */

/**
 * GET /teacher/students/:studentId/profile
 *
 * Same payload shape as schooladmin:
 * {
 *   student, guardians, enrollments, attendance, grades,
 *   health_profile, incident_reports, health_incidents:[]
 * }
 *
 * Teacher-scoped: requires ACTIVE enrollment in a section owned by this teacher.
 * Attendance/grades are limited to teacher-owned sections.
 */
router.get("/students/:studentId/profile", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { studentId } = req.params;

  try {
    await setCurrentTenant(db, tenantId);

    await ensureTeacherCanAccessStudent(db, tenantId, teacherUserId, studentId);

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
      return res
        .status(404)
        .json({ error: "Student not found for this school" });
    }

    const student = studentRes.rows[0];

    // 2) Guardians (not teacher-filtered, but access gated above)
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

    // 3) Enrollments LIMITED to teacher-owned sections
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
         AND sec.teacher_user_id = $3::uuid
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
          AND e.status     = 'ACTIVE'
        ORDER BY c.year_level, sec.code
      `,
      [tenantId, studentId, teacherUserId]
    );

    // 4) Attendance LIMITED to teacher-owned sections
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
         AND sec.teacher_user_id = $3::uuid
         AND sec.is_archived = false
        JOIN classes c
          ON c.class_id     = sec.class_id
         AND c.tenant_id    = sec.tenant_id
        WHERE a.tenant_id = $1
          AND a.student_id = $2
        ORDER BY a.date DESC
        LIMIT 100
      `,
      [tenantId, studentId, teacherUserId]
    );

    // 5) Grades LIMITED to teacher-owned sections (via tasks->sections)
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
         AND sec.teacher_user_id = $3::uuid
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
      [tenantId, studentId, teacherUserId]
    );

    // 6) Health profile (teacher can view/edit)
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

    // 7) Incidents (teacher can view/edit)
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
    console.error("❌ Error fetching teacher student profile:", err);
    const status = err.statusCode || 500;
    return res
      .status(status)
      .json({ error: err.message || "Failed to load student profile" });
  }
});

/* =========================================================
   ✅ NEW: TEACHER TIMETABLE FOR STUDENT
   ========================================================= */

/**
 * GET /teacher/students/:studentId/timetable
 *
 * Returns:
 * { items: [...] }
 *
 * items include:
 * - day_of_week (1-7)
 * - block_number
 * - section_id, section_code, class_name, year_level, subject_name
 */
router.get(
  "/students/:studentId/timetable",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { studentId } = req.params;

    try {
      await setCurrentTenant(db, tenantId);

      await ensureTeacherCanAccessStudent(
        db,
        tenantId,
        teacherUserId,
        studentId
      );

      // Pull timetable blocks for sections where:
      // - student is ACTIVE
      // - section is owned by this teacher
      // Supports BOTH section_timetables (day_of_week) and legacy section_timetable_slots (weekday)
      const result = await db.query(
        `
        WITH teacher_sections AS (
          SELECT
            sec.section_id,
            sec.code AS section_code,
            c.name AS class_name,
            c.year_level,
            subj.name AS subject_name
          FROM enrollments e
          JOIN sections sec
            ON sec.section_id = e.section_id
           AND sec.tenant_id  = e.tenant_id
           AND sec.teacher_user_id = $3::uuid
           AND sec.is_archived = false
          JOIN classes c
            ON c.class_id  = sec.class_id
           AND c.tenant_id = sec.tenant_id
          LEFT JOIN subjects subj
            ON subj.subject_id = c.subject_id
           AND subj.tenant_id  = c.tenant_id
          WHERE e.tenant_id = $1::uuid
            AND e.student_id = $2::uuid
            AND e.status = 'ACTIVE'
        ),
        blocks AS (
          SELECT
            st.section_id,
            st.day_of_week,
            st.block_number
          FROM section_timetables st
          JOIN teacher_sections ts
            ON ts.section_id = st.section_id
          WHERE st.tenant_id = $1::uuid

          UNION ALL

          SELECT
            sts.section_id,
            sts.weekday AS day_of_week,
            ROW_NUMBER() OVER (
              PARTITION BY sts.section_id, sts.weekday
              ORDER BY sts.created_at NULLS LAST, sts.slot_id
            ) AS block_number
          FROM section_timetable_slots sts
          JOIN teacher_sections ts
            ON ts.section_id = sts.section_id
          WHERE sts.tenant_id = $1::uuid
        )
        SELECT
          b.day_of_week,
          b.block_number,
          ts.section_id,
          ts.section_code,
          ts.class_name,
          ts.year_level,
          ts.subject_name
        FROM blocks b
        JOIN teacher_sections ts
          ON ts.section_id = b.section_id
        WHERE b.day_of_week IS NOT NULL
          AND b.block_number IS NOT NULL
        ORDER BY b.day_of_week, b.block_number, ts.section_code
      `,
        [tenantId, studentId, teacherUserId]
      );

      return res.json({ items: result.rows });
    } catch (err) {
      console.error("❌ Error fetching teacher student timetable:", err);
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: err.message || "Failed to load timetable" });
    }
  }
);

/* =========================================================
   ✅ NEW: TEACHER HEALTH PROFILE (PUT)
   ========================================================= */

/**
 * PUT /teacher/students/:studentId/health-profile
 * Body: { medical_conditions, medications, allergies, blood_group, genotype, notes }
 */
router.put(
  "/students/:studentId/health-profile",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { studentId } = req.params;

    const {
      blood_group,
      genotype,
      medical_conditions,
      medications,
      allergies,
      notes,
    } = req.body || {};

    try {
      await setCurrentTenant(db, tenantId);

      await ensureTeacherCanAccessStudent(
        db,
        tenantId,
        teacherUserId,
        studentId
      );

      const result = await db.query(
        `
        INSERT INTO student_health_profiles (
          tenant_id,
          student_id,
          blood_group,
          genotype,
          medical_conditions,
          medications,
          allergies,
          notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (tenant_id, student_id)
        DO UPDATE SET
          blood_group         = EXCLUDED.blood_group,
          genotype            = EXCLUDED.genotype,
          medical_conditions  = EXCLUDED.medical_conditions,
          medications         = EXCLUDED.medications,
          allergies           = EXCLUDED.allergies,
          notes               = EXCLUDED.notes,
          updated_at          = NOW()
        RETURNING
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
      `,
        [
          tenantId,
          studentId,
          blood_group || null,
          genotype || null,
          medical_conditions || null,
          medications || null,
          allergies || null,
          notes || null,
        ]
      );

      return res.json({ health_profile: result.rows[0] });
    } catch (err) {
      console.error(
        "❌ PUT /teacher/students/:studentId/health-profile error:",
        err
      );
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: err.message || "Failed to save health profile" });
    }
  }
);

/* =========================================================
   ✅ NEW: TEACHER INCIDENTS (CRUD)
   ========================================================= */

/**
 * GET /teacher/students/:studentId/incidents
 */
router.get(
  "/students/:studentId/incidents",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { studentId } = req.params;

    try {
      await setCurrentTenant(db, tenantId);

      await ensureTeacherCanAccessStudent(
        db,
        tenantId,
        teacherUserId,
        studentId
      );

      const result = await db.query(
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
      `,
        [tenantId, studentId]
      );

      return res.json({ incidents: result.rows });
    } catch (err) {
      console.error(
        "❌ GET /teacher/students/:studentId/incidents error:",
        err
      );
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: err.message || "Failed to load incidents" });
    }
  }
);

/**
 * POST /teacher/students/:studentId/incidents
 */
router.post(
  "/students/:studentId/incidents",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const recordedByUserId = getCurrentUserId(req);
    const { studentId } = req.params;

    const {
      incident_date,
      incident_type,
      severity,
      title,
      description,
      actions_taken,
      follow_up,
      location,
    } = req.body || {};

    if (!incident_date || !incident_type || !title) {
      return res
        .status(400)
        .json({ error: "incident_date, incident_type and title are required" });
    }

    try {
      await setCurrentTenant(db, tenantId);

      await ensureTeacherCanAccessStudent(
        db,
        tenantId,
        recordedByUserId,
        studentId
      );

      const result = await db.query(
        `
        INSERT INTO student_incident_reports (
          tenant_id,
          student_id,
          recorded_by_user_id,
          incident_date,
          incident_type,
          severity,
          title,
          description,
          actions_taken,
          follow_up,
          location
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        RETURNING
          incident_id,
          tenant_id,
          student_id,
          recorded_by_user_id,
          incident_date,
          incident_type,
          severity,
          title,
          description,
          actions_taken,
          follow_up,
          location,
          created_at
      `,
        [
          tenantId,
          studentId,
          recordedByUserId,
          incident_date,
          incident_type,
          severity || null,
          title,
          description || null,
          actions_taken || null,
          follow_up || null,
          location || null,
        ]
      );

      return res.status(201).json({ incident: result.rows[0] });
    } catch (err) {
      console.error(
        "❌ POST /teacher/students/:studentId/incidents error:",
        err
      );
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: err.message || "Failed to create incident" });
    }
  }
);

/**
 * PUT /teacher/students/:studentId/incidents/:incidentId
 */
router.put(
  "/students/:studentId/incidents/:incidentId",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const recordedByUserId = getCurrentUserId(req);
    const { studentId, incidentId } = req.params;

    const {
      incident_date,
      incident_type,
      severity,
      title,
      description,
      actions_taken,
      follow_up,
      location,
    } = req.body || {};

    if (!incident_date || !incident_type || !title) {
      return res
        .status(400)
        .json({ error: "incident_date, incident_type and title are required" });
    }

    try {
      await setCurrentTenant(db, tenantId);

      await ensureTeacherCanAccessStudent(
        db,
        tenantId,
        recordedByUserId,
        studentId
      );

      const result = await db.query(
        `
        UPDATE student_incident_reports
        SET
          incident_date       = $4,
          incident_type       = $5,
          severity            = $6,
          title               = $7,
          description         = $8,
          actions_taken       = $9,
          follow_up           = $10,
          location            = $11,
          recorded_by_user_id = $3
        WHERE tenant_id  = $1
          AND student_id = $2
          AND incident_id = $12
        RETURNING
          incident_id,
          tenant_id,
          student_id,
          recorded_by_user_id,
          incident_date,
          incident_type,
          severity,
          title,
          description,
          actions_taken,
          follow_up,
          location,
          created_at
      `,
        [
          tenantId,
          studentId,
          recordedByUserId,
          incident_date,
          incident_type,
          severity || null,
          title,
          description || null,
          actions_taken || null,
          follow_up || null,
          location || null,
          incidentId,
        ]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ error: "Incident not found" });
      }

      return res.json({ incident: result.rows[0] });
    } catch (err) {
      console.error(
        "❌ PUT /teacher/students/:studentId/incidents/:incidentId error:",
        err
      );
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: err.message || "Failed to update incident" });
    }
  }
);

/**
 * DELETE /teacher/students/:studentId/incidents/:incidentId
 */
router.delete(
  "/students/:studentId/incidents/:incidentId",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { studentId, incidentId } = req.params;

    try {
      await setCurrentTenant(db, tenantId);

      await ensureTeacherCanAccessStudent(
        db,
        tenantId,
        teacherUserId,
        studentId
      );

      const result = await db.query(
        `
        DELETE FROM student_incident_reports
        WHERE tenant_id  = $1
          AND student_id = $2
          AND incident_id = $3
        RETURNING incident_id
      `,
        [tenantId, studentId, incidentId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ error: "Incident not found" });
      }

      return res.status(204).send();
    } catch (err) {
      console.error(
        "❌ DELETE /teacher/students/:studentId/incidents/:incidentId error:",
        err
      );
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: err.message || "Failed to delete incident" });
    }
  }
);

export default router;
