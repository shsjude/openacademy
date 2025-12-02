// routes/auth.js
import dotenv from "dotenv";
dotenv.config();

import express from "express";
import jwt from "jsonwebtoken";
import jwksClient from "jwks-rsa";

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

// POST /auth/resolve-user
router.post("/resolve-user", async (req, res) => {
  console.log("🔥 /auth/resolve-user HIT");

  try {
    const token = req.headers.authorization?.replace("Bearer ", "");
    if (!token) return res.status(401).json({ error: "Missing token" });

    // ---- Verify JWT ----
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
    if (user.role === "SUPERADMIN") dashboard = "/superadmin/dashboard";
    if (user.role === "TEACHER") dashboard = "/teacher/dashboard";
    if (user.role === "GUARDIAN") dashboard = "/guardian/dashboard";
    if (user.role === "STUDENT") dashboard = "/student/dashboard";

    console.log("⭐ BACKEND SAYS DASHBOARD:", dashboard);

    // ---- FINAL RESPONSE ----
    return res.json({
      tenant_id: user.tenant_id,
      role: user.role,
      full_name: user.full_name,
      school: user.tenant_name,
      guardian_id,
      dashboard,
    });

  } catch (err) {
    console.error("resolve-user error:", err);
    return res.status(500).json({ error: "server_error" });
  }
});

export default router;
