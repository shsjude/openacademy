import express from "express";
import { v4 as uuidv4 } from "uuid";
import PDFDocument from "pdfkit";

import { requireSchoolAdmin } from "../middleware/authMiddleware.js";

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const router = express.Router();

/* ---------------- Debug helpers ---------------- */

function isDebugEnabled(req) {
  return (
    req.body?.debug === true ||
    req.query?.debug === "1" ||
    process.env.DEBUG_SCHOOLADMIN_REPORT === "1" ||
    process.env.DEBUG_SCHOOLADMIN_REPORT === "true"
  );
}

function dbg(req, ...args) {
  if (!isDebugEnabled(req)) return;
  console.log("🟪 [schooladminreport][DEBUG]", ...args);
}

// Always show that the router is being hit
router.use((req, _res, next) => {
  console.log("🟩 [schooladminreport] INCOMING", {
    method: req.method,
    originalUrl: req.originalUrl,
    baseUrl: req.baseUrl,
    path: req.path,
  });
  next();
});

/* ---------------- S3 ----------------
   ✅ FIX: use AWS_AVATAR_REGION (your bucket is in af-south-1)
*/

const AWS_REGION =
  process.env.UNIT_PDF_REGION ||
  process.env.REPORT_PDF_REGION ||
  process.env.AWS_AVATAR_REGION || // ✅ bucket region
  process.env.AWS_REGION ||
  process.env.AWS_S3_REGION ||
  process.env.AWS_DEFAULT_REGION ||
  "af-south-1"; // ✅ safe default for your setup

const AWS_ACCESS_KEY_ID =
  process.env.AWS_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY || "";
const AWS_SECRET_ACCESS_KEY =
  process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY || "";

// ✅ Use the same bucket you already use in the app
const REPORT_PDF_BUCKET = process.env.AWS_AVATAR_BUCKET || "";

// Optional shared secret for S3 webhook validation (recommended)
const S3_EVENT_WEBHOOK_SECRET =
  process.env.S3_EVENT_WEBHOOK_SECRET || process.env.S3_WEBHOOK_SECRET || "";

// Optional: if you use S3->SNS subscription confirmation etc (not required here)
// ✅ IMPORTANT: In production on App Runner, prefer the Instance Role (IAM) instead of static keys.
// - If AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY exist (local dev), we use them.
// - Otherwise, AWS SDK uses its default credential chain (App Runner role, ECS/IMDS, etc.).
const s3 = REPORT_PDF_BUCKET
  ? new S3Client({
      region: AWS_REGION,
      ...(AWS_ACCESS_KEY_ID && AWS_SECRET_ACCESS_KEY
        ? {
            credentials: {
              accessKeyId: AWS_ACCESS_KEY_ID,
              secretAccessKey: AWS_SECRET_ACCESS_KEY,
            },
          }
        : {}),
    })
  : null;


// Log config once on boot (helps catch region mismatches)
console.log("🟦 [schooladminreport] S3 config:", {
  bucket: REPORT_PDF_BUCKET,
  region: AWS_REGION,
});

function assertS3Configured() {
  if (!REPORT_PDF_BUCKET)
    throw new Error("REPORT bucket not configured. Missing AWS_AVATAR_BUCKET.");
  if (!s3) throw new Error("S3 client not initialized.");
}

async function putPdfToS3({ key, buffer, contentType = "application/pdf" }) {
  assertS3Configured();

  // ✅ PutObject overwrites the same key — so "regenerate" automatically replaces old PDFs
  const cmd = new PutObjectCommand({
    Bucket: REPORT_PDF_BUCKET,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    ACL: "private",
  });

  await s3.send(cmd);
  return { bucket: REPORT_PDF_BUCKET, key };
}

async function presignPdf({ key, expiresInSeconds = 60 * 30, downloadFilename }) {
  assertS3Configured();
  const cmd = new GetObjectCommand({
    Bucket: REPORT_PDF_BUCKET,
    Key: key,
    ...(downloadFilename
      ? {
          ResponseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(
            downloadFilename
          )}`,
        }
      : {}),
  });
  return getSignedUrl(s3, cmd, { expiresIn: expiresInSeconds });
}

async function s3ObjectExists(key) {
  try {
    assertS3Configured();
    await s3.send(new HeadObjectCommand({ Bucket: REPORT_PDF_BUCKET, Key: key }));
    return true;
  } catch (e) {
    // NotFound or 404 etc
    return false;
  }
}

/* ---------------- Helpers ---------------- */

function requireTenant(req) {
  const tenantId =
    req.authUser?.tenant_id ||
    req.authUser?.tenantId ||
    req.user?.tenant_id ||
    req.user?.tenantId ||
    req.app_user?.tenant_id;

  if (!tenantId) {
    const err = new Error("Missing tenant_id on request user.");
    err.statusCode = 401;
    throw err;
  }
  return tenantId;
}

function requireCurrentUserId(req) {
  const userId =
    req.authUser?.user_id || req.user?.user_id || req.app_user?.user_id;
  if (!userId) {
    const err = new Error("Missing user_id on request user.");
    err.statusCode = 401;
    throw err;
  }
  return userId;
}

function safeText(v) {
  if (v === null || v === undefined) return "";
  return String(v);
}

/**
 * ✅ Report type normalization
 * Stored values:
 * - MIDTERM
 * - TERM
 */
function normalizeReportType(v) {
  const t = String(v || "").toUpperCase().trim();

  if (
    t === "MIDTERM" ||
    t === "MID_TERM" ||
    t === "MIDTERM1" ||
    t === "MIDTERM2" ||
    t === "MIDTERM_1" ||
    t === "MIDTERM_2" ||
    t === "MID_TERM_1" ||
    t === "MID_TERM_2"
  )
    return "MIDTERM";

  if (t === "TERM" || t === "FULLTERM" || t === "FULL_TERM") return "TERM";

  return "TERM";
}

function termKey({ termNumber, reportType }) {
  return `TERM_${Number(termNumber)}_${reportType}`;
}

function buildReportS3Key({
  tenantId,
  academicYear,
  termNumber,
  reportType,
  studentId,
}) {
  return [
    "reports",
    tenantId,
    String(academicYear),
    `term_${Number(termNumber)}`,
    reportType,
    `${studentId}.pdf`,
  ].join("/");
}

async function fetchTenantName(db, tenantId) {
  const { rows } = await db.query(
    `SELECT name FROM tenants WHERE tenant_id=$1::uuid LIMIT 1`,
    [tenantId]
  );
  return rows?.[0]?.name || "SkoolHarbor";
}

/**
 * ✅ Academic year matching:
 * include sections where academic_year = selected year OR NULL/blank.
 */
function sectionYearMatchSql(paramIndex) {
  return `
    (
      s.academic_year = ${paramIndex}::text
      OR s.academic_year IS NULL
      OR btrim(s.academic_year) = ''
    )
  `;
}

/**
 * ✅ Year level matching:
 * allow "Year 7" to match "7", "Y7", "Year7", etc.
 */
function yearLevelMatchSql(paramIndex) {
  return `
    (
      lower(btrim(c.year_level::text)) = lower(btrim(${paramIndex}::text))
      OR (
        regexp_replace(lower(c.year_level::text), '[^0-9]+', '', 'g') <> ''
        AND regexp_replace(lower(${paramIndex}::text), '[^0-9]+', '', 'g') <> ''
        AND regexp_replace(lower(c.year_level::text), '[^0-9]+', '', 'g')
            = regexp_replace(lower(${paramIndex}::text), '[^0-9]+', '', 'g')
      )
      OR (
        regexp_replace(lower(c.year_level::text), '[^a-z0-9]+', '', 'g')
            = regexp_replace(lower(${paramIndex}::text), '[^a-z0-9]+', '', 'g')
      )
    )
  `;
}

async function debugDbAndTenantShape(req, db, tenantId) {
  if (!isDebugEnabled(req)) return;

  try {
    const { rows: dbRows } = await db.query(
      `SELECT current_database() as database,
              inet_server_addr()::text as host,
              inet_server_port() as port`
    );
    dbg(req, "DB INFO:", dbRows?.[0] || null);
  } catch (e) {
    dbg(req, "DB INFO query failed:", e?.message);
  }

  try {
    const { rows: yl } = await db.query(
      `
      SELECT DISTINCT c.year_level::text AS year_level
      FROM sections s
      JOIN classes c ON c.class_id = s.class_id
      WHERE s.tenant_id=$1::uuid
        AND COALESCE(s.is_archived,false)=false
      ORDER BY c.year_level::text
      LIMIT 50
      `,
      [tenantId]
    );
    dbg(
      req,
      "DISTINCT class year_level (non-archived):",
      yl.map((x) => x.year_level)
    );
  } catch (e) {
    dbg(req, "DISTINCT year_level query failed:", e?.message);
  }

  try {
    const { rows: ay } = await db.query(
      `
      SELECT DISTINCT
        CASE
          WHEN s.academic_year IS NULL OR btrim(s.academic_year)='' THEN '(NULL/BLANK)'
          ELSE s.academic_year
        END AS academic_year
      FROM sections s
      WHERE s.tenant_id=$1::uuid
        AND COALESCE(s.is_archived,false)=false
      ORDER BY 1
      LIMIT 50
      `,
      [tenantId]
    );
    dbg(
      req,
      "DISTINCT section academic_year (non-archived):",
      ay.map((x) => x.academic_year)
    );
  } catch (e) {
    dbg(req, "DISTINCT academic_year query failed:", e?.message);
  }
}

async function fetchSectionsForScope(
  req,
  db,
  { tenantId, scope, sectionId, yearLevel, academicYear }
) {
  const s = String(scope || "").toUpperCase();
  const ay = String(academicYear || "").trim();

  dbg(req, "fetchSectionsForScope()", {
    scope: s,
    sectionId,
    yearLevel,
    academicYear: ay,
  });

  if (s === "SECTION") {
    if (!sectionId) return [];
    const sql = `
      SELECT s.section_id, s.code, s.academic_year, c.name AS class_name, c.year_level
      FROM sections s
      JOIN classes c ON c.class_id = s.class_id
      WHERE s.tenant_id=$1::uuid
        AND s.section_id=$2::uuid
        AND COALESCE(s.is_archived,false)=false
        AND ${sectionYearMatchSql("$3")}
      LIMIT 1
    `;
    const params = [tenantId, sectionId, ay];
    const { rows } = await db.query(sql, params);
    dbg(req, "SECTION query result count:", rows.length, "first:", rows[0] || null);
    return rows;
  }

  if (s === "YEAR_LEVEL") {
    if (!yearLevel) return [];
    const sql = `
      SELECT s.section_id, s.code, s.academic_year, c.name AS class_name, c.year_level
      FROM sections s
      JOIN classes c ON c.class_id = s.class_id
      WHERE s.tenant_id=$1::uuid
        AND COALESCE(s.is_archived,false)=false
        AND ${yearLevelMatchSql("$2")}
        AND ${sectionYearMatchSql("$3")}
      ORDER BY c.name, s.code
    `;
    const params = [tenantId, String(yearLevel), ay];
    const { rows } = await db.query(sql, params);
    dbg(req, "YEAR_LEVEL query params:", params);
    dbg(req, "YEAR_LEVEL query result count:", rows.length);
    return rows;
  }

  // WHOLE_SCHOOL
  const sql = `
    SELECT s.section_id, s.code, s.academic_year, c.name AS class_name, c.year_level
    FROM sections s
    JOIN classes c ON c.class_id = s.class_id
    WHERE s.tenant_id=$1::uuid
      AND COALESCE(s.is_archived,false)=false
      AND ${sectionYearMatchSql("$2")}
    ORDER BY c.year_level::text, c.name, s.code
  `;
  const params = [tenantId, ay];
  const { rows } = await db.query(sql, params);
  dbg(req, "WHOLE_SCHOOL query result count:", rows.length);
  return rows;
}

async function fetchSectionRoster(db, { tenantId, sectionId }) {
  const { rows } = await db.query(
    `
    SELECT
      st.student_id,
      st.student_no,
      st.year_level,
      u.full_name AS student_name
    FROM enrollments e
    JOIN students st ON st.student_id = e.student_id
    JOIN users u ON u.user_id = st.user_id
    WHERE e.tenant_id=$1::uuid
      AND e.section_id=$2::uuid
      AND e.status='ACTIVE'
      AND st.active=true
      AND u.is_active=true
    ORDER BY u.full_name
    `,
    [tenantId, sectionId]
  );
  return rows;
}

async function fetchSectionTermTasks(db, { tenantId, sectionId, academicYear, termNumber }) {
  const { rows } = await db.query(
    `
    SELECT
      t.task_id,
      t.title,
      t.type,
      t.weight,
      t.due_at
    FROM tasks t
    JOIN units u ON u.unit_id = t.unit_id
    WHERE t.tenant_id=$1::uuid
      AND t.section_id=$2::uuid
      AND u.academic_year=$3::text
      AND u.term_number=$4::int
      AND t.weight IS NOT NULL
      AND t.weight > 0
    ORDER BY t.due_at NULLS LAST, t.created_at ASC
    `,
    [tenantId, sectionId, String(academicYear), Number(termNumber)]
  );
  return rows;
}

async function fetchSectionTaskGrades(db, { tenantId, taskIds }) {
  if (!taskIds?.length) return [];
  const { rows } = await db.query(
    `
    SELECT
      g.student_id,
      g.task_id,
      g.score_raw,
      g.score_scaled,
      g.feedback
    FROM grades g
    WHERE g.tenant_id=$1::uuid
      AND g.task_id = ANY($2::uuid[])
    `,
    [tenantId, taskIds]
  );
  return rows;
}

async function fetchSectionTermCommentsAndOverrides(db, { tenantId, sectionId, academicYear, termNumber }) {
  const { rows } = await db.query(
    `
    SELECT
      student_id,
      override_percent,
      teacher_comment
    FROM section_term_gradebook
    WHERE tenant_id=$1::uuid
      AND section_id=$2::uuid
      AND academic_year=$3::text
      AND term_number=$4::int
    `,
    [tenantId, sectionId, String(academicYear), Number(termNumber)]
  );
  const byStudent = new Map();
  for (const r of rows) byStudent.set(r.student_id, r);
  return byStudent;
}

function computeTermPercent({ tasks, gradesByTask, overridePercent }) {
  if (overridePercent !== null && overridePercent !== undefined) {
    const v = Number(overridePercent);
    if (!Number.isNaN(v)) return Math.round(v * 1000) / 10;
  }

  const weights = tasks.map((t) => Number(t.weight || 0)).filter((w) => w > 0);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (!weightSum) return null;

  let weighted = 0;
  for (const t of tasks) {
    const w = Number(t.weight || 0);
    if (!w) continue;
    const g = gradesByTask.get(t.task_id);
    const score = g ? Number(g.score_raw) : NaN;
    const scorePct = Number.isFinite(score) ? score : 0;
    weighted += (scorePct / 100) * w;
  }

  const pct = (weighted / weightSum) * 100;
  return Math.round(pct * 10) / 10;
}

/* ---------------- PDF generation ---------------- */

function pdfToBuffer(buildFn) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margin: 50,
        autoFirstPage: false,
        bufferPages: true,
        info: { Producer: "SkoolHarbor", Creator: "SkoolHarbor Reports" },
      });

      const chunks = [];
      doc.on("data", (c) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      buildFn(doc);
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

const BRAND = {
  blue: "#0B63B6",
  blue2: "#1E88E5",
  text: "#111827",
  muted: "#4B5563",
  light: "#E5E7EB",
  veryLight: "#F3F4F6",
};

function setFont(doc, { bold = false } = {}) {
  doc.font(bold ? "Helvetica-Bold" : "Helvetica");
}

function decodeHtmlEntities(s) {
  return String(s || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function tokenizeHtml(html) {
  return String(html || "").split(/(<[^>]+>)/g).filter(Boolean);
}

function normalizeTagName(tag) {
  return String(tag || "")
    .replace(/^<\/?\s*/, "")
    .replace(/\s.*$/, "")
    .replace(/>/g, "")
    .toLowerCase();
}

function isClosingTag(tag) {
  return /^<\s*\//.test(tag);
}

function renderInlineSegments(doc, segments, { x, width, lineGap }) {
  const base = { width, align: "left", lineGap };

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const isLast = i === segments.length - 1;

    if (seg.bold && seg.italic) doc.font("Helvetica-BoldOblique");
    else if (seg.bold) doc.font("Helvetica-Bold");
    else if (seg.italic) doc.font("Helvetica-Oblique");
    else doc.font("Helvetica");

    doc.text(seg.text, x, doc.y, {
      ...base,
      continued: !isLast,
      underline: !!seg.underline,
    });
  }
}

function renderRichText(doc, html, { fontSize = 10.5, lineGap = 4 } = {}) {
  // IMPORTANT: do NOT trim.
  // Rich editors rely on exact HTML structure (<p>, <br>, etc.) for intentional
  // line breaks (e.g. signature blocks). Trimming can collapse those breaks.
  const raw = String(html || "");
  if (!raw) {
    doc.text(" ", { lineGap });
    return;
  }

  const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(raw);

  if (!looksLikeHtml) {
    doc.fontSize(fontSize).text(raw, { align: "left", lineGap });
    return;
  }

  const tokens = tokenizeHtml(raw);

  let bold = false;
  let italic = false;
  let underline = false;

  let inUl = 0;
  let inOl = 0;

  let segments = [];

  const { left, right } = doc.page.margins;
  const baseX = left;
  const baseW = doc.page.width - left - right;

  const flushParagraph = (opts = {}) => {
    const { bullet = false, heading = 0, spacing = null } = opts;

    if (!segments.length) {
      if (bullet) doc.moveDown(0.15);
      return;
    }

    doc.fillColor(BRAND.text);

    if (heading > 0) {
      const sizeMap = { 1: 16, 2: 14, 3: 12.5, 4: 11.5, 5: 11, 6: 10.8 };
      doc.fontSize(sizeMap[heading] || 12.5);
      segments = segments.map((s) => ({ ...s, bold: true }));
    } else {
      doc.fontSize(fontSize);
    }

    const y0 = doc.y;

    if (bullet) {
      const level = Math.max(inUl, inOl);
      const indent = 14 + (level > 0 ? (level - 1) * 12 : 0);

      doc.font("Helvetica").fontSize(fontSize).text("•", baseX + indent - 12, y0, {
        width: 12,
        align: "left",
        lineGap,
      });

      const textX = baseX + indent;
      const textW = baseW - indent;
      renderInlineSegments(doc, segments, { x: textX, width: textW, lineGap });
    } else {
      renderInlineSegments(doc, segments, { x: baseX, width: baseW, lineGap });
    }

    segments = [];

    // Default paragraph spacing (matches prior look). Allow overrides for <br>.
    if (spacing !== null) {
      doc.moveDown(Number(spacing) || 0);
    } else if (heading > 0) doc.moveDown(0.35);
    else if (bullet) doc.moveDown(0.15);
    else doc.moveDown(0.35);
  };

  const pushText = (text) => {
    const t = decodeHtmlEntities(text);
    if (!t) return;
    segments.push({ text: t, bold, italic, underline });
  };

  for (const token of tokens) {
    if (token.startsWith("<")) {
      const tag = normalizeTagName(token);

      if (tag === "br") {
        // ✅ Quill often emits <br> inside a single <p> (e.g. "Kind regards,<br>Jon Jones").
        // PDFKit + continued text can flatten "\n" when rendered as inline segments.
        // So we flush the current line with ZERO extra paragraph spacing.
        flushParagraph({ bullet: inUl > 0 || inOl > 0, spacing: 0 });
        continue;
      }

      if (tag === "p" || tag === "div") {
        if (isClosingTag(token)) flushParagraph({ bullet: false });
        continue;
      }

      if (tag === "ul") {
        flushParagraph({ bullet: false });
        if (isClosingTag(token)) inUl = Math.max(0, inUl - 1);
        else inUl += 1;
        doc.moveDown(0.1);
        continue;
      }

      if (tag === "ol") {
        flushParagraph({ bullet: false });
        if (isClosingTag(token)) inOl = Math.max(0, inOl - 1);
        else inOl += 1;
        doc.moveDown(0.1);
        continue;
      }

      if (tag === "li") {
        if (isClosingTag(token)) flushParagraph({ bullet: true });
        else flushParagraph({ bullet: false });
        continue;
      }

      if (/^h[1-6]$/.test(tag)) {
        const n = Number(tag.slice(1));
        if (isClosingTag(token)) flushParagraph({ heading: n });
        else flushParagraph({ bullet: false });
        continue;
      }

      if (tag === "strong" || tag === "b") {
        bold = !isClosingTag(token);
        continue;
      }
      if (tag === "em" || tag === "i") {
        italic = !isClosingTag(token);
        continue;
      }
      if (tag === "u") {
        underline = !isClosingTag(token);
        continue;
      }

      continue;
    } else {
      pushText(token);
    }
  }

  flushParagraph({ bullet: inUl > 0 || inOl > 0 });
}


function drawSchoolIcon(doc, x, y, size) {
  const w = size;
  const h = size;
  const capY = y + h * 0.3;

  doc.save();
  doc.fillColor(BRAND.blue);

  doc
    .moveTo(x + w * 0.5, capY)
    .lineTo(x + w * 0.95, capY + h * 0.18)
    .lineTo(x + w * 0.5, capY + h * 0.36)
    .lineTo(x + w * 0.05, capY + h * 0.18)
    .closePath()
    .fill();

  doc.fillColor(BRAND.blue2);
  doc.roundedRect(x + w * 0.25, capY + h * 0.38, w * 0.5, h * 0.12, 2).fill();

  doc.lineWidth(1);
  doc.strokeColor(BRAND.blue2);
  doc.moveTo(x + w * 0.72, capY + h * 0.21).lineTo(x + w * 0.86, capY + h * 0.5).stroke();
  doc.circle(x + w * 0.86, capY + h * 0.52, w * 0.03).fill(BRAND.blue2);

  doc.restore();
}

function drawTopHeaderBar(doc, { tenantName, title, subtitle }) {
  const { left, right } = doc.page.margins;
  const pageW = doc.page.width;
  const x0 = left;
  const x1 = pageW - right;
  const y = 34;
  const h = 54;

  doc.save();
  doc.rect(0, 0, pageW, 96).fill(BRAND.veryLight);
  doc.rect(0, 96, pageW, 1).fill(BRAND.light);

  const iconSize = 28;
  const ix = x0;
  const iy = y + (h - iconSize) / 2;
  drawSchoolIcon(doc, ix, iy, iconSize);

  const tx = ix + iconSize + 10;
  const ty = y + 8;

  setFont(doc, { bold: true });
  doc.fillColor(BRAND.text).fontSize(14).text(tenantName, tx, ty, { width: x1 - tx, align: "left" });

  setFont(doc, { bold: false });
  doc.fillColor(BRAND.muted).fontSize(9.5).text(title, tx, ty + 18, { width: x1 - tx, align: "left" });

  if (subtitle) {
    doc.fillColor(BRAND.muted).fontSize(9).text(subtitle, tx, ty + 34, { width: x1 - tx, align: "left" });
  }

  doc.restore();
}

function drawInfoRow(doc, { label, value, x, y, w, labelW = 105 }) {
  doc.save();
  setFont(doc, { bold: false });
  doc.fillColor(BRAND.muted).fontSize(9.5).text(label, x, y, { width: labelW });
  setFont(doc, { bold: true });
  doc.fillColor(BRAND.text).fontSize(9.8).text(value || "—", x + labelW, y, { width: w - labelW });
  doc.restore();

  doc.save();
  doc.strokeColor(BRAND.light).lineWidth(1).moveTo(x, y + 16).lineTo(x + w, y + 16).stroke();
  doc.restore();
}

function drawFooter(doc, { pageNumber }) {
  const { left, right, bottom } = doc.page.margins;
  const y = doc.page.height - bottom - 20;// keep footer inside printable area to avoid blank pages

  doc.save();
  doc.strokeColor(BRAND.light).lineWidth(1).moveTo(left, y - 10).lineTo(doc.page.width - right, y - 10).stroke();
  setFont(doc, { bold: false });
  doc.fillColor(BRAND.muted).fontSize(8.5).text(`Page ${pageNumber}`, left, y, {
    width: doc.page.width - left - right,
    align: "right",
  });
  doc.restore();
}

function addPageNumbers(doc, { startAt = 1 } = {}) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    drawFooter(doc, { pageNumber: startAt + i });
  }
}

function drawSectionBlockHeader(doc, { title, rightText }) {
  const { left, right } = doc.page.margins;
  const x = left;
  const w = doc.page.width - left - right;
  const y = doc.y;

  doc.save();
  doc.roundedRect(x, y, w, 24, 4).fill(BRAND.veryLight);
  doc.rect(x, y + 23, w, 1).fill(BRAND.light);

  setFont(doc, { bold: true });
  doc.fillColor(BRAND.text).fontSize(10.5).text(title, x + 10, y + 6, { width: w - 20, align: "left" });

  if (rightText) {
    setFont(doc, { bold: true });
    doc.fillColor(BRAND.blue).fontSize(10.5).text(rightText, x + 10, y + 6, { width: w - 20, align: "right" });
  }

  doc.restore();
  // IMPORTANT: when you draw shapes/text at explicit coordinates, PDFKit may not
  // advance the internal cursor (doc.y) by the shape height. We move doc.y
  // manually so page-break calculations are based on the real consumed space.
  // 24 = header block height. Extra spacing matches the previous visual layout.
  const lh = doc.currentLineHeight(true) || 12;
  doc.y = y + 24 + lh * 1.2;
}

function ensureSpace(doc, needed, onNewPage) {
  const bottomLimit = doc.page.height - doc.page.margins.bottom;
  if (doc.y + needed <= bottomLimit) return;

  if (typeof onNewPage === "function") {
    onNewPage();
    return;
  }

  doc.addPage();
}

function reportTypeLabel(reportType) {
  return reportType === "MIDTERM" ? "Mid-Term Report" : "Term Report";
}

function generateStudentReportPdf({
  tenantName,
  academicYear,
  termLabel,
  reportType,
  principalComment,
  student,
  subjects,
}) {
  return pdfToBuffer((doc) => {
    doc.addPage();
    drawTopHeaderBar(doc, {
      tenantName,
      title: `${reportTypeLabel(reportType)} • ${termLabel}`,
      subtitle: `Academic Year: ${academicYear}`,
    });

    doc.moveDown(1.9);
    setFont(doc, { bold: true });
    doc.fillColor(BRAND.text).fontSize(20).text("Student Report", { align: "center" });

    doc.moveDown(0.5);
    setFont(doc, { bold: false });
    doc.fillColor(BRAND.muted).fontSize(10).text(
      "A summary of achievement and term teacher comments.",
      { align: "center" }
    );

    doc.moveDown(1.4);

    const { left, right } = doc.page.margins;
    const cardX = left;
    const cardW = doc.page.width - left - right;
    const cardY = doc.y;
    const cardH = 120;

    doc.save();
    doc.roundedRect(cardX, cardY, cardW, cardH, 8).stroke(BRAND.light);
    doc.restore();

    setFont(doc, { bold: true });
    doc.fillColor(BRAND.blue).fontSize(13).text(safeText(student.student_name), cardX + 18, cardY + 16, {
      width: cardW - 36,
      align: "left",
    });

    const infoX = cardX + 18;
    const infoW = cardW - 36;

    drawInfoRow(doc, { label: "Student No:", value: safeText(student.student_no), x: infoX, y: cardY + 44, w: infoW });
    drawInfoRow(doc, { label: "Year Level:", value: safeText(student.year_level), x: infoX, y: cardY + 66, w: infoW });
    drawInfoRow(doc, { label: "Prepared:", value: new Date().toLocaleDateString(), x: infoX, y: cardY + 88, w: infoW });

    doc.y = cardY + cardH + 20;

    doc.save();
    setFont(doc, { bold: false });
    doc.fillColor(BRAND.muted).fontSize(9.5).text(
      "This report presents a term-level summary. For detailed assessment breakdowns, please refer to the student portal.",
      cardX + 18,
      doc.y,
      { width: cardW - 36, align: "left", lineGap: 3 }
    );
    doc.restore();

    // Page 2
    doc.addPage();
    drawTopHeaderBar(doc, {
      tenantName,
      title: `${reportTypeLabel(reportType)} • ${termLabel}`,
      subtitle: `Academic Year: ${academicYear}`,
    });

    doc.moveDown(1.6);
    setFont(doc, { bold: true });
    doc.fillColor(BRAND.text).fontSize(14).text("Principal’s Letter", { align: "left" });

    doc.moveDown(0.5);

    doc.save();
    setFont(doc, { bold: false });
    doc.fillColor(BRAND.text);
    renderRichText(doc, principalComment || " ", { fontSize: 10.5, lineGap: 4 });
    doc.restore();

    // Summary of Achievement
    // ✅ FIX: Always start Summary of Achievement on a NEW page,
    // regardless of how short the Principal’s Letter is.
    doc.addPage();
    drawTopHeaderBar(doc, {
      tenantName,
      title: `${reportTypeLabel(reportType)} • ${termLabel}`,
      subtitle: `Academic Year: ${academicYear}`,
    });
    doc.moveDown(1.6);

    setFont(doc, { bold: true });
    doc.fillColor(BRAND.text).fontSize(14).text("Summary of Achievement", { align: "left" });

    doc.moveDown(0.4);
    setFont(doc, { bold: false });
    doc.fillColor(BRAND.muted).fontSize(9.5).text("Term grade and teacher comment by subject.", {
      align: "left",
    });
    doc.moveDown(0.9);

    const addSummaryPage = () => {
      doc.addPage();
      drawTopHeaderBar(doc, {
        tenantName,
        title: `${reportTypeLabel(reportType)} • ${termLabel}`,
        subtitle: `Academic Year: ${academicYear}`,
      });
      doc.moveDown(1.2);
    };

    const renderSubject = (s) => {
      const gradeText =
        s.term_percent === null || s.term_percent === undefined
          ? "Term Grade: —"
          : `Term Grade: ${Number(s.term_percent)}%`;

      drawSectionBlockHeader(doc, {
        title: `${safeText(s.class_name)} (${safeText(s.section_code)})`,
        rightText: gradeText,
      });

      doc.save();
      setFont(doc, { bold: false });
      doc.fillColor(BRAND.text).fontSize(10).text(
        s.teacher_comment ? safeText(s.teacher_comment) : "No teacher comment.",
        doc.page.margins.left + 10,
        doc.y - 2,
        {
          width: doc.page.width - doc.page.margins.left - doc.page.margins.right - 20,
          align: "left",
          lineGap: 3,
        }
      );
      doc.restore();

      doc.moveDown(0.9);

      doc.save();
      doc.strokeColor(BRAND.light).lineWidth(1);
      const x0 = doc.page.margins.left;
      const x1 = doc.page.width - doc.page.margins.right;
      doc.moveTo(x0, doc.y).lineTo(x1, doc.y).stroke();
      doc.restore();

      doc.moveDown(0.7);
    };

    // Estimate how much vertical space (in PDF points) a subject block will use.
    // This prevents overly-aggressive page breaks that create half-empty/blank pages.
    const estimateSubjectBlockHeight = (s) => {
      const comment = s && s.teacher_comment ? safeText(s.teacher_comment) : "No teacher comment.";
      const textWidth =
        doc.page.width - doc.page.margins.left - doc.page.margins.right - 20;

      // --- Header block ---
      // drawSectionBlockHeader(): 24pt tall + (lineHeight*1.2) spacing after.
      doc.save();
      setFont(doc, { bold: true });
      doc.fontSize(10.5);
      const headerAfter = (doc.currentLineHeight(true) || 12) * 1.2;
      doc.restore();
      const headerH = 24 + headerAfter;

      // --- Comment text ---
      doc.save();
      setFont(doc, { bold: false });
      doc.fillColor(BRAND.text).fontSize(10);
      const textH = doc.heightOfString(comment, {
        width: textWidth,
        align: "left",
        lineGap: 3,
      });
      const textLH = doc.currentLineHeight(true) || 12;
      doc.restore();

      // renderSubject(): comment at doc.y - 2, then moveDown(0.9), divider line,
      // then moveDown(0.7). moveDown uses current line height.
      const afterComment = textLH * 0.9;
      const afterDivider = textLH * 0.7;

      // Small safety buffer so we don't collide with the footer.
      const buffer = 10;

      return headerH + textH + afterComment + afterDivider + buffer;
    };

    for (const s of subjects || []) {
      const needed = estimateSubjectBlockHeight(s);
      ensureSpace(doc, needed, addSummaryPage);
      renderSubject(s);
    }

    addPageNumbers(doc);
  });
}

/* ---------------- DB upsert (no-duplicates even without unique constraint) ---------------- */

/**
 * Guarantees ONLY ONE row exists for (tenant, student, academic_year, term).
 * Does NOT depend on ON CONFLICT existing.
 */
async function upsertStudentAcademicReportTx(db, {
  tenantId,
  studentId,
  academicYear,
  term,
  dataJson,
  generatedByUserId,
  overallGrade,
  principalComment,
}) {
  // Try UPDATE first
  const update = await db.query(
    `
    UPDATE student_academic_reports
    SET
      data = $5::jsonb,
      generated_by_user_id = $6::uuid,
      generated_at = now(),
      overall_grade = $7::text,
      principal_comment = $8::text
    WHERE tenant_id = $1::uuid
      AND student_id = $2::uuid
      AND academic_year = $3::text
      AND term = $4::text
    RETURNING report_id
    `,
    [
      tenantId,
      studentId,
      String(academicYear),
      String(term),
      JSON.stringify(dataJson),
      generatedByUserId,
      overallGrade === null || overallGrade === undefined ? null : String(overallGrade),
      principalComment || "",
]
  );

  if (update?.rows?.length) {
    return update.rows[0].report_id;
  }

  // If no existing row, INSERT new
  const reportId = uuidv4();
  const insert = await db.query(
    `
    INSERT INTO student_academic_reports
      (report_id, tenant_id, student_id, academic_year, term, data, generated_by_user_id, generated_at, overall_grade, principal_comment)
    VALUES
      ($1::uuid, $2::uuid, $3::uuid, $4::text, $5::text, $6::jsonb, $7::uuid, now(), $8::text, $9::text)
    RETURNING report_id
    `,
    [
      reportId,
      tenantId,
      studentId,
      String(academicYear),
      String(term),
      JSON.stringify(dataJson),
      generatedByUserId,
      overallGrade === null || overallGrade === undefined ? null : String(overallGrade),
      principalComment || "",
    ]
  );

  return insert?.rows?.[0]?.report_id || reportId;
}

/* ---------------- Routes ---------------- */

/**
 * Preview PDF (generates ONE sample student PDF and returns a signed URL).
 */
router.post("/preview-pdf", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  try {
    const tenantId = requireTenant(req);

    const scope = req.body?.scope || "SECTION";
    const sectionId = req.body?.sectionId || null;
    const yearLevel = req.body?.yearLevel || null;
    const academicYear = req.body?.academicYear;
    const termNumber = req.body?.termNumber;

    const reportType = normalizeReportType(req.body?.reportType);
    const principalComment = safeText(req.body?.principalComment);

    if (!academicYear) return res.status(400).json({ error: "academicYear is required." });
    if (!termNumber) return res.status(400).json({ error: "termNumber is required." });

    const tenantName = await fetchTenantName(db, tenantId);

    const sections = await fetchSectionsForScope(req, db, {
      tenantId,
      scope,
      sectionId,
      yearLevel,
      academicYear,
    });

    if (!sections.length) {
      return res.status(404).json({ error: "No sections found for the selected scope." });
    }

    const reportMap = new Map();

    for (const sec of sections) {
      const roster = await fetchSectionRoster(db, { tenantId, sectionId: sec.section_id });
      if (!roster.length) continue;

      const tasks = await fetchSectionTermTasks(db, {
        tenantId,
        sectionId: sec.section_id,
        academicYear,
        termNumber,
      });

      const taskIds = tasks.map((t) => t.task_id);
      const grades = await fetchSectionTaskGrades(db, { tenantId, taskIds });

      const gradesByStudent = new Map();
      for (const g of grades) {
        if (!gradesByStudent.has(g.student_id)) gradesByStudent.set(g.student_id, new Map());
        gradesByStudent.get(g.student_id).set(g.task_id, g);
      }

      const commentsByStudent = await fetchSectionTermCommentsAndOverrides(db, {
        tenantId,
        sectionId: sec.section_id,
        academicYear,
        termNumber,
      });

      for (const student of roster) {
        if (!reportMap.has(student.student_id)) reportMap.set(student.student_id, { student, subjects: [] });

        const gbt = gradesByStudent.get(student.student_id) || new Map();
        const stg = commentsByStudent.get(student.student_id);

        reportMap.get(student.student_id).subjects.push({
          section_id: sec.section_id,
          section_code: sec.code,
          class_name: sec.class_name,
          year_level: sec.year_level,
          teacher_comment: stg?.teacher_comment || "",
          term_percent: computeTermPercent({
            tasks,
            gradesByTask: gbt,
            overridePercent: stg?.override_percent,
          }),
        });
      }
    }

    const studentsToGenerate = Array.from(reportMap.values());
    if (!studentsToGenerate.length) {
      return res.status(404).json({ error: "No active students found for the selected scope." });
    }

    const sample = studentsToGenerate[0];
    const termLabel = `Term ${Number(termNumber)}`;

    const pdfBuffer = await generateStudentReportPdf({
      tenantName,
      academicYear,
      termLabel,
      reportType,
      principalComment,
      student: sample.student,
      subjects: sample.subjects,
    });

    const userId = requireCurrentUserId(req);
    const previewKey = [
      "reports",
      tenantId,
      "previews",
      userId,
      String(academicYear),
      `term_${Number(termNumber)}`,
      reportType,
      `${uuidv4()}.pdf`,
    ].join("/");

    await putPdfToS3({ key: previewKey, buffer: pdfBuffer });

    const url = await presignPdf({
      key: previewKey,
      expiresInSeconds: 60 * 30,
      downloadFilename: "report-preview.pdf",
    });

    return res.json({
      ok: true,
      mode: "preview_pdf",
      url,
      expires_in_seconds: 60 * 30,
      sample_student: {
        student_id: sample.student.student_id,
        student_name: sample.student.student_name,
      },
    });
  } catch (err) {
    console.error("[schooladminreport] preview-pdf error:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: "Failed to preview PDF", detail: err.message });
  }
});

router.post("/generate", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  try {
    const tenantId = requireTenant(req);

    dbg(req, "REQUEST BODY:", req.body);
    await debugDbAndTenantShape(req, db, tenantId);

    const scope = req.body?.scope || "SECTION";
    const sectionId = req.body?.sectionId || null;
    const yearLevel = req.body?.yearLevel || null;
    const academicYear = req.body?.academicYear;
    const termNumber = req.body?.termNumber;

    const reportType = normalizeReportType(req.body?.reportType);

    const principalComment = safeText(req.body?.principalComment);
    const preview = !!req.body?.preview;

    if (!academicYear) return res.status(400).json({ error: "academicYear is required." });
    if (!termNumber) return res.status(400).json({ error: "termNumber is required." });

    const tenantName = await fetchTenantName(db, tenantId);

    const sections = await fetchSectionsForScope(req, db, {
      tenantId,
      scope,
      sectionId,
      yearLevel,
      academicYear,
    });

    if (!sections.length) {
      dbg(req, "NO SECTIONS after filtering.");
      return res.status(404).json({ error: "No sections found for the selected scope." });
    }

    const reportMap = new Map();

    for (const sec of sections) {
      const roster = await fetchSectionRoster(db, { tenantId, sectionId: sec.section_id });
      if (!roster.length) continue;

      const tasks = await fetchSectionTermTasks(db, {
        tenantId,
        sectionId: sec.section_id,
        academicYear,
        termNumber,
      });

      const taskIds = tasks.map((t) => t.task_id);
      const grades = await fetchSectionTaskGrades(db, { tenantId, taskIds });

      const gradesByStudent = new Map();
      for (const g of grades) {
        if (!gradesByStudent.has(g.student_id)) gradesByStudent.set(g.student_id, new Map());
        gradesByStudent.get(g.student_id).set(g.task_id, g);
      }

      const commentsByStudent = await fetchSectionTermCommentsAndOverrides(db, {
        tenantId,
        sectionId: sec.section_id,
        academicYear,
        termNumber,
      });

      for (const student of roster) {
        if (!reportMap.has(student.student_id))
          reportMap.set(student.student_id, { student, subjects: [] });

        const gbt = gradesByStudent.get(student.student_id) || new Map();
        const stg = commentsByStudent.get(student.student_id);

        reportMap.get(student.student_id).subjects.push({
          section_id: sec.section_id,
          section_code: sec.code,
          class_name: sec.class_name,
          year_level: sec.year_level,
          teacher_comment: stg?.teacher_comment || "",
          term_percent: computeTermPercent({
            tasks,
            gradesByTask: gbt,
            overridePercent: stg?.override_percent,
          }),
          tasks: tasks.map((t) => {
            const g = gbt.get(t.task_id);
            const sr = g?.score_raw;
            const score_raw = sr === null || sr === undefined ? null : Number(sr);
            return {
              task_id: t.task_id,
              title: t.title,
              type: t.type,
              weight: t.weight,
              due_at: t.due_at,
              score_raw: Number.isFinite(score_raw)
                ? Math.round(score_raw * 10) / 10
                : null,
              feedback: g?.feedback || "",
            };
          }),
        });
      }
    }

    const studentsToGenerate = Array.from(reportMap.values());
    if (!studentsToGenerate.length) {
      return res.status(404).json({ error: "No active students found for the selected scope." });
    }

    const termLabel = `Term ${Number(termNumber)}`;

    if (preview) {
      const previewData = studentsToGenerate.slice(0, 2).map((r) => ({
        student: r.student,
        subjects: r.subjects.map((s) => ({
          class_name: s.class_name,
          section_code: s.section_code,
          teacher_comment: s.teacher_comment,
          term_percent: s.term_percent,
        })),
      }));
      return res.json({
        ok: true,
        mode: "preview",
        tenantName,
        academicYear,
        termNumber: Number(termNumber),
        reportType,
        count: studentsToGenerate.length,
        sample: previewData,
      });
    }

    const generated = [];
    const generatedByUserId = requireCurrentUserId(req);

    // ✅ Transaction ensures consistency if you need it
    await db.query("BEGIN");

    try {
      for (const r of studentsToGenerate) {
        const studentId = r.student.student_id;

        const pdfBuffer = await generateStudentReportPdf({
          tenantName,
          academicYear,
          termLabel,
          reportType,
          principalComment,
          student: r.student,
          subjects: r.subjects,
        });

        const s3Key = buildReportS3Key({
          tenantId,
          academicYear,
          termNumber,
          reportType,
          studentId,
        });

        await putPdfToS3({ key: s3Key, buffer: pdfBuffer });

        const tKey = termKey({ termNumber, reportType });

        const dataJson = {
          bucket: REPORT_PDF_BUCKET,
          key: s3Key,
          scope: String(scope || "").toUpperCase(),
          sectionId: sectionId || null,
          yearLevel: yearLevel || null,
          academicYear: String(academicYear),
          termNumber: Number(termNumber),
          reportType,
          generatedAt: new Date().toISOString(),
        };

        const percents = r.subjects
          .map((s) => s.term_percent)
          .filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)));

        const overall =
          percents.length > 0
            ? Math.round(
                (percents.reduce((a, b) => a + Number(b), 0) / percents.length) *
                  10
              ) / 10
            : null;

        // ✅ UPDATE-first upsert: no duplicates even if unique index is missing
        const finalReportId = await upsertStudentAcademicReportTx(db, {
          tenantId,
          studentId,
          academicYear: String(academicYear),
          term: tKey,
          dataJson,
          generatedByUserId,
          overallGrade: overall === null ? null : String(overall),
          principalComment,
        });

        generated.push({
          report_id: finalReportId,
          student_id: studentId,
          report_key: tKey,
          s3_key: s3Key,
        });
      }

      await db.query("COMMIT");
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    }

    return res.json({
      ok: true,
      mode: "generated",
      tenantName,
      academicYear,
      termNumber: Number(termNumber),
      reportType,
      count: generated.length,
      generated,
    });
  } catch (err) {
    console.error("[schooladminreport] generate error:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: "Failed to generate reports", detail: err.message });
  }
});

router.get("/student/:studentId", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  try {
    const tenantId = requireTenant(req);
    const { studentId } = req.params;

    const { rows } = await db.query(
      `
      SELECT report_id, academic_year, term, generated_at, overall_grade, principal_comment, data
      FROM student_academic_reports
      WHERE tenant_id=$1::uuid AND student_id=$2::uuid
      ORDER BY generated_at DESC
      `,
      [tenantId, studentId]
    );

    return res.json({ ok: true, reports: rows });
  } catch (err) {
    console.error("[schooladminreport] list error:", err);
    return res.status(500).json({ error: "Failed to list reports" });
  }
});

function termKeyToLabel(termKey) {
  const raw = String(termKey || "").toUpperCase();
  // Expected: TERM_1_TERM / TERM_1_MIDTERM
  const m = raw.match(/^TERM_(\d+)_(MIDTERM|TERM)$/);
  if (!m) return raw || "-";
  const termNo = m[1];
  const type = m[2] === "MIDTERM" ? "Mid-Term" : "Term";
  return `Term ${termNo} • ${type}`;
}

router.get("/:reportId/signed-url", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  try {
    const tenantId = requireTenant(req);
    const { reportId } = req.params;

    const { rows } = await db.query(
      `
      SELECT academic_year, term, data
      FROM student_academic_reports
      WHERE tenant_id=$1::uuid AND report_id=$2::uuid
      LIMIT 1
      `,
      [tenantId, reportId]
    );

    if (!rows.length) return res.status(404).json({ error: "Report not found" });

    const record = rows[0] || {};
    const data = record.data || {};
    const key = data.key || data.s3_key || data.s3Key;
    if (!key) return res.status(400).json({ error: "Report record missing S3 key" });

    // If the object was deleted in S3 but DB still has it, tell the admin clearly
    const exists = await s3ObjectExists(key);
    if (!exists) {
      return res.status(404).json({
        error: "Report PDF not found in storage (S3)",
        detail: "The database still has a record, but the PDF object key no longer exists.",
        key,
      });
    }

    const studentName =
      data.student_name || data.studentName || data.full_name || data.fullName || "student";
    const safeStudent = String(studentName)
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[^a-z0-9\-_. ]/gi, "")
      .replace(/\s/g, "-")
      .slice(0, 80);

    const ay = record.academic_year || data.academicYear || "";
    const termLabel = termKeyToLabel(record.term || data.term || "");
    const safeTerm = String(termLabel)
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[^a-z0-9\-_. ]/gi, "")
      .replace(/\s/g, "-");

    const downloadFilename = ["report", ay, safeTerm, safeStudent]
      .filter(Boolean)
      .join("_")
      .replace(/_+/g, "_")
      .slice(0, 180)
      .concat(".pdf");

    const url = await presignPdf({
      key,
      expiresInSeconds: 60 * 30,
      downloadFilename,
    });
    return res.json({ ok: true, url });
  } catch (err) {
    console.error("[schooladminreport] signed-url error:", err);
    return res.status(500).json({ error: "Failed to create signed url" });
  }
});

/* ---------------- S3 Delete Webhook ----------------
   ✅ S3 Event Notifications -> your API endpoint:
   - Configure event: s3:ObjectRemoved:*
   - Destination: HTTPS (API Gateway/Lambda) or SNS/SQS -> then call this endpoint
   - This endpoint deletes DB rows whose data.key matches the deleted object key.
*/

/**
 * POST /schooladminreport/s3-events
 * Body: S3 event JSON (Records[])
 * Optional header: x-s3-webhook-secret: <S3_EVENT_WEBHOOK_SECRET>
 */
router.post("/s3-events", async (req, res) => {
  const db = req.db;

  try {
    // Optional shared-secret verification
    if (S3_EVENT_WEBHOOK_SECRET) {
      const got =
        req.headers["x-s3-webhook-secret"] ||
        req.headers["x-webhook-secret"] ||
        "";
      if (String(got) !== String(S3_EVENT_WEBHOOK_SECRET)) {
        return res.status(401).json({ error: "Unauthorized webhook" });
      }
    }

    const payload = req.body || {};
    const records = Array.isArray(payload?.Records) ? payload.Records : [];

    if (!records.length) {
      return res.json({ ok: true, deleted: 0, note: "No Records[] in payload" });
    }

    // extract keys
    const keys = [];
    for (const r of records) {
      const eventName = String(r?.eventName || "");
      const bucket = r?.s3?.bucket?.name || "";
      const rawKey = r?.s3?.object?.key || "";

      // only act on our bucket (if bucket name present)
      if (bucket && REPORT_PDF_BUCKET && bucket !== REPORT_PDF_BUCKET) continue;

      // We only care about removals, but we tolerate others
      if (eventName && !eventName.toLowerCase().includes("objectremoved")) continue;

      if (rawKey) {
        // S3 sends URL-encoded keys sometimes
        const decoded = decodeURIComponent(String(rawKey).replace(/\+/g, " "));
        keys.push(decoded);
      }
    }

    if (!keys.length) {
      return res.json({ ok: true, deleted: 0, note: "No matching delete keys found" });
    }

    // Delete any DB rows whose data points to any of these keys
    // (handles key stored under data.key or legacy s3_key/s3Key)
    const out = await db.query(
      `
      DELETE FROM student_academic_reports
      WHERE
        COALESCE(data->>'key', data->>'s3_key', data->>'s3Key', '') = ANY($1::text[])
      RETURNING report_id, tenant_id, student_id, academic_year, term
      `,
      [keys]
    );

    return res.json({
      ok: true,
      deleted: out?.rows?.length || 0,
      keys,
      rows: (out?.rows || []).slice(0, 50), // keep response bounded
    });
  } catch (e) {
    console.error("[schooladminreport] s3-events error:", e);
    return res.status(500).json({ error: "Failed to process s3 event", detail: e?.message });
  }
});

/* ---------------- Manual cleanup helper ----------------
   When you bulk-delete a prefix in S3, use this to delete DB rows quickly.
   POST /schooladminreport/reconcile-prefix
   Body: { prefix: "reports/<tenantId>/2026/term_1/MIDTERM/" }
*/
router.post("/reconcile-prefix", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  try {
    const tenantId = requireTenant(req);
    const prefix = String(req.body?.prefix || "").trim();

    if (!prefix) return res.status(400).json({ error: "prefix is required" });

    // Safety: only allow deleting under "reports/"
    if (!prefix.startsWith("reports/")) {
      return res.status(400).json({ error: "prefix must start with 'reports/'" });
    }

    // Optional tenant safety: ensure prefix contains tenant
    if (!prefix.includes(String(tenantId))) {
      console.warn("[schooladminreport] reconcile-prefix: prefix missing tenantId", { tenantId, prefix });
    }

    const out = await db.query(
      `
      DELETE FROM student_academic_reports
      WHERE tenant_id = $1::uuid
        AND COALESCE(data->>'key', data->>'s3_key', data->>'s3Key', '') LIKE ($2::text || '%')
      RETURNING report_id
      `,
      [tenantId, prefix]
    );

    return res.json({ ok: true, deleted: out?.rows?.length || 0 });
  } catch (e) {
    console.error("[schooladminreport] reconcile-prefix error:", e);
    return res.status(500).json({ error: "Failed to reconcile prefix", detail: e?.message });
  }
});



/* ---------------- S3 Event Listener (optional) ----------------
   To keep DB in sync when PDFs are deleted directly from S3, configure an
   S3 Event Notification to POST to:
     POST /schooladmin/reports/s3-events

   Security:
   - Set REPORT_S3_EVENT_SECRET and send it as header: x-s3-event-secret
   - Or set ENABLE_S3_REPORT_EVENTS=1 to accept without secret (not recommended)
*/

function parseStudentReportKey(s3Key) {
  // Expected:
  // reports/{tenantId}/{academicYear}/term_{termNumber}/{reportType}/{studentId}.pdf
  const parts = String(s3Key || "").split("/").filter(Boolean);
  if (parts.length < 6) return null;
  if (parts[0] !== "reports") return null;

  const tenantId = parts[1];
  const academicYear = parts[2];

  const termPart = parts[3]; // term_1
  const reportType = parts[4]; // MIDTERM | TERM
  const file = parts[5]; // {studentId}.pdf

  if (!tenantId || !academicYear || !termPart || !reportType || !file) return null;
  if (!termPart.toLowerCase().startsWith("term_")) return null;

  const termNumber = Number(termPart.split("_")[1]);
  if (!Number.isFinite(termNumber)) return null;

  const studentId = file.toLowerCase().endsWith(".pdf") ? file.slice(0, -4) : file;
  if (!studentId) return null;

  const normalizedReportType = normalizeReportType(reportType);

  return { tenantId, academicYear, termNumber, reportType: normalizedReportType, studentId };
}

function decodeS3Key(k) {
  // S3 sends URL-encoded keys, plus spaces as '+'
  return decodeURIComponent(String(k || "").replace(/\+/g, " "));
}

function s3EventAuthorized(req) {
  const allowInsecure =
    process.env.ENABLE_S3_REPORT_EVENTS === "1" || process.env.ENABLE_S3_REPORT_EVENTS === "true";

  const secret = process.env.REPORT_S3_EVENT_SECRET || "";
  if (!secret) return allowInsecure;

  const header = req.get("x-s3-event-secret") || "";
  return header && header === secret;
}

/**
 * Handles S3 event notifications.
 * - ObjectRemoved => delete matching DB record (if any)
 * - ObjectCreated => update existing DB record's data.key (never inserts)
 */
router.post("/s3-events", express.json({ limit: "2mb" }), async (req, res) => {
  const db = req.db;

  try {
    if (!s3EventAuthorized(req)) {
      return res.status(401).json({ ok: false, error: "Unauthorized S3 event" });
    }

    const records = Array.isArray(req.body?.Records) ? req.body.Records : [];
    if (!records.length) return res.json({ ok: true, handled: 0 });

    let handled = 0;

    for (const r of records) {
      const eventName = String(r?.eventName || "");
      const rawKey = r?.s3?.object?.key;
      if (!rawKey) continue;

      const key = decodeS3Key(rawKey);
      const parsed = parseStudentReportKey(key);
      if (!parsed) continue;

      const tKey = termKey({ termNumber: parsed.termNumber, reportType: parsed.reportType });

      if (eventName.startsWith("ObjectRemoved:")) {
        // Delete the DB record that points to this S3 key (best-effort).
        await db.query(
          `
          DELETE FROM student_academic_reports
          WHERE tenant_id=$1::uuid
            AND student_id=$2::uuid
            AND academic_year=$3::text
            AND term=$4::text
            AND (
              data->>'key' = $5::text
              OR data->>'s3_key' = $5::text
              OR data->>'s3Key' = $5::text
            )
          `,
          [parsed.tenantId, parsed.studentId, String(parsed.academicYear), String(tKey), String(key)]
        );
        handled += 1;
        continue;
      }

      if (eventName.startsWith("ObjectCreated:")) {
        // Update only (never insert) so we don't create phantom rows.
        await db.query(
          `
          UPDATE student_academic_reports
          SET data = jsonb_set(
            COALESCE(data, '{}'::jsonb),
            '{key}',
            to_jsonb($5::text),
            true
          ),
          generated_at = now()
          WHERE tenant_id=$1::uuid
            AND student_id=$2::uuid
            AND academic_year=$3::text
            AND term=$4::text
          `,
          [parsed.tenantId, parsed.studentId, String(parsed.academicYear), String(tKey), String(key)]
        );
        handled += 1;
        continue;
      }
    }

    return res.json({ ok: true, handled });
  } catch (err) {
    console.error("[schooladminreport] s3-events error:", err);
    return res.status(500).json({ ok: false, error: "Failed to process S3 event", detail: err.message });
  }
});




export default router;
