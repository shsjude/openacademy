// routes/superadmin.js
import express from "express";
import { requireSuperAdmin } from "../middleware/authMiddleware.js";
import multer from "multer";
import xlsx from "xlsx";

const router = express.Router();

const upload = multer({ storage: multer.memoryStorage() });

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
 */
router.delete("/tenants/:tenantId", requireSuperAdmin, async (req, res) => {
  const { tenantId } = req.params;
  const db = req.db;
  const client = await db.connect();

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

    // 1) Activity/grades/submissions/enrollments/etc.
    await client.query("DELETE FROM attendance WHERE tenant_id = $1;", [
      tenantId,
    ]);
    await client.query("DELETE FROM submissions WHERE tenant_id = $1;", [
      tenantId,
    ]);
    await client.query("DELETE FROM grades WHERE tenant_id = $1;", [tenantId]);
    await client.query("DELETE FROM enrollments WHERE tenant_id = $1;", [
      tenantId,
    ]);
    await client.query("DELETE FROM unit_standards WHERE tenant_id = $1;", [
      tenantId,
    ]);
    await client.query("DELETE FROM units WHERE tenant_id = $1;", [tenantId]);
    await client.query("DELETE FROM tasks WHERE tenant_id = $1;", [tenantId]);
    await client.query("DELETE FROM student_guardians WHERE tenant_id = $1;", [
      tenantId,
    ]);
    await client.query("DELETE FROM files WHERE tenant_id = $1;", [tenantId]);

    // 2) Guardians/students (after join tables gone)
    await client.query("DELETE FROM guardians WHERE tenant_id = $1;", [
      tenantId,
    ]);
    await client.query("DELETE FROM students WHERE tenant_id = $1;", [
      tenantId,
    ]);

    // 3) Class structure & curriculum
    await client.query("DELETE FROM sections WHERE tenant_id = $1;", [
      tenantId,
    ]);
    await client.query("DELETE FROM classes WHERE tenant_id = $1;", [tenantId]);
    await client.query("DELETE FROM strands WHERE tenant_id = $1;", [tenantId]);
    await client.query("DELETE FROM standards WHERE tenant_id = $1;", [
      tenantId,
    ]);
    await client.query("DELETE FROM subjects WHERE tenant_id = $1;", [
      tenantId,
    ]);
    await client.query("DELETE FROM curriculums WHERE tenant_id = $1;", [
      tenantId,
    ]);

    // 4) Users for that tenant
    await client.query("DELETE FROM users WHERE tenant_id = $1;", [tenantId]);

    // 5) Finally, remove tenant row
    await client.query("DELETE FROM tenants WHERE tenant_id = $1;", [tenantId]);

    await client.query("COMMIT");

    return res.json({
      success: true,
      message: `Tenant '${tenant.name}' (${tenant.code}) deleted`,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Error deleting tenant:", err);
    return res.status(500).json({ error: "Failed to delete tenant" });
  } finally {
    client.release();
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
 */
router.get("/users", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;
    const { tenant_id, role, page = 1, limit = 10, search = "" } = req.query;

    if (!tenant_id || !role) {
      return res
        .status(400)
        .json({ error: "tenant_id and role query params are required" });
    }

    const offset = (page - 1) * limit;
    const searchQuery = `%${search.toLowerCase()}%`;

    const result = await db.query(
      `
      SELECT 
        user_id,
        full_name,
        email,
        role,
        is_active,
        created_at
      FROM users
      WHERE tenant_id = $1
        AND role = $2
        AND (
            LOWER(full_name) LIKE $3
            OR LOWER(email) LIKE $3
        )
      ORDER BY created_at DESC
      LIMIT $4 OFFSET $5
      `,
      [tenant_id, role.toUpperCase(), searchQuery, limit, offset]
    );

    const countRes = await db.query(
      `
      SELECT COUNT(*) AS total
      FROM users
      WHERE tenant_id = $1
        AND role = $2
        AND (
            LOWER(full_name) LIKE $3
            OR LOWER(email) LIKE $3
        )
      `,
      [tenant_id, role.toUpperCase(), searchQuery]
    );

    const total = Number(countRes.rows[0].total);
    const totalPages = Math.ceil(total / limit);

    return res.json({
      items: result.rows,
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages,
    });
  } catch (err) {
    console.error("❌ Error fetching paginated users:", err);
    res.status(500).json({ error: "Database error" });
  }
});

/**
 * POST /superadmin/users/create
 * body: { tenant_id, role, email, first_name, last_name }
 * TEACHER flow and simple users
 */
router.post("/users/create", requireSuperAdmin, async (req, res) => {
  try {
    const db = req.db;
    const { tenant_id, role, email, first_name, last_name } = req.body;

    if (!tenant_id || !role || !email) {
      return res.status(400).json({
        error: "tenant_id, role, and email are required",
      });
    }

    const roleUpper = String(role).trim().toUpperCase();
    const emailLower = email.toLowerCase().trim();
    const first = first_name?.trim() || "";
    const last = last_name?.trim() || "";
    const fullName = `${first} ${last}`.trim() || emailLower;

    // Check duplicate
    const exists = await db.query(
      "SELECT 1 FROM users WHERE tenant_id = $1 AND email = $2",
      [tenant_id, emailLower]
    );

    if (exists.rowCount > 0) {
      return res.status(409).json({ error: "Email already exists" });
    }

    const insert = await db.query(
      `
      INSERT INTO users (tenant_id, email, first_name, last_name, full_name, role)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING user_id, full_name, email, role, is_active, created_at
      `,
      [tenant_id, emailLower, first, last, fullName, roleUpper]
    );

    return res.json(insert.rows[0]);
  } catch (err) {
    console.error("❌ Error creating user:", err);
    res.status(500).json({ error: "Failed to create user" });
  }
});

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
router.patch(
  "/users/:userId/active",
  requireSuperAdmin,
  async (req, res) => {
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

    const client = await db.connect();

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

          console.log(
            "▶ Guardians linked to this student:",
            guardianRes.rows
          );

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
      client.release();
    }
  }
);

/**
 * DELETE /superadmin/users/:userId
 * Hard-delete user. If FKs block deletion, we return a friendly message.
 */
router.delete("/users/:userId", requireSuperAdmin, async (req, res) => {
  const db = req.db;
  const { userId } = req.params;

  try {
    const result = await db.query(
      "DELETE FROM users WHERE user_id = $1 RETURNING user_id, email, full_name",
      [userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.json({
      success: true,
      message: `User ${result.rows[0].email} deleted`,
    });
  } catch (err) {
    console.error("❌ Error deleting user:", err);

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
          // don't override existing role if it's something else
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
          // keep any existing role (e.g. TEACHER) to avoid breaking their login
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
 *   role: 'TEACHER' | 'STUDENT' | 'GUARDIAN'
 *   file: Excel file
 *
 * TEACHER: old behavior (just users)
 * STUDENT / GUARDIAN: each row = student + guardian combo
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

      // TEACHER flow: original implementation (users only)
      if (roleUpper === "TEACHER") {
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
          }

          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK");
          console.error("❌ XLSX upload (TEACHER) transaction error:", err);
          return res.status(500).json({ error: "Failed to import users" });
        } finally {
          client.release();
        }

        return res.json({
          success: true,
          summary: {
            totalRows: rows.length,
            inserted,
            skippedExisting,
            skippedMissingEmail,
          },
        });
      }

      // STUDENT / GUARDIAN flow: each row = student + guardian combo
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
          }

          await client.query("COMMIT");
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
          client.release();
        }

        return res.json({
          success: true,
          summary: {
            totalRows: rows.length,
            studentGuardianPairsInserted: pairsInserted,
            skippedMissingPair,
          },
        });
      }

      return res.status(400).json({ error: "Unsupported role for upload" });
    } catch (err) {
      console.error("❌ Error handling XLSX upload:", err);
      return res.status(500).json({ error: "Server error processing upload" });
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
    await db.query(
      "SELECT set_config('app.current_tenant_id', $1, false);",
      [tenant_id]
    );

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
    console.error("❌ Error fetching sections:", err.code, err.message, err.detail);
    return res.status(500).json({ error: err.message || "Database error fetching sections" });
  }
});

/**
 * POST /superadmin/sections
 * body: { tenant_id, class_id?, code, teacher_user_id, year_level, subject_id? }
 *
 * Create a new section (e.g. G6A, G6-MATH-A) linked to a class and teacher.
 * - If class_id is omitted:
 *   - If subject_id is NULL/blank: homeroom class ("<year_level> Homeroom").
 *   - Else: subject class ("<year_level> - <SUBJCODE>").
 *   Class is reused if (tenant_id, year_level, subject_id) already exists.
 */
router.post("/sections", requireSuperAdmin, async (req, res) => {
  const db = req.db;

  try {
    let {
      tenant_id,
      class_id,
      code,
      teacher_user_id,
      year_level,
      subject_id,
    } = req.body || {};

    console.log("▶ POST /superadmin/sections body:", req.body);

    if (!tenant_id || !code || !teacher_user_id) {
      return res.status(400).json({
        error: "tenant_id, code, and teacher_user_id are required",
      });
    }

    // Make sure RLS policies (if any) see the correct tenant
    await db.query(
      "SELECT set_config('app.current_tenant_id', $1, false);",
      [tenant_id]
    );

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

    // Verify teacher belongs to same tenant and is a TEACHER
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
      return res
        .status(400)
        .json({ error: "Invalid teacher_user_id for this tenant" });
    }
    const teacherRow = teacherRes.rows[0];
    const role = (teacherRow.role || "").toUpperCase();
    if (role !== "TEACHER") {
      return res.status(400).json({
        error: "Assigned teacher_user_id must belong to a TEACHER user",
      });
    }

    // Enforce UNIQUE (tenant_id, code)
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
      return res.status(409).json({
        error: "A section with that code already exists for this tenant",
      });
    }

    // Resolve or create class for this section
    if (!class_id) {
      if (subject_id) {
        // Subject-based class: "<year_level> - <SUBJCODE>"
        const subjRes = await db.query(
          `
          SELECT subject_id, code, name
          FROM subjects
          WHERE subject_id = $1
          `,
          [subject_id]
        );
        if (subjRes.rowCount === 0) {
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
        // Homeroom class: "<year_level> Homeroom" (subject_id = NULL)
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
      // If explicit class_id provided, verify it belongs to tenant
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
        return res
          .status(400)
          .json({ error: "Invalid class_id for this tenant" });
      }
    }

    // Insert section
    const insert = await db.query(
      `
      INSERT INTO sections (tenant_id, class_id, teacher_user_id, code)
      VALUES ($1, $2, $3, $4)
      RETURNING section_id, tenant_id, class_id, teacher_user_id, code
      `,
      [tenant_id, class_id, teacher_user_id, code]
    );

    return res.status(201).json(insert.rows[0]);
  } catch (err) {
    console.error("❌ Error creating section:", err.code, err.message, err.detail);
    return res.status(500).json({
      error: err.message || "Failed to create section",
    });
  }
});


/**
 * DELETE /superadmin/sections/:sectionId
 *
 * Hard-delete a section. If FKs block deletion, return friendly message.
 */
router.delete(
  "/sections/:sectionId",
  requireSuperAdmin,
  async (req, res) => {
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
  }
);

export default router;
