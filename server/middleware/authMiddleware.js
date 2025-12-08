// middleware/authMiddleware.js
import dotenv from "dotenv";
dotenv.config(); // ensure env vars are loaded here too

import jwt from "jsonwebtoken";
import jwksClient from "jwks-rsa";

const client = jwksClient({
  jwksUri: process.env.COGNITO_JWKS_URL,
  cache: true,
  rateLimit: true,
});

/**
 * Internal: key resolver for jwks-rsa
 */
function getKey(header, callback) {
  client.getSigningKey(header.kid, (err, key) => {
    if (err) return callback(err);
    const signingKey = key.getPublicKey();
    callback(null, signingKey);
  });
}

/**
 * Verify Cognito token from Authorization header and return decoded token.
 * Throws with statusCode when something is wrong.
 */
async function verifyCognitoTokenFromHeader(req) {
  const raw = req.headers.authorization || "";
  const token = raw.replace("Bearer ", "").trim();

  if (!token) {
    const err = new Error("Missing token");
    err.statusCode = 401;
    throw err;
  }

  const decoded = await new Promise((resolve, reject) => {
    jwt.verify(
      token,
      getKey,
      {
        algorithms: ["RS256"],
        issuer: `https://cognito-idp.${process.env.COGNITO_REGION}.amazonaws.com/${process.env.COGNITO_USER_POOL_ID}`,
      },
      (err, decodedToken) => (err ? reject(err) : resolve(decodedToken))
    );
  });

  return decoded;
}

/**
 * Load the "app user" from DB + tenants and cache on req.authUser.
 *
 *  - Uses decoded.email from Cognito token
 *  - Joins tenants to get tenant_name
 *  - Normalizes role to UPPERCASE
 */
async function loadAuthUser(req) {
  if (req.authUser) return req.authUser;

  const decoded = await verifyCognitoTokenFromHeader(req);
  const email = decoded.email;

  if (!email) {
    const err = new Error("Token missing email");
    err.statusCode = 403;
    throw err;
  }

  const db = req.db;
  if (!db) {
    const err = new Error("Database connection not attached to request");
    err.statusCode = 500;
    throw err;
  }

  const result = await db.query(
    `
      SELECT
        u.*,
        t.name AS tenant_name
      FROM users u
      JOIN tenants t
        ON t.tenant_id = u.tenant_id
      WHERE u.email = $1
    `,
    [email]
  );

  if (result.rowCount === 0) {
    const err = new Error("User not found in DB");
    err.statusCode = 404;
    throw err;
  }

  const user = result.rows[0];

  // Cache normalized user on the request
  req.authUser = {
    ...user,
    role: (user.role || "").toUpperCase(),
  };

  return req.authUser;
}

/**
 * Generic error helper for auth middleware.
 */
function handleAuthError(res, err) {
  console.error("❌ Auth middleware error:", err);

  const status = err.statusCode || 401;
  const message =
    status === 401
      ? "Unauthorized"
      : status === 403
      ? "Forbidden"
      : "Authentication failed";

  return res.status(status).json({ error: message });
}

/**
 * Basic "must be authenticated" guard (any role).
 */
export async function requireAuth(req, res, next) {
  try {
    await loadAuthUser(req);
    return next();
  } catch (err) {
    return handleAuthError(res, err);
  }
}

/**
 * Factory: restrict to specific DB roles.
 *
 * NOTE: Uses role from the users table (joined as req.authUser.role),
 * not Cognito groups. Roles are expected to be stored as uppercase:
 *  - SUPERADMIN
 *  - SCHOOLADMIN
 *  - TEACHER
 *  - GUARDIAN
 *  - STUDENT
 *  - etc.
 */
function makeRoleGuard(allowedRoles = []) {
  const allowed = allowedRoles.map((r) => r.toUpperCase());

  return async function roleGuard(req, res, next) {
    try {
      const user = await loadAuthUser(req);
      const role = (user.role || "").toUpperCase();

      if (!allowed.includes(role)) {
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

// ----- ROLE-SPECIFIC GUARDS -----

// Only SUPERADMIN
export const requireSuperAdmin = makeRoleGuard(["SUPERADMIN"]);

// Only SCHOOLADMIN
export const requireSchoolAdmin = makeRoleGuard(["SCHOOLADMIN"]);

// Either SUPERADMIN or SCHOOLADMIN (tenant-wide “admin”)
export const requireTenantAdmin = makeRoleGuard([
  "SUPERADMIN",
  "SCHOOLADMIN",
]);

// Convenience guards for other roles if you need them later
export const requireTeacher = makeRoleGuard(["TEACHER"]);
export const requireGuardian = makeRoleGuard(["GUARDIAN"]);
export const requireStudent = makeRoleGuard(["STUDENT"]);
