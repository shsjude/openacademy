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

  if (
    String(req.query?.debug || "") === "1" ||
    req.originalUrl.includes("__ping")
  ) {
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
    throw Object.assign(new Error("No tenant on auth user"), {
      statusCode: 500,
    });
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

  if (!id)
    throw Object.assign(new Error("No user_id on request"), {
      statusCode: 500,
    });
  return id;
}

async function setTenantRls(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
    tenantId,
  ]);
}

/* =========================================================
   Absolute URL helper (FULL download link)
   ========================================================= */

function getRequestOrigin(req) {
  const proto =
    (req.headers["x-forwarded-proto"] &&
      String(req.headers["x-forwarded-proto"]).split(",")[0]) ||
    req.protocol ||
    "http";
  const host =
    (req.headers["x-forwarded-host"] &&
      String(req.headers["x-forwarded-host"]).split(",")[0]) ||
    req.get("host");
  return `${proto}://${host}`;
}

function buildSubmissionDownloadUrl(req, submissionId) {
  const origin = getRequestOrigin(req);
  return `${origin}${req.baseUrl}/download/${submissionId}?download=1`;
}

/* =========================================================
   Link helpers (FIX guardian student_id requirement)
   ========================================================= */

function hasQueryParam(urlLike, key) {
  try {
    const s = String(urlLike || "").trim();
    if (!s) return false;
    const parts = s.split("?");
    if (parts.length < 2) return false;
    const qs = parts.slice(1).join("?"); // preserve anything after first ?
    const params = new URLSearchParams(qs);
    return params.has(key);
  } catch {
    return false;
  }
}

function ensureGuardianStudentIdLink(linkPath, taskId, studentId) {
  const t = String(taskId || "").trim();
  const st = String(studentId || "").trim();
  if (!t || !st) return linkPath || "";

  const base =
    linkPath && String(linkPath).trim()
      ? String(linkPath).trim()
      : `/guardian/tasks/${t}`;

  // If already includes student_id, keep it
  if (hasQueryParam(base, "student_id")) return base;

  // Append student_id safely
  const joiner = base.includes("?") ? "&" : "?";
  return `${base}${joiner}student_id=${encodeURIComponent(st)}`;
}

function ensureStudentTaskLink(linkPath, taskId) {
  const t = String(taskId || "").trim();
  if (!t) return linkPath || "";
  const base =
    linkPath && String(linkPath).trim()
      ? String(linkPath).trim()
      : `/student/tasks/${t}`;
  return base;
}

function ensureTeacherTaskLink(linkPath, taskId) {
  const t = String(taskId || "").trim();
  if (!t) return linkPath || "";
  const base =
    linkPath && String(linkPath).trim()
      ? String(linkPath).trim()
      : `/teacher/tasks/${t}`;
  return base;
}

/* =========================================================
   Guardian mirroring (guardian gets all student notifications)
   =========================================================
   Goal:
   - Student gets their own notifications (recipient_role = STUDENT)
   - Guardian also gets the same events, but under recipient_role = GUARDIAN
   - Guardian uses guardian route links (/guardian/...) and includes student_id.
   - This router MUST return ONLY notifications that belong to the current user,
     but for GUARDIAN role we also "mirror" student's notifications when needed.

   How it works:
   - On GET /latest and /unread-count, if role is GUARDIAN, we:
     1) fetch guardian-owned notifications (recipient_user_id = guardian user_id)
     2) ALSO fetch student-owned notifications for students linked to this guardian
     3) combine + de-dupe by notification_id (or by a stable signature)
     4) normalize link_path for guardian routes
========================================================= */

async function getGuardianStudentUserIds(db, tenantId, guardianUserId) {
  const q = `
    SELECT DISTINCT u.user_id AS student_user_id, st.student_id
    FROM guardians g
    JOIN student_guardians sg
      ON sg.tenant_id = g.tenant_id
     AND sg.guardian_id = g.guardian_id
    JOIN students st
      ON st.tenant_id = sg.tenant_id
     AND st.student_id = sg.student_id
     AND st.active = true
    JOIN users u
      ON u.tenant_id = st.tenant_id
     AND u.user_id = st.user_id
     AND u.is_active = true
    WHERE g.tenant_id = $1
      AND g.user_id = $2
  `;
  const r = await db.query(q, [tenantId, guardianUserId]);
  return (r.rows || []).map((x) => ({
    student_user_id: String(x.student_user_id),
    student_id: String(x.student_id),
  }));
}

function normalizeGuardianLinkForTask(linkPath, taskId, studentId) {
  const raw = String(linkPath || "").trim();
  const t = String(taskId || "").trim();
  const st = String(studentId || "").trim();

  // If it's already a guardian task link, keep it (just ensure student_id query param)
  if (raw.startsWith("/guardian/")) {
    return ensureGuardianStudentIdLink(raw, t, st);
  }

  // If student link, convert to guardian
  if (raw.startsWith("/student/tasks/") && t) {
    return ensureGuardianStudentIdLink(`/guardian/tasks/${t}`, t, st);
  }

  // Otherwise fallback to guardian task page if taskId exists
  if (t) return ensureGuardianStudentIdLink(`/guardian/tasks/${t}`, t, st);

  // No task id → just return original
  return raw;
}

function normalizeGuardianLinkGeneral(linkPath, taskId, studentId) {
  // right now, all the student's notifications you care about link to tasks;
  // but we keep this in case you add new entity types later.
  return normalizeGuardianLinkForTask(linkPath, taskId, studentId);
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

   GUARDIAN behavior:
   - count guardian-owned unread + student-owned unread for linked students
========================================================= */
router.get("/unread-count", async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const expectedRole = guessExpectedRoleFromBaseUrl(req);

    await setTenantRls(db, tenantId);

    // Base: user's own notifications
    const ownQ = `
      SELECT COUNT(*)::int AS count
      FROM notifications
      WHERE tenant_id = $1
        AND recipient_user_id = $2
        AND is_read = false
    `;
    const ownR = await db.query(ownQ, [tenantId, userId]);
    let count = ownR.rows?.[0]?.count ?? 0;

    if (expectedRole === "GUARDIAN") {
      // Add unread notifications from linked student users (mirror)
      const studentLinks = await getGuardianStudentUserIds(db, tenantId, userId);
      const studentUserIds = Array.from(
        new Set(studentLinks.map((x) => x.student_user_id))
      );

      if (studentUserIds.length) {
        const sq = `
          SELECT COUNT(*)::int AS count
          FROM notifications
          WHERE tenant_id = $1
            AND recipient_user_id = ANY($2::uuid[])
            AND is_read = false
        `;
        const sr = await db.query(sq, [tenantId, studentUserIds]);
        count += sr.rows?.[0]?.count ?? 0;
      }
    }

    return res.json({ count });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res
      .status(status)
      .json({ error: e?.message || "Failed to load unread count" });
  }
});

/* =========================================================
   GET /latest?limit=10
   Returns: { notifications: [...] }

   Adds:
     - file_name, file_key, content_type, file_size (if submission exists)
     - download_url (FULL absolute link)
     - role link normalization:
         GUARDIAN: ensures /guardian/... and adds ?student_id
         STUDENT: ensures /student/tasks/:id
         TEACHER: ensures /teacher/tasks/:id

   GUARDIAN behavior:
   - combine guardian-owned notifications + linked students' notifications
   - then sort by created_at DESC
   - then limit to 10
========================================================= */
router.get("/latest", async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const limitRaw = Number(req.query?.limit || 10);
  const limit = Math.min(
    10,
    Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 10)
  );

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const expectedRole = guessExpectedRoleFromBaseUrl(req);

    await setTenantRls(db, tenantId);

    // 1) Fetch own notifications
    const ownQ = `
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
      LIMIT 50
    `;
    const ownR = await db.query(ownQ, [tenantId, userId]);
    let combined = ownR.rows || [];

    // 2) If guardian: also fetch linked students' notifications
    let guardianStudentMap = new Map(); // student_user_id -> student_id
    if (expectedRole === "GUARDIAN") {
      const studentLinks = await getGuardianStudentUserIds(db, tenantId, userId);
      guardianStudentMap = new Map(
        studentLinks.map((x) => [String(x.student_user_id), String(x.student_id)])
      );
      const studentUserIds = Array.from(new Set(studentLinks.map((x) => x.student_user_id)));

      if (studentUserIds.length) {
        const sq = `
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
            AND recipient_user_id = ANY($2::uuid[])
          ORDER BY created_at DESC
          LIMIT 200
        `;
        const sr = await db.query(sq, [tenantId, studentUserIds]);
        combined = combined.concat(sr.rows || []);
      }
    }

    // 3) De-dupe (same notification_id can never collide, but safe anyway)
    const byId = new Map();
    for (const n of combined) {
      const id = String(n.notification_id);
      if (!byId.has(id)) byId.set(id, n);
    }

    let notifications = Array.from(byId.values());

    // 4) Sort by created_at DESC (null-safe)
    notifications.sort((a, b) => {
      const ta = a?.created_at ? new Date(a.created_at).getTime() : 0;
      const tb = b?.created_at ? new Date(b.created_at).getTime() : 0;
      return tb - ta;
    });

    // 5) Trim to requested limit
    notifications = notifications.slice(0, limit);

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
      const subQ = `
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
      const sr = await db.query(subQ, [tenantId, submissionIds]);
      submissionById = new Map(
        (sr.rows || []).map((row) => [String(row.submission_id), row])
      );
    }

    const enriched = notifications.map((n) => {
      const sid = n?.submission_id ? String(n.submission_id) : null;
      const sub = sid ? submissionById.get(sid) : null;

      const download_url = sid ? buildSubmissionDownloadUrl(req, sid) : null;

      // ---- link_path normalization (NO breaking)
      const rawLink = String(n?.link_path || "").trim();
      const taskId = n?.task_id ? String(n.task_id) : "";
      const notifStudentId = n?.student_id ? String(n.student_id) : "";

      let link_path = rawLink;

      if (expectedRole === "GUARDIAN") {
        // IMPORTANT:
        // - if the notification came from a student's row, n.student_id might be null
        //   (depending on how your DB trigger wrote it).
        // - we can recover student_id from the linked student_user_id map.
        //   Here, recipient_user_id is the student user id for those mirrored notifications.
        const possibleStudentUserId = String(n?.recipient_user_id || "");
        const mappedStudentId =
          guardianStudentMap.get(possibleStudentUserId) || notifStudentId;

        if (taskId && mappedStudentId) {
          link_path = normalizeGuardianLinkGeneral(rawLink, taskId, mappedStudentId);
        } else {
          // fallback: still convert student link to guardian link if possible
          link_path = normalizeGuardianLinkGeneral(rawLink, taskId, notifStudentId);
        }
      } else if (expectedRole === "STUDENT") {
        if (taskId) link_path = ensureStudentTaskLink(rawLink, taskId);
      } else if (expectedRole === "TEACHER") {
        if (taskId) link_path = ensureTeacherTaskLink(rawLink, taskId);
      }

      // When guardian is viewing student notifications, we want the payload to reflect GUARDIAN UX
      // but we do NOT mutate DB—only the response object.
      let recipient_role = n?.recipient_role;
      let recipient_user_id = n?.recipient_user_id;

      if (expectedRole === "GUARDIAN") {
        recipient_role = "GUARDIAN";
        recipient_user_id = userId; // in the API response, it belongs to the guardian
      }

      return {
        ...n,
        recipient_role,
        recipient_user_id,
        link_path,
        file_key: sub?.file_key ?? null,
        file_name: sub?.file_name ?? null,
        file_size: sub?.file_size ?? null,
        content_type: sub?.content_type ?? null,
        download_url, // FULL LINK
      };
    });

    return res.json({
      notifications: enriched,
      limit,
    });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res
      .status(status)
      .json({ error: e?.message || "Failed to load notifications" });
  }
});

/* =========================================================
   PUT /:notificationId/read
   Marks one notification as read (only if owned by recipient)

   IMPORTANT:
   - Guardian can mark their own notifications as read.
   - For mirrored student notifications, guardian should ALSO be able to mark
     the student's notification row as read (since they're viewing it).
   - We authorize that by checking guardian->student relationship first, then
     allowing update of that notification row.
========================================================= */
router.put("/:notificationId/read", async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  const notificationId = req.params.notificationId;

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const expectedRole = guessExpectedRoleFromBaseUrl(req);

    await setTenantRls(db, tenantId);

    // Load notification owner + student_id for guardian authorization
    const nq = `
      SELECT notification_id, recipient_user_id, student_id, task_id
      FROM notifications
      WHERE tenant_id = $1
        AND notification_id = $2::uuid
      LIMIT 1
    `;
    const nr = await db.query(nq, [tenantId, notificationId]);
    const n = nr.rows?.[0];
    if (!n) return res.status(404).json({ error: "Notification not found" });

    const ownerUserId = String(n.recipient_user_id);

    // If guardian and not owner, verify it belongs to a linked student user
    if (expectedRole === "GUARDIAN" && ownerUserId !== String(userId)) {
      const links = await getGuardianStudentUserIds(db, tenantId, userId);
      const studentUserIds = new Set(links.map((x) => String(x.student_user_id)));
      if (!studentUserIds.has(ownerUserId)) {
        return res.status(403).json({ error: "Forbidden" });
      }
    } else {
      // non-guardian must own it
      if (ownerUserId !== String(userId)) {
        return res.status(403).json({ error: "Forbidden" });
      }
    }

    const q = `
      UPDATE notifications
      SET is_read = true,
          read_at = now()
      WHERE tenant_id = $1
        AND notification_id = $2::uuid
        AND is_read = false
      RETURNING notification_id
    `;
    const r = await db.query(q, [tenantId, notificationId]);

    if (!r.rowCount) {
      return res.json({ ok: true, not_modified: true });
    }

    return res.json({ ok: true });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res
      .status(status)
      .json({ error: e?.message || "Failed to mark as read" });
  }
});

/* =========================================================
   PUT /read-all
   Marks all unread notifications as read for the current user

   GUARDIAN:
   - marks guardian-owned unread
   - ALSO marks linked students' unread (since guardian sees them)
========================================================= */
router.put("/read-all", async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const expectedRole = guessExpectedRoleFromBaseUrl(req);

    await setTenantRls(db, tenantId);

    // Own
    const q1 = `
      UPDATE notifications
      SET is_read = true,
          read_at = now()
      WHERE tenant_id = $1
        AND recipient_user_id = $2
        AND is_read = false
    `;
    const r1 = await db.query(q1, [tenantId, userId]);
    let updated = r1.rowCount || 0;

    if (expectedRole === "GUARDIAN") {
      const links = await getGuardianStudentUserIds(db, tenantId, userId);
      const studentUserIds = Array.from(
        new Set(links.map((x) => x.student_user_id))
      );

      if (studentUserIds.length) {
        const q2 = `
          UPDATE notifications
          SET is_read = true,
              read_at = now()
          WHERE tenant_id = $1
            AND recipient_user_id = ANY($2::uuid[])
            AND is_read = false
        `;
        const r2 = await db.query(q2, [tenantId, studentUserIds]);
        updated += r2.rowCount || 0;
      }
    }

    return res.json({ ok: true, updated });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res
      .status(status)
      .json({ error: e?.message || "Failed to mark all as read" });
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
   - If ?download=1: redirects to file_url
========================================================= */
router.get("/download/:submissionId", async (req, res) => {
  const db = req.db;
  if (!db?.query)
    return res.status(500).json({ error: "DB not available on req.db" });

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
      if (String(row.teacher_user_id) !== String(userId)) {
        return res.status(403).json({ error: "Forbidden" });
      }
    } else {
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

    // -------- Resolve file_url from your existing "files" table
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
    const fr = await db.query(fq, [
      tenantId,
      String(row.file_key || ""),
      String(row.file_name || ""),
    ]);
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

    const wantDownload = String(req.query?.download || "") === "1";
    if (wantDownload) {
      if (!file_url) {
        return res
          .status(404)
          .json({ error: "File URL not found for this submission" });
      }
      return res.redirect(file_url);
    }

    return res.json(payload);
  } catch (e) {
    const status = e?.statusCode || 500;
    return res
      .status(status)
      .json({ error: e?.message || "Failed to fetch download link" });
  }
});

export default router;
