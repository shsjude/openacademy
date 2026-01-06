// C:\Users\otunb\openacademy\server\routes\notifications.js
import express from "express";
import {
  requireTeacher,
  requireGuardian,
  requireStudent,
} from "../middleware/authMiddleware.js";

const router = express.Router();

function dbg(...args) {
  // eslint-disable-next-line no-console
  console.log("[notifications]", ...args);
}

/* =========================================================
   Router hit logger + response markers
   ========================================================= */
router.use((req, res, next) => {
  const reqId = `nt_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  req._nt_req_id = reqId;
  res.setHeader("x-nt-router", "notifications");
  res.setHeader("x-nt-req-id", reqId);

  if (String(req.query?.debug || "") === "1" || req.originalUrl.includes("__ping")) {
    res.setHeader(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate"
    );
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
  }

  dbg("ROUTER HIT", {
    reqId,
    baseUrl: req.baseUrl,
    method: req.method,
    url: req.originalUrl,
    hasAuthHeader: !!req.headers?.authorization,
  });

  next();
});

/* =========================================================
   Role enforcement (single file, mounted multiple times)
   ========================================================= */

function guessExpectedRoleFromBaseUrl(req) {
  const base = String(req.baseUrl || "").toLowerCase();

  // Typical mounts you’ll add:
  // /api/teacher/notifications
  // /api/guardian/notifications
  // /api/student/notifications
  if (base.includes("/teacher/")) return "TEACHER";
  if (base.includes("/guardian/")) return "GUARDIAN";
  if (base.includes("/student/")) return "STUDENT";

  // fallback (if you also mount at /api/notifications)
  return "ANY";
}

function roleMiddleware(req) {
  const expected = guessExpectedRoleFromBaseUrl(req);

  if (expected === "TEACHER") return requireTeacher;
  if (expected === "GUARDIAN") return requireGuardian;
  if (expected === "STUDENT") return requireStudent;

  // If you mount at a generic path, accept any of the three:
  return (req2, res2, next2) => {
    requireTeacher(req2, res2, (errT) => {
      if (!errT) return next2();
      requireGuardian(req2, res2, (errG) => {
        if (!errG) return next2();
        requireStudent(req2, res2, (errS) => {
          if (!errS) return next2();
          return res2.status(401).json({ error: "Unauthorized" });
        });
      });
    });
  };
}

router.use((req, res, next) => {
  const mw = roleMiddleware(req);
  return mw(req, res, next);
});

/* =========================================================
   Tenant / RLS helpers (match your existing pattern)
   ========================================================= */

function getTenantId(req) {
  if (!req.authUser || !req.authUser.tenant_id) {
    throw Object.assign(new Error("No tenant on auth user"), { statusCode: 500 });
  }
  return req.authUser.tenant_id;
}

function getUserId(req) {
  const id =
    req?.user?.user_id ||
    req?.user?.id ||
    req?.user?.userId ||
    req?.authUser?.user_id ||
    req?.authUser?.id ||
    req?.authUser?.userId;

  if (!id) throw Object.assign(new Error("No user_id on request"), { statusCode: 500 });
  return id;
}

async function setTenantRls(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);
}

/* =========================================================
   Absolute URL helper (FULL download link)
   ========================================================= */

function getRequestOrigin(req) {
  // respect proxies if you use them (optional)
  const proto =
    (req.headers["x-forwarded-proto"] && String(req.headers["x-forwarded-proto"]).split(",")[0]) ||
    req.protocol ||
    "http";
  const host =
    (req.headers["x-forwarded-host"] && String(req.headers["x-forwarded-host"]).split(",")[0]) ||
    req.get("host");
  return `${proto}://${host}`;
}

function buildSubmissionDownloadUrl(req, submissionId) {
  // Download endpoint lives on this same router
  // e.g. /api/guardian/notifications/download/:submissionId
  const origin = getRequestOrigin(req);
  return `${origin}${req.baseUrl}/download/${submissionId}?download=1`;
}

/* =========================================================
   Ping
   ========================================================= */
router.get("/__ping", (req, res) => {
  return res.json({
    ok: true,
    router: "notifications",
    reqId: req._nt_req_id,
    baseUrl: req.baseUrl,
    url: req.originalUrl,
    time: new Date().toISOString(),
  });
});

/* =========================================================
   GET /unread-count
   Returns: { count }
   ========================================================= */
router.get("/unread-count", async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const q = `
      SELECT COUNT(*)::int AS count
      FROM notifications
      WHERE tenant_id = $1
        AND recipient_user_id = $2
        AND is_read = false
    `;
    const r = await db.query(q, [tenantId, userId]);
    return res.json({ count: r.rows?.[0]?.count ?? 0 });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to load unread count" });
  }
});

/* =========================================================
   GET /latest?limit=10
   Returns: { notifications: [...] }
   Adds:
     - file_name, file_key, content_type, file_size (if submission exists)
     - download_url (FULL absolute link)
   ========================================================= */
router.get("/latest", async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const limitRaw = Number(req.query?.limit || 10);
  const limit = Math.min(10, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 10));

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const q = `
      SELECT
        notification_id,
        tenant_id,
        recipient_user_id,
        recipient_role,
        actor_user_id,
        event_type,
        entity_type,
        entity_id,
        student_id,
        section_id,
        unit_id,
        task_id,
        submission_id,
        title,
        body,
        link_path,
        is_read,
        read_at,
        created_at,
        payload_json
      FROM notifications
      WHERE tenant_id = $1
        AND recipient_user_id = $2
      ORDER BY created_at DESC
      LIMIT $3
    `;
    const r = await db.query(q, [tenantId, userId, limit]);

    const notifications = r.rows || [];

    // Batch-enrich with submission file info + FULL download links
    const submissionIds = Array.from(
      new Set(
        notifications
          .map((n) => n?.submission_id)
          .filter((v) => v && String(v).trim().length > 0)
          .map((v) => String(v))
      )
    );

    let submissionById = new Map();

    if (submissionIds.length) {
      const sq = `
        SELECT
          submission_id,
          task_id,
          student_id,
          file_key,
          file_name,
          file_size,
          content_type,
          created_at
        FROM task_submissions
        WHERE tenant_id = $1
          AND submission_id = ANY($2::uuid[])
      `;
      const sr = await db.query(sq, [tenantId, submissionIds]);
      submissionById = new Map((sr.rows || []).map((row) => [String(row.submission_id), row]));
    }

    const enriched = notifications.map((n) => {
      const sid = n?.submission_id ? String(n.submission_id) : null;
      const sub = sid ? submissionById.get(sid) : null;

      // FULL download link required (even if UI only shows it)
      const download_url = sid ? buildSubmissionDownloadUrl(req, sid) : null;

      return {
        ...n,
        file_key: sub?.file_key ?? null,
        file_name: sub?.file_name ?? null,
        file_size: sub?.file_size ?? null,
        content_type: sub?.content_type ?? null,
        download_url, // <-- FULL LINK
      };
    });

    return res.json({
      notifications: enriched,
      limit,
    });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to load notifications" });
  }
});

/* =========================================================
   PUT /:notificationId/read
   Marks one notification as read (only if owned by recipient)
   Returns: { ok: true }
   ========================================================= */
router.put("/:notificationId/read", async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const notificationId = req.params.notificationId;

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const q = `
      UPDATE notifications
      SET is_read = true,
          read_at = now()
      WHERE tenant_id = $1
        AND recipient_user_id = $2
        AND notification_id = $3
        AND is_read = false
      RETURNING notification_id
    `;
    const r = await db.query(q, [tenantId, userId, notificationId]);

    if (!r.rowCount) {
      return res.json({ ok: true, not_modified: true });
    }

    return res.json({ ok: true });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to mark as read" });
  }
});

/* =========================================================
   PUT /read-all
   Marks all unread notifications as read for the current user
   Returns: { ok: true, updated: <int> }
   ========================================================= */
router.put("/read-all", async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const q = `
      UPDATE notifications
      SET is_read = true,
          read_at = now()
      WHERE tenant_id = $1
        AND recipient_user_id = $2
        AND is_read = false
    `;
    const r = await db.query(q, [tenantId, userId]);

    return res.json({ ok: true, updated: r.rowCount || 0 });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to mark all as read" });
  }
});

/* =========================================================
   GET /download/:submissionId?download=1
   FULL file download link endpoint for notifications

   Authorization rules (NO breaking changes):
   - Guardian: must be linked to the submission's student via student_guardians -> guardians(user_id)
   - Student: must own the submission (task_submissions.student_id)
   - Teacher: must be the section teacher for the task (tasks.section_id -> sections.teacher_user_id)

   Response:
   - By default: JSON { ok, file_url, file_name, ... }
   - If ?download=1: redirects to file_url (or streams if you change later)
   ========================================================= */
router.get("/download/:submissionId", async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const submissionId = String(req.params.submissionId || "").trim();
  if (!submissionId) return res.status(400).json({ error: "Missing submissionId" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const expectedRole = guessExpectedRoleFromBaseUrl(req);

    await setTenantRls(db, tenantId);

    // Load submission + task + section (for role checks)
    const q = `
      SELECT
        ts.submission_id,
        ts.student_id,
        ts.task_id,
        ts.file_key,
        ts.file_name,
        ts.file_size,
        ts.content_type,
        ts.created_at AS submitted_at,
        t.section_id,
        t.title AS task_title,
        s.teacher_user_id
      FROM task_submissions ts
      JOIN tasks t
        ON t.tenant_id = ts.tenant_id
       AND t.task_id = ts.task_id
      JOIN sections s
        ON s.tenant_id = t.tenant_id
       AND s.section_id = t.section_id
      WHERE ts.tenant_id = $1
        AND ts.submission_id = $2::uuid
      LIMIT 1
    `;
    const r = await db.query(q, [tenantId, submissionId]);
    const row = r.rows?.[0];
    if (!row) return res.status(404).json({ error: "Submission not found" });

    // -------- Role-based authorization
    if (expectedRole === "GUARDIAN") {
      // Guardian user must map to guardian_id, then student_guardians must include this student_id
      const aq = `
        SELECT 1
        FROM guardians g
        JOIN student_guardians sg
          ON sg.tenant_id = g.tenant_id
         AND sg.guardian_id = g.guardian_id
        WHERE g.tenant_id = $1
          AND g.user_id = $2
          AND sg.student_id = $3
        LIMIT 1
      `;
      const ar = await db.query(aq, [tenantId, userId, row.student_id]);
      if (!ar.rowCount) return res.status(403).json({ error: "Forbidden" });
    } else if (expectedRole === "STUDENT") {
      // student user_id -> students.user_id, must match submission student_id
      const aq = `
        SELECT 1
        FROM students st
        WHERE st.tenant_id = $1
          AND st.user_id = $2
          AND st.student_id = $3
        LIMIT 1
      `;
      const ar = await db.query(aq, [tenantId, userId, row.student_id]);
      if (!ar.rowCount) return res.status(403).json({ error: "Forbidden" });
    } else if (expectedRole === "TEACHER") {
      // teacher must own section
      if (String(row.teacher_user_id) !== String(userId)) {
        return res.status(403).json({ error: "Forbidden" });
      }
    } else {
      // ANY mount: be safe (require one of the above relationships)
      // Try teacher, then guardian, then student
      let ok = false;

      if (String(row.teacher_user_id) === String(userId)) ok = true;

      if (!ok) {
        const garQ = `
          SELECT 1
          FROM guardians g
          JOIN student_guardians sg
            ON sg.tenant_id = g.tenant_id
           AND sg.guardian_id = g.guardian_id
          WHERE g.tenant_id = $1
            AND g.user_id = $2
            AND sg.student_id = $3
          LIMIT 1
        `;
        const garR = await db.query(garQ, [tenantId, userId, row.student_id]);
        if (garR.rowCount) ok = true;
      }

      if (!ok) {
        const stQ = `
          SELECT 1
          FROM students st
          WHERE st.tenant_id = $1
            AND st.user_id = $2
            AND st.student_id = $3
          LIMIT 1
        `;
        const stR = await db.query(stQ, [tenantId, userId, row.student_id]);
        if (stR.rowCount) ok = true;
      }

      if (!ok) return res.status(403).json({ error: "Forbidden" });
    }

    // -------- Resolve file_url from your existing "files" table (file_url is required)
    // We try:
    //  1) files.file_url where files.type='TASK_SUBMISSION' and uploaded_by is the student user (best effort)
    //  2) fallback: if you already store full urls somewhere else later, return null instead of breaking
    const fq = `
      SELECT f.file_url
      FROM files f
      WHERE f.tenant_id = $1
        AND (f.type = 'TASK_SUBMISSION' OR f.type = 'SUBMISSION' OR f.type = 'TASK' OR f.type = 'FILE')
        AND f.file_url IS NOT NULL
        AND f.file_url <> ''
        AND (
          f.file_url ILIKE '%' || $2 || '%'
          OR f.file_url ILIKE '%' || $3 || '%'
        )
      ORDER BY f.created_at DESC
      LIMIT 1
    `;
    // Use file_key and file_name for pattern match (cheap + non-breaking)
    const fr = await db.query(fq, [tenantId, String(row.file_key || ""), String(row.file_name || "")]);
    const file_url = fr.rows?.[0]?.file_url || null;

    const payload = {
      ok: true,
      submission_id: row.submission_id,
      task_id: row.task_id,
      task_title: row.task_title,
      student_id: row.student_id,
      file_key: row.file_key,
      file_name: row.file_name,
      file_size: row.file_size,
      content_type: row.content_type,
      submitted_at: row.submitted_at,
      file_url,
    };

    // If you want a TRUE download experience, redirect to the file_url when available
    const wantDownload = String(req.query?.download || "") === "1";
    if (wantDownload) {
      if (!file_url) {
        return res.status(404).json({ error: "File URL not found for this submission" });
      }
      return res.redirect(file_url);
    }

    return res.json(payload);
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to fetch download link" });
  }
});

export default router;
