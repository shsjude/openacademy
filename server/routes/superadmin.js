// routes/superadmin.js
import express from "express";
import { requireSuperAdmin } from "../middleware/authMiddleware.js";
import multer from "multer";
import xlsx from "xlsx";
import {
  ensureCognitoUserAndGroup,
  deleteCognitoUser,
} from "../middleware/cognitoHelpers.js";



const router = express.Router();


/**
 * Sets the per-connection tenant context used by RLS + enforce_tenant_id().
 * Superadmin endpoints often act on rows from OTHER tenants, so we must
 * switch app.current_tenant_id to the target tenant before UPDATE/INSERT/DELETE.
 * (The connection is released per-request by attachDbClient(), which resets it.)
 */
async function setAppTenant(db, tenantId) {
  if (!tenantId) return;
  await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);
}

const upload = multer({ storage: multer.memoryStorage() });


// ---- DB client helper (works with Pool, PoolClient, or already-connected Client) ----
const getDbClient = async (db) => {
  // If middleware already attached a connected client (PoolClient) it usually has .query and .release
  if (db && typeof db.query === "function" && typeof db.release === "function") {
    return { client: db, shouldRelease: false };
  }

  // If db is a Pool (has .connect), grab a dedicated client for transactions
  if (db && typeof db.connect === "function") {
    const c = await db.connect();
    return { client: c, shouldRelease: true };
  }

  // Fallback: treat it as a query-capable object
  return { client: db, shouldRelease: false };
};


/**
 * GET /superadmin/tenants
 * List all tenant schools (excluding the SUPERADMIN tenant)
 */
router.get("/tenants", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;

    const result = await db.query(
      `
      SELECT tenant_id, name, code, created_at
      FROM tenants
      WHERE code <> 'SUPERADMIN'
      ORDER BY created_at DESC
      `
    );

    res.json(result.rows);
  } catch (err) {
    console.error("❌ Error fetching tenants:", err);
    res.status(500).json({ error: "Database error" });
  }
});

/**
 * POST /superadmin/tenants
 * Create a new tenant school
 * body: { name: string, code: string }
 */
router.post("/tenants", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;
    let { name, code } = req.body || {};

    if (!name || !code) {
      return res.status(400).json({ error: "name and code are required" });
    }

    name = name.trim();
    code = code.trim().toUpperCase();

    // Prevent duplicate codes
    const existing = await db.query("SELECT 1 FROM tenants WHERE code = $1", [
      code,
    ]);
    if (existing.rowCount > 0) {
      return res
        .status(409)
        .json({ error: "A tenant with that code already exists" });
    }

    const insert = await db.query(
      `
      INSERT INTO tenants (name, code)
      VALUES ($1, $2)
      RETURNING tenant_id, name, code, created_at
      `,
      [name, code]
    );

    return res.status(201).json(insert.rows[0]);
  } catch (err) {
    console.error("❌ Error creating tenant:", err);
    res.status(500).json({ error: "Failed to create tenant" });
  }
});

/**
 * DELETE /superadmin/tenants/:tenantId
 * Deep delete a tenant and ALL of its data
 * Also deletes all associated Cognito users for that tenant.
 */
router.delete("/tenants/:tenantId", requireSuperAdmin, async (req, res) => {
  const { tenantId } = req.params;
  const db = req.db;
  const { client, shouldRelease } = await getDbClient(db);

  // We'll collect the tenant's users (email/full_name) so we can
  // delete them from Cognito AFTER the DB transaction commits.
  let tenantUsers = [];
  let committed = false;

  // Helper: only delete from tables that actually exist (prod/local schema drift safe)
  const getExistingTables = async () => {
    const tRes = await client.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    return new Set((tRes.rows || []).map((r) => r.table_name));
  };

  try {
    await client.query("BEGIN");

    // Ensure tenant exists and is not SUPERADMIN
    const tenantRes = await client.query(
      "SELECT tenant_id, name, code FROM tenants WHERE tenant_id = $1",
      [tenantId]
    );

    if (tenantRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Tenant not found" });
    }

    const tenant = tenantRes.rows[0];

    if (tenant.code === "SUPERADMIN") {
      await client.query("ROLLBACK");
      return res
        .status(400)
        .json({ error: "SUPERADMIN tenant cannot be deleted" });
    }

    // Set tenant context for RLS (extra safety)
    await client.query(
      "SELECT set_config('app.current_tenant_id', $1, false);",
      [tenantId]
    );

    // 👉 Capture all users for this tenant BEFORE deleting them,
    //    so we can delete the corresponding Cognito users later.
    const tenantUsersRes = await client.query(
      `
        SELECT email, full_name
        FROM users
        WHERE tenant_id = $1
      `,
      [tenantId]
    );
    tenantUsers = tenantUsersRes.rows || [];

    // Load table list once so we can safely delete even if prod/local schema differs.
    const existingTables = await getExistingTables();

    const deleteTenantRows = async (tableName) => {
      if (!existingTables.has(tableName)) return;
      // tableName is hard-coded from our allowlist below (NOT user input)
      await client.query(`DELETE FROM ${tableName} WHERE tenant_id = $1;`, [
        tenantId,
      ]);
    };

    // ✅ IMPORTANT: delete in dependency-safe order.
    // (Messages/threads reference users; submissions/grades reference tasks/students; units/sections, etc.)
    const deleteOrder = [
      // Messaging / notifications
      "messages",
      "message_thread_participants",
      "message_threads",
      "guardian_notifications",

      // Submissions / grading / attendance
      "task_submission_annotations",
      "task_submissions", // current schema
      "submissions", // legacy schema (safe if missing)
      "grades",
      "attendance",

      // Enrollments / roster joins
      "enrollments",

      // Timetable / calendar (if present)
      "section_timetable_slots",
      "section_timetables",
      "school_calendar_event_year_levels",
      "school_calendar_events",
      "school_terms",
      "school_period_templates",

      // Unit planning artifacts
      "unit_plan_documents",
      "unit_standards",

      // Teaching artifacts
      "tasks",
      "units",

      // Class structure
      "sections",
      "classes",

      // Guardian/student joins
      "student_guardians",

      // Files (often reference users)
      "files",

      // People (guardians/students usually reference users)
      "guardians",
      "students",

      // Curriculum (may be referenced by tasks/classes)
      "strands",
      "standards",
      "subjects",
      "subject_groups",
      "curriculums",

      // Users last (Cognito cleanup happens after commit)
      "users",
    ];

    for (const table of deleteOrder) {
      await deleteTenantRows(table);
    }

    // Finally, remove tenant row
    await client.query("DELETE FROM tenants WHERE tenant_id = $1;", [tenantId]);

    await client.query("COMMIT");
    committed = true;

    // 🔐 AFTER the DB transaction is committed, delete the Cognito users.
    // This is best-effort: if Cognito deletion fails for some emails,
    // we just log and continue – we don't roll anything back here.
    if (tenantUsers.length > 0) {
      for (const u of tenantUsers) {
        const email = u.email;
        if (!email) continue;

        try {
          await deleteCognitoUser(email);
          console.log(
            `[superadmin] Deleted Cognito user for tenant ${tenant.code}: ${email} (${u.full_name || "N/A"})`
          );
        } catch (cogErr) {
          console.error(
            "[superadmin] Failed to delete Cognito user during tenant delete:",
            email,
            cogErr.name,
            cogErr.message
          );
        }
      }
    }

    return res.json({
      success: true,
      message: `Tenant '${tenant.name}' (${tenant.code}) deleted`,
    });
  } catch (err) {
    if (!committed) {
      await client.query("ROLLBACK");
    }
    console.error("❌ Error deleting tenant:", err);

    // If this is a FK error or missing table error, log details for faster debugging.
    // (Keeps response clean for client)
    if (err && err.code) {
      console.error("[superadmin] PG error code:", err.code);
    }

    return res.status(500).json({ error: "Failed to delete tenant" });
  } finally {
    if (shouldRelease) client.release();
  }
});



/**
 * Placeholder for future onboarding upload endpoints
 */
router.post("/onboard/upload", requireSuperAdmin, (req, res) => {
  res.json({ message: "Upload processing coming soon..." });
});

/**
 * GET /superadmin/users
 * ?tenant_id=...&role=...&page=1&limit=10&search=ade
 *
 * - role is OPTIONAL:
 *   - role omitted or role=ALL → all roles for that tenant
 *   - role=<ROLE> → filter by that specific role (TEACHER, STUDENT, GUARDIAN, ADMIN, SCHOOLADMIN, etc.)
 */
router.get("/users", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;
    const { tenant_id, role, page = 1, limit = 10, search = "" } = req.query;

    if (!tenant_id) {
      return res
        .status(400)
        .json({ error: "tenant_id query param is required" });
    }

    // SUPERADMIN can operate across tenants: set session tenant for RLS / triggers
    await setAppTenant(db, tenant_id);

    const pageNum = Number(page) || 1;
    const limitNum = Number(limit) || 10;
    const offset = (pageNum - 1) * limitNum;
    const searchQuery = `%${String(search).toLowerCase()}%`;
    const roleNormalized = role ? String(role).trim().toUpperCase() : null;

    let listSql;
    let listParams;
    let countSql;
    let countParams;

    if (!roleNormalized || roleNormalized === "ALL") {
      // All roles for this tenant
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
    } else {
      // Filter by specific role (existing behavior)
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
    const totalPages = Math.ceil(total / limitNum);

    return res.json({
      items: result.rows,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages,
    });
  } catch (err) {
    console.error("❌ Error fetching paginated users:", err);
    res.status(500).json({ error: "Database error" });
  }
});

// POST /superadmin/users/create
router.post(
  "/users/create",
  requireSuperAdmin,
  async (req, res) => {
    const db = req.db;
    const { client, shouldRelease } = await getDbClient(db);

    try {
      const {
        tenant_id,
        role,
        email,
        first_name = "",
        last_name = "",
      } = req.body || {};

      if (!tenant_id || !role || !email) {
        return res
          .status(400)
          .json({ error: "tenant_id, role and email are required" });
      }

      const normalizedRole = String(role).trim().toUpperCase();

      // Allowed roles (adjust if you have more)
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

      const full_name = `${first_name} ${last_name}`.trim();

      await client.query("BEGIN");

    // SUPERADMIN can create users for any tenant; set tenant context before any writes
    await setAppTenant(client, tenant_id);

      // Insert user into your DB
      const insertSql = `
        INSERT INTO users (tenant_id, role, email, first_name, last_name, full_name, is_active)
        VALUES ($1, $2, $3, $4, $5, $6, TRUE)
        RETURNING user_id, tenant_id, role, email, first_name, last_name, full_name, is_active, created_at
      `;

      const insertParams = [
        tenant_id,
        normalizedRole,
        email.toLowerCase(),
        first_name || null,
        last_name || null,
        full_name || null,
      ];

      const { rows } = await client.query(insertSql, insertParams);
      const user = rows[0];

      console.log(
        "[superadmin] DB user created:",
        user.user_id,
        user.email,
        "role:",
        user.role
      );

      // Cognito group name (assuming same as role)
      const cognitoGroupName = normalizedRole;

      // Ensure Cognito user + group membership
      await ensureCognitoUserAndGroup({
        email: email.toLowerCase(),
        fullName: full_name || email.toLowerCase(),
        group: cognitoGroupName,
      });

      await client.query("COMMIT");

      return res.json({
        message: "User created successfully",
        user,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("[superadmin] /users/create error:", err);
      return res.status(500).json({ error: err.message || "Server error" });
    } finally {
      if (shouldRelease) client.release();
    }
  }
);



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
 * PATCH /superadmin/users/:userId/active
 * body: { is_active: boolean }
 *
 * Extra logic:
 *  - If role === 'STUDENT' and is_active = false:
 *      - Mark the student record inactive (students.active = false)
 *      - For each guardian linked to this student at this tenant:
 *          - If that guardian has NO other active students at this tenant,
 *            set their user.is_active = false as well.
 */
router.patch("/users/:userId/active", requireSuperAdmin, async (req, res) => {
  const db = req.db;
  const { userId } = req.params;
  let { is_active } = req.body;

  console.log("▶ PATCH /superadmin/users/:userId/active", {
    userId,
    rawBody: req.body,
    type: typeof is_active,
  });

  // Coerce strings like "true"/"false"/"1"/"0" just in case
  if (typeof is_active === "string") {
    const lower = is_active.toLowerCase();
    if (lower === "true" || lower === "1") is_active = true;
    else if (lower === "false" || lower === "0") is_active = false;
  }

  if (typeof is_active !== "boolean") {
    console.log("❌ Invalid is_active payload:", is_active);
    return res.status(400).json({ error: "is_active boolean is required" });
  }

  const { client, shouldRelease } = await getDbClient(db);

  try {
    await client.query("BEGIN");

    // 1) Load the user first so we know role + tenant
    const userRes = await client.query(
      `
        SELECT user_id, tenant_id, role, is_active
        FROM users
        WHERE user_id = $1
        `,
      [userId]
    );

    if (userRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found" });
    }

    const userRow = userRes.rows[0];
    const tenantId = userRow.tenant_id;
    const role = (userRow.role || "").toUpperCase();


    // ✅ Superadmin can act across tenants: switch session tenant to the target row's tenant
    await setAppTenant(client, tenantId);
    console.log("▶ Current user row:", userRow);

    // 2) Update the users table
    const updateUserRes = await client.query(
      `
        UPDATE users
        SET is_active = $1
        WHERE user_id = $2
        RETURNING user_id, full_name, email, role, is_active, created_at
        `,
      [is_active, userId]
    );

    if (updateUserRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found after update" });
    }

    const updatedUser = updateUserRes.rows[0];

    // 3) If this is a STUDENT, sync with students table,
    //    and (when deactivating) cascade to guardians.
    if (role === "STUDENT") {
      console.log("▶ User is STUDENT, syncing students.active =", is_active);

      // 3a) Update the student's record (students.active)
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

      // 3b) If we are DEACTIVATING the student, check guardians
      if (is_active === false && studentRes.rowCount > 0) {
        const studentRow = studentRes.rows[0];
        const studentId = studentRow.student_id;

        console.log(
          "▶ Deactivating student; checking guardians for student_id=",
          studentId
        );

        // Find guardians for this student within this tenant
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

          // For each guardian, check if they have ANY other active students
          // at this tenant (besides the one we just deactivated).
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

            // Deactivate guardian's user account
            await client.query(
              `
                UPDATE users
                SET is_active = false
                WHERE user_id = $1
                `,
              [guardianUserId]
            );

            // Optional: touch guardians.updated_at
            await client.query(
              `
                UPDATE guardians
                SET updated_at = now()
                WHERE guardian_id = $1
                `,
              [guardianId]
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

    console.log("▶ Final updated user:", updatedUser);
    return res.json(updatedUser);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error updating user active flag:", err);
    return res.status(500).json({ error: "Failed to update user" });
  } finally {
    if (shouldRelease) client.release();
  }
});
// --- Attendance helpers (one calendar day = one record) ---

/**
 * Normalize a JS/PG date value into "YYYY-MM-DD"
 */
const normalizeAttendanceDate = (raw) => {
  if (!raw) return null;

  if (raw instanceof Date) {
    return raw.toISOString().slice(0, 10); // "YYYY-MM-DD"
  }

  const asString = String(raw);
  // Handles "YYYY-MM-DD" and "YYYY-MM-DDTHH:mm:ss..."
  return asString.slice(0, 10);
};

/**
 * Build summary per calendar day.
 *
 * Rules:
 *  - Group by date (YYYY-MM-DD)
 *  - If ANY PRESENT that day → day_status = "PRESENT"
 *  - Else if ANY ABSENT that day → day_status = "ABSENT"
 *  - Else fall back to first status seen or "UNKNOWN"
 *  - total is ALWAYS 1 per day (for pie chart: each day = 1 slice)
 */
const buildAttendanceSummaryByDay = (rows = []) => {
  const byDay = {};

  for (const row of rows) {
    const dateStr = normalizeAttendanceDate(row.date);
    if (!dateStr) continue;

    const status = (row.status || "UNKNOWN").toUpperCase();

    if (!byDay[dateStr]) {
      byDay[dateStr] = {
        date: dateStr,
        total: 1,           // 👈 one calendar day = one unit
        by_status: {},
        entry_count: 0,     // raw DB row count for that day
        day_status: null,   // will be set after pass
      };
    }

    const dayObj = byDay[dateStr];
    dayObj.by_status[status] = (dayObj.by_status[status] || 0) + 1;
    dayObj.entry_count += 1;
  }

  // Decide final day_status for each day
  Object.values(byDay).forEach((dayObj) => {
    const s = dayObj.by_status || {};
    const hasPresent = (s.PRESENT || 0) > 0;
    const hasAbsent = (s.ABSENT || 0) > 0;

    if (hasPresent) {
      dayObj.day_status = "PRESENT";
    } else if (hasAbsent) {
      dayObj.day_status = "ABSENT";
    } else {
      const keys = Object.keys(s);
      dayObj.day_status = keys[0] || "UNKNOWN";
    }
  });

  // Return days in chronological order
  return Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date));
};

/**
 * Collapse raw attendance rows into EXACTLY ONE record per day.
 *
 * For each date:
 *  - Compute day_status with the same rules as summary
 *  - Pick a "representative" row:
 *      * Prefer a row whose status == day_status (e.g. PRESENT)
 *      * Otherwise, fall back to the first row of that day
 *  - Preserve fields like att_id, section_id, remark, etc. from that row
 *  - Add `_entry_count` = how many raw rows existed for that day
 */
const collapseAttendanceToOneRowPerDay = (rows = []) => {
  const byDay = new Map();

  for (const row of rows) {
    const dateStr = normalizeAttendanceDate(row.date);
    if (!dateStr) continue;

    if (!byDay.has(dateStr)) {
      byDay.set(dateStr, []);
    }
    byDay.get(dateStr).push(row);
  }

  const result = [];

  for (const [dateStr, dayRows] of byDay.entries()) {
    const statuses = dayRows.map((r) =>
      (r.status || "UNKNOWN").toUpperCase()
    );

    const hasPresent = statuses.includes("PRESENT");
    const hasAbsent = statuses.includes("ABSENT");

    let dayStatus = "UNKNOWN";
    if (hasPresent) {
      dayStatus = "PRESENT";
    } else if (hasAbsent) {
      dayStatus = "ABSENT";
    } else if (statuses.length > 0) {
      dayStatus = statuses[0];
    }

    // Prefer a row whose status matches the final dayStatus
    let representative =
      dayRows.find(
        (r) => (r.status || "").toUpperCase() === dayStatus
      ) || dayRows[0];

    result.push({
      ...representative,
      // Normalise date + status on the collapsed record
      date: dateStr,
      status: dayStatus,
      // How many raw rows were collapsed into this one
      _entry_count: dayRows.length,
    });
  }

  // Sort DESC by date to match original ORDER BY a.date DESC
  result.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  return result;
};

/**
 * PATCH /superadmin/users/:userId
 * body: { email?, first_name?, last_name?, full_name?, avatar_url? }
 *
 * Allows Super Admin to update general user profile fields,
 * including email (with tenant-scoped uniqueness check).
 *
 * Works for ALL roles (TEACHER, STUDENT, GUARDIAN, ADMIN, SCHOOLADMIN, etc.)
 */
router.patch("/users/:userId", requireSuperAdmin, async (req, res) => {
  const { userId } = req.params;
  const { full_name, first_name, last_name, email, role, is_active, avatar_url } = req.body || {};

  let client;
  try {
    client = await getDbClient(req);

    await client.query("BEGIN");

    // Load existing user so we can set the correct tenant context on THIS connection.
    const existingRes = await client.query(
      `
        SELECT user_id, tenant_id
        FROM users
        WHERE user_id = $1
      `,
      [userId]
    );

    if (existingRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found" });
    }

    const existing = existingRes.rows[0];

    // Important: set tenant on the SAME client/connection that will run the UPDATE.
    await setAppTenant(client, existing.tenant_id);

    const updateRes = await client.query(
      `
        UPDATE users
        SET
          full_name = COALESCE($2, full_name),
          first_name = COALESCE($3, first_name),
          last_name = COALESCE($4, last_name),
          email = COALESCE($5, email),
          role = COALESCE($6, role),
          is_active = COALESCE($7, is_active),
          avatar_url = COALESCE($8, avatar_url)
        WHERE user_id = $1
        RETURNING *
      `,
      [userId, full_name, first_name, last_name, email, role, is_active, avatar_url]
    );

    await client.query("COMMIT");
    return res.json(updateRes.rows[0]);
  } catch (err) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (_) {}
    }

    console.error("❌ Error updating user profile:", err);
    return res.status(500).json({ error: "Failed to update user" });
  } finally {
    if (client && typeof client.release === "function") client.release();
  }
});

/**
 * Onboard an existing person (by copying their user record) into another tenant (school).
 * This does NOT "move" the user; it creates a new user_id row under the target tenant_id
 * because user_id is globally unique and referenced by many tenant-scoped tables.
 *
 * Body:
 *  - target_tenant_id (required)
 *  - role (optional, defaults to existing user's role)
 *  - is_active (optional, defaults true)
 *
 * Notes:
 *  - Email uniqueness is per-tenant: users_tenant_id_email_key allows same email in multiple tenants.
 *  - Cognito user is shared (same email). We best-effort ensure the user exists and is in the requested role group.
 */
router.post("/users/:userId/onboard-to-tenant", requireSuperAdmin, async (req, res) => {
  const { userId } = req.params;
  const { target_tenant_id, role: targetRole, is_active } = req.body || {};

  if (!target_tenant_id) {
    return res.status(400).json({ error: "target_tenant_id is required" });
  }

  let client;
  try {
    client = await getDbClient(req);
    await client.query("BEGIN");

    // Load the source user (from their current tenant)
    const srcRes = await client.query(
      `
        SELECT *
        FROM users
        WHERE user_id = $1
      `,
      [userId]
    );

    if (srcRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Source user not found" });
    }

    const srcUser = srcRes.rows[0];

    // Validate target tenant exists
    const tenantRes = await client.query(
      `
        SELECT tenant_id
        FROM tenants
        WHERE tenant_id = $1
      `,
      [target_tenant_id]
    );

    if (tenantRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Target tenant not found" });
    }

    // Prevent duplicate in the target tenant by email
    const dupRes = await client.query(
      `
        SELECT user_id
        FROM users
        WHERE tenant_id = $1 AND lower(email) = lower($2)
        LIMIT 1
      `,
      [target_tenant_id, srcUser.email]
    );

    if (dupRes.rowCount > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "A user with this email already exists in the target tenant",
        existing_user_id: dupRes.rows[0].user_id,
      });
    }

    const finalRole = targetRole || srcUser.role;

    // Switch tenant context to the target tenant before inserting (enforced at DB level)
    await setAppTenant(client, target_tenant_id);

    const createRes = await client.query(
      `
        INSERT INTO users (
          tenant_id,
          email,
          role,
          full_name,
          first_name,
          last_name,
          avatar_url,
          is_active,
          created_at,
          cognito_sub
        )
        VALUES (
          $1,
          $2,
          $3,
          $4,
          $5,
          $6,
          $7,
          COALESCE($8, true),
          NOW(),
          $9
        )
        RETURNING *
      `,
      [
        target_tenant_id,
        srcUser.email,
        finalRole,
        srcUser.full_name,
        srcUser.first_name,
        srcUser.last_name,
        srcUser.avatar_url,
        is_active,
        srcUser.cognito_sub,
      ]
    );

    const newUser = createRes.rows[0];

    // Best-effort: ensure Cognito user exists + is in the role group
    try {
      await ensureCognitoUserAndGroup(newUser.email, finalRole);
    } catch (cognitoErr) {
      console.warn("⚠️ Onboarded in DB but Cognito group update failed:", cognitoErr);
    }

    // Optional: create role-specific row if the schema expects it (best-effort)
    try {
      if (finalRole === "STUDENT") {
        // Copy minimal student row (if source has one, copy fields where possible)
        const srcStudent = await client.query(
          `SELECT * FROM students WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
          [srcUser.tenant_id, srcUser.user_id]
        );

        if (srcStudent.rowCount > 0) {
          const s = srcStudent.rows[0];
          await client.query(
            `
              INSERT INTO students (tenant_id, user_id, student_no, year_level, entry_year, exit_year, exit_reason, active)
              VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, true))
            `,
            [
              target_tenant_id,
              newUser.user_id,
              s.student_no,
              s.year_level,
              s.entry_year,
              s.exit_year,
              s.exit_reason,
              s.active,
            ]
          );
        } else {
          await client.query(
            `INSERT INTO students (tenant_id, user_id, active) VALUES ($1, $2, true)`,
            [target_tenant_id, newUser.user_id]
          );
        }
      }

      if (finalRole === "GUARDIAN") {
        const srcGuardian = await client.query(
          `SELECT * FROM guardians WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
          [srcUser.tenant_id, srcUser.user_id]
        );

        if (srcGuardian.rowCount > 0) {
          const g = srcGuardian.rows[0];
          await client.query(
            `
              INSERT INTO guardians (tenant_id, user_id, phone, occupation, address, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
            `,
            [target_tenant_id, newUser.user_id, g.phone, g.occupation, g.address]
          );
        } else {
          await client.query(
            `INSERT INTO guardians (tenant_id, user_id, created_at, updated_at) VALUES ($1, $2, NOW(), NOW())`,
            [target_tenant_id, newUser.user_id]
          );
        }
      }
    } catch (roleErr) {
      console.warn("⚠️ User onboarded but role-specific row creation failed:", roleErr);
    }

    await client.query("COMMIT");
    return res.json({ created: newUser });
  } catch (err) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (_) {}
    }
    console.error("❌ Error onboarding user to another tenant:", err);
    return res.status(500).json({ error: "Failed to onboard user to another tenant" });
  } finally {
    if (client && typeof client.release === "function") client.release();
  }
});


/**
 * PATCH /superadmin/students/:studentId
 * body: {
 *   year_level?,
 *   student_no?,
 *   email?,
 *   first_name?,
 *   last_name?,
 *   full_name?,
 *   avatar_url?
 * }
 *
 * Updates both:
 *  - students table (year_level, student_no)
 *  - related users row (names/email/full_name/avatar) with tenant-scoped email uniqueness.
 */
router.patch("/students/:studentId", requireSuperAdmin, async (req, res) => {
  const db = req.db;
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

  const { client, shouldRelease } = await getDbClient(db);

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
        `,
      [studentId]
    );

    if (existingRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Student not found" });
    }

    const existing = existingRes.rows[0];

    // Student fields
    let newYearLevel =
      year_level !== undefined
        ? String(year_level || "").trim() || null
        : existing.year_level;

    let newStudentNo =
      student_no !== undefined
        ? String(student_no || "").trim() || null
        : existing.student_no;

    // Email handling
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
        [existing.tenant_id, newEmail, existing.user_id]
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

    // Update students
    const studentUpdate = await client.query(
      `
        UPDATE students
        SET
          year_level = $1,
          student_no = $2
        WHERE student_id = $3
        RETURNING student_id, tenant_id, year_level, student_no, active
        `,
      [newYearLevel, newStudentNo, studentId]
    );

    // Update user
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
      ]
    );

    await client.query("COMMIT");

    return res.json({
      student: studentUpdate.rows[0],
      user: userUpdate.rows[0],
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error updating student:", err);
    return res.status(500).json({ error: "Failed to update student" });
  } finally {
    if (shouldRelease) client.release();
  }
});

/**
 * PATCH /superadmin/guardians/:guardianId
 * body: {
 *   phone?,
 *   address?,
 *   email?,
 *   first_name?,
 *   last_name?,
 *   full_name?,
 *   avatar_url?
 * }
 *
 * Updates both:
 *  - guardians table (phone, address)
 *  - related users row (names/email/full_name/avatar) with tenant-scoped email uniqueness.
 */
router.patch("/guardians/:guardianId", requireSuperAdmin, async (req, res) => {
  const db = req.db;
  const { guardianId } = req.params;
  let { phone, address, email, first_name, last_name, full_name, avatar_url } =
    req.body || {};

  const { client, shouldRelease } = await getDbClient(db);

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
        `,
      [guardianId]
    );

    if (existingRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Guardian not found" });
    }

    const existing = existingRes.rows[0];

    // Guardian fields
    let newPhone =
      phone !== undefined ? String(phone || "").trim() || null : existing.phone;

    let newAddress =
      address !== undefined
        ? String(address || "").trim() || null
        : existing.address;

    // Email handling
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
        [existing.tenant_id, newEmail, existing.user_id]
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

    // Update guardians
    const guardianUpdate = await client.query(
      `
        UPDATE guardians
        SET
          phone = $1,
          address = $2,
          updated_at = now()
        WHERE guardian_id = $3
        RETURNING guardian_id, tenant_id, user_id, phone, address, updated_at
        `,
      [newPhone, newAddress, guardianId]
    );

    // Update user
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
      ]
    );

    await client.query("COMMIT");

    return res.json({
      guardian: guardianUpdate.rows[0],
      user: userUpdate.rows[0],
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error updating guardian:", err);
    return res.status(500).json({ error: "Failed to update guardian" });
  } finally {
    if (shouldRelease) client.release();
  }
});

/**
 * DELETE /superadmin/users/:userId
 * Hard-delete user. If FKs block deletion, we return a friendly message.
 * Also attempts to delete the user from Cognito (and thus from any groups).
 */
router.delete("/users/:userId", requireSuperAdmin, async (req, res) => {
  const { userId } = req.params;

  let client;
  try {
    client = await getDbClient(req);
    await client.query("BEGIN");

    // Load tenant so we can apply tenant context on THIS connection before delete.
    const existingRes = await client.query(
      `
        SELECT user_id, tenant_id
        FROM users
        WHERE user_id = $1
      `,
      [userId]
    );

    if (existingRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found" });
    }

    const existing = existingRes.rows[0];
    await setAppTenant(client, existing.tenant_id);

    // First delete from DB (so FK constraints are respected)
    const result = await client.query(
      `
        DELETE FROM users
        WHERE user_id = $1
        RETURNING user_id, email, full_name
      `,
      [userId]
    );

    await client.query("COMMIT");

    // Then delete from Cognito (best-effort)
    if (result.rowCount > 0) {
      const deletedUser = result.rows[0];
      try {
        await cognitoAdminDeleteUser(deletedUser.email);
        console.log(`✅ Deleted user from Cognito: ${deletedUser.email}`);
      } catch (cognitoErr) {
        console.warn("⚠️ Deleted from DB but failed to delete from Cognito:", cognitoErr);
      }
      return res.json({ deleted: deletedUser });
    }

    return res.status(404).json({ error: "User not found" });
  } catch (err) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (_) {}
    }

    console.error("❌ Error deleting user:", err);

    if (err.code === "23503") {
      return res.status(400).json({
        error:
          "User cannot be deleted because they are referenced in other records. Mark them inactive instead.",
        code: "FK_IN_USE",
      });
    }

    return res.status(500).json({ error: "Failed to delete user" });
  } finally {
    if (client && typeof client.release === "function") client.release();
  }
});

/**
 * POST /superadmin/students-guardians/create
 * body: {
 *   tenant_id,
 *   student: { email, first_name, last_name, student_no, year_level },
 *   guardian: { email, first_name, last_name, phone, address }
 * }
 *
 * Creates/links:
 *   - users (STUDENT + GUARDIAN)
 *   - students
 *   - guardians
 *   - student_guardians
 * Also ensures both users exist in Cognito and are added to STUDENT / GUARDIAN groups.
 */
router.post(
  "/students-guardians/create",
  requireSuperAdmin,
  async (req, res) => {
    const db = req.db;
    const { tenant_id, student, guardian } = req.body || {};

    try {
      if (!tenant_id || !student?.email || !guardian?.email) {
        return res.status(400).json({
          error:
            "tenant_id, student.email, and guardian.email are required for this operation",
        });
      }

      const { client, shouldRelease } = await getDbClient(db);
      try {
        await client.query("BEGIN");

        // SUPERADMIN can create/link records for any tenant; set tenant context before any writes
        await setAppTenant(client, tenant_id);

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

        // --- STUDENT USER ---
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

        // --- STUDENT ROW ---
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

        // --- GUARDIAN USER ---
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

        // --- GUARDIAN ROW ---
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

        // --- LINK student_guardians ---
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

        // 🔐 Sync both to Cognito (non-blocking)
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
            "⚠️ Failed to sync student/guardian to Cognito:",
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
        console.error("❌ /students-guardians/create transaction error:", err);
        return res
          .status(500)
          .json({ error: "Failed to create student/guardian records" });
      } finally {
        if (shouldRelease) client.release();
      }
    } catch (err) {
      console.error("❌ Error in /students-guardians/create:", err);
      return res.status(500).json({ error: "Server error" });
    }
  }
);


/**
 * POST /superadmin/users/upload
 * multipart/form-data:
 *   tenant_id: uuid
 *   role: 'TEACHER' | 'STUDENT' | 'GUARDIAN' | 'ADMIN' | 'SCHOOLADMIN'
 *   file: Excel file
 *
 * TEACHER / ADMIN:
 *    simple users upload (users table only, role taken from payload)
 * SCHOOLADMIN:
 *    ❌ NOT allowed via bulk upload (must be created via UI)
 * STUDENT / GUARDIAN:
 *    each row = student + guardian combo
 *
 * All created users are also synced into Cognito + correct group.
 */
router.post(
  "/users/upload",
  requireSuperAdmin,
  upload.single("file"),
  async (req, res) => {
    const db = req.db;

    try {
      const { tenant_id, role } = req.body || {};
      const file = req.file;

      if (!tenant_id || !role) {
        return res
          .status(400)
          .json({ error: "tenant_id and role are required" });
      }
      if (!file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const roleUpper = String(role).trim().toUpperCase();

      // 🚫 School admin can ONLY be created via the UI
      if (roleUpper === "SCHOOLADMIN") {
        return res.status(400).json({
          error:
            "School Admin accounts can only be created individually via the UI. Bulk upload is disabled for this role.",
        });
      }

      // Verify tenant exists
      const tenantRes = await db.query(
        "SELECT tenant_id, name, code FROM tenants WHERE tenant_id = $1",
        [tenant_id]
      );
      if (tenantRes.rowCount === 0) {
        return res.status(400).json({ error: "Invalid tenant_id" });
      }

      const workbook = xlsx.read(file.buffer, { type: "buffer" });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const rows = xlsx.utils.sheet_to_json(sheet, { defval: "" });

      if (!rows.length) {
        return res.status(400).json({ error: "Excel file is empty" });
      }

      // TEACHER / ADMIN bulk flow
      if (roleUpper === "TEACHER" || roleUpper === "ADMIN") {
        const { client, shouldRelease } = await getDbClient(db);
        let inserted = 0;
        let skippedExisting = 0;
        let skippedMissingEmail = 0;

        try {
          await client.query("BEGIN");
      await client.query("SELECT set_config('app.current_tenant_id', $1, true);", [tenant_id]);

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

              // Still make sure the existing user is in Cognito + correct group
              try {
                await ensureCognitoUserAndGroup({
                  email,
                  role: roleUpper,
                });
              } catch (cogErr) {
                console.error(
                  "⚠️ Cognito sync error for existing bulk user:",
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

            // Sync new user to Cognito
            try {
              await ensureCognitoUserAndGroup({
                email,
                role: roleUpper,
              });
            } catch (cogErr) {
              console.error(
                "⚠️ Cognito sync error for new bulk user:",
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
            "❌ XLSX upload (TEACHER/ADMIN) error:",
            err
          );
          return res.status(500).json({ error: "Failed to import users" });
        } finally {
          if (shouldRelease) client.release();
        }
      }

      // STUDENT / GUARDIAN flow: each row = student + guardian combo
      if (roleUpper === "STUDENT" || roleUpper === "GUARDIAN") {
        const { client, shouldRelease } = await getDbClient(db);
        let pairsInserted = 0;
        let skippedMissingPair = 0;

        try {
          await client.query("BEGIN");
      await client.query("SELECT set_config('app.current_tenant_id', $1, true);", [tenant_id]);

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

            // Sync both to Cognito (non-blocking)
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
                "⚠️ Cognito sync error for student/guardian bulk row:",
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
            "❌ XLSX upload (STUDENT/GUARDIAN) transaction error:",
            err
          );
          return res
            .status(500)
            .json({ error: "Failed to import student/guardian data" });
        } finally {
          if (shouldRelease) client.release();
        }
      }

      return res.status(400).json({ error: "Unsupported role for upload" });
    } catch (err) {
      console.error("❌ Error handling XLSX upload:", err);
      return res.status(500).json({ error: "Server error processing upload" });
    }
  }
);


/**
 * GET /superadmin/students
 * ?tenant_id=...&page=1&limit=10&search=ade
 *
 * List active students for a tenant (used when adding to sections).
 */
router.get("/students", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;
    const { tenant_id, page = 1, limit = 10, search = "" } = req.query;

    if (!tenant_id) {
      return res.status(400).json({ error: "tenant_id is required" });
    }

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
    console.error("❌ Error fetching students:", err);
    return res
      .status(500)
      .json({ error: "Database error fetching students" });
  }
});

/**
 * GET /superadmin/sections/:sectionId
 * ?tenant_id=...
 *
 * Fetch single section details with counts.
 */
router.get("/sections/:sectionId", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;
    const { sectionId } = req.params;
    const { tenant_id } = req.query;

    if (!tenant_id) {
      return res.status(400).json({ error: "tenant_id is required" });
    }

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
    console.error("❌ Error fetching section detail:", err);
    return res
      .status(500)
      .json({ error: "Database error fetching section detail" });
  }
});

/**
 * GET /superadmin/sections/:sectionId/students
 * ?tenant_id=...&page=1&limit=10&search=...
 *
 * List active students in a section.
 */
router.get(
  "/sections/:sectionId/students",
  requireSuperAdmin,
  async (req, res) => {
    try {
      const db = req.db;
      const { sectionId } = req.params;
      const { tenant_id, page = 1, limit = 10, search = "" } = req.query;

      if (!tenant_id) {
        return res.status(400).json({ error: "tenant_id is required" });
      }

      await db.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );

      // Ensure section belongs to this tenant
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
      console.error("❌ Error fetching section students:", err);
      return res
        .status(500)
        .json({ error: "Database error fetching section students" });
    }
  }
);

/**
 * POST /superadmin/sections/:sectionId/students
 * body: { tenant_id, student_id }
 *
 * Enroll a student in a section (or reactivate existing enrollment).
 */
router.post(
  "/sections/:sectionId/students",
  requireSuperAdmin,
  async (req, res) => {
    const db = req.db;
    const { sectionId } = req.params;
    const { tenant_id, student_id } = req.body || {};

    if (!tenant_id || !student_id) {
      return res
        .status(400)
        .json({ error: "tenant_id and student_id are required" });
    }

    const { client, shouldRelease } = await getDbClient(db);

    try {
      await client.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );

      await client.query("BEGIN");

      // Check section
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

      // Check student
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

      // Existing enrollment?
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

      // Insert new enrollment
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
      console.error("❌ Error enrolling student in section:", err);

      if (err.code === "23505") {
        // unique constraint on (tenant_id, section_id, student_id)
        return res.status(409).json({
          error: "Student already enrolled in this section",
        });
      }

      return res
        .status(500)
        .json({ error: "Failed to enroll student in section" });
    } finally {
      if (shouldRelease) client.release();
    }
  }
);


router.get(
  "/students/:studentId/profile",
  requireSuperAdmin,
  async (req, res) => {
    try {
      const db = req.db;
      const { studentId } = req.params;
      const { tenant_id } = req.query;

      if (!tenant_id) {
        return res.status(400).json({ error: "tenant_id is required" });
      }

      await db.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );

      // 1) Core student + user row
      const studentRes = await db.query(
        `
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
          ON u.user_id   = s.user_id
         AND u.tenant_id = s.tenant_id
        WHERE s.student_id = $1
          AND s.tenant_id  = $2
        `,
        [studentId, tenant_id]
      );

      if (studentRes.rowCount === 0) {
        return res.status(404).json({ error: "Student not found" });
      }

      const studentRow = studentRes.rows[0];

      // 2) Guardians
      const guardiansPromise = db.query(
        `
        SELECT
          g.guardian_id,
          g.phone,
          g.address,
          u.user_id,
          u.full_name,
          u.email,
          u.avatar_url
        FROM student_guardians sg
        JOIN guardians g
          ON g.guardian_id = sg.guardian_id
         AND g.tenant_id   = sg.tenant_id
        JOIN users u
          ON u.user_id     = g.user_id
         AND u.tenant_id   = g.tenant_id
        WHERE sg.student_id = $1
          AND sg.tenant_id  = $2
        `,
        [studentId, tenant_id]
      );

      // 3) Enrollments + sections/classes/subjects/teachers
      const enrollmentsPromise = db.query(
        `
        SELECT
          e.enrollment_id,
          e.status,
          e.section_id,
          e.tenant_id,
          sec.code        AS section_code,
          c.class_id,
          c.name          AS class_name,
          c.year_level    AS year_level,
          subj.subject_id,
          subj.name       AS subject_name,
          subj.code       AS subject_code,
          t.user_id       AS teacher_user_id,
          t.full_name     AS teacher_name,
          t.email         AS teacher_email
        FROM enrollments e
        JOIN sections sec
          ON sec.section_id = e.section_id
         AND sec.tenant_id  = e.tenant_id
        JOIN classes c
          ON c.class_id     = sec.class_id
        LEFT JOIN subjects subj
          ON subj.subject_id = c.subject_id
        LEFT JOIN users t
          ON t.user_id       = sec.teacher_user_id
        WHERE e.student_id = $1
          AND e.tenant_id  = $2
        ORDER BY c.year_level, sec.code
        `,
        [studentId, tenant_id]
      );

      // 4) Attendance (raw records)
      const attendancePromise = db.query(
        `
        SELECT
          a.att_id,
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
        WHERE a.student_id = $1
          AND a.tenant_id  = $2
        ORDER BY a.date DESC
        LIMIT 100
        `,
        [studentId, tenant_id]
      );

      // 5) Grades & tasks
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
        WHERE g.student_id = $1
          AND g.tenant_id  = $2
        ORDER BY g.graded_at DESC NULLS LAST
        LIMIT 100
        `,
        [studentId, tenant_id]
      );

      // 6) Health profile (latest)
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
        WHERE student_id = $1
          AND tenant_id  = $2
        ORDER BY updated_at DESC, created_at DESC
        LIMIT 1
        `,
        [studentId, tenant_id]
      );

      // 7) Incident reports for this student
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
        WHERE sir.student_id = $1
          AND sir.tenant_id  = $2
        ORDER BY sir.incident_date DESC, sir.created_at DESC
        LIMIT 100
        `,
        [studentId, tenant_id]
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

      // 🔴 NEW: compress attendance BY DAY so that
      //  - any PRESENT that day → status = PRESENT
      //  - else any ABSENT      → status = ABSENT
      //  - else EXCUSED / LATE / UNKNOWN
      const byDay = {};

      for (const row of attendanceRes.rows) {
        const rawDate = row.date;
        const dateKey =
          rawDate instanceof Date
            ? rawDate.toISOString().slice(0, 10)
            : String(rawDate); // 'YYYY-MM-DD'

        if (!byDay[dateKey]) {
          byDay[dateKey] = {
            date: dateKey,
            // flags for deciding day-level status
            hasPresent: false,
            hasAbsent: false,
            hasExcused: false,
            hasLate: false,
          };
        }

        const day = byDay[dateKey];
        const status = (row.status || "").toUpperCase();

        switch (status) {
          case "PRESENT":
            day.hasPresent = true;
            break;
          case "ABSENT":
            day.hasAbsent = true;
            break;
          case "EXCUSED":
            day.hasExcused = true;
            break;
          case "LATE":
            day.hasLate = true;
            break;
          default:
            break;
        }
      }

      const attendanceByDay = Object.values(byDay)
        .map((day) => {
          let status = "UNKNOWN";
          if (day.hasPresent) status = "PRESENT";
          else if (day.hasAbsent) status = "ABSENT";
          else if (day.hasExcused) status = "EXCUSED";
          else if (day.hasLate) status = "LATE";

          return {
            date: day.date,
            status,   // 👈 this is what StudentProfile counts for the pie chart
          };
        })
        .sort((a, b) => a.date.localeCompare(b.date));

      return res.json({
        student: studentRow,
        guardians: guardiansRes.rows,
        enrollments: enrollmentsRes.rows,
        // ⬇️ front-end still reads `attendance`, but now it’s 1 row per day
        attendance: attendanceByDay,
        // optional: keep raw rows if you ever need them
        attendance_raw: attendanceRes.rows,
        grades: gradesRes.rows,
        health_profile: healthProfileRes.rows[0] || null,
        incident_reports: incidentsRes.rows,
      });
    } catch (err) {
      console.error("❌ Error fetching student profile:", err);
      return res
        .status(500)
        .json({ error: "Database error fetching student profile" });
    }
  }
);



/**
 * GET /superadmin/users/:userId/profile
 * ?tenant_id=... or ?tenantId=...
 *
 * Unified profile loader for any user role:
 *  - STUDENT  -> student deep profile + health + incidents + attendance summary
 *  - GUARDIAN -> guardian + children + attendance summary + etc
 *  - TEACHER  -> teacher sections + stats
 *  - Others   -> basic user info
 *
 * For STUDENT & GUARDIAN:
 *  - attendance_raw: raw attendance rows from DB
 *  - attendance: ONE RECORD PER DAY (for existing pie chart)
 *  - attendance_summary_by_day: structured summary
 */
router.get(
  "/users/:userId/profile",
  requireSuperAdmin,
  async (req, res) => {
    const db = req.db;
    const { userId } = req.params;

    // Accept both tenant_id and tenantId from query
    const tenantId = req.query.tenant_id || req.query.tenantId || null;

    try {
      if (!tenantId) {
        return res.status(400).json({ error: "tenant_id is required" });
      }

      // Set tenant context (for RLS / triggers)
      await db.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenantId]
      );

      // 1) Load core user row
      const userRes = await db.query(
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

      if (userRes.rowCount === 0) {
        return res.status(404).json({ error: "User not found for tenant" });
      }

      const user = userRes.rows[0];
      const roleUpper = (user.role || "").toUpperCase();

      //
      // 2) Branch by role
      //

      // ---------- STUDENT ----------
      if (roleUpper === "STUDENT") {
        // Find the student's row from user_id
        const studentRes = await db.query(
          `
          SELECT
            s.student_id,
            s.tenant_id,
            s.student_no,
            s.year_level,
            s.active
          FROM students s
          WHERE s.user_id = $1
            AND s.tenant_id = $2
          `,
          [userId, tenantId]
        );

        if (studentRes.rowCount === 0) {
          // No student record yet; return basic info
          return res.json({
            user,
            role: roleUpper,
            student: null,
            guardians: [],
            enrollments: [],
            attendance_raw: [],
            attendance: [],
            attendance_summary_by_day: [],
            grades: [],
            health_profile: null,
            incident_reports: [],
          });
        }

        const student = studentRes.rows[0];
        const studentId = student.student_id;

        // Guardians
        const guardiansPromise = db.query(
          `
          SELECT
            g.guardian_id,
            g.phone,
            g.address,
            u.user_id,
            u.full_name,
            u.email,
            u.avatar_url
          FROM student_guardians sg
          JOIN guardians g
            ON g.guardian_id = sg.guardian_id
           AND g.tenant_id   = sg.tenant_id
          JOIN users u
            ON u.user_id     = g.user_id
           AND u.tenant_id   = g.tenant_id
          WHERE sg.student_id = $1
            AND sg.tenant_id  = $2
          `,
          [studentId, tenantId]
        );

        // Enrollments + classes + subjects + teacher
        const enrollmentsPromise = db.query(
          `
          SELECT
            e.enrollment_id,
            e.status,
            e.section_id,
            e.tenant_id,
            sec.code        AS section_code,
            c.class_id,
            c.name          AS class_name,
            c.year_level    AS year_level,
            subj.subject_id,
            subj.name       AS subject_name,
            subj.code       AS subject_code,
            t.user_id       AS teacher_user_id,
            t.full_name     AS teacher_name,
            t.email         AS teacher_email
          FROM enrollments e
          JOIN sections sec
            ON sec.section_id = e.section_id
           AND sec.tenant_id  = e.tenant_id
          JOIN classes c
            ON c.class_id     = sec.class_id
          LEFT JOIN subjects subj
            ON subj.subject_id = c.subject_id
          LEFT JOIN users t
            ON t.user_id       = sec.teacher_user_id
          WHERE e.student_id = $1
            AND e.tenant_id  = $2
          ORDER BY c.year_level, sec.code
          `,
          [studentId, tenantId]
        );

        // Attendance (raw records for that student)
        const attendancePromise = db.query(
          `
          SELECT
            a.att_id,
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
          WHERE a.student_id = $1
            AND a.tenant_id  = $2
          ORDER BY a.date DESC, a.updated_at DESC
          LIMIT 200
          `,
          [studentId, tenantId]
        );

        // Grades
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
          WHERE g.student_id = $1
            AND g.tenant_id  = $2
          ORDER BY g.graded_at DESC NULLS LAST
          LIMIT 100
          `,
          [studentId, tenantId]
        );

        // Health profile (latest)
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
          WHERE student_id = $1
            AND tenant_id  = $2
          ORDER BY updated_at DESC, created_at DESC
          LIMIT 1
          `,
          [studentId, tenantId]
        );

        // Incident reports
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
          WHERE sir.student_id = $1
            AND sir.tenant_id  = $2
          ORDER BY sir.incident_date DESC, sir.created_at DESC
          LIMIT 100
          `,
          [studentId, tenantId]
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

        const rawAttendance = attendanceRes.rows || [];
        const attendanceSummaryByDay = buildAttendanceSummaryByDay(
          rawAttendance
        );
        const attendanceCollapsed = collapseAttendanceToOneRowPerDay(
          rawAttendance
        );

        return res.json({
          user,
          role: roleUpper,
          student,
          guardians: guardiansRes.rows,
          enrollments: enrollmentsRes.rows,
          // 👇 raw rows still available if you ever need per-block view later
          attendance_raw: rawAttendance,
          // 👇 ONE ROW PER DAY, with status already resolved (PRESENT beats ABSENT)
          attendance: attendanceCollapsed,
          // 👇 detailed per-day summary for analytics/pie charts etc.
          attendance_summary_by_day: attendanceSummaryByDay,
          grades: gradesRes.rows,
          health_profile: healthProfileRes.rows[0] || null,
          incident_reports: incidentsRes.rows,
        });
      }

      // ---------- GUARDIAN ----------
      if (roleUpper === "GUARDIAN") {
        const guardianRes = await db.query(
          `
          SELECT
            guardian_id,
            tenant_id,
            user_id,
            phone,
            address,
            occupation,
            created_at,
            updated_at
          FROM guardians
          WHERE user_id = $1
            AND tenant_id = $2
          `,
          [userId, tenantId]
        );

        if (guardianRes.rowCount === 0) {
          return res.json({
            user,
            role: roleUpper,
            guardian: null,
            students: [],
            enrollments: [],
            attendance_raw: [],
            attendance: [],
            attendance_summary_by_day: [],
            grades: [],
            health_profiles: [],
            incident_reports: [],
          });
        }

        const guardian = guardianRes.rows[0];
        const guardianId = guardian.guardian_id;

        // Children
        const studentsPromise = db.query(
          `
          SELECT
            s.student_id,
            s.tenant_id,
            s.student_no,
            s.year_level,
            s.active,
            u.user_id,
            u.full_name,
            u.email,
            u.avatar_url
          FROM student_guardians sg
          JOIN students s
            ON s.student_id = sg.student_id
           AND s.tenant_id  = sg.tenant_id
          JOIN users u
            ON u.user_id    = s.user_id
           AND u.tenant_id  = s.tenant_id
          WHERE sg.guardian_id = $1
            AND sg.tenant_id  = $2
          ORDER BY u.full_name
          `,
          [guardianId, tenantId]
        );

        // Enrollments for all children
        const enrollmentsPromise = db.query(
          `
          SELECT
            e.enrollment_id,
            e.status,
            e.section_id,
            e.tenant_id,
            s.student_id,
            stu_u.full_name   AS student_full_name,
            c.name            AS class_name,
            c.year_level      AS year_level,
            subj.name         AS subject_name,
            sec.code          AS section_code,
            t.full_name       AS teacher_name
          FROM student_guardians sg
          JOIN students s
            ON s.student_id = sg.student_id
           AND s.tenant_id  = sg.tenant_id
          JOIN users stu_u
            ON stu_u.user_id    = s.user_id
           AND stu_u.tenant_id  = s.tenant_id
          JOIN enrollments e
            ON e.student_id = s.student_id
           AND e.tenant_id  = s.tenant_id
          JOIN sections sec
            ON sec.section_id = e.section_id
           AND sec.tenant_id  = e.tenant_id
          JOIN classes c
            ON c.class_id     = sec.class_id
          LEFT JOIN subjects subj
            ON subj.subject_id = c.subject_id
          LEFT JOIN users t
            ON t.user_id       = sec.teacher_user_id
          WHERE sg.guardian_id = $1
            AND sg.tenant_id   = $2
          ORDER BY c.year_level, sec.code, stu_u.full_name
          `,
          [guardianId, tenantId]
        );

        // Attendance for all children
        const attendancePromise = db.query(
          `
          SELECT
            a.att_id,
            a.date,
            a.status,
            a.section_id,
            sec.code          AS section_code,
            c.name            AS class_name,
            stu_u.full_name   AS student_full_name
          FROM student_guardians sg
          JOIN students s
            ON s.student_id = sg.student_id
           AND s.tenant_id  = sg.tenant_id
          JOIN users stu_u
            ON stu_u.user_id   = s.user_id
           AND stu_u.tenant_id = s.tenant_id
          JOIN attendance a
            ON a.student_id = s.student_id
           AND a.tenant_id  = s.tenant_id
          JOIN sections sec
            ON sec.section_id = a.section_id
           AND sec.tenant_id  = a.tenant_id
          JOIN classes c
            ON c.class_id     = sec.class_id
          WHERE sg.guardian_id = $1
            AND sg.tenant_id   = $2
          ORDER BY a.date DESC, a.updated_at DESC
          LIMIT 200
          `,
          [guardianId, tenantId]
        );

        // Grades for all children
        const gradesPromise = db.query(
          `
          SELECT
            g.grade_id,
            g.score_raw,
            g.score_scaled,
            g.graded_at,
            g.feedback,
            t.task_id,
            t.title             AS task_title,
            t.type              AS task_type,
            t.weight,
            t.due_at,
            sec.section_id,
            sec.code            AS section_code,
            c.class_id,
            c.name              AS class_name,
            subj.subject_id,
            subj.name           AS subject_name,
            subj.code           AS subject_code,
            teacher.user_id     AS teacher_user_id,
            teacher.full_name   AS teacher_name,
            teacher.email       AS teacher_email,
            stu_u.full_name     AS student_full_name
          FROM student_guardians sg
          JOIN students s
            ON s.student_id = sg.student_id
           AND s.tenant_id  = sg.tenant_id
          JOIN users stu_u
            ON stu_u.user_id   = s.user_id
           AND stu_u.tenant_id = s.tenant_id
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
          WHERE sg.guardian_id = $1
            AND sg.tenant_id   = $2
          ORDER BY g.graded_at DESC NULLS LAST
          LIMIT 100
          `,
          [guardianId, tenantId]
        );

        // Health profiles for all children
        const healthProfilesPromise = db.query(
          `
          SELECT
            shp.health_id,
            shp.tenant_id,
            shp.student_id,
            shp.medical_conditions,
            shp.medications,
            shp.allergies,
            shp.blood_group,
            shp.genotype,
            shp.notes,
            shp.created_at,
            shp.updated_at,
            stu_u.full_name AS student_full_name
          FROM student_guardians sg
          JOIN student_health_profiles shp
            ON shp.student_id = sg.student_id
           AND shp.tenant_id  = sg.tenant_id
          JOIN students s
            ON s.student_id   = sg.student_id
           AND s.tenant_id    = sg.tenant_id
          JOIN users stu_u
            ON stu_u.user_id   = s.user_id
           AND stu_u.tenant_id = s.tenant_id
          WHERE sg.guardian_id = $1
            AND sg.tenant_id   = $2
          ORDER BY shp.updated_at DESC, shp.created_at DESC
          `,
          [guardianId, tenantId]
        );

        // Incident reports for all children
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
            stu_u.full_name     AS student_full_name,
            recorder.user_id    AS recorded_by_user_id,
            recorder.full_name  AS recorded_by_name,
            recorder.email      AS recorded_by_email
          FROM student_guardians sg
          JOIN students s
            ON s.student_id = sg.student_id
           AND s.tenant_id  = sg.tenant_id
          JOIN users stu_u
            ON stu_u.user_id   = s.user_id
           AND stu_u.tenant_id = s.tenant_id
          JOIN student_incident_reports sir
            ON sir.student_id = s.student_id
           AND sir.tenant_id  = s.tenant_id
          LEFT JOIN users recorder
            ON recorder.user_id   = sir.recorded_by_user_id
           AND recorder.tenant_id = sir.tenant_id
          WHERE sg.guardian_id = $1
            AND sg.tenant_id   = $2
          ORDER BY sir.incident_date DESC, sir.created_at DESC
          LIMIT 200
          `,
          [guardianId, tenantId]
        );

        const [
          studentsRes,
          enrollmentsRes,
          attendanceRes,
          gradesRes,
          healthProfilesRes,
          incidentsRes,
        ] = await Promise.all([
          studentsPromise,
          enrollmentsPromise,
          attendancePromise,
          gradesPromise,
          healthProfilesPromise,
          incidentsPromise,
        ]);

        const rawAttendance = attendanceRes.rows || [];
        const attendanceSummaryByDay = buildAttendanceSummaryByDay(
          rawAttendance
        );
        const attendanceCollapsed = collapseAttendanceToOneRowPerDay(
          rawAttendance
        );

        return res.json({
          user,
          role: roleUpper,
          guardian,
          students: studentsRes.rows,
          enrollments: enrollmentsRes.rows,
          attendance_raw: rawAttendance,
          attendance: attendanceCollapsed,
          attendance_summary_by_day: attendanceSummaryByDay,
          grades: gradesRes.rows,
          health_profiles: healthProfilesRes.rows,
          incident_reports: incidentsRes.rows,
        });
      }

      // ---------- TEACHER ----------
      if (roleUpper === "TEACHER") {
        const sectionsRes = await db.query(
          `
          SELECT
            sec.section_id,
            sec.code          AS section_code,
            c.class_id,
            c.name            AS class_name,
            c.year_level      AS year_level,
            subj.subject_id,
            subj.name         AS subject_name,
            subj.code         AS subject_code,
            COUNT(DISTINCT e.student_id) AS student_count
          FROM sections sec
          JOIN classes c
            ON c.class_id = sec.class_id
          LEFT JOIN subjects subj
            ON subj.subject_id = c.subject_id
          LEFT JOIN enrollments e
            ON e.section_id = sec.section_id
           AND e.tenant_id  = sec.tenant_id
           AND e.status     = 'ACTIVE'
          WHERE sec.tenant_id      = $1
            AND sec.teacher_user_id = $2
          GROUP BY
            sec.section_id,
            sec.code,
            c.class_id,
            c.name,
            c.year_level,
            subj.subject_id,
            subj.name,
            subj.code
          ORDER BY c.year_level, sec.code
          `,
          [tenantId, userId]
        );

        const sections = sectionsRes.rows || [];
        const totalSections = sections.length;
        const totalStudents = sections.reduce(
          (sum, s) => sum + Number(s.student_count || 0),
          0
        );

        return res.json({
          user,
          role: roleUpper,
          sections,
          stats: {
            total_sections: totalSections,
            total_students: totalStudents,
          },
        });
      }

      // ---------- Other roles (ADMIN, SCHOOLADMIN, etc.) ----------
      return res.json({
        user,
        role: roleUpper,
      });
    } catch (err) {
      console.error("❌ Error fetching user profile:", err);
      return res.status(500).json({ error: "Failed to load user profile" });
    }
  }
);




/**
 * GET /superadmin/classes
 * ?tenant_id=...
 *
 * List classes (course shells) for a tenant so we can attach sections to them.
 */
router.get("/classes", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;
    const { tenant_id } = req.query;

    if (!tenant_id) {
      return res.status(400).json({ error: "tenant_id is required" });
    }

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
    console.error("❌ Error fetching classes:", err);
    return res.status(500).json({ error: "Database error fetching classes" });
  }
});

/**
 * GET /superadmin/global-subjects
 *
 * Global subject list (NERDC, IGCSE, PYP, MYP, DP, A Level, etc.)
 * Built from subjects + curriculums ONLY (ignores tenants),
 * returning one canonical subject per (curriculum, subject_code, subject_name).
 *
 * Optional: ?curriculum_id=... to filter to a specific curriculum.
 */
router.get("/global-subjects", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;
    const { curriculum_id } = req.query;

    const params = [];
    let whereClause = "";

    if (curriculum_id) {
      whereClause = "WHERE c.curriculum_id = $1";
      params.push(curriculum_id);
    }

    /**
     * DISTINCT ON ensures we only get one row per logical subject,
     * even if that subject exists for multiple tenants.
     */
    const sql = `
      SELECT DISTINCT ON (c.name, c.version, s.code, s.name)
        s.subject_id,
        s.code AS code,
        s.name AS name,
        c.curriculum_id,
        c.name   AS curriculum_name,
        c.version AS curriculum_version
      FROM subjects s
      JOIN curriculums c
        ON s.curriculum_id = c.curriculum_id
      ${whereClause}
      ORDER BY
        c.name,
        c.version,
        s.code,
        s.name,
        s.subject_id
    `;

    const result = await db.query(sql, params);
    return res.json(result.rows);
  } catch (err) {
    console.error("❌ Error fetching global subjects:", err);
    return res
      .status(500)
      .json({ error: "Database error fetching global subjects" });
  }
});

/**
 * GET /superadmin/sections/:sectionId/timetable
 * ?tenant_id=...
 *
 * Return timetable blocks for a section as:
 * {
 *   tenant_id,
 *   section_id,
 *   blocksByDay: {
 *     "1": [1,2,3], // Mon B1,B2,B3
 *     "2": [1,4],   // Tue B1,B4
 *     ...
 *   }
 * }
 */
router.get(
  "/sections/:sectionId/timetable",
  requireSuperAdmin,
  async (req, res) => {
    try {
      const db = req.db;
      const { sectionId } = req.params;
      const { tenant_id } = req.query;

      if (!tenant_id) {
        return res.status(400).json({ error: "tenant_id is required" });
      }

      // RLS / context
      await db.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );

      // Ensure section exists for this tenant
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
        const dayKey = String(row.day_of_week); // "1".."7"
        if (!blocksByDay[dayKey]) blocksByDay[dayKey] = [];
        blocksByDay[dayKey].push(row.block_number);
      }

      return res.json({
        tenant_id,
        section_id: sectionId,
        blocksByDay,
      });
    } catch (err) {
      console.error("❌ Error fetching section timetable:", err);
      return res
        .status(500)
        .json({ error: "Database error fetching section timetable" });
    }
  }
);

/**
 * PUT /superadmin/sections/:sectionId/timetable
 * body: {
 *   tenant_id: string,
 *   blocksByDay: {
 *     "1": [1,2,3], // Mon
 *     "2": [1,4],   // Tue
 *     ...
 *   }
 * }
 *
 * Replaces the timetable for this section with the provided blocks.
 */
router.put(
  "/sections/:sectionId/timetable",
  requireSuperAdmin,
  async (req, res) => {
    const db = req.db;
    const { sectionId } = req.params;
    let { tenant_id, blocksByDay } = req.body || {};

    if (!tenant_id) {
      return res.status(400).json({ error: "tenant_id is required" });
    }

    if (!blocksByDay || typeof blocksByDay !== "object") {
      return res
        .status(400)
        .json({ error: "blocksByDay object is required in request body" });
    }

    const { client, shouldRelease } = await getDbClient(db);

    try {
      await client.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );
      await client.query("BEGIN");

      // Ensure section exists for this tenant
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

      // Wipe existing timetable for this section
      await client.query(
        `
        DELETE FROM section_timetables
        WHERE tenant_id = $1
          AND section_id = $2
        `,
        [tenant_id, sectionId]
      );

      // Build new rows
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
      console.error("❌ Error saving section timetable:", err);
      return res
        .status(500)
        .json({ error: "Failed to save section timetable" });
    } finally {
      if (shouldRelease) client.release();
    }
  }
);


/**
 * GET /superadmin/sections
 * ?tenant_id=...&page=1&limit=10&search=...
 *
 * List sections for a tenant with class, subject, teacher, and student count.
 */
router.get("/sections", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;
    const { tenant_id, page = 1, limit = 10, search = "" } = req.query;

    if (!tenant_id) {
      return res.status(400).json({ error: "tenant_id is required" });
    }

    // Make sure RLS policies (if any) see the correct tenant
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
    console.error(
      "❌ Error fetching sections:",
      err.code,
      err.message,
      err.detail
    );
    return res
      .status(500)
      .json({ error: err.message || "Database error fetching sections" });
  }
});

/**
 * POST /superadmin/sections
 * body: {
 *   tenant_id,
 *   class_id?,
 *   code,
 *   teacher_user_id,
 *   year_level,
 *   subject_id?,
 *   timetable_blocks?: [
 *     { day_of_week: 1-7, block_number: 1-n },
 *     ...
 *   ]
 * }
 *
 * Create a new section (e.g. G6A, G6-MATH-A) linked to a class and teacher.
 * Also optionally attach timetable blocks for the section.
 *
 * Assumes a table like:
 *   CREATE TABLE section_timetables (
 *     timetable_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 *     tenant_id      UUID NOT NULL,
 *     section_id     UUID NOT NULL REFERENCES sections(section_id) ON DELETE CASCADE,
 *     day_of_week    SMALLINT NOT NULL, -- 1=Mon .. 7=Sun
 *     block_number   SMALLINT NOT NULL,
 *     UNIQUE (tenant_id, section_id, day_of_week, block_number)
 *   );
 */
router.post("/sections", requireSuperAdmin, async (req, res) => {
  const db = req.db;

  let {
    tenant_id,
    class_id,
    code,
    teacher_user_id,
    year_level,
    subject_id,
    timetable_blocks,
  } = req.body || {};

  console.log("▶ POST /superadmin/sections body:", req.body);

  try {
    if (!tenant_id || !code || !teacher_user_id) {
      return res.status(400).json({
        error: "tenant_id, code, and teacher_user_id are required",
      });
    }

    // Normalise + basic validation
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
      subject_id = null; // Homeroom
    }

    // Normalise timetable_blocks to a clean array of { day_of_week, block_number }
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
            `Row ${idx + 1}: day_of_week must be an integer between 1 (Mon) and 7 (Sun)`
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

    const { client, shouldRelease } = await getDbClient(db);

    try {
      await client.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );
      await client.query("BEGIN");

      // Verify teacher belongs to same tenant and is a TEACHER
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

      // Enforce UNIQUE (tenant_id, code)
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

      //
      // Resolve or create class for this section
      //
      if (!class_id) {
        if (subject_id) {
          // Subject-based class: "<year_level> - <SUBJCODE>"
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
          // Homeroom class: "<year_level> Homeroom" (subject_id = NULL)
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
        // If explicit class_id provided, verify it belongs to tenant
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

      //
      // Insert section
      //
      const sectionInsert = await client.query(
        `
        INSERT INTO sections (tenant_id, class_id, teacher_user_id, code)
        VALUES ($1, $2, $3, $4)
        RETURNING section_id, tenant_id, class_id, teacher_user_id, code
        `,
        [tenant_id, class_id, teacher_user_id, code]
      );

      const section = sectionInsert.rows[0];

      //
      // Insert timetable blocks (if any)
      //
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
        "❌ Error creating section (with timetable):",
        err.code,
        err.message,
        err.detail
      );
      return res.status(500).json({
        error: err.message || "Failed to create section",
      });
    } finally {
      if (shouldRelease) client.release();
    }
  } catch (outerErr) {
    console.error("❌ Outer error creating section:", outerErr);
    return res
      .status(500)
      .json({ error: outerErr.message || "Failed to create section" });
  }
});

/**
 * GET /superadmin/period-templates
 * ?tenant_id=...&academic_year=...
 *
 * Returns all period templates (blocks) for a tenant + academic year.
 * These define the block names + start/end times (e.g. B1..B8).
 */
router.get(
  "/period-templates",
  requireSuperAdmin,
  async (req, res) => {
    try {
      const db = req.db;
      const { tenant_id, academic_year } = req.query;

      if (!tenant_id) {
        return res.status(400).json({ error: "tenant_id is required" });
      }
      if (!academic_year || String(academic_year).trim() === "") {
        return res.status(400).json({
          error: "academic_year is required (e.g. 2024/2025)",
        });
      }

      // RLS / context (if used)
      await db.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );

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
      console.error("❌ Error fetching period templates:", err);
      return res
        .status(500)
        .json({ error: "Database error fetching period templates" });
    }
  }
);

/**
 * GET /superadmin/teachers/:userId/timetable
 * ?tenant_id=...
 *
 * Returns all timetable blocks for a teacher across their sections.
 */
router.get(
  "/teachers/:userId/timetable",
  requireSuperAdmin,
  async (req, res) => {
    const db = req.db;
    const { userId } = req.params;
    const { tenant_id } = req.query;

    if (!tenant_id) {
      return res.status(400).json({ error: "tenant_id is required" });
    }

    try {
      // RLS / tenant context
      await db.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenant_id]
      );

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
      console.error("❌ Error fetching teacher timetable:", err);
      return res.status(500).json({ error: "Failed to load teacher timetable" });
    }
  }
);

// GET /superadmin/students/:studentId/timetable?tenant_id=...
router.get(
  "/students/:studentId/timetable",
  requireSuperAdmin,
  async (req, res) => {
    const db = req.db;
    const { studentId } = req.params;
    const { tenant_id: tenantId } = req.query;

    if (!tenantId) {
      return res
        .status(400)
        .json({ error: "tenant_id query param is required" });
    }

    try {
      // Set tenant context (for RLS, etc.)
      await db.query(
        "SELECT set_config('app.current_tenant_id', $1, false);",
        [tenantId]
      );

      // 1) Basic student info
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
        [tenantId, studentId]
      );

      if (studentResult.rowCount === 0) {
        return res.status(404).json({ error: "Student not found" });
      }

      const student = studentResult.rows[0];

      // 2) Timetable items for this student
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
        [tenantId, studentId]
      );

      return res.json({
        student,
        items: timetableResult.rows,
      });
    } catch (err) {
      console.error(
        "GET /students/:studentId/timetable error:",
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
 * PUT /superadmin/period-templates
 * body: {
 *   tenant_id: string,
 *   academic_year: string,
 *   templates: [
 *     {
 *       name: string,          // e.g. "Block 1", "Break"
 *       display_order: number, // 1..N (maps to block_number)
 *       start_time: string,    // "08:00" or "08:00:00"
 *       end_time: string,      // "08:45" or "08:45:00"
 *       is_break?: boolean
 *     },
 *     ...
 *   ]
 * }
 *
 * Replaces all school_period_templates for that tenant + academic_year.
 */
router.put(
  "/period-templates",
  requireSuperAdmin,
  async (req, res) => {
    const db = req.db;
    let { tenant_id, academic_year, templates } = req.body || {};

    try {
      if (!tenant_id) {
        return res.status(400).json({ error: "tenant_id is required" });
      }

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

      // Clean + validate payload
      const cleaned = [];
      const seenOrders = new Set();
      const errors = [];

      templates.forEach((raw, idx) => {
        if (!raw) return;

        let {
          name,
          display_order,
          start_time,
          end_time,
          is_break,
        } = raw;

        name = String(name || "").trim();
        const order =
          typeof display_order === "number"
            ? display_order
            : parseInt(String(display_order || "").trim(), 10);

        const start = String(start_time || "").trim();
        const end = String(end_time || "").trim();
        const breakFlag = Boolean(is_break);

        if (!name) {
          errors.push(
            `Row ${idx + 1}: name is required (e.g. "Block 1")`
          );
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

      const { client, shouldRelease } = await getDbClient(db);

      try {
        await client.query(
          "SELECT set_config('app.current_tenant_id', $1, false);",
          [tenant_id]
        );
        await client.query("BEGIN");

        // Remove existing templates for this tenant + academic year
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

        // Return the fresh list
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
          "❌ Error saving period templates:",
          err.code,
          err.message,
          err.detail
        );

        if (err.code === "23505") {
          // UNIQUE (tenant_id, academic_year, display_order) or (tenant_id, academic_year, name)
          return res.status(409).json({
            error:
              "Duplicate period display_order or name for this tenant and academic year",
          });
        }

        return res
          .status(500)
          .json({ error: "Failed to save period templates" });
      } finally {
        if (shouldRelease) client.release();
      }
    } catch (outerErr) {
      console.error("❌ Outer error saving period templates:", outerErr);
      return res.status(500).json({
        error:
          outerErr.message || "Failed to save period templates",
      });
    }
  }
);


/**
 * DELETE /superadmin/sections/:sectionId
 *
 * Hard-delete a section. If FKs block deletion, return friendly message.
 */
router.delete("/sections/:sectionId", requireSuperAdmin, async (req, res) => {
  const db = req.db;
  const { sectionId } = req.params;

  try {
    const result = await db.query(
      `
        DELETE FROM sections
        WHERE section_id = $1
        RETURNING section_id, code
        `,
      [sectionId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Section not found" });
    }

    return res.json({
      success: true,
      message: `Section ${result.rows[0].code} deleted`,
    });
  } catch (err) {
    console.error("❌ Error deleting section:", err);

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
