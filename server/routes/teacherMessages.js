// server/routes/teacherMessages.js
import express from "express";
import { requireTeacher } from "../middleware/authMiddleware.js";

const router = express.Router();

function dbg(...args) {
  console.log("[teacherMessages]", ...args);
}

/**
 * Global router hit logger + response markers.
 * This proves the request reached THIS router even if you miss console logs.
 */
router.use((req, res, next) => {
  const reqId = `tm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  // stamp request id for correlation
  req._tm_req_id = reqId;

  // PROOF headers (visible in browser network tab)
  res.setHeader("x-tm-router", "teacherMessages");
  res.setHeader("x-tm-req-id", reqId);

  // Stop caches messing with debug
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

/**
 * Hard ping endpoint to confirm mount + reachability.
 * Hit: /api/teacher/messages/__ping
 */
router.get("/__ping", (req, res) => {
  return res.json({
    ok: true,
    router: "teacherMessages",
    reqId: req._tm_req_id,
    url: req.originalUrl,
    method: req.method,
    time: new Date().toISOString(),
    hasAuthHeader: !!req.headers?.authorization,
  });
});

async function debugDbContext(db) {
  const who = await db.query(
    `SELECT
       current_user AS db_user,
       current_setting('app.current_tenant_id', true) AS app_tenant,
       inet_client_addr() AS client_addr,
       pg_backend_pid() AS pid;`
  );
  return who.rows?.[0] || {};
}

/* =========================================================
   Tenant / RLS handling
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

/* =========================================================
   TX helpers
   ========================================================= */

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
   Data helpers
   ========================================================= */

async function ensureTeacherOwnsSection(db, tenantId, teacherUserId, sectionId) {
  const q = `
    SELECT 1
    FROM sections s
    WHERE s.tenant_id = $1
      AND s.section_id = $2
      AND s.teacher_user_id = $3
      AND COALESCE(s.is_archived, false) = false
    LIMIT 1
  `;
  const r = await db.query(q, [tenantId, sectionId, teacherUserId]);
  return r.rowCount > 0;
}

async function getSectionLabel(db, tenantId, sectionId) {
  const q = `
    SELECT s.section_id, s.code AS section_code, c.name AS class_name
    FROM sections s
    LEFT JOIN classes c ON c.class_id = s.class_id AND c.tenant_id = s.tenant_id
    WHERE s.tenant_id = $1 AND s.section_id = $2
    LIMIT 1
  `;
  const r = await db.query(q, [tenantId, sectionId]);
  if (!r.rowCount) return { section_code: "Class", class_name: "Class" };
  const row = r.rows[0];
  return { section_code: row.section_code || "Class", class_name: row.class_name || "Class" };
}


async function getAllStudentUserIdsInSection(db, tenantId, sectionId) {
  const q = `
    SELECT DISTINCT st.user_id AS user_id
    FROM enrollments e
    JOIN students st
      ON st.student_id = e.student_id AND st.tenant_id = e.tenant_id
    WHERE e.tenant_id = $1
      AND e.section_id = $2
      AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      AND st.user_id IS NOT NULL
  `;
  const r = await db.query(q, [tenantId, sectionId]);
  return (r.rows || []).map((x) => x.user_id).filter(Boolean);
}

async function getAllGuardianUserIdsInSection(db, tenantId, sectionId) {
  const q = `
    SELECT DISTINCT g.user_id AS user_id
    FROM enrollments e
    JOIN student_guardians sg
      ON sg.tenant_id = e.tenant_id
     AND sg.student_id = e.student_id
    JOIN guardians g
      ON g.tenant_id = sg.tenant_id
     AND g.guardian_id = sg.guardian_id
    WHERE e.tenant_id = $1
      AND e.section_id = $2
      AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      AND g.user_id IS NOT NULL
  `;
  const r = await db.query(q, [tenantId, sectionId]);
  return (r.rows || []).map((x) => x.user_id).filter(Boolean);
}

async function getGuardiansRosterInSection(db, tenantId, sectionId) {
  const q = `
    SELECT DISTINCT
      g.guardian_id,
      g.user_id,
      COALESCE(u.full_name, u.email, 'Parent') AS full_name,
      u.avatar_url
    FROM enrollments e
    JOIN student_guardians sg
      ON sg.tenant_id = e.tenant_id
     AND sg.student_id = e.student_id
    JOIN guardians g
      ON g.tenant_id = sg.tenant_id
     AND g.guardian_id = sg.guardian_id
    LEFT JOIN users u
      ON u.tenant_id = g.tenant_id
     AND u.user_id = g.user_id
    WHERE e.tenant_id = $1
      AND e.section_id = $2
      AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      AND g.user_id IS NOT NULL
    ORDER BY full_name ASC
  `;
  const r = await db.query(q, [tenantId, sectionId]);
  return r.rows || [];
}

async function filterGuardianUserIdsToSection(db, tenantId, sectionId, guardianUserIds) {
  if (!Array.isArray(guardianUserIds) || guardianUserIds.length === 0) return [];
  const q = `
    SELECT DISTINCT g.user_id
    FROM enrollments e
    JOIN student_guardians sg
      ON sg.tenant_id = e.tenant_id
     AND sg.student_id = e.student_id
    JOIN guardians g
      ON g.tenant_id = sg.tenant_id
     AND g.guardian_id = sg.guardian_id
    WHERE e.tenant_id = $1
      AND e.section_id = $2
      AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      AND g.user_id = ANY($3::uuid[])
  `;
  const r = await db.query(q, [tenantId, sectionId, guardianUserIds]);
  return (r.rows || []).map((x) => x.user_id).filter(Boolean);
}

async function getUserNamesByUserIds(db, tenantId, userIds) {
  if (!Array.isArray(userIds) || userIds.length === 0) return [];
  const q = `
    SELECT u.user_id, COALESCE(u.full_name, u.email, 'User') AS full_name
    FROM users u
    WHERE u.tenant_id = $1
      AND u.user_id = ANY($2::uuid[])
    ORDER BY full_name ASC
  `;
  const r = await db.query(q, [tenantId, userIds]);
  return (r.rows || []).map((x) => x.full_name).filter(Boolean);
}

async function getStudentUserIdsInSection(db, tenantId, sectionId, studentIds) {
  if (!Array.isArray(studentIds) || studentIds.length === 0) return [];

  const q = `
    SELECT DISTINCT s.user_id
    FROM enrollments e
    JOIN students s
      ON s.student_id = e.student_id
     AND s.tenant_id = e.tenant_id
    WHERE e.tenant_id = $1
      AND e.section_id = $2
      AND e.student_id = ANY($3::uuid[])
      AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      AND s.user_id IS NOT NULL
  `;
  const r = await db.query(q, [tenantId, sectionId, studentIds]);
  return r.rows.map((x) => x.user_id).filter(Boolean);
}

async function getGuardianUserIdsForStudentsInSection(db, tenantId, sectionId, studentIds) {
  if (!Array.isArray(studentIds) || studentIds.length === 0) return [];

  // Guardians are linked via student_guardians -> guardians (which links to users via guardians.user_id)
  const q = `
    SELECT DISTINCT g.user_id
    FROM enrollments e
    JOIN student_guardians sg
      ON sg.tenant_id = e.tenant_id
     AND sg.student_id = e.student_id
    JOIN guardians g
      ON g.tenant_id = sg.tenant_id
     AND g.guardian_id = sg.guardian_id
    WHERE e.tenant_id = $1
      AND e.section_id = $2
      AND e.student_id = ANY($3::uuid[])
      AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      AND g.user_id IS NOT NULL
  `;
  const r = await db.query(q, [tenantId, sectionId, studentIds]);
  return r.rows.map((x) => x.user_id).filter(Boolean);
}

async function getStudentNamesInSection(db, tenantId, sectionId, studentIds) {
  if (!Array.isArray(studentIds) || studentIds.length === 0) return [];

  const q = `
    SELECT
      st.student_id,
      COALESCE(u.full_name, st.student_no, 'Student') AS full_name
    FROM enrollments e
    JOIN students st
      ON st.tenant_id = e.tenant_id
     AND st.student_id = e.student_id
    LEFT JOIN users u
      ON u.tenant_id = st.tenant_id
     AND u.user_id = st.user_id
    WHERE e.tenant_id = $1
      AND e.section_id = $2
      AND e.student_id = ANY($3::uuid[])
      AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
    ORDER BY COALESCE(u.full_name, st.student_no) ASC
  `;
  const r = await db.query(q, [tenantId, sectionId, studentIds]);
  return (r.rows || []).map((x) => x.full_name).filter(Boolean);
}


async function ensureUserIsParticipant(db, tenantId, threadId, userId) {
  const q = `
    SELECT participant_id, last_read_at, is_archived
    FROM message_thread_participants
    WHERE tenant_id = $1 AND thread_id = $2 AND user_id = $3
    LIMIT 1
  `;
  const r = await db.query(q, [tenantId, threadId, userId]);
  if (!r.rowCount) return null;
  return r.rows[0];
}

/* =========================================================
   Routes (Teacher-only)
   Base path when mounted: /api/teacher/messages/*
   ========================================================= */

router.get("/unread-count", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const q = `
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
    const r = await db.query(q, [tenantId, userId]);
    return res.json({ count: r.rows?.[0]?.count ?? 0 });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to load unread count" });
  }
});

router.get("/threads", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const q = `
      SELECT
        mt.thread_id,
        mt.thread_type,
        mt.title,
        mt.created_at,
        mt.updated_at,
        mt.last_message_at,
        p.last_read_at,
        CASE
          WHEN mt.last_message_at IS NOT NULL
           AND mt.last_message_at > COALESCE(p.last_read_at, to_timestamp(0))
          THEN 1 ELSE 0
        END AS unread_count,
        lm.body AS last_message_body
      FROM message_threads mt
      JOIN message_thread_participants p
        ON p.tenant_id = mt.tenant_id
       AND p.thread_id = mt.thread_id
       AND p.user_id = $2
       AND COALESCE(p.is_archived,false) = false
      LEFT JOIN LATERAL (
        SELECT m.body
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

/**
 * DELETE /api/teacher/messages/threads/:threadId
 * "Delete" a conversation for the current user by archiving their participant row.
 * This does NOT delete the thread/messages for other participants.
 */
/**
 * DELETE /api/teacher/messages/threads/:threadId
 * Permanently deletes the thread for ALL participants (DB hard delete).
 */
router.delete("/threads/:threadId", requireTeacher, async (req, res) => {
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


/**
 * GET /api/teacher/messages/sections/:sectionId/students?debug=1
 */
router.get("/sections/:sectionId/students", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const sectionId = req.params.sectionId;
  const wantDebug = String(req.query?.debug || "") === "1";

  const dbgPayload = {
    reqId: req._tm_req_id,
    url: req.originalUrl,
    method: req.method,
    sectionId,
    client: {
      ip: req.headers["x-forwarded-for"] || req.socket?.remoteAddress || null,
      ua: req.headers["user-agent"] || null,
      origin: req.headers.origin || null,
      referer: req.headers.referer || null,
      hasAuthHeader: !!req.headers.authorization,
      authHeaderPrefix: req.headers.authorization
        ? String(req.headers.authorization).slice(0, 18) + "…"
        : null,
    },
    auth: {
      authUser: {
        user_id: req.authUser?.user_id,
        tenant_id: req.authUser?.tenant_id,
        role: req.authUser?.role,
        email: req.authUser?.email,
      },
      reqUser: req.user || null,
      derived: {},
    },
    db: {
      context: null,
    },
    ownership: {
      sectionRowVisible: null,
      owns: null,
    },
    counts: {
      enrollments_total: null,
      enrollments_active_norm: null,
      enrollments_by_status: [],
      joined_students: null,
      roster_rows: null,
      user_join: null,
    },
    samples: {
      enrollments_missing_student: [],
      roster: [],
    },
  };

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);
    dbgPayload.auth.derived = { tenantId, userId };

    await setTenantRls(db, tenantId);
    dbgPayload.db.context = await debugDbContext(db);

    dbg("ROSTER DEBUG START", dbgPayload);

    // prove section exists/visible
    const sectionRow = await db.query(
      `
      SELECT tenant_id, section_id, teacher_user_id, is_archived
      FROM sections
      WHERE tenant_id = $1 AND section_id = $2
      LIMIT 1
      `,
      [tenantId, sectionId]
    );
    dbgPayload.ownership.sectionRowVisible = sectionRow.rows?.[0] || null;

    // ownership check
    const owns = await ensureTeacherOwnsSection(db, tenantId, userId, sectionId);
    dbgPayload.ownership.owns = owns;

    if (!owns) {
      dbg("ROSTER OWNERSHIP FAIL", dbgPayload);
      return res.status(403).json({
        error: "Not allowed for this class",
        ...(wantDebug ? { debug: dbgPayload } : {}),
      });
    }

    // stage 1 total enrollments
    const eAll = await db.query(
      `SELECT COUNT(*)::int AS n FROM enrollments e WHERE e.tenant_id = $1 AND e.section_id = $2`,
      [tenantId, sectionId]
    );
    dbgPayload.counts.enrollments_total = eAll.rows?.[0]?.n ?? 0;

    // stage 2 "active" enrollments by your normalization
    const eActive = await db.query(
      `
      SELECT COUNT(*)::int AS n
      FROM enrollments e
      WHERE e.tenant_id = $1
        AND e.section_id = $2
        AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      `,
      [tenantId, sectionId]
    );
    dbgPayload.counts.enrollments_active_norm = eActive.rows?.[0]?.n ?? 0;

    // stage 3 status distribution
    const eByStatus = await db.query(
      `
      SELECT
        COALESCE(NULLIF(UPPER(e.status), ''), '(NULL/EMPTY)') AS status_norm,
        COUNT(*)::int AS n
      FROM enrollments e
      WHERE e.tenant_id = $1 AND e.section_id = $2
      GROUP BY 1
      ORDER BY n DESC
      `,
      [tenantId, sectionId]
    );
    dbgPayload.counts.enrollments_by_status = eByStatus.rows || [];

    // stage 4 join students
    const joinedStudents = await db.query(
      `
      SELECT COUNT(*)::int AS n
      FROM enrollments e
      JOIN students st
        ON st.tenant_id = e.tenant_id
       AND st.student_id = e.student_id
      WHERE e.tenant_id = $1
        AND e.section_id = $2
        AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      `,
      [tenantId, sectionId]
    );
    dbgPayload.counts.joined_students = joinedStudents.rows?.[0]?.n ?? 0;

    // stage 5 missing join samples
    const missingStudentJoin = await db.query(
      `
      SELECT e.student_id, e.status
      FROM enrollments e
      LEFT JOIN students st
        ON st.tenant_id = e.tenant_id
       AND st.student_id = e.student_id
      WHERE e.tenant_id = $1
        AND e.section_id = $2
        AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
        AND st.student_id IS NULL
      LIMIT 3
      `,
      [tenantId, sectionId]
    );
    dbgPayload.samples.enrollments_missing_student = missingStudentJoin.rows || [];

    // stage 6 roster
    const rosterQ = `
      SELECT
        st.student_id,
        st.student_no,
        st.user_id AS student_user_id,
        u.user_id,
        u.full_name,
        u.avatar_url
      FROM enrollments e
      JOIN students st
        ON st.tenant_id = e.tenant_id
       AND st.student_id = e.student_id
      LEFT JOIN users u
        ON u.tenant_id = st.tenant_id
       AND u.user_id = st.user_id
      WHERE e.tenant_id = $1
        AND e.section_id = $2
        AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      ORDER BY u.full_name NULLS LAST, st.student_no NULLS LAST
    `;
    const rosterR = await db.query(rosterQ, [tenantId, sectionId]);
    dbgPayload.counts.roster_rows = rosterR.rowCount;
    dbgPayload.samples.roster = (rosterR.rows || []).slice(0, 3);

    // stage 7 user join visibility
    const withUsers = await db.query(
      `
      SELECT
        COUNT(*)::int AS roster_rows,
        COUNT(u.user_id)::int AS with_user_rows,
        COUNT(st.user_id)::int AS students_with_user_id
      FROM enrollments e
      JOIN students st
        ON st.tenant_id = e.tenant_id
       AND st.student_id = e.student_id
      LEFT JOIN users u
        ON u.tenant_id = st.tenant_id
       AND u.user_id = st.user_id
      WHERE e.tenant_id = $1
        AND e.section_id = $2
        AND COALESCE(NULLIF(UPPER(e.status), ''), 'ACTIVE') = 'ACTIVE'
      `,
      [tenantId, sectionId]
    );
    dbgPayload.counts.user_join = withUsers.rows?.[0] || null;

    dbg("ROSTER DEBUG END", dbgPayload);

    return res.json({
      students: rosterR.rows || [],
      ...(wantDebug ? { debug: dbgPayload } : {}),
    });
  } catch (e) {
    dbgPayload.error = { message: e?.message, code: e?.code, stack: e?.stack };
    dbg("ROSTER DEBUG ERROR", dbgPayload);

    const status = e?.statusCode || 500;
    return res.status(status).json({
      error: e?.message || "Failed to load class roster",
      ...(wantDebug ? { debug: dbgPayload } : {}),
    });
  }
});

/**
 * GET /api/teacher/messages/sections/:sectionId/parents?debug=1
 * Returns guardians (parents) for active enrollments in the section.
 */
router.get("/sections/:sectionId/parents", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const sectionId = req.params.sectionId;
  const wantDebug = String(req.query?.debug || "") === "1";

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const owns = await ensureTeacherOwnsSection(db, tenantId, userId, sectionId);
    if (!owns) return res.status(403).json({ error: "Not allowed for this class" });

    const parents = await getGuardiansRosterInSection(db, tenantId, sectionId);

    return res.json({
      parents,
      ...(wantDebug ? { debug: { count: parents.length, sample: parents.slice(0, 3) } } : {}),
    });
  } catch (e) {
    const status = e?.statusCode || 500;
    return res.status(status).json({ error: e?.message || "Failed to load parents" });
  }
});


/**
 * POST /api/teacher/messages/threads
 */
router.post("/threads", requireTeacher, async (req, res) => {
  const db = req.db;
  if (!db?.query) return res.status(500).json({ error: "DB not available on req.db" });

  const sectionId = req.body?.section_id;
  const mode = String(req.body?.mode || "BROADCAST").toUpperCase(); // BROADCAST | PM
  const target = String(req.body?.target || "STUDENTS").toUpperCase(); // STUDENTS | PARENTS
  const studentIds = Array.isArray(req.body?.student_ids) ? req.body.student_ids : [];
  const recipientUserIdsIn = Array.isArray(req.body?.recipient_user_ids) ? req.body.recipient_user_ids : [];
  const body = String(req.body?.body || "").trim();
  const bodyFormat = String(req.body?.body_format || "PLAIN").toUpperCase();

  if (!sectionId) return res.status(400).json({ error: "section_id is required" });
  if (!body) return res.status(400).json({ error: "body is required" });
  if (!["BROADCAST", "PM"].includes(mode)) return res.status(400).json({ error: "Invalid mode" });
  if (!["STUDENTS", "PARENTS"].includes(target)) return res.status(400).json({ error: "Invalid target" });
  if (!["PLAIN", "HTML"].includes(bodyFormat)) return res.status(400).json({ error: "Invalid body_format" });

  try {
    const tenantId = getTenantId(req);
    const userId = getUserId(req);

    await setTenantRls(db, tenantId);

    const owns = await ensureTeacherOwnsSection(db, tenantId, userId, sectionId);
    if (!owns) return res.status(403).json({ error: "Not allowed for this class" });

    const { section_code, class_name } = await getSectionLabel(db, tenantId, sectionId);

    

    
    let recipientUserIds = [];
    let pmNames = [];

    if (mode === "BROADCAST") {
      if (target === "STUDENTS") {
        recipientUserIds = await getAllStudentUserIdsInSection(db, tenantId, sectionId);
      } else {
        recipientUserIds = await getAllGuardianUserIdsInSection(db, tenantId, sectionId);
      }
      if (recipientUserIds.length === 0) return res.status(400).json({ error: "No recipients found" });
    } else {
      // PM
      if (target === "STUDENTS") {
        if (studentIds.length === 0) return res.status(400).json({ error: "student_ids is required for PM students" });

        const studentRecipientIds = await getStudentUserIdsInSection(db, tenantId, sectionId, studentIds);
        pmNames = await getStudentNamesInSection(db, tenantId, sectionId, studentIds);

        recipientUserIds = Array.from(new Set(studentRecipientIds));
        if (recipientUserIds.length === 0) return res.status(400).json({ error: "No valid student recipients in this class" });
      } else {
        if (recipientUserIdsIn.length === 0) return res.status(400).json({ error: "recipient_user_ids is required for PM parents" });

        const filtered = await filterGuardianUserIdsToSection(db, tenantId, sectionId, recipientUserIdsIn);
        pmNames = await getUserNamesByUserIds(db, tenantId, filtered);

        recipientUserIds = Array.from(new Set(filtered));
        if (recipientUserIds.length === 0) return res.status(400).json({ error: "No valid parent recipients in this class" });
      }
    }

    await beginTx(db, tenantId);

    
    
    const threadType = "GROUP";

    // Thread keys:
    // - Broadcasts are grouped per section + target
    // - PMs reuse a thread only when exactly one recipient is selected
    const dmKey =
      mode === "BROADCAST"
        ? `CLASS_BROADCAST:${target}:${sectionId}`
        : target === "STUDENTS" && studentIds.length === 1
          ? `PM_STUDENT:${sectionId}:${studentIds[0]}`
          : target === "PARENTS" && recipientUserIds.length === 1
            ? `PM_PARENT:${sectionId}:${recipientUserIds[0]}`
            : null;

    const title =
      mode === "BROADCAST"
        ? `Broadcast • ${target === "PARENTS" ? "Parents" : "Students"} • ${class_name} (${section_code})`
        : pmNames.length === 1
          ? `Message • ${pmNames[0]}`
          : pmNames.length > 1
            ? `Message • ${pmNames[0]} + ${pmNames.length - 1} others`
            : `Message • ${target === "PARENTS" ? "Parent" : "Student"}`;

    let threadId = null;

    if (dmKey) {
      const existing = await db.query(
        `SELECT thread_id FROM message_threads WHERE tenant_id = $1 AND dm_key = $2 LIMIT 1`,
        [tenantId, dmKey]
      );
      threadId = existing.rows?.[0]?.thread_id || null;
    }

    if (!threadId) {
      const ins = await db.query(
        `
          INSERT INTO message_threads (tenant_id, thread_type, title, created_by_user_id, dm_key)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING thread_id
        `,
        [tenantId, threadType, title, userId, dmKey]
      );
      threadId = ins.rows?.[0]?.thread_id;
    }

    if (!threadId) throw new Error("Failed to create thread");

    const allUserIds = Array.from(new Set([userId, ...recipientUserIds]));
    for (const uid of allUserIds) {
      await db.query(
        `
          INSERT INTO message_thread_participants (tenant_id, thread_id, user_id)
          VALUES ($1, $2, $3)
          ON CONFLICT (tenant_id, thread_id, user_id) DO NOTHING
        `,
        [tenantId, threadId, uid]
      );
    }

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

router.get("/threads/:threadId", requireTeacher, async (req, res) => {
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

router.post("/threads/:threadId/messages", requireTeacher, async (req, res) => {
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

router.post("/threads/:threadId/read", requireTeacher, async (req, res) => {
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


//integrate voice/video/scren share feature. 
