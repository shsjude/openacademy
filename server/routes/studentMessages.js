// server/routes/studentMessages.js
import express from "express";
import { requireStudent } from "../middleware/authMiddleware.js";

const router = express.Router();

function dbg(...args) {
  // eslint-disable-next-line no-console
  console.log("[studentMessages]", ...args);
}

/* =========================================================
   Router hit logger (debug)
   ========================================================= */

router.use((req, res, next) => {
  res.setHeader('x-sm-router', 'studentMessages');
  res.setHeader('x-sm-req-id', req.reqId || req.id || '');
  const reqId = `sm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  req._sm_req_id = reqId;

  res.setHeader("x-tm-router", "studentMessages");
  res.setHeader("x-tm-req-id", reqId);

  if (String(req.query?.debug || "") === "1" || req.originalUrl.includes("__ping")) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
  }

  dbg("ROUTER HIT", {
    reqId,
    method: req.method,
    url: req.originalUrl,
    hasAuthHeader: !!req.headers?.authorization,
    origin: req.headers?.origin || null,
    referer: req.headers?.referer || null,
    ua: req.headers?.["user-agent"] || null,
  });

  next();
});

router.get("/__ping", (req, res) => {
  return res.json({
    ok: true,
    router: "studentMessages",
    reqId: req._sm_req_id,
    url: req.originalUrl,
    method: req.method,
    time: new Date().toISOString(),
    hasAuthHeader: !!req.headers?.authorization,
  });
});

/* =========================================================
   Tenant / RLS helpers (mirrors teacherMessages.js)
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

  if (!id) {
    throw Object.assign(new Error("No user_id on request"), { statusCode: 500 });
  }
  return id;
}

async function setTenantRls(db, tenantId) {
  await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);
}

async function beginTx(db, tenantId) {
  await db.query("BEGIN;");
  await db.query("SELECT set_config('app.current_tenant_id', $1, true);", [tenantId]);
}

async function rollbackTx(db) {
  try {
    await db.query("ROLLBACK;");
  } catch {
    // ignore
  }
}

async function commitTx(db) {
  await db.query("COMMIT;");
}

/* =========================================================
   Core guards
   ========================================================= */

async function ensureUserIsParticipant(db, tenantId, threadId, userId) {
  const q = `
    SELECT participant_id, thread_id, user_id, is_archived, is_muted, last_read_at
    FROM message_thread_participants
    WHERE tenant_id = $1 AND thread_id = $2 AND user_id = $3
    LIMIT 1
  `;
  const r = await db.query(q, [tenantId, threadId, userId]);
  return r.rows?.[0] || null;
}

async function getStudentIdForUser(db, tenantId, userId) {
  const r = await db.query(
    `
      SELECT student_id
      FROM students
      WHERE tenant_id = $1 AND user_id = $2
      LIMIT 1
    `,
    [tenantId, userId]
  );
  return r.rows?.[0]?.student_id || null;
}

async function ensureStudentEnrolledInSection(db, tenantId, studentId, sectionId) {
  const r = await db.query(
    `
      SELECT e.enrollment_id
      FROM enrollments e
      WHERE e.tenant_id = $1
        AND e.section_id = $2
        AND e.student_id = $3
        AND (e.status IS NULL OR e.status = 'ACTIVE')
      LIMIT 1
    `,
    [tenantId, sectionId, studentId]
  );
  return !!r.rows?.[0];
}

/* =========================================================
   Thread list + unread count
   ========================================================= */

router.get("/unread-count", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    // ✅ Do NOT depend on DB views. Compute unread threads directly from base tables.
    const uq = `
      SELECT COUNT(*)::int AS count
      FROM message_threads mt
      JOIN message_thread_participants p
        ON p.tenant_id = mt.tenant_id
       AND p.thread_id = mt.thread_id
       AND p.user_id = $2
       AND COALESCE(p.is_archived,false) = false
      WHERE mt.tenant_id = $1
        AND mt.last_message_at IS NOT NULL
        AND mt.last_message_at > COALESCE(p.last_read_at, to_timestamp(0))
    `;
    const r = await db.query(uq, [tenantId, userId]);
    return res.json({ count: Number(r.rows?.[0]?.count || 0) });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to load unread count" });
  }
});

router.get("/threads", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    // ✅ Do NOT depend on DB views. Compute thread list directly from base tables
    // so students always see teacher broadcasts and DMs.
    const q = `
      SELECT
        mt.thread_id,
        mt.tenant_id,
        mt.thread_type,
        mt.title,
        mt.dm_key,
        mt.last_message_at,
        p.last_read_at,
        CASE
          WHEN mt.last_message_at IS NOT NULL
           AND mt.last_message_at > COALESCE(p.last_read_at, to_timestamp(0))
          THEN 1 ELSE 0
        END AS unread_count,
        lm.message_id AS last_message_id,
        lm.sender_user_id AS last_message_sender_user_id,
        lm.body AS last_message_body,
        lm.created_at AS last_message_created_at,
        mt.created_at,
        mt.updated_at,
        dm.other_user_id AS dm_other_user_id,
        dm.other_name AS dm_other_name,
        dm.other_avatar_url AS dm_other_avatar_url
      FROM message_threads mt
      JOIN message_thread_participants p
        ON p.tenant_id = mt.tenant_id
       AND p.thread_id = mt.thread_id
       AND p.user_id = $2
       AND COALESCE(p.is_archived,false) = false
      LEFT JOIN LATERAL (
        SELECT
          u.user_id AS other_user_id,
          COALESCE(u.full_name, u.email, u.user_id::text) AS other_name,
          u.avatar_url AS other_avatar_url
        FROM message_thread_participants p2
        JOIN users u
          ON u.tenant_id = p2.tenant_id
         AND u.user_id = p2.user_id
        WHERE p2.tenant_id = mt.tenant_id
          AND p2.thread_id = mt.thread_id
          AND p2.user_id <> $2
        ORDER BY p2.participant_id ASC
        LIMIT 1
      ) dm ON true

      LEFT JOIN LATERAL (
        SELECT
          m.message_id,
          m.sender_user_id,
          m.body,
          m.created_at
        FROM messages m
        WHERE m.tenant_id = mt.tenant_id
          AND m.thread_id = mt.thread_id
          AND m.deleted_at IS NULL
        ORDER BY m.created_at DESC
        LIMIT 1
      ) lm ON true
      WHERE mt.tenant_id = $1
      ORDER BY mt.last_message_at DESC NULLS LAST, mt.created_at DESC
      LIMIT 250
    `;

    const r = await db.query(q, [tenantId, userId]);

    const uq = `
      SELECT COUNT(*)::int AS count
      FROM message_threads mt
      JOIN message_thread_participants p
        ON p.tenant_id = mt.tenant_id
       AND p.thread_id = mt.thread_id
       AND p.user_id = $2
       AND COALESCE(p.is_archived,false) = false
      WHERE mt.tenant_id = $1
        AND mt.last_message_at IS NOT NULL
        AND mt.last_message_at > COALESCE(p.last_read_at, to_timestamp(0))
    `;
    const ur = await db.query(uq, [tenantId, userId]);

    return res.json({ threads: r.rows || [], unreadCount: Number(ur.rows?.[0]?.count || 0) });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to load threads" });
  }
});

/* =========================================================
   Create / find student<->teacher DM thread for a section
   ========================================================= */

// UI helper: when a student clicks "message teacher" we need a DM thread to exist
// *without* sending an initial message. This endpoint guarantees the DM thread exists
// and returns the thread_id so the frontend can open it immediately.
router.post("/threads/ensure", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const sectionId = String(req.body?.section_id || req.body?.sectionId || "").trim();
  if (!sectionId) return res.status(400).json({ error: "section_id is required" });

  try {
    const tenantId = getTenantId(req);
    const studentUserId = getUserId(req);

    await setTenantRls(db, tenantId);

    const studentId = await getStudentIdForUser(db, tenantId, studentUserId);
    if (!studentId) return res.status(403).json({ error: "Student record not found" });

    const isEnrolled = await ensureStudentEnrolledInSection(db, tenantId, studentId, sectionId);
    if (!isEnrolled) return res.status(403).json({ error: "You are not enrolled in this class" });

    const sec = await db.query(
      `
        SELECT section_id, teacher_user_id
        FROM sections
        WHERE tenant_id = $1 AND section_id = $2
        LIMIT 1
      `,
      [tenantId, sectionId]
    );
    const teacherUserId = sec.rows?.[0]?.teacher_user_id || null;
    if (!teacherUserId) return res.status(404).json({ error: "Teacher not found for this class" });

    const tnameRes = await db.query(
      `
        SELECT full_name
        FROM users
        WHERE tenant_id = $1 AND user_id = $2
        LIMIT 1
      `,
      [tenantId, teacherUserId]
    );
    const teacherName = tnameRes.rows?.[0]?.full_name || "Direct message";

    // stable unique key for the DM within a section
    const pair = [String(studentUserId), String(teacherUserId)].sort();
    const dmKey = `STU_TCH:${sectionId}:${pair[0]}:${pair[1]}`;

    await beginTx(db, tenantId);

    const existing = await db.query(
      `
        SELECT thread_id
        FROM message_threads
        WHERE tenant_id = $1 AND thread_type = 'DM' AND dm_key = $2
        LIMIT 1
      `,
      [tenantId, dmKey]
    );

    let threadId = existing.rows?.[0]?.thread_id || null;


    if (threadId) {
      // keep titles friendly in inbox lists
      await db.query(
        `
          UPDATE message_threads
          SET title = COALESCE(NULLIF(title, ''), $3),
              updated_at = NOW()
          WHERE tenant_id = $1 AND thread_id = $2
        `,
        [tenantId, threadId, teacherName]
      );
    }

    if (!threadId) {
      const th = await db.query(
        `
          INSERT INTO message_threads (tenant_id, thread_type, dm_key, created_by_user_id, title)
          VALUES ($1, 'DM', $2, $3, $4)
          RETURNING thread_id
        `,
        [tenantId, dmKey, studentUserId, teacherName]
      );
      threadId = th.rows?.[0]?.thread_id;
    }

    // ensure participants exist and are not archived
    await db.query(
      `
        INSERT INTO message_thread_participants (tenant_id, thread_id, user_id)
        VALUES
          ($1, $2, $3),
          ($1, $2, $4)
        ON CONFLICT (tenant_id, thread_id, user_id)
        DO UPDATE SET is_archived = FALSE
      `,
      [tenantId, threadId, studentUserId, teacherUserId]
    );

    await commitTx(db);
    return res.json({ thread_id: threadId });
  } catch (e) {
    await rollbackTx(req.db);
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to ensure thread" });
  }
});

router.post("/threads", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const sectionId = String(req.body?.section_id || "").trim();
  const body = String(req.body?.body || "").trim();
  const bodyFormat = String(req.body?.body_format || "PLAIN").toUpperCase();

  if (!sectionId) return res.status(400).json({ error: "section_id is required" });
  if (!body) return res.status(400).json({ error: "body is required" });
  if (!['PLAIN', 'HTML'].includes(bodyFormat)) return res.status(400).json({ error: "Invalid body_format" });

  try {
    const tenantId = getTenantId(req);
    const studentUserId = getUserId(req);

    await setTenantRls(db, tenantId);

    const studentId = await getStudentIdForUser(db, tenantId, studentUserId);
    if (!studentId) return res.status(403).json({ error: "Student record not found" });

    const isEnrolled = await ensureStudentEnrolledInSection(db, tenantId, studentId, sectionId);
    if (!isEnrolled) return res.status(403).json({ error: "You are not enrolled in this class" });

    const sec = await db.query(
      `
        SELECT section_id, teacher_user_id
        FROM sections
        WHERE tenant_id = $1 AND section_id = $2
        LIMIT 1
      `,
      [tenantId, sectionId]
    );
    const teacherUserId = sec.rows?.[0]?.teacher_user_id || null;
    if (!teacherUserId) return res.status(404).json({ error: "Teacher not found for this class" });

    const tnameRes = await db.query(
      `
        SELECT full_name
        FROM users
        WHERE tenant_id = $1 AND user_id = $2
        LIMIT 1
      `,
      [tenantId, teacherUserId]
    );
    const teacherName = tnameRes.rows?.[0]?.full_name || "Direct message";

    // stable unique key for the DM within a section
    const pair = [String(studentUserId), String(teacherUserId)].sort();
    const dmKey = `STU_TCH:${sectionId}:${pair[0]}:${pair[1]}`;

    await beginTx(db, tenantId);

    // find existing
    const existing = await db.query(
      `
        SELECT thread_id
        FROM message_threads
        WHERE tenant_id = $1 AND thread_type = 'DM' AND dm_key = $2
        LIMIT 1
      `,
      [tenantId, dmKey]
    );

    let threadId = existing.rows?.[0]?.thread_id || null;

    if (!threadId) {
      const th = await db.query(
        `
          INSERT INTO message_threads (tenant_id, thread_type, dm_key, created_by_user_id, title)
          VALUES ($1, 'DM', $2, $3, $4)
          RETURNING thread_id
        `,
        [tenantId, dmKey, studentUserId, teacherName]
      );
      threadId = th.rows?.[0]?.thread_id;

      await db.query(
        `
          INSERT INTO message_thread_participants (tenant_id, thread_id, user_id)
          VALUES
            ($1, $2, $3),
            ($1, $2, $4)
          ON CONFLICT (tenant_id, thread_id, user_id)
          DO UPDATE SET is_archived = FALSE
        `,
        [tenantId, threadId, studentUserId, teacherUserId]
      );
    } else {
      // ensure participants exist and unarchive
      await db.query(
        `
          INSERT INTO message_thread_participants (tenant_id, thread_id, user_id)
          VALUES
            ($1, $2, $3),
            ($1, $2, $4)
          ON CONFLICT (tenant_id, thread_id, user_id)
          DO UPDATE SET is_archived = FALSE
        `,
        [tenantId, threadId, studentUserId, teacherUserId]
      );
    }

    const msg = await db.query(
      `
        INSERT INTO messages (tenant_id, thread_id, sender_user_id, body, body_format)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING message_id, created_at
      `,
      [tenantId, threadId, studentUserId, body, bodyFormat]
    );

    await db.query(
      `
        UPDATE message_threads
        SET last_message_at = NOW(), updated_at = NOW()
        WHERE tenant_id = $1 AND thread_id = $2
      `,
      [tenantId, threadId]
    );

    await commitTx(db);

    return res.json({
      thread_id: threadId,
      message_id: msg.rows?.[0]?.message_id,
      created_at: msg.rows?.[0]?.created_at,
    });
  } catch (e) {
    await rollbackTx(req.db);
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to start thread" });
  }
});

/* =========================================================
   Archive (delete) thread for THIS student only
   ========================================================= */

/* =========================================================
   Permanently delete thread for ALL participants (DB hard delete)
   ========================================================= */

router.delete("/threads/:threadId", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const threadId = req.params.threadId;

    await setTenantRls(db, tenantId);

    const part = await ensureUserIsParticipant(db, tenantId, threadId, userId);
    if (!part) return res.status(403).json({ error: "Not a participant" });

    await beginTx(db, tenantId);

    // delete children first
    await db.query(
      `
        DELETE FROM messages
        WHERE tenant_id = $1 AND thread_id = $2
      `,
      [tenantId, threadId]
    );

    await db.query(
      `
        DELETE FROM message_thread_participants
        WHERE tenant_id = $1 AND thread_id = $2
      `,
      [tenantId, threadId]
    );

    // delete parent
    await db.query(
      `
        DELETE FROM message_threads
        WHERE tenant_id = $1 AND thread_id = $2
      `,
      [tenantId, threadId]
    );

    await commitTx(db);

    return res.json({ ok: true });
  } catch (e) {
    await rollbackTx(db);
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to delete thread" });
  }
});


/* =========================================================
   Messages
   ========================================================= */

router.get("/threads/:threadId", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const threadId = req.params.threadId;

    await setTenantRls(db, tenantId);

    const part = await ensureUserIsParticipant(db, tenantId, threadId, userId);
    if (!part || part.is_archived) return res.status(403).json({ error: "Not a participant" });

    const mq = `
      SELECT
        m.message_id,
        m.thread_id,
        m.sender_user_id,
        m.body,
        m.body_format,
        m.created_at,
        u.full_name AS sender_full_name,
        u.avatar_url AS sender_avatar_url
      FROM messages m
      LEFT JOIN users u
        ON u.tenant_id = m.tenant_id AND u.user_id = m.sender_user_id
      WHERE m.tenant_id = $1
        AND m.thread_id = $2
        AND m.deleted_at IS NULL
      ORDER BY m.created_at ASC
    `;
    const mr = await db.query(mq, [tenantId, threadId]);

    return res.json({ messages: mr.rows || [] });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to load messages" });
  }
});

router.post("/threads/:threadId/messages", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const threadId = req.params.threadId;
  const body = String(req.body?.body || "").trim();
  const bodyFormat = String(req.body?.body_format || "PLAIN").toUpperCase();

  if (!body) return res.status(400).json({ error: "body is required" });
  if (!['PLAIN', 'HTML'].includes(bodyFormat)) return res.status(400).json({ error: "Invalid body_format" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const part = await ensureUserIsParticipant(db, tenantId, threadId, userId);
    if (!part || part.is_archived) return res.status(403).json({ error: "Not a participant" });

    await beginTx(db, tenantId);

    const msg = await db.query(
      `
        INSERT INTO messages (tenant_id, thread_id, sender_user_id, body, body_format)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING message_id, created_at
      `,
      [tenantId, threadId, userId, body, bodyFormat]
    );

    await db.query(
      `
        UPDATE message_threads
        SET last_message_at = NOW(), updated_at = NOW()
        WHERE tenant_id = $1 AND thread_id = $2
      `,
      [tenantId, threadId]
    );

    await commitTx(db);

    return res.json({
      message_id: msg.rows?.[0]?.message_id,
      created_at: msg.rows?.[0]?.created_at,
    });
  } catch (e) {
    await rollbackTx(db);
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to send message" });
  }
});

router.post("/threads/:threadId/read", requireStudent, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const threadId = req.params.threadId;

    await setTenantRls(db, tenantId);

    const part = await ensureUserIsParticipant(db, tenantId, threadId, userId);
    if (!part) return res.status(403).json({ error: "Not a participant" });

    await db.query(
      `
        UPDATE message_thread_participants
        SET last_read_at = NOW()
        WHERE tenant_id = $1 AND thread_id = $2 AND user_id = $3
      `,
      [tenantId, threadId, userId]
    );

    return res.json({ ok: true });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to mark read" });
  }
});

export default router;
