import { verifyCognitoTokenFromHeader } from "../middleware/authMiddleware.js";
import { identityForClaims, publicUser, demoEnabled } from "../security/demoIdentity.js";
import { assertTokenClaims } from "../security/tokenClaims.js";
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
  if(demoEnabled())return res.json({ok:true});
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
router.post("/resolve-user", async(req,res,next)=>{
  try{
    const claims=await verifyCognitoTokenFromHeader(req);
    const user=await identityForClaims(req.db,claims,{provision:true});
    if(!user)return res.status(403).json({error:"ACCOUNT_NOT_REGISTERED",message:"This account is not registered for this deployment."});
    if(user.demo_visitor){req.publicDemo=true;return res.json({...publicUser(user),dashboard:"/demo",role:"DEMO",demo_mode:true,read_only:true});}
    await req.db.query("SELECT set_config('app.current_tenant_id',$1,false)",[user.tenant_id]);
    let guardian_id=null;
    if(user.role==='GUARDIAN')guardian_id=(await req.db.query('SELECT guardian_id FROM guardians WHERE tenant_id=$1 AND user_id=$2',[user.tenant_id,user.user_id])).rows[0]?.guardian_id||null;
    return res.json({...publicUser(user),guardian_id});
  }catch(e){next(e);}
});

/**
 * POST /auth/me/avatar
 * Upload the logged-in user's avatar to S3 and store URL in users.avatar_url
 * Body: multipart/form-data with field "avatar"
 */
router.get("/me/avatar", async (req,res,next) => {
  try {
    const token=await verifyCognitoTokenFromHeader(req);
    if(req.publicDemo && req.demoPersona)return res.json({avatar_url:req.demoPersona.avatar_url||null});
    const r=await req.db.query("SELECT avatar_url FROM users WHERE cognito_sub=$1 AND is_active=true",[token.sub]);
    if(!r.rowCount)return res.status(404).json({error:"User not found"});
    return res.json(r.rows[0]);
  }catch(e){next(e);}
});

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
        `SELECT user_id, tenant_id, avatar_url FROM users WHERE email = $1`,
        [email]
      );

      if (userQuery.rows.length === 0) {
        return res.status(404).json({ error: "User not found in DB" });
      }

      const user = userQuery.rows[0];
    await req.db.query("SELECT set_config('app.current_tenant_id', $1, false)", [user.tenant_id]);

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

      const avatarUrl = `s3://${AVATAR_BUCKET}/${key}`;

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
