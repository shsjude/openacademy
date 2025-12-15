//C:\Users\otunb\openacademy\server\routes\teacherCatalog.js
import express from "express";
import { requireTeacher } from "../middleware/authMiddleware.js";

const router = express.Router();

/**
 * Always run reads inside a transaction so LOCAL set_config() sticks
 * and doesn't leak across pooled connections.
 */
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

function getTenantId(req) {
  if (!req.authUser?.tenant_id) {
    throw Object.assign(new Error("No tenant on auth user"), { statusCode: 500 });
  }
  return req.authUser.tenant_id;
}

async function setTenantLocal(db, tenantId) {
  // LOCAL=true (3rd arg) so it only applies to this transaction
  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, true);", [tenantId]);
  } catch (_) {
    // ignore if not using RLS var
  }
}

let cachedSuperAdminTenantId = null;
async function getSuperadminTenantId(db) {
  if (cachedSuperAdminTenantId) return cachedSuperAdminTenantId;

  const fromEnv = process.env.SUPERADMIN_TENANT_ID;
  if (fromEnv) {
    cachedSuperAdminTenantId = fromEnv;
    return cachedSuperAdminTenantId;
  }

  // Optional SECURITY DEFINER helper
  try {
    const r = await db.query("SELECT app.superadmin_tenant_id() AS tenant_id");
    if (r.rows?.[0]?.tenant_id) {
      cachedSuperAdminTenantId = r.rows[0].tenant_id;
      return cachedSuperAdminTenantId;
    }
  } catch (_) {}

  const r = await db.query(`SELECT tenant_id FROM tenants WHERE code='SUPERADMIN' LIMIT 1`);
  if (!r.rows.length) throw new Error("SUPERADMIN tenant not found");
  cachedSuperAdminTenantId = r.rows[0].tenant_id;
  return cachedSuperAdminTenantId;
}

/**
 * ✅ FIXED:
 * When curriculum_name is provided, DO NOT infer a subject_code from a different curriculum.
 * This is what was causing NERDC Math to accidentally match PYP catalog rows.
 */
async function resolveFromCatalogView(db, { superTenantId, clientTenantId, subjectCode, subjectName, curriculumName }) {
  await setTenantLocal(db, superTenantId);

  const sc = subjectCode ? String(subjectCode).trim() : "";
  const sn = subjectName ? String(subjectName).trim() : "";
  const cn = curriculumName ? String(curriculumName).trim() : "";

  // extract "0450" from "Business Studies (0450)" if present
  const m = /\((\d{3,6})\)/.exec(sn);
  const codeFromName = m ? m[1] : "";

  const r = await db.query(
    `
    WITH matches AS (
      SELECT
        subject_code,
        subject_name,
        curriculum_name,
        curriculum_version,
        CASE
          WHEN $1 <> '' AND subject_code = $1 THEN 0
          WHEN $1 <> '' AND subject_code ILIKE ('%-' || $1) THEN 1
          WHEN $1 <> '' AND subject_code ILIKE ('%' || $1 || '%') THEN 2
          WHEN $2 <> '' AND subject_name ILIKE ('%(' || $2 || ')%') THEN 3
          WHEN $1 <> '' AND subject_name ILIKE ('%(' || $1 || ')%') THEN 4
          WHEN $2 <> '' AND subject_name ILIKE ('%' || $2 || '%') THEN 5
          WHEN $1 <> '' AND subject_name ILIKE ('%' || $1 || '%') THEN 6
          ELSE 99
        END AS rank
      FROM v_admin_catalog_standards_strands
      WHERE
        -- ✅ hard fence by curriculum when provided
        ($4 = '' OR curriculum_name = $4)
      AND (
        ($1 <> '' AND (
          subject_code = $1
          OR subject_code ILIKE ('%-' || $1)
          OR subject_code ILIKE ('%' || $1 || '%')
          OR subject_name ILIKE ('%(' || $1 || ')%')
          OR subject_name ILIKE ('%' || $1 || '%')
        ))
        OR
        ($2 <> '' AND (
          subject_name ILIKE ('%(' || $2 || ')%')
          OR subject_name ILIKE ('%' || $2 || '%')
        ))
        OR
        ($3 <> '' AND (
          subject_name ILIKE ('%(' || $3 || ')%')
          OR subject_name ILIKE ('%' || $3 || '%')
        ))
      )
    )
    SELECT subject_code, subject_name, curriculum_name
    FROM matches
    ORDER BY rank ASC, curriculum_version DESC NULLS LAST
    LIMIT 1
    `,
    [sc, codeFromName, sn, cn]
  );

  // restore teacher tenant
  await setTenantLocal(db, clientTenantId);

  return r.rows?.[0] || null;
}

/**
 * Resolve curriculum_name + subject_code for catalog filters.
 */
async function resolveCatalogContext(db, {
  clientTenantId,
  curriculum_name,
  subject_code,
  subject_name,
  school_subject_id,
  subject_id,
}) {
  const superTenantId = await getSuperadminTenantId(db);

  let curriculumName = curriculum_name || null;
  let subjectCode = subject_code || null;
  let subjectName = subject_name || null;

  const schoolSubjectId = school_subject_id || subject_id || null;

  async function loadSubjectFromTenantStrict(tenantId, subjectId) {
    await setTenantLocal(db, tenantId);
    const r = await db.query(
      `
      SELECT
        su.code AS subject_code,
        su.name AS subject_name,
        c.name  AS curriculum_name
      FROM subjects su
      JOIN curriculums c
        ON c.tenant_id = su.tenant_id
       AND c.curriculum_id = su.curriculum_id
      WHERE su.tenant_id = $1
        AND su.subject_id = $2
      LIMIT 1
      `,
      [tenantId, subjectId]
    );
    return r.rows?.[0] || null;
  }

  async function loadSubjectByIdAnyTenant(subjectId) {
    await setTenantLocal(db, superTenantId);
    const r = await db.query(
      `
      SELECT
        su.code AS subject_code,
        su.name AS subject_name,
        c.name  AS curriculum_name
      FROM subjects su
      JOIN curriculums c
        ON c.tenant_id = su.tenant_id
       AND c.curriculum_id = su.curriculum_id
      WHERE su.subject_id = $1
      LIMIT 1
      `,
      [subjectId]
    );
    await setTenantLocal(db, clientTenantId);
    return r.rows?.[0] || null;
  }

  // 1) Prefer subject_id if provided
  if (schoolSubjectId && (!curriculumName || !subjectCode)) {
    let row = await loadSubjectFromTenantStrict(clientTenantId, schoolSubjectId);
    if (!row) row = await loadSubjectByIdAnyTenant(schoolSubjectId);

    if (row) {
      curriculumName = curriculumName || row.curriculum_name;
      subjectCode = subjectCode || row.subject_code;
      subjectName = subjectName || row.subject_name;
    }
  }

  // 2) If still missing curriculum or subjectCode, infer from catalog view
  if (!curriculumName || !subjectCode) {
    const inferred = await resolveFromCatalogView(db, {
      superTenantId,
      clientTenantId,
      subjectCode,
      subjectName,
      curriculumName, // ✅ pass fence
    });

    if (inferred) {
      subjectCode = inferred.subject_code || subjectCode;
      subjectName = inferred.subject_name || subjectName;
      curriculumName = inferred.curriculum_name || curriculumName;
    }
  }

  if (!subjectCode || !curriculumName) {
    return {
      ok: false,
      reason: "Could not resolve curriculum_name + subject_code for catalog",
      superTenantId,
      curriculumName,
      subjectCode,
      subjectName,
    };
  }

  return {
    ok: true,
    superTenantId,
    curriculumName,
    subjectCode,
    subjectName,
  };
}

/**
 * GET /teacher/catalog/standards
 */
router.get("/catalog/standards", requireTeacher, async (req, res) => {
  const db = req.db;
  const clientTenantId = getTenantId(req);

  const {
    school_subject_id,
    subject_id,
    subject_code,
    subject_name,
    curriculum_name,
    q,
    standard_code_like,
    include_strands,
  } = req.query;

  const limit = 300;
  const includeStrands = ["1", "true", "yes", "on"].includes(String(include_strands || "").toLowerCase());

  try {
    const payload = await withTx(db, async () => {
      await setTenantLocal(db, clientTenantId);

      const ctx = await resolveCatalogContext(db, {
        clientTenantId,
        curriculum_name,
        subject_code,
        subject_name,
        school_subject_id,
        subject_id,
      });

      if (!ctx.ok) {
        return {
          items: [],
          includeStrands,
          reason: ctx.reason,
          debug: {
            curriculumName: ctx.curriculumName,
            subjectCode: ctx.subjectCode,
            subjectName: ctx.subjectName,
          },
        };
      }

      // read view as SUPERADMIN
      await setTenantLocal(db, ctx.superTenantId);

      const where = [];
      const params = [];
      let i = 1;

      where.push(`curriculum_name = $${i++}`);
      params.push(ctx.curriculumName);

      where.push(`subject_code = $${i++}`);
      params.push(ctx.subjectCode);

      if (standard_code_like && String(standard_code_like).trim()) {
        where.push(`standard_code LIKE $${i++}`);
        params.push(String(standard_code_like).trim());
      }

      const search = String(q || "").trim();
      if (search) {
        const qq = `%${search}%`;
        where.push(`(
          standard_code ILIKE $${i}
          OR standard_title ILIKE $${i}
          OR COALESCE(standard_description,'') ILIKE $${i}
          OR strand_code ILIKE $${i}
          OR strand_title ILIKE $${i}
          OR COALESCE(strand_description,'') ILIKE $${i}
        )`);
        params.push(qq);
        i += 1;
      }

      if (includeStrands) {
        const sql = `
          WITH base AS (
            SELECT
              curriculum_name,
              curriculum_version,
              subject_code,
              subject_name,
              standard_code,
              standard_title,
              standard_description,
              strand_code,
              strand_title,
              strand_description
            FROM v_admin_catalog_standards_strands
            WHERE ${where.join(" AND ")}
          ),
          standards AS (
            SELECT DISTINCT ON (standard_code)
              curriculum_name,
              curriculum_version,
              subject_code,
              subject_name,
              standard_code,
              standard_title,
              standard_description
            FROM base
            ORDER BY standard_code, curriculum_version DESC NULLS LAST
          ),
          strands AS (
            SELECT
              standard_code,
              jsonb_agg(
                jsonb_build_object(
                  'strand_code', strand_code,
                  'title', strand_title,
                  'description', strand_description
                )
                ORDER BY strand_code
              ) AS strands
            FROM base
            WHERE strand_code IS NOT NULL
            GROUP BY standard_code
          )
          SELECT
            s.curriculum_name,
            s.curriculum_version,
            s.subject_code,
            s.subject_name,
            s.standard_code,
            s.standard_title,
            s.standard_description,
            COALESCE(st.strands, '[]'::jsonb) AS strands
          FROM standards s
          LEFT JOIN strands st USING (standard_code)
          ORDER BY s.standard_code
          LIMIT ${limit}
        `;

        const r = await db.query(sql, params);

        await setTenantLocal(db, clientTenantId);
        return { items: r.rows, includeStrands, source: "view", resolved: ctx };
      }

      const sql = `
        SELECT DISTINCT ON (standard_code)
          curriculum_name,
          curriculum_version,
          subject_code,
          subject_name,
          standard_code,
          standard_title,
          standard_description
        FROM v_admin_catalog_standards_strands
        WHERE ${where.join(" AND ")}
        ORDER BY standard_code, curriculum_version DESC NULLS LAST
        LIMIT ${limit}
      `;

      const r = await db.query(sql, params);
      await setTenantLocal(db, clientTenantId);

      return { items: r.rows, includeStrands, source: "view", resolved: ctx };
    });

    return res.json(payload);
  } catch (e) {
    console.error("[teacher/catalog/standards] error:", e);
    return res.status(500).json({ error: e.message || "Failed to load standards" });
  }
});

/**
 * GET /teacher/catalog/strands?standard_code=...
 */
router.get("/catalog/strands", requireTeacher, async (req, res) => {
  const db = req.db;
  const clientTenantId = getTenantId(req);
  const { standard_code } = req.query;
  if (!standard_code) return res.json({ items: [] });

  try {
    const payload = await withTx(db, async () => {
      await setTenantLocal(db, clientTenantId);

      const superTenantId = await getSuperadminTenantId(db);
      await setTenantLocal(db, superTenantId);

      const r = await db.query(
        `
        SELECT DISTINCT
          strand_code,
          strand_title AS title,
          strand_description AS description
        FROM v_admin_catalog_standards_strands
        WHERE standard_code = $1
          AND strand_code IS NOT NULL
        ORDER BY strand_code
        LIMIT 500
        `,
        [String(standard_code).trim()]
      );

      await setTenantLocal(db, clientTenantId);
      return { items: r.rows, source: "view" };
    });

    return res.json(payload);
  } catch (e) {
    console.error("[teacher/catalog/strands] error:", e);
    return res.status(500).json({ error: e.message || "Failed to load strands" });
  }
});

export default router;
