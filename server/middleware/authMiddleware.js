// middleware/authMiddleware.js
import dotenv from "dotenv";
dotenv.config();

import jwt from "jsonwebtoken";
import jwksClient from "jwks-rsa";

/**
 * ✅ DB client attachment middleware (IN THIS FILE — no new file)
 * Attaches a single pg.Client to req.db and ensures:
 *  - rollback safety (if handler forgets)
 *  - tenant config is cleared between requests
 */
export function attachDbClient(pool) {
  return function dbClientMiddleware(req, res, next) {
    let released = false;

    pool
      .connect()
      .then((client) => {
        req.db = client;

        const cleanup = async () => {
          if (released) return;
          released = true;

          // If a handler forgot to commit/rollback, prevent leaking open tx
          try {
            await client.query("ROLLBACK");
          } catch (_) {}

          // Ensure tenant context doesn't leak to next request on same pooled connection
          try {
            await client.query("RESET app.current_tenant_id");
          } catch (_) {
            try {
              await client.query("SELECT set_config('app.current_tenant_id', '', false);");
            } catch (_) {}
          }

          try {
            client.release();
          } catch (_) {}
        };

        res.on("finish", () => void cleanup());
        res.on("close", () => void cleanup());

        return next();
      })
      .catch((err) => next(err));
  };
}

// -------------------- AUTH BELOW --------------------

const client = jwksClient({
  jwksUri: process.env.COGNITO_JWKS_URL,
  cache: true,
  rateLimit: true,
});

function getKey(header, callback) {
  client.getSigningKey(header.kid, (err, key) => {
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
    const err = new Error("Missing token");
    err.statusCode = 401;
    throw err;
  }

  const issuer = `https://cognito-idp.${process.env.COGNITO_REGION}.amazonaws.com/${process.env.COGNITO_USER_POOL_ID}`;

  const decoded = await new Promise((resolve, reject) => {
    jwt.verify(
      token,
      getKey,
      { algorithms: ["RS256"], issuer },
      (err, decodedToken) => (err ? reject(err) : resolve(decodedToken))
    );
  });

  return decoded;
}

/**
 * Set tenant context for remainder of THIS REQUEST/CONNECTION.
 * attachDbClient() resets it on release.
 */
async function setSessionTenant(db, tenantId) {
  if (!tenantId) return;
  await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
    tenantId,
  ]);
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
  } catch (_) {
    // ignore and fallback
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

  // Prefer cognito_sub (globally unique)
  let user = null;

  if (cognitoSub) {
    user = await fetchUserRow(db, "WHERE u.cognito_sub = $1", [cognitoSub]);
  }

  // Fallback (legacy rows without cognito_sub)
  if (!user && email) {
    user = await fetchUserRow(
      db,
      "WHERE u.email = $1",
      [email],
      "ORDER BY u.is_active DESC, u.created_at DESC"
    );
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

  // Set tenant context for the rest of the request on this db connection
  await setSessionTenant(db, user.tenant_id);

  return req.authUser;
}

function handleAuthError(res, err) {
  console.error("❌ Auth middleware error:", err);

  // ✅ Special case: expired token (this is your current root error)
  if (err?.name === "TokenExpiredError") {
    return res.status(401).json({
      error: "TOKEN_EXPIRED",
      message: "Session expired. Please sign in again.",
      expiredAt: err.expiredAt || null,
    });
  }

  const status = err.statusCode || 401;

  const message =
    status === 401
      ? "Unauthorized"
      : status === 403
      ? "Forbidden"
      : status === 404
      ? "User not found"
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

/**
 * Backwards-compatible: accept SCHOOLADMIN and SCHOOL_ADMIN
 */
export function requireTeacherOrSchoolAdmin(req, res, next) {
  if (!req.authUser) return res.status(401).json({ error: "Unauthorized" });

  const role = normalizeRole(req.authUser.role);
  if (role === "TEACHER" || role === "SCHOOLADMIN" || role === "SCHOOL_ADMIN") return next();

  return res.status(403).json({ error: "Forbidden" });
}

function makeRoleGuard(allowedRoles = []) {
  const allowed = allowedRoles.map((r) => normalizeRole(r));

  return async function roleGuard(req, res, next) {
    try {
      const user = await loadAuthUser(req);
      const role = normalizeRole(user.role);

      // ✅ Also allow SCHOOLADMIN <-> SCHOOL_ADMIN interchangeably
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
