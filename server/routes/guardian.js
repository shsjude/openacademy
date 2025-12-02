// server/routes/guardian.js
import express from "express";
const router = express.Router();

/*
    GET /guardian/dashboard?guardian_id=xxxx
*/
router.get("/dashboard", async (req, res) => {
  const db = req.db;
  const guardianId = req.query.guardian_id;

  console.log("👀 Guardian Dashboard Request:", guardianId);

  if (!guardianId) {
    return res.status(400).json({ error: "guardian_id is required" });
  }

  try {
    // ----------------------------------------------------------
    // 1. GUARDIAN INFORMATION
    // ----------------------------------------------------------
    const guardianRow = await db.query(
      `
      SELECT g.guardian_id, u.full_name, u.email, g.phone
      FROM guardians g
      JOIN users u ON u.user_id = g.user_id
      WHERE g.guardian_id = $1
      `,
      [guardianId]
    );

    if (guardianRow.rows.length === 0) {
      console.log("❌ Guardian not found in DB");
      return res.json({ guardian: null, children: [] });
    }

    const guardian = guardianRow.rows[0];

    // ----------------------------------------------------------
    // 2. GET ALL CHILDREN WITH ALL THEIR CLASSES + SUBJECTS
    // ----------------------------------------------------------
    const rows = await db.query(
      `
      SELECT
        s.student_id,
        us.full_name AS student_name,
        s.year_level,

        c.class_id,
        c.name AS class_name,

        sub.subject_id,
        sub.name AS subject_name,

        sec.section_id,
        sec.code AS section_code,

        ut.full_name AS teacher_name,

        COALESCE(att.present, 0) AS present,
        COALESCE(att.absent, 0) AS absent,
        COALESCE(att.excused, 0) AS excused,
        COALESCE(att.late, 0) AS late

      FROM student_guardians sg
      JOIN students s ON s.student_id = sg.student_id
      JOIN users us ON us.user_id = s.user_id

      LEFT JOIN enrollments e ON e.student_id = s.student_id
      LEFT JOIN sections sec ON sec.section_id = e.section_id
      LEFT JOIN classes c ON c.class_id = sec.class_id
      LEFT JOIN subjects sub ON sub.subject_id = c.subject_id
      LEFT JOIN users ut ON ut.user_id = sec.teacher_user_id

      LEFT JOIN (
          SELECT
              student_id,
              COUNT(*) FILTER (WHERE status = 'PRESENT') AS present,
              COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent,
              COUNT(*) FILTER (WHERE status = 'EXCUSED') AS excused,
              COUNT(*) FILTER (WHERE status = 'LATE') AS late
          FROM attendance
          GROUP BY student_id
      ) att ON att.student_id = s.student_id

      WHERE sg.guardian_id = $1

      ORDER BY student_name, class_name;
      `,
      [guardianId]
    );

    // ----------------------------------------------------------
    // 3. GROUP STUDENTS + MERGE SUBJECTS + MERGE CLASSES
    // ----------------------------------------------------------
    const childMap = new Map();

    for (const r of rows.rows) {
      if (!childMap.has(r.student_id)) {
        childMap.set(r.student_id, {
          student_id: r.student_id,
          full_name: r.student_name,
          year_level: r.year_level,

          classes: [],
          subjects: new Set(),
          teachers: new Set(),
          sections: new Set(),

          attendance: {
            present: r.present,
            absent: r.absent,
            excused: r.excused,
            late: r.late,
          }
        });
      }

      const child = childMap.get(r.student_id);

      if (r.class_name) {
        child.classes.push({
          class_name: r.class_name,
          section_code: r.section_code,
          teacher: r.teacher_name
        });
      }

      if (r.subject_name) child.subjects.add(r.subject_name);
      if (r.teacher_name) child.teachers.add(r.teacher_name);
      if (r.section_code) child.sections.add(r.section_code);
    }

    const children = Array.from(childMap.values()).map((c) => ({
      ...c,
      subjects: Array.from(c.subjects),
      teachers: Array.from(c.teachers),
      sections: Array.from(c.sections),
    }));

    // ----------------------------------------------------------
    // SEND FINAL RESPONSE
    // ----------------------------------------------------------
    res.json({
      guardian,
      children,
    });

  } catch (err) {
    console.error("❌ Guardian dashboard error:", err);
    res.status(500).json({ error: "server_error" });
  }
});

export default router;
