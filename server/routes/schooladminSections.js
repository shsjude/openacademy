// routes/schooladminSections.js
import express from "express";
import { requireSchoolAdmin } from "../middleware/authMiddleware.js";

const router = express.Router();

/* -----------------------------------------------------------------------
 * Shared helpers
 * ---------------------------------------------------------------------*/

/**
 * Helper to get the current tenant from the logged-in school admin.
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
 * Helper to set the current tenant in Postgres config.
 * Works with both pool and client objects (anything with .query).
 */
async function setCurrentTenant(dbOrClient, tenantId) {
  await dbOrClient.query("SELECT set_config('app.current_tenant_id', $1, false);", [
    tenantId,
  ]);
}

/**
 * Helper for pagination + search term parsing.
 */
function parsePaginationAndSearch(query) {
  const { page = 1, limit = 10, search = "" } = query;

  const pageNum = Number(page) || 1;
  const limitNum = Number(limit) || 10;
  const offset = (pageNum - 1) * limitNum;
  const searchTerm = `%${String(search).toLowerCase()}%`;

  return { pageNum, limitNum, offset, searchTerm };
}

/**
 * Helper to build consistent paginated responses.
 */
function buildPagedResponse(items, total, page, limit) {
  const totalNum = Number(total || 0);
  const totalPagesRaw = Math.ceil(totalNum / limit);
  const totalPages = totalPagesRaw > 0 ? totalPagesRaw : 1;

  return {
    items,
    total: totalNum,
    page,
    limit,
    totalPages,
  };
}

/**
 * Helper to ensure a section belongs to a tenant.
 * Throws a 404-style error if not found.
 */
async function ensureSectionForTenant(dbOrClient, sectionId, tenantId) {
  const result = await dbOrClient.query(
    `
      SELECT section_id
      FROM sections
      WHERE section_id = $1
        AND tenant_id  = $2
    `,
    [sectionId, tenantId]
  );

  if (result.rowCount === 0) {
    const err = Object.assign(new Error("Section not found for this tenant"), {
      statusCode: 404,
    });
    throw err;
  }

  return result.rows[0];
}

/**
 * Helper for inserting timetable rows (avoids duplicate code).
 * rows: [{ day_of_week, block_number }, ...]
 */
async function insertSectionTimetableRows(client, tenantId, sectionId, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return;

  const values = [];
  const params = [];
  let idx = 1;

  rows.forEach((row) => {
    values.push(`($${idx++}, $${idx++}, $${idx++}, $${idx++})`);
    params.push(tenantId, sectionId, row.day_of_week, row.block_number);
  });

  const sql = `
    INSERT INTO section_timetables (
      tenant_id,
      section_id,
      day_of_week,
      block_number
    )
    VALUES ${values.join(", ")}
    ON CONFLICT (tenant_id, section_id, day_of_week, block_number)
    DO NOTHING
  `;

  await client.query(sql, params);
}

/**
 * Determine which tenant should be treated as the "global/superadmin" subject source.
 *
 * Priority:
 *  1) Explicit env var (recommended for production determinism)
 *     - GLOBAL_SUBJECTS_TENANT_ID
 *     - SUPER_TENANT_ID
 *     - SUPERADMIN_TENANT_ID
 *  2) Auto-detect: tenant with the most subjects that have curriculum_id set,
 *     then by total subjects.
 *
 * If anything fails, falls back to the school admin's own tenant id.
 */
async function getGlobalSubjectsTenantId(db, fallbackTenantId) {
  const envId =
    process.env.GLOBAL_SUBJECTS_TENANT_ID ||
    process.env.SUPER_TENANT_ID ||
    process.env.SUPERADMIN_TENANT_ID;

  if (envId && String(envId).trim() !== "") return String(envId).trim();

  try {
    const guess = await db.query(
      `
      SELECT
        tenant_id
      FROM subjects
      GROUP BY tenant_id
      ORDER BY COUNT(curriculum_id) DESC, COUNT(*) DESC
      LIMIT 1
      `
    );

    if (guess.rowCount > 0 && guess.rows[0]?.tenant_id) {
      return guess.rows[0].tenant_id;
    }
  } catch (e) {
    // non-fatal: fallback below
    console.warn("⚠️ Failed to auto-detect global subjects tenant:", e.message);
  }

  return fallbackTenantId;
}

/* -----------------------------------------------------------------------
 * MANAGE SECTIONS (scoped to school admin's own tenant)
 * ---------------------------------------------------------------------*/

/**
 * GET /schooladmin/sections
 * ?page=1&limit=10&search=...
 */
router.get("/sections", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);

    await setCurrentTenant(db, tenant_id);

    const { pageNum, limitNum, offset, searchTerm } = parsePaginationAndSearch(
      req.query
    );

    const listRes = await db.query(
      `
      SELECT
        sec.section_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name        AS class_name,
        c.year_level  AS year_level,
        subj.subject_id,
        subj.name     AS subject_name,
        subj.code     AS subject_code,
        u.full_name   AS teacher_name,
        u.email       AS teacher_email,
        COUNT(DISTINCT e.student_id) AS student_count
      FROM sections sec
      JOIN classes c
        ON c.class_id = sec.class_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
      LEFT JOIN users u
        ON u.user_id = sec.teacher_user_id
      LEFT JOIN enrollments e
        ON e.section_id = sec.section_id
       AND e.tenant_id  = sec.tenant_id
       AND e.status     = 'ACTIVE'
      WHERE sec.tenant_id = $1
        AND (
          LOWER(sec.code) LIKE $2
          OR LOWER(c.name) LIKE $2
          OR LOWER(COALESCE(c.year_level, '')) LIKE $2
          OR LOWER(COALESCE(subj.name, '')) LIKE $2
          OR LOWER(COALESCE(u.full_name, '')) LIKE $2
          OR LOWER(COALESCE(u.email, '')) LIKE $2
        )
      GROUP BY
        sec.section_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name,
        c.year_level,
        subj.subject_id,
        subj.name,
        subj.code,
        u.full_name,
        u.email
      ORDER BY c.year_level, sec.code
      LIMIT $3 OFFSET $4
      `,
      [tenant_id, searchTerm, limitNum, offset]
    );

    const countRes = await db.query(
      `
      SELECT COUNT(*) AS total
      FROM sections sec
      JOIN classes c
        ON c.class_id = sec.class_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
      LEFT JOIN users u
        ON u.user_id = sec.teacher_user_id
      WHERE sec.tenant_id = $1
        AND (
          LOWER(sec.code) LIKE $2
          OR LOWER(c.name) LIKE $2
          OR LOWER(COALESCE(c.year_level, '')) LIKE $2
          OR LOWER(COALESCE(subj.name, '')) LIKE $2
          OR LOWER(COALESCE(u.full_name, '')) LIKE $2
          OR LOWER(COALESCE(u.email, '')) LIKE $2
        )
      `,
      [tenant_id, searchTerm]
    );

    const response = buildPagedResponse(
      listRes.rows,
      countRes.rows[0]?.total,
      pageNum,
      limitNum
    );

    return res.json(response);
  } catch (err) {
    console.error("❌ Error fetching schooladmin sections:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Database error fetching sections",
    });
  }
});

/**
 * GET /schooladmin/classes
 *
 * Classes (year_level + subject) for sections.
 */
router.get("/classes", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);

    const result = await db.query(
      `
      SELECT 
        c.class_id,
        c.tenant_id,
        c.name,
        c.year_level,
        c.subject_id,
        s.name AS subject_name,
        s.code AS subject_code
      FROM classes c
      LEFT JOIN subjects s
        ON s.subject_id = c.subject_id
      WHERE c.tenant_id = $1
      ORDER BY c.year_level, c.name
      `,
      [tenant_id]
    );

    return res.json(result.rows);
  } catch (err) {
    console.error("❌ Error fetching classes (schooladmin):", err);
    return res.status(500).json({ error: "Database error fetching classes" });
  }
});

/**
 * GET /schooladmin/sections/:sectionId
 */
router.get("/sections/:sectionId", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId } = req.params;

    await setCurrentTenant(db, tenant_id);

    const sql = `
      SELECT
        sec.section_id,
        sec.tenant_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name       AS class_name,
        c.year_level AS year_level,
        subj.subject_id,
        subj.name    AS subject_name,
        subj.code    AS subject_code,
        u.full_name  AS teacher_name,
        u.email      AS teacher_email,
        COUNT(DISTINCT e.student_id) AS student_count
      FROM sections sec
      JOIN classes c
        ON c.class_id = sec.class_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
      LEFT JOIN users u
        ON u.user_id = sec.teacher_user_id
      LEFT JOIN enrollments e
        ON e.section_id = sec.section_id
       AND e.tenant_id  = sec.tenant_id
       AND e.status     = 'ACTIVE'
      WHERE sec.section_id = $1
        AND sec.tenant_id  = $2
      GROUP BY
        sec.section_id,
        sec.tenant_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name,
        c.year_level,
        subj.subject_id,
        subj.name,
        subj.code,
        u.full_name,
        u.email
    `;

    const result = await db.query(sql, [sectionId, tenant_id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Section not found for this tenant" });
    }

    return res.json(result.rows[0]);
  } catch (err) {
    console.error("❌ Error fetching section detail (schooladmin):", err);
    return res
      .status(500)
      .json({ error: "Database error fetching section detail" });
  }
});

/**
 * GET /schooladmin/sections/:sectionId/students
 * ?page=1&limit=10&search=...
 */
router.get("/sections/:sectionId/students", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId } = req.params;

    await setCurrentTenant(db, tenant_id);

    // Ensure section exists for this tenant (shared helper).
    await ensureSectionForTenant(db, sectionId, tenant_id);

    const { pageNum, limitNum, offset, searchTerm } = parsePaginationAndSearch(
      req.query
    );

    const listSql = `
        SELECT
          e.enrollment_id,
          e.tenant_id,
          e.section_id,
          e.status,
          s.student_id,
          s.student_no,
          s.year_level,
          s.active,
          u.user_id,
          u.full_name,
          u.first_name,
          u.last_name,
          u.email,
          u.avatar_url,
          u.created_at
        FROM enrollments e
        JOIN students s
          ON s.student_id = e.student_id
         AND s.tenant_id  = e.tenant_id
        JOIN users u
          ON u.user_id    = s.user_id
         AND u.tenant_id  = s.tenant_id
        WHERE e.tenant_id = $1
          AND e.section_id = $2
          AND e.status = 'ACTIVE'
          AND (
            LOWER(u.full_name) LIKE $3
            OR LOWER(u.email) LIKE $3
            OR LOWER(COALESCE(s.student_no, '')) LIKE $3
            OR LOWER(COALESCE(s.year_level, '')) LIKE $3
          )
        ORDER BY LOWER(u.full_name) ASC, s.student_no ASC
        LIMIT $4 OFFSET $5
      `;

    const countSql = `
        SELECT COUNT(*) AS total
        FROM enrollments e
        JOIN students s
          ON s.student_id = e.student_id
         AND s.tenant_id  = e.tenant_id
        JOIN users u
          ON u.user_id    = s.user_id
         AND u.tenant_id  = s.tenant_id
        WHERE e.tenant_id = $1
          AND e.section_id = $2
          AND e.status = 'ACTIVE'
          AND (
            LOWER(u.full_name) LIKE $3
            OR LOWER(u.email) LIKE $3
            OR LOWER(COALESCE(s.student_no, '')) LIKE $3
            OR LOWER(COALESCE(s.year_level, '')) LIKE $3
          )
      `;

    const [listRes, countRes] = await Promise.all([
      db.query(listSql, [tenant_id, sectionId, searchTerm, limitNum, offset]),
      db.query(countSql, [tenant_id, sectionId, searchTerm]),
    ]);

    const response = buildPagedResponse(
      listRes.rows,
      countRes.rows[0]?.total,
      pageNum,
      limitNum
    );

    return res.json(response);
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({ error: err.message });
    }

    console.error("❌ Error fetching section students (schooladmin):", err);
    return res
      .status(500)
      .json({ error: "Database error fetching section students" });
  }
});

/**
 * POST /schooladmin/sections/:sectionId/students
 * body: { student_id }
 */
router.post("/sections/:sectionId/students", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);
  const { sectionId } = req.params;
  const { student_id } = req.body || {};

  if (!student_id) {
    return res.status(400).json({ error: "student_id is required" });
  }

  const client = await db.connect();

  try {
    await setCurrentTenant(client, tenant_id);
    await client.query("BEGIN");

    const secRes = await client.query(
      `
        SELECT section_id, tenant_id, code
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
        `,
      [sectionId, tenant_id]
    );

    if (secRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Section not found for this tenant" });
    }

    const stuRes = await client.query(
      `
        SELECT student_id, tenant_id, active
        FROM students
        WHERE student_id = $1
          AND tenant_id  = $2
        `,
      [student_id, tenant_id]
    );

    if (stuRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Invalid student_id for this tenant" });
    }

    const enrRes = await client.query(
      `
        SELECT enrollment_id, status
        FROM enrollments
        WHERE tenant_id  = $1
          AND section_id = $2
          AND student_id = $3
        `,
      [tenant_id, sectionId, student_id]
    );

    if (enrRes.rowCount > 0) {
      const existing = enrRes.rows[0];
      if (existing.status === "ACTIVE") {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "Student is already actively enrolled in this section",
        });
      }

      const updated = await client.query(
        `
          UPDATE enrollments
          SET status = 'ACTIVE'
          WHERE enrollment_id = $1
          RETURNING enrollment_id, tenant_id, section_id, student_id, status
          `,
        [existing.enrollment_id]
      );

      await client.query("COMMIT");
      return res.json({
        enrollment: updated.rows[0],
        message: "Enrollment reactivated",
      });
    }

    const insert = await client.query(
      `
        INSERT INTO enrollments (tenant_id, section_id, student_id, status)
        VALUES ($1, $2, $3, 'ACTIVE')
        RETURNING enrollment_id, tenant_id, section_id, student_id, status
        `,
      [tenant_id, sectionId, student_id]
    );

    await client.query("COMMIT");
    return res.status(201).json({
      enrollment: insert.rows[0],
      message: "Student enrolled in section",
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error enrolling student in section (schooladmin):", err);

    if (err.code === "23505") {
      return res.status(409).json({
        error: "Student already enrolled in this section",
      });
    }

    return res.status(500).json({ error: "Failed to enroll student in section" });
  } finally {
    client.release();
  }
});

/**
 * DELETE /schooladmin/sections/:sectionId/students/:studentId
 *
 * Soft-drop: mark enrollment INACTIVE.
 */
router.delete(
  "/sections/:sectionId/students/:studentId",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId, studentId } = req.params;
    const client = await db.connect();

    try {
      await setCurrentTenant(client, tenant_id);
      await client.query("BEGIN");

      const secRes = await client.query(
        `
        SELECT section_id
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
        `,
        [sectionId, tenant_id]
      );

      if (secRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Section not found for this tenant" });
      }

      const stuRes = await client.query(
        `
        SELECT student_id
        FROM students
        WHERE student_id = $1
          AND tenant_id  = $2
        `,
        [studentId, tenant_id]
      );

      if (stuRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Invalid student_id for this tenant" });
      }

      const enrRes = await client.query(
        `
        UPDATE enrollments
        SET status = 'INACTIVE'
        WHERE tenant_id  = $1
          AND section_id = $2
          AND student_id = $3
          AND status     = 'ACTIVE'
        RETURNING enrollment_id, tenant_id, section_id, student_id, status
        `,
        [tenant_id, sectionId, studentId]
      );

      if (enrRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({
          error: "Active enrollment not found for this student in this section",
        });
      }

      await client.query("COMMIT");

      return res.json({
        success: true,
        message: "Student removed from section",
        enrollment: enrRes.rows[0],
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("❌ Error removing student from section (schooladmin):", err);
      return res.status(500).json({ error: "Failed to remove student from section" });
    } finally {
      client.release();
    }
  }
);

/**
 * POST /schooladmin/sections
 *
 * body: {
 *   class_id?,
 *   code,
 *   teacher_user_id,
 *   year_level,
 *   subject_id?,
 *   timetable_blocks?: [
 *     { day_of_week: 1-7, block_number: 1-n }, ...
 *   ]
 * }
 *
 * A "section" is a specific offering of a class (year_level + subject)
 * taught by a teacher at particular timetable blocks.
 */
router.post("/sections", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);

  let { class_id, code, teacher_user_id, year_level, subject_id, timetable_blocks } =
    req.body || {};

  console.log("▶ POST /schooladmin/sections body:", req.body);

  try {
    if (!code || !teacher_user_id) {
      return res.status(400).json({
        error: "code and teacher_user_id are required",
      });
    }

    code = String(code).trim().toUpperCase();
    if (!code) {
      return res.status(400).json({ error: "Section code cannot be empty" });
    }

    year_level = year_level ? String(year_level).trim() : "";
    if (!year_level) {
      return res
        .status(400)
        .json({ error: "year_level is required (e.g. G6, G10)" });
    }

    if (!subject_id || String(subject_id).trim() === "") {
      subject_id = null;
    }

    // Clean timetable blocks payload, deduplicate per day/block, and validate
    let cleanedBlocks = [];
    if (Array.isArray(timetable_blocks)) {
      const seen = new Set();
      const errors = [];

      timetable_blocks.forEach((raw, idx) => {
        if (!raw) return;

        let day = raw.day_of_week;
        let block = raw.block_number ?? raw.block ?? raw.period;

        day =
          typeof day === "number" ? day : parseInt(String(day).trim(), 10) || NaN;
        block =
          typeof block === "number"
            ? block
            : parseInt(String(block).trim(), 10) || NaN;

        if (!Number.isInteger(day) || day < 1 || day > 7) {
          errors.push(
            `Row ${idx + 1}: day_of_week must be an integer between 1 and 7`
          );
          return;
        }

        if (!Number.isInteger(block) || block < 1) {
          errors.push(`Row ${idx + 1}: block_number must be a positive integer`);
          return;
        }

        const key = `${day}-${block}`;
        if (seen.has(key)) return;
        seen.add(key);

        cleanedBlocks.push({ day_of_week: day, block_number: block });
      });

      if (errors.length > 0) {
        return res.status(400).json({
          error: "Invalid timetable_blocks payload",
          details: errors,
        });
      }
    }

    const client = await db.connect();

    try {
      await setCurrentTenant(client, tenant_id);
      await client.query("BEGIN");

      // Validate teacher
      const teacherRes = await client.query(
        `
        SELECT user_id, role, full_name, email
        FROM users
        WHERE user_id = $1
          AND tenant_id = $2
        `,
        [teacher_user_id, tenant_id]
      );
      if (teacherRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Invalid teacher_user_id for this tenant" });
      }
      const teacherRow = teacherRes.rows[0];
      const role = (teacherRow.role || "").toUpperCase();
      if (role !== "TEACHER") {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "Assigned teacher_user_id must belong to a TEACHER user",
        });
      }

      // Unique code per tenant
      const exists = await client.query(
        `
        SELECT 1
        FROM sections
        WHERE tenant_id = $1
          AND code = $2
        `,
        [tenant_id, code]
      );
      if (exists.rowCount > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "A section with that code already exists for this tenant",
        });
      }

      // Ensure class_id (either provided or auto-created)
      if (!class_id) {
        if (subject_id) {
          // Subject-linked class
          const subjRes = await client.query(
            `
            SELECT subject_id, code, name
            FROM subjects
            WHERE subject_id = $1
            `,
            [subject_id]
          );
          if (subjRes.rowCount === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({ error: "Invalid subject_id" });
          }
          const subj = subjRes.rows[0];
          const className = `${year_level} - ${subj.code}`;

          const existingClass = await client.query(
            `
            SELECT class_id
            FROM classes
            WHERE tenant_id = $1
              AND year_level = $2
              AND subject_id = $3
            LIMIT 1
            `,
            [tenant_id, year_level, subject_id]
          );

          if (existingClass.rowCount > 0) {
            class_id = existingClass.rows[0].class_id;
          } else {
            const inserted = await client.query(
              `
              INSERT INTO classes (tenant_id, name, year_level, subject_id)
              VALUES ($1, $2, $3, $4)
              RETURNING class_id
              `,
              [tenant_id, className, year_level, subject_id]
            );
            class_id = inserted.rows[0].class_id;
          }
        } else {
          // Homeroom (no subject)
          const className = `${year_level} Homeroom`;

          const existingClass = await client.query(
            `
            SELECT class_id
            FROM classes
            WHERE tenant_id = $1
              AND year_level = $2
              AND subject_id IS NULL
            LIMIT 1
            `,
            [tenant_id, year_level]
          );

          if (existingClass.rowCount > 0) {
            class_id = existingClass.rows[0].class_id;
          } else {
            const inserted = await client.query(
              `
              INSERT INTO classes (tenant_id, name, year_level, subject_id)
              VALUES ($1, $2, $3, NULL)
              RETURNING class_id
              `,
              [tenant_id, className, year_level]
            );
            class_id = inserted.rows[0].class_id;
          }
        }
      } else {
        // Validate provided class_id is for this tenant
        const classRes = await client.query(
          `
          SELECT class_id, tenant_id, name, year_level
          FROM classes
          WHERE class_id = $1
            AND tenant_id = $2
          `,
          [class_id, tenant_id]
        );
        if (classRes.rowCount === 0) {
          await client.query("ROLLBACK");
          return res.status(400).json({ error: "Invalid class_id for this tenant" });
        }
      }

      const sectionInsert = await client.query(
        `
        INSERT INTO sections (tenant_id, class_id, teacher_user_id, code)
        VALUES ($1, $2, $3, $4)
        RETURNING section_id, tenant_id, class_id, teacher_user_id, code
        `,
        [tenant_id, class_id, teacher_user_id, code]
      );

      const section = sectionInsert.rows[0];

      if (cleanedBlocks.length > 0) {
        await insertSectionTimetableRows(client, tenant_id, section.section_id, cleanedBlocks);
      }

      await client.query("COMMIT");

      return res.status(201).json({
        ...section,
        timetable_blocks: cleanedBlocks,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(
        "❌ Error creating section (with timetable, schooladmin):",
        err.code,
        err.message,
        err.detail
      );
      return res.status(500).json({
        error: err.message || "Failed to create section",
      });
    } finally {
      client.release();
    }
  } catch (outerErr) {
    console.error("❌ Outer error creating section (schooladmin):", outerErr);
    return res.status(500).json({ error: outerErr.message || "Failed to create section" });
  }
});

/**
 * GET /schooladmin/sections/:sectionId/timetable
 */
router.get("/sections/:sectionId/timetable", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId } = req.params;

    await setCurrentTenant(db, tenant_id);

    await ensureSectionForTenant(db, sectionId, tenant_id);

    const ttRes = await db.query(
      `
        SELECT day_of_week, block_number
        FROM section_timetables
        WHERE tenant_id = $1
          AND section_id = $2
        ORDER BY day_of_week, block_number
        `,
      [tenant_id, sectionId]
    );

    const blocksByDay = {};
    for (const row of ttRes.rows) {
      const dayKey = String(row.day_of_week);
      if (!blocksByDay[dayKey]) blocksByDay[dayKey] = [];
      blocksByDay[dayKey].push(row.block_number);
    }

    return res.json({
      tenant_id,
      section_id: sectionId,
      blocksByDay,
    });
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({ error: err.message });
    }

    console.error("❌ Error fetching section timetable (schooladmin):", err);
    return res
      .status(500)
      .json({ error: "Database error fetching section timetable" });
  }
});

/**
 * PUT /schooladmin/sections/:sectionId/timetable
 * body: { blocksByDay: { "1": [1,2,3], "2": [1,4], ... } }
 */
router.put("/sections/:sectionId/timetable", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);
  const { sectionId } = req.params;
  let { blocksByDay } = req.body || {};

  if (!blocksByDay || typeof blocksByDay !== "object") {
    return res
      .status(400)
      .json({ error: "blocksByDay object is required in request body" });
  }

  const client = await db.connect();

  try {
    await setCurrentTenant(client, tenant_id);
    await client.query("BEGIN");

    await ensureSectionForTenant(client, sectionId, tenant_id);

    // Clear existing rows
    await client.query(
      `
        DELETE FROM section_timetables
        WHERE tenant_id = $1
          AND section_id = $2
        `,
      [tenant_id, sectionId]
    );

    // Build rows from blocksByDay and reuse the shared insert helper
    const rows = [];
    for (const [dayKey, blocks] of Object.entries(blocksByDay)) {
      const day = parseInt(dayKey, 10);

      if (!Number.isInteger(day) || day < 1 || day > 7) {
        console.warn(`Skipping invalid day_of_week '${dayKey}' in timetable payload`);
        continue;
      }

      if (!Array.isArray(blocks)) continue;

      for (const rawBlock of blocks) {
        const blockNumber = parseInt(String(rawBlock), 10);

        if (!Number.isInteger(blockNumber) || blockNumber < 1) {
          console.warn(`Skipping invalid block_number '${rawBlock}' for day ${day}`);
          continue;
        }

        rows.push({ day_of_week: day, block_number: blockNumber });
      }
    }

    await insertSectionTimetableRows(client, tenant_id, sectionId, rows);

    await client.query("COMMIT");

    return res.json({
      success: true,
      tenant_id,
      section_id: sectionId,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error saving section timetable (schooladmin):", err);
    return res.status(500).json({ error: "Failed to save section timetable" });
  } finally {
    client.release();
  }
});

/**
 * GET /schooladmin/period-templates
 * ?academic_year=...
 */
router.get("/period-templates", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { academic_year } = req.query;

    if (!academic_year || String(academic_year).trim() === "") {
      return res.status(400).json({
        error: "academic_year is required (e.g. 2024/2025)",
      });
    }

    await setCurrentTenant(db, tenant_id);

    const result = await db.query(
      `
        SELECT
          period_template_id,
          tenant_id,
          academic_year,
          name,
          display_order,
          start_time::text AS start_time,
          end_time::text   AS end_time,
          is_break,
          created_at,
          updated_at
        FROM school_period_templates
        WHERE tenant_id = $1
          AND academic_year = $2
        ORDER BY display_order, start_time
        `,
      [tenant_id, academic_year]
    );

    return res.json({
      tenant_id,
      academic_year,
      templates: result.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching period templates (schooladmin):", err);
    return res
      .status(500)
      .json({ error: "Database error fetching period templates" });
  }
});

/**
 * PUT /schooladmin/period-templates
 */
router.put("/period-templates", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);
  let { academic_year, templates } = req.body || {};

  try {
    academic_year = String(academic_year || "").trim();
    if (!academic_year) {
      return res.status(400).json({
        error: "academic_year is required (e.g. 2024/2025)",
      });
    }

    if (!Array.isArray(templates)) {
      return res.status(400).json({
        error: "templates must be an array",
      });
    }

    const cleaned = [];
    const seenOrders = new Set();
    const errors = [];

    templates.forEach((raw, idx) => {
      if (!raw) return;

      let { name, display_order, start_time, end_time, is_break } = raw;

      name = String(name || "").trim();
      const order =
        typeof display_order === "number"
          ? display_order
          : parseInt(String(display_order || "").trim(), 10);

      const start = String(start_time || "").trim();
      const end = String(end_time || "").trim();
      const breakFlag = Boolean(is_break);

      if (!name) {
        errors.push(`Row ${idx + 1}: name is required (e.g. "Block 1")`);
      }

      if (!Number.isInteger(order) || order < 1) {
        errors.push(`Row ${idx + 1}: display_order must be a positive integer`);
      } else if (seenOrders.has(order)) {
        errors.push(
          `Row ${idx + 1}: duplicate display_order ${order} in templates payload`
        );
      } else {
        seenOrders.add(order);
      }

      if (!start) {
        errors.push(`Row ${idx + 1}: start_time is required (e.g. "08:00")`);
      }
      if (!end) {
        errors.push(`Row ${idx + 1}: end_time is required (e.g. "08:45")`);
      }

      cleaned.push({
        name,
        display_order: order,
        start_time: start,
        end_time: end,
        is_break: breakFlag,
      });
    });

    if (errors.length > 0) {
      return res.status(400).json({
        error: "Invalid templates payload",
        details: errors,
      });
    }

    const client = await db.connect();

    try {
      await setCurrentTenant(client, tenant_id);
      await client.query("BEGIN");

      await client.query(
        `
          DELETE FROM school_period_templates
          WHERE tenant_id = $1
            AND academic_year = $2
          `,
        [tenant_id, academic_year]
      );

      if (cleaned.length > 0) {
        const values = [];
        const params = [];
        let idx = 1;

        cleaned.forEach((tpl) => {
          values.push(
            `($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++})`
          );
          params.push(
            tenant_id,
            academic_year,
            tpl.name,
            tpl.display_order,
            tpl.start_time,
            tpl.end_time,
            tpl.is_break
          );
        });

        await client.query(
          `
            INSERT INTO school_period_templates (
              tenant_id,
              academic_year,
              name,
              display_order,
              start_time,
              end_time,
              is_break
            )
            VALUES ${values.join(", ")}
            `,
          params
        );
      }

      const result = await client.query(
        `
          SELECT
            period_template_id,
            tenant_id,
            academic_year,
            name,
            display_order,
            start_time::text AS start_time,
            end_time::text   AS end_time,
            is_break,
            created_at,
            updated_at
          FROM school_period_templates
          WHERE tenant_id = $1
            AND academic_year = $2
          ORDER BY display_order, start_time
          `,
        [tenant_id, academic_year]
      );

      await client.query("COMMIT");

      return res.json({
        tenant_id,
        academic_year,
        templates: result.rows,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(
        "❌ Error saving period templates (schooladmin):",
        err.code,
        err.message,
        err.detail
      );

      if (err.code === "23505") {
        return res.status(409).json({
          error:
            "Duplicate period display_order or name for this tenant and academic year",
        });
      }

      return res.status(500).json({ error: "Failed to save period templates" });
    } finally {
      client.release();
    }
  } catch (outerErr) {
    console.error("❌ Outer error saving period templates (schooladmin):", outerErr);
    return res.status(500).json({
      error: outerErr.message || "Failed to save period templates",
    });
  }
});

/**
 * GET /schooladmin/teachers/:userId/timetable
 *
 * Teacher timetable (sections + blocks).
 */
router.get("/teachers/:userId/timetable", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);
  const { userId } = req.params;

  try {
    await setCurrentTenant(db, tenant_id);

    const sql = `
        SELECT
          u.user_id              AS teacher_user_id,
          u.full_name            AS teacher_name,
          u.email                AS teacher_email,
          st.day_of_week,
          CASE st.day_of_week
            WHEN 1 THEN 'Monday'
            WHEN 2 THEN 'Tuesday'
            WHEN 3 THEN 'Wednesday'
            WHEN 4 THEN 'Thursday'
            WHEN 5 THEN 'Friday'
            WHEN 6 THEN 'Saturday'
            WHEN 7 THEN 'Sunday'
          END                    AS day_name,
          st.block_number,
          sec.section_id,
          sec.code               AS section_code,
          c.class_id,
          c.name                 AS class_name,
          c.year_level,
          subj.subject_id,
          subj.code              AS subject_code,
          subj.name              AS subject_name
        FROM users u
        JOIN sections sec
          ON sec.teacher_user_id = u.user_id
         AND sec.tenant_id       = u.tenant_id
        JOIN classes c
          ON c.class_id = sec.class_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
        JOIN section_timetables st
          ON st.section_id  = sec.section_id
         AND st.tenant_id   = sec.tenant_id
        WHERE u.tenant_id = $1
          AND u.user_id   = $2
        ORDER BY
          st.day_of_week,
          st.block_number,
          c.year_level,
          sec.code
      `;

    const result = await db.query(sql, [tenant_id, userId]);

    return res.json({
      teacher: result.rows[0]
        ? {
            user_id: result.rows[0].teacher_user_id,
            full_name: result.rows[0].teacher_name,
            email: result.rows[0].teacher_email,
          }
        : null,
      items: result.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching teacher timetable (schooladmin):", err);
    return res.status(500).json({ error: "Failed to load teacher timetable" });
  }
});

/**
 * GET /schooladmin/students/:studentId/timetable
 *
 * Student timetable (sections + blocks).
 */
router.get(
  "/students/:studentId/timetable",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { studentId } = req.params;

    try {
      await setCurrentTenant(db, tenant_id);

      const studentResult = await db.query(
        `
        SELECT
          s.student_id,
          s.user_id,
          s.student_no,
          s.year_level,
          u.full_name,
          u.email
        FROM students s
        JOIN users u
          ON u.user_id   = s.user_id
         AND u.tenant_id = s.tenant_id
        WHERE s.tenant_id = $1
          AND s.student_id = $2
        `,
        [tenant_id, studentId]
      );

      if (studentResult.rowCount === 0) {
        return res.status(404).json({ error: "Student not found" });
      }

      const student = studentResult.rows[0];

      const timetableResult = await db.query(
        `
        SELECT
          st.day_of_week,
          CASE st.day_of_week
            WHEN 1 THEN 'Monday'
            WHEN 2 THEN 'Tuesday'
            WHEN 3 THEN 'Wednesday'
            WHEN 4 THEN 'Thursday'
            WHEN 5 THEN 'Friday'
            WHEN 6 THEN 'Saturday'
            WHEN 7 THEN 'Sunday'
          END AS day_name,
          st.block_number,
          sec.section_id,
          sec.code         AS section_code,
          c.class_id,
          c.name           AS class_name,
          c.year_level,
          subj.subject_id,
          subj.code        AS subject_code,
          subj.name        AS subject_name
        FROM students s
        JOIN enrollments e
          ON e.student_id = s.student_id
         AND e.tenant_id  = s.tenant_id
         AND e.status     = 'ACTIVE'
        JOIN sections sec
          ON sec.section_id = e.section_id
         AND sec.tenant_id  = e.tenant_id
        JOIN classes c
          ON c.class_id = sec.class_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
        JOIN section_timetables st
          ON st.section_id  = sec.section_id
         AND st.tenant_id   = sec.tenant_id
        WHERE s.tenant_id  = $1
          AND s.student_id = $2
        ORDER BY
          st.day_of_week,
          st.block_number,
          c.year_level,
          sec.code
        `,
        [tenant_id, studentId]
      );

      return res.json({
        student,
        items: timetableResult.rows,
      });
    } catch (err) {
      console.error(
        "GET /schooladmin/students/:studentId/timetable error:",
        err.code,
        err.message
      );
      return res.status(500).json({ error: "Failed to load student timetable" });
    }
  }
);

/**
 * DELETE /schooladmin/sections/:sectionId
 *
 * Delete a section (fails if FK in use).
 */
router.delete("/sections/:sectionId", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);
  const { sectionId } = req.params;

  try {
    const result = await db.query(
      `
        DELETE FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
        RETURNING section_id, code
        `,
      [sectionId, tenant_id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Section not found" });
    }

    return res.json({
      success: true,
      message: `Section ${result.rows[0].code} deleted`,
    });
  } catch (err) {
    console.error("❌ Error deleting section (schooladmin):", err);

    if (err.code === "23503") {
      return res.status(400).json({
        error:
          "Section cannot be deleted because it is referenced by enrollments, attendance, tasks, or units. Remove or reassign those records first.",
        code: "FK_IN_USE",
      });
    }

    return res.status(500).json({ error: "Failed to delete section" });
  }
});

/**
 * GET /schooladmin/global-subjects
 * Same output as /superadmin/global-subjects
 * Optional: ?curriculum_id=...
 */
router.get("/global-subjects", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const { curriculum_id } = req.query;

    const params = [];
    let whereClause = "";

    if (curriculum_id) {
      whereClause = "WHERE c.curriculum_id = $1";
      params.push(curriculum_id);
    }

    const sql = `
      SELECT DISTINCT ON (c.name, c.version, s.code, s.name)
        s.subject_id,
        s.code AS code,
        s.name AS name,
        c.curriculum_id,
        c.name   AS curriculum_name,
        c.version AS curriculum_version
      FROM subjects s
      JOIN curriculums c
        ON s.curriculum_id = c.curriculum_id
      ${whereClause}
      ORDER BY
        c.name,
        c.version,
        s.code,
        s.name,
        s.subject_id
    `;

    const result = await db.query(sql, params);
    return res.json(result.rows);
  } catch (err) {
    console.error("❌ Error fetching schooladmin global subjects:", err);
    return res.status(500).json({ error: "Database error fetching global subjects" });
  }
});

// -----------------------------------------------------------------------
// STUDENT PROFILE (scoped to school admin's tenant)
// -----------------------------------------------------------------------

router.get("/students/:studentId/profile", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { studentId } = req.params;

  try {
    await setCurrentTenant(db, tenantId);

    // 1) Load student + user info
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
        JOIN classes c
          ON c.class_id     = sec.class_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
        LEFT JOIN users tu
          ON tu.user_id     = sec.teacher_user_id
         AND tu.tenant_id   = sec.tenant_id
        WHERE e.tenant_id = $1
          AND e.student_id = $2
          AND e.status     = 'ACTIVE'
        ORDER BY c.year_level, sec.code
        `,
      [tenantId, studentId]
    );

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
        WHERE a.tenant_id = $1
          AND a.student_id = $2
        ORDER BY a.date DESC
        LIMIT 100
        `,
      [tenantId, studentId]
    );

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
        JOIN classes c
          ON c.class_id     = sec.class_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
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
    console.error("❌ Error fetching schooladmin student profile:", err);
    return res.status(500).json({ error: "Failed to load student profile" });
  }
});

/**
 * GET /schooladmin/sections/:sectionId/overview
 * Used by SectionOverview.jsx
 */
router.get("/sections/:sectionId/overview", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { sectionId } = req.params;

  try {
    await setCurrentTenant(db, tenantId);

    // Section basics (match YOUR schema naming from earlier code)
    const secRes = await db.query(
      `
      SELECT
        sec.section_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name       AS class_name,
        c.year_level AS year_level,
        subj.subject_id,
        subj.code    AS subject_code,
        subj.name    AS subject_name,
        u.full_name  AS teacher_name,
        COUNT(DISTINCT e.student_id) AS student_count
      FROM sections sec
      JOIN classes c
        ON c.class_id = sec.class_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
      LEFT JOIN users u
        ON u.user_id = sec.teacher_user_id
      LEFT JOIN enrollments e
        ON e.section_id = sec.section_id
       AND e.tenant_id  = sec.tenant_id
       AND e.status     = 'ACTIVE'
      WHERE sec.tenant_id = $1
        AND sec.section_id = $2::uuid
      GROUP BY
        sec.section_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name,
        c.year_level,
        subj.subject_id,
        subj.code,
        subj.name,
        u.full_name
      LIMIT 1
      `,
      [tenantId, sectionId]
    );

    if (secRes.rowCount === 0) {
      return res.status(404).json({ error: "Section not found" });
    }

    // Counts
    const [unitsCountRes, tasksCountRes] = await Promise.all([
      db.query(
        `
        SELECT COUNT(*)::int AS n
        FROM units
        WHERE tenant_id = $1
          AND section_id = $2::uuid
        `,
        [tenantId, sectionId]
      ),
      db.query(
        `
        SELECT COUNT(*)::int AS n
        FROM tasks
        WHERE tenant_id = $1
          AND section_id = $2::uuid
        `,
        [tenantId, sectionId]
      ),
    ]);

    return res.json({
      section: secRes.rows[0],
      counts: {
        units: unitsCountRes.rows?.[0]?.n ?? 0,
        tasks: tasksCountRes.rows?.[0]?.n ?? 0,
      },
    });
  } catch (err) {
    console.error("❌ GET /schooladmin/sections/:sectionId/overview:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load section overview",
    });
  }
});


/**
 * GET /schooladmin/sections/:sectionId/tasks?page&limit&search
 * Used by SectionOverview.jsx
 */
router.get("/sections/:sectionId/tasks", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { sectionId } = req.params;

  // --- hard guard: avoid "::uuid" crash ---
  const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!UUID_RE.test(String(sectionId || ""))) {
    return res.status(400).json({ error: "Invalid sectionId" });
  }

  // --- pagination + search (safe defaults) ---
  const pageNumRaw = Number(req.query.page);
  const limitNumRaw = Number(req.query.limit);

  const pageNum = Number.isFinite(pageNumRaw) && pageNumRaw > 0 ? Math.floor(pageNumRaw) : 1;
  const limitNum =
    Number.isFinite(limitNumRaw) && limitNumRaw > 0 ? Math.min(Math.floor(limitNumRaw), 100) : 20;

  const offset = (pageNum - 1) * limitNum;

  const rawSearch = (req.query.search ?? "").toString().trim();
  // Always a valid LIKE/ILIKE pattern (never undefined)
  const searchPattern = rawSearch
    ? `%${rawSearch.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`
    : `%`;

  try {
    await setCurrentTenant(db, tenantId);

    // Ensure section exists for this tenant
    await ensureSectionForTenant(db, sectionId, tenantId);

    // ✅ tasks table has NO updated_at in your schema, so do NOT reference it
    const listRes = await db.query(
      `
      SELECT
        t.task_id,
        t.title,
        t.type,
        t.weight,
        t.due_at,
        t.created_at,
        t.unit_id,
        t.standard_id,
        t.strand_id
      FROM tasks t
      WHERE t.tenant_id = $1
        AND t.section_id = $2::uuid
        AND (
          COALESCE(t.title,'') ILIKE $3 ESCAPE '\\'
          OR COALESCE(t.type,'')  ILIKE $3 ESCAPE '\\'
        )
      ORDER BY
        COALESCE(t.due_at, t.created_at) DESC NULLS LAST,
        t.created_at DESC
      LIMIT $4 OFFSET $5
      `,
      [tenantId, sectionId, searchPattern, limitNum, offset]
    );

    const countRes = await db.query(
      `
      SELECT COUNT(*)::int AS total
      FROM tasks t
      WHERE t.tenant_id = $1
        AND t.section_id = $2::uuid
        AND (
          COALESCE(t.title,'') ILIKE $3 ESCAPE '\\'
          OR COALESCE(t.type,'')  ILIKE $3 ESCAPE '\\'
        )
      `,
      [tenantId, sectionId, searchPattern]
    );

    return res.json(
      buildPagedResponse(listRes.rows, countRes.rows?.[0]?.total ?? 0, pageNum, limitNum)
    );
  } catch (err) {
    console.error("❌ GET /schooladmin/sections/:sectionId/tasks:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load tasks",
    });
  }
});



export default router;
