// routes/teacherTimetable.js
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
 * GET /teacher/classes
 *
 * Lists sections (classes) taught by this teacher.
 * Uses current school year if a current term is defined, otherwise returns all non-archived.
 *
 * Response:
 * {
 *   tenant_id,
 *   teacher_user_id,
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
 *     },
 *     ...
 *   ]
 * }
 */
router.get("/classes", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);

  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenantId,
    ]);

    // Try get the current academic year from school_terms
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

    const params = [tenantId, teacherUserId];
    const whereParts = [
      "s.tenant_id = $1",
      "s.teacher_user_id = $2",
      "s.is_archived = false",
    ];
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
      FROM sections s
      JOIN classes c
        ON c.class_id = s.class_id
       AND c.tenant_id = s.tenant_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
       AND subj.tenant_id = s.tenant_id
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
      teacher_user_id: teacherUserId,
      academic_year: academicYear,
      items: result.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching teacher classes:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "Failed to load classes" });
  }
});

/**
 * GET /teacher/timetable
 *
 * Returns all timetable slots for the logged-in teacher for the current term,
 * or all slots (non-archived sections) if no current term is flagged.
 *
 * Uses section_timetables + school_period_templates (block_number -> display_order)
 *
 * Response:
 * {
 *   tenant_id,
 *   teacher_user_id,
 *   academic_year: string | null,
 *   term_number: number | null,
 *   items: [
 *     {
 *       slot_id,
 *       weekday,          // 1-7 (Mon-Sun)
 *       block_number,     // 1-8 (P1-P8)
 *       term_number,
 *       academic_year,
 *       room,
 *       notes,
 *       section_id,
 *       section_code,
 *       class_id,
 *       class_name,
 *       year_level,
 *       subject_id,
 *       subject_name,
 *       period_template_id,
 *       period_name,
 *       start_time,
 *       end_time
 *     },
 *     ...
 *   ]
 * }
 */
router.get("/timetable", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);

  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenantId,
    ]);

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
      FROM sections s
      JOIN classes c
        ON c.class_id = s.class_id
       AND c.tenant_id = s.tenant_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
       AND subj.tenant_id = s.tenant_id
      JOIN section_timetables st
        ON st.section_id = s.section_id
       AND st.tenant_id  = s.tenant_id
      LEFT JOIN school_period_templates pt
        ON pt.tenant_id      = s.tenant_id
       AND pt.display_order  = st.block_number
       AND ($4::text IS NULL OR pt.academic_year = $4)
      WHERE s.tenant_id        = $1
        AND s.teacher_user_id  = $2
        AND s.is_archived      = false
      ORDER BY
        st.day_of_week,
        st.block_number,
        c.year_level,
        c.name,
        s.code
    `;

    const params = [tenantId, teacherUserId, termNumber, academicYear];
    const result = await db.query(sql, params);

    return res.json({
      tenant_id: tenantId,
      teacher_user_id: teacherUserId,
      academic_year: academicYear,
      term_number: termNumber,
      items: result.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching teacher timetable:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "Failed to load timetable" });
  }
});

/**
 * GET /teacher/classes/:sectionId
 *
 * Returns details for a single class/section (owned by this teacher)
 * plus its timetable slots, derived from section_timetables + period templates.
 *
 * Response:
 * {
 *   section: {
 *     section_id,
 *     section_code,
 *     academic_year,
 *     class_id,
 *     class_name,
 *     year_level,
 *     subject_id,
 *     subject_name
 *   },
 *   timetable_slots: [ ...same slot shape as /teacher/timetable... ]
 * }
 */
router.get("/classes/:sectionId", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenantId,
    ]);

    // Ensure this section belongs to this teacher and tenant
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

    if (sectionResult.rowCount === 0) {
      return res.status(404).json({ error: "Class not found" });
    }

    const section = sectionResult.rows[0];

    // Current term for academic_year / term_number fields
    const currentTerm = await getCurrentTerm(db, tenantId);
    const academicYear = currentTerm?.academic_year || null;
    const termNumber = currentTerm?.term_number ?? null;

    // Load timetable slots for this section from section_timetables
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
       AND subj.tenant_id = s.tenant_id
      LEFT JOIN school_period_templates pt
        ON pt.tenant_id      = s.tenant_id
       AND pt.display_order  = st.block_number
       AND ($4::text IS NULL OR pt.academic_year = $4)
      WHERE st.tenant_id = $1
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
    console.error("❌ Error fetching teacher class detail:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "Failed to load class detail" });
  }
});

// ---------- NEW: list units for a teacher's class/section ----------

/**
 * GET /teacher/classes/:sectionId/units
 *
 * Returns units created for this class (section), ordered from
 * most recent term/year first, then by created_at desc.
 *
 * Response:
 * {
 *   section: { ...same shape as /teacher/classes/:sectionId... },
 *   units: [
 *     {
 *       unit_id,
 *       title,
 *       academic_year,
 *       term_number,
 *       created_at,
 *       updated_at,
 *       standards_json
 *     },
 *     ...
 *   ]
 * }
 */
router.get("/classes/:sectionId/units", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenantId,
    ]);

    // Reuse the same check as the detail endpoint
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

    if (sectionResult.rowCount === 0) {
      return res.status(404).json({ error: "Class not found" });
    }

    const section = sectionResult.rows[0];

    // Pull term info if present (3 terms/year) for ordering
    const unitsResult = await db.query(
      `
        SELECT
          u.unit_id,
          u.title,
          u.section_id,
          u.tenant_id,
          u.standards_json,
          u.overview,
          u.created_at,
          u.updated_at,
          st.academic_year,
          st.term_number
        FROM units u
        LEFT JOIN school_terms st
          ON st.tenant_id = u.tenant_id
         AND st.academic_year = s.academic_year
        JOIN sections s
          ON s.section_id = u.section_id
         AND s.tenant_id  = u.tenant_id
        WHERE u.tenant_id = $1
          AND u.section_id = $2
        ORDER BY
          st.academic_year DESC NULLS LAST,
          st.term_number DESC NULLS LAST,
          u.created_at DESC
      `,
      [tenantId, sectionId]
    );

    return res.json({
      section,
      units: unitsResult.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching units for class:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "Failed to load units" });
  }
});


export default router;
