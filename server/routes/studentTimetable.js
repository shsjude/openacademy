// C:\Users\otunb\openacademy\server\routes\studentTimetable.js
import express from "express";
import { requireStudent } from "../middleware/authMiddleware.js";

const router = express.Router();

/**
 * Helper to get the current tenant from the logged-in student.
 */
function getTenantId(req) {
  if (!req.authUser || !req.authUser.tenant_id) {
    throw Object.assign(new Error("No tenant on auth user"), { statusCode: 500 });
  }
  return req.authUser.tenant_id;
}

/**
 * Helper to get current user_id from the logged-in student.
 */
function getCurrentUserId(req) {
  if (!req.authUser || !req.authUser.user_id) {
    throw Object.assign(new Error("No user_id on auth user"), { statusCode: 500 });
  }
  return req.authUser.user_id;
}

/**
 * Helper: get current term (if any) for a tenant.
 */
async function getCurrentTerm(db, tenantId) {
  const termResult = await db.query(
    `
      SELECT academic_year, term_number
      FROM school_terms
      WHERE tenant_id = $1
        AND is_current = true
      ORDER BY start_date DESC
      LIMIT 1
    `,
    [tenantId]
  );
  return termResult.rows[0] || null;
}

/**
 * Resolve student_id:
 *  - Prefer req.authUser.student_id
 *  - Otherwise attempt to look up from students table via user_id
 */
async function resolveStudentId(db, tenantId, userId, authStudentId) {
  if (authStudentId) return authStudentId;

  // Fallback: try students.user_id linkage (common pattern)
  try {
    const r = await db.query(
      `
        SELECT student_id
        FROM students
        WHERE tenant_id = $1
          AND user_id = $2
        LIMIT 1
      `,
      [tenantId, userId]
    );
    const sid = r.rows[0]?.student_id || null;
    return sid;
  } catch (e) {
    // If students table name differs, we’ll just return null and let route error clearly
    console.warn("[studentTimetable] ⚠️ resolveStudentId fallback query failed:", e?.message);
    return null;
  }
}

/**
 * Enrollment table probing:
 * We only reference columns: tenant_id, student_id, section_id
 * (no is_active / is_archived assumptions).
 */
async function getEnrollmentTable(db, tenantId, studentId) {
  const candidates = [
    "student_sections",
    "section_students",
    "student_enrollments",
    "enrollments",
  ];

  for (const table of candidates) {
    try {
      // Lightweight probe
      await db.query(
        `
          SELECT 1
          FROM ${table} ss
          WHERE ss.tenant_id = $1
            AND ss.student_id = $2
          LIMIT 1
        `,
        [tenantId, studentId]
      );
      console.log(`[studentTimetable] ✅ Using enrollment table: ${table}`);
      return table;
    } catch (e) {
      // 42P01 = undefined_table
      if (e?.code === "42P01") {
        console.log(`[studentTimetable] ℹ️ Enrollment table not found: ${table}`);
        continue;
      }
      console.warn(
        `[studentTimetable] ⚠️ Enrollment table probe failed for ${table}:`,
        e?.message
      );
      continue;
    }
  }

  throw Object.assign(
    new Error(
      "No enrollment table found. Tried: student_sections, section_students, student_enrollments, enrollments"
    ),
    { statusCode: 500 }
  );
}

/**
 * GET /student/classes
 *
 * Lists sections (classes) the logged-in student is enrolled in.
 *
 * Response:
 * {
 *   tenant_id,
 *   student_user_id,
 *   student_id,
 *   academic_year: string | null,
 *   items: [
 *     {
 *       section_id,
 *       section_code,
 *       academic_year,
 *       class_id,
 *       class_name,
 *       year_level,
 *       subject_id,
 *       subject_name
 *     }
 *   ]
 * }
 */
router.get("/classes", requireStudent, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const studentUserId = getCurrentUserId(req);

  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);

    const studentId = await resolveStudentId(
      db,
      tenantId,
      studentUserId,
      req.authUser?.student_id
    );

    console.log("[studentTimetable] /student/classes ctx:", {
      tenantId,
      studentUserId,
      authStudentId: req.authUser?.student_id || null,
      resolvedStudentId: studentId,
    });

    if (!studentId) {
      return res.status(400).json({ error: "Missing tenant_id/student_id" });
    }

    // Current academic year (optional filter, same as teacher)
    const termResult = await db.query(
      `
        SELECT academic_year
        FROM school_terms
        WHERE tenant_id = $1
          AND is_current = true
        ORDER BY start_date DESC
        LIMIT 1
      `,
      [tenantId]
    );
    const academicYear = termResult.rows[0]?.academic_year || null;

    const enrollTable = await getEnrollmentTable(db, tenantId, studentId);

    const params = [tenantId, studentId];
    const whereParts = ["s.tenant_id = $1", "ss.student_id = $2", "s.is_archived = false"];
    let idx = 3;

    if (academicYear) {
      whereParts.push(`s.academic_year = $${idx++}`);
      params.push(academicYear);
    }

    const sql = `
      SELECT
        s.section_id,
        s.code AS section_code,
        s.academic_year,
        c.class_id,
        c.name AS class_name,
        c.year_level,
        subj.subject_id,
        subj.name AS subject_name
      FROM ${enrollTable} ss
      JOIN sections s
        ON s.section_id = ss.section_id
       AND s.tenant_id  = ss.tenant_id
      JOIN classes c
        ON c.class_id   = s.class_id
       AND c.tenant_id  = s.tenant_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
       AND subj.tenant_id  = s.tenant_id
      WHERE ${whereParts.join(" AND ")}
      ORDER BY
        c.year_level,
        c.name,
        subj.name NULLS LAST,
        s.code
    `;

    const result = await db.query(sql, params);

    return res.json({
      tenant_id: tenantId,
      student_user_id: studentUserId,
      student_id: studentId,
      academic_year: academicYear,
      items: result.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching student classes:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "Failed to load classes" });
  }
});

/**
 * GET /student/timetable
 *
 * Returns all timetable slots for the logged-in student (for enrolled sections),
 * for current term (academic_year in templates) if a current term is flagged.
 *
 * Uses section_timetables + school_period_templates (block_number -> display_order)
 *
 * Response:
 * {
 *   tenant_id,
 *   student_user_id,
 *   student_id,
 *   academic_year: string | null,
 *   term_number: number | null,
 *   items: [ ...slot shape... ]
 * }
 */
router.get("/timetable", requireStudent, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const studentUserId = getCurrentUserId(req);

  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);

    const studentId = await resolveStudentId(
      db,
      tenantId,
      studentUserId,
      req.authUser?.student_id
    );

    console.log("[studentTimetable] /student/timetable ctx:", {
      tenantId,
      studentUserId,
      authStudentId: req.authUser?.student_id || null,
      resolvedStudentId: studentId,
    });

    if (!studentId) {
      return res.status(400).json({ error: "Missing tenant_id/student_id" });
    }

    const enrollTable = await getEnrollmentTable(db, tenantId, studentId);

    const currentTerm = await getCurrentTerm(db, tenantId);
    const academicYear = currentTerm?.academic_year || null;
    const termNumber = currentTerm?.term_number ?? null;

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
      FROM ${enrollTable} ss
      JOIN sections s
        ON s.section_id = ss.section_id
       AND s.tenant_id  = ss.tenant_id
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
        AND ss.student_id = $2
        AND s.is_archived = false
      ORDER BY
        st.day_of_week,
        st.block_number,
        c.year_level,
        c.name,
        s.code
    `;

    const params = [tenantId, studentId, termNumber, academicYear];
    const result = await db.query(sql, params);

    return res.json({
      tenant_id: tenantId,
      student_user_id: studentUserId,
      student_id: studentId,
      academic_year: academicYear,
      term_number: termNumber,
      items: result.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching student timetable:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "Failed to load timetable" });
  }
});

/**
 * GET /student/classes/:sectionId
 *
 * Returns details for a single class/section (that this student is enrolled in)
 * plus its timetable slots.
 *
 * Response:
 * {
 *   section: { ... },
 *   timetable_slots: [ ... ]
 * }
 */
router.get("/classes/:sectionId", requireStudent, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const studentUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);

    const studentId = await resolveStudentId(
      db,
      tenantId,
      studentUserId,
      req.authUser?.student_id
    );

    console.log("[studentTimetable] /student/classes/:sectionId ctx:", {
      tenantId,
      studentUserId,
      authStudentId: req.authUser?.student_id || null,
      resolvedStudentId: studentId,
      sectionId,
    });

    if (!studentId) {
      return res.status(400).json({ error: "Missing tenant_id/student_id" });
    }

    const enrollTable = await getEnrollmentTable(db, tenantId, studentId);

    // Ensure this student is enrolled in the section
    const sectionResult = await db.query(
      `
        SELECT
          s.section_id,
          s.code AS section_code,
          s.academic_year,
          c.class_id,
          c.name AS class_name,
          c.year_level,
          subj.subject_id,
          subj.name AS subject_name
        FROM ${enrollTable} ss
        JOIN sections s
          ON s.section_id = ss.section_id
         AND s.tenant_id  = ss.tenant_id
        JOIN classes c
          ON c.class_id   = s.class_id
         AND c.tenant_id  = s.tenant_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
         AND subj.tenant_id  = s.tenant_id
        WHERE s.tenant_id   = $1
          AND s.section_id  = $2
          AND ss.student_id = $3
          AND s.is_archived = false
        LIMIT 1
      `,
      [tenantId, sectionId, studentId]
    );

    if (sectionResult.rowCount === 0) {
      return res.status(404).json({ error: "Class not found" });
    }

    const section = sectionResult.rows[0];

    const currentTerm = await getCurrentTerm(db, tenantId);
    const academicYear = currentTerm?.academic_year || null;
    const termNumber = currentTerm?.term_number ?? null;

    const slotsResult = await db.query(
      `
        SELECT
          ROW_NUMBER() OVER (
            ORDER BY st.day_of_week,
                     st.block_number
          )                             AS slot_id,
          st.day_of_week                AS weekday,
          st.block_number               AS block_number,
          $3::integer                   AS term_number,
          $4::text                      AS academic_year,
          NULL::text                    AS room,
          NULL::text                    AS notes,
          s.section_id,
          s.code                        AS section_code,
          c.class_id,
          c.name                        AS class_name,
          c.year_level,
          subj.subject_id,
          subj.name                     AS subject_name,
          pt.period_template_id,
          pt.name                       AS period_name,
          pt.start_time,
          pt.end_time
        FROM section_timetables st
        JOIN sections s
          ON s.section_id = st.section_id
         AND s.tenant_id  = st.tenant_id
        JOIN classes c
          ON c.class_id   = s.class_id
         AND c.tenant_id  = s.tenant_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
         AND subj.tenant_id  = s.tenant_id
        LEFT JOIN school_period_templates pt
          ON pt.tenant_id      = s.tenant_id
         AND pt.display_order  = st.block_number
         AND ($4::text IS NULL OR pt.academic_year = $4)
        WHERE st.tenant_id  = $1
          AND st.section_id = $2
        ORDER BY
          st.day_of_week,
          st.block_number
      `,
      [tenantId, sectionId, termNumber, academicYear]
    );

    return res.json({
      section,
      timetable_slots: slotsResult.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching student class detail:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "Failed to load class detail" });
  }
});

/**
 * GET /student/classes/:sectionId/units
 *
 * Read-only: returns units for this section (only if student is enrolled).
 */
router.get("/classes/:sectionId/units", requireStudent, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const studentUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);

    const studentId = await resolveStudentId(
      db,
      tenantId,
      studentUserId,
      req.authUser?.student_id
    );

    console.log("[studentTimetable] /student/classes/:sectionId/units ctx:", {
      tenantId,
      studentUserId,
      authStudentId: req.authUser?.student_id || null,
      resolvedStudentId: studentId,
      sectionId,
    });

    if (!studentId) {
      return res.status(400).json({ error: "Missing tenant_id/student_id" });
    }

    const enrollTable = await getEnrollmentTable(db, tenantId, studentId);

    // Ensure enrollment first
    const sectionResult = await db.query(
      `
        SELECT
          s.section_id,
          s.code AS section_code,
          s.academic_year,
          c.class_id,
          c.name AS class_name,
          c.year_level,
          subj.subject_id,
          subj.name AS subject_name
        FROM ${enrollTable} ss
        JOIN sections s
          ON s.section_id = ss.section_id
         AND s.tenant_id  = ss.tenant_id
        JOIN classes c
          ON c.class_id   = s.class_id
         AND c.tenant_id  = s.tenant_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
         AND subj.tenant_id  = s.tenant_id
        WHERE s.tenant_id   = $1
          AND s.section_id  = $2
          AND ss.student_id = $3
          AND s.is_archived = false
        LIMIT 1
      `,
      [tenantId, sectionId, studentId]
    );

    if (sectionResult.rowCount === 0) {
      return res.status(404).json({ error: "Class not found" });
    }

    const section = sectionResult.rows[0];

    const unitsResult = await db.query(
      `
        SELECT
          u.unit_id,
          u.title,
          u.section_id,
          u.tenant_id,
          u.standards_json,
          u.overview,
          u.academic_year,
          u.term_number,
          u.start_date,
          u.end_date
        FROM units u
        LEFT JOIN school_terms st
          ON st.tenant_id     = u.tenant_id
         AND st.academic_year = u.academic_year
         AND st.term_number   = u.term_number
        WHERE u.tenant_id  = $1
          AND u.section_id = $2
        ORDER BY
          st.start_date DESC NULLS LAST,
          u.start_date DESC NULLS LAST,
          u.unit_id DESC
      `,
      [tenantId, sectionId]
    );

    return res.json({
      section,
      units: unitsResult.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching student units for class:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "Failed to load units" });
  }
});

export default router;
