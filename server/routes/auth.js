// routes/auth.js
import dotenv from "dotenv";
dotenv.config();

import express from "express";
import jwt from "jsonwebtoken";
import jwksClient from "jwks-rsa";
import multer from "multer";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const router = express.Router();

const client = jwksClient({
  jwksUri: process.env.COGNITO_JWKS_URL,
  cache: true,
  rateLimit: true,
});

function getKey(header, callback) {
  client.getSigningKey(header.kid, (err, key) => {
    if (err) return callback(err);
    callback(null, key.getPublicKey());
  });
}

// --- S3 SETUP FOR AVATARS ---
const AVATAR_BUCKET =
  process.env.AWS_AVATAR_BUCKET || process.env.AWS_S3_BUCKET;
const AVATAR_REGION =
  process.env.AWS_AVATAR_REGION || process.env.AWS_REGION || "af-south-1";

const s3 = new S3Client({
  region: AVATAR_REGION,
  // credentials will be picked up from AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY env vars
});

// Multer for in-memory image uploads
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024, // 2MB max
  },
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error("Only JPG, PNG, or WEBP images are allowed"));
    }
    cb(null, true);
  },
});

// Helper: verify Cognito JWT from Authorization header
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
 * POST /auth/preflight-login
 * Purpose:
 *  - Prevent Cognito from sending OTP/passcodes to emails that are NOT in our app database.
 *  - This endpoint intentionally returns 404 for unknown emails so the client can show "User not found"
 *    and never redirect to Cognito.
 *
 * Body: { email: string }
 */
router.post("/preflight-login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();

    if (!email) {
      return res.status(400).json({ error: "EMAIL_REQUIRED" });
    }

    if (!req.db) {
      return res.status(500).json({ error: "DB_NOT_ATTACHED" });
    }

    // Only allow users that exist in our DB and are active (if is_active column exists / is used)
    // NOTE: Keeping logic simple to avoid breaking anything.
    const r = await req.db.query(
      `
      SELECT user_id, is_active
      FROM users
      WHERE lower(email) = $1
      ORDER BY is_active DESC
      LIMIT 1
    `,
      [email]
    );

    if (!r.rowCount) {
      return res.status(404).json({ error: "USER_NOT_FOUND" });
    }

    const user = r.rows[0];

    // If is_active exists and is explicitly false, treat as not found for login
    if (user?.is_active === false) {
      return res.status(404).json({ error: "USER_NOT_FOUND" });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error("❌ /auth/preflight-login error:", err);
    return res.status(500).json({ error: "server_error" });
  }
});

// POST /auth/resolve-user
router.post("/resolve-user", async (req, res) => {
  console.log("🔥 /auth/resolve-user HIT");

  try {
    const decoded = await verifyCognitoTokenFromHeader(req);

    const email = decoded.email;
    console.log("🔐 Decoded email:", email);

    if (!email) {
      return res.status(403).json({ error: "Invalid token (missing email)" });
    }

    // ---- MAIN USER LOOKUP ----
    const userQuery = await req.db.query(
      `SELECT u.*, t.name AS tenant_name
       FROM users u
       JOIN tenants t ON t.tenant_id = u.tenant_id
       WHERE u.email = $1`,
      [email]
    );

    if (userQuery.rows.length === 0) {
      console.log("⛔ User not found:", email);
      return res.status(404).json({ error: "User not found in DB" });
    }

    const user = userQuery.rows[0];
    console.log(`✅ User found in DB: ${email} (${user.role})`);

    let guardian_id = null;

    // ---- IF ROLE = GUARDIAN, FIND guardian_id VIA JOIN ----
    if (user.role === "GUARDIAN") {
      const guardianQuery = await req.db.query(
        `SELECT g.guardian_id
         FROM guardians g
         JOIN users u ON u.user_id = g.user_id
         WHERE u.email = $1`,
        [email]
      );

      if (guardianQuery.rows.length > 0) {
        guardian_id = guardianQuery.rows[0].guardian_id;
        console.log("🧩 Guardian ID:", guardian_id);
      } else {
        console.log("⚠ Guardian user exists but no guardians row found");
      }
    }

   // ---- Dashboard Path ----
    let dashboard = "/login";

    // normalize role to uppercase just in case
    const role = (user.role || "").toUpperCase();

    if (role === "SUPERADMIN") dashboard = "/superadmin/dashboard";
    if (role === "SCHOOLADMIN") dashboard = "/schooladmin/dashboard";
    if (role === "TEACHER") dashboard = "/teacher/dashboard";
    if (role === "GUARDIAN") dashboard = "/guardian/dashboard";
    if (role === "STUDENT") dashboard = "/student/dashboard";

    console.log("⭐ BACKEND SAYS DASHBOARD:", dashboard);

    // ---- FINAL RESPONSE ----
    return res.json({
      tenant_id: user.tenant_id,
      role: user.role,
      full_name: user.full_name,
      school: user.tenant_name,
      guardian_id,
      dashboard,
      avatar_url: user.avatar_url || null,
    });
  } catch (err) {
    console.error("resolve-user error:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "server_error" });
  }
});

/**
 * POST /auth/me/avatar
 * Upload the logged-in user's avatar to S3 and store URL in users.avatar_url
 * Body: multipart/form-data with field "avatar"
 */
router.post(
  "/me/avatar",
  avatarUpload.single("avatar"),
  async (req, res) => {
    try {
      const decoded = await verifyCognitoTokenFromHeader(req);
      const email = decoded.email;

      if (!email) {
        return res
          .status(403)
          .json({ error: "Invalid token (missing email)" });
      }

      if (!req.file) {
        return res.status(400).json({ error: "No avatar file uploaded" });
      }

      const db = req.db;

      // Lookup user
      const userQuery = await db.query(
        `SELECT user_id, avatar_url FROM users WHERE email = $1`,
        [email]
      );

      if (userQuery.rows.length === 0) {
        return res.status(404).json({ error: "User not found in DB" });
      }

      const user = userQuery.rows[0];

      const file = req.file;
      let ext = "jpg";
      if (file.mimetype === "image/png") ext = "png";
      if (file.mimetype === "image/webp") ext = "webp";

      const key = `avatars/${user.user_id}/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}.${ext}`;

      // Upload to S3
      await s3.send(
        new PutObjectCommand({
          Bucket: AVATAR_BUCKET,
          Key: key,
          Body: file.buffer,
          ContentType: file.mimetype,
        })
      );

      const avatarUrl = `https://${AVATAR_BUCKET}.s3.${AVATAR_REGION}.amazonaws.com/${key}`;

      // Save URL to DB
      await db.query(
        `UPDATE users
         SET avatar_url = $1
         WHERE user_id = $2`,
        [avatarUrl, user.user_id]
      );

      console.log("✅ Avatar uploaded for user", user.user_id, avatarUrl);

      return res.json({ avatar_url: avatarUrl });
    } catch (err) {
      console.error("❌ /auth/me/avatar error:", err);

      if (err.message === "Only JPG, PNG, or WEBP images are allowed") {
        return res.status(400).json({ error: err.message });
      }
      if (err.message === "File too large") {
        return res.status(400).json({ error: "Avatar file is too large" });
      }

      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: "Failed to upload avatar" });
    }
  }
);

export default router;
