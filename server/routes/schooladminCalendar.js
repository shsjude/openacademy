// routes/schooladminCalendar.js
import express from "express";
import { requireSchoolAdmin } from "../middleware/authMiddleware.js";

const router = express.Router();

/**
 * Helper to get the current user_id from the logged-in school admin.
 * Same logic as in routes/schooladmin.js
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
 * Same logic as in routes/schooladmin.js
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
 * GET /schooladmin/calendar/events
 * Query:
 *   from?  ISO date string (inclusive)
 *   to?    ISO date string (inclusive)
 *
 * Returns all events for this tenant in the date range, including year_levels.
 */
router.get(
  "/calendar/events",
  requireSchoolAdmin,
  async (req, res) => {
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
      console.error("❌ Error fetching calendar events (schooladmin):", err);
      const status = err.statusCode || 500;
      return res
        .status(status)
        .json({ error: "Failed to load calendar events" });
    }
  }
);

/**
 * POST /schooladmin/calendar/events
 *
 * Body:
 * {
 *   title: string,
 *   description?: string,
 *   location?: string,
 *   start_at: ISO string,
 *   end_at?: ISO string,
 *   audience_type: 'ALL_SCHOOL' | 'GUARDIANS_BY_YEAR',
 *   year_levels?: string[]   // required if audience_type === 'GUARDIANS_BY_YEAR'
 * }
 *
 * For now this only creates the event + audience targeting.
 */
router.post(
  "/calendar/events",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db; // <-- already-connected Client in your app
    const tenantId = getTenantId(req);
    const createdByUserId = getCurrentUserId(req);

    let {
      title,
      description,
      location,
      start_at,
      end_at,
      audience_type,
      year_levels,
    } = req.body || {};

    try {
      // --- basic validation ---
      title = String(title || "").trim();
      if (!title) return res.status(400).json({ error: "title is required" });

      audience_type = String(audience_type || "").trim().toUpperCase();
      if (!["ALL_SCHOOL", "GUARDIANS_BY_YEAR"].includes(audience_type)) {
        return res.status(400).json({
          error: "audience_type must be ALL_SCHOOL or GUARDIANS_BY_YEAR",
        });
      }

      if (!start_at) return res.status(400).json({ error: "start_at is required" });

      const startDate = new Date(start_at);
      if (isNaN(startDate.getTime())) {
        return res.status(400).json({ error: "start_at must be a valid date/time" });
      }

      // ✅ do not allow creating events in the past
      if (startDate.getTime() < Date.now()) {
        return res.status(400).json({ error: "Cannot create an event in the past" });
      }

      let endDate = null;
      if (end_at) {
        const d = new Date(end_at);
        if (isNaN(d.getTime())) {
          return res.status(400).json({ error: "end_at must be a valid date/time if provided" });
        }
        endDate = d;
      }

      // year levels (if targeted)
      let cleanedYearLevels = [];
      if (audience_type === "GUARDIANS_BY_YEAR") {
        if (!Array.isArray(year_levels) || year_levels.length === 0) {
          return res.status(400).json({
            error: "year_levels array is required when audience_type is GUARDIANS_BY_YEAR",
          });
        }

        const seen = new Set();
        for (const raw of year_levels) {
          const yn = String(raw || "").trim();
          if (!yn) continue;
          if (seen.has(yn)) continue;
          seen.add(yn);
          cleanedYearLevels.push(yn);
        }

        if (cleanedYearLevels.length === 0) {
          return res.status(400).json({
            error: "year_levels array must contain at least one non-empty value",
          });
        }
      }

      // ✅ Transaction on the existing connected client
      try {
        await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);
        await db.query("BEGIN");

        const insertEvent = await db.query(
          `
          INSERT INTO school_calendar_events (
            tenant_id,
            title,
            description,
            location,
            start_at,
            end_at,
            audience_type,
            created_by_user_id
          )
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
          RETURNING
            event_id,
            tenant_id,
            title,
            description,
            location,
            start_at,
            end_at,
            audience_type,
            created_by_user_id,
            created_at,
            updated_at
          `,
          [
            tenantId,
            title,
            description || null,
            location || null,
            startDate.toISOString(),
            endDate ? endDate.toISOString() : null,
            audience_type,
            createdByUserId,
          ]
        );

        const event = insertEvent.rows[0];

        if (audience_type === "GUARDIANS_BY_YEAR" && cleanedYearLevels.length) {
          const values = [];
          const params = [];
          let idx = 1;

          for (const yl of cleanedYearLevels) {
            values.push(`($${idx++}, $${idx++}, $${idx++})`);
            params.push(event.event_id, tenantId, yl);
          }

          await db.query(
            `
            INSERT INTO school_calendar_event_year_levels (
              event_id,
              tenant_id,
              year_level
            )
            VALUES ${values.join(", ")}
            `,
            params
          );
        }

        await db.query("COMMIT");

        return res.status(201).json({
          ...event,
          year_levels: cleanedYearLevels,
        });
      } catch (err) {
        try { await db.query("ROLLBACK"); } catch {}
        console.error("❌ Error creating calendar event (schooladmin):", err);
        return res.status(err.statusCode || 500).json({ error: "Failed to create event" });
      }
    } catch (outerErr) {
      console.error("❌ Outer error creating calendar event (schooladmin):", outerErr);
      return res.status(outerErr.statusCode || 500).json({
        error: outerErr.message || "Failed to create event",
      });
    }
  }
);




/**
 * PUT /schooladmin/calendar/events/:eventId
 *
 * Update an existing event (only the creator can edit).
 * Body matches POST.
 */
router.put(
  "/calendar/events/:eventId",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const userId = getCurrentUserId(req);
    const { eventId } = req.params;

    let {
      title,
      description,
      location,
      start_at,
      end_at,
      audience_type,
      year_levels,
    } = req.body || {};

    try {
      title = String(title || "").trim();
      if (!title) return res.status(400).json({ error: "title is required" });

      audience_type = String(audience_type || "").trim().toUpperCase();
      if (!["ALL_SCHOOL", "GUARDIANS_BY_YEAR"].includes(audience_type)) {
        return res.status(400).json({
          error: "audience_type must be ALL_SCHOOL or GUARDIANS_BY_YEAR",
        });
      }

      if (!start_at) return res.status(400).json({ error: "start_at is required" });

      const startDate = new Date(start_at);
      if (isNaN(startDate.getTime())) {
        return res.status(400).json({ error: "start_at must be a valid date/time" });
      }

      // ✅ do not allow moving events into the past
      if (startDate.getTime() < Date.now()) {
        return res.status(400).json({ error: "Cannot set an event in the past" });
      }

      let endDate = null;
      if (end_at) {
        const d = new Date(end_at);
        if (isNaN(d.getTime())) {
          return res.status(400).json({ error: "end_at must be a valid date/time if provided" });
        }
        endDate = d;
      }

      let cleanedYearLevels = [];
      if (audience_type === "GUARDIANS_BY_YEAR") {
        if (!Array.isArray(year_levels) || year_levels.length === 0) {
          return res.status(400).json({
            error: "year_levels array is required when audience_type is GUARDIANS_BY_YEAR",
          });
        }

        const seen = new Set();
        for (const raw of year_levels) {
          const yn = String(raw || "").trim();
          if (!yn) continue;
          if (seen.has(yn)) continue;
          seen.add(yn);
          cleanedYearLevels.push(yn);
        }

        if (cleanedYearLevels.length === 0) {
          return res.status(400).json({
            error: "year_levels array must contain at least one non-empty value",
          });
        }
      }

      await db.query("SELECT set_config('app.current_tenant_id', $1, false);", [tenantId]);
      await db.query("BEGIN");

      // ensure event exists & belongs to this tenant & was created by this admin
      const existing = await db.query(
        `
        SELECT event_id, created_by_user_id
        FROM school_calendar_events
        WHERE event_id = $1 AND tenant_id = $2
        `,
        [eventId, tenantId]
      );

      if (existing.rowCount === 0) {
        await db.query("ROLLBACK");
        return res.status(404).json({ error: "Event not found" });
      }

      if (existing.rows[0].created_by_user_id !== userId) {
        await db.query("ROLLBACK");
        return res.status(403).json({ error: "You can only edit events you created" });
      }

      const updated = await db.query(
        `
        UPDATE school_calendar_events
        SET
          title = $3,
          description = $4,
          location = $5,
          start_at = $6,
          end_at = $7,
          audience_type = $8,
          updated_at = NOW()
        WHERE event_id = $1 AND tenant_id = $2
        RETURNING
          event_id,
          tenant_id,
          title,
          description,
          location,
          start_at,
          end_at,
          audience_type,
          created_by_user_id,
          created_at,
          updated_at
        `,
        [
          eventId,
          tenantId,
          title,
          description || null,
          location || null,
          startDate.toISOString(),
          endDate ? endDate.toISOString() : null,
          audience_type,
        ]
      );

      // refresh year levels
      await db.query(
        `DELETE FROM school_calendar_event_year_levels WHERE event_id = $1 AND tenant_id = $2`,
        [eventId, tenantId]
      );

      if (audience_type === "GUARDIANS_BY_YEAR" && cleanedYearLevels.length) {
        const values = [];
        const params = [];
        let idx = 1;

        for (const yl of cleanedYearLevels) {
          values.push(`($${idx++}, $${idx++}, $${idx++})`);
          params.push(eventId, tenantId, yl);
        }

        await db.query(
          `
          INSERT INTO school_calendar_event_year_levels (event_id, tenant_id, year_level)
          VALUES ${values.join(", ")}
          `,
          params
        );
      }

      await db.query("COMMIT");

      return res.json({
        ...updated.rows[0],
        year_levels: cleanedYearLevels,
      });
    } catch (err) {
      try { await db.query("ROLLBACK"); } catch {}
      console.error("❌ Error updating calendar event (schooladmin):", err);
      return res.status(err.statusCode || 500).json({ error: "Failed to update event" });
    }
  }
);


/**
 * DELETE /schooladmin/calendar/events/:eventId
 */
router.delete(
  "/calendar/events/:eventId",
  requireSchoolAdmin,
  async (req, res) => {
    const db = req.db;
    const tenantId = getTenantId(req);
    const { eventId } = req.params;

    try {
      const result = await db.query(
        `
        DELETE FROM school_calendar_events
        WHERE event_id = $1
          AND tenant_id = $2
        RETURNING event_id, title
        `,
        [eventId, tenantId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ error: "Event not found" });
      }

      return res.json({
        success: true,
        message: `Event "${result.rows[0].title}" deleted`,
      });
    } catch (err) {
      console.error("❌ Error deleting calendar event (schooladmin):", err);
      const status = err.statusCode || 500;
      return res.status(status).json({ error: "Failed to delete event" });
    }
  }
);

export default router;
