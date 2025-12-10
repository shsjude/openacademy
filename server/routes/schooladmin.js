// routes/schooladmin.js
import express from "express";
import multer from "multer";
import xlsx from "xlsx";
import { requireSchoolAdmin } from "../middleware/authMiddleware.js";
import {
  ensureCognitoUserAndGroup,
  deleteCognitoUser,
} from "../middleware/cognitoHelpers.js";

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
 * GET /schooladmin/users
 * ?role=...&page=1&limit=10&search=ade&year_level=Grade%204
 *
 * Same as /superadmin/users, but tenant_id is always the
 * logged-in school admin's tenant, no override.
 */
router.get("/users", requireSchoolAdmin, async (req, res) => {
  try {
    const db = req.db;
    const tenant_id = getTenantId(req);

    const {
      role,
      page = 1,
      limit = 10,
      search = "",
      year_level, // 🔹 NEW: pick up year_level from query
    } = req.query;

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
      // All roles for this tenant (NO year-level filter here – frontend only sends it for STUDENT)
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
      // 🔹 SPECIAL CASE: STUDENT role – join students table and optionally filter by year_level
      if (yearLevelFilter) {
        // With year-level filter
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
        countParams = [
          tenant_id,
          roleNormalized,
          yearLevelFilter,
          searchQuery,
        ];
      } else {
        // No year-level filter, but still join students so we return year_level to the UI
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
      // Other specific roles (TEACHER, GUARDIAN, ADMIN, SCHOOLADMIN) – unchanged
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
 *
 * Same as /superadmin/users/create, but tenant_id is forced
 * from auth user (no ability to choose another school).
 * Also creates/syncs Cognito user + group.
 */
router.post("/users/create", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const client = await db.connect();

  try {
    const tenant_id = getTenantId(req);
    const {
      role,
      email,
      first_name = "",
      last_name = "",
    } = req.body || {};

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

    const emailLower = email.toLowerCase().trim();
    const full_name = `${first_name} ${last_name}`.trim() || emailLower;

    await client.query("BEGIN");

    // Prevent duplicate email within this tenant
    const dupCheck = await client.query(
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
      await client.query("ROLLBACK");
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
      first_name || null,
      last_name || null,
      full_name || null,
    ];

    const { rows } = await client.query(insertSql, insertParams);
    const user = rows[0];

    const cognitoGroupName = normalizedRole;

    await ensureCognitoUserAndGroup({
      email: emailLower,
      fullName: full_name || emailLower,
      group: cognitoGroupName,
    });

    await client.query("COMMIT");

    return res.json({
      message: "User created successfully",
      user,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error creating schooladmin user:", err);
    return res.status(500).json({ error: err.message || "Failed to create user" });
  } finally {
    client.release();
  }
});

/**
 * PATCH /schooladmin/users/:userId/active
 * body: { is_active: boolean }
 *
 * Scoped version of /superadmin/users/:userId/active.
 * Only affects users within the schooladmin's tenant.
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

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    // 1) Load the user in THIS tenant
    const userRes = await client.query(
      `
        SELECT user_id, tenant_id, role, is_active
        FROM users
        WHERE user_id = $1
          AND tenant_id = $2
        `,
      [userId, tenantId]
    );

    if (userRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found for this school" });
    }

    const userRow = userRes.rows[0];
    const role = (userRow.role || "").toUpperCase();

    console.log("▶ Current user row (schooladmin scoped):", userRow);

    // 2) Update the users table
    const updateUserRes = await client.query(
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
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found after update" });
    }

    const updatedUser = updateUserRes.rows[0];

    // 3) Student-specific cascade
    if (role === "STUDENT") {
      console.log("▶ User is STUDENT, syncing students.active =", is_active);

      const studentRes = await client.query(
        `
          UPDATE students
          SET active = $1
          WHERE user_id = $2
            AND tenant_id = $3
          RETURNING student_id, tenant_id, active
          `,
        [is_active, userId, tenantId]
      );

      if (studentRes.rowCount === 0) {
        console.warn(
          "⚠ No student row found for this user_id – maybe not linked in students table yet."
        );
      }

      if (is_active === false && studentRes.rowCount > 0) {
        const studentRow = studentRes.rows[0];
        const studentId = studentRow.student_id;

        console.log(
          "▶ Deactivating student; checking guardians for student_id=",
          studentId
        );

        const guardianRes = await client.query(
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

        console.log("▶ Guardians linked to this student:", guardianRes.rows);

        for (const guardian of guardianRes.rows) {
          const guardianId = guardian.guardian_id;
          const guardianUserId = guardian.guardian_user_id;

          const otherActiveRes = await client.query(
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
            console.log(
              "▶ Guardian has NO other active students; deactivating guardian user:",
              guardianUserId
            );

            await client.query(
              `
                UPDATE users
                SET is_active = false
                WHERE user_id = $1
                  AND tenant_id = $2
                `,
              [guardianUserId, tenantId]
            );

            await client.query(
              `
                UPDATE guardians
                SET updated_at = now()
                WHERE guardian_id = $1
                  AND tenant_id = $2
                `,
              [guardianId, tenantId]
            );
          } else {
            console.log(
              "▶ Guardian still has other active students – keeping guardian active:",
              guardianUserId
            );
          }
        }
      }
    }

    await client.query("COMMIT");

    console.log("▶ Final updated user (schooladmin):", updatedUser);
    return res.json(updatedUser);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error updating user active flag (schooladmin):", err);
    return res.status(500).json({ error: "Failed to update user" });
  } finally {
    client.release();
  }
});

/**
 * PATCH /schooladmin/users/:userId
 * body: { email?, first_name?, last_name?, full_name?, avatar_url? }
 *
 * Tenant-scoped version of superadmin user profile update.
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

    let newFirstName =
      first_name !== undefined
        ? String(first_name || "").trim() || null
        : existing.first_name;

    let newLastName =
      last_name !== undefined
        ? String(last_name || "").trim() || null
        : existing.last_name;

    let newAvatarUrl =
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
      return res.status(404).json({ error: "User not found after update" });
    }

    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error("❌ Error updating user profile (schooladmin):", err);
    return res.status(500).json({ error: "Failed to update user" });
  }
});

/**
 * DELETE /schooladmin/users/:userId
 *
 * Hard-delete a user in this tenant and delete Cognito user.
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
          cogErr.name,
          cogErr.message
        );
      }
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

/**
 * PATCH /schooladmin/students/:studentId
 *
 * Same as superadmin, but scoped to this tenant.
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

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const existingRes = await client.query(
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
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Student not found for this school" });
    }

    const existing = existingRes.rows[0];

    let newYearLevel =
      year_level !== undefined
        ? String(year_level || "").trim() || null
        : existing.year_level;

    let newStudentNo =
      student_no !== undefined
        ? String(student_no || "").trim() || null
        : existing.student_no;

    let newEmail = existing.email;
    if (email !== undefined && email !== null) {
      const trimmed = String(email).trim().toLowerCase();
      if (!trimmed) {
        await client.query("ROLLBACK");
        return res
          .status(400)
          .json({ error: "Email cannot be empty when provided" });
      }
      newEmail = trimmed;
    }

    if (newEmail !== existing.email) {
      const dupCheck = await client.query(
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
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "Email already exists for this school",
        });
      }
    }

    let newFirstName =
      first_name !== undefined
        ? String(first_name || "").trim() || null
        : existing.first_name;

    let newLastName =
      last_name !== undefined
        ? String(last_name || "").trim() || null
        : existing.last_name;

    let newAvatarUrl =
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

    const studentUpdate = await client.query(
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

    const userUpdate = await client.query(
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

    await client.query("COMMIT");

    return res.json({
      student: studentUpdate.rows[0],
      user: userUpdate.rows[0],
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error updating student (schooladmin):", err);
    return res.status(500).json({ error: "Failed to update student" });
  } finally {
    client.release();
  }
});

/**
 * PATCH /schooladmin/guardians/:guardianId
 *
 * Same as superadmin guardian update but tenant-scoped.
 */
router.patch(
  "/guardians/:guardianId",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const { guardianId } = req.params;
    let {
      phone,
      address,
      email,
      first_name,
      last_name,
      full_name,
      avatar_url,
    } = req.body || {};

    const client = await db.connect();

    try {
      await client.query("BEGIN");

      const existingRes = await client.query(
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
        await client.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: "Guardian not found for this school" });
      }

      const existing = existingRes.rows[0];

      let newPhone =
        phone !== undefined
          ? String(phone || "").trim() || null
          : existing.phone;

      let newAddress =
        address !== undefined
          ? String(address || "").trim() || null
          : existing.address;

      let newEmail = existing.email;
      if (email !== undefined && email !== null) {
        const trimmed = String(email).trim().toLowerCase();
        if (!trimmed) {
          await client.query("ROLLBACK");
          return res
            .status(400)
            .json({ error: "Email cannot be empty when provided" });
        }
        newEmail = trimmed;
      }

      if (newEmail !== existing.email) {
        const dupCheck = await client.query(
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
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Email already exists for this school",
          });
        }
      }

      let newFirstName =
        first_name !== undefined
          ? String(first_name || "").trim() || null
          : existing.first_name;

      let newLastName =
        last_name !== undefined
          ? String(last_name || "").trim() || null
          : existing.last_name;

      let newAvatarUrl =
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

      const guardianUpdate = await client.query(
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

      const userUpdate = await client.query(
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

      await client.query("COMMIT");

      return res.json({
        guardian: guardianUpdate.rows[0],
        user: userUpdate.rows[0],
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("❌ Error updating guardian (schooladmin):", err);
      return res.status(500).json({ error: "Failed to update guardian" });
    } finally {
      client.release();
    }
  }
);

/**
 * POST /schooladmin/students-guardians/create
 *
 * Same payload as /superadmin/students-guardians/create but
 * tenant_id is forced from auth user.
 *
 * body: {
 *   student: { email, first_name, last_name, student_no, year_level },
 *   guardian: { email, first_name, last_name, phone, address }
 * }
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

      const client = await db.connect();
      try {
        await client.query("BEGIN");

        const studentEmail = String(student.email).trim().toLowerCase();
        const sFirst = (student.first_name || "").trim();
        const sLast = (student.last_name || "").trim();
        const sFull = `${sFirst} ${sLast}`.trim() || studentEmail;
        const sNo = (student.student_no || "").trim() || null;
        const sYear = (student.year_level || "").trim() || null;

        const guardianEmail = String(guardian.email).trim().toLowerCase();
        const gFirst = (guardian.first_name || "").trim();
        const gLast = (guardian.last_name || "").trim();
        const gFull = `${gFirst} ${gLast}`.trim() || guardianEmail;
        const gPhone = (guardian.phone || "").trim() || null;
        const gAddress = (guardian.address || "").trim() || null;

        // STUDENT USER
        let studentUserId;
        const sUserExisting = await client.query(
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
          const sUserIns = await client.query(
            `
            INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
            VALUES ($1, $2, $3, $4, $5, 'STUDENT')
            RETURNING user_id
            `,
            [tenant_id, studentEmail, sFirst || null, sLast || null, sFull]
          );
          studentUserId = sUserIns.rows[0].user_id;
        }

        // STUDENT row
        let studentId;
        const studentExisting = await client.query(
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
          await client.query(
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
          const sIns = await client.query(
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
        const gUserExisting = await client.query(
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
          const gUserIns = await client.query(
            `
            INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
            VALUES ($1, $2, $3, $4, $5, 'GUARDIAN')
            RETURNING user_id
            `,
            [tenant_id, guardianEmail, gFirst || null, gLast || null, gFull]
          );
          guardianUserId = gUserIns.rows[0].user_id;
        }

        // GUARDIAN row
        let guardianId;
        const guardianExisting = await client.query(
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
          await client.query(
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
          const gIns = await client.query(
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
        const linkExisting = await client.query(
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
          await client.query(
            `
            INSERT INTO student_guardians (tenant_id, student_id, guardian_id)
            VALUES ($1, $2, $3)
            `,
            [tenant_id, studentId, guardianId]
          );
        }

        await client.query("COMMIT");

        // Cognito sync (non-blocking)
        try {
          await Promise.all([
            ensureCognitoUserAndGroup({
              email: studentEmail,
              role: "STUDENT",
            }),
            ensureCognitoUserAndGroup({
              email: guardianEmail,
              role: "GUARDIAN",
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
        await client.query("ROLLBACK");
        console.error(
          "❌ /schooladmin/students-guardians/create transaction error:",
          err
        );
        return res
          .status(500)
          .json({ error: "Failed to create student/guardian records" });
      } finally {
        client.release();
      }
    } catch (err) {
      console.error(
        "❌ Error in /schooladmin/students-guardians/create:",
        err
      );
      return res.status(500).json({ error: "Server error" });
    }
  }
);

/**
 * POST /schooladmin/users/upload
 * multipart/form-data:
 *   role: 'TEACHER' | 'STUDENT' | 'GUARDIAN' | 'ADMIN'
 *   file: Excel file
 *
 * Same behavior as /superadmin/users/upload but:
 *  - tenant_id is forced from auth user
 *  - SCHOOLADMIN cannot be bulk uploaded.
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

      if (!role) {
        return res.status(400).json({ error: "role is required" });
      }
      if (!file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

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
        const client = await db.connect();
        let inserted = 0;
        let skippedExisting = 0;
        let skippedMissingEmail = 0;

        try {
          await client.query("BEGIN");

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

            const exists = await client.query(
              "SELECT user_id FROM users WHERE tenant_id = $1 AND email = $2",
              [tenant_id, email]
            );
            if (exists.rowCount > 0) {
              skippedExisting++;

              try {
                await ensureCognitoUserAndGroup({
                  email,
                  role: roleUpper,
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

            await client.query(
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

            try {
              await ensureCognitoUserAndGroup({
                email,
                role: roleUpper,
              });
            } catch (cogErr) {
              console.error(
                "⚠️ Cognito sync error for new bulk user (schooladmin):",
                email,
                cogErr
              );
            }
          }

          await client.query("COMMIT");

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
          await client.query("ROLLBACK");
          console.error(
            "❌ XLSX upload (TEACHER/ADMIN schooladmin) error:",
            err
          );
          return res.status(500).json({ error: "Failed to import users" });
        } finally {
          client.release();
        }
      }

      // STUDENT / GUARDIAN bulk: each row = student + guardian
      if (roleUpper === "STUDENT" || roleUpper === "GUARDIAN") {
        const client = await db.connect();
        let pairsInserted = 0;
        let skippedMissingPair = 0;

        try {
          await client.query("BEGIN");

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
            const sUserExisting = await client.query(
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
              const sUserIns = await client.query(
                `
                INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
                VALUES ($1, $2, $3, $4, $5, 'STUDENT')
                RETURNING user_id
                `,
                [tenant_id, studentEmail, sFirst || null, sLast || null, sFull]
              );
              studentUserId = sUserIns.rows[0].user_id;
            }

            // STUDENT row
            let studentId;
            const studentExisting = await client.query(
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
              await client.query(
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
              const sIns = await client.query(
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
            const gUserExisting = await client.query(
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
              const gUserIns = await client.query(
                `
                INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
                VALUES ($1, $2, $3, $4, $5, 'GUARDIAN')
                RETURNING user_id
                `,
                [tenant_id, guardianEmail, gFirst || null, gLast || null, gFull]
              );
              guardianUserId = gUserIns.rows[0].user_id;
            }

            // GUARDIAN row
            let guardianId;
            const guardianExisting = await client.query(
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
              await client.query(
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
              const gIns = await client.query(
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
            const linkExisting = await client.query(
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
              await client.query(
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
                ensureCognitoUserAndGroup({
                  email: studentEmail,
                  role: "STUDENT",
                }),
                ensureCognitoUserAndGroup({
                  email: guardianEmail,
                  role: "GUARDIAN",
                }),
              ]);
            } catch (cogErr) {
              console.error(
                "⚠️ Cognito sync error for student/guardian bulk row (schooladmin):",
                cogErr
              );
            }
          }

          await client.query("COMMIT");

          return res.json({
            success: true,
            summary: {
              totalRows: rows.length,
              studentGuardianPairsInserted: pairsInserted,
              skippedMissingPair,
            },
          });
        } catch (err) {
          await client.query("ROLLBACK");
          console.error(
            "❌ XLSX upload (STUDENT/GUARDIAN schooladmin) transaction error:",
            err
          );
          return res
            .status(500)
            .json({ error: "Failed to import student/guardian data" });
        } finally {
          client.release();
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
 * ---------------------------------------------------------------------*/

/**
 * GET /schooladmin/sections
 * ?page=1&limit=10&search=...
 *
 * Same as /superadmin/sections, but scoped to auth tenant.
 */
router.get("/sections", requireSchoolAdmin, async (req, res) => {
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
 * ?page=1&limit=10&search=ade
 *
 * Tenant-scoped version of /superadmin/students (for assigning to sections).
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
    return res
      .status(500)
      .json({ error: "Database error fetching students" });
  }
});

/**
 * GET /schooladmin/classes
 *
 * Tenant-scoped version of /superadmin/classes.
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
 *
 * Tenant-scoped version of /superadmin/sections/:sectionId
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
 * ?page=1&limit=10&search=...
 *
 * Tenant-scoped version of /superadmin/sections/:sectionId/students.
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
        db.query(listSql, [
          tenant_id,
          sectionId,
          searchTerm,
          limitNum,
          offset,
        ]),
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
 *
 * Tenant-scoped version of /superadmin/sections/:sectionId/students.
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

    const client = await db.connect();

    try {
      await client.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );

      await client.query("BEGIN");

      const secRes = await client.query(
        `
        SELECT section_id, tenant_id, code
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
        `,
        [sectionId, tenant_id]
      );

      if (secRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: "Section not found for this tenant" });
      }

      const stuRes = await client.query(
        `
        SELECT student_id, tenant_id, active
        FROM students
        WHERE student_id = $1
          AND tenant_id  = $2
        `,
        [student_id, tenant_id]
      );

      if (stuRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res
          .status(400)
          .json({ error: "Invalid student_id for this tenant" });
      }

      const enrRes = await client.query(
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
          await client.query("ROLLBACK");
          return res.status(409).json({
            error: "Student is already actively enrolled in this section",
          });
        }

        const updated = await client.query(
          `
          UPDATE enrollments
          SET status = 'ACTIVE'
          WHERE enrollment_id = $1
          RETURNING enrollment_id, tenant_id, section_id, student_id, status
          `,
          [existing.enrollment_id]
        );

        await client.query("COMMIT");
        return res.json({
          enrollment: updated.rows[0],
          message: "Enrollment reactivated",
        });
      }

      const insert = await client.query(
        `
        INSERT INTO enrollments (tenant_id, section_id, student_id, status)
        VALUES ($1, $2, $3, 'ACTIVE')
        RETURNING enrollment_id, tenant_id, section_id, student_id, status
        `,
        [tenant_id, sectionId, student_id]
      );

      await client.query("COMMIT");
      return res.status(201).json({
        enrollment: insert.rows[0],
        message: "Student enrolled in section",
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(
        "❌ Error enrolling student in section (schooladmin):",
        err
      );

      if (err.code === "23505") {
        return res.status(409).json({
          error: "Student already enrolled in this section",
        });
      }

      return res
        .status(500)
        .json({ error: "Failed to enroll student in section" });
    } finally {
      client.release();
    }
  }
);

/**
 * DELETE /schooladmin/sections/:sectionId/students/:studentId
 *
 * Remove (drop) a student from a section in this tenant.
 * We simply mark the enrollment as INACTIVE so history is preserved.
 */
router.delete(
  "/sections/:sectionId/students/:studentId",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenant_id = getTenantId(req);
    const { sectionId, studentId } = req.params;
    const client = await db.connect();

    try {
      // Ensure RLS / tenant context is set (if you’re using it)
      await client.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );
      await client.query("BEGIN");

      // Check section belongs to this tenant
      const secRes = await client.query(
        `
        SELECT section_id
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
        `,
        [sectionId, tenant_id]
      );

      if (secRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: "Section not found for this tenant" });
      }

      // Check student belongs to this tenant
      const stuRes = await client.query(
        `
        SELECT student_id
        FROM students
        WHERE student_id = $1
          AND tenant_id  = $2
        `,
        [studentId, tenant_id]
      );

      if (stuRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res
          .status(400)
          .json({ error: "Invalid student_id for this tenant" });
      }

      // Soft-drop the enrollment (status != 'ACTIVE' so it disappears everywhere)
      const enrRes = await client.query(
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
        await client.query("ROLLBACK");
        return res.status(404).json({
          error: "Active enrollment not found for this student in this section",
        });
      }

      await client.query("COMMIT");

      return res.json({
        success: true,
        message: "Student removed from section",
        enrollment: enrRes.rows[0],
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(
        "❌ Error removing student from section (schooladmin):",
        err
      );
      return res
        .status(500)
        .json({ error: "Failed to remove student from section" });
    } finally {
      client.release();
    }
  }
);


/**
 * POST /schooladmin/sections
 *
 * Same as /superadmin/sections but tenant_id forced from auth user.
 * body: {
 *   class_id?,
 *   code,
 *   teacher_user_id,
 *   year_level,
 *   subject_id?,
 *   timetable_blocks?: [
 *     { day_of_week: 1-7, block_number: 1-n }, ...
 *   ]
 * }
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

    const client = await db.connect();

    try {
      await client.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );
      await client.query("BEGIN");

      const teacherRes = await client.query(
        `
        SELECT user_id, role, full_name, email
        FROM users
        WHERE user_id = $1
          AND tenant_id = $2
        `,
        [teacher_user_id, tenant_id]
      );
      if (teacherRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res
          .status(400)
          .json({ error: "Invalid teacher_user_id for this tenant" });
      }
      const teacherRow = teacherRes.rows[0];
      const role = (teacherRow.role || "").toUpperCase();
      if (role !== "TEACHER") {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "Assigned teacher_user_id must belong to a TEACHER user",
        });
      }

      const exists = await client.query(
        `
        SELECT 1
        FROM sections
        WHERE tenant_id = $1
          AND code = $2
        `,
        [tenant_id, code]
      );
      if (exists.rowCount > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({
          error: "A section with that code already exists for this tenant",
        });
      }

      if (!class_id) {
        if (subject_id) {
          const subjRes = await client.query(
            `
            SELECT subject_id, code, name
            FROM subjects
            WHERE subject_id = $1
            `,
            [subject_id]
          );
          if (subjRes.rowCount === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({ error: "Invalid subject_id" });
          }
          const subj = subjRes.rows[0];
          const className = `${year_level} - ${subj.code}`;

          const existingClass = await client.query(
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
            const inserted = await client.query(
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

          const existingClass = await client.query(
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
            const inserted = await client.query(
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
        const classRes = await client.query(
          `
          SELECT class_id, tenant_id, name, year_level
          FROM classes
          WHERE class_id = $1
            AND tenant_id = $2
          `,
          [class_id, tenant_id]
        );
        if (classRes.rowCount === 0) {
          await client.query("ROLLBACK");
          return res
            .status(400)
            .json({ error: "Invalid class_id for this tenant" });
        }
      }

      const sectionInsert = await client.query(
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

        await client.query(sql, params);
      }

      await client.query("COMMIT");

      return res.status(201).json({
        ...section,
        timetable_blocks: cleanedBlocks,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(
        "❌ Error creating section (with timetable, schooladmin):",
        err.code,
        err.message,
        err.detail
      );
      return res.status(500).json({
        error: err.message || "Failed to create section",
      });
    } finally {
      client.release();
    }
  } catch (outerErr) {
    console.error(
      "❌ Outer error creating section (schooladmin):",
      outerErr
    );
    return res
      .status(500)
      .json({ error: outerErr.message || "Failed to create section" });
  }
});

/**
 * GET /schooladmin/sections/:sectionId/timetable
 *
 * Tenant-scoped version of /superadmin/sections/:sectionId/timetable.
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
      console.error(
        "❌ Error fetching section timetable (schooladmin):",
        err
      );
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

    const client = await db.connect();

    try {
      await client.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );
      await client.query("BEGIN");

      const secCheck = await client.query(
        `
        SELECT section_id
        FROM sections
        WHERE section_id = $1
          AND tenant_id  = $2
        `,
        [sectionId, tenant_id]
      );

      if (secCheck.rowCount === 0) {
        await client.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: "Section not found for this tenant" });
      }

      await client.query(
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
        await client.query(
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

      await client.query("COMMIT");

      return res.json({
        success: true,
        tenant_id,
        section_id: sectionId,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(
        "❌ Error saving section timetable (schooladmin):",
        err
      );
      return res
        .status(500)
        .json({ error: "Failed to save section timetable" });
    } finally {
      client.release();
    }
  }
);

/**
 * GET /schooladmin/period-templates
 * ?academic_year=...
 *
 * Tenant-scoped version of /superadmin/period-templates.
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
 *
 * Tenant-scoped version of /superadmin/period-templates PUT.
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
      return res.status(400).json({
        error: "templates must be an array",
      });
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

      if (!name) {
        errors.push(`Row ${idx + 1}: name is required (e.g. "Block 1")`);
      }

      if (!Number.isInteger(order) || order < 1) {
        errors.push(
          `Row ${idx + 1}: display_order must be a positive integer`
        );
      } else if (seenOrders.has(order)) {
        errors.push(
          `Row ${idx + 1}: duplicate display_order ${order} in templates payload`
        );
      } else {
        seenOrders.add(order);
      }

      if (!start) {
        errors.push(
          `Row ${idx + 1}: start_time is required (e.g. "08:00")`
        );
      }
      if (!end) {
        errors.push(
          `Row ${idx + 1}: end_time is required (e.g. "08:45")`
        );
      }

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

    const client = await db.connect();

    try {
      await client.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );
      await client.query("BEGIN");

      await client.query(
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

        await client.query(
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

      const result = await client.query(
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

      await client.query("COMMIT");

      return res.json({
        tenant_id,
        academic_year,
        templates: result.rows,
      });
    } catch (err) {
      await client.query("ROLLBACK");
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

      return res
        .status(500)
        .json({ error: "Failed to save period templates" });
    } finally {
      client.release();
    }
  } catch (outerErr) {
    console.error(
      "❌ Outer error saving period templates (schooladmin):",
      outerErr
    );
    return res.status(500).json({
      error: outerErr.message || "Failed to save period templates",
    });
  }
});

/**
 * GET /schooladmin/teachers/:userId/timetable
 *
 * Tenant-scoped version of /superadmin/teachers/:userId/timetable.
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
      console.error(
        "❌ Error fetching teacher timetable (schooladmin):",
        err
      );
      return res.status(500).json({ error: "Failed to load teacher timetable" });
    }
  }
);

/**
 * GET /schooladmin/students/:studentId/timetable
 *
 * Tenant-scoped version of /superadmin/students/:studentId/timetable.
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
        err.code,
        err.message
      );
      return res
        .status(500)
        .json({ error: "Failed to load student timetable" });
    }
  }
);


/**
 * Utility: attendance status priority (higher = "better"/more present)
 * We want one record per student per day, preferring the "best" status:
 *   PRESENT > EXCUSED > LATE > ABSENT
 *
 * So if any block is PRESENT that day, the day is PRESENT.
 * If no PRESENT but some EXCUSED, the day is EXCUSED, etc.
 */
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

    // Normalize to YYYY-MM-DD string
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
        : 0; // unknown statuses get lowest priority

    const existing = map.get(key);

    // ✅ higher rank = more "present" → wins
    if (!existing || rank > existing._rank) {
      map.set(key, { ...row, date: isoDate, _rank: rank });
    }
  }

  // Convert back to array, drop _rank, sort by date desc
  const aggregated = Array.from(map.values()).map(({ _rank, ...clean }) => clean);

  aggregated.sort((a, b) => {
    const da = new Date(a.date);
    const db = new Date(b.date);
    return db - da; // newest first
  });

  return aggregated;
}


/**
 * Build a simple per-status summary for charts (ABSENT / LATE / EXCUSED / PRESENT).
 * Expects already-aggregated rows (one per student per day).
 */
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

  const TOTAL =
    base.ABSENT + base.LATE + base.EXCUSED + base.PRESENT;

  return { ...base, TOTAL };
}


/**
 * GET /schooladmin/users/:userId/profile
 *
 * Returns a role-specific profile object for a user in this tenant.
 *
 * Shape matches what src/pages/schooladmin/UserProfile.jsx expects:
 * - Always: { user, role }
 * - STUDENT:  { student, guardians[], enrollments[], attendance[], grades[], health_profile, incident_reports[], health_incidents[] }
 * - GUARDIAN: { guardian, students[], enrollments[], attendance[], grades[], incident_reports[], health_incidents[] }
 * - TEACHER:  { sections[], stats: { total_sections, total_students } }
 */
router.get("/users/:userId/profile", requireSchoolAdmin, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { userId } = req.params;

  try {
    // Ensure RLS tenant context is set (if used)
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenantId,
    ]);

    // 1) Load the user scoped to this tenant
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
      return res
        .status(404)
        .json({ error: "User not found for this school" });
    }

    const user = userRes.rows[0];
    const roleUpper = (user.role || "").toUpperCase();

    // Default structure – safe for all roles
    let profile = {
      user,
      role: roleUpper,
      // student fields
      student: null,
      guardians: [],
      enrollments: [],
      attendance: [],
      attendance_summary: null,
      grades: [],
      health_profile: null,
      health_incidents: [],
      incident_reports: [],
      // guardian fields
      guardian: null,
      students: [],
      // teacher fields
      sections: [],
      stats: { total_sections: 0, total_students: 0 },
    };

    // -------------------------------------------------------------------
    // STUDENT PROFILE (full: attendance / grades / health / incidents)
    // -------------------------------------------------------------------
    if (roleUpper === "STUDENT") {
      // Student record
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
        // No student row yet but user exists – return empty details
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

      // NOTE: include a.student_id so we can aggregate per student+day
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
        // ✅ one record per day per student
        attendance: attendanceDaily,
        attendance_summary: attendanceSummary,
        grades: gradesRes.rows,
        health_profile: healthProfileRes.rows[0] || null,
        // health_incidents currently not implemented – keep as empty array
        health_incidents: [],
        incident_reports: incidentsRes.rows,
      };

      return res.json(profile);
    }

    // -------------------------------------------------------------------
    // GUARDIAN PROFILE (students + enrollments + attendance/grades/incidents for all children)
    // -------------------------------------------------------------------
    if (roleUpper === "GUARDIAN") {
      // Guardian record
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
        // Guardian user exists but no guardians row yet – still return user info
        profile.guardian = null;
        return res.json(profile);
      }

      const guardian = guardianRes.rows[0];

      // Children / linked students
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
            // ENROLLMENTS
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

            // ATTENDANCE (all children)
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

            // GRADES (all children)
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

            // INCIDENTS (all children)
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
        // ✅ per child, per day
        attendance: attendanceDaily,
        attendance_summary: attendanceSummary,
        grades: gradesAll,
        // frontend GuardianProfileSection uses `incident_reports || health_incidents`
        // for the "Health Incidents (All Children)" table
        health_incidents: [],
        incident_reports: incidentsAll,
      };

      return res.json(profile);
    }

    // -------------------------------------------------------------------
    // TEACHER PROFILE
    // -------------------------------------------------------------------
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

    // -------------------------------------------------------------------
    // OTHER ROLES – just basic user info
    // -------------------------------------------------------------------
    return res.json(profile);
  } catch (err) {
    console.error("❌ Error fetching schooladmin user profile:", err);
    return res.status(500).json({ error: "Failed to load user profile" });
  }
});


// -----------------------------------------------------------------------
// STUDENT HEALTH PROFILE & INCIDENTS (scoped to school admin's tenant)
// -----------------------------------------------------------------------

/**
 * GET /schooladmin/students/:studentId/health-profile
 *
 * Get a single student's health profile for this tenant.
 */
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
      return res.status(status).json({ error: "Failed to load health profile" });
    }
  }
);

/**
 * PUT /schooladmin/students/:studentId/health-profile
 *
 * Upsert (create or update) health profile for a student.
 * Body:
 * {
 *   blood_group,
 *   genotype,
 *   medical_conditions,
 *   medications,
 *   allergies,
 *   notes
 * }
 */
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
      return res.status(status).json({ error: "Failed to save health profile" });
    }
  }
);

/**
 * DELETE /schooladmin/students/:studentId/health-profile
 */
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
      return res.status(status).json({ error: "Failed to delete health profile" });
    }
  }
);

/**
 * GET /schooladmin/students/:studentId/incidents
 *
 * List incidents for a given student.
 */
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

/**
 * POST /schooladmin/students/:studentId/incidents
 *
 * Create a new incident record for a student.
 * Body:
 * {
 *   incident_date: "YYYY-MM-DD",
 *   incident_type,
 *   severity,
 *   title,
 *   description,
 *   actions_taken,
 *   follow_up,
 *   location
 * }
 *
 * recorded_by_user_id is set from the logged-in school admin.
 */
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

/**
 * PUT /schooladmin/students/:studentId/incidents/:incidentId
 *
 * Update an existing incident. Same body as POST.
 * recorded_by_user_id is updated to the current admin ("signed" by them).
 */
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

/**
 * DELETE /schooladmin/students/:studentId/incidents/:incidentId
 */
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
 *
 * Tenant-scoped version of /superadmin/sections/:sectionId DELETE.
 */
router.delete(
  "/sections/:sectionId",
  requireSchoolAdmin,
  async (req, res) => {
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
  }
);

export default router;
