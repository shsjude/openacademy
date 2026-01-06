// server/routes/guardianMessages.js
import express from "express";
import { requireGuardian } from "../middleware/authMiddleware.js";

const router = express.Router();

function dbg(...args) {
  // eslint-disable-next-line no-console
  console.log("[guardianMessages]", ...args);
}

/* =========================================================
   Router hit logger (debug)
   ========================================================= */

router.use((req, res, next) => {
  const reqId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  req.__tm_req_id = reqId;

  res.setHeader("x-tm-router", "guardianMessages");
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
  });

  next();
});

/* =========================================================
   Tenant helpers
   ========================================================= */

function getTenantId(req) {
  return (
    req?.tenant_id ||
    req?.tenantId ||
    req?.auth?.tenant_id ||
    req?.auth?.tenantId ||
    req?.user?.tenant_id ||
    req?.user?.tenantId ||
    req?.authUser?.tenant_id ||
    req?.authUser?.tenantId ||
    req?.headers?.["x-tenant-id"] ||
    ""
  );
}

function getUserId(req) {
  return (
    req?.user_id ||
    req?.userId ||
    req?.auth?.user_id ||
    req?.auth?.userId ||
    req?.user?.user_id ||
    req?.user?.userId ||
    req?.authUser?.user_id ||
    req?.authUser?.userId ||
    ""
  );
}

async function setTenantRls(db, tenantId) {
  // Your app uses RLS with app.current_tenant_id in other routes
  // (keep consistent with the rest of the server).
  await db.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
}

async function beginTx(db, tenantId) {
  await setTenantRls(db, tenantId);
  await db.query("BEGIN");
}

async function commitTx(db) {
  await db.query("COMMIT");
}

async function rollbackTx(db) {
  try {
    await db.query("ROLLBACK");
  } catch {}
}

/* =========================================================
   Participant helper
   ========================================================= */

async function ensureUserIsParticipant(db, tenantId, threadId, userId) {
  const q = `
    SELECT participant_id, last_read_at, is_archived, is_muted
    FROM message_thread_participants
    WHERE tenant_id = $1 AND thread_id = $2 AND user_id = $3
    LIMIT 1
  `;
  const r = await db.query(q, [tenantId, threadId, userId]);
  return r.rows?.[0] || null;
}

/* =========================================================
   Guardian access rules
   ========================================================= */

async function getGuardianIdForUser(db, tenantId, userId) {
  const r = await db.query(
    `
      SELECT guardian_id
      FROM guardians
      WHERE tenant_id = $1 AND user_id = $2
      LIMIT 1
    `,
    [tenantId, userId]
  );
  return r.rows?.[0]?.guardian_id || null;
}

async function getGuardianStudentIds(db, tenantId, guardianId) {
  const r = await db.query(
    `
      SELECT sg.student_id
      FROM student_guardians sg
      WHERE sg.tenant_id = $1 AND sg.guardian_id = $2
    `,
    [tenantId, guardianId]
  );
  return (r.rows || []).map((x) => x.student_id).filter(Boolean);
}

async function ensureGuardianHasStudentInSection(db, tenantId, guardianId, sectionId) {
  // Guardian can message the subject teacher only if at least ONE of their linked students
  // is actively enrolled in that section.
  const r = await db.query(
    `
      SELECT 1
      FROM enrollments e
      JOIN student_guardians sg
        ON sg.tenant_id = e.tenant_id
       AND sg.student_id = e.student_id
      WHERE e.tenant_id = $1
        AND e.section_id = $2
        AND sg.guardian_id = $3
        AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      LIMIT 1
    `,
    [tenantId, sectionId, guardianId]
  );
  return !!r.rows?.[0];
}

/* =========================================================
   Thread list + unread count (Guardian)
   Base path when mounted: /api/guardian/messages/*
   ========================================================= */

router.get("__ping", requireGuardian, async (req, res) => {
  try {
    return res.json({
      ok: true,
      router: "guardianMessages",
      reqId: req.__tm_req_id,
      tenant_id: getTenantId(req) || null,
      user_id: getUserId(req) || null,
      now: new Date().toISOString(),
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e?.message || "ping failed" });
  }
});

router.get("/unread-count", requireGuardian, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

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

router.get("/threads", requireGuardian, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    // Guardians see:
    // - teacher broadcasts that include them as participants (teacherMessages adds parent recipients)
    // - guardian<->teacher DMs we create below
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

    return res.json({ threads: r.rows || [], unreadCount: ur.rows?.[0]?.count ?? 0 });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to load threads" });
  }
});

/* =========================================================
   Ensure DM thread (Guardian -> Subject Teacher)
   POST /api/guardian/messages/threads/ensure
   body: { section_id }
   - creates (or returns existing) DM thread between guardian user and section teacher
   - guardian can only DM teachers (never students)
   ========================================================= */

router.post("/threads/ensure", requireGuardian, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const sectionId = String(req.body?.section_id || req.body?.sectionId || "").trim();
  if (!sectionId) return res.status(400).json({ error: "section_id is required" });

  try {
    const tenantId = getTenantId(req);
    const guardianUserId = getUserId(req);

    await setTenantRls(db, tenantId);

    const guardianId = await getGuardianIdForUser(db, tenantId, guardianUserId);
    if (!guardianId) return res.status(403).json({ error: "Guardian record not found" });

    const ok = await ensureGuardianHasStudentInSection(db, tenantId, guardianId, sectionId);
    if (!ok) return res.status(403).json({ error: "You do not have access to this class" });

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
    const pair = [String(guardianUserId), String(teacherUserId)].sort();
    const dmKey = `GUA_TCH:${sectionId}:${pair[0]}:${pair[1]}`;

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
        [tenantId, dmKey, guardianUserId, teacherName]
      );
      threadId = th.rows?.[0]?.thread_id || null;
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
      [tenantId, threadId, guardianUserId, teacherUserId]
    );

    await commitTx(db);
    return res.json({ thread_id: threadId });
  } catch (e) {
    await rollbackTx(req.db);
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to ensure thread" });
  }
});

/* =========================================================
   Create + send first message (Guardian -> teacher DM)
   POST /api/guardian/messages/threads
   body: { section_id, body, body_format? }
   ========================================================= */

router.post("/threads", requireGuardian, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const sectionId = String(req.body?.section_id || req.body?.sectionId || "").trim();
  const body = String(req.body?.body || "").trim();
  const bodyFormat = String(req.body?.body_format || "PLAIN").toUpperCase();

  if (!sectionId) return res.status(400).json({ error: "section_id is required" });
  if (!body) return res.status(400).json({ error: "body is required" });
  if (!["PLAIN", "HTML"].includes(bodyFormat)) return res.status(400).json({ error: "Invalid body_format" });

  try {
    const tenantId = getTenantId(req);
    const guardianUserId = getUserId(req);

    await setTenantRls(db, tenantId);

    const guardianId = await getGuardianIdForUser(db, tenantId, guardianUserId);
    if (!guardianId) return res.status(403).json({ error: "Guardian record not found" });

    const ok = await ensureGuardianHasStudentInSection(db, tenantId, guardianId, sectionId);
    if (!ok) return res.status(403).json({ error: "You do not have access to this class" });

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
    const pair = [String(guardianUserId), String(teacherUserId)].sort();
    const dmKey = `GUA_TCH:${sectionId}:${pair[0]}:${pair[1]}`;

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

    if (!threadId) {
      const th = await db.query(
        `
          INSERT INTO message_threads (tenant_id, thread_type, dm_key, created_by_user_id, title)
          VALUES ($1, 'DM', $2, $3, $4)
          RETURNING thread_id
        `,
        [tenantId, dmKey, guardianUserId, teacherName]
      );
      threadId = th.rows?.[0]?.thread_id;
    } else {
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
      [tenantId, threadId, guardianUserId, teacherUserId]
    );

    const msg = await db.query(
      `
        INSERT INTO messages (tenant_id, thread_id, sender_user_id, body, body_format)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING message_id, created_at
      `,
      [tenantId, threadId, guardianUserId, body, bodyFormat]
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
    await rollbackTx(db);
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to create message thread" });
  }
});

/* =========================================================
   Get a thread + messages
   GET /api/guardian/messages/threads/:threadId
   ========================================================= */

router.get("/threads/:threadId", requireGuardian, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const threadId = req.params.threadId;

    await setTenantRls(db, tenantId);

    const part = await ensureUserIsParticipant(db, tenantId, threadId, userId);
    if (!part) return res.status(404).json({ error: "Thread not found" });

    const th = await db.query(
      `
        SELECT thread_id, thread_type, title, dm_key, created_at, updated_at, last_message_at
        FROM message_threads
        WHERE tenant_id = $1 AND thread_id = $2
        LIMIT 1
      `,
      [tenantId, threadId]
    );

    const msgs = await db.query(
      `
        SELECT
          m.message_id,
          m.thread_id,
          m.sender_user_id,
          COALESCE(u.full_name, u.email, m.sender_user_id::text) AS sender_name,
          u.avatar_url AS sender_avatar_url,
          m.body,
          m.body_format,
          m.created_at,
          (m.sender_user_id = $3) AS is_from_me
        FROM messages m
        LEFT JOIN users u
          ON u.tenant_id = m.tenant_id
         AND u.user_id = m.sender_user_id
        WHERE m.tenant_id = $1
          AND m.thread_id = $2
          AND m.deleted_at IS NULL
        ORDER BY m.created_at ASC
      `,
      [tenantId, threadId, userId]
    );

    return res.json({
      thread: th.rows?.[0] || null,
      messages: msgs.rows || [],
    });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to load thread" });
  }
});

/* =========================================================
   Send message in existing thread
   POST /api/guardian/messages/threads/:threadId/messages
   body: { body, body_format? }
   ========================================================= */

router.post("/threads/:threadId/messages", requireGuardian, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const threadId = req.params.threadId;
  const body = String(req.body?.body || "").trim();
  const bodyFormat = String(req.body?.body_format || "PLAIN").toUpperCase();

  if (!body) return res.status(400).json({ error: "body is required" });
  if (!["PLAIN", "HTML"].includes(bodyFormat)) return res.status(400).json({ error: "Invalid body_format" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const part = await ensureUserIsParticipant(db, tenantId, threadId, userId);
    if (!part) return res.status(404).json({ error: "Thread not found" });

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

/* =========================================================
   Mark thread read
   POST /api/guardian/messages/threads/:threadId/read
   ========================================================= */

router.post("/threads/:threadId/read", requireGuardian, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const threadId = req.params.threadId;

    await setTenantRls(db, tenantId);

    const part = await ensureUserIsParticipant(db, tenantId, threadId, userId);
    if (!part) return res.status(404).json({ error: "Thread not found" });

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

/* =========================================================
   Delete message (soft delete)
   DELETE /api/guardian/messages/messages/:messageId
   ========================================================= */

router.delete("/messages/:messageId", requireGuardian, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const messageId = req.params.messageId;

    await setTenantRls(db, tenantId);

    // Guardian can only delete their own messages.
    const r = await db.query(
      `
        UPDATE messages
        SET deleted_at = NOW()
        WHERE tenant_id = $1
          AND message_id = $2
          AND sender_user_id = $3
          AND deleted_at IS NULL
        RETURNING message_id
      `,
      [tenantId, messageId, userId]
    );

    if (!r.rowCount) return res.status(404).json({ error: "Message not found" });
    return res.json({ ok: true });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to delete message" });
  }
});

/* =========================================================
   Delete thread (hard delete for all participants)
   - matches teacherMessages behavior (hard delete)
   DELETE /api/guardian/messages/threads/:threadId
   ========================================================= */

router.delete("/threads/:threadId", requireGuardian, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    const threadId = req.params.threadId;

    await setTenantRls(db, tenantId);

    const part = await ensureUserIsParticipant(db, tenantId, threadId, userId);
    if (!part) return res.status(404).json({ error: "Thread not found" });

    await beginTx(db, tenantId);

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

export default router;
