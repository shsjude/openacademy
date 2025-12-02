// middleware/authMiddleware.js
import dotenv from "dotenv";
dotenv.config(); // make sure env is loaded in this module too

import jwt from "jsonwebtoken";
import jwksClient from "jwks-rsa";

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

export function requireSuperAdmin(req, res, next) {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "Missing token" });

  jwt.verify(
    token,
    getKey,
    {
      algorithms: ["RS256"],
      issuer: `https://cognito-idp.${process.env.COGNITO_REGION}.amazonaws.com/${process.env.COGNITO_USER_POOL_ID}`,
    },
    (err, decoded) => {
      if (err) {
        console.error("JWT VERIFY ERROR:", err);
        return res.status(403).json({ error: "Invalid token" });
      }

      const groups = decoded["cognito:groups"] || [];

      if (!groups.includes("SUPERADMIN")) {
        return res.status(403).json({ error: "Not a SUPERADMIN" });
      }

      req.user = decoded;
      next();
    }
  );
}
