// routes/teacherCalendar.js
import express from "express";
import { requireTeacher } from "../middleware/authMiddleware.js";

const router = express.Router();

/**
 * Helper to get the current tenant from the logged-in teacher.
 * Same logic as schooladmin calendar, but for teacher.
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
 * GET /teacher/calendar/events
 * Query:
 *   from?  ISO date string (inclusive)
 *   to?    ISO date string (inclusive)
 *
 * Returns all events for this tenant in the date range, including year_levels.
 * Teachers cannot create/delete – they only see events created by school admins.
 */
router.get("/calendar/events", requireTeacher, async (req, res) => {
  const db = req.db;
  const tenantId = getTenantId(req);
  const { from, to } = req.query;

  try {
    // keep tenant context consistent with rest of app
    await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [
      tenantId,
    ]);

    let fromDate = null;
    let toDate = null;

    if (from) {
      const d = new Date(from);
      if (!isNaN(d.getTime())) {
        fromDate = d.toISOString();
      }
    }

    if (to) {
      const d = new Date(to);
      if (!isNaN(d.getTime())) {
        toDate = d.toISOString();
      }
    }

    const params = [tenantId];
    const whereParts = ["e.tenant_id = $1"];
    let idx = 2;

    if (fromDate) {
      whereParts.push(`e.start_at >= $${idx++}`);
      params.push(fromDate);
    }
    if (toDate) {
      whereParts.push(`e.start_at <= $${idx++}`);
      params.push(toDate);
    }

    const sql = `
      SELECT
        e.event_id,
        e.tenant_id,
        e.title,
        e.description,
        e.location,
        e.start_at,
        e.end_at,
        e.audience_type,
        e.created_by_user_id,
        e.created_at,
        e.updated_at,
        COALESCE(
          ARRAY_AGG(yl.year_level ORDER BY yl.year_level)
            FILTER (WHERE yl.year_level IS NOT NULL),
          '{}'
        ) AS year_levels
      FROM school_calendar_events e
      LEFT JOIN school_calendar_event_year_levels yl
        ON yl.event_id = e.event_id
       AND yl.tenant_id = e.tenant_id
      WHERE ${whereParts.join(" AND ")}
      GROUP BY
        e.event_id,
        e.tenant_id,
        e.title,
        e.description,
        e.location,
        e.start_at,
        e.end_at,
        e.audience_type,
        e.created_by_user_id,
        e.created_at,
        e.updated_at
      ORDER BY e.start_at ASC, e.event_id ASC
    `;

    const result = await db.query(sql, params);

    return res.json({
      tenant_id: tenantId,
      items: result.rows,
    });
  } catch (err) {
    console.error("❌ Error fetching calendar events (teacher):", err);
    const status = err.statusCode || 500;
    return res
      .status(status)
      .json({ error: "Failed to load calendar events" });
  }
});

export default router;
