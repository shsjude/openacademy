// C:\Users\otunb\openacademy\server\routes\student.js
import express from "express";
import { requireStudent } from "../middleware/authMiddleware.js";

// ✅ S3 (for Unit Plan PDFs + Student Submissions)
import {
  S3Client,
  ListObjectsV2Command,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import multer from "multer";
import crypto from "crypto";

const router = express.Router();

/* =========================
   ✅ PERF/RELIABILITY SETTINGS
   ========================= */

const IS_PROD = process.env.NODE_ENV === "production";

// Safe defaults; tune via env if you want.
const ORIGIN_ALLOWLIST = String(
  process.env.STUDENT_CORS_ORIGINS || "http://localhost:3000"
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const S3_TIMEOUT_MS = Number(process.env.S3_TIMEOUT_MS || 4500);
const S3_LIST_MAX_PAGES = Number(process.env.S3_LIST_MAX_PAGES || 25);

// Concurrency limits prevent stampeding S3 and keep Node responsive
const UNIT_PLAN_S3_CONCURRENCY = Number(
  process.env.UNIT_PLAN_S3_CONCURRENCY || 5
);
const SUBMISSION_SIGN_CONCURRENCY = Number(
  process.env.SUBMISSION_SIGN_CONCURRENCY || 8
);

// TTL caches (in-memory, per-process). Keep modest; values change eventually.
const CACHE_TTL_UNIT_PLAN_META_MS = Number(
  process.env.CACHE_TTL_UNIT_PLAN_META_MS || 5 * 60 * 1000
); // 5 min
const CACHE_TTL_SIGNED_URL_MS = Number(
  process.env.CACHE_TTL_SIGNED_URL_MS || 9 * 60 * 1000
); // 9 min (signed url expires 10 min)
const CACHE_TTL_STANDARDS_MS = Number(
  process.env.CACHE_TTL_STANDARDS_MS || 30 * 60 * 1000
); // 30 min

/* =========================
   ✅ CORS + CACHING (production-grade)
   - Don’t globally no-store; set cache per route.
   ========================= */
router.use((req, res, next) => {
  const origin = req.headers.origin;

  // CORS
  if (origin && ORIGIN_ALLOWLIST.includes(origin)) {
    res.header("Access-Control-Allow-Origin", origin);
  } else if (!origin && ORIGIN_ALLOWLIST.length === 1) {
    // non-browser / server-to-server
    res.header("Access-Control-Allow-Origin", ORIGIN_ALLOWLIST[0]);
  }

  res.header("Vary", "Origin");
  res.header("Access-Control-Allow-Credentials", "true");
  res.header(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, Accept, Cache-Control, Pragma"
  );
  res.header(
    "Access-Control-Allow-Methods",
    "GET,POST,PUT,PATCH,DELETE,OPTIONS"
  );

  // Security + proxies
  res.header("X-Content-Type-Options", "nosniff");

  if (req.method === "OPTIONS") return res.sendStatus(204);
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

// NOTE: We keep is_local=true to avoid tenant leaks across pooled connections.
// This is why we keep using withTx where multiple queries need RLS context.
async function setRlsTenantLocal(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, true);", [
    tenantId,
  ]);
}

// Avoid repeating set_config within the same request/transaction.
async function setRlsTenantLocalOnce(req, tenantId) {
  const db = req.db;
  if (!db?.query || !tenantId) return;
  if (req._rls_tenant_id && req._rls_tenant_id === tenantId) return;
  await setRlsTenantLocal(db, tenantId);
  req._rls_tenant_id = tenantId;
}

function setPrivateCache(res, seconds) {
  // Student data is private; allow short-lived caching to improve perceived speed.
  // Most frontends will still revalidate on navigation; this helps with quick reloads.
  res.setHeader("Cache-Control", `private, max-age=${seconds}`);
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
   BASIC HELPERS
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
  const t = String(type || "")
    .toUpperCase()
    .trim();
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

function missingCtx(res, req) {
  const snap = snapshotAuth(req);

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
   SIMPLE TTL CACHE + CONCURRENCY LIMITER
   ========================= */

function createTtlCache() {
  const map = new Map(); // key -> { exp:number, val:any }
  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (hit.exp <= Date.now()) {
        map.delete(key);
        return undefined;
      }
      return hit.val;
    },
    set(key, val, ttlMs) {
      map.set(key, { exp: Date.now() + ttlMs, val });
    },
    delete(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
}

function createLimiter(concurrency) {
  let active = 0;
  const queue = [];

  const runNext = () => {
    if (active >= concurrency) return;
    const job = queue.shift();
    if (!job) return;

    active += 1;
    const { fn, resolve, reject } = job;

    Promise.resolve()
      .then(fn)
      .then(resolve, reject)
      .finally(() => {
        active -= 1;
        runNext();
      });
  };

  return function limit(fn) {
    return new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      runNext();
    });
  };
}

const unitPlanLimiter = createLimiter(
  Math.max(1, UNIT_PLAN_S3_CONCURRENCY)
);
const submissionSignLimiter = createLimiter(
  Math.max(1, SUBMISSION_SIGN_CONCURRENCY)
);

const unitPlanMetaCache = createTtlCache();
const signedUrlCache = createTtlCache();
const standardsCache = createTtlCache();

// Optional: keep a small in-flight dedupe to prevent stampedes
const inflight = new Map();
async function dedupeInflight(key, fn) {
  if (inflight.has(key)) return inflight.get(key);
  const p = Promise.resolve()
    .then(fn)
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/* =========================
   ✅ S3 HELPERS (UNIT PLAN PDFs + SUBMISSIONS)
   ========================= */

function getUnitPlanBucket() {
  return process.env.UNIT_PLAN_BUCKET || process.env.AWS_AVATAR_BUCKET || "";
}

function getUnitPlanRegion() {
  return (
    process.env.UNIT_PLAN_REGION || process.env.AWS_AVATAR_REGION || "us-east-1"
  );
}

let _s3 = null;
function getS3() {
  if (_s3) return _s3;
  const region = getUnitPlanRegion();
  _s3 = new S3Client({ region });
  return _s3;
}

function withTimeout(signalController, ms) {
  const t = setTimeout(() => {
    try {
      signalController.abort();
    } catch (_) {}
  }, ms);
  return () => clearTimeout(t);
}

async function s3SendWithTimeout(s3, command, timeoutMs) {
  const controller = new AbortController();
  const clear = withTimeout(controller, timeoutMs);
  try {
    // AWS SDK v3 supports AbortController via "abortSignal"
    command.abortSignal = controller.signal;
    return await s3.send(command);
  } finally {
    clear();
  }
}

async function listAllObjectsSafe(s3, bucket, prefix) {
  const out = [];
  let ContinuationToken = undefined;

  for (let page = 0; page < S3_LIST_MAX_PAGES; page++) {
    const resp = await s3SendWithTimeout(
      s3,
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken,
      }),
      S3_TIMEOUT_MS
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
      error:
        "Missing unit plan bucket env. Set UNIT_PLAN_BUCKET (preferred) or AWS_AVATAR_BUCKET (fallback).",
    };
  }

  const cacheKey = `unitplan-meta:${bucket}:${region}:${tenantId}:${unitId}`;
  const cached = unitPlanMetaCache.get(cacheKey);
  if (cached) return cached;

  return dedupeInflight(cacheKey, async () => {
    const s3 = getS3();

    const prefixes = [
      `unit-plans/${tenantId}/${unitId}/`,
      `unit-plans/${tenantId}/units/${unitId}/`,
      `unitplans/${tenantId}/${unitId}/`,
      `unit-plans/${tenantId}/${unitId}`,
      `exports/unit-plans/${tenantId}/${unitId}/`,
      `exports/unitplans/${tenantId}/${unitId}/`,
    ];

    let best = null;

    // Sequential across prefixes (small list) is ok; the heavy part is across units.
    for (const prefix of prefixes) {
      try {
        const objs = await listAllObjectsSafe(s3, bucket, prefix);
        const latest = pickLatestByLastModified(objs);

        if (latest && latest.LastModified) {
          if (!best) best = latest;
          else {
            const a = new Date(best.LastModified).getTime();
            const b = new Date(latest.LastModified).getTime();
            if (b > a) best = latest;
          }
        }
      } catch (_) {
        // best-effort; try other prefixes
      }
    }

    if (!best?.Key) {
      const out = { notFound: true };
      unitPlanMetaCache.set(cacheKey, out, CACHE_TTL_UNIT_PLAN_META_MS);
      return out;
    }

    let head = null;
    try {
      head = await s3SendWithTimeout(
        s3,
        new HeadObjectCommand({ Bucket: bucket, Key: best.Key }),
        S3_TIMEOUT_MS
      );
    } catch (_) {
      // ok
    }

    const out = {
      bucket,
      key: best.Key,
      last_modified: best.LastModified || null,
      size: typeof best.Size === "number" ? best.Size : null,
      content_type: head?.ContentType || "application/pdf",
    };

    unitPlanMetaCache.set(cacheKey, out, CACHE_TTL_UNIT_PLAN_META_MS);
    return out;
  });
}

async function signPdfUrl({
  bucket,
  key,
  fileName = "unit-plan.pdf",
  disposition = "inline",
}) {
  const s3 = getS3();
  const safe = String(fileName || "unit-plan.pdf").replace(/[/\\]/g, "_");
  const cd =
    disposition === "attachment"
      ? `attachment; filename="${safe}"`
      : `inline; filename="${safe}"`;

  const cacheKey = `signedpdf:${bucket}:${key}:${disposition}:${safe}`;
  const cached = signedUrlCache.get(cacheKey);
  if (cached) return cached;

  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: "application/pdf",
      ResponseContentDisposition: cd,
    }),
    { expiresIn: 60 * 10 }
  );

  signedUrlCache.set(cacheKey, url, CACHE_TTL_SIGNED_URL_MS);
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
      SELECT
        u.unit_id,
        u.title AS unit_title,
        MAX(t.created_at) AS last_task_created_at
      FROM units u
      LEFT JOIN tasks t
        ON t.tenant_id = u.tenant_id
       AND t.section_id = u.section_id
       AND t.unit_id = u.unit_id
      WHERE u.tenant_id = $1::uuid
        AND u.section_id = $2::uuid
      GROUP BY u.unit_id, u.title
      ORDER BY
        COALESCE(MAX(t.created_at), u.created_at) DESC NULLS LAST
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
      SELECT
        u.section_id
      FROM units u
      JOIN enrollments e
        ON e.tenant_id  = u.tenant_id
       AND e.section_id = u.section_id
       AND e.student_id = $2::uuid
       AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
      WHERE u.tenant_id = $1::uuid
        AND u.unit_id   = $3::uuid
      LIMIT 5
    `,
    [tenantId, studentId, unitId]
  );

  if (!rows?.length) return { found: false, section_id: null };
  if (rows.length === 1) return { found: true, section_id: rows[0].section_id };

  // If multiple, pick first (keeping existing behavior)
  return { found: true, section_id: rows[0].section_id };
}

/* =========================
   ✅ STUDENT CONTEXT (HYDRATE)
   ========================= */

async function ensureUserIdFromSubTx(req) {
  const db = req.db;
  if (!db?.query) return;

  const auth = getAuthUser(req);
  if (req.user?.user_id || auth?.user_id) return;

  const sub = getAuthSub(req);
  if (!sub) return;

  const tenantId = req.user?.tenant_id || auth?.tenant_id || null;
  if (!tenantId) return;

  if (!req.user) req.user = { ...auth };
  else req.user = { ...auth, ...req.user };

  await setRlsTenantLocalOnce(req, tenantId);

  const candidates = [
    {
      sql: `SELECT user_id, tenant_id FROM users WHERE cognito_sub = $1 LIMIT 2`,
    },
    {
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
        return;
      }
    } catch (_) {}
  }
}

async function ensureStudentContextTx(req) {
  const db = req.db;
  const auth = getAuthUser(req);

  if (!req.user) req.user = { ...auth };
  else req.user = { ...auth, ...req.user };

  if (!db?.query) return;

  if (req.user?.tenant_id) {
    await setRlsTenantLocalOnce(req, req.user.tenant_id);
  }

  await ensureUserIdFromSubTx(req);

  if (req.user?.tenant_id && req.user?.user_id && req.user?.student_id) {
    return;
  }

  const userId = req.user?.user_id || null;
  let tenantId = req.user?.tenant_id || null;

  if (!userId) return;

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

      if (rows?.length === 1) {
        tenantId = rows[0].tenant_id;
        req.user.tenant_id = tenantId;
        await setRlsTenantLocalOnce(req, tenantId);
      } else if (rows?.length > 1) {
        req.user._tenant_ambiguous = true;
        return;
      }
    } catch (_) {
      return;
    }
  }

  if (!tenantId) return;

  await setRlsTenantLocalOnce(req, tenantId);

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

    if (rows && rows[0]) {
      req.user.student_id = req.user.student_id || rows[0].student_id;
      req.user.year_level = req.user.year_level || rows[0].year_level || null;
    }
  } catch (_) {}
}

/* =========================
   ✅ CATALOG CONTEXT FOR UNIT
   ========================= */

async function loadUnitCatalogContextTx(db, req, tenantId, unitId) {
  await setRlsTenantLocalOnce(req, tenantId);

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

async function loadCatalogTextForUnitStandardsTx(
  db,
  req,
  { tenantId, unitId, curriculumName, subjectCode, subjectName }
) {
  const cacheKey = `std:${tenantId}:${unitId}:${String(
    curriculumName || ""
  ).trim()}:${String(subjectCode || "").trim()}`;

  const cached = standardsCache.get(cacheKey);
  if (cached) return cached;

  return dedupeInflight(cacheKey, async () => {
    const superTenantId = await getSuperadminTenantId(db);

    // read view as SUPERADMIN (must remain within the same transaction)
    await setRlsTenantLocalOnce(req, superTenantId);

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

          usn.standard_id,
          usn.strand_id,
          usn.standard_code_norm AS standard_code_raw,
          usn.strand_code_norm   AS strand_code_raw,

          sc.standard_title,
          sc.standard_description,
          sc.curriculum_name,
          sc.subject_code,
          sc.subject_name,

          stc.strand_title,
          stc.strand_description,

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
      [tenantId, unitId, String(curriculumName || ""), String(subjectCode || "")]
    );

    // restore student tenant
    await setRlsTenantLocalOnce(req, tenantId);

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

      standard_title: r.standard_title || "",
      standard_description: r.standard_description || "",
      strand_title: r.strand_title || "",
      strand_description: r.strand_description || "",

      curriculum_name: r.curriculum_name || curriculumName || "",
      subject_code: r.subject_code || subjectCode || "",
      subject_name: r.subject_name || subjectName || "",
    }));

    standardsCache.set(cacheKey, normalized, CACHE_TTL_STANDARDS_MS);
    return normalized;
  });
}

/* =========================================================
   ✅ STUDENT SUBMISSIONS
   ========================================================= */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB
});

let _submissionsTableReady = false;

async function ensureSubmissionsTableTx(db) {
  if (_submissionsTableReady) return true;

  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS task_submissions (
        submission_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        task_id uuid NOT NULL,
        student_id uuid NOT NULL,

        file_key text NOT NULL,
        file_name text NOT NULL,
        file_size bigint,
        content_type text,

        created_at timestamptz NOT NULL DEFAULT now(),
        is_locked boolean NOT NULL DEFAULT false
      );
    `);

    await db.query(`
      CREATE INDEX IF NOT EXISTS idx_task_submissions_tenant_task_student_created
      ON task_submissions (tenant_id, task_id, student_id, created_at DESC);
    `);

    try {
      await db.query(`ALTER TABLE task_submissions ENABLE ROW LEVEL SECURITY;`);
    } catch (_) {}

    try {
      await db.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1
            FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = 'task_submissions'
              AND policyname = 'task_submissions_tenant_isolation'
          ) THEN
            CREATE POLICY task_submissions_tenant_isolation
            ON task_submissions
            USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
            WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);
          END IF;
        END $$;
      `);
    } catch (_) {}

    _submissionsTableReady = true;
    return true;
  } catch (_) {
    return false;
  }
}

function sanitizeFilename(name) {
  const raw = String(name || "file").trim() || "file";
  return raw
    .replace(/[/\\]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/[^\w.\- ()]/g, "_")
    .slice(0, 180);
}

function guessExtFromMime(mime) {
  const m = String(mime || "").toLowerCase();
  if (m.includes("pdf")) return ".pdf";
  if (m.includes("png")) return ".png";
  if (m.includes("jpeg") || m.includes("jpg")) return ".jpg";
  if (m.includes("webp")) return ".webp";
  if (m.includes("msword")) return ".doc";
  if (m.includes("officedocument.wordprocessingml")) return ".docx";
  if (m.includes("officedocument.spreadsheetml")) return ".xlsx";
  if (m.includes("officedocument.presentationml")) return ".pptx";
  if (m.includes("plain")) return ".txt";
  return "";
}

function getSubmissionBucket() {
  return getUnitPlanBucket();
}
function getSubmissionRegion() {
  return getUnitPlanRegion();
}

async function signSubmissionFileUrl({
  bucket,
  key,
  fileName,
  contentType,
  disposition = "inline",
}) {
  const s3 = getS3();

  const safeName = sanitizeFilename(fileName || "submission");
  const cd =
    disposition === "attachment"
      ? `attachment; filename="${safeName}"`
      : `inline; filename="${safeName}"`;

  const cacheKey = `signedsub:${bucket}:${key}:${disposition}:${safeName}:${
    contentType || ""
  }`;
  const cached = signedUrlCache.get(cacheKey);
  if (cached) return cached;

  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: contentType || "application/octet-stream",
      ResponseContentDisposition: cd,
    }),
    { expiresIn: 60 * 10 }
  );

  signedUrlCache.set(cacheKey, url, CACHE_TTL_SIGNED_URL_MS);
  return url;
}

async function loadTaskForSubmissionGateTx(db, tenantId, studentId, taskId) {
  const r = await db.query(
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
        t.section_id,
        t.unit_id,
        t.title,
        t.due_at,
        t.allow_dropbox_submission
      FROM tasks t
      JOIN enrolled en ON en.section_id = t.section_id
      WHERE t.tenant_id = $1::uuid
        AND t.task_id   = $3::uuid
      LIMIT 1
    `,
    [tenantId, studentId, taskId]
  );

  return r.rows?.[0] || null;
}

async function loadSubmissionPayloadTx(db, tenantId, studentId, taskId) {
  const bucket = getSubmissionBucket();
  const region = getSubmissionRegion();

  if (!bucket) {
    return {
      task_id: taskId,
      student_id: studentId,
      is_locked: false,
      files: [],
      zip_url: null,
      debug: {
        error:
          "Missing S3 bucket. Set UNIT_PLAN_BUCKET (preferred) or AWS_AVATAR_BUCKET (fallback).",
        region,
      },
    };
  }

  const ready = await ensureSubmissionsTableTx(db);
  if (!ready) {
    return {
      task_id: taskId,
      student_id: studentId,
      is_locked: false,
      files: [],
      zip_url: null,
      debug: { error: "DB table task_submissions could not be created/verified." },
    };
  }

  const r = await db.query(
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
        AND task_id   = $2::uuid
        AND student_id= $3::uuid
      ORDER BY created_at DESC
      LIMIT 200
    `,
    [tenantId, taskId, studentId]
  );

  const rows = r.rows || [];

  // Sign URLs concurrently (but limited) to avoid blocking
  const files = await Promise.all(
    rows.map((row) =>
      submissionSignLimiter(async () => {
        let viewUrl = null;
        let downloadUrl = null;

        try {
          viewUrl = await signSubmissionFileUrl({
            bucket,
            key: row.file_key,
            fileName: row.file_name,
            contentType: row.content_type,
            disposition: "inline",
          });
        } catch (_) {}

        try {
          downloadUrl = await signSubmissionFileUrl({
            bucket,
            key: row.file_key,
            fileName: row.file_name,
            contentType: row.content_type,
            disposition: "attachment",
          });
        } catch (_) {}

        return {
          submission_id: row.submission_id,
          file_key: row.file_key,
          file_name: row.file_name,
          file_size: row.file_size,
          content_type: row.content_type,
          submitted_at: row.created_at,
          file_url: viewUrl,
          url: viewUrl,
          download_url: downloadUrl,
        };
      })
    )
  );

  const latest = files[0] || null;

  return {
    task_id: taskId,
    student_id: studentId,
    submitted_at: latest?.submitted_at || null,
    is_locked: !!rows?.[0]?.is_locked || false,
    locked: !!rows?.[0]?.is_locked || false,
    submissions_count: rows.length,
    files,
    zip_url: null,
  };
}

/* =========================
   STUDENT: ME
   ========================= */
router.get("/me", requireStudent, async (req, res) => {
  setPrivateCache(res, 5);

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
  } catch (_) {
    return res.status(500).json({ error: "Failed to load /me" });
  }
});

/* =========================
   ✅ STUDENT: CLASSES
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
  setPrivateCache(res, 30);

  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id;
      const studentId = req.user?.student_id;
      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocalOnce(req, tenantId);

      const classes = await loadStudentClassesTx(db, tenantId, studentId);
      return { classes };
    });

    if (out?.__missing) return missingCtx(res, req);
    return res.json(out);
  } catch (_) {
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
  setPrivateCache(res, 30);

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

      await setRlsTenantLocalOnce(req, tenantId);

      const { startTS, endTS, month: normalizedMonth } = monthRange(
        String(month || "")
      );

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
  } catch (_) {
    return res.status(500).json({ error: "Failed to load tasks" });
  }
});

/* =========================
   ✅ STUDENT: TASK READ (SINGLE)
   ========================= */
router.get("/tasks/:taskId", requireStudent, async (req, res) => {
  setPrivateCache(res, 30);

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

      await setRlsTenantLocalOnce(req, tenantId);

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
  } catch (_) {
    return res.status(500).json({ error: "Failed to load task" });
  }
});

/* =========================================================
   ✅ STUDENT: TASK SUBMISSION (READ)
   ========================================================= */
router.get("/tasks/:taskId/submission", requireStudent, async (req, res) => {
  setPrivateCache(res, 15);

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

      await setRlsTenantLocalOnce(req, tenantId);

      const gate = await loadTaskForSubmissionGateTx(
        db,
        tenantId,
        studentId,
        taskId
      );

      if (!gate) return { __notFound: true };

      if (!gate.allow_dropbox_submission) {
        return {
          task_id: taskId,
          student_id: studentId,
          is_locked: false,
          files: [],
          zip_url: null,
          note: "Dropbox disabled for this task.",
        };
      }

      return await loadSubmissionPayloadTx(db, tenantId, studentId, taskId);
    });

    if (out?.__missing) return missingCtx(res, req);

    if (out?.__notFound) {
      return res.status(404).json({
        error: "Task not found (or not enrolled).",
        debug: { task_id: taskId, auth: snapshotAuth(req) },
      });
    }

    return res.json(out);
  } catch (_) {
    return res.status(500).json({ error: "Failed to load submission" });
  }
});

/* =========================================================
   ✅ STUDENT: TASK SUBMISSION (UPLOAD)
   ========================================================= */
router.post(
  "/tasks/:taskId/submission",
  requireStudent,
  upload.any(),
  async (req, res) => {
    // Upload is not cacheable
    res.setHeader("Cache-Control", "no-store");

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

        await setRlsTenantLocalOnce(req, tenantId);

        const gate = await loadTaskForSubmissionGateTx(
          db,
          tenantId,
          studentId,
          taskId
        );

        if (!gate) return { __notFound: true };
        if (!gate.allow_dropbox_submission) return { __disabled: true };

        const bucket = getSubmissionBucket();
        if (!bucket)
          return {
            __cfgError:
              "Missing S3 bucket. Set UNIT_PLAN_BUCKET (preferred) or AWS_AVATAR_BUCKET (fallback).",
          };

        const ready = await ensureSubmissionsTableTx(db);
        if (!ready) {
          return {
            __cfgError:
              "DB table task_submissions could not be created/verified. Check DB permissions.",
          };
        }

        const incoming = [].concat(req.files || []).filter(Boolean);
        const file = incoming[0] || null;

        if (!file) {
          const err = new Error("No file uploaded. Choose one file.");
          err.statusCode = 400;
          throw err;
        }

        const submissionId =
          typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

        const safeName = sanitizeFilename(file.originalname);
        const ext = safeName.includes(".") ? "" : guessExtFromMime(file.mimetype);
        const finalName = safeName + ext;

        const key = `task-submissions/${tenantId}/${taskId}/${studentId}/${submissionId}/${finalName}`;

        const s3 = getS3();
        await s3SendWithTimeout(
          s3,
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: file.buffer,
            ContentType: file.mimetype || "application/octet-stream",
          }),
          Math.max(S3_TIMEOUT_MS, 8000)
        );

        await db.query(
          `
            INSERT INTO task_submissions (
              submission_id,
              tenant_id,
              task_id,
              student_id,
              file_key,
              file_name,
              file_size,
              content_type
            )
            VALUES (
              $1::uuid,
              $2::uuid,
              $3::uuid,
              $4::uuid,
              $5::text,
              $6::text,
              $7::bigint,
              $8::text
            )
          `,
          [
            submissionId,
            tenantId,
            taskId,
            studentId,
            key,
            finalName,
            typeof file.size === "number" ? file.size : null,
            file.mimetype || null,
          ]
        );

        return await loadSubmissionPayloadTx(db, tenantId, studentId, taskId);
      });

      if (out?.__missing) return missingCtx(res, req);

      if (out?.__notFound) {
        return res.status(404).json({
          error: "Task not found (or not enrolled).",
          debug: { task_id: taskId, auth: snapshotAuth(req) },
        });
      }

      if (out?.__disabled) {
        return res.status(400).json({
          error: "Dropbox is disabled for this task.",
          debug: { task_id: taskId },
        });
      }

      if (out?.__cfgError) {
        return res.status(500).json({
          error: out.__cfgError,
          debug: {
            hint: "Ensure UNIT_PLAN_BUCKET/UNIT_PLAN_REGION (preferred) or AWS_AVATAR_BUCKET/AWS_AVATAR_REGION (fallback) is set, and DB user can create/alter tables (or create task_submissions manually).",
          },
        });
      }

      return res.status(201).json(out);
    } catch (e) {
      return res.status(e.statusCode || 500).json({
        error: e.message || "Failed to upload submission",
      });
    }
  }
);

/* =========================
   ✅ STUDENT: EVENTS
   ========================= */
router.get("/events", requireStudent, async (req, res) => {
  setPrivateCache(res, 30);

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

      await setRlsTenantLocalOnce(req, tenantId);

      const { startTS, endTS, startISOZ, endISOZ } = monthRange(
        String(month || "")
      );

      const eventsSql = `
        SELECT
          e.event_id,
          e.title,
          e.description,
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

      const schoolEvents = (ev.rows || []).map((r) => ({
        event_id: `EVT-${r.event_id}`,
        kind: "SCHOOL_EVENT",
        title: r.title,
        description: r.description || "",
        audience_type: r.audience_type || "ALL_SCHOOL",
        color: "#2563eb",
        dateISO: isoDateOnly(r.start_at),
        start_at: r.start_at,
        end_at: r.end_at,
      }));

      const taskEvents = (tk.rows || []).map((r) => ({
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
      return { events_by_day: grouped };
    });

    if (out?.__missing) return missingCtx(res, req);
    return res.json(out);
  } catch (_) {
    return res.status(500).json({ error: "Failed to load events" });
  }
});

/* =========================
   ✅ STUDENT: DASHBOARD
   ========================= */
/* =========================
   ✅ STUDENT: DASHBOARD (FIX: include overdue tasks)
   ========================= */
router.get("/dashboard", requireStudent, async (req, res) => {
  setPrivateCache(res, 20);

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

      await setRlsTenantLocalOnce(req, tenantId);

      const { startTS, endTS, startISOZ, endISOZ, month: normalizedMonth } =
        monthRange(String(month || ""));

      const eventsSql = `
        SELECT
          e.event_id,
          e.title,
          e.description,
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

      // ✅ FIX: include overdue tasks before the month start
      const tasksSql = `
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
          AND t.due_at IS NOT NULL
          AND (
            -- tasks for selected month
            (t.due_at >= $3::timestamp AND t.due_at < $4::timestamp)
            -- plus overdue tasks from any previous time
            OR (t.due_at < $3::timestamp)
          )
        ORDER BY t.due_at ASC NULLS LAST, t.created_at DESC NULLS LAST
        LIMIT 500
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

      const normalizeDesc = (v) => {
        if (v == null) return "";
        const s = String(v);
        return s.replace(/\s+/g, " ").trim();
      };

      const schoolEvents = (ev.rows || []).map((r) => ({
        event_id: `EVT-${r.event_id}`,
        kind: "SCHOOL_EVENT",
        title: r.title,
        description: normalizeDesc(r.description),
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
  } catch (_) {
    return res.status(500).json({ error: "Failed to load student dashboard" });
  }
});


/* =========================
   ✅ STUDENT: CLASS WORKSPACE - UNIT PLAN PDFs
   ========================= */

async function handleSectionUnitPlan(req, res) {
  setPrivateCache(res, 30);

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

      await setRlsTenantLocalOnce(req, tenantId);

      const enrolled = await assertStudentEnrolledTx(
        db,
        tenantId,
        studentId,
        sectionId
      );
      if (!enrolled) return { __forbidden: true };

      const units = await loadUnitsForSectionTx(db, tenantId, sectionId);

      // Process units concurrently (limited)
      const results = (
        await Promise.all(
          (units || []).map((u) =>
            unitPlanLimiter(async () => {
              const unitId = u?.unit_id ? String(u.unit_id) : "";
              if (!unitId) return null;

              let pdf = null;

              try {
                const found = await findLatestUnitPlanPdfObject({ tenantId, unitId });
                if (!found?.error && !found?.notFound && found?.bucket && found?.key) {
                  const [viewUrl, downloadUrl] = await Promise.all([
                    signPdfUrl({
                      bucket: found.bucket,
                      key: found.key,
                      fileName: "unit-plan.pdf",
                      disposition: "inline",
                    }),
                    signPdfUrl({
                      bucket: found.bucket,
                      key: found.key,
                      fileName: "unit-plan.pdf",
                      disposition: "attachment",
                    }),
                  ]);

                  pdf = {
                    url: viewUrl,
                    download_url: downloadUrl,
                    key: found.key,
                    last_modified: found.last_modified || null,
                    size: found.size || null,
                    content_type: found.content_type || "application/pdf",
                  };
                }
              } catch (_) {
                pdf = null;
              }

              return {
                unit_id: unitId,
                title: String(u?.title || u?.unit_title || "Unit"),
                last_task_created_at: u?.last_task_created_at || null,
                pdf,
              };
            })
          )
        )
      )
        .filter(Boolean);

      // Preserve existing sort behavior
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
  } catch (_) {
    return res.status(500).json({ error: "Failed to load unit plan" });
  }
}

router.get("/classes/:sectionId/unit-plan", requireStudent, handleSectionUnitPlan);
router.get(
  "/sections/:sectionId/unit-plan",
  requireStudent,
  handleSectionUnitPlan
);

/**
 * GET /student/units/:unitId/unit-plan/pdf
 */
async function handleUnitPlanPdf(req, res) {
  setPrivateCache(res, 30);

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

      await setRlsTenantLocalOnce(req, tenantId);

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

      const [viewUrl, downloadUrl] = await Promise.all([
        signPdfUrl({
          bucket: found.bucket,
          key: found.key,
          fileName: "unit-plan.pdf",
          disposition: "inline",
        }),
        signPdfUrl({
          bucket: found.bucket,
          key: found.key,
          fileName: "unit-plan.pdf",
          disposition: "attachment",
        }),
      ]);

      return {
        unit_id: unitId,
        section_id: rel.section_id,
        pdf: {
          url: viewUrl,
          download_url: downloadUrl,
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
          hint: "Set UNIT_PLAN_BUCKET + UNIT_PLAN_REGION (preferred) to the same bucket/region used by teacher PDFs. AWS_AVATAR_* still works as fallback.",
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
  } catch (_) {
    return res.status(500).json({ error: "Failed to load unit plan PDF" });
  }
}

router.get("/units/:unitId/unit-plan/pdf", requireStudent, handleUnitPlanPdf);
router.get("/units/:unitId/unit-pllan/pdf", requireStudent, handleUnitPlanPdf);

/* =========================
   ✅ TEMP compat aliases (resources)
   ========================= */

router.get("/classes/:sectionId/resouurces", requireStudent, async (req, res) => {
  setPrivateCache(res, 60);
  return res.json({
    resources: [],
    note: "compat route: fix frontend typo 'resouurces' -> 'resources'",
  });
});

router.get("/sections/:sectionId/resoources", requireStudent, async (req, res) => {
  setPrivateCache(res, 60);
  return res.json({
    resources: [],
    note: "compat route: fix frontend typo 'resoources' -> 'resources'",
  });
});

/* =========================================================
   ✅ STUDENT: DELETE ONE SUBMISSION ATTEMPT
   DELETE /tasks/:taskId/submission/:submissionId
   ========================================================= */
router.delete(
  "/tasks/:taskId/submission/:submissionId",
  requireStudent,
  async (req, res) => {
    res.setHeader("Cache-Control", "no-store");

    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const { taskId, submissionId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await ensureStudentContextTx(req);

        const tenantId = req.user?.tenant_id;
        const studentId = req.user?.student_id;

        if (!tenantId || !studentId) return { __missing: true };

        await setRlsTenantLocalOnce(req, tenantId);

        const gate = await loadTaskForSubmissionGateTx(
          db,
          tenantId,
          studentId,
          taskId
        );
        if (!gate) return { __notFound: true };
        if (!gate.allow_dropbox_submission) return { __disabled: true };

        const ready = await ensureSubmissionsTableTx(db);
        if (!ready) {
          return { __cfgError: "DB table task_submissions could not be created/verified." };
        }

        const r = await db.query(
          `
            SELECT
              submission_id,
              file_key,
              file_name,
              is_locked
            FROM task_submissions
            WHERE tenant_id = $1::uuid
              AND task_id   = $2::uuid
              AND student_id= $3::uuid
              AND submission_id = $4::uuid
            LIMIT 1
          `,
          [tenantId, taskId, studentId, submissionId]
        );

        const row = r.rows?.[0] || null;
        if (!row) return { __attemptNotFound: true };
        if (row.is_locked) return { __locked: true };

        const bucket = getSubmissionBucket();
        if (!bucket) {
          return {
            __cfgError:
              "Missing S3 bucket. Set UNIT_PLAN_BUCKET (preferred) or AWS_AVATAR_BUCKET (fallback).",
          };
        }

        const s3 = getS3();
        await s3SendWithTimeout(
          s3,
          new DeleteObjectCommand({ Bucket: bucket, Key: row.file_key }),
          Math.max(S3_TIMEOUT_MS, 8000)
        );

        await db.query(
          `
            DELETE FROM task_submissions
            WHERE tenant_id = $1::uuid
              AND task_id   = $2::uuid
              AND student_id= $3::uuid
              AND submission_id = $4::uuid
          `,
          [tenantId, taskId, studentId, submissionId]
        );

        return await loadSubmissionPayloadTx(db, tenantId, studentId, taskId);
      });

      if (out?.__missing) return missingCtx(res, req);

      if (out?.__notFound) {
        return res.status(404).json({
          error: "Task not found (or not enrolled).",
          debug: { task_id: taskId, auth: snapshotAuth(req) },
        });
      }

      if (out?.__disabled) {
        return res.status(400).json({
          error: "Dropbox is disabled for this task.",
          debug: { task_id: taskId },
        });
      }

      if (out?.__attemptNotFound) {
        return res.status(404).json({
          error: "Submission attempt not found (or does not belong to you).",
          debug: { task_id: taskId, submission_id: submissionId },
        });
      }

      if (out?.__locked) {
        return res.status(403).json({
          error: "This submission attempt is locked and cannot be deleted.",
          debug: { task_id: taskId, submission_id: submissionId },
        });
      }

      if (out?.__cfgError) {
        return res.status(500).json({ error: out.__cfgError });
      }

      return res.json(out);
    } catch (e) {
      return res.status(e.statusCode || 500).json({
        error: e.message || "Failed to delete submission attempt",
      });
    }
  }
);

/* =========================
   ✅ STUDENT: UNIT READ (WITH FULL CATALOG TEXT)
   GET /student/units/:unitId
   ========================= */

router.get("/units/:unitId", requireStudent, async (req, res) => {
  setPrivateCache(res, 30);

  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const unitId = String(req.params.unitId || "").trim();

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id || null;
      const studentId = req.user?.student_id || null;

      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocalOnce(req, tenantId);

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

      const ctx = await loadUnitCatalogContextTx(db, req, tenantId, unitId);

      const curriculumName = String(ctx?.curriculum_name || "").trim();
      const subjectCode = String(ctx?.subject_code || "").trim();
      const subjectName = String(ctx?.subject_name || "").trim();

      const standards = await loadCatalogTextForUnitStandardsTx(db, req, {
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
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load unit standards",
    });
  }
});

/* =========================
   ✅ STUDENT: TASK FEEDBACK / GRADE
   GET /student/tasks/:taskId/feedback
   ========================= */

async function loadStudentTaskFeedbackTx(db, tenantId, studentId, taskId) {
  const gate = await loadTaskForSubmissionGateTx(db, tenantId, studentId, taskId);
  if (!gate) return { found: false, forbidden: true };

  const sql = `
    SELECT
      g.grade_id,
      g.task_id,
      g.student_id,
      g.score_raw,
      g.score_scaled,
      g.feedback,
      g.graded_at
    FROM grades g
    WHERE g.tenant_id  = $1::uuid
      AND g.task_id    = $2::uuid
      AND g.student_id = $3::uuid
    ORDER BY g.graded_at DESC NULLS LAST
    LIMIT 1
  `;

  const { rows } = await db.query(sql, [tenantId, taskId, studentId]);
  const row = rows?.[0] || null;
  return { found: true, feedback: row };
}

router.get("/tasks/:taskId/feedback", requireStudent, async (req, res) => {
  setPrivateCache(res, 30);

  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const taskId = String(req.params.taskId || "").trim();

  try {
    const out = await withTx(db, async () => {
      await ensureStudentContextTx(req);

      const tenantId = req.user?.tenant_id;
      const studentId = req.user?.student_id;

      if (!tenantId || !studentId) return { __missing: true };

      await setRlsTenantLocalOnce(req, tenantId);

      const result = await loadStudentTaskFeedbackTx(
        db,
        tenantId,
        studentId,
        taskId
      );

      if (result?.forbidden) return { __notFound: true };

      const fb = result.feedback || null;

      return {
        task_id: taskId,
        student_id: studentId,
        has_feedback: !!(fb && fb.feedback != null && String(fb.feedback).trim() !== ""),
        grade: fb
          ? {
              grade_id: fb.grade_id,
              score_raw: fb.score_raw,
              score_scaled: fb.score_scaled,
              feedback: fb.feedback || "",
              graded_at: fb.graded_at || null,
            }
          : {
              grade_id: null,
              score_raw: null,
              score_scaled: null,
              feedback: "",
              graded_at: null,
            },
      };
    });

    if (out?.__missing) return missingCtx(res, req);

    if (out?.__notFound) {
      return res.status(404).json({
        error: "Task not found (or not enrolled), or no access to this task.",
        debug: { task_id: taskId, auth: snapshotAuth(req) },
      });
    }

    return res.json(out);
  } catch (_) {
    return res.status(500).json({ error: "Failed to load task feedback" });
  }
});

export default router;
