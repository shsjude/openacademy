// routes/schooladmin.js
import express from "express";
import multer from "multer";
import xlsx from "xlsx";
import { requireSchoolAdmin } from "../middleware/authMiddleware.js";
import {
  ensureCognitoUserAndGroup,
  deleteCognitoUser,
} from "../middleware/cognitoHelpers.js";
import {
  sendWelcomeEmail,
  sendGoodbyeEmail,
  sendAccountEmailChangedEmail,
} from "./mailer.js";

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

/**
 * Helper to get the current user_id from the logged-in school admin.
 */
function getCurrentUserId(req) {
  if (!req.authUser || !req.authUser.user_id) {
    throw Object.assign(new Error("No user_id on auth user"), {
      statusCode: 500,
    });
  }
  return req.authUser.user_id;
}

/**
 * Helper to get the current tenant from the logged-in school admin.
 */
function getTenantId(req) {
  if (!req.authUser || !req.authUser.tenant_id) {
    throw Object.assign(new Error("No tenant on auth user"), {
      statusCode: 500,
    });
  }
  return req.authUser.tenant_id;
}

/**
 * Helper: get value from multiple possible Excel headers
 */
function getCell(row, keys) {
  for (const k of keys) {
    if (
      row[k] !== undefined &&
      row[k] !== null &&
      String(row[k]).trim() !== ""
    ) {
      return row[k];
    }
  }
  return "";
}

/**
 * Small wrapper so we stop passing random shapes to cognito helpers.
 * We pass both `group` and `role` so your helper can use either.
 */
async function syncCognitoUser({ email, fullName, roleOrGroup }) {
  if (!email) return;
  const role = String(roleOrGroup || "")
    .trim()
    .toUpperCase();
  if (!role) return;

  await ensureCognitoUserAndGroup({
    email: String(email).trim().toLowerCase(),
    fullName: fullName ? String(fullName) : undefined,
    group: role,
    role, // keep for backwards compatibility if your helper expects `role`
  });
}

/**
 * ✅ Ensures Cognito stays in sync when email changes:
 * - deletes the OLD Cognito user
 * - creates/ensures the NEW Cognito user in the right group
 * If it fails, it attempts to restore the old Cognito user and throws.
 */
async function syncCognitoEmailChange({
  oldEmail,
  newEmail,
  fullName,
  roleOrGroup,
}) {
  const oldE = String(oldEmail || "")
    .trim()
    .toLowerCase();
  const newE = String(newEmail || "")
    .trim()
    .toLowerCase();

  if (!oldE || !newE) return;
  if (oldE === newE) {
    // still ensure user/group for safety
    await syncCognitoUser({ email: newE, fullName, roleOrGroup });
    return;
  }

  try {
    // 1) remove old user
    await deleteCognitoUser(oldE);

    // 2) create/ensure new user + group
    await syncCognitoUser({ email: newE, fullName, roleOrGroup });
  } catch (err) {
    // best-effort rollback in Cognito (restore old)
    try {
      await syncCognitoUser({ email: oldE, fullName, roleOrGroup });
    } catch (_) {}
    throw err;
  }
}

/* =========================================================================
 * USERS (tenant-scoped)
 * ========================================================================= */

/**
 * GET /schooladmin/users
 * ?role=...&page=1&limit=10&search=ade&year_level=Grade%204
 */
router.get("/users", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db; // ✅ already-connected pg client (from attachDbClient)
    const tenant_id = getTenantId(req);

    const { role, page = 1, limit = 10, search = "", year_level } = req.query;

    const pageNum = Number(page) || 1;
    const limitNum = Number(limit) || 10;
    const offset = (pageNum - 1) * limitNum;
    const searchQuery = `%${String(search).toLowerCase()}%`;
    const roleNormalized = role ? String(role).trim().toUpperCase() : null;
    const yearLevelFilter = year_level ? String(year_level).trim() : "";

    let listSql;
    let listParams;
    let countSql;
    let countParams;

    if (!roleNormalized || roleNormalized === "ALL") {
      listSql = `
        SELECT 
          user_id,
          tenant_id,
          full_name,
          first_name,
          last_name,
          email,
          role,
          is_active,
          created_at,
          avatar_url
        FROM users
        WHERE tenant_id = $1
          AND (
            LOWER(full_name) LIKE $2
            OR LOWER(email) LIKE $2
          )
        ORDER BY created_at DESC
        LIMIT $3 OFFSET $4
      `;
      listParams = [tenant_id, searchQuery, limitNum, offset];

      countSql = `
        SELECT COUNT(*) AS total
        FROM users
        WHERE tenant_id = $1
          AND (
            LOWER(full_name) LIKE $2
            OR LOWER(email) LIKE $2
          )
      `;
      countParams = [tenant_id, searchQuery];
    } else if (roleNormalized === "STUDENT") {
      if (yearLevelFilter) {
        listSql = `
          SELECT 
            u.user_id,
            u.tenant_id,
            u.full_name,
            u.first_name,
            u.last_name,
            u.email,
            u.role,
            u.is_active,
            u.created_at,
            u.avatar_url,
            s.year_level
          FROM users u
          JOIN students s
            ON s.user_id = u.user_id
           AND s.tenant_id = u.tenant_id
          WHERE u.tenant_id = $1
            AND u.role = $2
            AND s.year_level = $3
            AND (
              LOWER(u.full_name) LIKE $4
              OR LOWER(u.email) LIKE $4
            )
          ORDER BY u.created_at DESC
          LIMIT $5 OFFSET $6
        `;
        listParams = [
          tenant_id,
          roleNormalized,
          yearLevelFilter,
          searchQuery,
          limitNum,
          offset,
        ];

        countSql = `
          SELECT COUNT(*) AS total
          FROM users u
          JOIN students s
            ON s.user_id = u.user_id
           AND s.tenant_id = u.tenant_id
          WHERE u.tenant_id = $1
            AND u.role = $2
            AND s.year_level = $3
            AND (
              LOWER(u.full_name) LIKE $4
              OR LOWER(u.email) LIKE $4
            )
        `;
        countParams = [tenant_id, roleNormalized, yearLevelFilter, searchQuery];
      } else {
        listSql = `
          SELECT 
            u.user_id,
            u.tenant_id,
            u.full_name,
            u.first_name,
            u.last_name,
            u.email,
            u.role,
            u.is_active,
            u.created_at,
            u.avatar_url,
            s.year_level
          FROM users u
          JOIN students s
            ON s.user_id = u.user_id
           AND s.tenant_id = u.tenant_id
          WHERE u.tenant_id = $1
            AND u.role = $2
            AND (
              LOWER(u.full_name) LIKE $3
              OR LOWER(u.email) LIKE $3
            )
          ORDER BY u.created_at DESC
          LIMIT $4 OFFSET $5
        `;
        listParams = [tenant_id, roleNormalized, searchQuery, limitNum, offset];

        countSql = `
          SELECT COUNT(*) AS total
          FROM users u
          JOIN students s
            ON s.user_id = u.user_id
           AND s.tenant_id = u.tenant_id
          WHERE u.tenant_id = $1
            AND u.role = $2
            AND (
              LOWER(u.full_name) LIKE $3
              OR LOWER(u.email) LIKE $3
            )
        `;
        countParams = [tenant_id, roleNormalized, searchQuery];
      }
    } else {
      listSql = `
        SELECT 
          user_id,
          tenant_id,
          full_name,
          first_name,
          last_name,
          email,
          role,
          is_active,
          created_at,
          avatar_url
        FROM users
        WHERE tenant_id = $1
          AND role = $2
          AND (
            LOWER(full_name) LIKE $3
            OR LOWER(email) LIKE $3
          )
        ORDER BY created_at DESC
        LIMIT $4 OFFSET $5
      `;
      listParams = [tenant_id, roleNormalized, searchQuery, limitNum, offset];

      countSql = `
        SELECT COUNT(*) AS total
        FROM users
        WHERE tenant_id = $1
          AND role = $2
          AND (
            LOWER(full_name) LIKE $3
            OR LOWER(email) LIKE $3
          )
      `;
      countParams = [tenant_id, roleNormalized, searchQuery];
    }

    const result = await db.query(listSql, listParams);
    const countRes = await db.query(countSql, countParams);

    const total = Number(countRes.rows[0].total);
    const totalPages = Math.ceil(total / limitNum) || 1;

    return res.json({
      items: result.rows,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages,
    });
  } catch (err) {
    console.error("❌ Error fetching schooladmin users:", err);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: "Database error" });
  }
});

/**
 * POST /schooladmin/users/create
 * body: { role, email, first_name, last_name }
 */
router.post("/users/create", requireSchoolAdmin, async (req, res) => {
  const db = req.db; // ✅ already-connected client
  try {
    const tenant_id = getTenantId(req);
    const { role, email, first_name = "", last_name = "" } = req.body || {};

    if (!role || !email) {
      return res.status(400).json({ error: "role and email are required" });
    }

    const normalizedRole = String(role).trim().toUpperCase();
    const allowedRoles = [
      "TEACHER",
      "STUDENT",
      "GUARDIAN",
      "ADMIN",
      "SCHOOLADMIN",
    ];
    if (!allowedRoles.includes(normalizedRole)) {
      return res.status(400).json({ error: "Invalid role" });
    }

    const emailLower = String(email).toLowerCase().trim();
    const full_name =
      `${String(first_name || "").trim()} ${String(
        last_name || ""
      ).trim()}`.trim() || emailLower;

    await db.query("BEGIN");

    const dupCheck = await db.query(
      `
      SELECT 1
      FROM users
      WHERE tenant_id = $1
        AND email = $2
      LIMIT 1
      `,
      [tenant_id, emailLower]
    );

    if (dupCheck.rowCount > 0) {
      await db.query("ROLLBACK");
      return res
        .status(409)
        .json({ error: "Email already exists for this school" });
    }

    const insertSql = `
      INSERT INTO users (
        tenant_id,
        role,
        email,
        first_name,
        last_name,
        full_name,
        is_active
      )
      VALUES ($1, $2, $3, $4, $5, $6, TRUE)
      RETURNING user_id, tenant_id, role, email, first_name, last_name, full_name, is_active, created_at, avatar_url
    `;

    const insertParams = [
      tenant_id,
      normalizedRole,
      emailLower,
      String(first_name || "").trim() || null,
      String(last_name || "").trim() || null,
      full_name || null,
    ];

    const { rows } = await db.query(insertSql, insertParams);
    const user = rows[0];

    // Cognito
    await syncCognitoUser({
      email: emailLower,
      fullName: full_name || emailLower,
      roleOrGroup: normalizedRole,
    });

    await db.query("COMMIT");

    // Email (non-blocking)
    try {
      await sendWelcomeEmail({
        to: emailLower,
        fullName: full_name || emailLower,
        role: normalizedRole,
      });
    } catch (mailErr) {
      console.warn("[schooladmin] welcome email failed:", emailLower, mailErr?.message);
    }

    return res.json({
      message: "User created successfully",
      user,
    });
  } catch (err) {
    try {
      await db.query("ROLLBACK");
    } catch (_) {}
    console.error("❌ Error creating schooladmin user:", err);
    return res
      .status(500)
      .json({ error: err.message || "Failed to create user" });
  }
});

/**
 * PATCH /schooladmin/users/:userId/active
 * body: { is_active: boolean }
 */
router.patch("/users/:userId/active", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { userId } = req.params;
  let { is_active } = req.body;

  console.log("▶ PATCH /schooladmin/users/:userId/active", {
    userId,
    rawBody: req.body,
    type: typeof is_active,
  });

  if (typeof is_active === "string") {
    const lower = is_active.toLowerCase();
    if (lower === "true" || lower === "1") is_active = true;
    else if (lower === "false" || lower === "0") is_active = false;
  }

  if (typeof is_active !== "boolean") {
    console.log("❌ Invalid is_active payload:", is_active);
    return res.status(400).json({ error: "is_active boolean is required" });
  }

  try {
    await db.query("BEGIN");

    const userRes = await db.query(
      `
        SELECT user_id, tenant_id, email, full_name, role, is_active
        FROM users
        WHERE user_id = $1
          AND tenant_id = $2
        `,
      [userId, tenantId]
    );

    if (userRes.rowCount === 0) {
      await db.query("ROLLBACK");
      return res.status(404).json({ error: "User not found for this school" });
    }

    const userRow = userRes.rows[0];
    const role = (userRow.role || "").toUpperCase();

    const updateUserRes = await db.query(
      `
        UPDATE users
        SET is_active = $1
        WHERE user_id = $2
          AND tenant_id = $3
        RETURNING user_id, full_name, email, role, is_active, created_at
        `,
      [is_active, userId, tenantId]
    );

    if (updateUserRes.rowCount === 0) {
      await db.query("ROLLBACK");
      return res.status(404).json({ error: "User not found after update" });
    }

    const updatedUser = updateUserRes.rows[0];

    // Student cascade
    if (role === "STUDENT") {
      const studentRes = await db.query(
        `
          UPDATE students
          SET active = $1
          WHERE user_id = $2
            AND tenant_id = $3
          RETURNING student_id, tenant_id, active
          `,
        [is_active, userId, tenantId]
      );

      if (is_active === false && studentRes.rowCount > 0) {
        const studentId = studentRes.rows[0].student_id;

        const guardianRes = await db.query(
          `
            SELECT
              g.guardian_id,
              g.user_id AS guardian_user_id
            FROM student_guardians sg
            JOIN guardians g
              ON g.guardian_id = sg.guardian_id
            WHERE sg.tenant_id = $1
              AND sg.student_id = $2
            `,
          [tenantId, studentId]
        );

        for (const guardian of guardianRes.rows) {
          const guardianId = guardian.guardian_id;
          const guardianUserId = guardian.guardian_user_id;

          const otherActiveRes = await db.query(
            `
              SELECT 1
              FROM student_guardians sg
              JOIN students s
                ON s.student_id = sg.student_id
              WHERE sg.tenant_id = $1
                AND sg.guardian_id = $2
                AND s.active = true
                AND s.student_id <> $3
              LIMIT 1
              `,
            [tenantId, guardianId, studentId]
          );

          const hasOtherActiveStudents = otherActiveRes.rowCount > 0;

          if (!hasOtherActiveStudents) {
            await db.query(
              `
                UPDATE users
                SET is_active = false
                WHERE user_id = $1
                  AND tenant_id = $2
                `,
              [guardianUserId, tenantId]
            );

            await db.query(
              `
                UPDATE guardians
                SET updated_at = now()
                WHERE guardian_id = $1
                  AND tenant_id = $2
                `,
              [guardianId, tenantId]
            );
          }
        }
      }
    }

    await db.query("COMMIT");

    // Email (non-blocking)
    try {
      const oldEmail = String(userRow?.email || "").trim().toLowerCase();
      const nextEmail = String(updatedUser.email || "").trim().toLowerCase();
      if (oldEmail && nextEmail && oldEmail !== nextEmail) {
        await sendAccountEmailChangedEmail({
          oldEmail,
          newEmail: nextEmail,
          fullName: updatedUser.full_name || userRow?.full_name || nextEmail,
        });
        await sendWelcomeEmail({
          to: nextEmail,
          fullName: updatedUser.full_name || userRow?.full_name || nextEmail,
          role: updatedUser.role,
        });
      }
    } catch (mailErr) {
      console.warn("[schooladmin] email change notifications failed:", mailErr?.message);
    }

    return res.json(updatedUser);
  } catch (err) {
    try {
      await db.query("ROLLBACK");
    } catch (_) {}
    console.error("❌ Error updating user active flag (schooladmin):", err);
    return res.status(500).json({ error: "Failed to update user" });
  }
});

/**
 * PATCH /schooladmin/users/:userId
 * body: { email?, first_name?, last_name?, full_name?, avatar_url? }
 */
router.patch("/users/:userId", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { userId } = req.params;
  let { email, first_name, last_name, full_name, avatar_url } = req.body || {};

  try {
    const existingRes = await db.query(
      `
        SELECT
          user_id,
          tenant_id,
          email,
          first_name,
          last_name,
          full_name,
          avatar_url,
          role,
          is_active,
          created_at
        FROM users
        WHERE user_id = $1
          AND tenant_id = $2
        `,
      [userId, tenantId]
    );

    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: "User not found for this school" });
    }

    const existing = existingRes.rows[0];

    let newEmail = existing.email;
    if (email !== undefined && email !== null) {
      const trimmed = String(email).trim().toLowerCase();
      if (!trimmed) {
        return res
          .status(400)
          .json({ error: "Email cannot be empty when provided" });
      }
      newEmail = trimmed;
    }

    if (newEmail !== existing.email) {
      const dupCheck = await db.query(
        `
          SELECT 1
          FROM users
          WHERE tenant_id = $1
            AND email = $2
            AND user_id <> $3
          LIMIT 1
          `,
        [tenantId, newEmail, userId]
      );

      if (dupCheck.rowCount > 0) {
        return res
          .status(409)
          .json({ error: "Email already exists for this school" });
      }
    }

    const newFirstName =
      first_name !== undefined
        ? String(first_name || "").trim() || null
        : existing.first_name;

    const newLastName =
      last_name !== undefined
        ? String(last_name || "").trim() || null
        : existing.last_name;

    const newAvatarUrl =
      avatar_url !== undefined ? avatar_url || null : existing.avatar_url;

    let newFullName;
    if (full_name !== undefined && full_name !== null) {
      const fullTrim = String(full_name).trim();
      if (fullTrim) {
        newFullName = fullTrim;
      } else {
        const combined = `${newFirstName || ""} ${newLastName || ""}`.trim();
        newFullName = combined || newEmail;
      }
    } else {
      const combined = `${newFirstName || ""} ${newLastName || ""}`.trim();
      newFullName = combined || newEmail;
    }

    // ✅ keep Cognito + DB consistent
    await db.query("BEGIN");

    const updateRes = await db.query(
      `
        UPDATE users
        SET
          email = $1,
          first_name = $2,
          last_name = $3,
          full_name = $4,
          avatar_url = $5
        WHERE user_id = $6
          AND tenant_id = $7
        RETURNING
          user_id,
          tenant_id,
          email,
          first_name,
          last_name,
          full_name,
          role,
          is_active,
          created_at,
          avatar_url
        `,
      [
        newEmail,
        newFirstName,
        newLastName,
        newFullName,
        newAvatarUrl,
        userId,
        tenantId,
      ]
    );

    if (updateRes.rowCount === 0) {
      await db.query("ROLLBACK");
      return res.status(404).json({ error: "User not found after update" });
    }

    const updatedUser = updateRes.rows[0];

    // ✅ If email changed: delete old from Cognito + add new
    if (
      String(existing.email || "").toLowerCase() !==
      String(newEmail || "").toLowerCase()
    ) {
      try {
        await syncCognitoEmailChange({
          oldEmail: existing.email,
          newEmail,
          fullName: newFullName || newEmail,
          roleOrGroup: existing.role,
        });
      } catch (cogErr) {
        await db.query("ROLLBACK");
        console.error(
          "❌ Cognito email change failed (schooladmin /users/:userId):",
          cogErr?.name,
          cogErr?.message
        );
        return res.status(500).json({
          error: "Failed to sync email change to Cognito",
        });
      }
    } else {
      // still ensure user is in the right group (safe)
      try {
        await syncCognitoUser({
          email: newEmail,
          fullName: newFullName || newEmail,
          roleOrGroup: existing.role,
        });
      } catch (cogErr) {
        await db.query("ROLLBACK");
        console.error(
          "❌ Cognito ensure failed (schooladmin /users/:userId):",
          cogErr?.name,
          cogErr?.message
        );
        return res.status(500).json({
          error: "Failed to sync user to Cognito",
        });
      }
    }

    await db.query("COMMIT");

    // Email (non-blocking) + debug logs
    try {
      const oldEmail = String(existing.email || "").trim().toLowerCase();
      const nextEmail = String(updatedUser.email || "").trim().toLowerCase();

      console.log("[schooladmin] PATCH /users/:userId email check:", {
        userId,
        oldEmail,
        nextEmail,
        emailChanged: !!(oldEmail && nextEmail && oldEmail !== nextEmail),
      });

      if (oldEmail && nextEmail && oldEmail !== nextEmail) {
        await sendAccountEmailChangedEmail({
          oldEmail,
          newEmail: nextEmail,
          fullName: updatedUser.full_name || nextEmail,
        });
      }
    } catch (mailErr) {
      console.warn("[schooladmin] account email change notification failed:", mailErr?.message);
    }

    return res.json(updatedUser);
  } catch (err) {
    try {
      await db.query("ROLLBACK");
    } catch (_) {}
    console.error("❌ Error updating user profile (schooladmin):", err);
    return res.status(500).json({ error: "Failed to update user" });
  }
});

/**
 * DELETE /schooladmin/users/:userId
 */
router.delete("/users/:userId", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { userId } = req.params;

  try {
    const result = await db.query(
      `
        DELETE FROM users
        WHERE user_id = $1
          AND tenant_id = $2
        RETURNING user_id, email, full_name
      `,
      [userId, tenantId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found for this school" });
    }

    const { email, full_name } = result.rows[0];

    if (email) {
      try {
        await deleteCognitoUser(email);
        console.log(
          `[schooladmin] Deleted Cognito user for ${email} (name: ${
            full_name || "N/A"
          })`
        );
      } catch (cogErr) {
        console.error(
          "[schooladmin] Failed to delete Cognito user:",
          email,
          cogErr?.name,
          cogErr?.message
        );
      }
    }

    // Email (non-blocking)
    try {
      if (email) {
        await sendGoodbyeEmail({ to: String(email).trim().toLowerCase(), fullName: full_name || email });
      }
    } catch (mailErr) {
      console.warn("[schooladmin] goodbye email failed:", email, mailErr?.message);
    }

    return res.json({
      success: true,
      message: `User ${email} deleted`,
    });
  } catch (err) {
    console.error("❌ Error deleting user (schooladmin):", err);

    if (err.code === "23503") {
      return res.status(400).json({
        error:
          "User cannot be deleted because they are referenced in other records. Mark them inactive instead.",
        code: "FK_IN_USE",
      });
    }

    return res.status(500).json({ error: "Failed to delete user" });
  }
});

/* =========================================================================
 * STUDENTS / GUARDIANS UPDATE (tenant-scoped)
 * ========================================================================= */

/**
 * PATCH /schooladmin/students/:studentId
 */
router.patch("/students/:studentId", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { studentId } = req.params;
  let {
    year_level,
    student_no,
    email,
    first_name,
    last_name,
    full_name,
    avatar_url,
  } = req.body || {};

  try {
    await db.query("BEGIN");

    const existingRes = await db.query(
      `
        SELECT
          s.student_id,
          s.tenant_id,
          s.year_level,
          s.student_no,
          s.active,
          u.user_id,
          u.email,
          u.first_name,
          u.last_name,
          u.full_name,
          u.avatar_url,
          u.role
        FROM students s
        JOIN users u
          ON u.user_id = s.user_id
        WHERE s.student_id = $1
          AND s.tenant_id = $2
        `,
      [studentId, tenantId]
    );

    if (existingRes.rowCount === 0) {
      await db.query("ROLLBACK");
      return res
        .status(404)
        .json({ error: "Student not found for this school" });
    }

    const existing = existingRes.rows[0];

    const newYearLevel =
      year_level !== undefined
        ? String(year_level || "").trim() || null
        : existing.year_level;

    const newStudentNo =
      student_no !== undefined
        ? String(student_no || "").trim() || null
        : existing.student_no;

    let newEmail = existing.email;
    if (email !== undefined && email !== null) {
      const trimmed = String(email).trim().toLowerCase();
      if (!trimmed) {
        await db.query("ROLLBACK");
        return res
          .status(400)
          .json({ error: "Email cannot be empty when provided" });
      }
      newEmail = trimmed;
    }

    if (newEmail !== existing.email) {
      const dupCheck = await db.query(
        `
          SELECT 1
          FROM users
          WHERE tenant_id = $1
            AND email = $2
            AND user_id <> $3
          LIMIT 1
          `,
        [tenantId, newEmail, existing.user_id]
      );

      if (dupCheck.rowCount > 0) {
        await db.query("ROLLBACK");
        return res.status(409).json({
          error: "Email already exists for this school",
        });
      }
    }

    const newFirstName =
      first_name !== undefined
        ? String(first_name || "").trim() || null
        : existing.first_name;

    const newLastName =
      last_name !== undefined
        ? String(last_name || "").trim() || null
        : existing.last_name;

    const newAvatarUrl =
      avatar_url !== undefined ? avatar_url || null : existing.avatar_url;

    let newFullName;
    if (full_name !== undefined && full_name !== null) {
      const fullTrim = String(full_name).trim();
      if (fullTrim) {
        newFullName = fullTrim;
      } else {
        const combined = `${newFirstName || ""} ${newLastName || ""}`.trim();
        newFullName = combined || newEmail;
      }
    } else {
      const combined = `${newFirstName || ""} ${newLastName || ""}`.trim();
      newFullName = combined || newEmail;
    }

    const studentUpdate = await db.query(
      `
        UPDATE students
        SET
          year_level = $1,
          student_no = $2
        WHERE student_id = $3
          AND tenant_id = $4
        RETURNING student_id, tenant_id, year_level, student_no, active
        `,
      [newYearLevel, newStudentNo, studentId, tenantId]
    );

    const userUpdate = await db.query(
      `
        UPDATE users
        SET
          email = $1,
          first_name = $2,
          last_name = $3,
          full_name = $4,
          avatar_url = $5
        WHERE user_id = $6
          AND tenant_id = $7
        RETURNING
          user_id,
          tenant_id,
          email,
          first_name,
          last_name,
          full_name,
          role,
          is_active,
          created_at,
          avatar_url
        `,
      [
        newEmail,
        newFirstName,
        newLastName,
        newFullName,
        newAvatarUrl,
        existing.user_id,
        tenantId,
      ]
    );

    // ✅ Cognito email change handling (before COMMIT so we can rollback DB if needed)
    const oldEmail = String(existing.email || "")
      .trim()
      .toLowerCase();
    const nextEmail = String(newEmail || "")
      .trim()
      .toLowerCase();

    if (oldEmail !== nextEmail) {
      try {
        await syncCognitoEmailChange({
          oldEmail,
          newEmail: nextEmail,
          fullName: newFullName || nextEmail,
          roleOrGroup: existing.role,
        });
      } catch (cogErr) {
        await db.query("ROLLBACK");
        console.error(
          "❌ Cognito email change failed (schooladmin /students/:studentId):",
          cogErr?.name,
          cogErr?.message
        );
        return res.status(500).json({
          error: "Failed to sync student email change to Cognito",
        });
      }
    } else {
      try {
        await syncCognitoUser({
          email: nextEmail,
          fullName: newFullName || nextEmail,
          roleOrGroup: existing.role,
        });
      } catch (cogErr) {
        await db.query("ROLLBACK");
        console.error(
          "❌ Cognito ensure failed (schooladmin /students/:studentId):",
          cogErr?.name,
          cogErr?.message
        );
        return res.status(500).json({
          error: "Failed to sync student to Cognito",
        });
      }
    }

    await db.query("COMMIT");

    // Email (non-blocking)
    try {
      const oldEmail = String(existing.email || "").trim().toLowerCase();
      const nextEmail = String(userUpdate.rows[0]?.email || "").trim().toLowerCase();
      if (oldEmail && nextEmail && oldEmail !== nextEmail) {
        await sendAccountEmailChangedEmail({
          oldEmail,
          newEmail: nextEmail,
          fullName: userUpdate.rows[0]?.full_name || nextEmail,
        });
        await sendWelcomeEmail({
          to: nextEmail,
          fullName: userUpdate.rows[0]?.full_name || nextEmail,
          role: userUpdate.rows[0]?.role || existing.role,
        });
      }
    } catch (mailErr) {
      console.warn("[schooladmin] student email change notifications failed:", mailErr?.message);
    }

    return res.json({
      student: studentUpdate.rows[0],
      user: userUpdate.rows[0],
    });
  } catch (err) {
    try {
      await db.query("ROLLBACK");
    } catch (_) {}
    console.error("❌ Error updating student (schooladmin):", err);
    return res.status(500).json({ error: "Failed to update student" });
  }
});

/**
 * PATCH /schooladmin/guardians/:guardianId
 */
router.patch("/guardians/:guardianId", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { guardianId } = req.params;
  let { phone, address, email, first_name, last_name, full_name, avatar_url } =
    req.body || {};

  try {
    await db.query("BEGIN");

    const existingRes = await db.query(
      `
        SELECT
          g.guardian_id,
          g.tenant_id,
          g.phone,
          g.address,
          g.user_id,
          u.email,
          u.first_name,
          u.last_name,
          u.full_name,
          u.avatar_url,
          u.role
        FROM guardians g
        JOIN users u
          ON u.user_id = g.user_id
        WHERE g.guardian_id = $1
          AND g.tenant_id = $2
        `,
      [guardianId, tenantId]
    );

    if (existingRes.rowCount === 0) {
      await db.query("ROLLBACK");
      return res
        .status(404)
        .json({ error: "Guardian not found for this school" });
    }

    const existing = existingRes.rows[0];

    const newPhone =
      phone !== undefined ? String(phone || "").trim() || null : existing.phone;

    const newAddress =
      address !== undefined
        ? String(address || "").trim() || null
        : existing.address;

    let newEmail = existing.email;
    if (email !== undefined && email !== null) {
      const trimmed = String(email).trim().toLowerCase();
      if (!trimmed) {
        await db.query("ROLLBACK");
        return res
          .status(400)
          .json({ error: "Email cannot be empty when provided" });
      }
      newEmail = trimmed;
    }

    if (newEmail !== existing.email) {
      const dupCheck = await db.query(
        `
          SELECT 1
          FROM users
          WHERE tenant_id = $1
            AND email = $2
            AND user_id <> $3
          LIMIT 1
          `,
        [tenantId, newEmail, existing.user_id]
      );

      if (dupCheck.rowCount > 0) {
        await db.query("ROLLBACK");
        return res.status(409).json({
          error: "Email already exists for this school",
        });
      }
    }

    const newFirstName =
      first_name !== undefined
        ? String(first_name || "").trim() || null
        : existing.first_name;

    const newLastName =
      last_name !== undefined
        ? String(last_name || "").trim() || null
        : existing.last_name;

    const newAvatarUrl =
      avatar_url !== undefined ? avatar_url || null : existing.avatar_url;

    let newFullName;
    if (full_name !== undefined && full_name !== null) {
      const fullTrim = String(full_name).trim();
      if (fullTrim) {
        newFullName = fullTrim;
      } else {
        const combined = `${newFirstName || ""} ${newLastName || ""}`.trim();
        newFullName = combined || newEmail;
      }
    } else {
      const combined = `${newFirstName || ""} ${newLastName || ""}`.trim();
      newFullName = combined || newEmail;
    }

    const guardianUpdate = await db.query(
      `
        UPDATE guardians
        SET
          phone = $1,
          address = $2,
          updated_at = now()
        WHERE guardian_id = $3
          AND tenant_id = $4
        RETURNING guardian_id, tenant_id, user_id, phone, address, updated_at
        `,
      [newPhone, newAddress, guardianId, tenantId]
    );

    const userUpdate = await db.query(
      `
        UPDATE users
        SET
          email = $1,
          first_name = $2,
          last_name = $3,
          full_name = $4,
          avatar_url = $5
        WHERE user_id = $6
          AND tenant_id = $7
        RETURNING
          user_id,
          tenant_id,
          email,
          first_name,
          last_name,
          full_name,
          role,
          is_active,
          created_at,
          avatar_url
        `,
      [
        newEmail,
        newFirstName,
        newLastName,
        newFullName,
        newAvatarUrl,
        existing.user_id,
        tenantId,
      ]
    );

    // ✅ Cognito email change handling (before COMMIT so we can rollback DB if needed)
    const oldEmail = String(existing.email || "")
      .trim()
      .toLowerCase();
    const nextEmail = String(newEmail || "")
      .trim()
      .toLowerCase();

    if (oldEmail !== nextEmail) {
      try {
        await syncCognitoEmailChange({
          oldEmail,
          newEmail: nextEmail,
          fullName: newFullName || nextEmail,
          roleOrGroup: existing.role,
        });
      } catch (cogErr) {
        await db.query("ROLLBACK");
        console.error(
          "❌ Cognito email change failed (schooladmin /guardians/:guardianId):",
          cogErr?.name,
          cogErr?.message
        );
        return res.status(500).json({
          error: "Failed to sync guardian email change to Cognito",
        });
      }
    } else {
      try {
        await syncCognitoUser({
          email: nextEmail,
          fullName: newFullName || nextEmail,
          roleOrGroup: existing.role,
        });
      } catch (cogErr) {
        await db.query("ROLLBACK");
        console.error(
          "❌ Cognito ensure failed (schooladmin /guardians/:guardianId):",
          cogErr?.name,
          cogErr?.message
        );
        return res.status(500).json({
          error: "Failed to sync guardian to Cognito",
        });
      }
    }

    await db.query("COMMIT");

    // Email (non-blocking)
    try {
      const oldEmail = String(existing.email || "").trim().toLowerCase();
      const nextEmail = String(userUpdate.rows[0]?.email || "").trim().toLowerCase();
      if (oldEmail && nextEmail && oldEmail !== nextEmail) {
        await sendAccountEmailChangedEmail({
          oldEmail,
          newEmail: nextEmail,
          fullName: userUpdate.rows[0]?.full_name || nextEmail,
        });
        await sendWelcomeEmail({
          to: nextEmail,
          fullName: userUpdate.rows[0]?.full_name || nextEmail,
          role: userUpdate.rows[0]?.role || existing.role,
        });
      }
    } catch (mailErr) {
      console.warn("[schooladmin] guardian email change notifications failed:", mailErr?.message);
    }

    return res.json({
      guardian: guardianUpdate.rows[0],
      user: userUpdate.rows[0],
    });
  } catch (err) {
    try {
      await db.query("ROLLBACK");
    } catch (_) {}
    console.error("❌ Error updating guardian (schooladmin):", err);
    return res.status(500).json({ error: "Failed to update guardian" });
  }
});

/* =========================================================================
 * STUDENT + GUARDIAN CREATE (tenant-scoped)
 * ========================================================================= */

/**
 * POST /schooladmin/students-guardians/create
 */
router.post(
  "/students-guardians/create",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { student, guardian } = req.body || {};

    try {
      if (!student?.email || !guardian?.email) {
        return res.status(400).json({
          error:
            "student.email and guardian.email are required for this operation",
        });
      }

      await db.query("BEGIN");

      const studentEmail = String(student.email).trim().toLowerCase();
      const sFirst = String(student.first_name || "").trim();
      const sLast = String(student.last_name || "").trim();
      const sFull = `${sFirst} ${sLast}`.trim() || studentEmail;
      const sNo = String(student.student_no || "").trim() || null;
      const sYear = String(student.year_level || "").trim() || null;

      const guardianEmail = String(guardian.email).trim().toLowerCase();
      const gFirst = String(guardian.first_name || "").trim();
      const gLast = String(guardian.last_name || "").trim();
      const gFull = `${gFirst} ${gLast}`.trim() || guardianEmail;
      const gPhone = String(guardian.phone || "").trim() || null;
      const gAddress = String(guardian.address || "").trim() || null;

      // STUDENT USER
      let studentUserId;
      let studentUserIsNew = false;
      const sUserExisting = await db.query(
        `
        SELECT user_id, role
        FROM users
        WHERE tenant_id = $1
          AND email = $2
      `,
        [tenant_id, studentEmail]
      );

      if (sUserExisting.rowCount > 0) {
        studentUserId = sUserExisting.rows[0].user_id;
      } else {
        const sUserIns = await db.query(
          `
          INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
          VALUES ($1, $2, $3, $4, $5, 'STUDENT')
          RETURNING user_id
        `,
          [tenant_id, studentEmail, sFirst || null, sLast || null, sFull]
        );
        studentUserId = sUserIns.rows[0].user_id;
        studentUserIsNew = true;
      }

      // STUDENT row
      let studentId;
      const studentExisting = await db.query(
        `
        SELECT student_id
        FROM students
        WHERE tenant_id = $1
          AND user_id = $2
      `,
        [tenant_id, studentUserId]
      );

      if (studentExisting.rowCount > 0) {
        studentId = studentExisting.rows[0].student_id;
        await db.query(
          `
          UPDATE students
          SET
            year_level = COALESCE($1, year_level),
            student_no = COALESCE($2, student_no),
            active = true
          WHERE student_id = $3
        `,
          [sYear, sNo, studentId]
        );
      } else {
        const sIns = await db.query(
          `
          INSERT INTO students (tenant_id, user_id, year_level, student_no, active)
          VALUES ($1, $2, $3, $4, true)
          RETURNING student_id
        `,
          [tenant_id, studentUserId, sYear, sNo]
        );
        studentId = sIns.rows[0].student_id;
      }

      // GUARDIAN USER
      let guardianUserId;
      let guardianUserIsNew = false;
      const gUserExisting = await db.query(
        `
        SELECT user_id, role
        FROM users
        WHERE tenant_id = $1
          AND email = $2
      `,
        [tenant_id, guardianEmail]
      );

      if (gUserExisting.rowCount > 0) {
        guardianUserId = gUserExisting.rows[0].user_id;
      } else {
        const gUserIns = await db.query(
          `
          INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
          VALUES ($1, $2, $3, $4, $5, 'GUARDIAN')
          RETURNING user_id
        `,
          [tenant_id, guardianEmail, gFirst || null, gLast || null, gFull]
        );
        guardianUserId = gUserIns.rows[0].user_id;
        guardianUserIsNew = true;
      }

      // GUARDIAN row
      let guardianId;
      const guardianExisting = await db.query(
        `
        SELECT guardian_id
        FROM guardians
        WHERE tenant_id = $1
          AND user_id = $2
      `,
        [tenant_id, guardianUserId]
      );

      if (guardianExisting.rowCount > 0) {
        guardianId = guardianExisting.rows[0].guardian_id;
        await db.query(
          `
          UPDATE guardians
          SET
            phone = COALESCE($1, phone),
            address = COALESCE($2, address)
          WHERE guardian_id = $3
        `,
          [gPhone, gAddress, guardianId]
        );
      } else {
        const gIns = await db.query(
          `
          INSERT INTO guardians (tenant_id, user_id, phone, address)
          VALUES ($1, $2, $3, $4)
          RETURNING guardian_id
        `,
          [tenant_id, guardianUserId, gPhone, gAddress]
        );
        guardianId = gIns.rows[0].guardian_id;
      }

      // LINK
      const linkExisting = await db.query(
        `
        SELECT 1
        FROM student_guardians
        WHERE tenant_id = $1
          AND student_id = $2
          AND guardian_id = $3
      `,
        [tenant_id, studentId, guardianId]
      );

      if (linkExisting.rowCount === 0) {
        await db.query(
          `
          INSERT INTO student_guardians (tenant_id, student_id, guardian_id)
          VALUES ($1, $2, $3)
        `,
          [tenant_id, studentId, guardianId]
        );
      }

      await db.query("COMMIT");

      // Email (non-blocking)
      try {
        if (studentUserIsNew) {
          await sendWelcomeEmail({ to: studentEmail, fullName: sFull, role: "STUDENT" });
        }
        if (guardianUserIsNew) {
          await sendWelcomeEmail({ to: guardianEmail, fullName: gFull, role: "GUARDIAN" });
        }
      } catch (mailErr) {
        console.warn("[schooladmin] welcome emails (student/guardian create) failed:", mailErr?.message);
      }

      // Cognito sync (non-blocking)
      try {
        await Promise.all([
          syncCognitoUser({
            email: studentEmail,
            fullName: sFull,
            roleOrGroup: "STUDENT",
          }),
          syncCognitoUser({
            email: guardianEmail,
            fullName: gFull,
            roleOrGroup: "GUARDIAN",
          }),
        ]);
      } catch (cogErr) {
        console.error(
          "⚠️ Failed to sync student/guardian to Cognito (schooladmin):",
          cogErr
        );
      }

      return res.json({
        success: true,
        student_id: studentId,
        guardian_id: guardianId,
      });
    } catch (err) {
      try {
        await db.query("ROLLBACK");
      } catch (_) {}
      console.error("❌ Error in /schooladmin/students-guardians/create:", err);
      return res
        .status(500)
        .json({ error: "Failed to create student/guardian records" });
    }
  }
);

/* =========================================================================
 * XLSX BULK UPLOAD (tenant-scoped)
 * ========================================================================= */

/**
 * POST /schooladmin/users/upload
 * multipart/form-data: role + file
 */
router.post(
  "/users/upload",
  requireSchoolAdmin,
  upload.single("file"),
  async (req, res) => {
    const db = req.db;

    try {
      const tenant_id = getTenantId(req);
      const { role } = req.body || {};
      const file = req.file;

      if (!role) return res.status(400).json({ error: "role is required" });
      if (!file) return res.status(400).json({ error: "No file uploaded" });

      const roleUpper = String(role).trim().toUpperCase();

      if (roleUpper === "SCHOOLADMIN") {
        return res.status(400).json({
          error:
            "School Admin accounts can only be created individually via the UI. Bulk upload is disabled for this role.",
        });
      }

      const workbook = xlsx.read(file.buffer, { type: "buffer" });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const rows = xlsx.utils.sheet_to_json(sheet, { defval: "" });

      if (!rows.length) {
        return res.status(400).json({ error: "Excel file is empty" });
      }

      // TEACHER / ADMIN bulk
      if (roleUpper === "TEACHER" || roleUpper === "ADMIN") {
        let inserted = 0;
        let skippedExisting = 0;
        let skippedMissingEmail = 0;
        const newlyInserted = [];

        try {
          await db.query("BEGIN");

          for (const row of rows) {
            const emailRaw =
              row.Email ||
              row.email ||
              row["Email Address"] ||
              row["EMAIL"] ||
              "";
            const firstRaw =
              row.FirstName || row.first_name || row["First Name"] || "";
            const lastRaw =
              row.LastName || row.last_name || row["Last Name"] || "";
            const fullRaw =
              row.FullName || row.full_name || row["Full Name"] || "";

            const email = String(emailRaw).trim().toLowerCase();
            const firstName = String(firstRaw).trim();
            const lastName = String(lastRaw).trim();
            const fullName =
              String(fullRaw).trim() ||
              `${firstName} ${lastName}`.trim() ||
              email;

            if (!email) {
              skippedMissingEmail++;
              continue;
            }

            const exists = await db.query(
              "SELECT user_id FROM users WHERE tenant_id = $1 AND email = $2",
              [tenant_id, email]
            );

            if (exists.rowCount > 0) {
              skippedExisting++;
              // still try cognito
              try {
                await syncCognitoUser({
                  email,
                  fullName,
                  roleOrGroup: roleUpper,
                });
              } catch (cogErr) {
                console.error(
                  "⚠️ Cognito sync error for existing bulk user (schooladmin):",
                  email,
                  cogErr
                );
              }
              continue;
            }

            await db.query(
              `
              INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
              VALUES ($1, $2, $3, $4, $5, $6)
              `,
              [
                tenant_id,
                email,
                firstName || null,
                lastName || null,
                fullName,
                roleUpper,
              ]
            );

            inserted++;
            newlyInserted.push({ email, fullName, role: roleUpper });

            try {
              await syncCognitoUser({
                email,
                fullName,
                roleOrGroup: roleUpper,
              });
            } catch (cogErr) {
              console.error(
                "⚠️ Cognito sync error for new bulk user (schooladmin):",
                email,
                cogErr
              );
            }
          }

          await db.query("COMMIT");

          // Email (non-blocking)
          try {
            for (const u of newlyInserted) {
              try {
                await sendWelcomeEmail({ to: u.email, fullName: u.fullName || u.email, role: u.role });
              } catch (mailErr) {
                console.warn("[schooladmin] bulk welcome email failed:", u.email, mailErr?.message);
              }
            }
          } catch (_) {}

          return res.json({
            success: true,
            summary: {
              totalRows: rows.length,
              inserted,
              skippedExisting,
              skippedMissingEmail,
            },
          });
        } catch (err) {
          try {
            await db.query("ROLLBACK");
          } catch (_) {}
          console.error(
            "❌ XLSX upload (TEACHER/ADMIN schooladmin) error:",
            err
          );
          return res.status(500).json({ error: "Failed to import users" });
        }
      }

      // STUDENT / GUARDIAN bulk: each row = student + guardian
      if (roleUpper === "STUDENT" || roleUpper === "GUARDIAN") {
        let pairsInserted = 0;
        let skippedMissingPair = 0;
        const newStudentUsers = [];
        const newGuardianUsers = [];

        try {
          await db.query("BEGIN");

          for (const row of rows) {
            // student fields
            const sEmailRaw = getCell(row, [
              "StudentEmail",
              "Student Email",
              "student_email",
              "studentEmail",
            ]);
            const sFirstRaw = getCell(row, [
              "StudentFirstName",
              "Student First Name",
              "student_first_name",
              "studentFirstName",
            ]);
            const sLastRaw = getCell(row, [
              "StudentLastName",
              "Student Last Name",
              "student_last_name",
              "studentLastName",
            ]);
            const sNoRaw = getCell(row, [
              "StudentNumber",
              "Student No",
              "student_no",
              "StudentNo",
            ]);
            const sYearRaw = getCell(row, [
              // ✅ your actual template header
              "student_year_level",
              "Student Year Level",
              "studentYearLevel",

              // existing aliases (keep)
              "YearLevel",
              "Year Level",
              "year_level",
              "StudentYearLevel",
            ]);

            // guardian fields
            const gEmailRaw = getCell(row, [
              "GuardianEmail",
              "Guardian Email",
              "guardian_email",
              "guardianEmail",
            ]);
            const gFirstRaw = getCell(row, [
              "GuardianFirstName",
              "Guardian First Name",
              "guardian_first_name",
              "guardianFirstName",
            ]);
            const gLastRaw = getCell(row, [
              "GuardianLastName",
              "Guardian Last Name",
              "guardian_last_name",
              "guardianLastName",
            ]);
            const gPhoneRaw = getCell(row, [
              "GuardianPhone",
              "Guardian Phone",
              "guardian_phone",
            ]);
            const gAddressRaw = getCell(row, [
              "GuardianAddress",
              "Guardian Address",
              "guardian_address",
            ]);

            const studentEmail = String(sEmailRaw || "")
              .trim()
              .toLowerCase();
            const guardianEmail = String(gEmailRaw || "")
              .trim()
              .toLowerCase();

            if (!studentEmail || !guardianEmail) {
              skippedMissingPair++;
              continue;
            }

            const sFirst = String(sFirstRaw || "").trim();
            const sLast = String(sLastRaw || "").trim();
            const sFull = `${sFirst} ${sLast}`.trim() || studentEmail;
            const sNo = String(sNoRaw || "").trim() || null;
            const sYear = String(sYearRaw || "").trim() || null;

            const gFirst = String(gFirstRaw || "").trim();
            const gLast = String(gLastRaw || "").trim();
            const gFull = `${gFirst} ${gLast}`.trim() || guardianEmail;
            const gPhone = String(gPhoneRaw || "").trim() || null;
            const gAddress = String(gAddressRaw || "").trim() || null;

            // STUDENT USER
            let studentUserId;
            const sUserExisting = await db.query(
              `
              SELECT user_id, role
              FROM users
              WHERE tenant_id = $1
                AND email = $2
              `,
              [tenant_id, studentEmail]
            );

            if (sUserExisting.rowCount > 0) {
              studentUserId = sUserExisting.rows[0].user_id;
            } else {
              const sUserIns = await db.query(
                `
                INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
                VALUES ($1, $2, $3, $4, $5, 'STUDENT')
                RETURNING user_id
                `,
                [tenant_id, studentEmail, sFirst || null, sLast || null, sFull]
              );
              studentUserId = sUserIns.rows[0].user_id;
              newStudentUsers.push({ email: studentEmail, fullName: sFull, role: "STUDENT" });studentUserId = sUserIns.rows[0].user_id;
            }

            // STUDENT row
            let studentId;
            const studentExisting = await db.query(
              `
              SELECT student_id
              FROM students
              WHERE tenant_id = $1
                AND user_id = $2
              `,
              [tenant_id, studentUserId]
            );

            if (studentExisting.rowCount > 0) {
              studentId = studentExisting.rows[0].student_id;
              await db.query(
                `
                UPDATE students
                SET
                  year_level = COALESCE($1, year_level),
                  student_no = COALESCE($2, student_no),
                  active = true
                WHERE student_id = $3
                `,
                [sYear, sNo, studentId]
              );
            } else {
              const sIns = await db.query(
                `
                INSERT INTO students (tenant_id, user_id, year_level, student_no, active)
                VALUES ($1, $2, $3, $4, true)
                RETURNING student_id
                `,
                [tenant_id, studentUserId, sYear, sNo]
              );
              studentId = sIns.rows[0].student_id;
            }

            // GUARDIAN USER
            let guardianUserId;
            const gUserExisting = await db.query(
              `
              SELECT user_id, role
              FROM users
              WHERE tenant_id = $1
                AND email = $2
              `,
              [tenant_id, guardianEmail]
            );

            if (gUserExisting.rowCount > 0) {
              guardianUserId = gUserExisting.rows[0].user_id;
            } else {
              const gUserIns = await db.query(
                `
                INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
                VALUES ($1, $2, $3, $4, $5, 'GUARDIAN')
                RETURNING user_id
                `,
                [tenant_id, guardianEmail, gFirst || null, gLast || null, gFull]
              );
              guardianUserId = gUserIns.rows[0].user_id;
              newGuardianUsers.push({ email: guardianEmail, fullName: gFull, role: "GUARDIAN" });
            }

            // GUARDIAN row
            let guardianId;
            const guardianExisting = await db.query(
              `
              SELECT guardian_id
              FROM guardians
              WHERE tenant_id = $1
                AND user_id = $2
              `,
              [tenant_id, guardianUserId]
            );

            if (guardianExisting.rowCount > 0) {
              guardianId = guardianExisting.rows[0].guardian_id;
              await db.query(
                `
                UPDATE guardians
                SET
                  phone = COALESCE($1, phone),
                  address = COALESCE($2, address)
                WHERE guardian_id = $3
                `,
                [gPhone, gAddress, guardianId]
              );
            } else {
              const gIns = await db.query(
                `
                INSERT INTO guardians (tenant_id, user_id, phone, address)
                VALUES ($1, $2, $3, $4)
                RETURNING guardian_id
                `,
                [tenant_id, guardianUserId, gPhone, gAddress]
              );
              guardianId = gIns.rows[0].guardian_id;
            }

            // LINK
            const linkExisting = await db.query(
              `
              SELECT 1
              FROM student_guardians
              WHERE tenant_id = $1
                AND student_id = $2
                AND guardian_id = $3
              `,
              [tenant_id, studentId, guardianId]
            );

            if (linkExisting.rowCount === 0) {
              await db.query(
                `
                INSERT INTO student_guardians (tenant_id, student_id, guardian_id)
                VALUES ($1, $2, $3)
                `,
                [tenant_id, studentId, guardianId]
              );
            }

            pairsInserted++;

            try {
              await Promise.all([
                syncCognitoUser({
                  email: studentEmail,
                  fullName: sFull,
                  roleOrGroup: "STUDENT",
                }),
                syncCognitoUser({
                  email: guardianEmail,
                  fullName: gFull,
                  roleOrGroup: "GUARDIAN",
                }),
              ]);
            } catch (cogErr) {
              console.error(
                "⚠️ Cognito sync error for student/guardian bulk row (schooladmin):",
                cogErr
              );
            }
          }

          await db.query("COMMIT");


          // Email (non-blocking)
          try {
            for (const u of [...newStudentUsers, ...newGuardianUsers]) {
              try {
                await sendWelcomeEmail({ to: u.email, fullName: u.fullName || u.email, role: u.role });
              } catch (mailErr) {
                console.warn("[schooladmin] bulk welcome email failed:", u.email, mailErr?.message);
              }
            }
          } catch (_) {}

          return res.json({
            success: true,
            summary: {
              totalRows: rows.length,
              studentGuardianPairsInserted: pairsInserted,
              skippedMissingPair,
            },
          });
        } catch (err) {
          try {
            await db.query("ROLLBACK");
          } catch (_) {}
          console.error(
            "❌ XLSX upload (STUDENT/GUARDIAN schooladmin) transaction error:",
            err
          );
          return res
            .status(500)
            .json({ error: "Failed to import student/guardian data" });
        }
      }

      return res.status(400).json({ error: "Unsupported role for upload" });
    } catch (err) {
      console.error("❌ Error handling XLSX upload (schooladmin):", err);
      return res.status(500).json({ error: "Server error processing upload" });
    }
  }
);

/* -----------------------------------------------------------------------
 * MANAGE SECTIONS (scoped to school admin's own tenant)
 * --------------------------------------------------------------------- */

/**
 * GET /schooladmin/sections
 */
router.get("/sections", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);

    const { page = 1, limit = 10, search = "" } = req.query;

    // optional (harmless). authMiddleware already set it.
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenant_id,
    ]);

    const pageNum = Number(page) || 1;
    const limitNum = Number(limit) || 10;
    const offset = (pageNum - 1) * limitNum;
    const searchTerm = `%${String(search).toLowerCase()}%`;

    const listRes = await db.query(
      `
      SELECT
        sec.section_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name        AS class_name,
        c.year_level  AS year_level,
        subj.subject_id,
        subj.name     AS subject_name,
        subj.code     AS subject_code,
        u.full_name   AS teacher_name,
        u.email       AS teacher_email,
        COUNT(DISTINCT e.student_id) AS student_count
      FROM sections sec
      JOIN classes c
        ON c.class_id = sec.class_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
      LEFT JOIN users u
        ON u.user_id = sec.teacher_user_id
      LEFT JOIN enrollments e
        ON e.section_id = sec.section_id
       AND e.tenant_id  = sec.tenant_id
       AND e.status     = 'ACTIVE'
      WHERE sec.tenant_id = $1
        AND (
          LOWER(sec.code) LIKE $2
          OR LOWER(c.name) LIKE $2
          OR LOWER(COALESCE(c.year_level, '')) LIKE $2
          OR LOWER(COALESCE(subj.name, '')) LIKE $2
          OR LOWER(COALESCE(u.full_name, '')) LIKE $2
          OR LOWER(COALESCE(u.email, '')) LIKE $2
        )
      GROUP BY
        sec.section_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name,
        c.year_level,
        subj.subject_id,
        subj.name,
        subj.code,
        u.full_name,
        u.email
      ORDER BY c.year_level, sec.code
      LIMIT $3 OFFSET $4
      `,
      [tenant_id, searchTerm, limitNum, offset]
    );

    const countRes = await db.query(
      `
      SELECT COUNT(*) AS total
      FROM sections sec
      JOIN classes c
        ON c.class_id = sec.class_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
      LEFT JOIN users u
        ON u.user_id = sec.teacher_user_id
      WHERE sec.tenant_id = $1
        AND (
          LOWER(sec.code) LIKE $2
          OR LOWER(c.name) LIKE $2
          OR LOWER(COALESCE(c.year_level, '')) LIKE $2
          OR LOWER(COALESCE(subj.name, '')) LIKE $2
          OR LOWER(COALESCE(u.full_name, '')) LIKE $2
          OR LOWER(COALESCE(u.email, '')) LIKE $2
        )
      `,
      [tenant_id, searchTerm]
    );

    const total = Number(countRes.rows[0]?.total || 0);
    const totalPages = Math.ceil(total / limitNum) || 1;

    return res.json({
      items: listRes.rows,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages,
    });
  } catch (err) {
    console.error("❌ Error fetching schooladmin sections:", err);
    return res.status(500).json({
      error: err.message || "Database error fetching sections",
    });
  }
});

/**
 * GET /schooladmin/students
 */
router.get("/students", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { page = 1, limit = 10, search = "" } = req.query;

    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenant_id,
    ]);

    const pageNum = Number(page) || 1;
    const limitNum = Number(limit) || 10;
    const offset = (pageNum - 1) * limitNum;
    const searchTerm = `%${String(search).toLowerCase()}%`;

    const listSql = `
      SELECT
        s.student_id,
        s.tenant_id,
        s.student_no,
        s.year_level,
        s.active,
        u.user_id,
        u.full_name,
        u.first_name,
        u.last_name,
        u.email,
        u.avatar_url,
        u.created_at
      FROM students s
      JOIN users u
        ON u.user_id = s.user_id
       AND u.tenant_id = s.tenant_id
      WHERE s.tenant_id = $1
        AND s.active = true
        AND (
          LOWER(u.full_name) LIKE $2
          OR LOWER(u.email) LIKE $2
          OR LOWER(COALESCE(s.student_no, '')) LIKE $2
          OR LOWER(COALESCE(s.year_level, '')) LIKE $2
        )
      ORDER BY LOWER(u.full_name) ASC, s.student_no ASC
      LIMIT $3 OFFSET $4
    `;

    const countSql = `
      SELECT COUNT(*) AS total
      FROM students s
      JOIN users u
        ON u.user_id = s.user_id
       AND u.tenant_id = s.tenant_id
      WHERE s.tenant_id = $1
        AND s.active = true
        AND (
          LOWER(u.full_name) LIKE $2
          OR LOWER(u.email) LIKE $2
          OR LOWER(COALESCE(s.student_no, '')) LIKE $2
          OR LOWER(COALESCE(s.year_level, '')) LIKE $2
        )
    `;

    const [listRes, countRes] = await Promise.all([
      db.query(listSql, [tenant_id, searchTerm, limitNum, offset]),
      db.query(countSql, [tenant_id, searchTerm]),
    ]);

    const total = Number(countRes.rows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limitNum));

    return res.json({
      items: listRes.rows,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages,
    });
  } catch (err) {
    console.error("❌ Error fetching students (schooladmin):", err);
    return res.status(500).json({ error: "Database error fetching students" });
  }
});

/**
 * GET /schooladmin/classes
 */
router.get("/classes", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);

    const result = await db.query(
      `
      SELECT 
        c.class_id,
        c.tenant_id,
        c.name,
        c.year_level,
        c.subject_id,
        s.name AS subject_name,
        s.code AS subject_code
      FROM classes c
      LEFT JOIN subjects s
        ON s.subject_id = c.subject_id
      WHERE c.tenant_id = $1
      ORDER BY c.year_level, c.name
      `,
      [tenant_id]
    );

    return res.json(result.rows);
  } catch (err) {
    console.error("❌ Error fetching classes (schooladmin):", err);
    return res.status(500).json({ error: "Database error fetching classes" });
  }
});

/**
 * GET /schooladmin/sections/:sectionId
 */
router.get("/sections/:sectionId", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId } = req.params;

    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenant_id,
    ]);

    const sql = `
      SELECT
        sec.section_id,
        sec.tenant_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name       AS class_name,
        c.year_level AS year_level,
        subj.subject_id,
        subj.name    AS subject_name,
        subj.code    AS subject_code,
        u.full_name  AS teacher_name,
        u.email      AS teacher_email,
        COUNT(DISTINCT e.student_id) AS student_count
      FROM sections sec
      JOIN classes c
        ON c.class_id = sec.class_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
      LEFT JOIN users u
        ON u.user_id = sec.teacher_user_id
      LEFT JOIN enrollments e
        ON e.section_id = sec.section_id
       AND e.tenant_id  = sec.tenant_id
       AND e.status     = 'ACTIVE'
      WHERE sec.section_id = $1
        AND sec.tenant_id  = $2
      GROUP BY
        sec.section_id,
        sec.tenant_id,
        sec.code,
        sec.class_id,
        sec.teacher_user_id,
        c.name,
        c.year_level,
        subj.subject_id,
        subj.name,
        subj.code,
        u.full_name,
        u.email
    `;

    const result = await db.query(sql, [sectionId, tenant_id]);
    if (result.rowCount === 0) {
      return res
        .status(404)
        .json({ error: "Section not found for this tenant" });
    }

    return res.json(result.rows[0]);
  } catch (err) {
    console.error("❌ Error fetching section detail (schooladmin):", err);
    return res
      .status(500)
      .json({ error: "Database error fetching section detail" });
  }
});

/**
 * GET /schooladmin/sections/:sectionId/students
 */
router.get(
  "/sections/:sectionId/students",
  requireSchoolAdmin,
  async (req, res) => {
    try {
      const db = req.db;
      const tenant_id = getTenantId(req);
      const { sectionId } = req.params;
      const { page = 1, limit = 10, search = "" } = req.query;

      await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
        tenant_id,
      ]);

      const secCheck = await db.query(
        `
        SELECT section_id
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
      `,
        [sectionId, tenant_id]
      );

      if (secCheck.rowCount === 0) {
        return res
          .status(404)
          .json({ error: "Section not found for this tenant" });
      }

      const pageNum = Number(page) || 1;
      const limitNum = Number(limit) || 10;
      const offset = (pageNum - 1) * limitNum;
      const searchTerm = `%${String(search).toLowerCase()}%`;

      const listSql = `
        SELECT
          e.enrollment_id,
          e.tenant_id,
          e.section_id,
          e.status,
          s.student_id,
          s.student_no,
          s.year_level,
          s.active,
          u.user_id,
          u.full_name,
          u.first_name,
          u.last_name,
          u.email,
          u.avatar_url,
          u.created_at
        FROM enrollments e
        JOIN students s
          ON s.student_id = e.student_id
         AND s.tenant_id  = e.tenant_id
        JOIN users u
          ON u.user_id    = s.user_id
         AND u.tenant_id  = s.tenant_id
        WHERE e.tenant_id = $1
          AND e.section_id = $2
          AND e.status = 'ACTIVE'
          AND (
            LOWER(u.full_name) LIKE $3
            OR LOWER(u.email) LIKE $3
            OR LOWER(COALESCE(s.student_no, '')) LIKE $3
            OR LOWER(COALESCE(s.year_level, '')) LIKE $3
          )
        ORDER BY LOWER(u.full_name) ASC, s.student_no ASC
        LIMIT $4 OFFSET $5
    `;

      const countSql = `
        SELECT COUNT(*) AS total
        FROM enrollments e
        JOIN students s
          ON s.student_id = e.student_id
         AND s.tenant_id  = e.tenant_id
        JOIN users u
          ON u.user_id    = s.user_id
         AND u.tenant_id  = s.tenant_id
        WHERE e.tenant_id = $1
          AND e.section_id = $2
          AND e.status = 'ACTIVE'
          AND (
            LOWER(u.full_name) LIKE $3
            OR LOWER(u.email) LIKE $3
            OR LOWER(COALESCE(s.student_no, '')) LIKE $3
            OR LOWER(COALESCE(s.year_level, '')) LIKE $3
          )
    `;

      const [listRes, countRes] = await Promise.all([
        db.query(listSql, [tenant_id, sectionId, searchTerm, limitNum, offset]),
        db.query(countSql, [tenant_id, sectionId, searchTerm]),
      ]);

      const total = Number(countRes.rows[0]?.total || 0);
      const totalPages = Math.max(1, Math.ceil(total / limitNum));

      return res.json({
        items: listRes.rows,
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
      });
    } catch (err) {
      console.error("❌ Error fetching section students (schooladmin):", err);
      return res
        .status(500)
        .json({ error: "Database error fetching section students" });
    }
  }
);

/**
 * POST /schooladmin/sections/:sectionId/students
 * body: { student_id }
 */
router.post(
  "/sections/:sectionId/students",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId } = req.params;
    const { student_id } = req.body || {};

    if (!student_id) {
      return res.status(400).json({ error: "student_id is required" });
    }

    try {
      await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
        tenant_id,
      ]);
      await db.query("BEGIN");

      const secRes = await db.query(
        `
        SELECT section_id, tenant_id, code
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
      `,
        [sectionId, tenant_id]
      );

      if (secRes.rowCount === 0) {
        await db.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: "Section not found for this tenant" });
      }

      const stuRes = await db.query(
        `
        SELECT student_id, tenant_id, active
        FROM students
        WHERE student_id = $1
          AND tenant_id  = $2
      `,
        [student_id, tenant_id]
      );

      if (stuRes.rowCount === 0) {
        await db.query("ROLLBACK");
        return res
          .status(400)
          .json({ error: "Invalid student_id for this tenant" });
      }

      const enrRes = await db.query(
        `
        SELECT enrollment_id, status
        FROM enrollments
        WHERE tenant_id  = $1
          AND section_id = $2
          AND student_id = $3
      `,
        [tenant_id, sectionId, student_id]
      );

      if (enrRes.rowCount > 0) {
        const existing = enrRes.rows[0];
        if (existing.status === "ACTIVE") {
          await db.query("ROLLBACK");
          return res.status(409).json({
            error: "Student is already actively enrolled in this section",
          });
        }

        const updated = await db.query(
          `
          UPDATE enrollments
          SET status = 'ACTIVE'
          WHERE enrollment_id = $1
          RETURNING enrollment_id, tenant_id, section_id, student_id, status
        `,
          [existing.enrollment_id]
        );

        await db.query("COMMIT");
        return res.json({
          enrollment: updated.rows[0],
          message: "Enrollment reactivated",
        });
      }

      const insert = await db.query(
        `
        INSERT INTO enrollments (tenant_id, section_id, student_id, status)
        VALUES ($1, $2, $3, 'ACTIVE')
        RETURNING enrollment_id, tenant_id, section_id, student_id, status
      `,
        [tenant_id, sectionId, student_id]
      );

      await db.query("COMMIT");
      return res.status(201).json({
        enrollment: insert.rows[0],
        message: "Student enrolled in section",
      });
    } catch (err) {
      try {
        await db.query("ROLLBACK");
      } catch (_) {}
      console.error(
        "❌ Error enrolling student in section (schooladmin):",
        err
      );

      if (err.code === "23505") {
        return res
          .status(409)
          .json({ error: "Student already enrolled in this section" });
      }

      return res
        .status(500)
        .json({ error: "Failed to enroll student in section" });
    }
  }
);

/**
 * DELETE /schooladmin/sections/:sectionId/students/:studentId
 */
router.delete(
  "/sections/:sectionId/students/:studentId",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId, studentId } = req.params;

    try {
      await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
        tenant_id,
      ]);
      await db.query("BEGIN");

      const secRes = await db.query(
        `
        SELECT section_id
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
      `,
        [sectionId, tenant_id]
      );

      if (secRes.rowCount === 0) {
        await db.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: "Section not found for this tenant" });
      }

      const stuRes = await db.query(
        `
        SELECT student_id
        FROM students
        WHERE student_id = $1
          AND tenant_id  = $2
      `,
        [studentId, tenant_id]
      );

      if (stuRes.rowCount === 0) {
        await db.query("ROLLBACK");
        return res
          .status(400)
          .json({ error: "Invalid student_id for this tenant" });
      }

      const enrRes = await db.query(
        `
        UPDATE enrollments
        SET status = 'INACTIVE'
        WHERE tenant_id  = $1
          AND section_id = $2
          AND student_id = $3
          AND status     = 'ACTIVE'
        RETURNING enrollment_id, tenant_id, section_id, student_id, status
      `,
        [tenant_id, sectionId, studentId]
      );

      if (enrRes.rowCount === 0) {
        await db.query("ROLLBACK");
        return res.status(404).json({
          error: "Active enrollment not found for this student in this section",
        });
      }

      await db.query("COMMIT");

      return res.json({
        success: true,
        message: "Student removed from section",
        enrollment: enrRes.rows[0],
      });
    } catch (err) {
      try {
        await db.query("ROLLBACK");
      } catch (_) {}
      console.error(
        "❌ Error removing student from section (schooladmin):",
        err
      );
      return res
        .status(500)
        .json({ error: "Failed to remove student from section" });
    }
  }
);

/**
 * POST /schooladmin/sections
 */
router.post("/sections", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);

  let {
    class_id,
    code,
    teacher_user_id,
    year_level,
    subject_id,
    timetable_blocks,
  } = req.body || {};

  console.log("▶ POST /schooladmin/sections body:", req.body);

  try {
    if (!code || !teacher_user_id) {
      return res.status(400).json({
        error: "code and teacher_user_id are required",
      });
    }

    code = String(code).trim().toUpperCase();
    if (!code) {
      return res.status(400).json({ error: "Section code cannot be empty" });
    }

    year_level = year_level ? String(year_level).trim() : "";
    if (!year_level) {
      return res
        .status(400)
        .json({ error: "year_level is required (e.g. G6, G10)" });
    }

    if (!subject_id || String(subject_id).trim() === "") {
      subject_id = null;
    }

    let cleanedBlocks = [];
    if (Array.isArray(timetable_blocks)) {
      const seen = new Set();
      const errors = [];

      timetable_blocks.forEach((raw, idx) => {
        if (!raw) return;

        let day = raw.day_of_week;
        let block = raw.block_number ?? raw.block ?? raw.period;

        day =
          typeof day === "number"
            ? day
            : parseInt(String(day).trim(), 10) || NaN;
        block =
          typeof block === "number"
            ? block
            : parseInt(String(block).trim(), 10) || NaN;

        if (!Number.isInteger(day) || day < 1 || day > 7) {
          errors.push(
            `Row ${idx + 1}: day_of_week must be an integer between 1 and 7`
          );
          return;
        }

        if (!Number.isInteger(block) || block < 1) {
          errors.push(
            `Row ${idx + 1}: block_number must be a positive integer`
          );
          return;
        }

        const key = `${day}-${block}`;
        if (seen.has(key)) return;
        seen.add(key);

        cleanedBlocks.push({ day_of_week: day, block_number: block });
      });

      if (errors.length > 0) {
        return res.status(400).json({
          error: "Invalid timetable_blocks payload",
          details: errors,
        });
      }
    }

    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenant_id,
    ]);
    await db.query("BEGIN");

    const teacherRes = await db.query(
      `
        SELECT user_id, role, full_name, email
        FROM users
        WHERE user_id = $1
          AND tenant_id = $2
      `,
      [teacher_user_id, tenant_id]
    );

    if (teacherRes.rowCount === 0) {
      await db.query("ROLLBACK");
      return res
        .status(400)
        .json({ error: "Invalid teacher_user_id for this tenant" });
    }

    const teacherRow = teacherRes.rows[0];
    const role = (teacherRow.role || "").toUpperCase();
    if (role !== "TEACHER") {
      await db.query("ROLLBACK");
      return res.status(400).json({
        error: "Assigned teacher_user_id must belong to a TEACHER user",
      });
    }

    const exists = await db.query(
      `
        SELECT 1
        FROM sections
        WHERE tenant_id = $1
          AND code = $2
      `,
      [tenant_id, code]
    );

    if (exists.rowCount > 0) {
      await db.query("ROLLBACK");
      return res.status(409).json({
        error: "A section with that code already exists for this tenant",
      });
    }

    // Ensure class_id
    if (!class_id) {
      if (subject_id) {
        const subjRes = await db.query(
          `
            SELECT subject_id, code, name
            FROM subjects
            WHERE subject_id = $1
          `,
          [subject_id]
        );

        if (subjRes.rowCount === 0) {
          await db.query("ROLLBACK");
          return res.status(400).json({ error: "Invalid subject_id" });
        }

        const subj = subjRes.rows[0];
        const className = `${year_level} - ${subj.code}`;

        const existingClass = await db.query(
          `
            SELECT class_id
            FROM classes
            WHERE tenant_id = $1
              AND year_level = $2
              AND subject_id = $3
            LIMIT 1
          `,
          [tenant_id, year_level, subject_id]
        );

        if (existingClass.rowCount > 0) {
          class_id = existingClass.rows[0].class_id;
        } else {
          const inserted = await db.query(
            `
              INSERT INTO classes (tenant_id, name, year_level, subject_id)
              VALUES ($1, $2, $3, $4)
              RETURNING class_id
            `,
            [tenant_id, className, year_level, subject_id]
          );
          class_id = inserted.rows[0].class_id;
        }
      } else {
        const className = `${year_level} Homeroom`;

        const existingClass = await db.query(
          `
            SELECT class_id
            FROM classes
            WHERE tenant_id = $1
              AND year_level = $2
              AND subject_id IS NULL
            LIMIT 1
          `,
          [tenant_id, year_level]
        );

        if (existingClass.rowCount > 0) {
          class_id = existingClass.rows[0].class_id;
        } else {
          const inserted = await db.query(
            `
              INSERT INTO classes (tenant_id, name, year_level, subject_id)
              VALUES ($1, $2, $3, NULL)
              RETURNING class_id
            `,
            [tenant_id, className, year_level]
          );
          class_id = inserted.rows[0].class_id;
        }
      }
    } else {
      const classRes = await db.query(
        `
          SELECT class_id, tenant_id, name, year_level
          FROM classes
          WHERE class_id = $1
            AND tenant_id = $2
        `,
        [class_id, tenant_id]
      );

      if (classRes.rowCount === 0) {
        await db.query("ROLLBACK");
        return res
          .status(400)
          .json({ error: "Invalid class_id for this tenant" });
      }
    }

    const sectionInsert = await db.query(
      `
        INSERT INTO sections (tenant_id, class_id, teacher_user_id, code)
        VALUES ($1, $2, $3, $4)
        RETURNING section_id, tenant_id, class_id, teacher_user_id, code
      `,
      [tenant_id, class_id, teacher_user_id, code]
    );

    const section = sectionInsert.rows[0];

    if (cleanedBlocks.length > 0) {
      const values = [];
      const params = [];
      let idx = 1;

      cleanedBlocks.forEach((b) => {
        values.push(`($${idx++}, $${idx++}, $${idx++}, $${idx++})`);
        params.push(
          tenant_id,
          section.section_id,
          b.day_of_week,
          b.block_number
        );
      });

      const sql = `
        INSERT INTO section_timetables (
          tenant_id,
          section_id,
          day_of_week,
          block_number
        )
        VALUES ${values.join(", ")}
        ON CONFLICT (tenant_id, section_id, day_of_week, block_number)
        DO NOTHING
      `;

      await db.query(sql, params);
    }

    await db.query("COMMIT");

    return res.status(201).json({
      ...section,
      timetable_blocks: cleanedBlocks,
    });
  } catch (err) {
    try {
      await db.query("ROLLBACK");
    } catch (_) {}
    console.error(
      "❌ Error creating section (with timetable, schooladmin):",
      err.code,
      err.message,
      err.detail
    );
    return res.status(500).json({
      error: err.message || "Failed to create section",
    });
  }
});

/**
 * GET /schooladmin/sections/:sectionId/timetable
 */
router.get(
  "/sections/:sectionId/timetable",
  requireSchoolAdmin,
  async (req, res) => {
    try {
      const db = req.db;
      const tenant_id = getTenantId(req);
      const { sectionId } = req.params;

      await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
        tenant_id,
      ]);

      const secCheck = await db.query(
        `
        SELECT section_id
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
      `,
        [sectionId, tenant_id]
      );

      if (secCheck.rowCount === 0) {
        return res
          .status(404)
          .json({ error: "Section not found for this tenant" });
      }

      const ttRes = await db.query(
        `
        SELECT day_of_week, block_number
        FROM section_timetables
        WHERE tenant_id = $1
          AND section_id = $2
        ORDER BY day_of_week, block_number
      `,
        [tenant_id, sectionId]
      );

      const blocksByDay = {};
      for (const row of ttRes.rows) {
        const dayKey = String(row.day_of_week);
        if (!blocksByDay[dayKey]) blocksByDay[dayKey] = [];
        blocksByDay[dayKey].push(row.block_number);
      }

      return res.json({
        tenant_id,
        section_id: sectionId,
        blocksByDay,
      });
    } catch (err) {
      console.error("❌ Error fetching section timetable (schooladmin):", err);
      return res
        .status(500)
        .json({ error: "Database error fetching section timetable" });
    }
  }
);

/**
 * PUT /schooladmin/sections/:sectionId/timetable
 * body: { blocksByDay: { "1": [1,2,3], "2": [1,4], ... } }
 */
router.put(
  "/sections/:sectionId/timetable",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId } = req.params;
    let { blocksByDay } = req.body || {};

    if (!blocksByDay || typeof blocksByDay !== "object") {
      return res
        .status(400)
        .json({ error: "blocksByDay object is required in request body" });
    }

    try {
      await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
        tenant_id,
      ]);
      await db.query("BEGIN");

      const secCheck = await db.query(
        `
        SELECT section_id
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
      `,
        [sectionId, tenant_id]
      );

      if (secCheck.rowCount === 0) {
        await db.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: "Section not found for this tenant" });
      }

      await db.query(
        `
        DELETE FROM section_timetables
        WHERE tenant_id = $1
          AND section_id = $2
      `,
        [tenant_id, sectionId]
      );

      const values = [];
      const params = [];
      let idx = 1;

      for (const [dayKey, blocks] of Object.entries(blocksByDay)) {
        const day = parseInt(dayKey, 10);

        if (!Number.isInteger(day) || day < 1 || day > 7) {
          console.warn(
            `Skipping invalid day_of_week '${dayKey}' in timetable payload`
          );
          continue;
        }

        if (!Array.isArray(blocks)) continue;

        for (const rawBlock of blocks) {
          const blockNumber = parseInt(String(rawBlock), 10);

          if (!Number.isInteger(blockNumber) || blockNumber < 1) {
            console.warn(
              `Skipping invalid block_number '${rawBlock}' for day ${day}`
            );
            continue;
          }

          values.push(`($${idx++}, $${idx++}, $${idx++}, $${idx++})`);
          params.push(tenant_id, sectionId, day, blockNumber);
        }
      }

      if (values.length > 0) {
        await db.query(
          `
          INSERT INTO section_timetables (
            tenant_id,
            section_id,
            day_of_week,
            block_number
          )
          VALUES ${values.join(", ")}
          ON CONFLICT (tenant_id, section_id, day_of_week, block_number)
          DO NOTHING
        `,
          params
        );
      }

      await db.query("COMMIT");

      return res.json({
        success: true,
        tenant_id,
        section_id: sectionId,
      });
    } catch (err) {
      try {
        await db.query("ROLLBACK");
      } catch (_) {}
      console.error("❌ Error saving section timetable (schooladmin):", err);
      return res
        .status(500)
        .json({ error: "Failed to save section timetable" });
    }
  }
);

/**
 * GET /schooladmin/period-templates?academic_year=...
 */
router.get("/period-templates", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { academic_year } = req.query;

    if (!academic_year || String(academic_year).trim() === "") {
      return res.status(400).json({
        error: "academic_year is required (e.g. 2024/2025)",
      });
    }

    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenant_id,
    ]);

    const result = await db.query(
      `
        SELECT
          period_template_id,
          tenant_id,
          academic_year,
          name,
          display_order,
          start_time::text AS start_time,
          end_time::text   AS end_time,
          is_break,
          created_at,
          updated_at
        FROM school_period_templates
        WHERE tenant_id = $1
          AND academic_year = $2
        ORDER BY display_order, start_time
      `,
      [tenant_id, academic_year]
    );

    return res.json({
      tenant_id,
      academic_year,
      templates: result.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching period templates (schooladmin):", err);
    return res
      .status(500)
      .json({ error: "Database error fetching period templates" });
  }
});

/**
 * PUT /schooladmin/period-templates
 */
router.put("/period-templates", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);
  let { academic_year, templates } = req.body || {};

  try {
    academic_year = String(academic_year || "").trim();
    if (!academic_year) {
      return res.status(400).json({
        error: "academic_year is required (e.g. 2024/2025)",
      });
    }

    if (!Array.isArray(templates)) {
      return res.status(400).json({ error: "templates must be an array" });
    }

    const cleaned = [];
    const seenOrders = new Set();
    const errors = [];

    templates.forEach((raw, idx) => {
      if (!raw) return;

      let { name, display_order, start_time, end_time, is_break } = raw;

      name = String(name || "").trim();
      const order =
        typeof display_order === "number"
          ? display_order
          : parseInt(String(display_order || "").trim(), 10);

      const start = String(start_time || "").trim();
      const end = String(end_time || "").trim();
      const breakFlag = Boolean(is_break);

      if (!name)
        errors.push(`Row ${idx + 1}: name is required (e.g. "Block 1")`);

      if (!Number.isInteger(order) || order < 1) {
        errors.push(`Row ${idx + 1}: display_order must be a positive integer`);
      } else if (seenOrders.has(order)) {
        errors.push(
          `Row ${
            idx + 1
          }: duplicate display_order ${order} in templates payload`
        );
      } else {
        seenOrders.add(order);
      }

      if (!start)
        errors.push(`Row ${idx + 1}: start_time is required (e.g. "08:00")`);
      if (!end)
        errors.push(`Row ${idx + 1}: end_time is required (e.g. "08:45")`);

      cleaned.push({
        name,
        display_order: order,
        start_time: start,
        end_time: end,
        is_break: breakFlag,
      });
    });

    if (errors.length > 0) {
      return res.status(400).json({
        error: "Invalid templates payload",
        details: errors,
      });
    }

    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenant_id,
    ]);
    await db.query("BEGIN");

    await db.query(
      `
        DELETE FROM school_period_templates
        WHERE tenant_id = $1
          AND academic_year = $2
      `,
      [tenant_id, academic_year]
    );

    if (cleaned.length > 0) {
      const values = [];
      const params = [];
      let idx = 1;

      cleaned.forEach((tpl) => {
        values.push(
          `($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++})`
        );
        params.push(
          tenant_id,
          academic_year,
          tpl.name,
          tpl.display_order,
          tpl.start_time,
          tpl.end_time,
          tpl.is_break
        );
      });

      await db.query(
        `
          INSERT INTO school_period_templates (
            tenant_id,
            academic_year,
            name,
            display_order,
            start_time,
            end_time,
            is_break
          )
          VALUES ${values.join(", ")}
        `,
        params
      );
    }

    const result = await db.query(
      `
        SELECT
          period_template_id,
          tenant_id,
          academic_year,
          name,
          display_order,
          start_time::text AS start_time,
          end_time::text   AS end_time,
          is_break,
          created_at,
          updated_at
        FROM school_period_templates
        WHERE tenant_id = $1
          AND academic_year = $2
        ORDER BY display_order, start_time
      `,
      [tenant_id, academic_year]
    );

    await db.query("COMMIT");

    return res.json({
      tenant_id,
      academic_year,
      templates: result.rows,
    });
  } catch (err) {
    try {
      await db.query("ROLLBACK");
    } catch (_) {}
    console.error(
      "❌ Error saving period templates (schooladmin):",
      err.code,
      err.message,
      err.detail
    );

    if (err.code === "23505") {
      return res.status(409).json({
        error:
          "Duplicate period display_order or name for this tenant and academic year",
      });
    }

    return res.status(500).json({ error: "Failed to save period templates" });
  }
});

/**
 * GET /schooladmin/teachers/:userId/timetable
 */
router.get(
  "/teachers/:userId/timetable",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { userId } = req.params;

    try {
      await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
        tenant_id,
      ]);

      const sql = `
      SELECT
        u.user_id              AS teacher_user_id,
        u.full_name            AS teacher_name,
        u.email                AS teacher_email,
        st.day_of_week,
        CASE st.day_of_week
          WHEN 1 THEN 'Monday'
          WHEN 2 THEN 'Tuesday'
          WHEN 3 THEN 'Wednesday'
          WHEN 4 THEN 'Thursday'
          WHEN 5 THEN 'Friday'
          WHEN 6 THEN 'Saturday'
          WHEN 7 THEN 'Sunday'
        END                    AS day_name,
        st.block_number,
        sec.section_id,
        sec.code               AS section_code,
        c.class_id,
        c.name                 AS class_name,
        c.year_level,
        subj.subject_id,
        subj.code              AS subject_code,
        subj.name              AS subject_name
      FROM users u
      JOIN sections sec
        ON sec.teacher_user_id = u.user_id
       AND sec.tenant_id       = u.tenant_id
      JOIN classes c
        ON c.class_id = sec.class_id
      LEFT JOIN subjects subj
        ON subj.subject_id = c.subject_id
      JOIN section_timetables st
        ON st.section_id  = sec.section_id
       AND st.tenant_id   = sec.tenant_id
      WHERE u.tenant_id = $1
        AND u.user_id   = $2
      ORDER BY
        st.day_of_week,
        st.block_number,
        c.year_level,
        sec.code
    `;

      const result = await db.query(sql, [tenant_id, userId]);

      return res.json({
        teacher: result.rows[0]
          ? {
              user_id: result.rows[0].teacher_user_id,
              full_name: result.rows[0].teacher_name,
              email: result.rows[0].teacher_email,
            }
          : null,
        items: result.rows,
      });
    } catch (err) {
      console.error("❌ Error fetching teacher timetable (schooladmin):", err);
      return res
        .status(500)
        .json({ error: "Failed to load teacher timetable" });
    }
  }
);

/**
 * GET /schooladmin/students/:studentId/timetable
 */
router.get(
  "/students/:studentId/timetable",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { studentId } = req.params;

    try {
      await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
        tenant_id,
      ]);

      const studentResult = await db.query(
        `
        SELECT
          s.student_id,
          s.user_id,
          s.student_no,
          s.year_level,
          u.full_name,
          u.email
        FROM students s
        JOIN users u
          ON u.user_id   = s.user_id
         AND u.tenant_id = s.tenant_id
        WHERE s.tenant_id = $1
          AND s.student_id = $2
      `,
        [tenant_id, studentId]
      );

      if (studentResult.rowCount === 0) {
        return res.status(404).json({ error: "Student not found" });
      }

      const student = studentResult.rows[0];

      const timetableResult = await db.query(
        `
        SELECT
          st.day_of_week,
          CASE st.day_of_week
            WHEN 1 THEN 'Monday'
            WHEN 2 THEN 'Tuesday'
            WHEN 3 THEN 'Wednesday'
            WHEN 4 THEN 'Thursday'
            WHEN 5 THEN 'Friday'
            WHEN 6 THEN 'Saturday'
            WHEN 7 THEN 'Sunday'
          END AS day_name,
          st.block_number,
          sec.section_id,
          sec.code         AS section_code,
          c.class_id,
          c.name           AS class_name,
          c.year_level,
          subj.subject_id,
          subj.code        AS subject_code,
          subj.name        AS subject_name
        FROM students s
        JOIN enrollments e
          ON e.student_id = s.student_id
         AND e.tenant_id  = s.tenant_id
         AND e.status     = 'ACTIVE'
        JOIN sections sec
          ON sec.section_id = e.section_id
         AND sec.tenant_id  = e.tenant_id
        JOIN classes c
          ON c.class_id = sec.class_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
        JOIN section_timetables st
          ON st.section_id  = sec.section_id
         AND st.tenant_id   = sec.tenant_id
        WHERE s.tenant_id  = $1
          AND s.student_id = $2
        ORDER BY
          st.day_of_week,
          st.block_number,
          c.year_level,
          sec.code
      `,
        [tenant_id, studentId]
      );

      return res.json({
        student,
        items: timetableResult.rows,
      });
    } catch (err) {
      console.error(
        "GET /schooladmin/students/:studentId/timetable error:",
        err
      );
      return res
        .status(500)
        .json({ error: "Failed to load student timetable" });
    }
  }
);

/* =========================================================================
 * Attendance aggregation helpers (unchanged)
 * ========================================================================= */

const ATTENDANCE_STATUS_PRIORITY = {
  ABSENT: 1,
  LATE: 2,
  EXCUSED: 3,
  PRESENT: 4,
};

function aggregateAttendanceByDay(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const map = new Map();

  for (const row of rows) {
    if (!row) continue;

    const rawDate = row.date;
    if (!rawDate) continue;

    const isoDate =
      rawDate instanceof Date
        ? rawDate.toISOString().slice(0, 10)
        : String(rawDate).slice(0, 10);

    const studentId = row.student_id || row.studentid || null;
    const key = `${studentId || "no-student"}::${isoDate}`;

    const status = (row.status || "").toUpperCase();
    const rank =
      ATTENDANCE_STATUS_PRIORITY[status] != null
        ? ATTENDANCE_STATUS_PRIORITY[status]
        : 0;

    const existing = map.get(key);

    if (!existing || rank > existing._rank) {
      map.set(key, { ...row, date: isoDate, _rank: rank });
    }
  }

  const aggregated = Array.from(map.values()).map(
    ({ _rank, ...clean }) => clean
  );

  aggregated.sort((a, b) => {
    const da = new Date(a.date);
    const db = new Date(b.date);
    return db - da;
  });

  return aggregated;
}

function buildAttendanceStatusSummary(rows) {
  const base = {
    ABSENT: 0,
    LATE: 0,
    EXCUSED: 0,
    PRESENT: 0,
  };

  if (!Array.isArray(rows)) {
    return { ...base, TOTAL: 0 };
  }

  for (const row of rows) {
    if (!row) continue;
    const status = (row.status || "").toUpperCase();
    if (Object.prototype.hasOwnProperty.call(base, status)) {
      base[status]++;
    }
  }

  const TOTAL = base.ABSENT + base.LATE + base.EXCUSED + base.PRESENT;
  return { ...base, TOTAL };
}

/* =========================================================================
 * USER PROFILE + HEALTH + INCIDENTS (your pasted code continues unchanged)
 * =========================================================================
 * NOTE: Everything below already used db.query (no db.connect()) so it’s fine.
 * I did NOT delete functionality — only removed the broken .connect()/release calls.
 */

router.get("/users/:userId/profile", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { userId } = req.params;

  try {
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenantId,
    ]);

    const userRes = await db.query(
      `
      SELECT
        user_id,
        tenant_id,
        full_name,
        first_name,
        last_name,
        email,
        role,
        is_active,
        created_at,
        avatar_url
      FROM users
      WHERE user_id = $1
        AND tenant_id = $2
      `,
      [userId, tenantId]
    );

    if (userRes.rowCount === 0) {
      return res.status(404).json({ error: "User not found for this school" });
    }

    const user = userRes.rows[0];
    const roleUpper = (user.role || "").toUpperCase();

    let profile = {
      user,
      role: roleUpper,
      student: null,
      guardians: [],
      enrollments: [],
      attendance: [],
      attendance_summary: null,
      grades: [],
      health_profile: null,
      health_incidents: [],
      incident_reports: [],
      guardian: null,
      students: [],
      sections: [],
      stats: { total_sections: 0, total_students: 0 },
    };

    if (roleUpper === "STUDENT") {
      const studentRes = await db.query(
        `
        SELECT
          s.student_id,
          s.tenant_id,
          s.user_id,
          s.student_no,
          s.year_level,
          s.active
        FROM students s
        WHERE s.tenant_id = $1
          AND s.user_id   = $2
        `,
        [tenantId, userId]
      );

      if (studentRes.rowCount === 0) {
        return res.json({
          ...profile,
          student: null,
          guardians: [],
          enrollments: [],
          attendance: [],
          attendance_summary: buildAttendanceStatusSummary([]),
          grades: [],
          health_profile: null,
          health_incidents: [],
          incident_reports: [],
        });
      }

      const student = studentRes.rows[0];
      const studentId = student.student_id;

      const guardiansPromise = db.query(
        `
        SELECT
          g.guardian_id,
          g.phone,
          g.address,
          gu.user_id,
          gu.full_name,
          gu.email,
          gu.avatar_url
        FROM student_guardians sg
        JOIN guardians g
          ON g.guardian_id = sg.guardian_id
         AND g.tenant_id   = sg.tenant_id
        JOIN users gu
          ON gu.user_id    = g.user_id
         AND gu.tenant_id  = g.tenant_id
        WHERE sg.tenant_id = $1
          AND sg.student_id = $2
        ORDER BY gu.full_name
        `,
        [tenantId, studentId]
      );

      const enrollmentsPromise = db.query(
        `
        SELECT
          e.enrollment_id,
          e.section_id,
          e.status,
          sec.code        AS section_code,
          c.name          AS class_name,
          c.year_level    AS year_level,
          subj.name       AS subject_name,
          subj.code       AS subject_code,
          tu.full_name    AS teacher_name,
          tu.email        AS teacher_email
        FROM enrollments e
        JOIN sections sec
          ON sec.section_id = e.section_id
         AND sec.tenant_id  = e.tenant_id
        JOIN classes c
          ON c.class_id     = sec.class_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
        LEFT JOIN users tu
          ON tu.user_id     = sec.teacher_user_id
         AND tu.tenant_id   = sec.tenant_id
        WHERE e.tenant_id = $1
          AND e.student_id = $2
          AND e.status     = 'ACTIVE'
        ORDER BY c.year_level, sec.code
        `,
        [tenantId, studentId]
      );

      const attendancePromise = db.query(
        `
        SELECT
          a.att_id,
          a.student_id,
          a.date,
          a.status,
          a.remark,
          a.section_id,
          sec.code        AS section_code,
          c.class_id,
          c.name          AS class_name
        FROM attendance a
        JOIN sections sec
          ON sec.section_id = a.section_id
         AND sec.tenant_id  = a.tenant_id
        JOIN classes c
          ON c.class_id     = sec.class_id
        WHERE a.tenant_id = $1
          AND a.student_id = $2
        ORDER BY a.date DESC
        LIMIT 300
        `,
        [tenantId, studentId]
      );

      const gradesPromise = db.query(
        `
        SELECT
          g.grade_id,
          g.score_raw,
          g.score_scaled,
          g.graded_at,
          g.feedback,
          t.task_id,
          t.title       AS task_title,
          t.type        AS task_type,
          t.weight,
          t.due_at,
          sec.section_id,
          sec.code      AS section_code,
          c.class_id,
          c.name        AS class_name,
          subj.subject_id,
          subj.name     AS subject_name,
          subj.code     AS subject_code,
          teacher.user_id   AS teacher_user_id,
          teacher.full_name AS teacher_name,
          teacher.email     AS teacher_email
        FROM grades g
        JOIN tasks t
          ON t.task_id   = g.task_id
         AND t.tenant_id = g.tenant_id
        JOIN sections sec
          ON sec.section_id = t.section_id
         AND sec.tenant_id  = t.tenant_id
        JOIN classes c
          ON c.class_id     = sec.class_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
        LEFT JOIN users teacher
          ON teacher.user_id   = sec.teacher_user_id
         AND teacher.tenant_id = sec.tenant_id
        WHERE g.tenant_id = $1
          AND g.student_id = $2
        ORDER BY g.graded_at DESC NULLS LAST
        LIMIT 100
        `,
        [tenantId, studentId]
      );

      const healthProfilePromise = db.query(
        `
        SELECT
          health_id,
          tenant_id,
          student_id,
          medical_conditions,
          medications,
          allergies,
          blood_group,
          genotype,
          notes,
          created_at,
          updated_at
        FROM student_health_profiles
        WHERE tenant_id  = $1
          AND student_id = $2
        ORDER BY updated_at DESC, created_at DESC
        LIMIT 1
        `,
        [tenantId, studentId]
      );

      const incidentsPromise = db.query(
        `
        SELECT
          sir.incident_id,
          sir.tenant_id,
          sir.student_id,
          sir.title,
          sir.location,
          sir.severity,
          sir.incident_type,
          sir.incident_date,
          sir.description,
          sir.actions_taken,
          sir.follow_up,
          sir.created_at,
          u.user_id      AS recorded_by_user_id,
          u.full_name    AS recorded_by_name,
          u.email        AS recorded_by_email
        FROM student_incident_reports sir
        LEFT JOIN users u
          ON u.user_id   = sir.recorded_by_user_id
         AND u.tenant_id = sir.tenant_id
        WHERE sir.tenant_id  = $1
          AND sir.student_id = $2
        ORDER BY sir.incident_date DESC, sir.created_at DESC
        LIMIT 100
        `,
        [tenantId, studentId]
      );

      const [
        guardiansRes,
        enrollmentsRes,
        attendanceRes,
        gradesRes,
        healthProfileRes,
        incidentsRes,
      ] = await Promise.all([
        guardiansPromise,
        enrollmentsPromise,
        attendancePromise,
        gradesPromise,
        healthProfilePromise,
        incidentsPromise,
      ]);

      const attendanceRaw = attendanceRes.rows || [];
      const attendanceDaily = aggregateAttendanceByDay(attendanceRaw);
      const attendanceSummary = buildAttendanceStatusSummary(attendanceDaily);

      profile = {
        ...profile,
        student,
        guardians: guardiansRes.rows,
        enrollments: enrollmentsRes.rows,
        attendance: attendanceDaily,
        attendance_summary: attendanceSummary,
        grades: gradesRes.rows,
        health_profile: healthProfileRes.rows[0] || null,
        health_incidents: [],
        incident_reports: incidentsRes.rows,
      };

      return res.json(profile);
    }

    if (roleUpper === "GUARDIAN") {
      const guardianRes = await db.query(
        `
        SELECT
          g.guardian_id,
          g.tenant_id,
          g.user_id,
          g.phone,
          g.address,
          g.created_at,
          g.updated_at
        FROM guardians g
        WHERE g.tenant_id = $1
          AND g.user_id   = $2
        `,
        [tenantId, userId]
      );

      if (guardianRes.rowCount === 0) {
        profile.guardian = null;
        return res.json(profile);
      }

      const guardian = guardianRes.rows[0];

      const studentsRes = await db.query(
        `
        SELECT
          s.student_id,
          s.student_no,
          s.year_level,
          s.active,
          su.user_id,
          su.full_name,
          su.email,
          su.avatar_url
        FROM student_guardians sg
        JOIN students s
          ON s.student_id = sg.student_id
         AND s.tenant_id  = sg.tenant_id
        JOIN users su
          ON su.user_id   = s.user_id
         AND su.tenant_id = s.tenant_id
        WHERE sg.tenant_id  = $1
          AND sg.guardian_id = $2
        ORDER BY su.full_name
        `,
        [tenantId, guardian.guardian_id]
      );

      const students = studentsRes.rows;

      let enrollments = [];
      let attendanceAll = [];
      let gradesAll = [];
      let incidentsAll = [];

      if (students.length > 0) {
        const [enrollmentsRes, attendanceRes, gradesRes, incidentsRes] =
          await Promise.all([
            db.query(
              `
              SELECT
                e.enrollment_id,
                e.section_id,
                e.status,
                s.student_id,
                s.student_no,
                s.year_level,
                su.full_name       AS student_full_name,
                sec.code           AS section_code,
                c.name             AS class_name,
                c.year_level       AS class_year_level,
                subj.name          AS subject_name,
                subj.code          AS subject_code,
                tu.full_name       AS teacher_name,
                tu.email           AS teacher_email
              FROM student_guardians sg
              JOIN students s
                ON s.student_id = sg.student_id
               AND s.tenant_id  = sg.tenant_id
              JOIN users su
                ON su.user_id   = s.user_id
               AND su.tenant_id = s.tenant_id
              JOIN enrollments e
                ON e.student_id = s.student_id
               AND e.tenant_id  = s.tenant_id
               AND e.status     = 'ACTIVE'
              JOIN sections sec
                ON sec.section_id = e.section_id
               AND sec.tenant_id  = e.tenant_id
              JOIN classes c
                ON c.class_id     = sec.class_id
              LEFT JOIN subjects subj
                ON subj.subject_id = c.subject_id
              LEFT JOIN users tu
                ON tu.user_id     = sec.teacher_user_id
               AND tu.tenant_id   = sec.tenant_id
              WHERE sg.tenant_id   = $1
                AND sg.guardian_id = $2
              ORDER BY su.full_name, c.year_level, sec.code
              `,
              [tenantId, guardian.guardian_id]
            ),
            db.query(
              `
              SELECT
                a.att_id,
                a.date,
                a.status,
                a.remark,
                a.section_id,
                sec.code        AS section_code,
                c.class_id,
                c.name          AS class_name,
                s.student_id,
                s.student_no,
                s.year_level,
                su.full_name    AS student_full_name,
                su.email        AS student_email
              FROM student_guardians sg
              JOIN students s
                ON s.student_id = sg.student_id
               AND s.tenant_id  = sg.tenant_id
              JOIN users su
                ON su.user_id   = s.user_id
               AND su.tenant_id = s.tenant_id
              JOIN attendance a
                ON a.student_id = s.student_id
               AND a.tenant_id  = s.tenant_id
              JOIN sections sec
                ON sec.section_id = a.section_id
               AND sec.tenant_id  = a.tenant_id
              JOIN classes c
                ON c.class_id     = sec.class_id
              WHERE sg.tenant_id   = $1
                AND sg.guardian_id = $2
              ORDER BY a.date DESC
              LIMIT 400
              `,
              [tenantId, guardian.guardian_id]
            ),
            db.query(
              `
              SELECT
                g.grade_id,
                g.score_raw,
                g.score_scaled,
                g.graded_at,
                g.feedback,
                t.task_id,
                t.title       AS task_title,
                t.type        AS task_type,
                t.weight,
                t.due_at,
                sec.section_id,
                sec.code      AS section_code,
                c.class_id,
                c.name        AS class_name,
                subj.subject_id,
                subj.name     AS subject_name,
                subj.code     AS subject_code,
                teacher.user_id   AS teacher_user_id,
                teacher.full_name AS teacher_name,
                teacher.email     AS teacher_email,
                s.student_id,
                s.student_no,
                s.year_level,
                su.full_name      AS student_full_name,
                su.email          AS student_email
              FROM student_guardians sg
              JOIN students s
                ON s.student_id = sg.student_id
               AND s.tenant_id  = sg.tenant_id
              JOIN users su
                ON su.user_id   = s.user_id
               AND su.tenant_id = s.tenant_id
              JOIN grades g
                ON g.student_id = s.student_id
               AND g.tenant_id  = s.tenant_id
              JOIN tasks t
                ON t.task_id   = g.task_id
               AND t.tenant_id = g.tenant_id
              JOIN sections sec
                ON sec.section_id = t.section_id
               AND sec.tenant_id  = t.tenant_id
              JOIN classes c
                ON c.class_id     = sec.class_id
              LEFT JOIN subjects subj
                ON subj.subject_id = c.subject_id
              LEFT JOIN users teacher
                ON teacher.user_id   = sec.teacher_user_id
               AND teacher.tenant_id = sec.tenant_id
              WHERE sg.tenant_id   = $1
                AND sg.guardian_id = $2
              ORDER BY g.graded_at DESC NULLS LAST
              LIMIT 200
              `,
              [tenantId, guardian.guardian_id]
            ),
            db.query(
              `
              SELECT
                sir.incident_id,
                sir.tenant_id,
                sir.student_id,
                s.student_no,
                s.year_level,
                su.full_name    AS student_full_name,
                su.email        AS student_email,
                sir.title,
                sir.location,
                sir.severity,
                sir.incident_type,
                sir.incident_date,
                sir.description,
                sir.actions_taken,
                sir.follow_up,
                sir.created_at,
                u.user_id       AS recorded_by_user_id,
                u.full_name     AS recorded_by_name,
                u.email         AS recorded_by_email
              FROM student_guardians sg
              JOIN students s
                ON s.student_id = sg.student_id
               AND s.tenant_id  = sg.tenant_id
              JOIN users su
                ON su.user_id   = s.user_id
               AND su.tenant_id = s.tenant_id
              JOIN student_incident_reports sir
                ON sir.student_id = s.student_id
               AND sir.tenant_id  = s.tenant_id
              LEFT JOIN users u
                ON u.user_id   = sir.recorded_by_user_id
               AND u.tenant_id = sir.tenant_id
              WHERE sg.tenant_id   = $1
                AND sg.guardian_id = $2
              ORDER BY sir.incident_date DESC, sir.created_at DESC
              LIMIT 200
              `,
              [tenantId, guardian.guardian_id]
            ),
          ]);

        enrollments = enrollmentsRes.rows;
        attendanceAll = attendanceRes.rows;
        gradesAll = gradesRes.rows;
        incidentsAll = incidentsRes.rows;
      }

      const attendanceDaily = aggregateAttendanceByDay(attendanceAll || []);
      const attendanceSummary = buildAttendanceStatusSummary(attendanceDaily);

      profile = {
        ...profile,
        guardian,
        students,
        enrollments,
        attendance: attendanceDaily,
        attendance_summary: attendanceSummary,
        grades: gradesAll,
        health_incidents: [],
        incident_reports: incidentsAll,
      };

      return res.json(profile);
    }

    if (roleUpper === "TEACHER") {
      const sectionsRes = await db.query(
        `
        SELECT
          sec.section_id,
          sec.code          AS section_code,
          c.class_id,
          c.name            AS class_name,
          c.year_level,
          subj.subject_id,
          subj.name         AS subject_name,
          subj.code         AS subject_code,
          COALESCE(stu_counts.student_count, 0) AS student_count
        FROM sections sec
        JOIN classes c
          ON c.class_id = sec.class_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
        LEFT JOIN (
          SELECT
            tenant_id,
            section_id,
            COUNT(*) AS student_count
          FROM enrollments
          WHERE tenant_id = $1
            AND status     = 'ACTIVE'
          GROUP BY tenant_id, section_id
        ) stu_counts
          ON stu_counts.tenant_id = sec.tenant_id
         AND stu_counts.section_id = sec.section_id
        WHERE sec.tenant_id      = $1
          AND sec.teacher_user_id = $2
        ORDER BY c.year_level, sec.code
        `,
        [tenantId, userId]
      );

      const sections = sectionsRes.rows;
      const totalSections = sections.length;
      const totalStudents = sections.reduce(
        (sum, s) => sum + (s.student_count || 0),
        0
      );

      profile = {
        ...profile,
        sections,
        stats: {
          total_sections: totalSections,
          total_students: totalStudents,
        },
      };

      return res.json(profile);
    }

    return res.json(profile);
  } catch (err) {
    console.error("❌ Error fetching schooladmin user profile:", err);
    return res.status(500).json({ error: "Failed to load user profile" });
  }
});

/* =========================================================================
 * HEALTH PROFILE & INCIDENTS (tenant-scoped) + DELETE SECTION
 * (These were already using db.query, so kept as-is.)
 * ========================================================================= */

router.get(
  "/students/:studentId/health-profile",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const { studentId } = req.params;

    try {
      const result = await db.query(
        `
        SELECT
          health_id,
          tenant_id,
          student_id,
          medical_conditions,
          medications,
          allergies,
          blood_group,
          genotype,
          notes,
          created_at,
          updated_at
        FROM student_health_profiles
        WHERE tenant_id  = $1
          AND student_id = $2
        ORDER BY updated_at DESC, created_at DESC
        LIMIT 1
        `,
        [tenantId, studentId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ error: "Health profile not found" });
      }

      return res.json({ health_profile: result.rows[0] });
    } catch (err) {
      console.error(
        "❌ GET /schooladmin/students/:studentId/health-profile error:",
        err
      );
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: "Failed to load health profile" });
    }
  }
);

router.put(
  "/students/:studentId/health-profile",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const { studentId } = req.params;

    const {
      blood_group,
      genotype,
      medical_conditions,
      medications,
      allergies,
      notes,
    } = req.body || {};

    try {
      const result = await db.query(
        `
        INSERT INTO student_health_profiles (
          tenant_id,
          student_id,
          blood_group,
          genotype,
          medical_conditions,
          medications,
          allergies,
          notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (tenant_id, student_id)
        DO UPDATE SET
          blood_group         = EXCLUDED.blood_group,
          genotype            = EXCLUDED.genotype,
          medical_conditions  = EXCLUDED.medical_conditions,
          medications         = EXCLUDED.medications,
          allergies           = EXCLUDED.allergies,
          notes               = EXCLUDED.notes,
          updated_at          = NOW()
        RETURNING
          health_id,
          tenant_id,
          student_id,
          medical_conditions,
          medications,
          allergies,
          blood_group,
          genotype,
          notes,
          created_at,
          updated_at
        `,
        [
          tenantId,
          studentId,
          blood_group || null,
          genotype || null,
          medical_conditions || null,
          medications || null,
          allergies || null,
          notes || null,
        ]
      );

      return res.json({ health_profile: result.rows[0] });
    } catch (err) {
      console.error(
        "❌ PUT /schooladmin/students/:studentId/health-profile error:",
        err
      );
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: "Failed to save health profile" });
    }
  }
);

router.delete(
  "/students/:studentId/health-profile",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const { studentId } = req.params;

    try {
      const result = await db.query(
        `
        DELETE FROM student_health_profiles
        WHERE tenant_id  = $1
          AND student_id = $2
        RETURNING health_id
        `,
        [tenantId, studentId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ error: "Health profile not found" });
      }

      return res.status(204).send();
    } catch (err) {
      console.error(
        "❌ DELETE /schooladmin/students/:studentId/health-profile error:",
        err
      );
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: "Failed to delete health profile" });
    }
  }
);

router.get(
  "/students/:studentId/incidents",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const { studentId } = req.params;

    try {
      const result = await db.query(
        `
        SELECT
          sir.incident_id,
          sir.tenant_id,
          sir.student_id,
          sir.title,
          sir.location,
          sir.severity,
          sir.incident_type,
          sir.incident_date,
          sir.description,
          sir.actions_taken,
          sir.follow_up,
          sir.created_at,
          u.user_id      AS recorded_by_user_id,
          u.full_name    AS recorded_by_name,
          u.email        AS recorded_by_email
        FROM student_incident_reports sir
        LEFT JOIN users u
          ON u.user_id   = sir.recorded_by_user_id
         AND u.tenant_id = sir.tenant_id
        WHERE sir.tenant_id  = $1
          AND sir.student_id = $2
        ORDER BY sir.incident_date DESC, sir.created_at DESC
        `,
        [tenantId, studentId]
      );

      return res.json({ incidents: result.rows });
    } catch (err) {
      console.error(
        "❌ GET /schooladmin/students/:studentId/incidents error:",
        err
      );
      const status = err.statusCode || 500;
      return res.status(status).json({ error: "Failed to load incidents" });
    }
  }
);

router.post(
  "/students/:studentId/incidents",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const recordedByUserId = getCurrentUserId(req);
    const { studentId } = req.params;

    const {
      incident_date,
      incident_type,
      severity,
      title,
      description,
      actions_taken,
      follow_up,
      location,
    } = req.body || {};

    if (!incident_date || !incident_type || !title) {
      return res.status(400).json({
        error: "incident_date, incident_type and title are required",
      });
    }

    try {
      const result = await db.query(
        `
        INSERT INTO student_incident_reports (
          tenant_id,
          student_id,
          recorded_by_user_id,
          incident_date,
          incident_type,
          severity,
          title,
          description,
          actions_taken,
          follow_up,
          location
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        RETURNING
          incident_id,
          tenant_id,
          student_id,
          recorded_by_user_id,
          incident_date,
          incident_type,
          severity,
          title,
          description,
          actions_taken,
          follow_up,
          location,
          created_at
        `,
        [
          tenantId,
          studentId,
          recordedByUserId,
          incident_date,
          incident_type,
          severity || null,
          title,
          description || null,
          actions_taken || null,
          follow_up || null,
          location || null,
        ]
      );

      return res.status(201).json({ incident: result.rows[0] });
    } catch (err) {
      console.error(
        "❌ POST /schooladmin/students/:studentId/incidents error:",
        err
      );
      const status = err.statusCode || 500;
      return res.status(status).json({ error: "Failed to create incident" });
    }
  }
);

router.put(
  "/students/:studentId/incidents/:incidentId",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const recordedByUserId = getCurrentUserId(req);
    const { studentId, incidentId } = req.params;

    const {
      incident_date,
      incident_type,
      severity,
      title,
      description,
      actions_taken,
      follow_up,
      location,
    } = req.body || {};

    if (!incident_date || !incident_type || !title) {
      return res.status(400).json({
        error: "incident_date, incident_type and title are required",
      });
    }

    try {
      const result = await db.query(
        `
        UPDATE student_incident_reports
        SET
          incident_date       = $4,
          incident_type       = $5,
          severity            = $6,
          title               = $7,
          description         = $8,
          actions_taken       = $9,
          follow_up           = $10,
          location            = $11,
          recorded_by_user_id = $3
        WHERE tenant_id  = $1
          AND student_id = $2
          AND incident_id = $12
        RETURNING
          incident_id,
          tenant_id,
          student_id,
          recorded_by_user_id,
          incident_date,
          incident_type,
          severity,
          title,
          description,
          actions_taken,
          follow_up,
          location,
          created_at
        `,
        [
          tenantId,
          studentId,
          recordedByUserId,
          incident_date,
          incident_type,
          severity || null,
          title,
          description || null,
          actions_taken || null,
          follow_up || null,
          location || null,
          incidentId,
        ]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ error: "Incident not found" });
      }

      return res.json({ incident: result.rows[0] });
    } catch (err) {
      console.error(
        "❌ PUT /schooladmin/students/:studentId/incidents/:incidentId error:",
        err
      );
      const status = err.statusCode || 500;
      return res.status(status).json({ error: "Failed to update incident" });
    }
  }
);

router.delete(
  "/students/:studentId/incidents/:incidentId",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const { studentId, incidentId } = req.params;

    try {
      const result = await db.query(
        `
        DELETE FROM student_incident_reports
        WHERE tenant_id  = $1
          AND student_id = $2
          AND incident_id = $3
        RETURNING incident_id
        `,
        [tenantId, studentId, incidentId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ error: "Incident not found" });
      }

      return res.status(204).send();
    } catch (err) {
      console.error(
        "❌ DELETE /schooladmin/students/:studentId/incidents/:incidentId error:",
        err
      );
      const status = err.statusCode || 500;
      return res.status(status).json({ error: "Failed to delete incident" });
    }
  }
);

/**
 * DELETE /schooladmin/sections/:sectionId
 */
router.delete("/sections/:sectionId", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenant_id = getTenantId(req);
  const { sectionId } = req.params;

  try {
    const result = await db.query(
      `
        DELETE FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
        RETURNING section_id, code
      `,
      [sectionId, tenant_id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Section not found" });
    }

    return res.json({
      success: true,
      message: `Section ${result.rows[0].code} deleted`,
    });
  } catch (err) {
    console.error("❌ Error deleting section (schooladmin):", err);

    if (err.code === "23503") {
      return res.status(400).json({
        error:
          "Section cannot be deleted because it is referenced by enrollments, attendance, tasks, or units. Remove or reassign those records first.",
        code: "FK_IN_USE",
      });
    }

    return res.status(500).json({ error: "Failed to delete section" });
  }
});

export default router;
