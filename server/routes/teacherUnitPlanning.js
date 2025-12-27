// C:\Users\otunb\openacademy\server\routes\teacherUnitPlanning.js
import express from "express";
import {
  requireTeacher,
  requireStudent,
} from "../middleware/authMiddleware.js";

// ✅ PDF generation (server-side)
import React from "react";
import {
  pdf,
  Document,
  Page,
  Text,
  View,
  StyleSheet,
} from "@react-pdf/renderer";

// ✅ S3 (unit plan PDFs + submissions)
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { PassThrough } from "stream";

const router = express.Router();

/* =========================================================
   CORS + NO-CACHE (prevents 304 + fetch() weirdness)
   ========================================================= */
const ALLOWED_ORIGINS = String(
  process.env.CORS_ORIGINS ||
    process.env.CLIENT_ORIGIN ||
    "http://localhost:3000"
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

router.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    (ALLOWED_ORIGINS.includes(origin) || ALLOWED_ORIGINS.includes("*"))
  ) {
    res.header(
      "Access-Control-Allow-Origin",
      origin === "null" ? ALLOWED_ORIGINS[0] : origin
    );
  } else if (!origin && ALLOWED_ORIGINS[0] && ALLOWED_ORIGINS[0] !== "*") {
    res.header("Access-Control-Allow-Origin", ALLOWED_ORIGINS[0]);
  }
  res.header("Vary", "Origin");
  res.header("Access-Control-Allow-Credentials", "true");
  res.header(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, Accept, Cache-Control, Pragma, Range"
  );
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header(
    "Access-Control-Expose-Headers",
    "Content-Range, Accept-Ranges, Content-Length, Content-Type, Content-Disposition, ETag"
  );
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

router.use((req, res, next) => {
  try {
    delete req.headers["if-none-match"];
    delete req.headers["if-modified-since"];
  } catch (_) {}
  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, proxy-revalidate"
  );
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Surrogate-Control", "no-store");
  next();
});

/* =========================================================
   RLS + TX helpers
   ========================================================= */
let cachedSuperAdminTenantId = null;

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
    const err = new Error("No tenant on auth user");
    err.statusCode = 500;
    throw err;
  }
  return req.authUser.tenant_id;
}

function getCurrentUserId(req) {
  if (!req.authUser?.user_id) {
    const err = new Error("No user_id on auth user");
    err.statusCode = 500;
    throw err;
  }
  return req.authUser.user_id;
}

async function setRlsTenantLocal(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, true);", [
    tenantId,
  ]);
}

async function runAsTenant(db, targetTenantId, fallbackTenantId, fn) {
  const prevRes = await db.query(
    "SELECT current_setting('app.current_tenant_id', true) AS prev"
  );
  const prev = prevRes.rows?.[0]?.prev || null;
  await setRlsTenantLocal(db, targetTenantId);
  try {
    return await fn();
  } finally {
    const restoreTo = prev || fallbackTenantId;
    if (restoreTo) await setRlsTenantLocal(db, restoreTo);
  }
}

async function getSuperAdminTenantId(db) {
  if (cachedSuperAdminTenantId) return cachedSuperAdminTenantId;
  const fromEnv = process.env.SUPERADMIN_TENANT_ID;
  if (fromEnv) return (cachedSuperAdminTenantId = fromEnv);

  try {
    const r = await db.query("SELECT app.superadmin_tenant_id() AS tenant_id");
    if (r.rowCount && r.rows[0]?.tenant_id)
      return (cachedSuperAdminTenantId = r.rows[0].tenant_id);
  } catch (_) {}

  const r = await db.query(
    `SELECT tenant_id FROM tenants WHERE code='SUPERADMIN' LIMIT 1`
  );
  if (!r.rowCount) {
    const err = new Error(
      "SUPERADMIN tenant not found. Set SUPERADMIN_TENANT_ID in env (recommended) or create app.superadmin_tenant_id() SECURITY DEFINER function."
    );
    err.statusCode = 500;
    throw err;
  }
  return (cachedSuperAdminTenantId = r.rows[0].tenant_id);
}

/* =========================================================
   Ownership guards
   ========================================================= */
async function ensureTeacherOwnsSection(
  db,
  tenantId,
  teacherUserId,
  sectionId
) {
  const r = await db.query(
    `
    SELECT
      s.section_id,
      s.code AS section_code,
      s.academic_year,
      c.class_id,
      c.name AS class_name,
      c.year_level,
      c.subject_id AS class_subject_id
    FROM sections s
    JOIN classes c ON c.class_id=s.class_id AND c.tenant_id=s.tenant_id
    WHERE s.tenant_id=$1 AND s.section_id=$2 AND s.teacher_user_id=$3 AND s.is_archived=false
    LIMIT 1
  `,
    [tenantId, sectionId, teacherUserId]
  );
  if (!r.rowCount) {
    const err = new Error("Class not found");
    err.statusCode = 404;
    throw err;
  }
  return r.rows[0];
}

async function ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId) {
  const r = await db.query(
    `
    SELECT u.*, s.section_id, s.teacher_user_id
    FROM units u
    JOIN sections s ON s.section_id=u.section_id AND s.tenant_id=u.tenant_id
    WHERE u.tenant_id=$1 AND u.unit_id=$2::uuid AND s.teacher_user_id=$3
    LIMIT 1
  `,
    [tenantId, unitId, teacherUserId]
  );
  if (!r.rowCount) {
    const err = new Error("Unit not found");
    err.statusCode = 404;
    throw err;
  }
  return r.rows[0];
}

/** ✅ Student access: must be actively enrolled in unit.section_id */
async function ensureStudentCanAccessUnit(db, tenantId, studentId, unitId) {
  const r = await db.query(
    `
    SELECT u.*, s.section_id
    FROM units u
    JOIN enrollments e
      ON e.tenant_id=u.tenant_id AND e.section_id=u.section_id
     AND e.student_id=$3::uuid AND e.status='ACTIVE'
    JOIN sections s
      ON s.tenant_id=u.tenant_id AND s.section_id=u.section_id
    WHERE u.tenant_id=$1::uuid AND u.unit_id=$2::uuid
    LIMIT 1
  `,
    [tenantId, unitId, studentId]
  );
  if (!r.rowCount) {
    const err = new Error("Unit not found");
    err.statusCode = 404;
    throw err;
  }
  return r.rows[0];
}

function safeJson(v, fallback) {
  if (v === undefined) return fallback;
  return v;
}

/* =========================================================
   Catalog validation (SUPERADMIN view)
   ========================================================= */
async function validateCatalogSelections(db, schoolTenantId, selections) {
  if (!Array.isArray(selections) || selections.length === 0)
    return { ok: true };

  const superTenantId = await getSuperAdminTenantId(db);
  const standardCodes = [];
  const pairStd = [];
  const pairStr = [];

  for (const sel of selections) {
    const sc = sel?.standard_code ? String(sel.standard_code).trim() : null;
    if (!sc) continue;
    standardCodes.push(sc);

    const strands = Array.isArray(sel?.strand_codes) ? sel.strand_codes : [];
    for (const raw of strands) {
      const stc = raw ? String(raw).trim() : null;
      if (!stc) continue;
      pairStd.push(sc);
      pairStr.push(stc);
    }
  }

  const uniqStd = [...new Set(standardCodes)];
  if (!uniqStd.length) return { ok: true };

  const foundStandards = await runAsTenant(
    db,
    superTenantId,
    schoolTenantId,
    async () =>
      db.query(
        `SELECT DISTINCT standard_code FROM v_admin_catalog_standards_strands WHERE standard_code=ANY($1::text[])`,
        [uniqStd]
      )
  );

  const set = new Set(foundStandards.rows.map((x) => x.standard_code));
  for (const sc of uniqStd) {
    if (!set.has(sc)) {
      const err = new Error(`Invalid standard_code: ${sc}`);
      err.statusCode = 400;
      throw err;
    }
  }

  if (pairStd.length) {
    const foundPairs = await runAsTenant(
      db,
      superTenantId,
      schoolTenantId,
      async () =>
        db.query(
          `
        WITH pairs AS (
          SELECT * FROM unnest($1::text[], $2::text[]) AS t(standard_code, strand_code)
        )
        SELECT DISTINCT p.standard_code, p.strand_code
        FROM pairs p
        JOIN v_admin_catalog_standards_strands v
          ON v.standard_code=p.standard_code AND v.strand_code=p.strand_code
      `,
          [pairStd, pairStr]
        )
    );

    const key = (a, b) => `${a}|||${b}`;
    const got = new Set(
      foundPairs.rows.map((r) => key(r.standard_code, r.strand_code))
    );
    for (let i = 0; i < pairStd.length; i++) {
      const k = key(pairStd[i], pairStr[i]);
      if (!got.has(k)) {
        const err = new Error(
          `Invalid strand_code: ${pairStr[i]} for standard_code: ${pairStd[i]}`
        );
        err.statusCode = 400;
        throw err;
      }
    }
  }

  return { ok: true };
}

/* =========================================================
   Paths (router mounted at /teacher)
   ========================================================= */
const PATHS = {
  listUnits: ["/classes/:sectionId/units"],
  oneUnit: ["/units/:unitId"],
  createUnit: ["/classes/:sectionId/units"],
  updateUnit: ["/units/:unitId"],
  unitPdf: ["/units/:unitId/pdf"], // ✅ teacher + student
  regenPdf: ["/units/:unitId/pdf/regenerate"], // ✅ teacher only

  // ✅ SHARE
  shareTargets: ["/classes/:sectionId/units/share/targets"],
  shareUnit: ["/units/:unitId/share"],
};

/* =========================================================
   Unit Plan PDF (S3 + react-pdf)
   ========================================================= */
const UNIT_PDF_BUCKET = process.env.AWS_AVATAR_BUCKET;
const UNIT_PDF_REGION = process.env.AWS_AVATAR_REGION || process.env.AWS_REGION;
const UNIT_PDF_DEBUG = String(process.env.UNIT_PDF_DEBUG || "") === "1";

const s3 = new S3Client({ region: UNIT_PDF_REGION });
let didLogAwsIdentity = false;
const maskArn = (arn) =>
  !arn ? arn : arn.slice(0, 18) + "..." + arn.slice(-12);

async function debugAwsIdentityOnce() {
  if (!UNIT_PDF_DEBUG || didLogAwsIdentity) return;
  didLogAwsIdentity = true;
  try {
    const sts = new STSClient({ region: UNIT_PDF_REGION });
    const ident = await sts.send(new GetCallerIdentityCommand({}));
    console.log("[UnitPDF][AWS] caller identity", {
      account: ident?.Account,
      userId: ident?.UserId,
      arn: maskArn(ident?.Arn),
      region: UNIT_PDF_REGION,
      bucket: UNIT_PDF_BUCKET,
    });
  } catch (e) {
    console.log("[UnitPDF][AWS] caller identity FAILED", {
      message: e?.message,
      name: e?.name,
      http: e?.$metadata?.httpStatusCode,
    });
  }
}

async function debugListPrefix(prefix) {
  if (!UNIT_PDF_DEBUG) return;
  try {
    const res = await s3.send(
      new ListObjectsV2Command({
        Bucket: UNIT_PDF_BUCKET,
        Prefix: prefix,
        MaxKeys: 10,
      })
    );
    console.log("[UnitPDF][S3] listObjectsV2", {
      bucket: UNIT_PDF_BUCKET,
      prefix,
      keyCount: res?.KeyCount,
      contents: (res?.Contents || []).map((o) => ({
        key: o.Key,
        size: o.Size,
        lastModified: o.LastModified,
      })),
    });
  } catch (e) {
    console.log("[UnitPDF][S3] listObjectsV2 FAILED", {
      bucket: UNIT_PDF_BUCKET,
      prefix,
      message: e?.message,
      name: e?.name,
      http: e?.$metadata?.httpStatusCode,
    });
  }
}

console.log("[UnitPDF] ENV", {
  UNIT_PDF_BUCKET: UNIT_PDF_BUCKET || "(missing)",
  UNIT_PDF_REGION: UNIT_PDF_REGION || "(missing)",
  node: process.version,
  hasAccessKey: !!process.env.AWS_ACCESS_KEY_ID,
  hasSecretKey: !!process.env.AWS_SECRET_ACCESS_KEY,
  UNIT_PDF_DEBUG,
});
debugAwsIdentityOnce().catch(() => {});

/* ✅ NOTE: react-pdf flex "gap" is unreliable => no gap used here */
const pdfStyles = StyleSheet.create({
  page: {
    paddingTop: 36,
    paddingBottom: 40,
    paddingHorizontal: 42,
    fontSize: 10.5,
    color: "#111827",
    fontFamily: "Helvetica",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    borderBottomStyle: "solid",
  },
  brand: { fontSize: 16, fontWeight: 700, color: "#111827" },
  subtitle: { fontSize: 9.5, color: "#6B7280", marginTop: 2 },
  metaRight: { textAlign: "right" },
  metaText: { fontSize: 9.5, color: "#374151" },
  title: { fontSize: 18, fontWeight: 700, marginTop: 10, marginBottom: 4 },
  small: {
    fontSize: 9.5,
    color: "#6B7280",
    marginBottom: 14,
    lineHeight: 1.25,
  },
  section: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
    borderTopStyle: "solid",
  },
  sectionHeader: {
    fontSize: 12.5,
    fontWeight: 700,
    marginBottom: 6,
    color: "#111827",
  },
  box: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderStyle: "solid",
    borderRadius: 6,
    padding: 10,
    backgroundColor: "#FFFFFF",
  },
  row: { flexDirection: "row", width: "100%" },
  colLeft: { width: "50%", paddingRight: 10, flexShrink: 1 },
  colRight: {
    width: "50%",
    paddingLeft: 10,
    borderLeftWidth: 1,
    borderLeftColor: "#F3F4F6",
    borderLeftStyle: "solid",
    flexShrink: 1,
  },
  label: { fontSize: 9, color: "#6B7280", marginBottom: 3 },
  value: { fontSize: 10.5, color: "#111827", lineHeight: 1.35 },
  bulletList: { marginTop: 2 },
  bulletRow: { flexDirection: "row", marginBottom: 3, width: "100%" },
  bulletDot: { width: 12, fontSize: 10.5, color: "#111827" },
  bulletText: {
    flexGrow: 1,
    flexShrink: 1,
    width: "100%",
    fontSize: 10.5,
    color: "#111827",
    lineHeight: 1.35,
  },
  footer: {
    position: "absolute",
    left: 42,
    right: 42,
    bottom: 18,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    borderTopStyle: "solid",
    paddingTop: 8,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  footerText: { fontSize: 9, color: "#6B7280" },
});

const asArray = (v) =>
  Array.isArray(v) ? v : v === null || v === undefined ? [] : [v];

function safeText(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "object") {
    const cands = [
      v.text,
      v.value,
      v.label,
      v.title,
      v.name,
      v.description,
      v.details,
      v.prompt,
      v.assessment,
      v.activity,
      v.experience,
      v.learning_experience,
    ]
      .map((x) => (x === null || x === undefined ? "" : String(x).trim()))
      .filter(Boolean);
    if (cands.length) return cands[0];
    try {
      const j = JSON.stringify(v);
      if (!j) return "";
      return j.length > 240 ? j.slice(0, 237) + "..." : j;
    } catch {
      return "";
    }
  }
  return String(v);
}

function prettyDate(d) {
  if (!d) return "";
  try {
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return String(d);
    return dt.toISOString().slice(0, 10);
  } catch {
    return String(d);
  }
}

function humanizeListItem(x) {
  if (x === null || x === undefined) return "";
  if (typeof x !== "object") return safeText(x).trim();
  if (Array.isArray(x))
    return x
      .map((t) => safeText(t).trim())
      .filter(Boolean)
      .join(" — ");
  const title = safeText(
    x.title || x.name || x.label || x.heading || x.topic
  ).trim();
  const text = safeText(
    x.text || x.value || x.description || x.details || x.prompt
  ).trim();
  const extra = [
    safeText(x.week),
    safeText(x.lesson),
    safeText(x.day),
    safeText(x.duration),
  ]
    .map((z) => String(z || "").trim())
    .filter(Boolean);
  if (title && text) return `${title} — ${text}`;
  if (title) return extra.length ? `${title} (${extra.join(", ")})` : title;
  if (text) return extra.length ? `${text} (${extra.join(", ")})` : text;
  return safeText(x).trim();
}

function BulletList({ items }) {
  const list = asArray(items)
    .flatMap((x) => (Array.isArray(x) ? x : [x]))
    .map(humanizeListItem)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (!list.length)
    return React.createElement(Text, { style: pdfStyles.value }, "—");
  return React.createElement(
    View,
    { style: pdfStyles.bulletList },
    ...list.map((t, i) =>
      React.createElement(
        View,
        { key: `b-${i}`, style: pdfStyles.bulletRow },
        React.createElement(Text, { style: pdfStyles.bulletDot }, "•"),
        React.createElement(Text, { style: pdfStyles.bulletText }, t)
      )
    )
  );
}

function KeyValue({ label, value }) {
  return React.createElement(
    View,
    null,
    React.createElement(Text, { style: pdfStyles.label }, label),
    React.createElement(
      Text,
      { style: pdfStyles.value },
      safeText(value) || "—"
    )
  );
}

function Section({ title, children }) {
  return React.createElement(
    View,
    { style: pdfStyles.section },
    React.createElement(Text, { style: pdfStyles.sectionHeader }, title),
    children
  );
}

function TwoCol({ left, right }) {
  return React.createElement(
    View,
    { style: pdfStyles.row },
    React.createElement(View, { style: pdfStyles.colLeft }, left),
    React.createElement(View, { style: pdfStyles.colRight }, right)
  );
}

async function getTenantSchoolName(db, tenantId) {
  try {
    const r = await db.query(
      `SELECT name FROM tenants WHERE tenant_id=$1::uuid LIMIT 1`,
      [tenantId]
    );
    return (r.rows?.[0]?.name || "").trim();
  } catch (e) {
    console.log("[UnitPDF] getTenantSchoolName failed", e?.message || e);
    return "";
  }
}

function UnitPlanPdfDocument({ brandName, schoolName, unit, standards }) {
  const generatedAt = new Date();
  const unitObjectives = Array.isArray(unit?.unit_objectives)
    ? unit.unit_objectives
    : safeJson(unit?.unit_objectives, []);
  const keyConcepts = Array.isArray(unit?.key_concepts)
    ? unit.key_concepts
    : safeJson(unit?.key_concepts, []);
  const relatedConcepts = Array.isArray(unit?.related_concepts)
    ? unit.related_concepts
    : safeJson(unit?.related_concepts, []);
  const inquiryQuestions = unit?.inquiry_questions || {
    factual: [],
    conceptual: [],
    debatable: [],
  };
  const learningExperiences = Array.isArray(unit?.learning_experiences)
    ? unit.learning_experiences
    : safeJson(unit?.learning_experiences, []);
  const resources = Array.isArray(unit?.resources)
    ? unit.resources
    : safeJson(unit?.resources, []);
  const plannedAssessments = Array.isArray(unit?.planned_assessments)
    ? unit.planned_assessments
    : safeJson(unit?.planned_assessments, []);
  const reflections = unit?.reflections || {
    before: "",
    during: "",
    after: "",
  };

  const byStd = new Map();
  for (const row of standards || []) {
    const sc = row?.standard_code || "UNKNOWN";
    if (!byStd.has(sc)) byStd.set(sc, { std: row, strands: [] });
    if (row?.strand_code) byStd.get(sc).strands.push(row);
  }
  const groups = Array.from(byStd.values());
  const spacer = { marginTop: 6 };

  return React.createElement(
    Document,
    null,
    React.createElement(
      Page,
      { size: "A4", style: pdfStyles.page },
      React.createElement(
        View,
        { style: pdfStyles.headerRow },
        React.createElement(
          View,
          null,
          React.createElement(
            Text,
            { style: pdfStyles.brand },
            brandName || "SkoolHarbor"
          ),
          React.createElement(
            Text,
            { style: pdfStyles.subtitle },
            "Unit Plan Report"
          )
        ),
        React.createElement(
          View,
          { style: pdfStyles.metaRight },
          React.createElement(
            Text,
            { style: pdfStyles.metaText },
            `Generated: ${generatedAt
              .toISOString()
              .slice(0, 19)
              .replace("T", " ")}`
          ),
          React.createElement(
            Text,
            { style: pdfStyles.metaText },
            `School: ${safeText(schoolName) || "—"}`
          ),
          React.createElement(
            Text,
            { style: pdfStyles.metaText },
            `Unit ID: ${safeText(unit?.unit_id)}`
          ),
          React.createElement(
            Text,
            { style: pdfStyles.metaText },
            `Academic Year: ${safeText(unit?.academic_year) || "—"}`
          )
        )
      ),
      React.createElement(
        Text,
        { style: pdfStyles.title },
        safeText(unit?.title) || "Untitled Unit"
      ),
      React.createElement(
        Text,
        { style: pdfStyles.small },
        `Term: ${safeText(unit?.term_number) || "—"}   •   Dates: ${
          prettyDate(unit?.start_date) || "—"
        } → ${prettyDate(unit?.end_date) || "—"}`
      ),
      React.createElement(
        View,
        { style: pdfStyles.box },
        React.createElement(Text, { style: pdfStyles.label }, "Overview"),
        React.createElement(
          Text,
          { style: pdfStyles.value },
          safeText(unit?.overview) || "—"
        )
      ),

      React.createElement(
        Section,
        { title: "Unit Concepts" },
        React.createElement(
          View,
          { style: pdfStyles.box },
          React.createElement(TwoCol, {
            left: React.createElement(
              View,
              null,
              React.createElement(
                Text,
                { style: pdfStyles.label },
                "Key Concepts"
              ),
              React.createElement(BulletList, { items: keyConcepts })
            ),
            right: React.createElement(
              View,
              null,
              React.createElement(
                Text,
                { style: pdfStyles.label },
                "Related Concepts"
              ),
              React.createElement(BulletList, { items: relatedConcepts })
            ),
          })
        )
      ),

      React.createElement(
        Section,
        { title: "Context & Inquiry" },
        React.createElement(
          View,
          { style: pdfStyles.box },
          React.createElement(TwoCol, {
            left: React.createElement(KeyValue, {
              label: "Global Context",
              value: unit?.global_context,
            }),
            right: React.createElement(KeyValue, {
              label: "Statement of Inquiry",
              value: unit?.statement_of_inquiry,
            }),
          })
        )
      ),

      React.createElement(
        Section,
        { title: "Inquiry Questions" },
        React.createElement(
          View,
          { style: pdfStyles.box },
          React.createElement(TwoCol, {
            left: React.createElement(
              View,
              null,
              React.createElement(Text, { style: pdfStyles.label }, "Factual"),
              React.createElement(BulletList, {
                items: asArray(inquiryQuestions?.factual),
              })
            ),
            right: React.createElement(
              View,
              null,
              React.createElement(
                Text,
                { style: pdfStyles.label },
                "Conceptual"
              ),
              React.createElement(BulletList, {
                items: asArray(inquiryQuestions?.conceptual),
              }),
              React.createElement(View, { style: { marginTop: 8 } }),
              React.createElement(
                Text,
                { style: pdfStyles.label },
                "Debatable"
              ),
              React.createElement(BulletList, {
                items: asArray(inquiryQuestions?.debatable),
              })
            ),
          })
        )
      ),

      React.createElement(
        Section,
        { title: "Unit Objectives" },
        React.createElement(
          View,
          { style: pdfStyles.box },
          React.createElement(BulletList, { items: unitObjectives })
        )
      ),

      React.createElement(
        Section,
        { title: "Learning Experiences" },
        React.createElement(
          View,
          { style: pdfStyles.box },
          React.createElement(BulletList, { items: learningExperiences })
        )
      ),

      React.createElement(
        Section,
        { title: "Resources & Differentiation" },
        React.createElement(
          View,
          { style: pdfStyles.box },
          React.createElement(TwoCol, {
            left: React.createElement(
              View,
              null,
              React.createElement(
                Text,
                { style: pdfStyles.label },
                "Resources"
              ),
              React.createElement(BulletList, { items: resources })
            ),
            right: React.createElement(
              View,
              null,
              React.createElement(
                Text,
                { style: pdfStyles.label },
                "Differentiation"
              ),
              React.createElement(
                Text,
                { style: pdfStyles.value },
                safeText(unit?.differentiation) || "—"
              )
            ),
          })
        )
      ),

      React.createElement(
        Section,
        { title: "Planned Assessments" },
        React.createElement(
          View,
          { style: pdfStyles.box },
          React.createElement(BulletList, { items: plannedAssessments })
        )
      ),

      React.createElement(
        Section,
        { title: "Standards & Strands" },
        React.createElement(
          View,
          { style: pdfStyles.box },
          !groups.length
            ? React.createElement(Text, { style: pdfStyles.value }, "—")
            : React.createElement(
                View,
                null,
                ...groups.map((g, idx) => {
                  const std = g.std || {};
                  const strands = g.strands || [];
                  const header = `${safeText(std.standard_code)} — ${
                    safeText(std.standard_title) || ""
                  }`.trim();
                  return React.createElement(
                    View,
                    { key: `std-${idx}`, style: { marginBottom: 10 } },
                    React.createElement(
                      Text,
                      { style: { fontSize: 10.8, fontWeight: 700 } },
                      header
                    ),
                    React.createElement(
                      Text,
                      {
                        style: {
                          fontSize: 9.5,
                          color: "#374151",
                          marginTop: 2,
                          lineHeight: 1.25,
                        },
                      },
                      safeText(std.standard_description) || ""
                    ),
                    !strands.length
                      ? null
                      : React.createElement(
                          View,
                          { style: { marginTop: 6 } },
                          ...strands.map((s, j) =>
                            React.createElement(
                              View,
                              {
                                key: `str-${idx}-${j}`,
                                style: pdfStyles.bulletRow,
                              },
                              React.createElement(
                                Text,
                                { style: pdfStyles.bulletDot },
                                "•"
                              ),
                              React.createElement(
                                Text,
                                { style: pdfStyles.bulletText },
                                `${safeText(s.strand_code)} — ${
                                  safeText(s.strand_title) || ""
                                }`.trim()
                              )
                            )
                          )
                        )
                  );
                })
              )
        )
      ),

      React.createElement(
        Section,
        { title: "Reflections" },
        React.createElement(
          View,
          { style: pdfStyles.box },
          React.createElement(Text, { style: pdfStyles.label }, "Before"),
          React.createElement(
            Text,
            { style: pdfStyles.value },
            safeText(reflections?.before) || "—"
          ),
          React.createElement(View, { style: spacer }),
          React.createElement(Text, { style: pdfStyles.label }, "During"),
          React.createElement(
            Text,
            { style: pdfStyles.value },
            safeText(reflections?.during) || "—"
          ),
          React.createElement(View, { style: spacer }),
          React.createElement(Text, { style: pdfStyles.label }, "After"),
          React.createElement(
            Text,
            { style: pdfStyles.value },
            safeText(reflections?.after) || "—"
          )
        )
      ),

      React.createElement(
        View,
        { style: pdfStyles.footer },
        React.createElement(
          Text,
          { style: pdfStyles.footerText },
          "SkoolHarbor • Unit Plan Report"
        ),
        React.createElement(
          Text,
          { style: pdfStyles.footerText },
          `© ${new Date().getFullYear()} SkoolHarbor`
        )
      )
    )
  );
}

const unitPdfKeyLatest = ({ tenantId, unitId }) =>
  `unit-plans/${tenantId}/${unitId}/latest.pdf`;

async function getUnitDocRow(db, tenantId, unitId) {
  const r = await db.query(
    `
    SELECT tenant_id, unit_id, s3_key, version, byte_size, etag, updated_at
    FROM unit_plan_documents
    WHERE tenant_id=$1::uuid AND unit_id=$2::uuid
    LIMIT 1
  `,
    [tenantId, unitId]
  );
  return r.rowCount ? r.rows[0] : null;
}

async function upsertUnitDocRow(db, tenantId, unitId, s3Key, byteSize, etag) {
  const r = await db.query(
    `
    INSERT INTO unit_plan_documents (tenant_id, unit_id, s3_key, version, byte_size, etag, updated_at)
    VALUES ($1::uuid,$2::uuid,$3::text,1,$4::int,$5::text,now())
    ON CONFLICT (tenant_id, unit_id)
    DO UPDATE SET
      s3_key=EXCLUDED.s3_key,
      version=unit_plan_documents.version+1,
      byte_size=EXCLUDED.byte_size,
      etag=EXCLUDED.etag,
      updated_at=now()
    RETURNING version
  `,
    [tenantId, unitId, s3Key, byteSize || null, etag || null]
  );
  return r.rows?.[0]?.version || 1;
}

const isNodeReadableStream = (x) =>
  x && typeof x.pipe === "function" && typeof x.on === "function";
async function streamToBuffer(stream) {
  return await new Promise((resolve, reject) => {
    const chunks = [];
    stream.on("data", (c) =>
      chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
    );
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
}

/* =========================================================
   S3 signing helpers for submissions (same env pattern as student.js)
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

let _s3Teacher = null;
function getS3Teacher() {
  if (_s3Teacher) return _s3Teacher;
  _s3Teacher = new S3Client({ region: getSubmissionRegion() });
  console.log("[teacher/submissions] S3 client init", {
    region: getSubmissionRegion(),
    bucket: getSubmissionBucket() || "(missing)",
  });
  return _s3Teacher;
}

async function signSubmissionUrl({
  bucket,
  key,
  fileName,
  contentType,
  disposition,
}) {
  const s3c = getS3Teacher();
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
    { expiresIn: 60 * 10 }
  );
}

/* =========================================================
   Range helpers (IMPORTANT for pdf.js range fetch)
   - supports: Range, HEAD, correct headers, no compression
   ========================================================= */
function parseRange(rangeHeader, totalLength) {
  if (!rangeHeader || !/^bytes=/i.test(rangeHeader)) return null;
  if (!Number.isFinite(totalLength) || totalLength <= 0) return null;

  const raw = String(rangeHeader)
    .replace(/bytes=/i, "")
    .trim();
  const [aRaw, bRaw] = raw.split("-");
  const a = aRaw === "" ? NaN : Number(aRaw);
  const b = bRaw === "" ? NaN : Number(bRaw);

  let start = a,
    end = b;

  // bytes=-500  (last 500 bytes)
  if (!Number.isFinite(start) && Number.isFinite(end)) {
    const size = Math.max(0, end);
    start = Math.max(0, totalLength - size);
    end = totalLength - 1;
    return { start, end };
  }

  // bytes=500-   (from 500 to end)
  if (Number.isFinite(start) && !Number.isFinite(end)) {
    if (start < 0 || start >= totalLength) return null;
    end = totalLength - 1;
    return { start, end };
  }

  // bytes=500-999
  if (Number.isFinite(start) && Number.isFinite(end)) {
    if (start < 0 || start >= totalLength) return null;
    if (end >= totalLength) end = totalLength - 1;
    if (end < start) return null;
    return { start, end };
  }

  return null;
}

async function streamS3ObjectToResRangeCapable({
  req,
  s3Client,
  bucket,
  key,
  res,
  contentType,
  fileName,
  download,
  rangeHeader,
}) {
  const head = await s3Client.send(
    new HeadObjectCommand({ Bucket: bucket, Key: key })
  );
  const total = Number(head?.ContentLength || 0);

  const ct = contentType || head?.ContentType || "application/octet-stream";
  const safeName = fileName ? sanitizeFilename(fileName) : null;

  // ✅ critical headers for pdf.js + browsers
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", ct);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Encoding", "identity"); // ✅ prevents gzip/br compression breaking Range

  if (head?.ETag) res.setHeader("ETag", head.ETag);
  if (head?.LastModified)
    res.setHeader("Last-Modified", new Date(head.LastModified).toUTCString());

  if (safeName)
    res.setHeader(
      "Content-Disposition",
      `${download ? "attachment" : "inline"}; filename="${safeName}"`
    );

  const r = parseRange(rangeHeader, total);
  const getParams = { Bucket: bucket, Key: key };
  if (r) getParams.Range = `bytes=${r.start}-${r.end}`;

  // ✅ HEAD requests: send headers only (pdf.js and browsers may probe)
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
  if (!body) {
    const err = new Error("S3 object body missing");
    err.statusCode = 500;
    throw err;
  }

  if (r) {
    const chunkLen = r.end - r.start + 1;
    res.status(206);
    res.setHeader("Content-Range", `bytes ${r.start}-${r.end}/${total}`);
    res.setHeader("Content-Length", String(chunkLen));
  } else {
    res.status(200);
    if (total) res.setHeader("Content-Length", String(total));
  }

  if (typeof body.pipe === "function") {
    body.on("error", (e) => {
      console.error("[S3 proxy] stream error", e?.message || e);
      try {
        if (!res.headersSent) res.status(500);
        res.end();
      } catch (_) {}
    });
    return body.pipe(res);
  }

  const buf = Buffer.isBuffer(body)
    ? body
    : body instanceof Uint8Array
    ? Buffer.from(body)
    : await streamToBuffer(body);
  return res.send(buf);
}

/* =========================================================
   PDF render
   ========================================================= */
async function renderUnitPdfBuffer({ unit, standards, schoolName }) {
  const docEl = React.createElement(UnitPlanPdfDocument, {
    brandName: "SkoolHarbor",
    schoolName,
    unit,
    standards,
  });
  const instance = pdf(docEl);

  if (typeof instance?.toBuffer === "function") {
    const out = await instance.toBuffer();
    if (Buffer.isBuffer(out)) return out;
    if (out instanceof Uint8Array) return Buffer.from(out);
    if (out instanceof ArrayBuffer) return Buffer.from(new Uint8Array(out));
    if (isNodeReadableStream(out)) return await streamToBuffer(out);
    if (out && typeof out.pipe === "function") {
      const pass = new PassThrough();
      out.pipe(pass);
      return await streamToBuffer(pass);
    }
  }

  if (typeof instance?.toStream === "function") {
    const stream = await instance.toStream();
    return await streamToBuffer(stream);
  }

  const err = new Error(
    "PDF render failed: renderer did not provide a Buffer/Stream. Check @react-pdf/renderer version."
  );
  err.statusCode = 500;
  throw err;
}

async function presignPdfUrl(s3Key) {
  const cmd = new GetObjectCommand({
    Bucket: UNIT_PDF_BUCKET,
    Key: s3Key,
    ResponseContentType: "application/pdf",
    ResponseContentDisposition: `inline; filename="unit-plan.pdf"`,
  });
  return await getSignedUrl(s3, cmd, { expiresIn: 60 * 5 });
}

/** ✅ Teacher enrichment: unit + mapped standards/strands via SUPERADMIN view */
async function loadUnitWithStandardsEnriched(
  db,
  tenantId,
  teacherUserId,
  unitId
) {
  const unit = await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId);
  const superTenantId = await getSuperAdminTenantId(db);

  const us = await db.query(
    `
    SELECT id, standard_code, strand_code
    FROM unit_standards
    WHERE tenant_id=$1 AND unit_id=$2::uuid
    ORDER BY standard_code ASC, strand_code ASC
  `,
    [tenantId, unitId]
  );

  const standardCodes = [
    ...new Set(us.rows.map((r) => r.standard_code).filter(Boolean)),
  ];
  const strandCodes = [
    ...new Set(us.rows.map((r) => r.strand_code).filter(Boolean)),
  ];

  let catalogStandards = [];
  let catalogStrands = [];

  if (standardCodes.length) {
    const stdRes = await runAsTenant(db, superTenantId, tenantId, async () =>
      db.query(
        `
        SELECT DISTINCT ON (standard_code)
          standard_code, standard_title, standard_description,
          curriculum_name, curriculum_version, subject_code, subject_name
        FROM v_admin_catalog_standards_strands
        WHERE standard_code = ANY($1::text[])
        ORDER BY standard_code, curriculum_version DESC NULLS LAST
      `,
        [standardCodes]
      )
    );
    catalogStandards = stdRes.rows;

    if (strandCodes.length) {
      const strRes = await runAsTenant(db, superTenantId, tenantId, async () =>
        db.query(
          `
          SELECT DISTINCT standard_code, strand_code, strand_title, strand_description
          FROM v_admin_catalog_standards_strands
          WHERE standard_code=ANY($1::text[]) AND strand_code=ANY($2::text[])
        `,
          [standardCodes, strandCodes]
        )
      );
      catalogStrands = strRes.rows;
    }
  }

  const stdMap = new Map(catalogStandards.map((s) => [s.standard_code, s]));
  const strMap = new Map(
    catalogStrands.map((s) => [`${s.standard_code}|||${s.strand_code}`, s])
  );

  const standards = us.rows.map((row) => {
    const std = stdMap.get(row.standard_code) || {};
    const str = row.strand_code
      ? strMap.get(`${row.standard_code}|||${row.strand_code}`) || {}
      : {};
    return {
      id: row.id,
      standard_code: row.standard_code,
      strand_code: row.strand_code,
      curriculum_name: std.curriculum_name || null,
      curriculum_version: std.curriculum_version || null,
      subject_code: std.subject_code || null,
      subject_name: std.subject_name || null,
      standard_title: std.standard_title || null,
      standard_description: std.standard_description || null,
      strand_title: str.strand_title || null,
      strand_description: str.strand_description || null,
    };
  });

  return { unit, standards };
}

/** ✅ Student enrichment for PDF: read unit_standards + SUPERADMIN view (no teacher ownership) */
async function loadUnitWithStandardsEnrichedForStudent(
  db,
  tenantId,
  studentId,
  unitId
) {
  const unit = await ensureStudentCanAccessUnit(
    db,
    tenantId,
    studentId,
    unitId
  );
  const superTenantId = await getSuperAdminTenantId(db);

  const us = await db.query(
    `
    SELECT id, standard_code, strand_code
    FROM unit_standards
    WHERE tenant_id=$1 AND unit_id=$2::uuid
    ORDER BY standard_code ASC, strand_code ASC
  `,
    [tenantId, unitId]
  );

  const standardCodes = [
    ...new Set(us.rows.map((r) => r.standard_code).filter(Boolean)),
  ];
  const strandCodes = [
    ...new Set(us.rows.map((r) => r.strand_code).filter(Boolean)),
  ];

  let catalogStandards = [];
  let catalogStrands = [];

  if (standardCodes.length) {
    const stdRes = await runAsTenant(db, superTenantId, tenantId, async () =>
      db.query(
        `
        SELECT DISTINCT ON (standard_code)
          standard_code, standard_title, standard_description,
          curriculum_name, curriculum_version, subject_code, subject_name
        FROM v_admin_catalog_standards_strands
        WHERE standard_code = ANY($1::text[])
        ORDER BY standard_code, curriculum_version DESC NULLS LAST
      `,
        [standardCodes]
      )
    );
    catalogStandards = stdRes.rows;

    if (strandCodes.length) {
      const strRes = await runAsTenant(db, superTenantId, tenantId, async () =>
        db.query(
          `
          SELECT DISTINCT standard_code, strand_code, strand_title, strand_description
          FROM v_admin_catalog_standards_strands
          WHERE standard_code=ANY($1::text[]) AND strand_code=ANY($2::text[])
        `,
          [standardCodes, strandCodes]
        )
      );
      catalogStrands = strRes.rows;
    }
  }

  const stdMap = new Map(catalogStandards.map((s) => [s.standard_code, s]));
  const strMap = new Map(
    catalogStrands.map((s) => [`${s.standard_code}|||${s.strand_code}`, s])
  );

  const standards = us.rows.map((row) => {
    const std = stdMap.get(row.standard_code) || {};
    const str = row.strand_code
      ? strMap.get(`${row.standard_code}|||${row.strand_code}`) || {}
      : {};
    return {
      id: row.id,
      standard_code: row.standard_code,
      strand_code: row.strand_code,
      curriculum_name: std.curriculum_name || null,
      curriculum_version: std.curriculum_version || null,
      subject_code: std.subject_code || null,
      subject_name: std.subject_name || null,
      standard_title: std.standard_title || null,
      standard_description: std.standard_description || null,
      strand_title: str.strand_title || null,
      strand_description: str.strand_description || null,
    };
  });

  return { unit, standards };
}

async function ensureLatestPdfAndPresignTeacher({
  db,
  tenantId,
  teacherUserId,
  unitId,
  force,
}) {
  if (!UNIT_PDF_BUCKET) {
    const err = new Error("Missing AWS_AVATAR_BUCKET in env");
    err.statusCode = 500;
    throw err;
  }
  if (!UNIT_PDF_REGION) {
    const err = new Error("Missing AWS_AVATAR_REGION (or AWS_REGION) in env");
    err.statusCode = 500;
    throw err;
  }

  await debugAwsIdentityOnce();

  const { unit, standards } = await loadUnitWithStandardsEnriched(
    db,
    tenantId,
    teacherUserId,
    unitId
  );
  const schoolName = await getTenantSchoolName(db, tenantId);

  const existing = await getUnitDocRow(db, tenantId, unitId);
  const stableKey = existing?.s3_key || unitPdfKeyLatest({ tenantId, unitId });

  const s3ObjectExists = async () => {
    try {
      await s3.send(
        new HeadObjectCommand({ Bucket: UNIT_PDF_BUCKET, Key: stableKey })
      );
      return true;
    } catch {
      return false;
    }
  };

  const mustGenerate = force ? true : !(await s3ObjectExists());

  if (mustGenerate) {
    const buffer = await renderUnitPdfBuffer({ unit, standards, schoolName });
    const putRes = await s3.send(
      new PutObjectCommand({
        Bucket: UNIT_PDF_BUCKET,
        Key: stableKey,
        Body: buffer,
        ContentType: "application/pdf",
        ContentLength: buffer.length,
        CacheControl: "no-store",
      })
    );
    if (UNIT_PDF_DEBUG)
      await debugListPrefix(`unit-plans/${tenantId}/${unitId}/`);
    const version = await upsertUnitDocRow(
      db,
      tenantId,
      unitId,
      stableKey,
      buffer.length,
      putRes?.ETag
    );
    const url = await presignPdfUrl(stableKey);
    return { ok: true, url, s3_key: stableKey, version, regenerated: true };
  }

  const url = await presignPdfUrl(stableKey);
  return {
    ok: true,
    url,
    s3_key: stableKey,
    version: existing?.version || 1,
    regenerated: false,
  };
}

async function ensureLatestPdfAndPresignStudent({
  db,
  tenantId,
  studentId,
  unitId,
  force,
}) {
  if (!UNIT_PDF_BUCKET) {
    const err = new Error("Missing AWS_AVATAR_BUCKET in env");
    err.statusCode = 500;
    throw err;
  }
  if (!UNIT_PDF_REGION) {
    const err = new Error("Missing AWS_AVATAR_REGION (or AWS_REGION) in env");
    err.statusCode = 500;
    throw err;
  }

  await debugAwsIdentityOnce();

  const { unit, standards } = await loadUnitWithStandardsEnrichedForStudent(
    db,
    tenantId,
    studentId,
    unitId
  );
  const schoolName = await getTenantSchoolName(db, tenantId);

  const existing = await getUnitDocRow(db, tenantId, unitId);
  const stableKey = existing?.s3_key || unitPdfKeyLatest({ tenantId, unitId });

  const s3ObjectExists = async () => {
    try {
      await s3.send(
        new HeadObjectCommand({ Bucket: UNIT_PDF_BUCKET, Key: stableKey })
      );
      return true;
    } catch {
      return false;
    }
  };

  const mustGenerate = force ? true : !(await s3ObjectExists());

  // ✅ Students never force-regenerate; but if missing, generate once (same stableKey)
  if (mustGenerate) {
    const buffer = await renderUnitPdfBuffer({ unit, standards, schoolName });
    const putRes = await s3.send(
      new PutObjectCommand({
        Bucket: UNIT_PDF_BUCKET,
        Key: stableKey,
        Body: buffer,
        ContentType: "application/pdf",
        ContentLength: buffer.length,
        CacheControl: "no-store",
      })
    );
    if (UNIT_PDF_DEBUG)
      await debugListPrefix(`unit-plans/${tenantId}/${unitId}/`);
    const version = await upsertUnitDocRow(
      db,
      tenantId,
      unitId,
      stableKey,
      buffer.length,
      putRes?.ETag
    );
    const url = await presignPdfUrl(stableKey);
    return { ok: true, url, s3_key: stableKey, version, regenerated: true };
  }

  const url = await presignPdfUrl(stableKey);
  return {
    ok: true,
    url,
    s3_key: stableKey,
    version: existing?.version || 1,
    regenerated: false,
  };
}

/* =========================================================
   UNIT ROUTES
   ========================================================= */
router.get(PATHS.listUnits, requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  try {
    const payload = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);
      await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId);

      const r = await db.query(
        `
        SELECT unit_id, section_id, title, academic_year, term_number, start_date, end_date, updated_at, created_at
        FROM units
        WHERE tenant_id=$1 AND section_id=$2::uuid
        ORDER BY COALESCE(updated_at, created_at) DESC NULLS LAST
      `,
        [tenantId, sectionId]
      );

      return { units: r.rows };
    });
    return res.json(payload);
  } catch (err) {
    console.error("❌ GET teacher/classes/:sectionId/units:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to load units" });
  }
});

router.get(
  PATHS.oneUnit,
  (req, res, next) => {
    const role = String(req.authUser?.role || "").toUpperCase();
    return role === "STUDENT"
      ? requireStudent(req, res, next)
      : requireTeacher(req, res, next);
  },
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const role = String(req.authUser?.role || "").toUpperCase();
    const { unitId } = req.params;

    try {
      const payload = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        if (role !== "STUDENT") {
          const teacherUserId = getCurrentUserId(req);
          const { unit, standards } = await loadUnitWithStandardsEnriched(
            db,
            tenantId,
            teacherUserId,
            unitId
          );
          return { unit, standards };
        }

        const studentId = req.authUser?.student_id;
        if (!studentId) {
          const err = new Error("Missing tenant_id/student_id");
          err.statusCode = 400;
          throw err;
        }

        const { unit, standards } =
          await loadUnitWithStandardsEnrichedForStudent(
            db,
            tenantId,
            studentId,
            unitId
          );
        return { unit, standards };
      });

      return res.json(payload);
    } catch (err) {
      console.error("❌ GET teacher/units/:unitId (teacher|student):", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to load unit plan" });
    }
  }
);

/* =========================================================
   SHARE HELPERS
   ========================================================= */

function httpError(status, message) {
  const err = new Error(message);
  err.statusCode = status; // align with rest of file
  return err;
}

function normalizeUuidOrThrow(v, label = "id") {
  const s = String(v || "").trim();
  const ok =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      s
    );
  if (!ok) throw httpError(400, `Invalid UUID for ${label}.`);
  return s;
}

/**
 * Ensure teacher owns section AND return its subject_id (classes.subject_id).
 * NOTE: your ensureTeacherOwnsSection already returns class_subject_id (alias).
 */
async function ensureTeacherOwnsSectionWithSubject(
  db,
  tenantId,
  teacherUserId,
  sectionId
) {
  const row = await ensureTeacherOwnsSection(
    db,
    tenantId,
    teacherUserId,
    sectionId
  );
  return {
    ...row,
    class_subject_id: row.class_subject_id || null,
  };
}

// =========================================================
// SHARE: list targets teacher can share unit into (same subject_id)
// - Adds VERY LOUD debug logs: SQL + params + row samples
// - Leaves logic exactly the same
// =========================================================

function dbgSql(label, sql, params) {
  console.log(`\n🧾 [SQL:${label}]`);
  console.log(String(sql || "").trim());
  if (Array.isArray(params)) console.log(`[SQL:${label}] params:`, params);
}

function dbgRows(label, rows, max = 10) {
  const n = Array.isArray(rows) ? rows.length : 0;
  console.log(`📦 [SQL:${label}] rows=${n}`);
  if (n) console.log(`[SQL:${label}] sample:`, rows.slice(0, max));
}

/**
 * ✅ listShareTargetsForSection
 * - sourceSectionId: section we are sharing FROM
 * - returns: { source, targets }
 */
async function listShareTargetsForSection(
  db,
  tenantId,
  teacherUserId,
  sourceSectionId
) {
  console.log("🔎 [listShareTargetsForSection] input", {
    tenantId,
    teacherUserId,
    sourceSectionId,
  });

  // IMPORTANT: this function must exist in your file (you already have it)
  // It should:
  // 1) ensure the teacher owns the section (tenant + teacher_user_id)
  // 2) return section info including class_subject_id
  const src = await ensureTeacherOwnsSectionWithSubject(
    db,
    tenantId,
    teacherUserId,
    sourceSectionId
  );

  console.log("✅ [listShareTargetsForSection] source resolved", {
    source_section_id: src?.section_id || null,
    source_class_id: src?.class_id || null,
    source_class_subject_id:
      src?.class_subject_id ?? src?.subject_id ?? src?.class_subjectId ?? null,
    source_teacher_user_id: src?.teacher_user_id ?? null,
    source_is_archived: src?.is_archived ?? null,
  });

  if (!src.class_subject_id) {
    console.log("⚠️ [listShareTargetsForSection] source missing class_subject_id", {
      src,
    });
    throw httpError(
      400,
      "Source class has no subject_id. Cannot share by subject area."
    );
  }

  const sql = `
    SELECT
      s.section_id,
      s.code AS section_code,
      s.academic_year,
      c.class_id,
      c.name AS class_name,
      c.year_level,
      c.subject_id AS class_subject_id
    FROM sections s
    JOIN classes c
      ON c.tenant_id=s.tenant_id
     AND c.class_id=s.class_id
    WHERE s.tenant_id=$1::uuid
      AND s.teacher_user_id=$2::uuid
      AND s.is_archived=false
      AND c.subject_id = $3::uuid
    ORDER BY s.academic_year DESC NULLS LAST, c.year_level ASC NULLS LAST, c.name ASC NULLS LAST, s.code ASC NULLS LAST
  `;

  const params = [tenantId, teacherUserId, src.class_subject_id];
  dbgSql("share_targets", sql, params);

  const r = await db.query(sql, params);

  dbgRows("share_targets", r?.rows || []);

  // exclude self from list (UI can still do it, but we also protect)
  const targets = (r.rows || []).filter(
    (x) => String(x.section_id) !== String(sourceSectionId)
  );

  console.log("✅ [listShareTargetsForSection] targets after excluding self", {
    total_from_sql: Array.isArray(r?.rows) ? r.rows.length : 0,
    total_targets: targets.length,
    excluded_self: String(sourceSectionId),
    targets_sample: targets.slice(0, 10),
  });

  return { source: src, targets };
}

async function cloneUnitStandards(db, tenantId, fromUnitId, toUnitId) {
  await db.query(
    `
    INSERT INTO unit_standards (tenant_id, unit_id, standard_code, strand_code)
    SELECT tenant_id, $3::uuid AS unit_id, standard_code, strand_code
    FROM unit_standards
    WHERE tenant_id=$1::uuid AND unit_id=$2::uuid
    ON CONFLICT DO NOTHING
  `,
    [tenantId, fromUnitId, toUnitId]
  );
}

async function cloneUnitTasks(
  db,
  tenantId,
  fromUnitId,
  fromSectionId,
  toUnitId,
  toSectionId
) {
  // IMPORTANT: omit task_id so DB default generates it
  await db.query(
    `
    INSERT INTO tasks (
      tenant_id, unit_id, section_id,
      standard_id, strand_id,
      title, description, type, due_at, weight, rubric_json, allow_dropbox_submission,
      created_at
    )
    SELECT
      t.tenant_id,
      $4::uuid AS unit_id,
      $5::uuid AS section_id,
      t.standard_id,
      t.strand_id,
      t.title,
      t.description,
      t.type,
      t.due_at,
      t.weight,
      t.rubric_json,
      t.allow_dropbox_submission,
      now() AS created_at
    FROM tasks t
    WHERE t.tenant_id=$1::uuid AND t.unit_id=$2::uuid AND t.section_id=$3::uuid
  `,
    [tenantId, fromUnitId, fromSectionId, toUnitId, toSectionId]
  );
}

async function cloneUnitRow(db, tenantId, fromUnitId, toSectionId) {
  // IMPORTANT: omit unit_id so DB default generates it
  const ins = await db.query(
    `
    INSERT INTO units (
      tenant_id, section_id,
      title, academic_year, term_number, start_date, end_date,
      overview, unit_objectives, key_concepts, related_concepts,
      global_context, statement_of_inquiry, inquiry_questions,
      learning_experiences, resources, differentiation, planned_assessments, reflections,
      created_at, updated_at
    )
    SELECT
      u.tenant_id,
      $3::uuid AS section_id,
      u.title,
      u.academic_year,
      u.term_number,
      u.start_date,
      u.end_date,
      u.overview,
      u.unit_objectives,
      u.key_concepts,
      u.related_concepts,
      u.global_context,
      u.statement_of_inquiry,
      u.inquiry_questions,
      u.learning_experiences,
      u.resources,
      u.differentiation,
      u.planned_assessments,
      u.reflections,
      now() AS created_at,
      now() AS updated_at
    FROM units u
    WHERE u.tenant_id=$1::uuid AND u.unit_id=$2::uuid
    RETURNING unit_id
  `,
    [tenantId, fromUnitId, toSectionId]
  );

  if (!ins.rowCount) throw httpError(404, "Source unit not found.");
  return ins.rows[0].unit_id;
}

async function shareUnitToSections(
  db,
  tenantId,
  teacherUserId,
  fromUnitId,
  targetSectionIdsRaw = []
) {
  const fromUnit = await ensureTeacherOwnsUnit(
    db,
    tenantId,
    teacherUserId,
    fromUnitId
  );

  const sourceSection = await ensureTeacherOwnsSectionWithSubject(
    db,
    tenantId,
    teacherUserId,
    fromUnit.section_id
  );

  if (!sourceSection.class_subject_id) {
    throw httpError(
      400,
      "Source class has no subject_id. Cannot share by subject area."
    );
  }

  const targetSectionIds = Array.isArray(targetSectionIdsRaw)
    ? targetSectionIdsRaw.map((x) => normalizeUuidOrThrow(x, "targetSectionId"))
    : [];

  const uniqueTargets = [...new Set(targetSectionIds)].filter(
    (sid) => String(sid) !== String(fromUnit.section_id)
  );

  if (!uniqueTargets.length) {
    return { ok: true, source_unit_id: fromUnitId, shared: [] };
  }

  // Validate all target sections are owned by teacher AND same subject_id
  const targets = [];
  for (const sid of uniqueTargets) {
    const t = await ensureTeacherOwnsSectionWithSubject(
      db,
      tenantId,
      teacherUserId,
      sid
    );
    if (String(t.class_subject_id) !== String(sourceSection.class_subject_id)) {
      throw httpError(
        400,
        `Cannot share to section ${t.section_code || sid}: subject mismatch.`
      );
    }
    targets.push(t);
  }

  const shared = [];
  for (const t of targets) {
    // Clone unit row
    const newUnitId = await cloneUnitRow(
      db,
      tenantId,
      fromUnitId,
      t.section_id
    );

    // Clone unit standards
    await cloneUnitStandards(db, tenantId, fromUnitId, newUnitId);

    // Clone tasks tied to that unit
    await cloneUnitTasks(
      db,
      tenantId,
      fromUnitId,
      fromUnit.section_id,
      newUnitId,
      t.section_id
    );

    shared.push({
      to_section_id: t.section_id,
      to_section_code: t.section_code,
      to_class_name: t.class_name,
      new_unit_id: newUnitId,
    });
  }

  return { ok: true, source_unit_id: fromUnitId, shared };
}

/* =========================================================
   CREATE / UPDATE UNIT
   - supports optional share_to_section_ids (array of section UUIDs)
   ========================================================= */
router.post(PATHS.createUnit, requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  const body = req.body || {};
  const selections = body.selections || [];
  const shareTo = Array.isArray(body.share_to_section_ids)
    ? body.share_to_section_ids
    : [];

  try {
    const payload = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);
      await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId);
      await validateCatalogSelections(db, tenantId, selections);

      const insert = await db.query(
        `
        INSERT INTO units (
          tenant_id, section_id, title, academic_year, term_number, start_date, end_date,
          overview, unit_objectives, key_concepts, related_concepts, global_context, statement_of_inquiry,
          inquiry_questions, learning_experiences, resources, differentiation, planned_assessments, reflections
        )
        VALUES (
          $1::uuid,$2::uuid,$3::varchar,$4::text,$5::int,$6::date,$7::date,
          $8::text,$9::jsonb,$10::jsonb,$11::jsonb,$12::text,$13::text,
          $14::jsonb,$15::jsonb,$16::jsonb,$17::text,$18::jsonb,$19::jsonb
        )
        RETURNING unit_id
      `,
        [
          tenantId,
          sectionId,
          body.title || "Untitled unit",
          body.academic_year || null,
          body.term_number || null,
          body.start_date || null,
          body.end_date || null,
          body.overview || null,
          JSON.stringify(safeJson(body.unit_objectives, [])),
          JSON.stringify(safeJson(body.key_concepts, [])),
          JSON.stringify(safeJson(body.related_concepts, [])),
          body.global_context || null,
          body.statement_of_inquiry || null,
          JSON.stringify(
            safeJson(body.inquiry_questions, {
              factual: [],
              conceptual: [],
              debatable: [],
            })
          ),
          JSON.stringify(safeJson(body.learning_experiences, [])),
          JSON.stringify(safeJson(body.resources, [])),
          body.differentiation || null,
          JSON.stringify(safeJson(body.planned_assessments, [])),
          JSON.stringify(
            safeJson(body.reflections, { before: "", during: "", after: "" })
          ),
        ]
      );

      const unitId = insert.rows[0].unit_id;

      for (const sel of selections) {
        const standardCode = sel?.standard_code
          ? String(sel.standard_code).trim()
          : null;
        if (!standardCode) continue;
        const strandCodes = Array.isArray(sel?.strand_codes)
          ? sel.strand_codes
          : [];

        if (!strandCodes.length) {
          await db.query(
            `
            INSERT INTO unit_standards (tenant_id, unit_id, standard_code, strand_code)
            VALUES ($1::uuid,$2::uuid,$3::text,NULL)
            ON CONFLICT DO NOTHING
          `,
            [tenantId, unitId, standardCode]
          );
        } else {
          for (const raw of strandCodes) {
            const strandCode = raw ? String(raw).trim() : null;
            if (!strandCode) continue;
            await db.query(
              `
              INSERT INTO unit_standards (tenant_id, unit_id, standard_code, strand_code)
              VALUES ($1::uuid,$2::uuid,$3::text,$4::text)
              ON CONFLICT DO NOTHING
            `,
              [tenantId, unitId, standardCode, strandCode]
            );
          }
        }
      }

      // ✅ optional sharing right after create
      let shareResult = null;
      if (Array.isArray(shareTo) && shareTo.length) {
        shareResult = await shareUnitToSections(
          db,
          tenantId,
          teacherUserId,
          unitId,
          shareTo
        );
      }

      return { ok: true, unit_id: unitId, share: shareResult };
    });

    return res.json(payload);
  } catch (err) {
    console.error("❌ POST teacher/classes/:sectionId/units:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to create unit plan" });
  }
});

router.put(PATHS.updateUnit, requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  const body = req.body || {};
  const selections = body.selections || [];
  const shareTo = Array.isArray(body.share_to_section_ids)
    ? body.share_to_section_ids
    : [];

  try {
    const payload = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);
      await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId);
      await validateCatalogSelections(db, tenantId, selections);

      await db.query(
        `
        UPDATE units SET
          title=$3::varchar, academic_year=$4::text, term_number=$5::int, start_date=$6::date, end_date=$7::date,
          overview=$8::text, unit_objectives=$9::jsonb, key_concepts=$10::jsonb, related_concepts=$11::jsonb,
          global_context=$12::text, statement_of_inquiry=$13::text, inquiry_questions=$14::jsonb,
          learning_experiences=$15::jsonb, resources=$16::jsonb, differentiation=$17::text,
          planned_assessments=$18::jsonb, reflections=$19::jsonb, updated_at=NOW()
        WHERE tenant_id=$1 AND unit_id=$2::uuid
      `,
        [
          tenantId,
          unitId,
          body.title || "Untitled unit",
          body.academic_year || null,
          body.term_number || null,
          body.start_date || null,
          body.end_date || null,
          body.overview || null,
          JSON.stringify(safeJson(body.unit_objectives, [])),
          JSON.stringify(safeJson(body.key_concepts, [])),
          JSON.stringify(safeJson(body.related_concepts, [])),
          body.global_context || null,
          body.statement_of_inquiry || null,
          JSON.stringify(
            safeJson(body.inquiry_questions, {
              factual: [],
              conceptual: [],
              debatable: [],
            })
          ),
          JSON.stringify(safeJson(body.learning_experiences, [])),
          JSON.stringify(safeJson(body.resources, [])),
          body.differentiation || null,
          JSON.stringify(safeJson(body.planned_assessments, [])),
          JSON.stringify(
            safeJson(body.reflections, { before: "", during: "", after: "" })
          ),
        ]
      );

      await db.query(
        `DELETE FROM unit_standards WHERE tenant_id=$1 AND unit_id=$2::uuid`,
        [tenantId, unitId]
      );

      for (const sel of selections) {
        const standardCode = sel?.standard_code
          ? String(sel.standard_code).trim()
          : null;
        if (!standardCode) continue;
        const strandCodes = Array.isArray(sel?.strand_codes)
          ? sel.strand_codes
          : [];

        if (!strandCodes.length) {
          await db.query(
            `
            INSERT INTO unit_standards (tenant_id, unit_id, standard_code, strand_code)
            VALUES ($1::uuid,$2::uuid,$3::text,NULL)
            ON CONFLICT DO NOTHING
          `,
            [tenantId, unitId, standardCode]
          );
        } else {
          for (const raw of strandCodes) {
            const strandCode = raw ? String(raw).trim() : null;
            if (!strandCode) continue;
            await db.query(
              `
              INSERT INTO unit_standards (tenant_id, unit_id, standard_code, strand_code)
              VALUES ($1::uuid,$2::uuid,$3::text,$4::text)
              ON CONFLICT DO NOTHING
            `,
              [tenantId, unitId, standardCode, strandCode]
            );
          }
        }
      }

      // ✅ optional sharing during edit/save
      let shareResult = null;
      if (Array.isArray(shareTo) && shareTo.length) {
        shareResult = await shareUnitToSections(
          db,
          tenantId,
          teacherUserId,
          unitId,
          shareTo
        );
      }

      // ✅ Always overwrite stable S3 key after update
      let pdfInfo = null;
      let pdfError = null;
      try {
        pdfInfo = await ensureLatestPdfAndPresignTeacher({
          db,
          tenantId,
          teacherUserId,
          unitId,
          force: true,
        });
      } catch (e) {
        pdfError = e?.message || String(e);
        console.error("❌ [PUT units/:unitId] PDF overwrite failed:", e);
      }

      return { ok: true, pdf: pdfInfo || null, pdfError, share: shareResult };
    });

    return res.json(payload);
  } catch (err) {
    console.error("❌ PUT teacher/units/:unitId:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to update unit plan" });
  }
});

/* =========================================================
   PDF ENDPOINTS (teacher + student)
   - ✅ No DB annotation
   - ✅ Native PDF annotation happens in client (pdf.js) via Range streaming
   ========================================================= */
router.get(
  PATHS.unitPdf,
  (req, res, next) => {
    const role = String(req.authUser?.role || "").toUpperCase();
    return role === "STUDENT"
      ? requireStudent(req, res, next)
      : requireTeacher(req, res, next);
  },
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const role = String(req.authUser?.role || "").toUpperCase();
    const { unitId } = req.params;

    const wantStream = String(req.query?.stream || "") === "1";
    const wantDownload = String(req.query?.download || "") === "1";
    const wantJson = String(req.query?.json || "") === "1";

    try {
      const result = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        if (role === "STUDENT") {
          const studentId = req.authUser?.student_id;
          if (!studentId) {
            const err = new Error("Missing student_id on auth user");
            err.statusCode = 400;
            throw err;
          }
          // ✅ student can only view; no forced regeneration
          return await ensureLatestPdfAndPresignStudent({
            db,
            tenantId,
            studentId,
            unitId,
            force: false,
          });
        }

        const teacherUserId = getCurrentUserId(req);
        return await ensureLatestPdfAndPresignTeacher({
          db,
          tenantId,
          teacherUserId,
          unitId,
          force: false,
        });
      });

      if (wantStream) {
        if (!UNIT_PDF_BUCKET)
          return res
            .status(500)
            .json({ error: "Missing AWS_AVATAR_BUCKET in env" });
        return await streamS3ObjectToResRangeCapable({
          req,
          s3Client: s3,
          bucket: UNIT_PDF_BUCKET,
          key: result.s3_key,
          res,
          contentType: "application/pdf",
          fileName: "unit-plan.pdf",
          download: wantDownload,
          rangeHeader: req.headers.range,
        });
      }

      if (wantJson) {
        const base = "/teacher"; // mounted router path remains /teacher
        const relProxy = `${base}/units/${unitId}/pdf?stream=1`;
        const absProxy = `${req.protocol}://${req.get("host")}${relProxy}`;
        return res.json({
          ...result,
          proxy_url: relProxy,
          proxy_url_abs: absProxy,
        });
      }

      res.setHeader("Cache-Control", "no-store");
      return res.redirect(302, result.url);
    } catch (err) {
      console.error("❌ [UnitPDF][GET /teacher/units/:unitId/pdf] FAILED", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to generate/fetch unit PDF" });
    }
  }
);

router.post(PATHS.regenPdf, requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  try {
    const result = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);
      return await ensureLatestPdfAndPresignTeacher({
        db,
        tenantId,
        teacherUserId,
        unitId,
        force: true,
      });
    });

    if (String(req.query?.redirect || "") === "1") {
      res.setHeader("Cache-Control", "no-store");
      return res.redirect(302, result.url);
    }
    return res.json(result);
  } catch (err) {
    console.error("❌ POST teacher/units/:unitId/pdf/regenerate:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to regenerate unit PDF" });
  }
});

/* =========================================================
   TASKS (tied to units)
   ========================================================= */
function assertTaskType(type) {
  const t = String(type || "")
    .toUpperCase()
    .trim();
  if (!["FORMATIVE", "SUMMATIVE"].includes(t)) {
    const err = new Error("Invalid task type. Use FORMATIVE or SUMMATIVE.");
    err.statusCode = 400;
    throw err;
  }
  return t;
}

function toNumericWeight(v) {
  if (v === undefined || v === null || v === "") return 1;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) {
    const err = new Error("Invalid weight. Must be a positive number.");
    err.statusCode = 400;
    throw err;
  }
  return n;
}

function parseDueAt(v) {
  if (v === undefined || v === null || v === "") return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) {
    const err = new Error("Invalid due_at. Must be a valid date/time.");
    err.statusCode = 400;
    throw err;
  }
  return d.toISOString();
}

function normalizeUuidOrNull(v) {
  if (v === undefined || v === null || v === "") return null;
  const s = String(v).trim();
  if (!s) return null;
  const ok =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      s
    );
  if (!ok) {
    const err = new Error("Invalid UUID format.");
    err.statusCode = 400;
    throw err;
  }
  return s;
}

function toBoolean(v) {
  if (v === undefined || v === null || v === "") return false;
  if (typeof v === "boolean") return v;
  const s = String(v).toLowerCase().trim();
  return ["1", "true", "yes", "y", "on"].includes(s);
}

async function getAllowedStandardStrandPairsForUnit(db, tenantId, unitId) {
  const r = await db.query(
    `
    SELECT s.standard_id, st.strand_id
    FROM unit_standards us
    JOIN standards s ON s.tenant_id=us.tenant_id AND s.code=us.standard_code
    LEFT JOIN strands st
      ON st.tenant_id=us.tenant_id AND st.code=us.strand_code
     AND st.standard_id=s.standard_id
    WHERE us.tenant_id=$1::uuid AND us.unit_id=$2::uuid
  `,
    [tenantId, unitId]
  );
  return r.rows || [];
}

async function resolveDefaultStandardStrandForTask(db, tenantId, unitId) {
  const pairs = await getAllowedStandardStrandPairsForUnit(
    db,
    tenantId,
    unitId
  );
  if (!pairs.length) return { standard_id: null, strand_id: null };
  const preferStandardOnly = pairs.find((p) => p.standard_id && !p.strand_id);
  if (preferStandardOnly)
    return { standard_id: preferStandardOnly.standard_id, strand_id: null };
  const first = pairs[0];
  return {
    standard_id: first?.standard_id || null,
    strand_id: first?.strand_id || null,
  };
}

async function ensureStandardStrandAllowedForUnitById(
  db,
  tenantId,
  unitId,
  standardId,
  strandId
) {
  if (!standardId && !strandId) return true;
  if (strandId && !standardId) {
    const err = new Error("strand provided without standard.");
    err.statusCode = 400;
    throw err;
  }

  const r = await db.query(
    `
    SELECT 1
    FROM unit_standards us
    JOIN standards s ON s.tenant_id=us.tenant_id AND s.code=us.standard_code
    LEFT JOIN strands st
      ON st.tenant_id=us.tenant_id AND st.code=us.strand_code AND st.standard_id=s.standard_id
    WHERE us.tenant_id=$1::uuid AND us.unit_id=$2::uuid AND s.standard_id=$3::uuid
      AND ($4::uuid IS NULL OR st.strand_id=$4::uuid)
    LIMIT 1
  `,
    [tenantId, unitId, standardId, strandId]
  );

  if (!r.rowCount) {
    const err = new Error(
      "Selected standard/strand is not attached to this unit."
    );
    err.statusCode = 400;
    throw err;
  }
  return true;
}

async function resolveStandardAndStrandIds(db, tenantId, payload = {}) {
  const standardId =
    payload.standard_id !== undefined
      ? normalizeUuidOrNull(payload.standard_id)
      : undefined;
  const strandId =
    payload.strand_id !== undefined
      ? normalizeUuidOrNull(payload.strand_id)
      : undefined;

  const anyProvided = standardId !== undefined || strandId !== undefined;
  if (!anyProvided) return { standard_id: undefined, strand_id: undefined };

  const sid = standardId === undefined ? null : standardId;
  const trid = strandId === undefined ? null : strandId;

  if (!sid && trid) {
    const err = new Error("strand_id provided without standard_id.");
    err.statusCode = 400;
    throw err;
  }
  if (!sid && !trid) return { standard_id: null, strand_id: null };

  if (sid) {
    const s = await db.query(
      `SELECT 1 FROM standards WHERE tenant_id=$1::uuid AND standard_id=$2::uuid LIMIT 1`,
      [tenantId, sid]
    );
    if (!s.rowCount) {
      const err = new Error("standard_id not found.");
      err.statusCode = 400;
      throw err;
    }
  }

  if (sid && trid) {
    const st = await db.query(
      `SELECT 1 FROM strands x WHERE x.tenant_id=$1::uuid AND x.strand_id=$2::uuid AND x.standard_id=$3::uuid LIMIT 1`,
      [tenantId, trid, sid]
    );
    if (!st.rowCount) {
      const err = new Error(
        "strand_id not found or does not belong to standard_id."
      );
      err.statusCode = 400;
      throw err;
    }
  }

  return { standard_id: sid, strand_id: trid };
}

router.get("/units/:unitId/tasks", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);
      const unit = await ensureTeacherOwnsUnit(
        db,
        tenantId,
        teacherUserId,
        unitId
      );

      const r = await db.query(
        `
        SELECT
          t.task_id, t.unit_id, t.section_id, t.title, t.type, t.due_at, t.weight,
          t.standard_id, t.strand_id,
          s.code AS standard_code, st.code AS strand_code,
          t.description, t.allow_dropbox_submission, t.created_at
        FROM tasks t
        LEFT JOIN standards s ON s.standard_id=t.standard_id AND s.tenant_id=t.tenant_id
        LEFT JOIN strands st ON st.strand_id=t.strand_id AND st.tenant_id=t.tenant_id
        WHERE t.tenant_id=$1::uuid AND t.unit_id=$2::uuid AND t.section_id=$3::uuid
        ORDER BY (t.due_at IS NULL) ASC, t.due_at ASC, t.created_at DESC
      `,
        [tenantId, unit.unit_id, unit.section_id]
      );

      return {
        unit_id: unit.unit_id,
        section_id: unit.section_id,
        tasks: r.rows,
      };
    });

    return res.json(out);
  } catch (err) {
    console.error("[Tasks] list error", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to list tasks" });
  }
});

router.post(
  "/units/:unitId/tasks",
  requireTeacher,
  express.json({ limit: "2mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { unitId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);
        const unit = await ensureTeacherOwnsUnit(
          db,
          tenantId,
          teacherUserId,
          unitId
        );

        const body = req.body || {};
        const title = String(body.title || "").trim();
        if (!title) {
          const err = new Error("title is required.");
          err.statusCode = 400;
          throw err;
        }

        const type = assertTaskType(body.type);
        const weight = toNumericWeight(body.weight);
        const dueAt = parseDueAt(body.due_at);

        const description =
          body.description === undefined || body.description === null
            ? null
            : String(body.description);
        const allowDropbox = toBoolean(body.allow_dropbox_submission);

        let standard_id = null;
        let strand_id = null;

        const resolved = await resolveStandardAndStrandIds(db, tenantId, body);
        if (
          resolved.standard_id === undefined &&
          resolved.strand_id === undefined
        ) {
          const def = await resolveDefaultStandardStrandForTask(
            db,
            tenantId,
            unit.unit_id
          );
          standard_id = def.standard_id;
          strand_id = def.strand_id;
        } else {
          standard_id = resolved.standard_id;
          strand_id = resolved.strand_id;
          if (standard_id || strand_id)
            await ensureStandardStrandAllowedForUnitById(
              db,
              tenantId,
              unit.unit_id,
              standard_id,
              strand_id
            );
        }

        const ins = await db.query(
          `
        INSERT INTO tasks (
          tenant_id, unit_id, section_id, title, type, due_at, weight,
          standard_id, strand_id, description, allow_dropbox_submission
        )
        VALUES ($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::timestamp,$7::numeric,$8::uuid,$9::uuid,$10::text,$11::bool)
        RETURNING task_id, tenant_id, unit_id, section_id, title, type, due_at, weight, standard_id, strand_id, description, allow_dropbox_submission, created_at
      `,
          [
            tenantId,
            unit.unit_id,
            unit.section_id,
            title,
            type,
            dueAt,
            weight,
            standard_id,
            strand_id,
            description,
            allowDropbox,
          ]
        );

        return ins.rows[0];
      });

      return res.status(201).json(out);
    } catch (err) {
      console.error("[Tasks] create error", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to create task" });
    }
  }
);

router.put(
  "/units/:unitId/tasks/:taskId",
  requireTeacher,
  express.json({ limit: "2mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { unitId, taskId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);
        const unit = await ensureTeacherOwnsUnit(
          db,
          tenantId,
          teacherUserId,
          unitId
        );

        const existing = await db.query(
          `
        SELECT task_id FROM tasks
        WHERE tenant_id=$1::uuid AND task_id=$2::uuid AND unit_id=$3::uuid AND section_id=$4::uuid
        LIMIT 1
      `,
          [tenantId, taskId, unit.unit_id, unit.section_id]
        );

        if (!existing.rowCount) {
          const err = new Error("Task not found for this unit.");
          err.statusCode = 404;
          throw err;
        }

        const body = req.body || {};
        const title =
          body.title !== undefined
            ? String(body.title || "").trim()
            : undefined;
        if (title !== undefined && !title) {
          const err = new Error("title cannot be empty.");
          err.statusCode = 400;
          throw err;
        }

        const type =
          body.type !== undefined ? assertTaskType(body.type) : undefined;
        const weight =
          body.weight !== undefined ? toNumericWeight(body.weight) : undefined;
        const dueAt =
          body.due_at !== undefined ? parseDueAt(body.due_at) : undefined;

        const description =
          body.description !== undefined
            ? body.description === null
              ? null
              : String(body.description)
            : undefined;
        const allowDropbox =
          body.allow_dropbox_submission !== undefined
            ? toBoolean(body.allow_dropbox_submission)
            : undefined;

        const standardStrandTouched =
          body.standard_id !== undefined || body.strand_id !== undefined;
        let standard_id = undefined;
        let strand_id = undefined;

        if (standardStrandTouched) {
          const resolved = await resolveStandardAndStrandIds(
            db,
            tenantId,
            body
          );
          standard_id = resolved.standard_id;
          strand_id = resolved.strand_id;
          if (standard_id || strand_id)
            await ensureStandardStrandAllowedForUnitById(
              db,
              tenantId,
              unit.unit_id,
              standard_id,
              strand_id
            );
        }

        const upd = await db.query(
          `
        UPDATE tasks SET
          title=COALESCE($5::text,title),
          type=COALESCE($6::text,type),
          due_at=CASE WHEN $7::text IS NULL THEN due_at ELSE $7::timestamp END,
          weight=COALESCE($8::numeric,weight),
          standard_id=CASE WHEN $9::bool THEN $10::uuid ELSE standard_id END,
          strand_id=CASE WHEN $9::bool THEN $11::uuid ELSE strand_id END,
          description=CASE WHEN $12::bool THEN $13::text ELSE description END,
          allow_dropbox_submission=CASE WHEN $14::bool THEN $15::bool ELSE allow_dropbox_submission END
        WHERE tenant_id=$1::uuid AND task_id=$2::uuid AND unit_id=$3::uuid AND section_id=$4::uuid
        RETURNING task_id, tenant_id, unit_id, section_id, title, type, due_at, weight, standard_id, strand_id, description, allow_dropbox_submission, created_at
      `,
          [
            tenantId,
            taskId,
            unit.unit_id,
            unit.section_id,
            title ?? null,
            type ?? null,
            dueAt === undefined ? null : dueAt,
            weight ?? null,
            standardStrandTouched,
            standardStrandTouched ? standard_id : null,
            standardStrandTouched ? strand_id : null,
            description !== undefined,
            description === undefined ? null : description,
            allowDropbox !== undefined,
            allowDropbox === undefined ? null : allowDropbox,
          ]
        );

        if (!upd.rowCount) {
          const err = new Error("Task update failed.");
          err.statusCode = 500;
          throw err;
        }

        return upd.rows[0];
      });

      return res.json(out);
    } catch (err) {
      console.error("[Tasks] update error", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to update task" });
    }
  }
);

router.delete(
  "/units/:unitId/tasks/:taskId",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { unitId, taskId } = req.params;

    try {
      await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);
        const unit = await ensureTeacherOwnsUnit(
          db,
          tenantId,
          teacherUserId,
          unitId
        );

        const del = await db.query(
          `DELETE FROM tasks WHERE tenant_id=$1::uuid AND task_id=$2::uuid AND unit_id=$3::uuid AND section_id=$4::uuid`,
          [tenantId, taskId, unit.unit_id, unit.section_id]
        );

        if (!del.rowCount) {
          const err = new Error("Task not found for this unit.");
          err.statusCode = 404;
          throw err;
        }
      });

      return res.json({ ok: true });
    } catch (err) {
      console.error("[Tasks] delete error", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to delete task" });
    }
  }
);

router.get("/tasks/:taskId", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { taskId } = req.params;

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const t = await db.query(
        `
        SELECT task_id, tenant_id, unit_id, section_id, title, type, due_at, weight, standard_id, strand_id,
               description, allow_dropbox_submission, created_at
        FROM tasks
        WHERE tenant_id=$1::uuid AND task_id=$2::uuid
        LIMIT 1
      `,
        [tenantId, taskId]
      );

      if (!t.rowCount) {
        const err = new Error("Task not found.");
        err.statusCode = 404;
        throw err;
      }

      const task = t.rows[0];
      await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, task.unit_id);

      const enrich = await db.query(
        `
        SELECT
          t.task_id, t.unit_id, u.title AS unit_title, t.section_id, t.title, t.type, t.due_at, t.weight,
          t.standard_id, t.strand_id, s.code AS standard_code, st.code AS strand_code,
          t.description, t.allow_dropbox_submission, t.created_at
        FROM tasks t
        LEFT JOIN units u ON u.tenant_id=t.tenant_id AND u.unit_id=t.unit_id
        LEFT JOIN standards s ON s.standard_id=t.standard_id AND s.tenant_id=t.tenant_id
        LEFT JOIN strands st ON st.strand_id=t.strand_id AND st.tenant_id=t.tenant_id
        WHERE t.tenant_id=$1::uuid AND t.task_id=$2::uuid
        LIMIT 1
      `,
        [tenantId, taskId]
      );

      return enrich.rows[0] || task;
    });

    return res.json(out);
  } catch (err) {
    console.error("[Tasks] read-one error", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to load task" });
  }
});

/* =========================================================
   SECTION ROSTER
   ========================================================= */
router.get("/classes/:sectionId/roster", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);
      const section = await ensureTeacherOwnsSection(
        db,
        tenantId,
        teacherUserId,
        sectionId
      );

      const studentsResult = await db.query(
        `
        SELECT
          s.student_id,
          COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name,
          u.first_name, u.last_name, u.avatar_url, u.email,
          s.student_no, s.year_level,
          e.status AS enrollment_status
        FROM enrollments e
        JOIN students s ON s.student_id=e.student_id AND s.tenant_id=e.tenant_id
        LEFT JOIN users u ON u.user_id=s.user_id AND u.tenant_id=s.tenant_id
        WHERE e.tenant_id=$1::uuid AND e.section_id=$2::uuid AND e.status='ACTIVE'
        ORDER BY COALESCE(u.full_name, s.student_no), s.student_no
      `,
        [tenantId, sectionId]
      );

      return { section, students: studentsResult.rows };
    });

    return res.json(out);
  } catch (err) {
    console.error("❌ Error fetching class roster:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to load roster" });
  }
});

/**
 * ✅ Proxy any submission file through Node to avoid S3 CORS issues in browser.
 * Supports Range for pdf.js.
 * GET /teacher/submissions/:submissionId/file?download=1
 */
router.get(
  "/submissions/:submissionId/file",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { submissionId } = req.params;
    const download = String(req.query?.download || "") === "1";

    try {
      const metaRow = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const meta = await db.query(
          `
        SELECT
          ts.submission_id,
          ts.file_key,
          ts.file_name,
          ts.content_type,
          t.unit_id
        FROM task_submissions ts
        JOIN tasks t ON t.tenant_id=ts.tenant_id AND t.task_id=ts.task_id
        JOIN sections s ON s.tenant_id=t.tenant_id AND s.section_id=t.section_id
        WHERE ts.tenant_id=$1::uuid
          AND ts.submission_id=$2::uuid
          AND s.teacher_user_id=$3::uuid
        LIMIT 1
        `,
          [tenantId, submissionId, teacherUserId]
        );

        if (!meta.rowCount) {
          const err = new Error(
            "Submission not found (or you do not have access)."
          );
          err.statusCode = 404;
          throw err;
        }

        const row = meta.rows[0];
        if (!row.file_key) {
          const err = new Error("No file found for this submission.");
          err.statusCode = 404;
          throw err;
        }

        await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, row.unit_id);
        return row;
      });

      const bucket = getSubmissionBucket();
      if (!bucket)
        return res
          .status(500)
          .json({ error: "Missing AWS_AVATAR_BUCKET in env" });

      return await streamS3ObjectToResRangeCapable({
        req,
        s3Client: getS3Teacher(),
        bucket,
        key: metaRow.file_key,
        res,
        contentType: metaRow.content_type || "application/octet-stream",
        fileName: metaRow.file_name || "submission",
        download,
        rangeHeader: req.headers.range,
      });
    } catch (err) {
      console.error("[teacher/submissions proxy] error", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to stream submission file" });
    }
  }
);

/**
 * ✅ OVERWRITE the student's original submission file with the teacher-annotated PDF
 * This ensures the "student copy" becomes the annotated copy (same S3 key).
 *
 * PUT /teacher/submissions/:submissionId/file
 */
router.put(
  "/submissions/:submissionId/file",
  requireTeacher,
  express.raw({
    type: ["application/pdf", "application/octet-stream"],
    limit: "60mb",
  }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { submissionId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const meta = await db.query(
          `
          SELECT
            ts.submission_id,
            ts.task_id,
            ts.student_id,
            ts.file_key,
            ts.file_name,
            ts.content_type,
            t.unit_id,
            t.section_id
          FROM task_submissions ts
          JOIN tasks t ON t.tenant_id=ts.tenant_id AND t.task_id=ts.task_id
          JOIN sections s ON s.tenant_id=t.tenant_id AND s.section_id=t.section_id
          WHERE ts.tenant_id=$1::uuid
            AND ts.submission_id=$2::uuid
            AND s.teacher_user_id=$3::uuid
          LIMIT 1
          `,
          [tenantId, submissionId, teacherUserId]
        );

        if (!meta.rowCount) {
          const err = new Error(
            "Submission not found (or you do not have access)."
          );
          err.statusCode = 404;
          throw err;
        }

        const row = meta.rows[0];
        if (!row.file_key) {
          const err = new Error("No file_key found for this submission.");
          err.statusCode = 404;
          throw err;
        }

        const ct = String(req.headers["content-type"] || "").toLowerCase();
        const buf = Buffer.isBuffer(req.body)
          ? req.body
          : Buffer.from(req.body || []);

        if (!buf.length) {
          const err = new Error("Empty body. Expected raw PDF bytes.");
          err.statusCode = 400;
          throw err;
        }

        const sig = buf.slice(0, 4).toString("utf8");
        const looksLikePdf = sig === "%PDF" || ct.includes("application/pdf");
        if (!looksLikePdf) {
          const err = new Error(
            "Only PDF overwrites are allowed. Upload annotated PDF bytes."
          );
          err.statusCode = 400;
          throw err;
        }

        const bucket = getSubmissionBucket();
        if (!bucket) {
          const err = new Error("Missing AWS_AVATAR_BUCKET in env");
          err.statusCode = 500;
          throw err;
        }

        await getS3Teacher().send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: row.file_key,
            Body: buf,
            ContentType: "application/pdf",
            ContentLength: buf.length,
            CacheControl: "no-store",
          })
        );

        await db.query(
          `
          UPDATE task_submissions
          SET
            content_type='application/pdf',
            file_size=$3::bigint
          WHERE tenant_id=$1::uuid AND submission_id=$2::uuid
          `,
          [tenantId, submissionId, buf.length]
        );

        const relProxy = `/teacher/submissions/${submissionId}/file`;
        const relProxyDl = `/teacher/submissions/${submissionId}/file?download=1`;
        const makeAbs = (rel) => `${req.protocol}://${req.get("host")}${rel}`;

        return {
          ok: true,
          submission_id: submissionId,
          replaced: true,
          file_key: row.file_key,
          content_type: "application/pdf",
          file_size: buf.length,
          file_proxy_url: relProxy,
          file_proxy_url_abs: makeAbs(relProxy),
          file_proxy_download_url: relProxyDl,
          file_proxy_download_url_abs: makeAbs(relProxyDl),
        };
      });

      return res.json(out);
    } catch (err) {
      console.error("[teacher/submissions overwrite] error", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to overwrite submission PDF" });
    }
  }
);

/* =========================================================
   GET /teacher/tasks/:taskId/submissions/all
   - ✅ Multiple submissions per student supported
   - ✅ Annotation feature REMOVED (no DB annotation)
   - ✅ Keeps annotation_count:0 for frontend compatibility
   ========================================================= */
router.get(
  "/tasks/:taskId/submissions/all",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { taskId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const t = await db.query(
          `
        SELECT task_id, unit_id, section_id, allow_dropbox_submission, due_at
        FROM tasks
        WHERE tenant_id=$1::uuid AND task_id=$2::uuid
        LIMIT 1
        `,
          [tenantId, taskId]
        );

        if (!t.rowCount) {
          const err = new Error("Task not found.");
          err.statusCode = 404;
          throw err;
        }

        const task = t.rows[0];
        await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, task.unit_id);

        const r = await db.query(
          `
        WITH roster AS (
          SELECT
            s.student_id, s.student_no, s.year_level,
            COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name,
            u.first_name, u.last_name, u.avatar_url, u.email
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
            ts.submission_id, ts.student_id, ts.task_id,
            ts.file_key, ts.file_name, ts.file_size, ts.content_type,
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

        const bucket =
          getSubmissionBucket() || process.env.AWS_AVATAR_BUCKET || null;
        const byStudent = new Map();
        const signJobs = [];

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

          const relProxy = `/teacher/submissions/${row.submission_id}/file`;
          const relProxyDl = `/teacher/submissions/${row.submission_id}/file?download=1`;

          const entry = {
            submission_id: row.submission_id,
            submitted_at: row.submitted_at || null,
            is_locked: row.is_locked === true,
            annotation_count: 0,
            files: [],
          };

          studentObj.history.push(entry);
          if (!row.file_key) continue;

          const baseFile = {
            file_name: row.file_name || "Submission File",
            file_size: row.file_size ?? null,
            content_type: row.content_type ?? null,
            file_key: row.file_key,
            file_proxy_url: relProxy,
            file_proxy_url_abs: makeAbs(relProxy),
            file_proxy_download_url: relProxyDl,
            file_proxy_download_url_abs: makeAbs(relProxyDl),
          };

          if (!bucket) {
            entry.files = [
              {
                ...baseFile,
                file_open_url: null,
                file_download_url: null,
                file_url: baseFile.file_proxy_url,
              },
            ];
            continue;
          }

          signJobs.push(
            (async () => {
              let openUrl = null;
              let downloadUrl = null;
              try {
                openUrl = await signSubmissionUrl({
                  bucket,
                  key: row.file_key,
                  fileName: row.file_name,
                  contentType: row.content_type,
                  disposition: "inline",
                });
                downloadUrl = await signSubmissionUrl({
                  bucket,
                  key: row.file_key,
                  fileName: row.file_name,
                  contentType: row.content_type,
                  disposition: "attachment",
                });
              } catch (e) {
                console.warn("[teacher/submissions/all] sign url failed", {
                  submission_id: row.submission_id,
                  key: row.file_key,
                  err: e?.message,
                });
              }

              entry.files = [
                {
                  ...baseFile,
                  file_open_url: openUrl,
                  file_download_url: downloadUrl,
                  file_url: baseFile.file_proxy_url,
                },
              ];
            })()
          );
        }

        if (signJobs.length) await Promise.all(signJobs);

        console.log("[teacher/submissions/all] ok", {
          tenantId,
          taskId,
          section_id: task.section_id,
          bucket: bucket || "(missing)",
          region: getSubmissionRegion(),
          students: byStudent.size,
        });

        return {
          task: {
            task_id: task.task_id,
            unit_id: task.unit_id,
            section_id: task.section_id,
            due_at: task.due_at,
            allow_dropbox_submission: !!task.allow_dropbox_submission,
          },
          submissions: Array.from(byStudent.values()),
        };
      });

      return res.json(out);
    } catch (err) {
      console.error("[TeacherTaskSubmissionsAll] error", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to load submissions" });
    }
  }
);

/* =========================================================
   PUT /teacher/submissions/:submissionId  (feedback + lock)
   ========================================================= */
function toNullableNumber(v) {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) {
    const err = new Error("Invalid numeric value.");
    err.statusCode = 400;
    throw err;
  }
  return n;
}

router.put(
  "/submissions/:submissionId",
  requireTeacher,
  express.json({ limit: "1mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { submissionId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const body = req.body || {};
        const incomingFeedback =
          body.feedback !== undefined
            ? body.feedback
            : body.notes !== undefined
            ? body.notes
            : undefined;

        const feedbackTouched = incomingFeedback !== undefined;
        const scoreRawTouched = body.score_raw !== undefined;
        const scoreScaledTouched = body.score_scaled !== undefined;
        const lockTouched = body.is_locked !== undefined;

        const score_raw = scoreRawTouched
          ? toNullableNumber(body.score_raw)
          : undefined;
        const score_scaled = scoreScaledTouched
          ? toNullableNumber(body.score_scaled)
          : undefined;

        const feedback = feedbackTouched
          ? incomingFeedback === null
            ? null
            : String(incomingFeedback || "")
          : undefined;
        const is_locked = lockTouched
          ? body.is_locked === true || String(body.is_locked) === "true"
          : undefined;

        const meta = await db.query(
          `
        SELECT ts.submission_id, ts.task_id, ts.student_id, t.unit_id, t.section_id
        FROM task_submissions ts
        JOIN tasks t ON t.tenant_id=ts.tenant_id AND t.task_id=ts.task_id
        JOIN sections s ON s.tenant_id=t.tenant_id AND s.section_id=t.section_id
        WHERE ts.tenant_id=$1::uuid AND ts.submission_id=$2::uuid AND s.teacher_user_id=$3::uuid
        LIMIT 1
      `,
          [tenantId, submissionId, teacherUserId]
        );

        if (!meta.rowCount) {
          const err = new Error(
            "Submission not found (or you do not have access)."
          );
          err.statusCode = 404;
          throw err;
        }

        const { task_id, student_id } = meta.rows[0];

        let gradeRow = null;
        if (feedbackTouched || scoreRawTouched || scoreScaledTouched) {
          const up = await db.query(
            `
          INSERT INTO grades (tenant_id, task_id, student_id, score_raw, score_scaled, feedback, graded_at)
          VALUES ($1::uuid,$2::uuid,$3::uuid,$4::numeric,$5::numeric,$6::text,now())
          ON CONFLICT (tenant_id, task_id, student_id)
          DO UPDATE SET
            score_raw    = CASE WHEN $7::bool THEN EXCLUDED.score_raw    ELSE grades.score_raw END,
            score_scaled = CASE WHEN $8::bool THEN EXCLUDED.score_scaled ELSE grades.score_scaled END,
            feedback     = CASE WHEN $9::bool THEN EXCLUDED.feedback     ELSE grades.feedback END,
            graded_at    = now()
          RETURNING grade_id, score_raw, score_scaled, feedback, graded_at
        `,
            [
              tenantId,
              task_id,
              student_id,
              scoreRawTouched ? score_raw : null,
              scoreScaledTouched ? score_scaled : null,
              feedbackTouched ? feedback : null,
              scoreRawTouched,
              scoreScaledTouched,
              feedbackTouched,
            ]
          );
          gradeRow = up.rows?.[0] || null;
        }

        if (lockTouched) {
          await db.query(
            `UPDATE task_submissions SET is_locked=$3::bool WHERE tenant_id=$1::uuid AND submission_id=$2::uuid`,
            [tenantId, submissionId, is_locked]
          );
        }

        return {
          ok: true,
          submission_id: submissionId,
          task_id,
          student_id,
          grade: gradeRow,
        };
      });

      return res.json(out);
    } catch (err) {
      console.error("❌ PUT /teacher/submissions/:submissionId failed", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to save submission feedback" });
    }
  }
);

router.get(
  "/submissions/:submissionId/feedback",
  requireTeacher,
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { submissionId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const meta = await db.query(
          `
        SELECT
          ts.submission_id,
          ts.task_id,
          ts.student_id,
          ts.is_locked,
          t.unit_id,
          t.section_id
        FROM task_submissions ts
        JOIN tasks t
          ON t.tenant_id=ts.tenant_id AND t.task_id=ts.task_id
        JOIN sections s
          ON s.tenant_id=t.tenant_id AND s.section_id=t.section_id
        WHERE ts.tenant_id=$1::uuid
          AND ts.submission_id=$2::uuid
          AND s.teacher_user_id=$3::uuid
        LIMIT 1
        `,
          [tenantId, submissionId, teacherUserId]
        );

        if (!meta.rowCount) {
          const err = new Error(
            "Submission not found (or you do not have access)."
          );
          err.statusCode = 404;
          throw err;
        }

        const row = meta.rows[0];

        const g = await db.query(
          `
        SELECT grade_id, score_raw, score_scaled, feedback, graded_at
        FROM grades
        WHERE tenant_id=$1::uuid AND task_id=$2::uuid AND student_id=$3::uuid
        LIMIT 1
        `,
          [tenantId, row.task_id, row.student_id]
        );

        const grade = g.rowCount ? g.rows[0] : null;

        return {
          ok: true,
          submission_id: row.submission_id,
          task_id: row.task_id,
          student_id: row.student_id,
          is_locked: row.is_locked === true,
          grade: grade ? { ...grade, notes: grade.feedback ?? null } : null,
        };
      });

      return res.json(out);
    } catch (err) {
      console.error(
        "❌ GET /teacher/submissions/:submissionId/feedback failed",
        err
      );
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to load feedback" });
    }
  }
);

/* =========================================================
   SHARE ENDPOINTS
   ========================================================= */

/**
 * ✅ Get list of target classes (sections) teacher can share a unit into,
 * limited to SAME subject area (classes.subject_id) and teacher ownership.
 *
 * GET /teacher/classes/:sectionId/units/share/targets
 */
router.get(PATHS.shareTargets, requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  console.log("🔎 [shareTargets] GET /teacher/classes/:sectionId/units/share/targets", {
    tenantId,
    teacherUserId,
    sectionId,
  });

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const result = await listShareTargetsForSection(
        db,
        tenantId,
        teacherUserId,
        sectionId
      );

      console.log("✅ [shareTargets] result", {
        source_section_id: result?.source?.section_id || null,
        source_subject_id:
          result?.source?.subject_id ??
          result?.source?.class_subject_id ??
          null,
        targets_count: Array.isArray(result?.targets) ? result.targets.length : 0,
        targets_sample: Array.isArray(result?.targets) ? result.targets.slice(0, 5) : [],
      });

      return result;
    });

    return res.json(out);
  } catch (err) {
    console.error("❌ [shareTargets] GET failed:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to load share targets" });
  }
});

/**
 * ✅ Share (clone) a unit (including unit_standards + tasks) into other sections.
 *
 * POST /teacher/units/:unitId/share
 * body: { target_section_ids: [uuid, ...] }
 */
router.post(
  PATHS.shareUnit,
  requireTeacher,
  express.json({ limit: "1mb" }),
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { unitId } = req.params;

    const body = req.body || {};
    const targetIds = Array.isArray(body.target_section_ids)
      ? body.target_section_ids
      : [];

    console.log("🔎 [shareUnit] POST /teacher/units/:unitId/share", {
      tenantId,
      teacherUserId,
      unitId,
      targetIds_count: targetIds.length,
      targetIds,
      include_tasks: body.include_tasks,
      include_standards: body.include_standards,
    });

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        if (!targetIds.length)
          throw httpError(400, "target_section_ids is required (array).");

        const result = await shareUnitToSections(
          db,
          tenantId,
          teacherUserId,
          unitId,
          targetIds
        );

        console.log("✅ [shareUnit] share result", {
          created_count: Array.isArray(result?.created) ? result.created.length : 0,
          created_sample: Array.isArray(result?.created) ? result.created.slice(0, 5) : [],
        });

        return result;
      });

      return res.json(out);
    } catch (err) {
      console.error("❌ [shareUnit] POST failed:", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to share unit" });
    }
  }
);

/* =========================================================
   ✅ SHARE: CANDIDATES (alias for frontend)
   GET /teacher/units/:unitId/share/candidates
   - Returns sections the teacher teaches in SAME subject_id
   - Excludes the source section
   ========================================================= */
router.get("/units/:unitId/share/candidates", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  console.log("🔎 [shareCandidates] GET /teacher/units/:unitId/share/candidates", {
    tenantId,
    teacherUserId,
    unitId,
  });

  try {
    const payload = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const unit = await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId);

      console.log("✅ [shareCandidates] unit resolved", {
        unit_id: unitId,
        unit_section_id: unit?.section_id || null,
      });

      const out = await listShareTargetsForSection(
        db,
        tenantId,
        teacherUserId,
        unit.section_id
      );

      console.log("✅ [shareCandidates] result", {
        source_section_id: out?.source?.section_id || null,
        source_subject_id:
          out?.source?.subject_id ??
          out?.source?.class_subject_id ??
          null,
        targets_count: Array.isArray(out?.targets) ? out.targets.length : 0,
        targets_sample: Array.isArray(out?.targets) ? out.targets.slice(0, 5) : [],
      });

      return out; // { source, targets }
    });

    return res.json(payload);
  } catch (err) {
    console.error("❌ [shareCandidates] GET failed:", err);
    return res
      .status(err.statusCode || 500)
      .json({ error: err.message || "Failed to load share candidates" });
  }
});

/* =========================================================
   GRADING (Teacher → Submission)
   - PUT /teacher/submissions/:submissionId
   - Body:
       {
         "score_raw": 87,              // 0..100 (required)
         "feedback": "Nice work",      // optional string/null
         "is_locked": true             // optional boolean
       }
   - Writes:
       grades (UPSERT unique tenant+task+student)
       task_submissions.graded=true, task_submissions.grade_id=...
       optional task_submissions.is_locked
   - Also stores score_scaled as (score_raw/100) * task.weight
     (so your term gradebook can sum/avg weighted points later)
   ========================================================= */

function clampScore0to100(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  if (x < 0) return 0;
  if (x > 100) return 100;
  return x;
}

router.put(
  "/submissions/:submissionId",
  requireTeacher,
  express.json({ limit: "1mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query)
      return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { submissionId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const body = req.body || {};
        const scoreRaw = clampScore0to100(body.score_raw);

        if (scoreRaw === null) {
          const err = new Error("score_raw is required and must be a number.");
          err.statusCode = 400;
          throw err;
        }

        const feedback =
          body.feedback === undefined
            ? undefined
            : body.feedback === null
            ? null
            : String(body.feedback);

        const lockTouched = body.is_locked !== undefined;
        const isLocked = lockTouched ? toBoolean(body.is_locked) : undefined;

        // 1) Load submission + task + teacher ownership
        const metaRes = await db.query(
          `
          SELECT
            ts.submission_id,
            ts.tenant_id,
            ts.task_id,
            ts.student_id,
            ts.grade_id AS existing_grade_id,
            ts.graded AS existing_graded,
            ts.is_locked AS existing_is_locked,
            t.unit_id,
            t.section_id,
            COALESCE(t.weight, 1) AS task_weight
          FROM task_submissions ts
          JOIN tasks t
            ON t.tenant_id=ts.tenant_id AND t.task_id=ts.task_id
          JOIN sections s
            ON s.tenant_id=t.tenant_id AND s.section_id=t.section_id
          WHERE ts.tenant_id=$1::uuid
            AND ts.submission_id=$2::uuid
            AND s.teacher_user_id=$3::uuid
          LIMIT 1
        `,
          [tenantId, submissionId, teacherUserId]
        );

        if (!metaRes.rowCount) {
          const err = new Error(
            "Submission not found (or you do not have access)."
          );
          err.statusCode = 404;
          throw err;
        }

        const meta = metaRes.rows[0];

        // Extra hard-guard (consistent with your patterns)
        await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, meta.unit_id);

        const weight = Number(meta.task_weight || 1);
        const scoreScaled =
          Number.isFinite(weight) && weight > 0
            ? (scoreRaw / 100) * weight
            : scoreRaw / 100;

        // 2) Upsert grade (unique tenant+task+student)
        //    NOTE: your schema memory said grades unique (tenant_id, task_id, student_id)
        const gradeUpsert = await db.query(
          `
          INSERT INTO grades (
            tenant_id, task_id, student_id,
            score_raw, score_scaled, feedback, graded_at
          )
          VALUES (
            $1::uuid, $2::uuid, $3::uuid,
            $4::numeric, $5::numeric, $6::text, now()
          )
          ON CONFLICT (tenant_id, task_id, student_id)
          DO UPDATE SET
            score_raw=EXCLUDED.score_raw,
            score_scaled=EXCLUDED.score_scaled,
            feedback=COALESCE(EXCLUDED.feedback, grades.feedback),
            graded_at=now()
          RETURNING grade_id, tenant_id, task_id, student_id, score_raw, score_scaled, feedback, graded_at
        `,
          [
            tenantId,
            meta.task_id,
            meta.student_id,
            scoreRaw,
            scoreScaled,
            feedback === undefined ? null : feedback,
          ]
        );

        const grade = gradeUpsert.rows[0];

        // 3) Update submission pointer + graded flag (+ optional lock)
        const subUpd = await db.query(
          `
          UPDATE task_submissions
          SET
            graded=true,
            grade_id=$3::uuid,
            is_locked=CASE WHEN $4::bool THEN $5::bool ELSE is_locked END
          WHERE tenant_id=$1::uuid AND submission_id=$2::uuid
          RETURNING submission_id, task_id, student_id, graded, grade_id, is_locked
        `,
          [
            tenantId,
            submissionId,
            grade.grade_id,
            lockTouched,
            lockTouched ? isLocked : null,
          ]
        );

        return {
          ok: true,
          submission: subUpd.rows[0],
          grade,
          task: {
            task_id: meta.task_id,
            unit_id: meta.unit_id,
            section_id: meta.section_id,
            weight: weight,
          },
        };
      });

      return res.json(out);
    } catch (err) {
      console.error("❌ PUT /teacher/submissions/:submissionId (grade) error", err);
      return res
        .status(err.statusCode || 500)
        .json({ error: err.message || "Failed to grade submission" });
    }
  }
);

router.put(
  "/tasks/:taskId/grades/:studentId",
  requireTeacher,
  express.json({ limit: "1mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { taskId, studentId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const body = req.body || {};
        const scoreRaw = clampScore0to100(body.score_raw);
        if (scoreRaw === null) {
          const err = new Error("score_raw is required and must be a number.");
          err.statusCode = 400;
          throw err;
        }

        const feedbackTouched = body.feedback !== undefined || body.notes !== undefined;
        const incomingFeedback =
          body.feedback !== undefined ? body.feedback : body.notes !== undefined ? body.notes : undefined;

        const feedback =
          !feedbackTouched ? null : incomingFeedback === null ? null : String(incomingFeedback || "");

        // verify task belongs to teacher
        const taskRes = await db.query(
          `
          SELECT t.task_id, t.unit_id, t.section_id, COALESCE(t.weight, 1) AS task_weight
          FROM tasks t
          JOIN sections s ON s.tenant_id=t.tenant_id AND s.section_id=t.section_id
          WHERE t.tenant_id=$1::uuid
            AND t.task_id=$2::uuid
            AND s.teacher_user_id=$3::uuid
          LIMIT 1
        `,
          [tenantId, taskId, teacherUserId]
        );

        if (!taskRes.rowCount) {
          const err = new Error("Task not found (or you do not have access).");
          err.statusCode = 404;
          throw err;
        }

        const task = taskRes.rows[0];
        await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, task.unit_id);

        const weight = Number(task.task_weight || 1);
        const scoreScaled =
          Number.isFinite(weight) && weight > 0 ? (scoreRaw / 100) * weight : scoreRaw / 100;

        const gradeUpsert = await db.query(
          `
          INSERT INTO grades (
            tenant_id, task_id, student_id,
            score_raw, score_scaled, feedback, graded_at
          )
          VALUES (
            $1::uuid, $2::uuid, $3::uuid,
            $4::numeric, $5::numeric, $6::text, now()
          )
          ON CONFLICT (tenant_id, task_id, student_id)
          DO UPDATE SET
            score_raw    = EXCLUDED.score_raw,
            score_scaled = EXCLUDED.score_scaled,
            feedback     = CASE WHEN $7::bool THEN EXCLUDED.feedback ELSE grades.feedback END,
            graded_at    = now()
          RETURNING grade_id, score_raw, score_scaled, feedback, graded_at
        `,
          [tenantId, taskId, studentId, scoreRaw, scoreScaled, feedbackTouched ? feedback : null, feedbackTouched]
        );

        const grade = gradeUpsert.rows[0];

        // OPTIONAL: if a submission exists, attach grade_id + mark graded=true (latest submission)
        await db.query(
          `
          UPDATE task_submissions ts
          SET graded=true, grade_id=$4::uuid
          WHERE ts.tenant_id=$1::uuid
            AND ts.task_id=$2::uuid
            AND ts.student_id=$3::uuid
        `,
          [tenantId, taskId, studentId, grade.grade_id]
        );

        return { ok: true, task_id: taskId, student_id: studentId, grade };
      });

      return res.json(out);
    } catch (err) {
      console.error("❌ PUT /teacher/tasks/:taskId/grades/:studentId error", err);
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to save grade" });
    }
  }
);



export default router;
