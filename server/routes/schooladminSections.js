// server/routes/schooladminSections.js
import express from "express";
import { S3Client, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { requireSchoolAdmin } from "../middleware/authMiddleware.js";

const router = express.Router();

/* -----------------------------------------------------------------------
 * Shared helpers (KEEP)
 * ---------------------------------------------------------------------*/

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  await dbOrClient.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);
}

/**
 * Helper for pagination + search term parsing.
 */
function parsePaginationAndSearch(query) {
  const { page = 1, limit = 10, search = "" } = query;

  const pageNumRaw = Number(page);
  const limitNumRaw = Number(limit);

  const pageNum = Number.isFinite(pageNumRaw) && pageNumRaw > 0 ? Math.floor(pageNumRaw) : 1;
  const limitNum = Number.isFinite(limitNumRaw) && limitNumRaw > 0 ? Math.min(Math.floor(limitNumRaw), 100) : 10;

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
    items: items || [],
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
  if (!UUID_RE.test(String(sectionId || ""))) {
    throw Object.assign(new Error("Invalid sectionId"), { statusCode: 400 });
  }

  const result = await dbOrClient.query(
    `
      SELECT section_id
      FROM sections
      WHERE section_id = $1::uuid
        AND tenant_id  = $2::uuid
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
      SELECT tenant_id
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
    console.warn("⚠️ Failed to auto-detect global subjects tenant:", e.message);
  }

  return fallbackTenantId;
}

/* -----------------------------------------------------------------------
 * NEW: Submission streaming helpers (S3 Range-capable)
 * (added without removing any existing routes)
 * ---------------------------------------------------------------------*/

function sanitizeFilename(name) {
  const raw = String(name || "file").trim() || "file";
  return raw
    .replace(/[/\\]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/[^\w.\- ()]/g, "_")
    .slice(0, 180);
}

const getSubmissionBucket = () => process.env.AWS_AVATAR_BUCKET || "";
const getSubmissionRegion = () =>
  process.env.AWS_AVATAR_REGION || process.env.AWS_REGION || "us-east-1";

let _s3SchoolAdmin = null;
function getS3SchoolAdmin() {
  if (_s3SchoolAdmin) return _s3SchoolAdmin;
  _s3SchoolAdmin = new S3Client({ region: getSubmissionRegion() });
  console.log("[schooladmin/submissions] S3 client init", {
    region: getSubmissionRegion(),
    bucket: getSubmissionBucket() || "(missing)",
  });
  return _s3SchoolAdmin;
}

const isNodeReadableStream = (x) => x && typeof x.pipe === "function" && typeof x.on === "function";

async function streamToBuffer(stream) {
  return await new Promise((resolve, reject) => {
    const chunks = [];
    stream.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
}

function parseRange(rangeHeader, totalLength) {
  if (!rangeHeader || !/^bytes=/i.test(rangeHeader)) return null;
  if (!Number.isFinite(totalLength) || totalLength <= 0) return null;

  const raw = String(rangeHeader).replace(/bytes=/i, "").trim();
  const [aRaw, bRaw] = raw.split("-");
  const a = aRaw === "" ? NaN : Number(aRaw);
  const b = bRaw === "" ? NaN : Number(bRaw);

  let start = a;
  let end = b;

  // bytes=-500
  if (!Number.isFinite(start) && Number.isFinite(end)) {
    const size = Math.max(0, end);
    start = Math.max(0, totalLength - size);
    end = totalLength - 1;
    return { start, end };
  }

  // bytes=500-
  if (Number.isFinite(start) && !Number.isFinite(end)) {
    if (start < 0 || start >= totalLength) return null;
    end = totalLength - 1;
    return { start, end };
  }

  // bytes=500-999
  if (Number.isFinite(start) && Number.isFinite(end)) {
    if (start < 0 || start >= totalLength) return null;
    if (end < start) return null;
    end = Math.min(end, totalLength - 1);
    return { start, end };
  }

  return null;
}

async function streamS3ObjectToResRangeCapable({
  res,
  bucket,
  key,
  contentType,
  fileName,
  disposition, // "inline" | "attachment"
  rangeHeader,
  method,
}) {
  const s3 = getS3SchoolAdmin();

  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "private, max-age=0, must-revalidate");

  const safeName = sanitizeFilename(fileName || "submission");
  const disp = disposition === "inline" ? "inline" : "attachment";
  res.setHeader("Content-Disposition", `${disp}; filename="${safeName}"`);
  if (contentType) res.setHeader("Content-Type", contentType);

  if (String(method || "GET").toUpperCase() === "HEAD") {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    const total = Number(head?.ContentLength || 0) || 0;
    res.setHeader("Content-Length", String(total));
    return res.status(200).end();
  }

  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  const totalLength = Number(head?.ContentLength || 0) || 0;

  const r = parseRange(rangeHeader, totalLength);

  if (!r) {
    res.status(200);
    res.setHeader("Content-Length", String(totalLength));
    const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));

    if (!obj?.Body) return res.status(404).json({ error: "S3 object body missing" });

    if (isNodeReadableStream(obj.Body)) {
      obj.Body.pipe(res);
      return;
    }

    const buf = Buffer.isBuffer(obj.Body) ? obj.Body : await streamToBuffer(obj.Body);
    res.end(buf);
    return;
  }

  const { start, end } = r;
  const partLength = end - start + 1;

  res.status(206);
  res.setHeader("Content-Range", `bytes ${start}-${end}/${totalLength}`);
  res.setHeader("Content-Length", String(partLength));

  const obj = await s3.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      Range: `bytes=${start}-${end}`,
    })
  );

  if (!obj?.Body) return res.status(404).json({ error: "S3 object body missing" });

  if (isNodeReadableStream(obj.Body)) {
    obj.Body.pipe(res);
    return;
  }

  const buf = Buffer.isBuffer(obj.Body) ? obj.Body : await streamToBuffer(obj.Body);
  res.end(buf);
}

/* -----------------------------------------------------------------------
 * NEW: schema-safe roster fields (prevents student-name column mismatches)
 * ---------------------------------------------------------------------*/

const _columnCache = new Map(); // `${schema}.${table}` -> Set(columns)

async function getTableColumns(db, tableName, schema = "public") {
  const key = `${schema}.${tableName}`;
  if (_columnCache.has(key)) return _columnCache.get(key);

  const q = await db.query(
    `
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = $1
      AND table_name   = $2
    `,
    [schema, tableName]
  );

  const cols = new Set((q.rows || []).map((r) => String(r.column_name || "").toLowerCase()));
  _columnCache.set(key, cols);
  return cols;
}

function colExists(colsSet, colName) {
  return colsSet && colsSet.has(String(colName || "").toLowerCase());
}

async function buildRosterSelectSQL(db) {
  const usersCols = await getTableColumns(db, "users");
  const studentsCols = await getTableColumns(db, "students");

  const uFullName = colExists(usersCols, "full_name") ? "u.full_name" : "NULL";
  const uFirst = colExists(usersCols, "first_name") ? "u.first_name" : "NULL";
  const uLast = colExists(usersCols, "last_name") ? "u.last_name" : "NULL";
  const uAvatar = colExists(usersCols, "avatar_url") ? "u.avatar_url" : "NULL";
  const uEmail = colExists(usersCols, "email") ? "u.email" : "NULL";

  const sFirst = colExists(studentsCols, "first_name") ? "s.first_name" : "NULL";
  const sLast = colExists(studentsCols, "last_name") ? "s.last_name" : "NULL";
  const sAvatar = colExists(studentsCols, "avatar_url") ? "s.avatar_url" : "NULL";
  const sEmail = colExists(studentsCols, "email") ? "s.email" : "NULL";

  const fullNameExpr = `
    COALESCE(
      ${uFullName},
      NULLIF(TRIM(CONCAT(${uFirst}, ' ', ${uLast})), ''),
      NULLIF(TRIM(CONCAT(${sFirst}, ' ', ${sLast})), ''),
      CONCAT('Student ', s.student_no)
    )
  `;

  const firstNameExpr = `COALESCE(${uFirst}, ${sFirst})`;
  const lastNameExpr = `COALESCE(${uLast}, ${sLast})`;
  const avatarExpr = `COALESCE(${uAvatar}, ${sAvatar})`;
  const emailExpr = `COALESCE(${uEmail}, ${sEmail})`;

  return { fullNameExpr, firstNameExpr, lastNameExpr, avatarExpr, emailExpr };
}

/* -----------------------------------------------------------------------
 * EXISTING ROUTES (UNCHANGED) + ONLY ADDITIONS/FIXES BELOW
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

    const { pageNum, limitNum, offset, searchTerm } = parsePaginationAndSearch(req.query);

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

    const response = buildPagedResponse(listRes.rows, countRes.rows[0]?.total, pageNum, limitNum);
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
    return res.status(500).json({ error: "Database error fetching section detail" });
  }
});

/**
 * GET /schooladmin/sections/:sectionId/students
 */
router.get("/sections/:sectionId/students", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId } = req.params;

    await setCurrentTenant(db, tenant_id);
    await ensureSectionForTenant(db, sectionId, tenant_id);

    const { pageNum, limitNum, offset, searchTerm } = parsePaginationAndSearch(req.query);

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

    const response = buildPagedResponse(listRes.rows, countRes.rows[0]?.total, pageNum, limitNum);
    return res.json(response);
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ error: err.message });
    console.error("❌ Error fetching section students (schooladmin):", err);
    return res.status(500).json({ error: "Database error fetching section students" });
  }
});

/**
 * POST /schooladmin/sections/:sectionId/students
 */
router.post("/sections/:sectionId/students", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);
  const { sectionId } = req.params;
  const { student_id } = req.body || {};

  if (!student_id) return res.status(400).json({ error: "student_id is required" });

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
        return res.status(409).json({ error: "Student is already actively enrolled in this section" });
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
      return res.json({ enrollment: updated.rows[0], message: "Enrollment reactivated" });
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
    return res.status(201).json({ enrollment: insert.rows[0], message: "Student enrolled in section" });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error enrolling student in section (schooladmin):", err);

    if (err.code === "23505") {
      return res.status(409).json({ error: "Student already enrolled in this section" });
    }

    return res.status(500).json({ error: "Failed to enroll student in section" });
  } finally {
    client.release();
  }
});

/**
 * DELETE /schooladmin/sections/:sectionId/students/:studentId
 */
router.delete("/sections/:sectionId/students/:studentId", requireSchoolAdmin, async (req, res) => {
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
});

/**
 * POST /schooladmin/sections
 * (unchanged)
 */
router.post("/sections", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);

  let { class_id, code, teacher_user_id, year_level, subject_id, timetable_blocks } = req.body || {};

  console.log("▶ POST /schooladmin/sections body:", req.body);

  try {
    if (!code || !teacher_user_id) {
      return res.status(400).json({ error: "code and teacher_user_id are required" });
    }

    code = String(code).trim().toUpperCase();
    if (!code) return res.status(400).json({ error: "Section code cannot be empty" });

    year_level = year_level ? String(year_level).trim() : "";
    if (!year_level) return res.status(400).json({ error: "year_level is required (e.g. G6, G10)" });

    if (!subject_id || String(subject_id).trim() === "") subject_id = null;

    // Clean timetable blocks payload
    let cleanedBlocks = [];
    if (Array.isArray(timetable_blocks)) {
      const seen = new Set();
      const errors = [];

      timetable_blocks.forEach((raw, idx) => {
        if (!raw) return;

        let day = raw.day_of_week;
        let block = raw.block_number ?? raw.block ?? raw.period;

        day = typeof day === "number" ? day : parseInt(String(day).trim(), 10) || NaN;
        block = typeof block === "number" ? block : parseInt(String(block).trim(), 10) || NaN;

        if (!Number.isInteger(day) || day < 1 || day > 7) {
          errors.push(`Row ${idx + 1}: day_of_week must be an integer between 1 and 7`);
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
        return res.status(400).json({ error: "Invalid timetable_blocks payload", details: errors });
      }
    }

    const client = await db.connect();

    try {
      await setCurrentTenant(client, tenant_id);
      await client.query("BEGIN");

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
        return res.status(400).json({ error: "Assigned teacher_user_id must belong to a TEACHER user" });
      }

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
        return res.status(409).json({ error: "A section with that code already exists for this tenant" });
      }

      // Ensure class_id
      if (!class_id) {
        if (subject_id) {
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

      return res.status(201).json({ ...section, timetable_blocks: cleanedBlocks });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("❌ Error creating section (with timetable, schooladmin):", err.code, err.message, err.detail);
      return res.status(500).json({ error: err.message || "Failed to create section" });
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

    return res.json({ tenant_id, section_id: sectionId, blocksByDay });
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ error: err.message });
    console.error("❌ Error fetching section timetable (schooladmin):", err);
    return res.status(500).json({ error: "Database error fetching section timetable" });
  }
});

/**
 * PUT /schooladmin/sections/:sectionId/timetable
 */
router.put("/sections/:sectionId/timetable", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);
  const { sectionId } = req.params;
  let { blocksByDay } = req.body || {};

  if (!blocksByDay || typeof blocksByDay !== "object") {
    return res.status(400).json({ error: "blocksByDay object is required in request body" });
  }

  const client = await db.connect();

  try {
    await setCurrentTenant(client, tenant_id);
    await client.query("BEGIN");

    await ensureSectionForTenant(client, sectionId, tenant_id);

    await client.query(
      `
        DELETE FROM section_timetables
        WHERE tenant_id = $1
          AND section_id = $2
      `,
      [tenant_id, sectionId]
    );

    const rows = [];
    for (const [dayKey, blocks] of Object.entries(blocksByDay)) {
      const day = parseInt(dayKey, 10);
      if (!Number.isInteger(day) || day < 1 || day > 7) continue;
      if (!Array.isArray(blocks)) continue;

      for (const rawBlock of blocks) {
        const blockNumber = parseInt(String(rawBlock), 10);
        if (!Number.isInteger(blockNumber) || blockNumber < 1) continue;
        rows.push({ day_of_week: day, block_number: blockNumber });
      }
    }

    await insertSectionTimetableRows(client, tenant_id, sectionId, rows);

    await client.query("COMMIT");
    return res.json({ success: true, tenant_id, section_id: sectionId });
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
 */
router.get("/period-templates", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { academic_year } = req.query;

    if (!academic_year || String(academic_year).trim() === "") {
      return res.status(400).json({ error: "academic_year is required (e.g. 2024/2025)" });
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

    return res.json({ tenant_id, academic_year, templates: result.rows });
  } catch (err) {
    console.error("❌ Error fetching period templates (schooladmin):", err);
    return res.status(500).json({ error: "Database error fetching period templates" });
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
    if (!academic_year) return res.status(400).json({ error: "academic_year is required (e.g. 2024/2025)" });
    if (!Array.isArray(templates)) return res.status(400).json({ error: "templates must be an array" });

    const cleaned = [];
    const seenOrders = new Set();
    const errors = [];

    templates.forEach((raw, idx) => {
      if (!raw) return;

      let { name, display_order, start_time, end_time, is_break } = raw;

      name = String(name || "").trim();
      const order =
        typeof display_order === "number" ? display_order : parseInt(String(display_order || "").trim(), 10);

      const start = String(start_time || "").trim();
      const end = String(end_time || "").trim();
      const breakFlag = Boolean(is_break);

      if (!name) errors.push(`Row ${idx + 1}: name is required (e.g. "Block 1")`);

      if (!Number.isInteger(order) || order < 1) {
        errors.push(`Row ${idx + 1}: display_order must be a positive integer`);
      } else if (seenOrders.has(order)) {
        errors.push(`Row ${idx + 1}: duplicate display_order ${order} in templates payload`);
      } else {
        seenOrders.add(order);
      }

      if (!start) errors.push(`Row ${idx + 1}: start_time is required (e.g. "08:00")`);
      if (!end) errors.push(`Row ${idx + 1}: end_time is required (e.g. "08:45")`);

      cleaned.push({ name, display_order: order, start_time: start, end_time: end, is_break: breakFlag });
    });

    if (errors.length > 0) {
      return res.status(400).json({ error: "Invalid templates payload", details: errors });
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
          values.push(`($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++})`);
          params.push(tenant_id, academic_year, tpl.name, tpl.display_order, tpl.start_time, tpl.end_time, tpl.is_break);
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
      return res.json({ tenant_id, academic_year, templates: result.rows });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("❌ Error saving period templates (schooladmin):", err.code, err.message, err.detail);

      if (err.code === "23505") {
        return res.status(409).json({
          error: "Duplicate period display_order or name for this tenant and academic year",
        });
      }

      return res.status(500).json({ error: "Failed to save period templates" });
    } finally {
      client.release();
    }
  } catch (outerErr) {
    console.error("❌ Outer error saving period templates (schooladmin):", outerErr);
    return res.status(500).json({ error: outerErr.message || "Failed to save period templates" });
  }
});

/**
 * GET /schooladmin/teachers/:userId/timetable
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
 */
router.get("/students/:studentId/timetable", requireSchoolAdmin, async (req, res) => {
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

    return res.json({ student, items: timetableResult.rows });
  } catch (err) {
    console.error("GET /schooladmin/students/:studentId/timetable error:", err.code, err.message);
    return res.status(500).json({ error: "Failed to load student timetable" });
  }
});

/**
 * DELETE /schooladmin/sections/:sectionId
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

/* -----------------------------------------------------------------------
 * STUDENT PROFILE (existing)
 * ---------------------------------------------------------------------*/

router.get("/students/:studentId/profile", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { studentId } = req.params;

  try {
    await setCurrentTenant(db, tenantId);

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

    const [guardiansRes, enrollmentsRes, attendanceRes, gradesRes, healthProfileRes, incidentsRes] =
      await Promise.all([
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

/* -----------------------------------------------------------------------
 * FIXED + KEPT: SectionOverview endpoints (overview + tasks)
 * ---------------------------------------------------------------------*/

/**
 * GET /schooladmin/sections/:sectionId/overview
 * Used by SectionOverview.jsx
 */
router.get("/sections/:sectionId/overview", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { sectionId } = req.params;

  if (!UUID_RE.test(String(sectionId || ""))) return res.status(400).json({ error: "Invalid sectionId" });

  try {
    await setCurrentTenant(db, tenantId);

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
       AND u.tenant_id = sec.tenant_id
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

    if (secRes.rowCount === 0) return res.status(404).json({ error: "Section not found" });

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

  if (!UUID_RE.test(String(sectionId || ""))) {
    return res.status(400).json({ error: "Invalid sectionId" });
  }

  const pageNumRaw = Number(req.query.page);
  const limitNumRaw = Number(req.query.limit);

  const pageNum = Number.isFinite(pageNumRaw) && pageNumRaw > 0 ? Math.floor(pageNumRaw) : 1;
  const limitNum = Number.isFinite(limitNumRaw) && limitNumRaw > 0 ? Math.min(Math.floor(limitNumRaw), 100) : 20;
  const offset = (pageNum - 1) * limitNum;

  const rawSearch = (req.query.search ?? "").toString().trim();
  const searchPattern = rawSearch
    ? `%${rawSearch.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`
    : `%`;

  try {
    await setCurrentTenant(db, tenantId);
    await ensureSectionForTenant(db, sectionId, tenantId);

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

    return res.json(buildPagedResponse(listRes.rows, countRes.rows?.[0]?.total ?? 0, pageNum, limitNum));
  } catch (err) {
    console.error("❌ GET /schooladmin/sections/:sectionId/tasks:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load tasks",
    });
  }
});

/* -----------------------------------------------------------------------
 * ADDITION: the missing Units list endpoint (prevents 404)
 * ---------------------------------------------------------------------*/

/**
 * ✅ ADDED (does not replace anything):
 * GET /schooladmin/sections/:sectionId/units?page&limit&search
 * Used by UnitPlanning.jsx
 */
router.get("/sections/:sectionId/units", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { sectionId } = req.params;

  if (!UUID_RE.test(String(sectionId || ""))) return res.status(400).json({ error: "Invalid sectionId" });

  const pageNumRaw = Number(req.query.page);
  const limitNumRaw = Number(req.query.limit);

  const pageNum = Number.isFinite(pageNumRaw) && pageNumRaw > 0 ? Math.floor(pageNumRaw) : 1;
  const limitNum = Number.isFinite(limitNumRaw) && limitNumRaw > 0 ? Math.min(Math.floor(limitNumRaw), 100) : 20;
  const offset = (pageNum - 1) * limitNum;

  const rawSearch = (req.query.search ?? "").toString().trim();
  const searchPattern = rawSearch
    ? `%${rawSearch.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`
    : `%`;

  try {
    await setCurrentTenant(db, tenantId);
    await ensureSectionForTenant(db, sectionId, tenantId);

    const listRes = await db.query(
      `
      SELECT
        u.unit_id,
        u.section_id,
        u.title,
        u.academic_year,
        u.term_number,
        u.start_date,
        u.end_date,
        u.created_at,
        u.updated_at
      FROM units u
      WHERE u.tenant_id = $1::uuid
        AND u.section_id = $2::uuid
        AND COALESCE(u.title,'') ILIKE $3 ESCAPE '\\'
      ORDER BY
        COALESCE(u.updated_at, u.created_at) DESC NULLS LAST,
        u.created_at DESC
      LIMIT $4 OFFSET $5
      `,
      [tenantId, sectionId, searchPattern, limitNum, offset]
    );

    const countRes = await db.query(
      `
      SELECT COUNT(*)::int AS total
      FROM units u
      WHERE u.tenant_id = $1::uuid
        AND u.section_id = $2::uuid
        AND COALESCE(u.title,'') ILIKE $3 ESCAPE '\\'
      `,
      [tenantId, sectionId, searchPattern]
    );

    return res.json(buildPagedResponse(listRes.rows, countRes.rows?.[0]?.total ?? 0, pageNum, limitNum));
  } catch (err) {
    console.error("❌ GET /schooladmin/sections/:sectionId/units:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load units",
    });
  }
});

/* -----------------------------------------------------------------------
 * TASK CRUD (kept)
 * ---------------------------------------------------------------------*/

router.post("/units/:unitId/tasks", requireSchoolAdmin, express.json({ limit: "2mb" }), async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { unitId } = req.params;

  if (!UUID_RE.test(String(unitId || ""))) {
    return res.status(400).json({ error: "Invalid unitId" });
  }

  try {
    await setCurrentTenant(db, tenantId);

    const unitRes = await db.query(
      `
        SELECT unit_id, section_id
        FROM units
        WHERE tenant_id = $1
          AND unit_id = $2::uuid
        LIMIT 1
      `,
      [tenantId, unitId]
    );

    if (unitRes.rowCount === 0) {
      return res.status(404).json({ error: "Unit not found for this tenant" });
    }

    const unit = unitRes.rows[0];

    const body = req.body || {};
    const title = String(body.title || "").trim();
    if (!title) return res.status(400).json({ error: "title is required." });

    const type = String(body.type || "FORMATIVE").toUpperCase().trim();
    if (type !== "FORMATIVE" && type !== "SUMMATIVE") {
      return res.status(400).json({ error: "Invalid type. Must be FORMATIVE or SUMMATIVE." });
    }

    const weightNum = Number(body.weight);
    if (!Number.isFinite(weightNum) || weightNum <= 0) {
      return res.status(400).json({ error: "weight must be a positive number." });
    }

    let dueAt = null;
    if (body.due_at !== null && body.due_at !== undefined && body.due_at !== "") {
      const d = new Date(body.due_at);
      if (Number.isNaN(d.getTime())) return res.status(400).json({ error: "Invalid due_at datetime." });
      dueAt = d.toISOString();
    }

    const description = body.description === undefined || body.description === null ? null : String(body.description);
    const allowDropbox = !!body.allow_dropbox_submission;

    const ins = await db.query(
      `
        INSERT INTO tasks (
          tenant_id, unit_id, section_id,
          title, type, due_at, weight,
          description, allow_dropbox_submission
        )
        VALUES ($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::timestamp,$7::numeric,$8::text,$9::bool)
        RETURNING
          task_id, tenant_id, unit_id, section_id,
          title, type, due_at, weight,
          description, allow_dropbox_submission, created_at
      `,
      [tenantId, unit.unit_id, unit.section_id, title, type, dueAt, weightNum, description, allowDropbox]
    );

    return res.status(201).json(ins.rows[0]);
  } catch (err) {
    console.error("❌ POST /schooladmin/units/:unitId/tasks:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to create task",
    });
  }
});

router.get("/tasks/:taskId", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { taskId } = req.params;

  if (!UUID_RE.test(String(taskId || ""))) {
    return res.status(400).json({ error: "Invalid taskId" });
  }

  try {
    await setCurrentTenant(db, tenantId);

    const taskRes = await db.query(
      `
      SELECT
        t.task_id,
        t.tenant_id,
        t.section_id,
        t.unit_id,
        t.title,
        t.type,
        t.weight,
        t.due_at,
        t.created_at,
        t.standard_id,
        t.strand_id,
        t.description
      FROM tasks t
      WHERE t.tenant_id = $1
        AND t.task_id = $2::uuid
      LIMIT 1
      `,
      [tenantId, taskId]
    );

    if (taskRes.rowCount === 0) {
      return res.status(404).json({ error: "Task not found for this tenant" });
    }

    return res.json({ task: taskRes.rows[0] });
  } catch (err) {
    console.error("❌ GET /schooladmin/tasks/:taskId:", err);
    return res.status(500).json({ error: "Failed to load task" });
  }
});

router.put("/tasks/:taskId", requireSchoolAdmin, express.json({ limit: "2mb" }), async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { taskId } = req.params;

  if (!UUID_RE.test(String(taskId || ""))) {
    return res.status(400).json({ error: "Invalid taskId" });
  }

  try {
    await setCurrentTenant(db, tenantId);

    const existing = await db.query(
      `
        SELECT task_id
        FROM tasks
        WHERE tenant_id = $1
          AND task_id = $2::uuid
        LIMIT 1
      `,
      [tenantId, taskId]
    );

    if (!existing.rowCount) {
      return res.status(404).json({ error: "Task not found for this tenant" });
    }

    const body = req.body || {};

    const title = body.title !== undefined ? String(body.title || "").trim() : undefined;
    if (title !== undefined && !title) return res.status(400).json({ error: "title cannot be empty." });

    const type = body.type !== undefined ? String(body.type || "").toUpperCase().trim() : undefined;
    if (type !== undefined && type !== "FORMATIVE" && type !== "SUMMATIVE") {
      return res.status(400).json({ error: "Invalid type. Must be FORMATIVE or SUMMATIVE." });
    }

    const weight = body.weight !== undefined ? Number(body.weight) : undefined;
    if (weight !== undefined && (!Number.isFinite(weight) || weight <= 0)) {
      return res.status(400).json({ error: "weight must be a positive number." });
    }

    const dueAtTouched = body.due_at !== undefined;
    let dueAtValue = null;
    if (dueAtTouched) {
      if (body.due_at === null || body.due_at === "") {
        dueAtValue = null;
      } else {
        const d = new Date(body.due_at);
        if (Number.isNaN(d.getTime())) return res.status(400).json({ error: "Invalid due_at datetime." });
        dueAtValue = d.toISOString();
      }
    }

    const descriptionTouched = body.description !== undefined;
    const descriptionVal = descriptionTouched ? (body.description === null ? null : String(body.description)) : null;

    const allowDropboxTouched = body.allow_dropbox_submission !== undefined;
    const allowDropboxVal = allowDropboxTouched ? !!body.allow_dropbox_submission : null;

    const upd = await db.query(
      `
      UPDATE tasks SET
        title = COALESCE($3::text, title),
        type  = COALESCE($4::text, type),
        weight = COALESCE($5::numeric, weight),
        due_at = CASE
          WHEN $6::bool = false THEN due_at
          ELSE $7::timestamp
        END,
        description = CASE
          WHEN $8::bool = false THEN description
          ELSE $9::text
        END,
        allow_dropbox_submission = CASE
          WHEN $10::bool = false THEN allow_dropbox_submission
          ELSE $11::bool
        END
      WHERE tenant_id = $1
        AND task_id = $2::uuid
      RETURNING
        task_id, tenant_id, unit_id, section_id,
        title, type, due_at, weight,
        description, allow_dropbox_submission, created_at
      `,
      [
        tenantId,
        taskId,
        title ?? null,
        type ?? null,
        weight ?? null,
        !!dueAtTouched,
        dueAtTouched ? dueAtValue : null,
        !!descriptionTouched,
        descriptionTouched ? descriptionVal : null,
        !!allowDropboxTouched,
        allowDropboxTouched ? allowDropboxVal : null,
      ]
    );

    return res.json({ task: upd.rows[0] });
  } catch (err) {
    console.error("❌ PUT /schooladmin/tasks/:taskId:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to update task",
    });
  }
});

router.delete("/tasks/:taskId", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { taskId } = req.params;

  if (!UUID_RE.test(String(taskId || ""))) {
    return res.status(400).json({ error: "Invalid taskId" });
  }

  try {
    await setCurrentTenant(db, tenantId);

    const del = await db.query(
      `
      DELETE FROM tasks
      WHERE tenant_id = $1
        AND task_id = $2::uuid
      `,
      [tenantId, taskId]
    );

    if (!del.rowCount) {
      return res.status(404).json({ error: "Task not found for this tenant" });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error("❌ DELETE /schooladmin/tasks/:taskId:", err);
    return res.status(500).json({ error: "Failed to delete task" });
  }
});

/* -----------------------------------------------------------------------
 * FIX: submissions/all no longer references ts.grade_id (broken in your logs)
 * ---------------------------------------------------------------------*/

/**
 * ✅ FIXED:
 * GET /schooladmin/tasks/:taskId/submissions/all
 * - never references task_submissions.grade_id (doesn't exist)
 * - pulls grade from grades table
 * - schema-safe roster (users/students columns)
 */
router.get("/tasks/:taskId/submissions/all", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { taskId } = req.params;

  if (!UUID_RE.test(String(taskId || ""))) return res.status(400).json({ error: "Invalid taskId" });

  try {
    await setCurrentTenant(db, tenantId);

    const t = await db.query(
      `
      SELECT task_id, unit_id, section_id, allow_dropbox_submission, due_at
      FROM tasks
      WHERE tenant_id=$1::uuid AND task_id=$2::uuid
      LIMIT 1
      `,
      [tenantId, taskId]
    );

    if (!t.rowCount) return res.status(404).json({ error: "Task not found." });

    const task = t.rows[0];
    const rosterFields = await buildRosterSelectSQL(db);

    const r = await db.query(
      `
      WITH roster AS (
        SELECT
          s.student_id,
          s.student_no,
          s.year_level,
          ${rosterFields.fullNameExpr} AS full_name,
          ${rosterFields.firstNameExpr} AS first_name,
          ${rosterFields.lastNameExpr} AS last_name,
          ${rosterFields.avatarExpr} AS avatar_url,
          ${rosterFields.emailExpr} AS email
        FROM enrollments e
        JOIN students s
          ON s.tenant_id = e.tenant_id
         AND s.student_id = e.student_id
        LEFT JOIN users u
          ON u.tenant_id = s.tenant_id
         AND u.user_id = s.user_id
        WHERE e.tenant_id = $1::uuid
          AND e.section_id = $2::uuid
          AND COALESCE(e.status,'ACTIVE') = 'ACTIVE'
      ),
      subs AS (
        SELECT
          ts.submission_id,
          ts.student_id,
          ts.task_id,
          ts.file_key,
          ts.file_name,
          ts.file_size,
          ts.content_type,
          ts.created_at AS submitted_at,
          ts.is_locked
        FROM task_submissions ts
        WHERE ts.tenant_id = $1::uuid
          AND ts.task_id  = $3::uuid
      ),
      g AS (
        SELECT grade_id, student_id, task_id, score_raw, score_scaled, feedback, graded_at
        FROM grades
        WHERE tenant_id = $1::uuid
          AND task_id   = $3::uuid
      )
      SELECT
        ro.student_id, ro.student_no, ro.year_level,
        ro.full_name, ro.first_name, ro.last_name, ro.avatar_url, ro.email,

        s.submission_id, s.submitted_at,
        s.file_key, s.file_name, s.file_size, s.content_type, s.is_locked,

        g.grade_id, g.score_raw, g.score_scaled, g.feedback, g.graded_at
      FROM roster ro
      LEFT JOIN subs s
        ON s.student_id = ro.student_id
      LEFT JOIN g
        ON g.student_id = ro.student_id
       AND g.task_id    = $3::uuid
      ORDER BY ro.full_name, ro.student_no, s.submitted_at DESC NULLS LAST
      `,
      [tenantId, task.section_id, task.task_id]
    );

    const byStudent = new Map();
    const makeAbs = (rel) => `${req.protocol}://${req.get("host")}${rel}`;

    for (const row of r.rows || []) {
      const sid = row.student_id;

      if (!byStudent.has(sid)) {
        byStudent.set(sid, {
          student_id: row.student_id,
          student_no: row.student_no,
          year_level: row.year_level,
          full_name: row.full_name,
          first_name: row.first_name,
          last_name: row.last_name,
          avatar_url: row.avatar_url,
          email: row.email,

          grade_id: row.grade_id ?? null,
          score_raw: row.score_raw ?? null,
          score_scaled: row.score_scaled ?? null,
          feedback: row.feedback ?? null,
          graded_at: row.graded_at ?? null,

          history: [],
        });
      }

      if (!row.submission_id) continue;

      const studentObj = byStudent.get(sid);

      const relProxy = `/schooladmin/submissions/${row.submission_id}/file`;
      const relProxyDl = `/schooladmin/submissions/${row.submission_id}/file?download=1`;

      const entry = {
        submission_id: row.submission_id,
        submitted_at: row.submitted_at || null,
        is_locked: row.is_locked === true,
        annotation_count: 0,
        files: [],
      };

      studentObj.history.push(entry);

      if (!row.file_key) continue;

      entry.files = [
        {
          file_name: row.file_name || "Submission File",
          file_size: row.file_size ?? null,
          content_type: row.content_type ?? null,
          file_key: row.file_key,

          file_proxy_url: relProxy,
          file_proxy_url_abs: makeAbs(relProxy),
          file_proxy_download_url: relProxyDl,
          file_proxy_download_url_abs: makeAbs(relProxyDl),

          // compatibility keys
          file_open_url: null,
          file_download_url: null,
          file_url: relProxy,
        },
      ];
    }

    return res.json({
      ok: true,
      task: {
        task_id: task.task_id,
        unit_id: task.unit_id,
        section_id: task.section_id,
        allow_dropbox_submission: task.allow_dropbox_submission,
        due_at: task.due_at,
      },
      students: Array.from(byStudent.values()),
    });
  } catch (err) {
    console.error("❌ GET /schooladmin/tasks/:taskId/submissions/all error", err);
    const msg =
      typeof err?.message === "string" && err.message.toLowerCase().includes("column")
        ? "Failed to load submissions (DB schema mismatch)."
        : "Failed to load submissions.";
    return res.status(500).json({ error: msg });
  }
});

/**
 * ✅ ADDED:
 * GET /schooladmin/submissions/:submissionId/file
 * - Streams S3 file (Range support for PDFs/video)
 * - ?download=1 -> attachment
 * - supports HEAD
 */
router.get("/submissions/:submissionId/file", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { submissionId } = req.params;

  if (!UUID_RE.test(String(submissionId || ""))) {
    return res.status(400).json({ error: "Invalid submissionId" });
  }

  try {
    await setCurrentTenant(db, tenantId);

    const meta = await db.query(
      `
      SELECT submission_id, task_id, file_key, file_name, content_type
      FROM task_submissions
      WHERE tenant_id=$1::uuid AND submission_id=$2::uuid
      LIMIT 1
      `,
      [tenantId, submissionId]
    );

    if (!meta.rowCount) return res.status(404).json({ error: "Submission not found." });

    const row = meta.rows[0];
    if (!row.file_key) return res.status(404).json({ error: "Submission has no file." });

    const bucket = getSubmissionBucket();
    if (!bucket) {
      console.error("[schooladmin/submissions] Missing AWS_AVATAR_BUCKET env");
      return res.status(500).json({ error: "Submission storage not configured." });
    }

    const wantDownload = String(req.query.download || "") === "1";
    const disposition = wantDownload ? "attachment" : "inline";
    const rangeHeader = req.headers.range;

    return await streamS3ObjectToResRangeCapable({
      res,
      bucket,
      key: row.file_key,
      contentType: row.content_type || "application/octet-stream",
      fileName: row.file_name || "submission",
      disposition,
      rangeHeader,
      method: req.method,
    });
  } catch (err) {
    console.error("❌ GET /schooladmin/submissions/:submissionId/file error", err);
    return res.status(500).json({ error: "Failed to open submission file." });
  }
});

export default router;
