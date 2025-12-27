// server/routes/schooladminTaskSubmissions.js
import express from "express";
import { S3Client, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { requireSchoolAdmin } from "../middleware/authMiddleware.js";

const router = express.Router();

/* =========================================================
   CORS + NO-CACHE (same spirit as teacherUnitPlanning)
   ========================================================= */
const ALLOWED_ORIGINS = String(
  process.env.CORS_ORIGINS || process.env.CLIENT_ORIGIN || "http://localhost:3000"
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

router.use((req, res, next) => {
  const origin = req.headers.origin;

  if (origin && (ALLOWED_ORIGINS.includes(origin) || ALLOWED_ORIGINS.includes("*"))) {
    res.header("Access-Control-Allow-Origin", origin === "null" ? ALLOWED_ORIGINS[0] : origin);
  } else if (!origin && ALLOWED_ORIGINS[0] && ALLOWED_ORIGINS[0] !== "*") {
    res.header("Access-Control-Allow-Origin", ALLOWED_ORIGINS[0]);
  }

  res.header("Vary", "Origin");
  res.header("Access-Control-Allow-Credentials", "true");
  res.header(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, Accept, Cache-Control, Pragma, Range"
  );
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS, HEAD");
  res.header(
    "Access-Control-Expose-Headers",
    "Content-Range, Accept-Ranges, Content-Length, Content-Type, Content-Disposition, ETag, Last-Modified"
  );

  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

router.use((req, res, next) => {
  try {
    delete req.headers["if-none-match"];
    delete req.headers["if-modified-since"];
  } catch (_) {}

  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Surrogate-Control", "no-store");
  next();
});

/* =========================================================
   TX + RLS helpers (match teacherGrades style)
   ========================================================= */
function httpError(statusCode, message) {
  const e = new Error(message);
  e.statusCode = statusCode;
  return e;
}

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
  if (!req.authUser?.tenant_id) throw httpError(500, "No tenant on auth user");
  return req.authUser.tenant_id;
}

async function setRlsTenantLocal(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, true);", [tenantId]);
}

function toBoolean(v) {
  if (v === undefined || v === null || v === "") return false;
  if (typeof v === "boolean") return v;
  const s = String(v).toLowerCase().trim();
  return ["1", "true", "yes", "y", "on"].includes(s);
}

function clampScore0to100(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  if (x < 0) return 0;
  if (x > 100) return 100;
  return x;
}

function computeContributionPoints(scoreRaw, weight) {
  const s = Number(scoreRaw);
  const w = Number(weight);
  if (!Number.isFinite(s) || !Number.isFinite(w)) return null;
  return (s / 100) * w;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/* =========================================================
   IMPORTANT: allow token via query for "open in new tab"
   - This prevents "Missing token" when the browser navigates
     directly to the API URL without headers.
   - Use: /schooladmin/submissions/:id/file?token=<JWT>
   ========================================================= */
function acceptAuthTokenFromQuery(req, _res, next) {
  if (!req.headers.authorization) {
    const q = req.query || {};
    const token =
      (typeof q.token === "string" && q.token) ||
      (typeof q.access_token === "string" && q.access_token) ||
      (typeof q.auth === "string" && q.auth) ||
      null;

    if (token) {
      req.headers.authorization = `Bearer ${token}`;
    }
  }
  next();
}

/* =========================================================
   S3 helpers (same env pattern as teacherUnitPlanning)
   ========================================================= */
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

async function signSubmissionUrl({ bucket, key, fileName, contentType, disposition }) {
  const s3c = getS3SchoolAdmin();
  const safeName = sanitizeFilename(fileName || "submission");
  const disp = disposition === "inline" ? "inline" : "attachment";

  return await getSignedUrl(
    s3c,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: contentType || "application/octet-stream",
      ResponseContentDisposition: `${disp}; filename="${safeName}"`,
    }),
    { expiresIn: 60 * 10 } // 10 min
  );
}

/* =========================================================
   Range-capable streaming (pdf.js friendly)
   ========================================================= */
function parseRange(rangeHeader, totalLength) {
  if (!rangeHeader || !/^bytes=/i.test(rangeHeader)) return null;
  if (!Number.isFinite(totalLength) || totalLength <= 0) return null;

  const raw = String(rangeHeader).replace(/bytes=/i, "").trim();
  const [aRaw, bRaw] = raw.split("-");
  const a = aRaw === "" ? NaN : Number(aRaw);
  const b = bRaw === "" ? NaN : Number(bRaw);

  let start = a;
  let end = b;

  if (!Number.isFinite(start) && Number.isFinite(end)) {
    const size = Math.max(0, end);
    start = Math.max(0, totalLength - size);
    end = totalLength - 1;
    return { start, end };
  }

  if (Number.isFinite(start) && !Number.isFinite(end)) {
    if (start < 0 || start >= totalLength) return null;
    end = totalLength - 1;
    return { start, end };
  }

  if (Number.isFinite(start) && Number.isFinite(end)) {
    if (start < 0 || start >= totalLength) return null;
    if (end < start) return null;
    end = Math.min(end, totalLength - 1);
    return { start, end };
  }

  return null;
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

async function streamS3ObjectToResRangeCapable({
  req,
  res,
  bucket,
  key,
  contentType,
  fileName,
  download,
  rangeHeader,
}) {
  const s3Client = getS3SchoolAdmin();

  const head = await s3Client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  const total = Number(head?.ContentLength || 0) || 0;
  const ct = contentType || head?.ContentType || "application/octet-stream";
  const safeName = fileName ? sanitizeFilename(fileName) : null;

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", ct);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Encoding", "identity"); // critical for Range

  if (head?.ETag) res.setHeader("ETag", head.ETag);
  if (head?.LastModified) res.setHeader("Last-Modified", new Date(head.LastModified).toUTCString());

  if (safeName) {
    res.setHeader(
      "Content-Disposition",
      `${download ? "attachment" : "inline"}; filename="${safeName}"`
    );
  }

  const r = parseRange(rangeHeader, total);
  const getParams = { Bucket: bucket, Key: key };
  if (r) getParams.Range = `bytes=${r.start}-${r.end}`;

  if (String(req?.method || "").toUpperCase() === "HEAD") {
    if (r) {
      const chunkLen = r.end - r.start + 1;
      res.status(206);
      res.setHeader("Content-Range", `bytes ${r.start}-${r.end}/${total}`);
      res.setHeader("Content-Length", String(chunkLen));
    } else {
      res.status(200);
      if (total) res.setHeader("Content-Length", String(total));
    }
    return res.end();
  }

  const obj = await s3Client.send(new GetObjectCommand(getParams));
  const body = obj?.Body;
  if (!body) throw httpError(500, "S3 object body missing");

  if (r) {
    const chunkLen = r.end - r.start + 1;
    res.status(206);
    res.setHeader("Content-Range", `bytes ${r.start}-${r.end}/${total}`);
    res.setHeader("Content-Length", String(chunkLen));
  } else {
    res.status(200);
    if (total) res.setHeader("Content-Length", String(total));
  }

  if (isNodeReadableStream(body)) {
    body.on("error", (e) => {
      console.error("[S3 proxy] stream error", e?.message || e);
      try {
        if (!res.headersSent) res.status(500);
        res.end();
      } catch (_) {}
    });
    body.pipe(res);
    return;
  }

  const buf = Buffer.isBuffer(body) ? body : await streamToBuffer(body);
  res.end(buf);
}

/* =========================================================
   Roster safe select (your version kept)
   ========================================================= */
const _columnCache = new Map();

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

/* =========================================================
   ROUTES (router mounted at /schooladmin)
   ========================================================= */

/**
 * List submissions (roster + ALL submissions + grade)
 * GET /schooladmin/tasks/:taskId/submissions/all
 *
 * IMPORTANT:
 * - Returns signed S3 URLs (teacher-style). Frontend should open those.
 */
router.get("/tasks/:taskId/submissions/all", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const { taskId } = req.params;

  if (!UUID_RE.test(String(taskId || ""))) return res.status(400).json({ error: "Invalid taskId" });

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const t = await db.query(
        `
        SELECT task_id, unit_id, section_id, allow_dropbox_submission, due_at, COALESCE(weight,1) AS weight
        FROM tasks
        WHERE tenant_id=$1::uuid AND task_id=$2::uuid
        LIMIT 1
        `,
        [tenantId, taskId]
      );
      if (!t.rowCount) throw httpError(404, "Task not found.");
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
            AND ts.task_id   = $3::uuid
        ),
        g AS (
          SELECT
            grade_id,
            student_id,
            task_id,
            score_raw,
            score_scaled,
            feedback,
            graded_at
          FROM grades
          WHERE tenant_id = $1::uuid
            AND task_id    = $3::uuid
        )
        SELECT
          ro.student_id, ro.student_no, ro.year_level,
          ro.full_name, ro.first_name, ro.last_name, ro.avatar_url, ro.email,

          s.submission_id, s.submitted_at,
          s.file_key, s.file_name, s.file_size, s.content_type, s.is_locked,

          g.grade_id, g.score_raw, g.score_scaled, g.feedback, g.graded_at
        FROM roster ro
        LEFT JOIN subs s ON s.student_id = ro.student_id
        LEFT JOIN g ON g.student_id = ro.student_id AND g.task_id = $3::uuid
        ORDER BY ro.full_name, ro.student_no, s.submitted_at DESC NULLS LAST
        `,
        [tenantId, task.section_id, task.task_id]
      );

      const bucket = getSubmissionBucket();
      if (!bucket) throw httpError(500, "Submission storage not configured (AWS_AVATAR_BUCKET missing).");

      const byStudent = new Map();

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

        const entry = {
          submission_id: row.submission_id,
          submitted_at: row.submitted_at || null,
          is_locked: row.is_locked === true,
          annotation_count: 0,
          files: [],
        };

        studentObj.history.push(entry);

        if (!row.file_key) continue;

        // Teacher-style: signed urls returned to client
        const inline_url = await signSubmissionUrl({
          bucket,
          key: row.file_key,
          fileName: row.file_name || "Submission File",
          contentType: row.content_type || "application/octet-stream",
          disposition: "inline",
        });

        const download_url = await signSubmissionUrl({
          bucket,
          key: row.file_key,
          fileName: row.file_name || "Submission File",
          contentType: row.content_type || "application/octet-stream",
          disposition: "attachment",
        });

        entry.files = [
          {
            file_name: row.file_name || "Submission File",
            file_size: row.file_size ?? null,
            content_type: row.content_type ?? null,
            file_key: row.file_key,

            // open these directly in browser
            file_signed_inline_url: inline_url,
            file_signed_download_url: download_url,
          },
        ];
      }

      return {
        ok: true,
        task: {
          task_id: task.task_id,
          unit_id: task.unit_id,
          section_id: task.section_id,
          allow_dropbox_submission: task.allow_dropbox_submission,
          due_at: task.due_at,
          weight: Number(task.weight ?? 1),
        },
        students: Array.from(byStudent.values()),
      };
    });

    return res.json(out);
  } catch (err) {
    console.error("❌ GET /schooladmin/tasks/:taskId/submissions/all error", err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to load submissions." });
  }
});

/**
 * Signed URLs on-demand (teacher-style)
 * GET /schooladmin/submissions/:submissionId/signed-urls
 */
router.get("/submissions/:submissionId/signed-urls", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const { submissionId } = req.params;

  if (!UUID_RE.test(String(submissionId || ""))) return res.status(400).json({ error: "Invalid submissionId" });

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const meta = await db.query(
        `
        SELECT submission_id, file_key, file_name, content_type
        FROM task_submissions
        WHERE tenant_id=$1::uuid AND submission_id=$2::uuid
        LIMIT 1
        `,
        [tenantId, submissionId]
      );

      if (!meta.rowCount) throw httpError(404, "Submission not found.");
      const row = meta.rows[0];
      if (!row.file_key) throw httpError(404, "Submission has no file.");

      const bucket = getSubmissionBucket();
      if (!bucket) throw httpError(500, "Submission storage not configured (AWS_AVATAR_BUCKET missing).");

      const inline_url = await signSubmissionUrl({
        bucket,
        key: row.file_key,
        fileName: row.file_name || "submission",
        contentType: row.content_type || "application/octet-stream",
        disposition: "inline",
      });

      const download_url = await signSubmissionUrl({
        bucket,
        key: row.file_key,
        fileName: row.file_name || "submission",
        contentType: row.content_type || "application/octet-stream",
        disposition: "attachment",
      });

      return { ok: true, submission_id: submissionId, inline_url, download_url };
    });

    return res.json(out);
  } catch (err) {
    console.error("❌ GET /schooladmin/submissions/:submissionId/signed-urls error", err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to sign URLs." });
  }
});

/**
 * S3 proxy (Range-capable) — same idea as teacherUnitPlanning.
 *
 * IMPORTANT:
 * - This route *can* be opened directly if you pass token in query:
 *   /schooladmin/submissions/:id/file?token=<JWT>
 * - Otherwise use signed URLs flow (recommended).
 */
router.get(
  "/submissions/:submissionId/file",
  acceptAuthTokenFromQuery,
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const { submissionId } = req.params;

    if (!UUID_RE.test(String(submissionId || "")))
      return res.status(400).json({ error: "Invalid submissionId" });

    try {
      await setRlsTenantLocal(db, tenantId);

      const meta = await db.query(
        `
        SELECT submission_id, file_key, file_name, content_type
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
      if (!bucket) return res.status(500).json({ error: "Submission storage not configured." });

      const download = String(req.query.download || "") === "1";
      const rangeHeader = req.headers.range;

      return await streamS3ObjectToResRangeCapable({
        req,
        res,
        bucket,
        key: row.file_key,
        contentType: row.content_type || "application/octet-stream",
        fileName: row.file_name || "submission",
        download,
        rangeHeader,
      });
    } catch (err) {
      console.error("❌ GET /schooladmin/submissions/:submissionId/file error", err);
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to open submission file." });
    }
  }
);

/* =========================================================
   SCHOOLADMIN GRADING ROUTES (teacherGrades-equivalent)
   ========================================================= */

/**
 * Grade a submission (same behavior as teacher)
 * PUT /schooladmin/grades/submissions/:submissionId
 * Body: { score_raw, feedback?, is_locked? }
 */
router.put(
  "/grades/submissions/:submissionId",
  requireSchoolAdmin,
  express.json({ limit: "1mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const { submissionId } = req.params;

    if (!UUID_RE.test(String(submissionId || "")))
      return res.status(400).json({ error: "Invalid submissionId" });

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const body = req.body || {};
        const scoreRaw = clampScore0to100(body.score_raw);
        if (scoreRaw === null) throw httpError(400, "score_raw is required (number).");

        const feedback =
          body.feedback === undefined
            ? undefined
            : body.feedback === null
            ? null
            : String(body.feedback);

        const lockTouched = body.is_locked !== undefined;
        const isLocked = lockTouched ? toBoolean(body.is_locked) : undefined;

        const metaRes = await db.query(
          `
          SELECT
            ts.submission_id,
            ts.task_id,
            ts.student_id,
            ts.is_locked AS submission_is_locked,
            ts.created_at AS submitted_at,
            t.unit_id,
            t.section_id,
            COALESCE(t.weight, 1) AS task_weight
          FROM task_submissions ts
          JOIN tasks t ON t.tenant_id=ts.tenant_id AND t.task_id=ts.task_id
          WHERE ts.tenant_id=$1::uuid
            AND ts.submission_id=$2::uuid
          LIMIT 1
          `,
          [tenantId, submissionId]
        );

        if (!metaRes.rowCount) throw httpError(404, "Submission not found.");
        const meta = metaRes.rows[0];

        const taskWeight = Number(meta.task_weight ?? 1);
        const contributionPoints = computeContributionPoints(scoreRaw, taskWeight);
        const scoreScaledText = contributionPoints === null ? null : String(contributionPoints);

        const gradeUpsert = await db.query(
          `
          INSERT INTO grades (
            tenant_id, task_id, student_id,
            score_raw, score_scaled, feedback, graded_at
          )
          VALUES ($1::uuid,$2::uuid,$3::uuid,$4::numeric,$5::text,$6::text,now())
          ON CONFLICT (tenant_id, task_id, student_id)
          DO UPDATE SET
            score_raw=EXCLUDED.score_raw,
            score_scaled=EXCLUDED.score_scaled,
            feedback=CASE
              WHEN $7::bool THEN EXCLUDED.feedback
              ELSE grades.feedback
            END,
            graded_at=now()
          RETURNING grade_id, tenant_id, task_id, student_id, score_raw, score_scaled, feedback, graded_at
          `,
          [
            tenantId,
            meta.task_id,
            meta.student_id,
            scoreRaw,
            scoreScaledText,
            feedback === undefined ? null : feedback,
            feedback !== undefined,
          ]
        );

        let submission = {
          submission_id: meta.submission_id,
          task_id: meta.task_id,
          student_id: meta.student_id,
          submitted_at: meta.submitted_at,
          is_locked: meta.submission_is_locked,
        };

        if (lockTouched) {
          const subUpd = await db.query(
            `
            UPDATE task_submissions
            SET is_locked=$3::bool
            WHERE tenant_id=$1::uuid AND submission_id=$2::uuid
            RETURNING submission_id, task_id, student_id, created_at AS submitted_at, is_locked
            `,
            [tenantId, submissionId, isLocked]
          );
          if (subUpd.rowCount) submission = subUpd.rows[0];
        }

        return {
          ok: true,
          submission,
          grade: gradeUpsert.rows[0],
          task: {
            task_id: meta.task_id,
            unit_id: meta.unit_id,
            section_id: meta.section_id,
            weight: taskWeight,
          },
        };
      });

      return res.json(out);
    } catch (err) {
      console.error("❌ PUT /schooladmin/grades/submissions/:submissionId error", err);
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to grade submission" });
    }
  }
);

/**
 * Grade WITHOUT submission (same as teacher)
 * PUT /schooladmin/grades/tasks/:taskId/students/:studentId
 * Body: { score_raw, feedback? }
 */
router.put(
  "/grades/tasks/:taskId/students/:studentId",
  requireSchoolAdmin,
  express.json({ limit: "1mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const { taskId, studentId } = req.params;

    if (!UUID_RE.test(String(taskId || ""))) return res.status(400).json({ error: "Invalid taskId" });
    if (!UUID_RE.test(String(studentId || ""))) return res.status(400).json({ error: "Invalid studentId" });

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const taskRes = await db.query(
          `
          SELECT task_id, unit_id, section_id, COALESCE(weight,1) AS weight
          FROM tasks
          WHERE tenant_id=$1::uuid AND task_id=$2::uuid
          LIMIT 1
          `,
          [tenantId, taskId]
        );
        if (!taskRes.rowCount) throw httpError(404, "Task not found.");
        const task = taskRes.rows[0];

        const scoreRaw = clampScore0to100(req.body?.score_raw);
        if (scoreRaw === null) throw httpError(400, "score_raw is required (number).");

        const feedback =
          req.body?.feedback === undefined
            ? undefined
            : req.body?.feedback === null
            ? null
            : String(req.body.feedback);

        const contributionPoints = computeContributionPoints(scoreRaw, Number(task.weight ?? 1));
        const scoreScaledText = contributionPoints === null ? null : String(contributionPoints);

        const gradeUpsert = await db.query(
          `
          INSERT INTO grades (
            tenant_id, task_id, student_id,
            score_raw, score_scaled, feedback, graded_at
          )
          VALUES ($1::uuid,$2::uuid,$3::uuid,$4::numeric,$5::text,$6::text,now())
          ON CONFLICT (tenant_id, task_id, student_id)
          DO UPDATE SET
            score_raw=EXCLUDED.score_raw,
            score_scaled=EXCLUDED.score_scaled,
            feedback=CASE
              WHEN $7::bool THEN EXCLUDED.feedback
              ELSE grades.feedback
            END,
            graded_at=now()
          RETURNING grade_id, tenant_id, task_id, student_id, score_raw, score_scaled, feedback, graded_at
          `,
          [
            tenantId,
            task.task_id,
            studentId,
            scoreRaw,
            scoreScaledText,
            feedback === undefined ? null : feedback,
            feedback !== undefined,
          ]
        );

        return { ok: true, task, grade: gradeUpsert.rows[0] };
      });

      return res.json(out);
    } catch (err) {
      console.error("❌ PUT /schooladmin/grades/tasks/:taskId/students/:studentId error", err);
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to grade student task" });
    }
  }
);

export default router;
