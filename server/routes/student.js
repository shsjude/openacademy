// C:\Users\otunb\openacademy\server\routes\student.js
import express from "express";
import { requireStudent } from "../middleware/authMiddleware.js";

// ✅ S3 (for Unit Plan PDFs)
import {
  S3Client,
  ListObjectsV2Command,
  HeadObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const router = express.Router();

/**
 * STUDENT endpoints:
 * - /me
 * - /classes         ✅ FIXED
 * - /my-classes      ✅ ALIAS
 * - /tasks           ✅ FIXED (month list)
 * - /tasks/:taskId   ✅ ADDED (single task read)
 * - /events          ✅ FIXED (tasks join subject LEFT)
 * - /dashboard       ✅ FIXED (tasks join subject LEFT)
 *
 * ✅ Unit Plan PDFs:
 * - /classes/:sectionId/unit-plan
 * - /sections/:sectionId/unit-plan
 * - /units/:unitId/unit-plan/pdf
 *
 * ✅ TEMP compat aliases (frontend typos):
 * - /units/:unitId/unit-pllan/pdf
 * - /classes/:sectionId/resouurces
 * - /sections/:sectionId/resoources
 */

/* =========================
   ✅ CORS + NO-CACHE
   ========================= */
router.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "http://localhost:3000");
  res.header("Access-Control-Allow-Credentials", "true");
  res.header(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, Accept, Cache-Control, Pragma"
  );
  res.header(
    "Access-Control-Allow-Methods",
    "GET,POST,PUT,PATCH,DELETE,OPTIONS"
  );

  res.header(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, proxy-revalidate"
  );
  res.header("Pragma", "no-cache");
  res.header("Expires", "0");
  res.header("Surrogate-Control", "no-store");

  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// ✅ DEBUG: show every request that reaches this router
router.use((req, res, next) => {
  console.log("[student] HIT", {
    method: req.method,
    url: req.originalUrl,
    baseUrl: req.baseUrl,
    path: req.path,
    query: req.query,
  });
  next();
});

/* =========================
   TX + RLS HELPERS
   ========================= */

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

async function setRlsTenantLocal(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, true);", [
    tenantId,
  ]);
}

/* =========================
   ✅ SUPERADMIN TENANT (for catalog view)
   ========================= */

let cachedSuperAdminTenantId = null;

async function getSuperadminTenantId(db) {
  if (cachedSuperAdminTenantId) return cachedSuperAdminTenantId;

  const fromEnv = process.env.SUPERADMIN_TENANT_ID;
  if (fromEnv) {
    cachedSuperAdminTenantId = fromEnv;
    return cachedSuperAdminTenantId;
  }

  // Optional SECURITY DEFINER helper if you have it
  try {
    const r = await db.query("SELECT app.superadmin_tenant_id() AS tenant_id");
    if (r.rows?.[0]?.tenant_id) {
      cachedSuperAdminTenantId = r.rows[0].tenant_id;
      return cachedSuperAdminTenantId;
    }
  } catch (_) {}

  const r = await db.query(
    `SELECT tenant_id FROM tenants WHERE code='SUPERADMIN' LIMIT 1`
  );
  if (!r.rows?.length) throw new Error("SUPERADMIN tenant not found");
  cachedSuperAdminTenantId = r.rows[0].tenant_id;
  return cachedSuperAdminTenantId;
}

/* =========================
   HELPERS
   ========================= */

function monthRange(monthStr) {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    monthStr = `${y}-${m}`;
  }

  const [yStr, mStr] = monthStr.split("-");
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);

  const startLocal = new Date(y, m - 1, 1, 0, 0, 0, 0);
  const endLocal = new Date(y, m, 1, 0, 0, 0, 0);

  const pad = (n) => String(n).padStart(2, "0");
  const toLocalTimestamp = (dt) =>
    `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(
      dt.getHours()
    )}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;

  const startUTC = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  const endUTC = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));

  return {
    month: monthStr,
    startTS: toLocalTimestamp(startLocal),
    endTS: toLocalTimestamp(endLocal),
    startISOZ: startUTC.toISOString(),
    endISOZ: endUTC.toISOString(),
  };
}

function isoDateOnly(value) {
  if (!value) return "";
  if (value instanceof Date) {
    const t = value.getTime();
    if (!Number.isFinite(t)) return "";
    return value.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  const ms = d.getTime();
  if (Number.isFinite(ms)) return d.toISOString().slice(0, 10);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function groupEventsByIsoDay(events) {
  const byDay = {};
  (events || []).forEach((evt) => {
    const day = evt?.dateISO || evt?.start_at || evt?.due_at || evt?.date || "";
    const key = isoDateOnly(day);
    if (!key) return;
    if (!byDay[key]) byDay[key] = [];
    byDay[key].push(evt);
  });

  Object.keys(byDay).forEach((k) => {
    byDay[k].sort((a, b) => {
      const ax = String(a?.kind || "") + "|" + String(a?.title || "");
      const bx = String(b?.kind || "") + "|" + String(b?.title || "");
      return ax.localeCompare(bx);
    });
  });

  return byDay;
}

function taskColorFromType(type) {
  const t = String(type || "").toUpperCase().trim();
  if (t === "SUMMATIVE") return "#7c3aed";
  if (t === "FORMATIVE") return "#2563eb";
  return "#94a3b8";
}

function getAuthUser(req) {
  return req.user || req.authUser || {};
}

function getAuthSub(req) {
  const auth = getAuthUser(req);
  return (
    auth?.sub ||
    auth?.claims?.sub ||
    auth?.profile?.sub ||
    auth?.id_token?.sub ||
    auth?.access_token?.sub ||
    null
  );
}

function snapshotAuth(req) {
  const a = getAuthUser(req);
  return {
    has_req_user: !!req.user,
    has_req_authUser: !!req.authUser,
    user_id: a?.user_id || null,
    tenant_id: a?.tenant_id || null,
    student_id: a?.student_id || null,
    year_level: a?.year_level || null,
    role: a?.role || null,
    email: a?.email || null,
    sub: getAuthSub(req),
  };
}

async function ensureUserIdFromSubTx(req) {
  const db = req.db;
  if (!db?.query) return;

  const auth = getAuthUser(req);
  if (req.user?.user_id || auth?.user_id) return;

  const sub = getAuthSub(req);
  if (!sub) return;

  const tenantId = req.user?.tenant_id || auth?.tenant_id || null;
  if (!tenantId) {
    console.warn(
      "[student] ensureUserIdFromSubTx skipped (no tenant_id for RLS)",
      { sub }
    );
    return;
  }

  if (!req.user) req.user = { ...auth };
  else req.user = { ...auth, ...req.user };

  await setRlsTenantLocal(db, tenantId);

  const candidates = [
    {
      col: "cognito_sub",
      sql: `SELECT user_id, tenant_id FROM users WHERE cognito_sub = $1 LIMIT 2`,
    },
    {
      col: "oidc_sub",
      sql: `SELECT user_id, tenant_id FROM users WHERE oidc_sub = $1 LIMIT 2`,
    },
  ];

  for (const c of candidates) {
    try {
      const { rows } = await db.query(c.sql, [sub]);
      if (rows && rows[0] && rows[0].user_id) {
        req.user.user_id = rows[0].user_id;
        if (!req.user.tenant_id && rows[0].tenant_id)
          req.user.tenant_id = rows[0].tenant_id;

        console.log("[student] ensureUserIdFromSubTx OK", {
          via: c.col,
          sub,
          user_id: req.user.user_id,
          tenant_id: req.user.tenant_id || null,
        });
        return;
      }
    } catch (e) {
      console.warn("[student] ensureUserIdFromSubTx candidate failed", {
        via: c.col,
        err: e?.message,
      });
    }
  }

  console.warn("[student] ensureUserIdFromSubTx no match", { sub });
}

async function ensureStudentContextTx(req) {
  const db = req.db;
  const auth = getAuthUser(req);

  if (!req.user) req.user = { ...auth };
  else req.user = { ...auth, ...req.user };

  if (!db?.query) {
    console.warn("[student] ensureStudentContextTx: req.db missing");
    return;
  }

  console.log("[student] ensureStudentContextTx start", snapshotAuth(req));

  if (req.user?.tenant_id) {
    await setRlsTenantLocal(db, req.user.tenant_id);
  }

  await ensureUserIdFromSubTx(req);

  if (req.user?.tenant_id && req.user?.user_id && req.user?.student_id) {
    console.log("[student] ensureStudentContextTx already hydrated", {
      tenant_id: req.user.tenant_id,
      user_id: req.user.user_id,
      student_id: req.user.student_id,
    });
    return;
  }

  const userId = req.user?.user_id || null;
  let tenantId = req.user?.tenant_id || null;

  if (!userId) {
    console.warn(
      "[student] ensureStudentContextTx missing user_id (cannot hydrate)",
      snapshotAuth(req)
    );
    return;
  }

  if (!tenantId) {
    try {
      const { rows } = await db.query(
        `
          SELECT DISTINCT tenant_id
          FROM students
          WHERE user_id = $1
            AND COALESCE(active, true) = true
          LIMIT 3
        `,
        [userId]
      );

      console.log("[student] infer tenant by user_id", {
        user_id: userId,
        rowCount: rows?.length || 0,
        tenants: (rows || []).map((r) => r.tenant_id),
      });

      if (rows?.length === 1) {
        tenantId = rows[0].tenant_id;
        req.user.tenant_id = tenantId;
        await setRlsTenantLocal(db, tenantId);
      } else if (rows?.length > 1) {
        req.user._tenant_ambiguous = true;
        console.warn("[student] tenant ambiguous for user", {
          user_id: userId,
          tenants: rows.map((r) => r.tenant_id),
        });
        return;
      }
    } catch (e) {
      console.error("[student] tenant infer error:", e);
      return;
    }
  }

  if (!tenantId) {
    console.warn(
      "[student] ensureStudentContextTx still missing tenant_id",
      snapshotAuth(req)
    );
    return;
  }

  await setRlsTenantLocal(db, tenantId);

  try {
    const { rows } = await db.query(
      `
        SELECT student_id, year_level
        FROM students
        WHERE tenant_id = $1::uuid
          AND user_id = $2::uuid
          AND COALESCE(active, true) = true
        LIMIT 1
      `,
      [tenantId, userId]
    );

    console.log("[student] student lookup", {
      tenant_id: tenantId,
      user_id: userId,
      rowCount: rows?.length || 0,
      first: rows?.[0] || null,
    });

    if (rows && rows[0]) {
      req.user.student_id = req.user.student_id || rows[0].student_id;
      req.user.year_level = req.user.year_level || rows[0].year_level || null;
    }
  } catch (e) {
    console.error("[student] student lookup error:", e);
  }

  console.log("[student] ensureStudentContextTx done", {
    user_id: req.user?.user_id || null,
    tenant_id: req.user?.tenant_id || null,
    student_id: req.user?.student_id || null,
    year_level: req.user?.year_level || null,
    tenant_ambiguous: !!req.user?._tenant_ambiguous,
  });
}

function missingCtx(res, req) {
  const snap = snapshotAuth(req);
  console.warn("[student] missingCtx", snap);

  if (req.user?._tenant_ambiguous) {
    return res.status(400).json({
      error:
        "Ambiguous tenant for this user. Token is missing tenant_id and user exists in multiple tenants.",
      debug: snap,
    });
  }
  return res
    .status(400)
    .json({ error: "Missing tenant_id/student_id", debug: snap });
}

/* =========================
   ✅ S3 HELPERS (UNIT PLAN PDFs)
   ========================= */

function getUnitPlanBucket() {
  return (
    process.env.UNIT_PLAN_BUCKET ||
    process.env.S3_UNIT_PLAN_BUCKET ||
    process.env.AWS_AVATAR_BUCKET ||
    process.env.AWS_S3_BUCKET ||
    process.env.S3_BUCKET ||
    process.env.S3_BUCKET_NAME ||
    process.env.S3_BUCKET_NAME ||
    ""
  );
}

function getUnitPlanRegion() {
  return (
    process.env.UNIT_PLAN_REGION ||
    process.env.S3_UNIT_PLAN_REGION ||
    process.env.AWS_AVATAR_REGION ||
    process.env.AWS_REGION ||
    process.env.AWS_DEFAULT_REGION ||
    "us-east-1"
  );
}

let _s3 = null;
function getS3() {
  if (_s3) return _s3;

  const region = getUnitPlanRegion();
  const bucket = getUnitPlanBucket();

  _s3 = new S3Client({ region });

  console.log("[student] S3 client init", {
    region,
    bucket: bucket || "(missing)",
    hint: "If you see 'bucket does not exist', your region is probably wrong. Set UNIT_PLAN_BUCKET + UNIT_PLAN_REGION to the same bucket/region used by teacher unit PDFs.",
  });

  return _s3;
}

async function listAllObjectsSafe(s3, bucket, prefix) {
  const out = [];
  let ContinuationToken = undefined;

  for (let page = 0; page < 50; page++) {
    const resp = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken,
      })
    );

    const items = resp?.Contents || [];
    out.push(...items);

    if (!resp?.IsTruncated) break;
    ContinuationToken = resp?.NextContinuationToken;
    if (!ContinuationToken) break;
  }

  return out;
}

function isPdfKey(k) {
  return typeof k === "string" && k.toLowerCase().endsWith(".pdf");
}

function pickLatestByLastModified(objs) {
  const list = (objs || []).filter(
    (o) => !!o?.Key && !!o?.LastModified && isPdfKey(o.Key)
  );
  if (!list.length) return null;
  list.sort(
    (a, b) =>
      new Date(b.LastModified).getTime() - new Date(a.LastModified).getTime()
  );
  return list[0] || null;
}

async function findLatestUnitPlanPdfObject({ tenantId, unitId }) {
  const bucket = getUnitPlanBucket();
  const region = getUnitPlanRegion();
  if (!bucket) {
    return {
      error: "Missing unit plan bucket env (UNIT_PLAN_BUCKET recommended)",
    };
  }

  const s3 = getS3();

  const prefixes = [
    `unit-plans/${tenantId}/${unitId}/`,
    `unit-plans/${tenantId}/units/${unitId}/`,
    `unitplans/${tenantId}/${unitId}/`,
    `unit-plans/${tenantId}/${unitId}`,
    `exports/unit-plans/${tenantId}/${unitId}/`,
    `exports/unitplans/${tenantId}/${unitId}/`,
  ];

  console.log("[student] findLatestUnitPlanPdfObject start", {
    tenantId,
    unitId,
    bucket,
    region,
    prefixes,
  });

  let best = null;

  for (const prefix of prefixes) {
    try {
      const objs = await listAllObjectsSafe(s3, bucket, prefix);
      const latest = pickLatestByLastModified(objs);

      console.log("[student] S3 list", {
        bucket,
        region,
        prefix,
        count: objs?.length || 0,
        latestKey: latest?.Key || null,
        latestLastModified: latest?.LastModified || null,
      });

      if (latest && latest.LastModified) {
        if (!best) best = latest;
        else {
          const a = new Date(best.LastModified).getTime();
          const b = new Date(latest.LastModified).getTime();
          if (b > a) best = latest;
        }
      }
    } catch (e) {
      console.warn("[student] S3 list failed", {
        bucket,
        region,
        prefix,
        err: e?.message,
        name: e?.name,
        http: e?.$metadata?.httpStatusCode,
      });
    }
  }

  if (!best?.Key) return { notFound: true };

  let head = null;
  try {
    head = await s3.send(
      new HeadObjectCommand({ Bucket: bucket, Key: best.Key })
    );
  } catch (e) {
    console.warn("[student] HeadObject failed (continuing)", {
      bucket,
      region,
      key: best.Key,
      err: e?.message,
    });
  }

  return {
    bucket,
    key: best.Key,
    last_modified: best.LastModified || null,
    size: typeof best.Size === "number" ? best.Size : null,
    content_type: head?.ContentType || "application/pdf",
  };
}

async function signPdfUrl({ bucket, key }) {
  const s3 = getS3();
  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: "application/pdf",
      ResponseContentDisposition: `inline; filename="unit-plan.pdf"`,
    }),
    { expiresIn: 60 * 10 }
  );
  return url;
}

/* =========================
   ✅ ENROLLMENT CHECK HELPERS
   ========================= */

async function assertStudentEnrolledTx(db, tenantId, studentId, sectionId) {
  const { rows } = await db.query(
    `
      SELECT 1
      FROM enrollments e
      WHERE e.tenant_id = $1
        AND e.student_id = $2
        AND e.section_id = $3
        AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
      LIMIT 1
    `,
    [tenantId, studentId, sectionId]
  );

  return !!rows?.[0];
}

async function loadUnitsForSectionTx(db, tenantId, sectionId) {
  const { rows } = await db.query(
    `
      SELECT DISTINCT
        t.unit_id,
        u.title AS unit_title,
        MAX(t.created_at) AS last_task_created_at
      FROM tasks t
      LEFT JOIN units u
        ON u.tenant_id = t.tenant_id
       AND u.unit_id = t.unit_id
      WHERE t.tenant_id = $1
        AND t.section_id = $2
        AND t.unit_id IS NOT NULL
      GROUP BY t.unit_id, u.title
      ORDER BY MAX(t.created_at) DESC NULLS LAST
    `,
    [tenantId, sectionId]
  );

  return (rows || []).map((r) => ({
    unit_id: r.unit_id,
    title: r.unit_title || "Unit",
    last_task_created_at: r.last_task_created_at || null,
  }));
}

async function findSectionForUnitStudentEnrolledTx(
  db,
  tenantId,
  studentId,
  unitId
) {
  const { rows } = await db.query(
    `
      WITH enrolled AS (
        SELECT DISTINCT e.section_id
        FROM enrollments e
        WHERE e.tenant_id = $1
          AND e.student_id = $2
          AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
      )
      SELECT DISTINCT t.section_id
      FROM tasks t
      JOIN enrolled en ON en.section_id = t.section_id
      WHERE t.tenant_id = $1
        AND t.unit_id = $3::uuid
      LIMIT 5
    `,
    [tenantId, studentId, unitId]
  );

  if (!rows?.length) return { found: false, section_id: null };
  if (rows.length === 1) return { found: true, section_id: rows[0].section_id };

  console.warn(
    "[student] unit belongs to multiple enrolled sections (picking first)",
    {
      tenantId,
      studentId,
      unitId,
      sections: rows.map((r) => r.section_id),
    }
  );

  return { found: true, section_id: rows[0].section_id };
}

/* =========================
   ✅ CATALOG CONTEXT FOR UNIT (so student sees full AO text)
   ========================= */

async function loadUnitCatalogContextTx(db, tenantId, unitId) {
  // Must run under the student's tenant
  await setRlsTenantLocal(db, tenantId);

  const { rows } = await db.query(
    `
      SELECT
        u.unit_id,
        u.section_id,
        c.class_id,
        c.name AS class_name,

        sub.subject_id,
        sub.code AS subject_code,
        sub.name AS subject_name,

        cur.curriculum_id,
        cur.name AS curriculum_name,
        cur.version AS curriculum_version

      FROM units u
      JOIN sections s
        ON s.tenant_id = u.tenant_id
       AND s.section_id = u.section_id

      JOIN classes c
        ON c.tenant_id = s.tenant_id
       AND c.class_id = s.class_id

      LEFT JOIN subjects sub
        ON sub.tenant_id = c.tenant_id
       AND sub.subject_id = c.subject_id

      LEFT JOIN curriculums cur
        ON cur.tenant_id = sub.tenant_id
       AND cur.curriculum_id = sub.curriculum_id

      WHERE u.tenant_id = $1::uuid
        AND u.unit_id   = $2::uuid
      LIMIT 1
    `,
    [tenantId, unitId]
  );

  return rows?.[0] || null;
}

async function loadCatalogTextForUnitStandardsTx(db, {
  tenantId,
  unitId,
  curriculumName,
  subjectCode,
  subjectName,
}) {
  const superTenantId = await getSuperadminTenantId(db);

  // read view as SUPERADMIN
  await setRlsTenantLocal(db, superTenantId);

  const stdRes = await db.query(
    `
      WITH us_norm AS (
        SELECT
          us.id,
          us.tenant_id,
          us.unit_id,
          us.standard_id,
          us.strand_id,
          NULLIF(UPPER(BTRIM(us.standard_code)), '') AS standard_code_norm,
          NULLIF(UPPER(BTRIM(us.strand_code)),   '') AS strand_code_norm
        FROM unit_standards us
        WHERE us.tenant_id = $1::uuid
          AND us.unit_id   = $2::uuid
      ),
      std_catalog AS (
        SELECT
          UPPER(BTRIM(v.standard_code)) AS standard_code_norm,
          MAX(v.standard_title)         AS standard_title,
          MAX(v.standard_description)   AS standard_description,
          MAX(v.curriculum_name)        AS curriculum_name,
          MAX(v.subject_code)           AS subject_code,
          MAX(v.subject_name)           AS subject_name
        FROM v_admin_catalog_standards_strands v
        WHERE ($3 = '' OR v.curriculum_name = $3)
          AND ($4 = '' OR v.subject_code = $4)
        GROUP BY UPPER(BTRIM(v.standard_code))
      ),
      strand_catalog AS (
        SELECT
          UPPER(BTRIM(v.standard_code)) AS standard_code_norm,
          UPPER(BTRIM(v.strand_code))   AS strand_code_norm,
          MAX(v.strand_title)           AS strand_title,
          MAX(v.strand_description)     AS strand_description
        FROM v_admin_catalog_standards_strands v
        WHERE ($3 = '' OR v.curriculum_name = $3)
          AND ($4 = '' OR v.subject_code = $4)
          AND v.strand_code IS NOT NULL
          AND length(BTRIM(v.strand_code)) > 0
        GROUP BY
          UPPER(BTRIM(v.standard_code)),
          UPPER(BTRIM(v.strand_code))
      )
      SELECT
        usn.id,
        usn.unit_id,
        usn.tenant_id,

        -- original linkage fields (kept for debugging)
        usn.standard_id,
        usn.strand_id,
        usn.standard_code_norm AS standard_code_raw,
        usn.strand_code_norm   AS strand_code_raw,

        -- resolved from catalog view
        sc.standard_title,
        sc.standard_description,
        sc.curriculum_name,
        sc.subject_code,
        sc.subject_name,

        stc.strand_title,
        stc.strand_description,

        -- always-populated outputs for frontend grouping
        usn.standard_code_norm AS standard_code_out,
        usn.strand_code_norm   AS strand_code_out

      FROM us_norm usn
      LEFT JOIN std_catalog sc
        ON sc.standard_code_norm = usn.standard_code_norm
      LEFT JOIN strand_catalog stc
        ON stc.standard_code_norm = usn.standard_code_norm
       AND stc.strand_code_norm   = usn.strand_code_norm
      ORDER BY
        usn.standard_code_norm ASC,
        usn.strand_code_norm ASC
    `,
    [
      tenantId,
      unitId,
      String(curriculumName || ""),
      String(subjectCode || ""),
    ]
  );

  // restore student tenant
  await setRlsTenantLocal(db, tenantId);

  console.log("[student] unit standards loaded (catalog view)", {
    tenantId,
    unitId,
    curriculumName: curriculumName || "",
    subjectCode: subjectCode || "",
    subjectName: subjectName || "",
    rows: stdRes.rowCount || 0,
    sample: (stdRes.rows || []).slice(0, 10),
  });

  const normalized = (stdRes.rows || []).map((r) => ({
    ...r,
    standard_code:
      (r.standard_code_out || r.standard_code_raw || "")
        .toString()
        .trim()
        .toUpperCase() || null,
    strand_code:
      (r.strand_code_out || r.strand_code_raw || "")
        .toString()
        .trim()
        .toUpperCase() || null,

    // frontend-friendly (never null)
    standard_title: r.standard_title || "",
    standard_description: r.standard_description || "",
    strand_title: r.strand_title || "",
    strand_description: r.strand_description || "",

    // nice-to-have context (optional for UI)
    curriculum_name: r.curriculum_name || curriculumName || "",
    subject_code: r.subject_code || subjectCode || "",
    subject_name: r.subject_name || subjectName || "",
  }));

  const unresolved = normalized.filter(
    (x) => x.standard_code && (!x.standard_title || !x.standard_description)
  );
  if (unresolved.length) {
    console.log("[student] ⚠️ unresolved standards (catalog view)", {
      count: unresolved.length,
      sample: unresolved.slice(0, 10).map((x) => ({
        standard_code: x.standard_code,
        strand_code: x.strand_code,
        standard_title_len: (x.standard_title || "").length,
        strand_title_len: (x.strand_title || "").length,
      })),
    });
  }

  return normalized;
}

/* =========================
   STUDENT: ME
   ========================= */
router.get("/me", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);
      return {
        user_id: req.user?.user_id || null,
        tenant_id: req.user?.tenant_id || null,
        student_id: req.user?.student_id || null,
        year_level: req.user?.year_level || null,
      };
    });

    return res.json(out);
  } catch (e) {
    console.error("[student/me] error", e);
    return res.status(500).json({ error: "Failed to load /me" });
  }
});

/* =========================
   ✅ STUDENT: CLASSES (ENROLLED SECTIONS)
   ========================= */
async function loadStudentClassesTx(db, tenantId, studentId) {
  const sql = `
    SELECT
      s.section_id,
      s.code AS section_code,
      s.academic_year,
      s.is_archived,

      c.class_id,
      c.name AS class_name,
      c.year_level AS class_year_level,

      sub.subject_id,
      sub.code AS subject_code,
      sub.name AS subject_name,

      s.teacher_user_id,
      u.full_name AS teacher_name,
      u.email AS teacher_email

    FROM enrollments e
    JOIN sections s
      ON s.tenant_id = e.tenant_id
     AND s.section_id = e.section_id

    JOIN classes c
      ON c.tenant_id = s.tenant_id
     AND c.class_id = s.class_id

    LEFT JOIN subjects sub
      ON sub.tenant_id = c.tenant_id
     AND sub.subject_id = c.subject_id

    LEFT JOIN users u
      ON u.tenant_id = s.tenant_id
     AND u.user_id = s.teacher_user_id

    WHERE e.tenant_id = $1
      AND e.student_id = $2
      AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
      AND COALESCE(s.is_archived, false) = false

    ORDER BY
      sub.name NULLS LAST,
      c.name,
      s.code
  `;

  const { rows } = await db.query(sql, [tenantId, studentId]);

  const seen = new Set();
  const out = [];
  for (const r of rows || []) {
    const k = String(r.section_id);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

router.get("/classes", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id;
      const studentId = req.user?.student_id;

      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocal(db, tenantId);

      const classes = await loadStudentClassesTx(db, tenantId, studentId);

      console.log("[student/classes] ok", {
        tenant_id: tenantId,
        student_id: studentId,
        count: classes.length,
        sample: classes.slice(0, 2),
      });

      return { classes };
    });

    if (out?.__missing) return missingCtx(res, req);
    return res.json(out);
  } catch (e) {
    console.error("[student/classes] error:", e);
    return res.status(500).json({ error: "Failed to load student classes" });
  }
});

// ✅ alias for older frontend calls
router.get("/my-classes", requireStudent, async (req, res) => {
  req.url = "/classes";
  return router.handle(req, res);
});

/* =========================
   ✅ STUDENT: TASKS (MONTH LIST)
   ========================= */
router.get("/tasks", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id;
      const studentId = req.user?.student_id;
      const { month } = req.query;

      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocal(db, tenantId);

      const {
        startTS,
        endTS,
        month: normalizedMonth,
      } = monthRange(String(month || ""));
      console.log("[student/tasks] query", {
        tenantId,
        studentId,
        month,
        normalizedMonth,
        startTS,
        endTS,
      });

      const sql = `
        WITH enrolled AS (
          SELECT DISTINCT e.section_id
          FROM enrollments e
          WHERE e.tenant_id = $1
            AND e.student_id = $2
            AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
        )
        SELECT
          t.task_id,
          t.title,
          t.type,
          t.due_at,
          t.weight,
          t.allow_dropbox_submission,

          t.section_id,
          s.code AS section_code,

          c.class_id,
          c.name AS class_name,

          sub.subject_id,
          sub.name AS subject_name,
          sub.code AS subject_code,

          t.unit_id,
          u.title AS unit_title

        FROM tasks t
        JOIN enrolled en
          ON en.section_id = t.section_id

        JOIN sections s
          ON s.tenant_id = t.tenant_id
         AND s.section_id = t.section_id

        JOIN classes c
          ON c.tenant_id = s.tenant_id
         AND c.class_id = s.class_id

        LEFT JOIN subjects sub
          ON sub.tenant_id = c.tenant_id
         AND sub.subject_id = c.subject_id

        LEFT JOIN units u
          ON u.tenant_id = t.tenant_id
         AND u.unit_id = t.unit_id

        WHERE t.tenant_id = $1
          AND t.due_at >= $3::timestamp
          AND t.due_at <  $4::timestamp

        ORDER BY t.due_at ASC NULLS LAST, t.created_at DESC NULLS LAST
      `;

      const { rows } = await db.query(sql, [
        tenantId,
        studentId,
        startTS,
        endTS,
      ]);

      console.log("[student/tasks] ok", {
        rowCount: rows?.length || 0,
        sample: (rows || []).slice(0, 3),
      });

      return {
        month: normalizedMonth,
        tasks: (rows || []).map((r) => ({
          ...r,
          color: taskColorFromType(r.type),
        })),
      };
    });

    if (out?.__missing) return missingCtx(res, req);
    return res.json(out);
  } catch (e) {
    console.error("[student/tasks] error:", e);
    return res.status(500).json({ error: "Failed to load tasks" });
  }
});

/* =========================
   ✅ STUDENT: TASK READ (SINGLE)
   ========================= */
router.get("/tasks/:taskId", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const { taskId } = req.params;

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id;
      const studentId = req.user?.student_id;

      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocal(db, tenantId);

      console.log("[student/task] query", { tenantId, studentId, taskId });

      const sql = `
        WITH enrolled AS (
          SELECT DISTINCT e.section_id
          FROM enrollments e
          WHERE e.tenant_id = $1
            AND e.student_id = $2
            AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
        )
        SELECT
          t.task_id,
          t.tenant_id,
          t.section_id,
          s.code AS section_code,

          t.unit_id,
          u.title AS unit_title,

          t.title,
          t.type,
          t.description,
          t.due_at,
          t.weight,
          t.allow_dropbox_submission,

          c.class_id,
          c.name AS class_name,
          c.year_level,

          sub.subject_id,
          sub.name AS subject_name,
          sub.code AS subject_code

        FROM tasks t
        JOIN enrolled en
          ON en.section_id = t.section_id

        JOIN sections s
          ON s.tenant_id = t.tenant_id
         AND s.section_id = t.section_id

        JOIN classes c
          ON c.tenant_id = s.tenant_id
         AND c.class_id = s.class_id

        LEFT JOIN subjects sub
          ON sub.tenant_id = c.tenant_id
         AND sub.subject_id = c.subject_id

        LEFT JOIN units u
          ON u.tenant_id = t.tenant_id
         AND u.unit_id = t.unit_id

        WHERE t.tenant_id = $1
          AND t.task_id = $3::uuid
        LIMIT 1
      `;

      const { rows } = await db.query(sql, [tenantId, studentId, taskId]);
      const row = rows?.[0] || null;

      console.log("[student/task] result", {
        found: !!row,
        tenant_id: tenantId,
        student_id: studentId,
        task_id: taskId,
        sample: row
          ? {
              task_id: row.task_id,
              title: row.title,
              type: row.type,
              due_at: row.due_at,
              section_id: row.section_id,
              unit_id: row.unit_id,
            }
          : null,
      });

      if (!row) return { __notFound: true };

      return { ...row, color: taskColorFromType(row.type) };
    });

    if (out?.__missing) return missingCtx(res, req);

    if (out?.__notFound) {
      return res.status(404).json({
        error: "Task not found (or not enrolled in the class for this task).",
        debug: { task_id: taskId, auth: snapshotAuth(req) },
      });
    }

    return res.json(out);
  } catch (e) {
    console.error("[student/task] error:", e);
    return res.status(500).json({ error: "Failed to load task" });
  }
});

/* =========================
   ✅ STUDENT: EVENTS
   ========================= */
router.get("/events", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id;
      const studentId = req.user?.student_id;
      const yearLevel = req.user?.year_level;
      const { month } = req.query;

      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocal(db, tenantId);

      const {
        startTS,
        endTS,
        startISOZ,
        endISOZ,
        month: normalizedMonth,
      } = monthRange(String(month || ""));

      console.log("[student/events] query", {
        tenantId,
        studentId,
        yearLevel: String(yearLevel || ""),
        month,
        normalizedMonth,
        startISOZ,
        endISOZ,
        startTS,
        endTS,
      });

      const eventsSql = `
        SELECT
          e.event_id,
          e.title,
          e.start_at,
          e.end_at,
          e.audience_type
        FROM school_calendar_events e
        WHERE e.tenant_id = $1
          AND e.start_at <  $3::timestamptz
          AND COALESCE(e.end_at, e.start_at) >= $2::timestamptz
          AND (
            e.audience_type = 'ALL_SCHOOL'
            OR (
              e.audience_type = 'GUARDIANS_BY_YEAR_LEVEL'
              AND $4 <> ''
              AND EXISTS (
                SELECT 1
                FROM school_calendar_event_year_levels yl
                WHERE yl.event_id = e.event_id
                  AND yl.tenant_id = e.tenant_id
                  AND yl.year_level = $4
              )
            )
          )
        ORDER BY e.start_at ASC
      `;

      const tasksSql = `
        SELECT
          t.task_id,
          t.section_id,
          t.unit_id,
          t.title,
          t.type,
          t.due_at,
          s.code AS section_code,
          sub.name AS subject_name
        FROM tasks t
        JOIN enrollments e
          ON e.tenant_id = t.tenant_id
         AND e.section_id = t.section_id
         AND e.student_id = $2
         AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
        JOIN sections s
          ON s.tenant_id = t.tenant_id
         AND s.section_id = t.section_id
        JOIN classes c
          ON c.tenant_id = s.tenant_id
         AND c.class_id = s.class_id
        LEFT JOIN subjects sub
          ON sub.tenant_id = c.tenant_id
         AND sub.subject_id = c.subject_id
        WHERE t.tenant_id = $1
          AND t.due_at >= $3::timestamp
          AND t.due_at <  $4::timestamp
        ORDER BY t.due_at ASC
      `;

      const [ev, tk] = await Promise.all([
        db.query(eventsSql, [
          tenantId,
          startISOZ,
          endISOZ,
          String(yearLevel || ""),
        ]),
        db.query(tasksSql, [tenantId, studentId, startTS, endTS]),
      ]);

      console.log("[student/events] db results", {
        schoolEventsCount: ev.rows?.length || 0,
        tasksCount: tk.rows?.length || 0,
        schoolEventSample: (ev.rows || []).slice(0, 2),
        taskSample: (tk.rows || []).slice(0, 2),
      });

      const schoolEvents = ev.rows.map((r) => ({
        event_id: `EVT-${r.event_id}`,
        kind: "SCHOOL_EVENT",
        title: r.title,
        audience_type: r.audience_type || "ALL_SCHOOL",
        color: "#2563eb",
        dateISO: isoDateOnly(r.start_at),
        start_at: r.start_at,
        end_at: r.end_at,
      }));

      const taskEvents = tk.rows.map((r) => ({
        event_id: `TASK-${r.task_id}`,
        kind: "TASK",
        title: r.title,
        audience_type: "STUDENT",
        color: taskColorFromType(r.type),
        dateISO: isoDateOnly(r.due_at),
        task: {
          task_id: r.task_id,
          section_id: r.section_id,
          unit_id: r.unit_id,
          title: r.title,
          type: r.type,
          due_at: r.due_at,
          section_code: r.section_code,
          subject_name: r.subject_name || null,
          color: taskColorFromType(r.type),
        },
      }));

      const grouped = groupEventsByIsoDay([...schoolEvents, ...taskEvents]);
      console.log("[student/events] grouped", {
        keysCount: Object.keys(grouped).length,
        sampleKeys: Object.keys(grouped).slice(0, 10),
      });

      return { events_by_day: grouped };
    });

    if (out?.__missing) return missingCtx(res, req);
    return res.json(out);
  } catch (e) {
    console.error("[student/events] error:", e);
    return res.status(500).json({ error: "Failed to load events" });
  }
});

/* =========================
   ✅ STUDENT: DASHBOARD
   ========================= */
router.get("/dashboard", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id;
      const studentId = req.user?.student_id;
      const yearLevel = req.user?.year_level;
      const { month } = req.query;

      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocal(db, tenantId);

      const {
        startTS,
        endTS,
        startISOZ,
        endISOZ,
        month: normalizedMonth,
      } = monthRange(String(month || ""));

      console.log("[student/dashboard] query", {
        tenantId,
        studentId,
        yearLevel: String(yearLevel || ""),
        month,
        normalizedMonth,
        startTS,
        endTS,
        startISOZ,
        endISOZ,
      });

      const [ev, tk] = await Promise.all([
        db.query(
          `
            SELECT e.event_id, e.title, e.start_at, e.end_at, e.audience_type
            FROM school_calendar_events e
            WHERE e.tenant_id = $1
              AND e.start_at <  $3::timestamptz
              AND COALESCE(e.end_at, e.start_at) >= $2::timestamptz
              AND (
                e.audience_type = 'ALL_SCHOOL'
                OR (
                  e.audience_type = 'GUARDIANS_BY_YEAR_LEVEL'
                  AND $4 <> ''
                  AND EXISTS (
                    SELECT 1
                    FROM school_calendar_event_year_levels yl
                    WHERE yl.event_id = e.event_id
                      AND yl.tenant_id = e.tenant_id
                      AND yl.year_level = $4
                  )
                )
              )
            ORDER BY e.start_at ASC
          `,
          [tenantId, startISOZ, endISOZ, String(yearLevel || "")]
        ),
        db.query(
          `
            WITH enrolled AS (
              SELECT DISTINCT e.section_id
              FROM enrollments e
              WHERE e.tenant_id = $1
                AND e.student_id = $2
                AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
            )
            SELECT
              t.task_id,
              t.unit_id,
              t.section_id,
              t.title,
              t.type,
              t.due_at,
              t.weight,
              s.code AS section_code,
              c.name AS class_name,
              c.year_level,
              sub.name AS subject_name
            FROM tasks t
            JOIN enrolled en
              ON en.section_id = t.section_id
            JOIN sections s
              ON s.tenant_id = t.tenant_id
             AND s.section_id = t.section_id
            JOIN classes c
              ON c.tenant_id = s.tenant_id
             AND c.class_id = s.class_id
            LEFT JOIN subjects sub
              ON sub.tenant_id = c.tenant_id
             AND sub.subject_id = c.subject_id
            WHERE t.tenant_id = $1
              AND t.due_at >= $3::timestamp
              AND t.due_at <  $4::timestamp
            ORDER BY t.due_at ASC NULLS LAST, t.created_at DESC NULLS LAST
          `,
          [tenantId, studentId, startTS, endTS]
        ),
      ]);

      const schoolEvents = (ev.rows || []).map((r) => ({
        event_id: `EVT-${r.event_id}`,
        kind: "SCHOOL_EVENT",
        title: r.title,
        audience_type: r.audience_type || "ALL_SCHOOL",
        color: "#2563eb",
        dateISO: isoDateOnly(r.start_at),
        start_at: r.start_at,
        end_at: r.end_at,
      }));

      const tasks = (tk.rows || []).map((r) => ({
        ...r,
        color: taskColorFromType(r.type),
      }));

      const taskEvents = tasks
        .filter((t) => !!t.due_at)
        .map((t) => ({
          event_id: `TASK-${t.task_id}`,
          kind: "TASK",
          title: t.title,
          color: taskColorFromType(t.type),
          dateISO: isoDateOnly(t.due_at),
          task: t,
        }));

      const eventsByDay = groupEventsByIsoDay([...schoolEvents, ...taskEvents]);

      return {
        meta: {
          month: normalizedMonth,
          tenant_id: tenantId,
          student_id: studentId,
        },
        school_events: schoolEvents,
        tasks,
        events_by_day: eventsByDay,
      };
    });

    if (out?.__missing) return missingCtx(res, req);
    return res.json(out);
  } catch (e) {
    console.error("[student/dashboard] error:", e);
    return res.status(500).json({ error: "Failed to load student dashboard" });
  }
});

/* =========================
   ✅ NEW: STUDENT CLASS WORKSPACE - UNIT PLAN PDFs
   ========================= */

async function handleSectionUnitPlan(req, res) {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const sectionId = String(req.params.sectionId || "").trim();

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id;
      const studentId = req.user?.student_id;

      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocal(db, tenantId);

      console.log("[student/unit-plan] section request", {
        tenantId,
        studentId,
        sectionId,
        bucket: getUnitPlanBucket() || "(missing)",
        region: getUnitPlanRegion(),
      });

      const enrolled = await assertStudentEnrolledTx(
        db,
        tenantId,
        studentId,
        sectionId
      );
      if (!enrolled) return { __forbidden: true };

      const units = await loadUnitsForSectionTx(db, tenantId, sectionId);

      const results = [];
      for (const u of units) {
        const unitId = u?.unit_id ? String(u.unit_id) : "";
        if (!unitId) continue;

        let pdf = null;
        try {
          const found = await findLatestUnitPlanPdfObject({ tenantId, unitId });
          if (found?.error || found?.notFound) {
            pdf = null;
          } else if (found?.bucket && found?.key) {
            const url = await signPdfUrl({
              bucket: found.bucket,
              key: found.key,
            });
            pdf = {
              url,
              key: found.key,
              last_modified: found.last_modified || null,
              size: found.size || null,
              content_type: found.content_type || "application/pdf",
            };
          }
        } catch (e) {
          console.warn("[student/unit-plan] failed to sign/find pdf", {
            unitId,
            err: e?.message,
          });
          pdf = null;
        }

        results.push({
          unit_id: unitId,
          title: String(u?.title || u?.unit_title || "Unit"),
          last_task_created_at: u?.last_task_created_at || null,
          pdf,
        });
      }

      results.sort((a, b) => {
        const ap = a?.pdf?.last_modified
          ? new Date(a.pdf.last_modified).getTime()
          : 0;
        const bp = b?.pdf?.last_modified
          ? new Date(b.pdf.last_modified).getTime()
          : 0;
        if (!!a.pdf !== !!b.pdf) return a.pdf ? -1 : 1;
        if (bp !== ap) return bp - ap;
        const at = a?.last_task_created_at
          ? new Date(a.last_task_created_at).getTime()
          : 0;
        const bt = b?.last_task_created_at
          ? new Date(b.last_task_created_at).getTime()
          : 0;
        return bt - at;
      });

      console.log("[student/unit-plan] response ready", {
        sectionId,
        unitsCount: results.length,
        pdfCount: results.filter((x) => !!x.pdf).length,
        sample: results.slice(0, 3).map((x) => ({
          unit_id: x.unit_id,
          has_pdf: !!x.pdf,
          key: x.pdf?.key || null,
        })),
      });

      return { section_id: sectionId, units: results };
    });

    if (out?.__missing) return missingCtx(res, req);

    if (out?.__forbidden) {
      return res.status(403).json({
        error: "Not enrolled in this class/section.",
        debug: { section_id: sectionId, auth: snapshotAuth(req) },
      });
    }

    return res.json(out);
  } catch (e) {
    console.error("[student/unit-plan] error:", e);
    return res.status(500).json({ error: "Failed to load unit plan" });
  }
}

router.get(
  "/classes/:sectionId/unit-plan",
  requireStudent,
  handleSectionUnitPlan
);
router.get(
  "/sections/:sectionId/unit-plan",
  requireStudent,
  handleSectionUnitPlan
);

/**
 * GET /student/units/:unitId/unit-plan/pdf
 */
async function handleUnitPlanPdf(req, res) {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const unitId = String(req.params.unitId || "").trim();

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id;
      const studentId = req.user?.student_id;

      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocal(db, tenantId);

      console.log("[student/unit-plan/pdf] request", {
        tenantId,
        studentId,
        unitId,
        bucket: getUnitPlanBucket() || "(missing)",
        region: getUnitPlanRegion(),
      });

      const rel = await findSectionForUnitStudentEnrolledTx(
        db,
        tenantId,
        studentId,
        unitId
      );
      if (!rel?.found || !rel?.section_id) return { __forbidden: true };

      const found = await findLatestUnitPlanPdfObject({ tenantId, unitId });
      if (found?.error) return { __cfgError: found.error };
      if (found?.notFound) return { __notFound: true };

      const url = await signPdfUrl({ bucket: found.bucket, key: found.key });

      return {
        unit_id: unitId,
        section_id: rel.section_id,
        pdf: {
          url,
          key: found.key,
          last_modified: found.last_modified || null,
          size: found.size || null,
          content_type: found.content_type || "application/pdf",
        },
      };
    });

    if (out?.__missing) return missingCtx(res, req);

    if (out?.__forbidden) {
      return res.status(403).json({
        error: "Not enrolled in a class that provides this unit.",
        debug: { unit_id: unitId, auth: snapshotAuth(req) },
      });
    }

    if (out?.__cfgError) {
      return res.status(500).json({
        error: out.__cfgError,
        debug: {
          hint: "Set UNIT_PLAN_BUCKET + UNIT_PLAN_REGION to the same bucket/region used by teacher PDFs (teacher writes to AWS_AVATAR_BUCKET/AWS_AVATAR_REGION).",
        },
      });
    }

    if (out?.__notFound) {
      return res.status(404).json({
        error: "No PDF export found for this unit yet.",
        debug: { unit_id: unitId },
      });
    }

    return res.json(out);
  } catch (e) {
    console.error("[student/unit-plan/pdf] error:", e);
    return res.status(500).json({ error: "Failed to load unit plan PDF" });
  }
}

router.get("/units/:unitId/unit-plan/pdf", requireStudent, handleUnitPlanPdf);

// ✅ compat alias for your frontend typo: /unit-pllan/pdf
router.get("/units/:unitId/unit-pllan/pdf", requireStudent, handleUnitPlanPdf);

/* =========================
   ✅ TEMP compat aliases for frontend typos (resources)
   ========================= */

router.get(
  "/classes/:sectionId/resouurces",
  requireStudent,
  async (req, res) => {
    console.warn("[student] compat route hit: /classes/:sectionId/resouurces", {
      sectionId: req.params.sectionId,
    });
    return res.json({
      resources: [],
      note: "compat route: fix frontend typo 'resouurces' -> 'resources'",
    });
  }
);

router.get(
  "/sections/:sectionId/resoources",
  requireStudent,
  async (req, res) => {
    console.warn(
      "[student] compat route hit: /sections/:sectionId/resoources",
      {
        sectionId: req.params.sectionId,
      }
    );
    return res.json({
      resources: [],
      note: "compat route: fix frontend typo 'resoources' -> 'resources'",
    });
  }
);

/* =========================
   ✅ STUDENT: UNIT READ (WITH FULL CATALOG TEXT)
   This is the route your StudentTaskReadPage calls:
   GET /student/units/:unitId
   ========================= */

router.get("/units/:unitId", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const unitId = String(req.params.unitId || "").trim();

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id || null;
      const studentId = req.user?.student_id || null;
      const userId = req.user?.user_id || null;

      console.log("[student] GET /units/:unitId (hydrated)", {
        unitId,
        tenantId,
        studentId,
        userId,
        authSnap: snapshotAuth(req),
      });

      if (!tenantId || !studentId) return { __missing: true };

      // Student tenant for security checks
      await setRlsTenantLocal(db, tenantId);

      // ✅ SECURITY GATE: must be enrolled in the section that owns this unit
      const unitRes = await db.query(
        `
          SELECT
            u.unit_id,
            u.section_id,
            u.title,
            u.academic_year,
            u.term_number,
            u.start_date,
            u.end_date,
            u.updated_at,
            u.created_at
          FROM units u
          JOIN enrollments e
            ON e.tenant_id  = u.tenant_id
           AND e.section_id = u.section_id
           AND e.student_id = $2::uuid
           AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
          WHERE u.tenant_id = $1::uuid
            AND u.unit_id   = $3::uuid
          LIMIT 1
        `,
        [tenantId, studentId, unitId]
      );

      if (unitRes.rowCount === 0) return { __notFound: true };

      const unit = unitRes.rows[0];

      // ✅ Pull curriculum + subject context for this unit (so view returns the right AO text)
      const ctx = await loadUnitCatalogContextTx(db, tenantId, unitId);

      console.log("[student] unit catalog ctx", {
        unitId,
        tenantId,
        ctx: ctx
          ? {
              curriculum_name: ctx.curriculum_name || null,
              curriculum_version: ctx.curriculum_version || null,
              subject_code: ctx.subject_code || null,
              subject_name: ctx.subject_name || null,
              subject_id: ctx.subject_id || null,
              class_id: ctx.class_id || null,
            }
          : null,
      });

      const curriculumName = String(ctx?.curriculum_name || "").trim();
      const subjectCode = String(ctx?.subject_code || "").trim();
      const subjectName = String(ctx?.subject_name || "").trim();

      // ✅ Standards + Strands text from v_admin_catalog_standards_strands (SUPERADMIN view)
      const standards = await loadCatalogTextForUnitStandardsTx(db, {
        tenantId,
        unitId,
        curriculumName,
        subjectCode,
        subjectName,
      });

      return {
        unit,
        standards,
        catalog_context: {
          curriculum_name: curriculumName,
          subject_code: subjectCode,
          subject_name: subjectName,
        },
      };
    });

    if (out?.__missing) return missingCtx(res, req);

    if (out?.__notFound) {
      return res.status(404).json({
        error: "Unit not found (or you do not have access).",
        debug: { unit_id: unitId, auth: snapshotAuth(req) },
      });
    }

    return res.json(out);
  } catch (err) {
    console.error("❌ [student] GET /units/:unitId error:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load unit standards",
    });
  }
});

export default router;
