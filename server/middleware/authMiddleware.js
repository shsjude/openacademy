// C:\Users\otunb\openacademy\server\middleware\authMiddleware.js
import dotenv from "dotenv";
dotenv.config();

import jwt from "jsonwebtoken";
import jwksClient from "jwks-rsa";

/* =========================
   DEBUG (toggle with AUTH_DEBUG=true)
   ========================= */
const AUTH_DEBUG = String(process.env.AUTH_DEBUG || "").toLowerCase() === "true";
function dlog(...args) {
  if (AUTH_DEBUG) console.log(...args);
}

/* =========================
   DB CLIENT ATTACHMENT (ROBUST)
   =========================
   ✅ Contract preserved:
     - req.db is a single pooled client per request
     - tenant config set by setSessionTenant()
     - cleanup resets tenant + releases pooled connection
   ✅ Fixes:
     - NO connection leak on retry (released flag no longer blocks final cleanup)
     - res.close only destroys when response didn't finish
     - Always releases/destroys on finish/aborted
     - Handles client 'error' safely
     - Optional ONE-TIME retry ONLY if socket dies before tx begins
*/
export function attachDbClient(pool) {
  if (!pool || typeof pool.connect !== "function") {
    throw new Error("attachDbClient(pool) requires a pg Pool instance");
  }

  return function dbClientMiddleware(req, res, next) {
    let released = false;
    let client = null;
    let hasBegunTx = false;
    let retriedQueryOnce = false;
    let clientErrored = false;

    const safeUrl = `${req.method} ${req.originalUrl}`;

    const isRetryableConnError = (err) => {
      const msg = String(err?.message || "").toLowerCase();
      const code = String(err?.code || "").toLowerCase();

      return (
        msg.includes("connection terminated unexpectedly") ||
        msg.includes("server closed the connection unexpectedly") ||
        msg.includes("connection terminated") ||
        msg.includes("terminating connection due to administrator command") ||
        msg.includes("connection reset by peer") ||
        msg.includes("socket hang up") ||
        msg.includes("econnreset") ||
        msg.includes("etimedout") ||
        msg.includes("timeout exceeded when trying to connect") ||
        code === "57p01" || // admin shutdown
        code === "57p02" || // crash shutdown
        code === "57p03" || // cannot connect now
        code === "08006" || // connection failure
        code === "08003" // connection does not exist
      );
    };

    const onClientError = (err) => {
      // Important: prevent Node crash + mark this request's client as broken
      clientErrored = true;

      console.error("🔴 PostgreSQL client error (per-request client):", {
        url: req.originalUrl,
        method: req.method,
        message: err?.message,
        code: err?.code,
        stack: err?.stack,
      });

      // Best-effort final cleanup (destroy)
      void finalCleanup(true);
    };

    /**
     * Destroys the CURRENT client (if any) WITHOUT marking the request as released.
     * This is crucial so the request can continue with a new client
     * and still be released at the end.
     */
    const destroyCurrentClient = async (whyErr) => {
      if (!client) return;

      const c = client;
      client = null;

      try {
        c.removeListener("error", onClientError);
      } catch (_) {}

      // No rollback/reset here because the connection is broken / being destroyed
      try {
        c.release(whyErr || new Error("pg client destroyed"));
      } catch (_) {}

      dlog(`[attachDbClient] destroyed current client | ${safeUrl}`);
    };

    /**
     * Final cleanup for the request (runs once).
     * - Rolls back if needed (best effort)
     * - Resets tenant config
     * - Releases or destroys
     */
    const finalCleanup = async (forceDestroy = false) => {
      if (released) return;
      released = true;

      if (!client) return;

      const c = client;
      client = null;

      try {
        c.removeListener("error", onClientError);
      } catch (_) {}

      // Best-effort rollback if a tx began and connection looks healthy
      if (hasBegunTx && !clientErrored && !forceDestroy) {
        try {
          await c.query("ROLLBACK");
        } catch (_) {}
      }

      // Ensure session context doesn't leak (only if we’re not destroying)
      if (!clientErrored && !forceDestroy) {
        // Tenant scope
        try {
          await c.query("RESET app.current_tenant_id");
        } catch (_) {
          try {
            await c.query("SELECT set_config('app.current_tenant_id', '', false);");
          } catch (_) {}
        }

        // Superadmin / role flags
        try {
          await c.query("RESET app.is_superadmin");
        } catch (_) {
          try {
            await c.query("SELECT set_config('app.is_superadmin', '', false);");
          } catch (_) {}
        }

        try {
          await c.query("RESET app.current_user_role");
        } catch (_) {
          try {
            await c.query("SELECT set_config('app.current_user_role', '', false);");
          } catch (_) {}
        }
      }
      }

      try {
        if (forceDestroy || clientErrored) {
          c.release(new Error("pg client destroyed during cleanup"));
        } else {
          c.release();
        }
      } catch (_) {}

      dlog(`[attachDbClient] released db client | ${safeUrl}`);
    };

    const wrapClientQuery = (c) => {
      const rawQuery = c.query.bind(c);

      c.query = async (...args) => {
        const sql = typeof args?.[0] === "string" ? args[0] : "";

        // tx detection
        if (/^\s*begin\b/i.test(sql)) hasBegunTx = true;
        if (/^\s*commit\b/i.test(sql)) hasBegunTx = false;
        if (/^\s*rollback\b/i.test(sql)) hasBegunTx = false;

        try {
          return await rawQuery(...args);
        } catch (err) {
          // If client already errored, just throw
          if (clientErrored) throw err;

          // Never retry inside a transaction (cannot safely hop connections)
          if (!retriedQueryOnce && !hasBegunTx && isRetryableConnError(err)) {
            retriedQueryOnce = true;

            // Destroy the broken client, but DO NOT mark request released
            try {
              await destroyCurrentClient(err);
            } catch (_) {}

            // Reconnect and retry once
            try {
              const newClient = await pool.connect();
              client = newClient;
              clientErrored = false;
              hasBegunTx = false;

              client.on("error", onClientError);
              wrapClientQuery(client);
              req.db = client;

              dlog(
                `[attachDbClient] reconnected db client after retryable error | ${safeUrl}`
              );

              // Retry the same query once on the new connection
              return await client.query(...args);
            } catch (reconnectErr) {
              throw reconnectErr;
            }
          }

          throw err;
        }
      };

      return c;
    };

    // Ensure cleanup happens even if the connection is closed early
    res.on("finish", () => void finalCleanup(false));

    // Only force-destroy if response did NOT finish normally
    res.on("close", () => {
      if (!res.writableEnded) void finalCleanup(true);
    });

    req.on?.("aborted", () => void finalCleanup(true));

    pool
      .connect()
      .then((c) => {
        client = c;

        // Catch client-level errors so they don't crash Node
        client.on("error", onClientError);

        // Wrap query for safe retry + tx tracking
        wrapClientQuery(client);

        req.db = client;

        dlog(`[attachDbClient] attached db client | ${safeUrl}`);

        return next();
      })
      .catch((err) => {
        void finalCleanup(true);
        return next(err);
      });
  };

// -------------------- AUTH BELOW --------------------

const jwks = jwksClient({
  jwksUri: process.env.COGNITO_JWKS_URL,
  cache: true,
  rateLimit: true,
});

/**
 * jwks-rsa helper for jsonwebtoken verify callback
 */
function getKey(header, callback) {
  jwks.getSigningKey(header.kid, (err, key) => {
    if (err) return callback(err);
    const signingKey = key.getPublicKey();
    callback(null, signingKey);
  });
}

/**
 * Normalize roles so these all match:
 *  - "SCHOOLADMIN"
 *  - "SCHOOL_ADMIN"
 *  - "School Admin"
 *  - "school-admin"
 */
function normalizeRole(role) {
  return String(role || "")
    .trim()
    .toUpperCase()
    .replaceAll("-", "_")
    .replaceAll(" ", "_");
}

/**
 * ✅ IMPORTANT FIX FOR PDF VIEW:
 * Browsers opening a new tab often do NOT send Authorization headers.
 * So we accept token from either:
 *  - Authorization: Bearer <token>
 *  - query param: ?token=<token>
 */
async function verifyCognitoTokenFromHeader(req) {
  const raw = req.headers.authorization || "";
  const headerToken = raw.replace("Bearer ", "").trim();
  const queryToken = (req.query?.token || "").toString().trim();

  const token = headerToken || queryToken;

  if (!token) {
    dlog(
      `[authMiddleware] Missing token | ${req.method} ${req.originalUrl} | hasAuthHeader=${!!req.headers.authorization} hasQueryToken=${!!req.query?.token}`
    );
    const err = new Error("Missing token");
    err.statusCode = 401;
    throw err;
  }

  const region = String(process.env.COGNITO_REGION || "").trim();
  const poolId = String(process.env.COGNITO_USER_POOL_ID || "").trim();

  if (!region || !poolId) {
    const err = new Error("COGNITO_REGION / COGNITO_USER_POOL_ID not configured");
    err.statusCode = 500;
    throw err;
  }

  const issuer = `https://cognito-idp.${region}.amazonaws.com/${poolId}`;

  const decoded = await new Promise((resolve, reject) => {
    jwt.verify(token, getKey, { algorithms: ["RS256"], issuer }, (err, decodedToken) =>
      err ? reject(err) : resolve(decodedToken)
    );
  });

  dlog(
    `[authMiddleware] token ok | ${req.method} ${req.originalUrl} | sub=${decoded?.sub || "n/a"} email=${decoded?.email || "n/a"}`
  );

  return decoded;
}

/**
 * Set tenant context for remainder of THIS REQUEST/CONNECTION.
 * attachDbClient() resets it on release.
 */
async function setSessionTenant(db, tenantId, role) {
  const normalizedRole = normalizeRole(role);

  // Always stamp role/user flags for DB-side helpers (RLS/triggers)
  // NOTE: set_config(..., false) => scoped to the current transaction/connection.
  try {
    await db.query("SELECT set_config('app.current_user_role', $1, false);", [normalizedRole || ""]);
  } catch (_) {}

  // SUPERADMIN: do NOT bind this connection to a specific tenant.
  // Tenant-scoped operations that need a tenant must set it explicitly in the route.
  if (normalizedRole === "SUPERADMIN") {
    try {
      await db.query("SELECT set_config('app.is_superadmin', 'true', false);");
    } catch (_) {}

    // Clear tenant context so tenant enforcement can treat this as "not scoped"
    // (works with policies using NULLIF(current_setting(..., true),'')::uuid)
    try {
      await db.query("SELECT set_config('app.current_tenant_id', '', false);");
    } catch (_) {}
    return;
  }

  // Non-superadmin: bind to tenant
  try {
    await db.query("SELECT set_config('app.is_superadmin', 'false', false);");
  } catch (_) {}

  if (!tenantId) return;
  await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);
}

/**
 * Try to load user with tenant_name.
 * If tenants join is blocked by RLS, fallback to users-only.
 */
async function fetchUserRow(db, whereSql, params, orderSql = "") {
  // 1) preferred (includes tenant_name)
  try {
    const r = await db.query(
      `
      SELECT
        u.*,
        t.name AS tenant_name
      FROM users u
      LEFT JOIN tenants t
        ON t.tenant_id = u.tenant_id
      ${whereSql}
      ${orderSql}
      LIMIT 1
    `,
      params
    );
    if (r.rowCount) return r.rows[0];
  } catch (e) {
    dlog(
      "[authMiddleware] tenants join blocked/fails, falling back to users-only:",
      e?.message || e
    );
  }

  // 2) fallback
  const r2 = await db.query(
    `
    SELECT u.*
    FROM users u
    ${whereSql}
    ${orderSql}
    LIMIT 1
  `,
    params
  );

  return r2.rowCount ? r2.rows[0] : null;
}

/**
 * Loads req.authUser from Cognito token + DB user row.
 * Also sets tenant config on this DB connection for the rest of the request.
 */
async function loadAuthUser(req) {
  if (req.authUser) return req.authUser;

  const decoded = await verifyCognitoTokenFromHeader(req);

  const cognitoSub = decoded?.sub || null;
  const email = decoded?.email || null;

  if (!cognitoSub && !email) {
    const err = new Error("Token missing sub/email");
    err.statusCode = 403;
    throw err;
  }

  const db = req.db;
  if (!db) {
    const err = new Error("Database connection not attached to request");
    err.statusCode = 500;
    throw err;
  }

  let user = null;

  if (cognitoSub) {
    user = await fetchUserRow(db, "WHERE u.cognito_sub = $1", [cognitoSub]);
  }

  if (!user && email) {
    user = await fetchUserRow(db, "WHERE u.email = $1", [email], "ORDER BY u.is_active DESC");
  }

  if (!user) {
    const err = new Error("User not found in DB");
    err.statusCode = 404;
    throw err;
  }

  if (!user.tenant_id) {
    const err = new Error("User missing tenant_id");
    err.statusCode = 500;
    throw err;
  }

  req.authUser = {
    ...user,
    role: normalizeRole(user.role),
  };

  await setSessionTenant(db, user.tenant_id, req.authUser.role);

  console.log(
    `[authMiddleware] ✅ loadAuthUser | user_id=${req.authUser.user_id} tenant_id=${req.authUser.tenant_id} role=${req.authUser.role} email=${req.authUser.email || "n/a"}`
  );

  return req.authUser;
}

/* =========================================================
   ✅ Role Context Hydration (req.user)
   Fixes: Missing tenant_id/student_id in /student/*
   Fixes: TEACHER schema has no teachers table (use users.user_id)
   ========================================================= */

async function tableExists(db, tableName) {
  try {
    const r = await db.query("SELECT to_regclass($1) AS reg;", [`public.${tableName}`]);
    return !!(r.rowCount && r.rows[0] && r.rows[0].reg);
  } catch (_) {
    return false;
  }
}

async function hydrateRoleContext(req, authUser) {
  if (req.user && req.user.tenant_id && req.user.user_id) return req.user;

  const db = req.db;
  if (!db) {
    const err = new Error("Database connection not attached to request");
    err.statusCode = 500;
    throw err;
  }

  const role = normalizeRole(authUser?.role);

  const base = {
    user_id: authUser?.user_id || null,
    tenant_id: authUser?.tenant_id || null,
  };

  if (!base.user_id || !base.tenant_id) {
    const err = new Error("Auth user missing user_id/tenant_id");
    err.statusCode = 500;
    throw err;
  }

  // STUDENT
  if (role === "STUDENT") {
    let studentId = authUser?.student_id || null;

    console.log(
      `[authMiddleware] hydrateRoleContext(STUDENT) start | tenant_id=${base.tenant_id} user_id=${base.user_id} authUser.student_id=${authUser?.student_id || "n/a"}`
    );

    if (!studentId) {
      try {
        const r = await db.query(
          `
          SELECT s.student_id
          FROM students s
          WHERE s.tenant_id = $1
            AND s.user_id = $2
          LIMIT 1
        `,
          [base.tenant_id, base.user_id]
        );

        studentId = r.rowCount ? r.rows[0].student_id : null;

        console.log(
          `[authMiddleware] hydrateRoleContext(STUDENT) lookup ok | rowCount=${r.rowCount} student_id=${studentId || "n/a"}`
        );
      } catch (e) {
        console.error("[authMiddleware] student_id lookup failed (students table):", e);
        studentId = null;
      }
    }

    if (!studentId) {
      console.error(
        `[authMiddleware] ❌ hydrateRoleContext(STUDENT) FAILED | tenant_id=${base.tenant_id} user_id=${base.user_id} -> no matching row in students`
      );
      const err = new Error("Student record not found for this user");
      err.statusCode = 403;
      throw err;
    }

    req.user = { ...base, student_id: studentId };

    console.log(
      `[authMiddleware] ✅ req.user hydrated (STUDENT) | tenant_id=${req.user.tenant_id} user_id=${req.user.user_id} student_id=${req.user.student_id}`
    );

    return req.user;
  }

  // GUARDIAN
  if (role === "GUARDIAN") {
    let guardianId = authUser?.guardian_id || null;

    if (!guardianId) {
      try {
        const r = await db.query(
          `
          SELECT g.guardian_id
          FROM guardians g
          WHERE g.tenant_id = $1
            AND g.user_id = $2
          LIMIT 1
        `,
          [base.tenant_id, base.user_id]
        );
        guardianId = r.rowCount ? r.rows[0].guardian_id : null;
      } catch (e) {
        console.error("[authMiddleware] guardian_id lookup failed:", e);
        guardianId = null;
      }
    }

    req.user = { ...base, guardian_id: guardianId || null };
    dlog(
      `[authMiddleware] req.user hydrated (GUARDIAN) | tenant_id=${req.user.tenant_id} user_id=${req.user.user_id} guardian_id=${req.user.guardian_id || "n/a"}`
    );
    return req.user;
  }

  // TEACHER
  if (role === "TEACHER") {
    let teacherUserId = base.user_id;
    let teacherId = base.user_id;

    const hasTeachersTable = await tableExists(db, "teachers");
    if (hasTeachersTable) {
      try {
        const r = await db.query(
          `
          SELECT t.teacher_id
          FROM teachers t
          WHERE t.tenant_id = $1
            AND t.user_id = $2
          LIMIT 1
        `,
          [base.tenant_id, base.user_id]
        );
        const found = r.rowCount ? r.rows[0].teacher_id : null;
        if (found) teacherId = found;
      } catch (e) {
        console.error("[authMiddleware] teacher_id lookup failed (teachers table):", e);
      }
    } else {
      dlog("[authMiddleware] teachers table not found; using users.user_id as teacher identity");
    }

    req.user = {
      ...base,
      teacher_user_id: teacherUserId,
      teacher_id: teacherId,
    };

    dlog(
      `[authMiddleware] ✅ req.user hydrated (TEACHER) | tenant_id=${req.user.tenant_id} user_id=${req.user.user_id} teacher_user_id=${req.user.teacher_user_id} teacher_id=${req.user.teacher_id}`
    );
    return req.user;
  }

  req.user = { ...base };
  dlog(
    `[authMiddleware] req.user hydrated (DEFAULT) | tenant_id=${req.user.tenant_id} user_id=${req.user.user_id} role=${role}`
  );
  return req.user;
}

function handleAuthError(res, err) {
  console.error("❌ Auth middleware error:", err);

  if (err?.name === "TokenExpiredError") {
    return res.status(401).json({
      error: "TOKEN_EXPIRED",
      message: "Session expired. Please sign in again.",
      expiredAt: err.expiredAt || null,
    });
  }

  const msg = String(err?.message || "").toLowerCase();
  if (
    msg.includes("connection terminated unexpectedly") ||
    msg.includes("connection terminated") ||
    msg.includes("client was closed and is not queryable") ||
    msg.includes("socket hang up") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("timeout exceeded when trying to connect")
  ) {
    return res.status(503).json({
      error: "DB_CONNECTION_INTERRUPTED",
      message: "Temporary database connection issue. Please retry.",
    });
  }

  const status = err?.statusCode || 401;

  const message =
    status === 401
      ? "Unauthorized"
      : status === 403
      ? "Forbidden"
      : status === 404
      ? "User not found"
      : status === 500
      ? "Server error"
      : "Authentication failed";

  return res.status(status).json({ error: message });
}

export async function requireAuth(req, res, next) {
  try {
    await loadAuthUser(req);
    return next();
  } catch (err) {
    return handleAuthError(res, err);
  }
}

export function requireTeacherOrSchoolAdmin(req, res, next) {
  (async () => {
    try {
      const user = await loadAuthUser(req);

      const role = normalizeRole(user.role);
      if (role === "TEACHER" || role === "SCHOOLADMIN" || role === "SCHOOL_ADMIN") {
        await hydrateRoleContext(req, user);
        return next();
      }

      return res.status(403).json({ error: "Forbidden" });
    } catch (err) {
      return handleAuthError(res, err);
    }
  })();
}

function makeRoleGuard(allowedRoles = []) {
  const allowed = allowedRoles.map((r) => normalizeRole(r));

  return async function roleGuard(req, res, next) {
    try {
      const user = await loadAuthUser(req);
      const role = normalizeRole(user.role);

      const roleAliases = new Set([role]);
      if (role === "SCHOOLADMIN") roleAliases.add("SCHOOL_ADMIN");
      if (role === "SCHOOL_ADMIN") roleAliases.add("SCHOOLADMIN");

      const ok = [...roleAliases].some((r) => allowed.includes(r));

      if (!ok) {
        return res.status(403).json({
          error: "Forbidden – insufficient role",
          required_roles: allowed,
          current_role: role,
        });
      }

      await hydrateRoleContext(req, user);

      dlog(
        `[authMiddleware] role ok | role=${role} url=${req.method} ${req.originalUrl} | req.user=${JSON.stringify(
          req.user || {}
        )}`
      );

      return next();
    } catch (err) {
      return handleAuthError(res, err);
    }
  };
}

export const requireSuperAdmin = makeRoleGuard(["SUPERADMIN"]);
export const requireSchoolAdmin = makeRoleGuard(["SCHOOLADMIN", "SCHOOL_ADMIN"]);
export const requireTenantAdmin = makeRoleGuard(["SUPERADMIN", "SCHOOLADMIN", "SCHOOL_ADMIN"]);

export const requireTeacher = makeRoleGuard(["TEACHER"]);
export const requireGuardian = makeRoleGuard(["GUARDIAN"]);
export const requireStudent = makeRoleGuard(["STUDENT"]);
