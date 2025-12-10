// routes/teacherAttendance.js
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
 *   - section_timetables.day_of_week (1=Mon,...,7=Sun)  <-- used by /teacher/timetable
 *   - optionally section_timetable_slots.weekday        (legacy / alt table)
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
      WHERE sts.tenant_id = $1
        AND sts.section_id = $2
        AND sts.weekday = $3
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

/**
 * GET /teacher/classes/:sectionId/attendance?date=YYYY-MM-DD
 *
 * Returns enrolled students in that section and their attendance for the given date.
 *
 * Rules:
 * - If there is NO timetable for that weekday AND no attendance already saved:
 *     -> return 200
 *     -> students: []
 *     -> is_class_day: false
 *     -> message: explanation
 *
 * - If there IS a timetable slot OR there IS existing attendance:
 *     -> treat as valid "class day" for fetching
 *     -> return students + attendance + is_class_day: true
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
      await db.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenantId]
      );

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

      // All ACTIVE enrollments for this section + attendance for that date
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
        // treat as "class-like" whenever there is a timetable or existing rows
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
 *
 * Body:
 * {
 *   date: "YYYY-MM-DD",
 *   records: [
 *     { student_id: uuid, status: "PRESENT" | "ABSENT" | "EXCUSED" | "LATE", remark?: string },
 *     ...
 *   ]
 * }
 *
 * Uses an upsert into attendance table against the unique
 * (tenant_id, section_id, student_id, date) constraint.
 *
 * Rules:
 * - If the date is NOT a timetable day AND there is NO existing attendance row yet:
 *     -> 400 with "No class scheduled for this date..."
 *
 * - If there IS existing attendance (from before timetable rules),
 *     -> allow updates so the teacher isn't locked out of editing.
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
      // set tenant for any tenant trigger logic (still fine to do)
      await db.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenantId]
      );

      const attendanceDate = normalizeDateOrThrow(rawDate);

      // Ensure the teacher owns this section
      await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId);

      // Enforce timetable: only allow attendance on scheduled weekdays,
      // BUT allow updates if we already have attendance for that date.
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

      // ------------------------------------------------------
      // Insert / upsert attendance rows
      // ------------------------------------------------------
      // $1 = tenant_id
      // $2 = section_id
      // $3 = date
      // $4 = entered_by (teacher_userId)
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
          const rowSql = `($${placeholderIndex}::uuid, $${placeholderIndex + 1}::varchar, $${placeholderIndex + 2}::text)`;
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

export default router;
