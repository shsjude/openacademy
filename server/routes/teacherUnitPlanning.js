// C:\Users\otunb\openacademy\server\routes\teacherUnitPlanning.js
import express from "express";
import { requireTeacher, requireStudent } from "../middleware/authMiddleware.js";

// --- S3 + PDF ---
import React from "react";
import {
  pdf,
  Document,
  Page,
  Text,
  View,
  StyleSheet,
} from "@react-pdf/renderer";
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

/**
 * ✅ NOTE ABOUT YOUR FORMATTING BUG (ENERGY FLOWSupport):
 * React-PDF does NOT reliably support CSS "gap" in flex layouts.
 * Your `pdfStyles.row` used `gap: 10`, so the 2 columns were not separated and text visually ran together.
 * Fix: remove `gap` and use a real separator / padding on columns (paddingLeft/paddingRight + optional borderLeft).
 */

// FIX CORS for unit PDF + all routes in this router
router.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "http://localhost:3000");
  res.header("Access-Control-Allow-Credentials", "true");
  res.header(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, Accept, Cache-Control, Pragma"
  );

  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");

  // Allow preflight to succeed
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }

  next();
});

// ✅ DEBUG: show every request that reaches this router
router.use((req, res, next) => {
  console.log("[teacherUnitPlanning] HIT", {
    method: req.method,
    url: req.originalUrl,
    baseUrl: req.baseUrl,
    path: req.path,
    query: req.query,
  });
  next();
});

/**
 * ✅ CRITICAL: Stop 304 Not Modified from breaking fetch().
 */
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

let cachedSuperAdminTenantId = null;

/**
 * Always run queries inside a transaction so set_config(..., true) persists.
 */
async function withTx(db, fn) {
  await db.query("BEGIN");
  try {
    const result = await fn();
    await db.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await db.query("ROLLBACK");
    } catch (_) {}
    throw err;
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

/**
 * Set RLS tenant context for current transaction only (LOCAL=true).
 */
async function setRlsTenantLocal(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, true);", [
    tenantId,
  ]);
}

/**
 * Run a function while temporarily impersonating a different tenant (RLS context).
 */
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
    if (restoreTo) {
      await setRlsTenantLocal(db, restoreTo);
    }
  }
}

/**
 * SUPERADMIN tenant id:
 * 1) ENV SUPERADMIN_TENANT_ID (best)
 * 2) SECURITY DEFINER function app.superadmin_tenant_id() (optional)
 * 3) Lookup by code (last resort)
 */
async function getSuperAdminTenantId(db) {
  if (cachedSuperAdminTenantId) return cachedSuperAdminTenantId;

  const fromEnv = process.env.SUPERADMIN_TENANT_ID;
  if (fromEnv) {
    cachedSuperAdminTenantId = fromEnv;
    return cachedSuperAdminTenantId;
  }

  try {
    const r = await db.query("SELECT app.superadmin_tenant_id() AS tenant_id");
    if (r.rowCount && r.rows[0]?.tenant_id) {
      cachedSuperAdminTenantId = r.rows[0].tenant_id;
      return cachedSuperAdminTenantId;
    }
  } catch (_) {}

  const r = await db.query(
    `SELECT tenant_id FROM tenants WHERE code='SUPERADMIN' LIMIT 1`
  );

  if (r.rowCount === 0) {
    const err = new Error(
      "SUPERADMIN tenant not found. Set SUPERADMIN_TENANT_ID in env (recommended) or create app.superadmin_tenant_id() SECURITY DEFINER function."
    );
    err.statusCode = 500;
    throw err;
  }

  cachedSuperAdminTenantId = r.rows[0].tenant_id;
  return cachedSuperAdminTenantId;
}

// =======================
// UNIT PLANNING
// =======================

async function ensureTeacherOwnsSection(
  db,
  tenantId,
  teacherUserId,
  sectionId
) {
  const result = await db.query(
    `
      SELECT
        s.section_id,
        s.code           AS section_code,
        s.academic_year,
        c.class_id,
        c.name           AS class_name,
        c.year_level,
        c.subject_id     AS class_subject_id
      FROM sections s
      JOIN classes c
        ON c.class_id  = s.class_id
       AND c.tenant_id = s.tenant_id
      WHERE s.tenant_id       = $1
        AND s.section_id      = $2
        AND s.teacher_user_id = $3
        AND s.is_archived     = false
      LIMIT 1
    `,
    [tenantId, sectionId, teacherUserId]
  );

  if (result.rowCount === 0) {
    const err = new Error("Class not found");
    err.statusCode = 404;
    throw err;
  }

  return result.rows[0];
}

async function ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId) {
  const r = await db.query(
    `
      SELECT
        u.*,
        s.section_id,
        s.teacher_user_id
      FROM units u
      JOIN sections s
        ON s.section_id = u.section_id
       AND s.tenant_id  = u.tenant_id
      WHERE u.tenant_id = $1
        AND u.unit_id   = $2::uuid
        AND s.teacher_user_id = $3
      LIMIT 1
    `,
    [tenantId, unitId, teacherUserId]
  );

  if (r.rowCount === 0) {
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

/**
 * ✅ NEW: fetch school name from tenants using tenant_id
 * Your tenants table has: tenant_id, name, code, created_at
 */
async function getTenantSchoolName(db, tenantId) {
  try {
    const r = await db.query(
      `SELECT name FROM tenants WHERE tenant_id = $1::uuid LIMIT 1`,
      [tenantId]
    );
    return (r.rows?.[0]?.name || "").trim();
  } catch (e) {
    console.log("[UnitPDF] getTenantSchoolName failed", e?.message || e);
    return "";
  }
}

/**
 * Validate standard_code / strand_code exist in SUPERADMIN catalog view.
 */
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

    const strandCodes = Array.isArray(sel?.strand_codes)
      ? sel.strand_codes
      : [];
    for (const raw of strandCodes) {
      const stc = raw ? String(raw).trim() : null;
      if (!stc) continue;
      pairStd.push(sc);
      pairStr.push(stc);
    }
  }

  const uniqueStandards = [...new Set(standardCodes)];
  if (uniqueStandards.length === 0) return { ok: true };

  const foundStandards = await runAsTenant(
    db,
    superTenantId,
    schoolTenantId,
    async () =>
      db.query(
        `
        SELECT DISTINCT standard_code
        FROM v_admin_catalog_standards_strands
        WHERE standard_code = ANY($1::text[])
      `,
        [uniqueStandards]
      )
  );

  const foundSet = new Set(foundStandards.rows.map((r) => r.standard_code));
  for (const sc of uniqueStandards) {
    if (!foundSet.has(sc)) {
      const err = new Error(`Invalid standard_code: ${sc}`);
      err.statusCode = 400;
      throw err;
    }
  }

  if (pairStd.length > 0) {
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
            ON v.standard_code = p.standard_code
           AND v.strand_code   = p.strand_code
        `,
          [pairStd, pairStr]
        )
    );

    const pairKey = (a, b) => `${a}|||${b}`;
    const got = new Set(
      foundPairs.rows.map((r) => pairKey(r.standard_code, r.strand_code))
    );

    for (let idx = 0; idx < pairStd.length; idx++) {
      const key = pairKey(pairStd[idx], pairStr[idx]);
      if (!got.has(key)) {
        const err = new Error(
          `Invalid strand_code: ${pairStr[idx]} for standard_code: ${pairStd[idx]}`
        );
        err.statusCode = 400;
        throw err;
      }
    }
  }

  return { ok: true };
}

/**
 * ✅ PATHS (mounted at /teacher in index.js)
 */
const PATHS = {
  listUnits: ["/classes/:sectionId/units"],
  oneUnit: ["/units/:unitId"],
  createUnit: ["/classes/:sectionId/units"],
  updateUnit: ["/units/:unitId"],
  unitPdf: ["/units/:unitId/pdf"],
  regenPdf: ["/units/:unitId/pdf/regenerate"],
};

// -------------------------------
// ✅ S3 + PDF helpers
// -------------------------------

const UNIT_PDF_BUCKET =
  process.env.AWS_AVATAR_BUCKET || process.env.AWS_S3_BUCKET;
const UNIT_PDF_REGION = process.env.AWS_AVATAR_REGION || process.env.AWS_REGION;

const UNIT_PDF_DEBUG = String(process.env.UNIT_PDF_DEBUG || "") === "1";

// ✅ debug env once
console.log("[UnitPDF] ENV", {
  UNIT_PDF_BUCKET,
  UNIT_PDF_REGION,
  node: process.version,
  hasAccessKey: !!process.env.AWS_ACCESS_KEY_ID,
  hasSecretKey: !!process.env.AWS_SECRET_ACCESS_KEY,
  UNIT_PDF_DEBUG,
});

const s3 = new S3Client({
  region: UNIT_PDF_REGION,
});

// --------- AWS identity + list debug (safe, opt-in via UNIT_PDF_DEBUG=1) ---------

let didLogAwsIdentity = false;

function maskArn(arn) {
  if (!arn) return arn;
  return arn.slice(0, 18) + "..." + arn.slice(-12);
}

async function debugAwsIdentityOnce() {
  if (!UNIT_PDF_DEBUG) return;
  if (didLogAwsIdentity) return;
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

// run identity log once at startup if debug enabled
debugAwsIdentityOnce().catch(() => {});

// Professional PDF style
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

  // ✅ FIX: no "gap" (react-pdf flex gap is unreliable)
  row: { flexDirection: "row", width: "100%" },

  // ✅ FIX: hard widths + padding + separator so text never touches
  colLeft: {
    width: "50%",
    paddingRight: 10,
    flexShrink: 1,
  },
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
  bulletRow: {
    flexDirection: "row",
    marginBottom: 3,
    width: "100%",
  },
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

function asArray(v) {
  if (Array.isArray(v)) return v;
  if (v === null || v === undefined) return [];
  return [v];
}

function safeText(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);

  if (typeof v === "object") {
    const candidates = [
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

    if (candidates.length) return candidates[0];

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

  if (Array.isArray(x)) {
    return x
      .map((t) => safeText(t).trim())
      .filter(Boolean)
      .join(" — ");
  }

  const title = safeText(
    x.title || x.name || x.label || x.heading || x.topic
  ).trim();
  const text = safeText(
    x.text || x.value || x.description || x.details || x.prompt
  ).trim();

  const extraParts = [
    safeText(x.week).trim(),
    safeText(x.lesson).trim(),
    safeText(x.day).trim(),
    safeText(x.duration).trim(),
  ].filter(Boolean);

  if (title && text) return `${title} — ${text}`;
  if (title)
    return extraParts.length ? `${title} (${extraParts.join(", ")})` : title;
  if (text)
    return extraParts.length ? `${text} (${extraParts.join(", ")})` : text;
  return safeText(x).trim();
}

function BulletList({ items }) {
  const list = asArray(items)
    .flatMap((x) => (Array.isArray(x) ? x : [x]))
    .map(humanizeListItem)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (list.length === 0) {
    return React.createElement(Text, { style: pdfStyles.value }, "—");
  }

  return React.createElement(
    View,
    { style: pdfStyles.bulletList },
    ...list.map((t, idx) =>
      React.createElement(
        View,
        { key: `b-${idx}`, style: pdfStyles.bulletRow },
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

// ✅ Clean 2-column layout for react-pdf (no gap)
function TwoCol({ left, right }) {
  return React.createElement(
    View,
    { style: pdfStyles.row },
    React.createElement(View, { style: pdfStyles.colLeft }, left),
    React.createElement(View, { style: pdfStyles.colRight }, right)
  );
}

// ✅ UPDATED: accept schoolName prop and print it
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

  // Standards grouped by standard_code
  const standardsByStandard = new Map();
  for (const row of standards || []) {
    const sc = row?.standard_code || "UNKNOWN";
    if (!standardsByStandard.has(sc))
      standardsByStandard.set(sc, { std: row, strands: [] });
    if (row?.strand_code) standardsByStandard.get(sc).strands.push(row);
  }
  const standardsGroups = Array.from(standardsByStandard.values());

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
          standardsGroups.length === 0
            ? React.createElement(Text, { style: pdfStyles.value }, "—")
            : React.createElement(
                View,
                null,
                ...standardsGroups.map((g, idx) => {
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
                    strands.length === 0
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
          { style: [pdfStyles.box, { gap: 8 }] },
          React.createElement(Text, { style: pdfStyles.label }, "Before"),
          React.createElement(
            Text,
            { style: pdfStyles.value },
            safeText(reflections?.before) || "—"
          ),
          React.createElement(Text, { style: pdfStyles.label }, "During"),
          React.createElement(
            Text,
            { style: pdfStyles.value },
            safeText(reflections?.during) || "—"
          ),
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

/**
 * Stable key per unit
 */
function unitPdfKeyLatest({ tenantId, unitId }) {
  return `unit-plans/${tenantId}/${unitId}/latest.pdf`;
}

async function getUnitDocRow(db, tenantId, unitId) {
  const r = await db.query(
    `
      SELECT tenant_id, unit_id, s3_key, version, byte_size, etag, updated_at
      FROM unit_plan_documents
      WHERE tenant_id = $1::uuid
        AND unit_id = $2::uuid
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
      VALUES ($1::uuid, $2::uuid, $3::text, 1, $4::int, $5::text, now())
      ON CONFLICT (tenant_id, unit_id)
      DO UPDATE SET
        s3_key = EXCLUDED.s3_key,
        version = unit_plan_documents.version + 1,
        byte_size = EXCLUDED.byte_size,
        etag = EXCLUDED.etag,
        updated_at = now()
      RETURNING version
    `,
    [tenantId, unitId, s3Key, byteSize || null, etag || null]
  );
  return r.rows?.[0]?.version || 1;
}

function isNodeReadableStream(x) {
  return x && typeof x.pipe === "function" && typeof x.on === "function";
}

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

/**
 * ✅ HARD FIX:
 * @react-pdf/renderer may return:
 * - Buffer
 * - Uint8Array / ArrayBuffer
 * - PDFDocument / Readable stream (pipe-able)
 */
async function renderUnitPdfBuffer({ unit, standards, schoolName }) {
  const docEl = React.createElement(UnitPlanPdfDocument, {
    brandName: "SkoolHarbor",
    schoolName,
    unit,
    standards,
  });

  const instance = pdf(docEl);

  console.log("[UnitPDF] render start", {
    unitId: unit?.unit_id || null,
    title: unit?.title || null,
    hasToBuffer: typeof instance?.toBuffer === "function",
    hasToStream: typeof instance?.toStream === "function",
  });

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
      WHERE tenant_id = $1
        AND unit_id = $2::uuid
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

  if (standardCodes.length > 0) {
    const stdRes = await runAsTenant(db, superTenantId, tenantId, async () =>
      db.query(
        `
          SELECT DISTINCT ON (standard_code)
            standard_code,
            standard_title,
            standard_description,
            curriculum_name,
            curriculum_version,
            subject_code,
            subject_name
          FROM v_admin_catalog_standards_strands
          WHERE standard_code = ANY($1::text[])
          ORDER BY standard_code, curriculum_version DESC NULLS LAST
        `,
        [standardCodes]
      )
    );

    catalogStandards = stdRes.rows;

    if (strandCodes.length > 0) {
      const strRes = await runAsTenant(db, superTenantId, tenantId, async () =>
        db.query(
          `
            SELECT DISTINCT
              standard_code,
              strand_code,
              strand_title,
              strand_description
            FROM v_admin_catalog_standards_strands
            WHERE standard_code = ANY($1::text[])
              AND strand_code   = ANY($2::text[])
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

  const standardsEnriched = us.rows.map((row) => {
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

  return { unit, standards: standardsEnriched };
}

async function ensureLatestPdfAndPresign({
  db,
  tenantId,
  teacherUserId,
  unitId,
  force,
}) {
  if (!UNIT_PDF_BUCKET) {
    const err = new Error(
      "Missing AWS_AVATAR_BUCKET (or AWS_S3_BUCKET) in env"
    );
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

  // ✅ NEW: pull school name from tenants table (unit has tenant_id only)
  const schoolName = await getTenantSchoolName(db, tenantId);

  const existing = await getUnitDocRow(db, tenantId, unitId);

  const stableKey = existing?.s3_key || unitPdfKeyLatest({ tenantId, unitId });

  const s3ObjectExists = async () => {
    try {
      await s3.send(
        new HeadObjectCommand({ Bucket: UNIT_PDF_BUCKET, Key: stableKey })
      );
      return true;
    } catch (_) {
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
      })
    );

    if (UNIT_PDF_DEBUG) {
      await debugListPrefix(`unit-plans/${tenantId}/${unitId}/`);
    }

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

// =======================
// ROUTES
// =======================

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
          SELECT
            unit_id,
            section_id,
            title,
            academic_year,
            term_number,
            start_date,
            end_date,
            updated_at,
            created_at
          FROM units
          WHERE tenant_id  = $1
            AND section_id = $2::uuid
          ORDER BY COALESCE(updated_at, created_at) DESC NULLS LAST
        `,
        [tenantId, sectionId]
      );

      return { units: r.rows };
    });

    return res.json(payload);
  } catch (err) {
    console.error("❌ GET teacher/classes/:sectionId/units:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load units",
    });
  }
});

// ✅ REPLACE THIS WHOLE ROUTE BLOCK ONLY
router.get(PATHS.oneUnit, (req, res, next) => {
  // Allow TEACHER or STUDENT (read-only for students)
  const role = String(req.authUser?.role || "").toUpperCase();
  if (role === "STUDENT") return requireStudent(req, res, next);
  return requireTeacher(req, res, next);
}, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const role = String(req.authUser?.role || "").toUpperCase();
  const { unitId } = req.params;

  try {
    const payload = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      // ----------------------------
      // TEACHER: unchanged behavior
      // ----------------------------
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

      // ----------------------------
      // STUDENT: read-only gate
      // ----------------------------
      const studentId = req.authUser?.student_id;
      if (!studentId) {
        const err = new Error("Missing tenant_id/student_id");
        err.statusCode = 400;
        throw err;
      }

      // ✅ Ensure the unit exists AND the student is actively enrolled in its section
      const unitRes = await db.query(
        `
          SELECT
            u.*
          FROM units u
          JOIN enrollments e
            ON e.tenant_id  = u.tenant_id
           AND e.section_id = u.section_id
           AND e.student_id = $3::uuid
           AND e.status     = 'ACTIVE'
          WHERE u.tenant_id = $1::uuid
            AND u.unit_id   = $2::uuid
          LIMIT 1
        `,
        [tenantId, unitId, studentId]
      );

      if (unitRes.rowCount === 0) {
        const err = new Error("Unit not found");
        err.statusCode = 404;
        throw err;
      }

      const unit = unitRes.rows[0];

      // ✅ Load unit_standards (codes) then enrich from SUPERADMIN catalog view (same as teacher)
      const superTenantId = await getSuperAdminTenantId(db);

      const us = await db.query(
        `
          SELECT id, standard_code, strand_code
          FROM unit_standards
          WHERE tenant_id = $1
            AND unit_id   = $2::uuid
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

      if (standardCodes.length > 0) {
        const stdRes = await runAsTenant(db, superTenantId, tenantId, async () =>
          db.query(
            `
              SELECT DISTINCT ON (standard_code)
                standard_code,
                standard_title,
                standard_description,
                curriculum_name,
                curriculum_version,
                subject_code,
                subject_name
              FROM v_admin_catalog_standards_strands
              WHERE standard_code = ANY($1::text[])
              ORDER BY standard_code, curriculum_version DESC NULLS LAST
            `,
            [standardCodes]
          )
        );

        catalogStandards = stdRes.rows;

        if (strandCodes.length > 0) {
          const strRes = await runAsTenant(db, superTenantId, tenantId, async () =>
            db.query(
              `
                SELECT DISTINCT
                  standard_code,
                  strand_code,
                  strand_title,
                  strand_description
                FROM v_admin_catalog_standards_strands
                WHERE standard_code = ANY($1::text[])
                  AND strand_code   = ANY($2::text[])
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

      const standardsEnriched = us.rows.map((row) => {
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

      return { unit, standards: standardsEnriched };
    });

    return res.json(payload);
  } catch (err) {
    console.error("❌ GET teacher/units/:unitId (teacher|student):", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load unit plan",
    });
  }
});


router.post(PATHS.createUnit, requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  const body = req.body || {};
  const selections = body.selections || [];

  try {
    const payload = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId);
      await validateCatalogSelections(db, tenantId, selections);

      const insert = await db.query(
        `
          INSERT INTO units (
            tenant_id,
            section_id,
            title,
            academic_year,
            term_number,
            start_date,
            end_date,
            overview,
            unit_objectives,
            key_concepts,
            related_concepts,
            global_context,
            statement_of_inquiry,
            inquiry_questions,
            learning_experiences,
            resources,
            differentiation,
            planned_assessments,
            reflections
          )
          VALUES (
            $1::uuid,
            $2::uuid,
            $3::varchar,
            $4::text,
            $5::int,
            $6::date,
            $7::date,
            $8::text,
            $9::jsonb,
            $10::jsonb,
            $11::jsonb,
            $12::text,
            $13::text,
            $14::jsonb,
            $15::jsonb,
            $16::jsonb,
            $17::text,
            $18::jsonb,
            $19::jsonb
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

        if (strandCodes.length === 0) {
          await db.query(
            `
              INSERT INTO unit_standards (tenant_id, unit_id, standard_code, strand_code)
              VALUES ($1::uuid, $2::uuid, $3::text, NULL)
              ON CONFLICT DO NOTHING
            `,
            [tenantId, unitId, standardCode]
          );
        } else {
          for (const rawStrand of strandCodes) {
            const strandCode = rawStrand ? String(rawStrand).trim() : null;
            if (!strandCode) continue;

            await db.query(
              `
                INSERT INTO unit_standards (tenant_id, unit_id, standard_code, strand_code)
                VALUES ($1::uuid, $2::uuid, $3::text, $4::text)
                ON CONFLICT DO NOTHING
              `,
              [tenantId, unitId, standardCode, strandCode]
            );
          }
        }
      }

      return { ok: true, unit_id: unitId };
    });

    return res.json(payload);
  } catch (err) {
    console.error("❌ POST teacher/classes/:sectionId/units:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to create unit plan",
    });
  }
});

router.put(PATHS.updateUnit, requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  const body = req.body || {};
  const selections = body.selections || [];

  try {
    const payload = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId);
      await validateCatalogSelections(db, tenantId, selections);

      await db.query(
        `
          UPDATE units
          SET
            title                = $3::varchar,
            academic_year        = $4::text,
            term_number          = $5::int,
            start_date           = $6::date,
            end_date             = $7::date,
            overview             = $8::text,
            unit_objectives      = $9::jsonb,
            key_concepts         = $10::jsonb,
            related_concepts     = $11::jsonb,
            global_context       = $12::text,
            statement_of_inquiry = $13::text,
            inquiry_questions    = $14::jsonb,
            learning_experiences = $15::jsonb,
            resources            = $16::jsonb,
            differentiation      = $17::text,
            planned_assessments  = $18::jsonb,
            reflections          = $19::jsonb,
            updated_at           = NOW()
          WHERE tenant_id = $1
            AND unit_id   = $2::uuid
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
        `DELETE FROM unit_standards WHERE tenant_id = $1 AND unit_id = $2::uuid`,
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

        if (strandCodes.length === 0) {
          await db.query(
            `
              INSERT INTO unit_standards (tenant_id, unit_id, standard_code, strand_code)
              VALUES ($1::uuid, $2::uuid, $3::text, NULL)
              ON CONFLICT DO NOTHING
            `,
            [tenantId, unitId, standardCode]
          );
        } else {
          for (const rawStrand of strandCodes) {
            const strandCode = rawStrand ? String(rawStrand).trim() : null;
            if (!strandCode) continue;

            await db.query(
              `
                INSERT INTO unit_standards (tenant_id, unit_id, standard_code, strand_code)
                VALUES ($1::uuid, $2::uuid, $3::text, $4::text)
                ON CONFLICT DO NOTHING
              `,
              [tenantId, unitId, standardCode, strandCode]
            );
          }
        }
      }

      // ✅ ALWAYS regenerate + overwrite stable S3 key after update
      let pdfInfo = null;
      let pdfError = null;

      try {
        pdfInfo = await ensureLatestPdfAndPresign({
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

      return { ok: true, pdf: pdfInfo || null, pdfError };
    });

    return res.json(payload);
  } catch (err) {
    console.error("❌ PUT teacher/units/:unitId:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to update unit plan",
    });
  }
});

/**
 * ✅ PDF ENDPOINT
 *
 * - Default: 302 redirect to S3 presigned URL
 * - If ?json=1: returns JSON { url, s3_key, version, regenerated }
 */
router.get(PATHS.unitPdf, requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  try {
    const result = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      return await ensureLatestPdfAndPresign({
        db,
        tenantId,
        teacherUserId,
        unitId,
        force: false,
      });
    });

    if (String(req.query?.json || "") === "1") {
      return res.json(result);
    }

    res.setHeader("Cache-Control", "no-store");
    return res.redirect(302, result.url);
  } catch (err) {
    console.error("❌ GET teacher/units/:unitId/pdf:", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to generate/fetch unit PDF",
    });
  }
});

/**
 * POST regenerate PDF (always overwrites latest.pdf)
 * - Returns JSON by default
 * - If ?redirect=1, redirects to PDF
 */
router.post(PATHS.regenPdf, requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  try {
    const result = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      return await ensureLatestPdfAndPresign({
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
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to regenerate unit PDF",
    });
  }
});

// =======================
// TASKS (tied to Units)
// =======================

function assertTaskType(type) {
  const t = String(type || "").toUpperCase().trim();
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
  // Column is timestamp WITHOUT time zone. ISO string is fine; pg parses it.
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

/**
 * Unit Planning stores unit_standards as standard_code / strand_code.
 * Tasks store standard_id / strand_id.
 *
 * So we validate/resolve ids by joining:
 *   unit_standards.(standard_code, strand_code) -> standards.code / strands.code
 */

/**
 * Return all allowed (standard_id, strand_id) pairs for a unit by joining codes => ids.
 * Note: strand_id can be NULL when unit_standards.strand_code is NULL.
 */
async function getAllowedStandardStrandPairsForUnit(db, tenantId, unitId) {
  const r = await db.query(
    `
    SELECT
      s.standard_id,
      st.strand_id
    FROM unit_standards us
    JOIN standards s
      ON s.tenant_id = us.tenant_id
     AND s.code      = us.standard_code
    LEFT JOIN strands st
      ON st.tenant_id = us.tenant_id
     AND st.code      = us.strand_code
     AND st.standard_id = s.standard_id
    WHERE us.tenant_id = $1::uuid
      AND us.unit_id   = $2::uuid
    `,
    [tenantId, unitId]
  );

  return r.rows || [];
}

/**
 * Pick a default standard/strand for a task when frontend does not provide one.
 * Strategy:
 * - If there is at least one allowed standard_id, pick the first one.
 * - Prefer a row with strand_id NULL (standard-only) if present; else just pick first row.
 */
async function resolveDefaultStandardStrandForTask(db, tenantId, unitId) {
  const pairs = await getAllowedStandardStrandPairsForUnit(db, tenantId, unitId);
  if (!pairs.length) return { standard_id: null, strand_id: null };

  const preferStandardOnly = pairs.find((p) => p.standard_id && !p.strand_id);
  if (preferStandardOnly) return { standard_id: preferStandardOnly.standard_id, strand_id: null };

  const first = pairs[0];
  return {
    standard_id: first?.standard_id || null,
    strand_id: first?.strand_id || null,
  };
}

/**
 * Validate that the given (standard_id, strand_id) is allowed for this unit.
 * Uses unit_standards codes joined into ids.
 */
async function ensureStandardStrandAllowedForUnitById(db, tenantId, unitId, standardId, strandId) {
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
    JOIN standards s
      ON s.tenant_id = us.tenant_id
     AND s.code      = us.standard_code
    LEFT JOIN strands st
      ON st.tenant_id   = us.tenant_id
     AND st.code        = us.strand_code
     AND st.standard_id = s.standard_id
    WHERE us.tenant_id = $1::uuid
      AND us.unit_id   = $2::uuid
      AND s.standard_id = $3::uuid
      AND (
        $4::uuid IS NULL
        OR st.strand_id = $4::uuid
      )
    LIMIT 1
    `,
    [tenantId, unitId, standardId, strandId]
  );

  if (r.rowCount === 0) {
    const err = new Error("Selected standard/strand is not attached to this unit.");
    err.statusCode = 400;
    throw err;
  }

  return true;
}

/**
 * Resolve standard_id / strand_id from incoming payload:
 * - If provided, validate they exist in tenant standards/strands tables
 * - If not provided, return {undefined} to indicate “not touched”
 */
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

  // If both explicitly null/empty, treat as clearing
  if (!sid && !trid) return { standard_id: null, strand_id: null };

  // Validate standard exists
  if (sid) {
    const s = await db.query(
      `SELECT 1 FROM standards WHERE tenant_id = $1::uuid AND standard_id = $2::uuid LIMIT 1`,
      [tenantId, sid]
    );
    if (s.rowCount === 0) {
      const err = new Error("standard_id not found.");
      err.statusCode = 400;
      throw err;
    }
  }

  // Validate strand belongs to standard
  if (sid && trid) {
    const st = await db.query(
      `
      SELECT 1
      FROM strands x
      WHERE x.tenant_id = $1::uuid
        AND x.strand_id = $2::uuid
        AND x.standard_id = $3::uuid
      LIMIT 1
      `,
      [tenantId, trid, sid]
    );
    if (st.rowCount === 0) {
      const err = new Error("strand_id not found or does not belong to standard_id.");
      err.statusCode = 400;
      throw err;
    }
  }

  return { standard_id: sid, strand_id: trid };
}

/**
 * GET /teacher/units/:unitId/tasks
 * List tasks for a unit (teacher-owned)
 */
router.get("/units/:unitId/tasks", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const unit = await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId);

      const r = await db.query(
        `
        SELECT
          t.task_id,
          t.unit_id,
          t.section_id,
          t.title,
          t.type,
          t.due_at,
          t.weight,
          t.standard_id,
          t.strand_id,
          s.code  AS standard_code,
          st.code AS strand_code,
          t.description,
          t.allow_dropbox_submission,
          t.created_at
        FROM tasks t
        LEFT JOIN standards s
          ON s.standard_id = t.standard_id
         AND s.tenant_id   = t.tenant_id
        LEFT JOIN strands st
          ON st.strand_id = t.strand_id
         AND st.tenant_id = t.tenant_id
        WHERE t.tenant_id  = $1::uuid
          AND t.unit_id    = $2::uuid
          AND t.section_id = $3::uuid
        ORDER BY
          (t.due_at IS NULL) ASC,
          t.due_at ASC,
          t.created_at DESC
        `,
        [tenantId, unit.unit_id, unit.section_id]
      );

      return { unit_id: unit.unit_id, section_id: unit.section_id, tasks: r.rows };
    });

    return res.json(out);
  } catch (err) {
    console.error("[Tasks] list error", err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to list tasks" });
  }
});

/**
 * POST /teacher/units/:unitId/tasks
 * Create a task tied to unit; section_id is forced to unit.section_id
 *
 * ✅ Standard/Strand are NOT editable in task page.
 * - If frontend does not send standard_id/strand_id, backend selects a valid default from Unit attachments.
 */
router.post("/units/:unitId/tasks", requireTeacher, express.json({ limit: "2mb" }), async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId } = req.params;

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const unit = await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId);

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

      // If caller provided ids, validate and ensure allowed.
      // If caller did NOT provide ids, auto-pick a safe default from unit attachments.
      let standard_id = null;
      let strand_id = null;

      const resolved = await resolveStandardAndStrandIds(db, tenantId, body);

      if (resolved.standard_id === undefined && resolved.strand_id === undefined) {
        // not provided => default
        const def = await resolveDefaultStandardStrandForTask(db, tenantId, unit.unit_id);
        standard_id = def.standard_id;
        strand_id = def.strand_id;
      } else {
        // explicitly provided (may be null to clear)
        standard_id = resolved.standard_id;
        strand_id = resolved.strand_id;

        if (standard_id || strand_id) {
          await ensureStandardStrandAllowedForUnitById(db, tenantId, unit.unit_id, standard_id, strand_id);
        }
      }

      const ins = await db.query(
        `
        INSERT INTO tasks (
          tenant_id,
          unit_id,
          section_id,
          title,
          type,
          due_at,
          weight,
          standard_id,
          strand_id,
          description,
          allow_dropbox_submission
        )
        VALUES (
          $1::uuid,
          $2::uuid,
          $3::uuid,
          $4::text,
          $5::text,
          $6::timestamp,
          $7::numeric,
          $8::uuid,
          $9::uuid,
          $10::text,
          $11::bool
        )
        RETURNING
          task_id,
          tenant_id,
          unit_id,
          section_id,
          title,
          type,
          due_at,
          weight,
          standard_id,
          strand_id,
          description,
          allow_dropbox_submission,
          created_at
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
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to create task" });
  }
});

/**
 * PUT /teacher/units/:unitId/tasks/:taskId
 * Update a task (still tied to unit; section_id cannot be changed)
 *
 * ✅ Only updates standard/strand if explicitly provided in payload.
 * ✅ If not provided, keeps existing values.
 */
router.put(
  "/units/:unitId/tasks/:taskId",
  requireTeacher,
  express.json({ limit: "2mb" }),
  async (req, res) => {
    const db = req.db;
    if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

    const tenantId = getTenantId(req);
    const teacherUserId = getCurrentUserId(req);
    const { unitId, taskId } = req.params;

    try {
      const out = await withTx(db, async () => {
        await setRlsTenantLocal(db, tenantId);

        const unit = await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId);

        const existing = await db.query(
          `
          SELECT task_id, unit_id, section_id
          FROM tasks
          WHERE tenant_id = $1::uuid
            AND task_id   = $2::uuid
            AND unit_id   = $3::uuid
            AND section_id= $4::uuid
          LIMIT 1
          `,
          [tenantId, taskId, unit.unit_id, unit.section_id]
        );

        if (existing.rowCount === 0) {
          const err = new Error("Task not found for this unit.");
          err.statusCode = 404;
          throw err;
        }

        const body = req.body || {};

        const title = body.title !== undefined ? String(body.title || "").trim() : undefined;
        if (title !== undefined && !title) {
          const err = new Error("title cannot be empty.");
          err.statusCode = 400;
          throw err;
        }

        const type = body.type !== undefined ? assertTaskType(body.type) : undefined;
        const weight = body.weight !== undefined ? toNumericWeight(body.weight) : undefined;
        const dueAt = body.due_at !== undefined ? parseDueAt(body.due_at) : undefined;

        const description =
          body.description !== undefined
            ? body.description === null
              ? null
              : String(body.description)
            : undefined;

        const allowDropbox =
          body.allow_dropbox_submission !== undefined ? toBoolean(body.allow_dropbox_submission) : undefined;

        const standardStrandTouched =
          body.standard_id !== undefined || body.strand_id !== undefined;

        let standard_id = undefined;
        let strand_id = undefined;

        if (standardStrandTouched) {
          const resolved = await resolveStandardAndStrandIds(db, tenantId, body);
          standard_id = resolved.standard_id; // may be null
          strand_id = resolved.strand_id;     // may be null

          if (standard_id || strand_id) {
            await ensureStandardStrandAllowedForUnitById(db, tenantId, unit.unit_id, standard_id, strand_id);
          }
        }

        const upd = await db.query(
          `
          UPDATE tasks
          SET
            title       = COALESCE($5::text, title),
            type        = COALESCE($6::text, type),
            due_at      = CASE WHEN $7::text IS NULL THEN due_at ELSE $7::timestamp END,
            weight      = COALESCE($8::numeric, weight),

            standard_id = CASE WHEN $9::bool THEN $10::uuid ELSE standard_id END,
            strand_id   = CASE WHEN $9::bool THEN $11::uuid ELSE strand_id END,

            description = CASE WHEN $12::bool THEN $13::text ELSE description END,
            allow_dropbox_submission = CASE WHEN $14::bool THEN $15::bool ELSE allow_dropbox_submission END
          WHERE tenant_id = $1::uuid
            AND task_id   = $2::uuid
            AND unit_id   = $3::uuid
            AND section_id= $4::uuid
          RETURNING
            task_id,
            tenant_id,
            unit_id,
            section_id,
            title,
            type,
            due_at,
            weight,
            standard_id,
            strand_id,
            description,
            allow_dropbox_submission,
            created_at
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

        if (upd.rowCount === 0) {
          const err = new Error("Task update failed.");
          err.statusCode = 500;
          throw err;
        }

        return upd.rows[0];
      });

      return res.json(out);
    } catch (err) {
      console.error("[Tasks] update error", err);
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to update task" });
    }
  }
);

/**
 * DELETE /teacher/units/:unitId/tasks/:taskId
 */
router.delete("/units/:unitId/tasks/:taskId", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { unitId, taskId } = req.params;

  try {
    await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      const unit = await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, unitId);

      const del = await db.query(
        `
        DELETE FROM tasks
        WHERE tenant_id = $1::uuid
          AND task_id   = $2::uuid
          AND unit_id   = $3::uuid
          AND section_id= $4::uuid
        `,
        [tenantId, taskId, unit.unit_id, unit.section_id]
      );

      if (del.rowCount === 0) {
        const err = new Error("Task not found for this unit.");
        err.statusCode = 404;
        throw err;
      }
    });

    return res.json({ ok: true });
  } catch (err) {
    console.error("[Tasks] delete error", err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to delete task" });
  }
});

/**
 * GET /teacher/tasks/:taskId
 * Read a single task, ensuring it belongs to a unit owned by teacher.
 */
router.get("/tasks/:taskId", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { taskId } = req.params;

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      // Load task basics (tenant scoped)
      const t = await db.query(
        `
        SELECT
          task_id,
          tenant_id,
          unit_id,
          section_id,
          title,
          type,
          due_at,
          weight,
          standard_id,
          strand_id,
          description,
          allow_dropbox_submission,
          created_at
        FROM tasks
        WHERE tenant_id = $1::uuid
          AND task_id   = $2::uuid
        LIMIT 1
        `,
        [tenantId, taskId]
      );

      if (t.rowCount === 0) {
        const err = new Error("Task not found.");
        err.statusCode = 404;
        throw err;
      }

      const task = t.rows[0];

      // Ensure teacher owns the unit that this task belongs to
      // (this is the security gate)
      await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, task.unit_id);

      // Enrich with codes + unit title (nice for UI)
      const enrich = await db.query(
        `
        SELECT
          t.task_id,
          t.unit_id,
          u.title AS unit_title,
          t.section_id,
          t.title,
          t.type,
          t.due_at,
          t.weight,
          t.standard_id,
          t.strand_id,
          s.code  AS standard_code,
          st.code AS strand_code,
          t.description,
          t.allow_dropbox_submission,
          t.created_at
        FROM tasks t
        LEFT JOIN units u
          ON u.tenant_id = t.tenant_id
         AND u.unit_id   = t.unit_id
        LEFT JOIN standards s
          ON s.standard_id = t.standard_id
         AND s.tenant_id   = t.tenant_id
        LEFT JOIN strands st
          ON st.strand_id = t.strand_id
         AND st.tenant_id = t.tenant_id
        WHERE t.tenant_id = $1::uuid
          AND t.task_id   = $2::uuid
        LIMIT 1
        `,
        [tenantId, taskId]
      );

      return enrich.rows[0] || task;
    });

    return res.json(out);
  } catch (err) {
    console.error("[Tasks] read-one error", err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to load task" });
  }
});

/* =========================================================
   ✅ NEW: SECTION ROSTER (ALWAYS RETURNS STUDENTS)
   ========================================================= */

/**
 * GET /teacher/classes/:sectionId/roster
 *
 * This returns the ACTIVE enrollment roster regardless of timetable/day.
 * Perfect for Task Dropbox lists (you always want students).
 */
router.get("/classes/:sectionId/roster", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { sectionId } = req.params;

  try {
    await setCurrentTenant(db, tenantId);

    const section = await ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId);

    const studentsResult = await db.query(
      `
        SELECT
          s.student_id,
          COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name,
          u.first_name,
          u.last_name,
          u.avatar_url,
          u.email,
          s.student_no,
          s.year_level,
          e.status AS enrollment_status
        FROM enrollments e
        JOIN students s
          ON s.student_id = e.student_id
         AND s.tenant_id  = e.tenant_id
        LEFT JOIN users u
          ON u.user_id    = s.user_id
         AND u.tenant_id  = s.tenant_id
        WHERE e.tenant_id  = $1::uuid
          AND e.section_id = $2::uuid
          AND e.status     = 'ACTIVE'
        ORDER BY
          COALESCE(u.full_name, s.student_no),
          s.student_no
      `,
      [tenantId, sectionId]
    );

    return res.json({
      section,
      students: studentsResult.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching class roster:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "Failed to load roster" });
  }
});

/* =========================
   S3 HELPERS (same env pattern as student.js)
   ========================= */

function sanitizeFilename(name) {
  const raw = String(name || "file").trim() || "file";
  return raw
    .replace(/[/\\]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/[^\w.\- ()]/g, "_")
    .slice(0, 180);
}

function getSubmissionBucket() {
  // Matches your student.js design: same bucket as unit plans
  return process.env.AWS_AVATAR_BUCKET || "";
}

function getSubmissionRegion() {
  return process.env.AWS_AVATAR_REGION || "us-east-1";
}

let _s3Teacher = null;
function getS3Teacher() {
  if (_s3Teacher) return _s3Teacher;

  const region = getSubmissionRegion();
  const bucket = getSubmissionBucket();

  _s3Teacher = new S3Client({ region });

  console.log("[teacher/submissions] S3 client init", {
    region,
    bucket: bucket || "(missing)",
  });

  return _s3Teacher;
}

/**
 * ✅ Sign S3 GetObject URL with a chosen Content-Disposition:
 * - disposition="inline"     -> browser preview/open (PDF/images) when possible
 * - disposition="attachment" -> force download
 */
async function signSubmissionUrl({ bucket, key, fileName, contentType, disposition }) {
  const s3 = getS3Teacher();
  const safeName = sanitizeFilename(fileName || "submission");
  const disp = disposition === "inline" ? "inline" : "attachment";

  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: contentType || "application/octet-stream",
      ResponseContentDisposition: `${disp}; filename="${safeName}"`,
    }),
    { expiresIn: 60 * 10 }
  );

  return url;
}

/**
 * GET /teacher/tasks/:taskId/submissions/all
 * ✅ Now reads from task_submissions (student upload table)
 * ✅ Returns both "open" (inline) and "download" (attachment) signed URLs per file
 */
router.get("/tasks/:taskId/submissions/all", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const tenantId = getTenantId(req);
  const teacherUserId = getCurrentUserId(req);
  const { taskId } = req.params;

  try {
    const out = await withTx(db, async () => {
      await setRlsTenantLocal(db, tenantId);

      // 1) Load task
      const t = await db.query(
        `
        SELECT task_id, unit_id, section_id, allow_dropbox_submission, due_at
        FROM tasks
        WHERE tenant_id = $1::uuid
          AND task_id   = $2::uuid
        LIMIT 1
        `,
        [tenantId, taskId]
      );

      if (t.rowCount === 0) {
        const err = new Error("Task not found.");
        err.statusCode = 404;
        throw err;
      }

      const task = t.rows[0];

      // 2) Security gate (your existing guard)
      // NOTE: if unit_id can be NULL for some tasks, you should gate by section ownership too.
      await ensureTeacherOwnsUnit(db, tenantId, teacherUserId, task.unit_id);

      // 3) Roster + ALL submissions + grades
      const r = await db.query(
        `
        WITH roster AS (
          SELECT
            s.student_id,
            s.student_no,
            s.year_level,
            COALESCE(u.full_name, CONCAT('Student ', s.student_no)) AS full_name,
            u.first_name,
            u.last_name,
            u.avatar_url,
            u.email
          FROM enrollments e
          JOIN students s
            ON s.tenant_id  = e.tenant_id
           AND s.student_id = e.student_id
          LEFT JOIN users u
            ON u.tenant_id = s.tenant_id
           AND u.user_id   = s.user_id
          WHERE e.tenant_id  = $1::uuid
            AND e.section_id = $2::uuid
            AND COALESCE(e.status, 'ACTIVE') = 'ACTIVE'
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
            grade_id, student_id, task_id, score_raw, score_scaled, feedback, graded_at
          FROM grades
          WHERE tenant_id = $1::uuid
            AND task_id   = $3::uuid
        )
        SELECT
          ro.student_id,
          ro.student_no,
          ro.year_level,
          ro.full_name,
          ro.first_name,
          ro.last_name,
          ro.avatar_url,
          ro.email,

          s.submission_id,
          s.submitted_at,
          s.file_key,
          s.file_name,
          s.file_size,
          s.content_type,
          s.is_locked,

          g.grade_id,
          g.score_raw,
          g.score_scaled,
          g.feedback,
          g.graded_at

        FROM roster ro
        LEFT JOIN subs s
          ON s.student_id = ro.student_id
        LEFT JOIN g
          ON g.student_id = ro.student_id
         AND g.task_id    = $3::uuid
        ORDER BY
          ro.full_name,
          ro.student_no,
          s.submitted_at DESC NULLS LAST
        `,
        [tenantId, task.section_id, task.task_id]
      );

      const bucket = getSubmissionBucket();
      const region = getSubmissionRegion();

      // 4) Group per student + sign URLs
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

            // grade (optional)
            grade_id: row.grade_id ?? null,
            score_raw: row.score_raw ?? null,
            score_scaled: row.score_scaled ?? null,
            feedback: row.feedback ?? null,
            graded_at: row.graded_at ?? null,

            history: [],
            annotation_count: 0,
          });
        }

        if (row.submission_id) {
          let openUrl = null;
          let downloadUrl = null;

          if (!bucket) {
            console.warn("[teacher/submissions] missing bucket env AWS_AVATAR_BUCKET");
          } else if (row.file_key) {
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
              console.warn("[teacher/submissions] sign url failed", {
                submission_id: row.submission_id,
                key: row.file_key,
                err: e?.message,
              });
              openUrl = null;
              downloadUrl = null;
            }
          }

          byStudent.get(sid).history.push({
            submission_id: row.submission_id,
            submitted_at: row.submitted_at || null,
            is_locked: row.is_locked === true,
            files: row.file_key
              ? [
                  {
                    // ✅ NEW: separate URLs for open vs download
                    file_open_url: openUrl,
                    file_download_url: downloadUrl,

                    // ✅ Keep a legacy-ish field so your current UI doesn't break
                    // (it will now behave like "open"/inline by default)
                    file_url: openUrl || downloadUrl,

                    file_name: row.file_name || "Submission File",
                    file_size: row.file_size ?? null,
                    content_type: row.content_type ?? null,
                    file_key: row.file_key,
                  },
                ]
              : [],
          });
        }
      }

      console.log("[teacher/submissions/all] ok", {
        tenantId,
        taskId,
        section_id: task.section_id,
        bucket: bucket || "(missing)",
        region,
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
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to load submissions",
    });
  }
});

export default router;
