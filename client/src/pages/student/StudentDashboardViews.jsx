// C:\Users\otunb\openacademy\client\src\pages\student\StudentDashboardViews.jsx
import React from "react";
import {
  Box,
  Paper,
  Stack,
  Typography,
  Chip,
  Divider,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  Button,
  TableContainer,
} from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";

import EventIcon from "@mui/icons-material/Event";
import ChecklistIcon from "@mui/icons-material/Checklist";
import ScheduleIcon from "@mui/icons-material/Schedule";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import FolderIcon from "@mui/icons-material/Folder";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import RefreshIcon from "@mui/icons-material/Refresh";
import StarIcon from "@mui/icons-material/Star";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";

/* =========================================================
   Helpers
   ========================================================= */
function isoDateOnly(v) {
  if (!v) return "";
  const s = String(v);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

/* =========================================================
   Core “Teacher-like” visual system (replica feel)
   ========================================================= */
const SHELL_BG =
  "linear-gradient(180deg,#f8fbff 0%, #ffffff 48%, #ffffff 100%)";

const CARD_SX = {
  p: { xs: 2, md: 2.25 },
  borderRadius: 3,
  backgroundColor: "#fff",
  border: "1px solid rgba(226,232,240,0.95)",
  boxShadow: "0 10px 28px rgba(15,23,42,0.06)",
};

const CARD_TITLE_SX = { fontWeight: 950, letterSpacing: "-0.02em" };
const MUTED_SX = { color: "text.secondary", fontSize: 13.25 };

function SoftContainer({ children, sx }) {
  return (
    <Box
      sx={{
        background: SHELL_BG,
        borderRadius: 4,
        border: "1px solid rgba(226,232,240,0.85)",
        boxShadow: "0 16px 40px rgba(15,23,42,0.06)",
        overflow: "hidden",
        ...sx,
      }}
    >
      {children}
    </Box>
  );
}

/**
 * ✅ Active tab style changed to match your screenshot:
 * - Active card becomes SOLID primary blue
 * - White text/icons
 * - Looks like the blue "Attendance" pill/tab in your image (not a custom new style)
 */
function MiniActionCard({ icon, title, subtitle, onClick, disabled, active }) {
  const theme = useTheme();
  const p = theme.palette.primary.main;

  const handleClick = (e) => {
    if (disabled) return;
    e?.preventDefault?.();
    onClick?.();
  };

  return (
    <Paper
      elevation={0}
      onClick={disabled ? undefined : handleClick}
      role={disabled ? undefined : "button"}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleClick(e);
        }
      }}
      sx={{
        p: 1.6,
        borderRadius: 3,

        // ✅ ACTIVE = solid blue like your screenshot tab
        backgroundColor: active ? p : "transparent",
        backgroundImage: active ? "none" : "linear-gradient(135deg,#ffffff,#f8fafc)",

        border: active ? `1px solid ${p}` : "1px solid rgba(226,232,240,0.95)",
        boxShadow: active
          ? `0 14px 30px ${alpha(p, 0.22)}`
          : "0 10px 24px rgba(15,23,42,0.05)",

        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,

        transition:
          "transform 120ms ease, filter 120ms ease, box-shadow 140ms ease, background-color 140ms ease, border-color 140ms ease",
        "&:hover": disabled
          ? undefined
          : {
              filter: active ? "brightness(1.02)" : "brightness(0.99)",
              transform: "translateY(-1px)",
            },
        "&:active": disabled
          ? undefined
          : {
              transform: "translateY(0px)",
            },
        "&:focus-visible": disabled
          ? undefined
          : {
              outline: `3px solid ${alpha(p, 0.22)}`,
              outlineOffset: 2,
            },
      }}
      aria-current={active ? "page" : undefined}
      title={active ? "Active tab" : undefined}
    >
      <Stack direction="row" spacing={1.25} alignItems="center">
        <Box
          sx={{
            width: 42,
            height: 42,
            borderRadius: 999,
            display: "grid",
            placeItems: "center",
            // icon bubble matches active style (white-ish inside blue)
            background: active ? alpha("#fff", 0.16) : alpha(p, 0.12),
            border: active
              ? `1px solid ${alpha("#fff", 0.22)}`
              : `1px solid ${alpha(p, 0.22)}`,
            color: active ? "#fff" : theme.palette.primary.main,
            flex: "0 0 auto",
          }}
        >
          {/* Ensure icon becomes white when active */}
          <Box
            sx={{
              display: "grid",
              placeItems: "center",
              "& svg": { color: active ? "#fff" : theme.palette.primary.main },
            }}
          >
            {icon}
          </Box>
        </Box>

        <Box sx={{ minWidth: 0 }}>
          <Typography
            sx={{
              fontWeight: 950,
              fontSize: 13.75,
              color: active ? "#fff" : "inherit",
            }}
            noWrap
          >
            {title}
          </Typography>
          <Typography
            sx={{
              fontSize: 12.25,
              color: active ? alpha("#fff", 0.85) : "text.secondary",
            }}
            noWrap
          >
            {subtitle}
          </Typography>
        </Box>

        <Box sx={{ flex: 1 }} />

        {/* Right-side glyph: keep subtle. Active shows a small white dot like a selected tab. */}
        {active ? (
          <Box
            sx={{
              width: 10,
              height: 10,
              borderRadius: 999,
              backgroundColor: "#fff",
              boxShadow: `0 0 0 4px ${alpha("#fff", 0.16)}`,
              flex: "0 0 auto",
            }}
          />
        ) : (
          <OpenInNewIcon sx={{ fontSize: 18, opacity: 0.55 }} />
        )}
      </Stack>
    </Paper>
  );
}

/* =========================================================
   TIMETABLE CONSTANTS (ManageBac-style)
   ========================================================= */
const DAYS_OF_WEEK = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
];

const BLOCK_NUMBERS = Array.from({ length: 8 }, (_, i) => i + 1);

const DEFAULT_BLOCK_TIMES = {
  1: "08:00 - 08:45",
  2: "08:45 - 09:30",
  3: "09:30 - 10:15",
  4: "10:30 - 11:15",
  5: "11:15 - 12:00",
  6: "12:30 - 13:15",
  7: "13:15 - 14:00",
  8: "14:00 - 14:45",
};

function normalizeTimetableItem(item) {
  const day =
    Number(item?.day_of_week ?? item?.weekday ?? item?.day ?? item?.dow ?? 0) ||
    0;
  const block =
    Number(item?.block_number ?? item?.block ?? item?.period_number ?? 0) || 0;

  // ✅ IMPORTANT: keep section id for navigation
  const sectionId =
    item?.section_id ??
    item?.sectionId ??
    item?.class_section_id ??
    item?.classSectionId ??
    item?.section ??
    item?.section_uuid ??
    item?.sectionUUID ??
    "";

  return {
    raw: item,
    day_of_week: day,
    block_number: block,
    section_id: sectionId ? String(sectionId) : "",
    subject_name: item?.subject_name || "",
    class_name: item?.class_name || "",
    section_code: item?.section_code || "",
    year_level: item?.year_level || "",
    room: item?.room || item?.room_name || "",
    period_name: item?.period_name || "",
    start_time: item?.start_time || "",
    end_time: item?.end_time || "",
  };
}

/* =========================================================
   TIMETABLE GRID (Full weekly block layout)
   ========================================================= */
function StudentTimetableGrid({ items = [], blockTimes, onSelectClass }) {
  const normalized = React.useMemo(
    () => (Array.isArray(items) ? items.map(normalizeTimetableItem) : []),
    [items]
  );

  const timetableByDayBlock = React.useMemo(() => {
    const map = {};
    (normalized || []).forEach((n) => {
      const day = n.day_of_week;
      const block = n.block_number;
      if (!day || !block) return;
      if (!map[day]) map[day] = {};
      if (!map[day][block]) map[day][block] = [];
      map[day][block].push(n);
    });
    return map;
  }, [normalized]);

  const times =
    blockTimes && typeof blockTimes === "object"
      ? blockTimes
      : DEFAULT_BLOCK_TIMES;

  return (
    <TableContainer
      sx={{
        border: (theme) => `1px solid ${theme.palette.divider}`,
        borderRadius: 3,
        overflow: "hidden",
        backgroundColor: "background.paper",
        boxShadow: "0 12px 28px rgba(15,23,42,0.06)",
      }}
    >
      <Table size="small" sx={{ tableLayout: "fixed" }}>
        <TableHead>
          <TableRow>
            <TableCell
              sx={{
                width: 155,
                backgroundColor: "grey.50",
                borderRight: (theme) => `1px solid ${theme.palette.divider}`,
                borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
              }}
            >
              <Typography
                variant="caption"
                sx={{ fontWeight: 900, letterSpacing: "-0.01em" }}
              >
                Period
              </Typography>
            </TableCell>

            {DAYS_OF_WEEK.map((day) => (
              <TableCell
                key={day.value}
                align="center"
                sx={{
                  backgroundColor: "grey.50",
                  borderRight: (theme) => `1px solid ${theme.palette.divider}`,
                  borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
                  "&:last-of-type": { borderRight: "none" },
                }}
              >
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 900, display: "block" }}
                >
                  {day.label}
                </Typography>
              </TableCell>
            ))}
          </TableRow>
        </TableHead>

        <TableBody>
          {BLOCK_NUMBERS.map((block) => {
            const timeLabel = times?.[block] || "";
            return (
              <TableRow key={block} hover={false}>
                <TableCell
                  sx={{
                    verticalAlign: "top",
                    backgroundColor: "grey.50",
                    borderRight: (theme) => `1px solid ${theme.palette.divider}`,
                    borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
                  }}
                >
                  <Typography variant="body2" sx={{ fontWeight: 950 }}>
                    P{block}
                  </Typography>
                  {timeLabel ? (
                    <Typography
                      variant="caption"
                      sx={{ display: "block", opacity: 0.78 }}
                    >
                      {timeLabel}
                    </Typography>
                  ) : null}
                </TableCell>

                {DAYS_OF_WEEK.map((day) => {
                  const cellItems =
                    (timetableByDayBlock[day.value] || {})[block] || [];

                  return (
                    <TableCell
                      key={day.value}
                      sx={{
                        p: 0.9,
                        verticalAlign: "top",
                        borderRight: (theme) => `1px solid ${theme.palette.divider}`,
                        borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
                        "&:last-of-type": { borderRight: "none" },
                      }}
                    >
                      {cellItems.length === 0 ? (
                        <Box sx={{ minHeight: 76 }} />
                      ) : (
                        cellItems.map((it, idx) => {
                          const title =
                            it.subject_name ||
                            it.class_name ||
                            it.section_code ||
                            "Class";

                          const subtitleParts = [];
                          if (it.section_code) subtitleParts.push(it.section_code);
                          if (it.class_name) subtitleParts.push(it.class_name);
                          if (it.room) subtitleParts.push(`Room ${it.room}`);

                          const canOpen = !!it.section_id;

                          return (
                            <Box
                              key={`${day.value}-${block}-${idx}`}
                              onClick={(e) => {
                                if (!canOpen) return;
                                e.preventDefault?.();
                                e.stopPropagation?.();
                                if (typeof onSelectClass === "function") {
                                  onSelectClass(it.section_id, {
                                    source: "timetable-grid",
                                    day_of_week: it.day_of_week,
                                    block_number: it.block_number,
                                    raw: it.raw,
                                  });
                                }
                              }}
                              role={canOpen ? "button" : undefined}
                              tabIndex={canOpen ? 0 : -1}
                              onKeyDown={(e) => {
                                if (!canOpen) return;
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  e.stopPropagation?.();
                                  if (typeof onSelectClass === "function") {
                                    onSelectClass(it.section_id, {
                                      source: "timetable-grid-key",
                                      day_of_week: it.day_of_week,
                                      block_number: it.block_number,
                                      raw: it.raw,
                                    });
                                  }
                                }
                              }}
                              sx={{
                                mb: 0.9,
                                p: 1.15,
                                borderRadius: 2.75,
                                bgcolor: "background.paper",
                                border: (theme) =>
                                  `1px solid ${alpha(
                                    theme.palette.primary.main,
                                    0.18
                                  )}`,
                                boxShadow: "0 10px 22px rgba(15,23,42,0.06)",
                                cursor: canOpen ? "pointer" : "default",
                                transition:
                                  "transform 120ms ease, filter 120ms ease",
                                "&:hover": canOpen
                                  ? {
                                      filter: "brightness(0.99)",
                                      transform: "translateY(-1px)",
                                    }
                                  : undefined,
                              }}
                              title={
                                canOpen
                                  ? "Click to open class"
                                  : "No section_id found on this block"
                              }
                            >
                              <Typography
                                variant="body2"
                                sx={{ fontWeight: 950, fontSize: 13.25 }}
                                noWrap
                              >
                                {title}
                              </Typography>

                              {subtitleParts.length ? (
                                <Typography
                                  variant="caption"
                                  sx={{ display: "block", opacity: 0.84 }}
                                  noWrap
                                >
                                  {subtitleParts.join(" • ")}
                                </Typography>
                              ) : null}

                              {it.year_level ? (
                                <Typography
                                  variant="caption"
                                  sx={{ display: "block", opacity: 0.72 }}
                                  noWrap
                                >
                                  {it.year_level}
                                </Typography>
                              ) : null}

                              {canOpen ? (
                                <Typography
                                  variant="caption"
                                  sx={{ display: "block", opacity: 0.66 }}
                                  noWrap
                                >
                                  Open class workspace →
                                </Typography>
                              ) : null}
                            </Box>
                          );
                        })
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/* =========================================================
   Shared small cards for dashboard-like areas
   ========================================================= */
export function StudentStatsRow({
  schoolEventsCount = 0,
  tasksCount = 0,
  timetableCount = 0,
}) {
  return (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
      <Chip
        size="small"
        icon={<EventIcon />}
        label={`Calendar • ${schoolEventsCount} event${
          schoolEventsCount === 1 ? "" : "s"
        }`}
        variant="outlined"
        sx={{ borderRadius: 999, fontWeight: 800 }}
      />
      <Chip
        size="small"
        icon={<ChecklistIcon />}
        label={`${tasksCount} task${tasksCount === 1 ? "" : "s"} (this month)`}
        variant="outlined"
        sx={{ borderRadius: 999, fontWeight: 800 }}
      />
      <Chip
        size="small"
        icon={<ScheduleIcon />}
        label={`${timetableCount} timetable slot${
          timetableCount === 1 ? "" : "s"
        }`}
        variant="outlined"
        sx={{ borderRadius: 999, fontWeight: 800 }}
      />
    </Stack>
  );
}

/* =========================================================
   Calendar
   ========================================================= */
export function StudentCalendarCard({
  title,
  year,
  monthIndex0,
  calendarDays = [],
  eventsByDay = {},
  dueDaySet,
  pad2,
  openTask,
  openSchoolEvent,
}) {
  return (
    <Paper elevation={0} sx={CARD_SX}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        sx={{ mb: 1.75 }}
      >
        <Box>
          <Typography variant="h6" sx={CARD_TITLE_SX}>
            {title}
          </Typography>
          <Typography variant="body2" sx={MUTED_SX}>
            School events + task deadlines
          </Typography>
        </Box>
      </Stack>

      <Box
        sx={{
          border: "1px solid rgba(226,232,240,0.95)",
          display: "grid",
          gridTemplateColumns: "repeat(7, 1fr)",
          borderRadius: 3,
          overflow: "hidden",
          background: "#fff",
        }}
      >
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
          <Box
            key={day}
            sx={{
              background: "linear-gradient(180deg,#fbfdff,#f8fafc)",
              py: 1,
              borderRight: "1px solid rgba(226,232,240,0.95)",
              borderBottom: "1px solid rgba(226,232,240,0.95)",
              fontWeight: 900,
              textAlign: "center",
              fontSize: 13,
              letterSpacing: "-0.01em",
            }}
          >
            {day}
          </Box>
        ))}

        {calendarDays.map((dayNum, idx) => {
          const dateISO = dayNum
            ? `${year}-${pad2(monthIndex0 + 1)}-${pad2(dayNum)}`
            : "";
          const todaysEvents = dayNum ? eventsByDay?.[dateISO] || [] : [];
          const hasDeadline = dayNum ? !!dueDaySet?.has?.(dateISO) : false;

          return (
            <Box
              key={idx}
              sx={{
                minHeight: 94,
                p: 1,
                textAlign: "left",
                background: dayNum
                  ? hasDeadline
                    ? "#fff5f5"
                    : "#ffffff"
                  : "#f9fafb",
                borderRight: "1px solid rgba(226,232,240,0.95)",
                borderBottom: "1px solid rgba(226,232,240,0.95)",
              }}
            >
              <Typography sx={{ fontSize: "0.8rem", fontWeight: 950, mb: 0.6 }}>
                {dayNum || ""}
              </Typography>

              {(todaysEvents || []).slice(0, 4).map((evt, i) => {
                const isTask =
                  evt?.kind === "TASK" || !!evt?.task || !!evt?.task_id;

                const bg = isTask
                  ? `${evt?.color || evt?.task?.color || "#94a3b8"}22`
                  : evt?.audience_type === "ALL_SCHOOL"
                  ? "#e3f2fd"
                  : "#ede7f6";

                const key =
                  evt?.event_id ||
                  evt?.task_id ||
                  evt?.task?.task_id ||
                  `${dateISO}-${i}`;

                const canOpen = isTask
                  ? typeof openTask === "function"
                  : typeof openSchoolEvent === "function";

                return (
                  <Box
                    key={key}
                    onClick={(e) => {
                      e.preventDefault?.();
                      e.stopPropagation?.();

                      if (isTask) {
                        if (typeof openTask === "function")
                          openTask(evt?.task || evt, "calendar-pill");
                        return;
                      }
                      if (typeof openSchoolEvent === "function")
                        openSchoolEvent(evt, "calendar-school-event");
                    }}
                    role={canOpen ? "button" : undefined}
                    tabIndex={canOpen ? 0 : -1}
                    onKeyDown={(e) => {
                      if (!canOpen) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation?.();
                        if (isTask) {
                          if (typeof openTask === "function")
                            openTask(evt?.task || evt, "calendar-pill-key");
                        } else {
                          if (typeof openSchoolEvent === "function")
                            openSchoolEvent(evt, "calendar-school-event-key");
                        }
                      }
                    }}
                    sx={{
                      background: bg,
                      fontSize: "0.72rem",
                      px: 1,
                      py: 0.38,
                      borderRadius: 999,
                      mb: 0.5,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      cursor: canOpen ? "pointer" : "default",
                      transition: "filter 120ms ease",
                      "&:hover": canOpen
                        ? { filter: "brightness(0.99)" }
                        : undefined,
                    }}
                    title={
                      isTask
                        ? "Task (click to open)"
                        : "School event (click to view details)"
                    }
                  >
                    {evt?.title || "Event"}
                  </Box>
                );
              })}
            </Box>
          );
        })}
      </Box>
    </Paper>
  );
}

/* =========================================================
   Tasks summary card
   - ✅ Clicking the row title/card opens (no need to click View)
   ========================================================= */
export function StudentTasksCard({ tasks = [], onOpenTask }) {
  const theme = useTheme();

  return (
    <Paper elevation={0} sx={CARD_SX}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        sx={{ mb: 1.1 }}
      >
        <Typography variant="h6" sx={CARD_TITLE_SX}>
          Tasks (this month)
        </Typography>
        <Chip
          size="small"
          label={`${tasks.length} item${tasks.length === 1 ? "" : "s"}`}
          variant="outlined"
          color="primary"
          sx={{ borderRadius: 999, fontSize: 11, fontWeight: 900 }}
        />
      </Stack>

      <Divider sx={{ mb: 1.4 }} />

      {tasks.length === 0 ? (
        <Typography variant="body2" sx={MUTED_SX}>
          No tasks due this month.
        </Typography>
      ) : (
        <Stack spacing={1.1}>
          {tasks.map((t) => {
            const open = () =>
              typeof onOpenTask === "function" ? onOpenTask(t, "tasks-list") : null;

            return (
              <Paper
                key={t._task_id}
                elevation={0}
                onClick={(e) => {
                  e.preventDefault?.();
                  e.stopPropagation?.();
                  open();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation?.();
                    open();
                  }
                }}
                sx={{
                  p: 1.35,
                  borderRadius: 3,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  border: "1px solid rgba(226,232,240,0.92)",
                  borderLeft: `5px solid ${t._color}`,
                  background: "linear-gradient(135deg,#ffffff,#f8fafc)",
                  boxShadow: "0 8px 18px rgba(15,23,42,0.05)",
                  cursor: "pointer",
                  transition: "transform 120ms ease, filter 120ms ease",
                  "&:hover": { filter: "brightness(0.99)", transform: "translateY(-1px)" },
                  "&:focus-visible": {
                    outline: `3px solid ${alpha(theme.palette.primary.main, 0.22)}`,
                    outlineOffset: 2,
                  },
                }}
                title="Click to open task"
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 950, fontSize: 14 }} noWrap>
                    {t._title}
                  </Typography>
                  <Typography sx={{ fontSize: 12.5, color: "text.secondary" }} noWrap>
                    {t._type ? `${t._type} • ` : ""}Due: {t._due || "—"}
                  </Typography>
                </Box>

                <Button
                  size="small"
                  variant="text"
                  onClick={(e) => {
                    e.preventDefault?.();
                    e.stopPropagation?.();
                    open();
                  }}
                  sx={{
                    textTransform: "none",
                    fontSize: 12.5,
                    fontWeight: 950,
                    borderRadius: 999,
                  }}
                >
                  View
                </Button>
              </Paper>
            );
          })}
        </Stack>
      )}
    </Paper>
  );
}

/* =========================================================
   Timetable preview card
   ========================================================= */
export function StudentTimetableCard({ timetableItems = [], onOpenTimetable }) {
  const count = Array.isArray(timetableItems) ? timetableItems.length : 0;

  return (
    <Paper elevation={0} sx={CARD_SX}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.9 }}>
        <ScheduleIcon fontSize="small" />
        <Typography variant="h6" sx={CARD_TITLE_SX}>
          My Timetable
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Chip
          size="small"
          label={`${count} slot${count === 1 ? "" : "s"}`}
          variant="outlined"
          sx={{ borderRadius: 999, fontSize: 11, fontWeight: 900 }}
        />
      </Stack>

      <Divider sx={{ mb: 1.4 }} />

      <Typography variant="body2" sx={MUTED_SX}>
        View your full weekly timetable in block format.
      </Typography>

      <Box sx={{ mt: 1.5 }}>
        <Button
          size="small"
          variant="contained"
          onClick={() =>
            typeof onOpenTimetable === "function" ? onOpenTimetable() : null
          }
          sx={{ borderRadius: 999, textTransform: "none", fontWeight: 950, px: 2 }}
        >
          Open timetable
        </Button>
      </Box>
    </Paper>
  );
}

/* =========================================================
   FULL TIMETABLE VIEW
   ========================================================= */
export function StudentTimetableView({
  timetableItems = [],
  blockTimes,
  onBack,
  onOpenClass,
}) {
  const hasItems = Array.isArray(timetableItems) && timetableItems.length > 0;

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.75 }}>
        <Button
          size="small"
          variant="text"
          startIcon={<ArrowBackIcon />}
          onClick={typeof onBack === "function" ? onBack : undefined}
          sx={{ textTransform: "none", fontWeight: 950, borderRadius: 999 }}
        >
          Back
        </Button>

        <Typography variant="h5" sx={{ fontWeight: 950, letterSpacing: "-0.02em" }}>
          My Timetable
        </Typography>

        <Box sx={{ flex: 1 }} />

        <Chip
          size="small"
          variant="outlined"
          label={`${Array.isArray(timetableItems) ? timetableItems.length : 0} slot${
            Array.isArray(timetableItems) && timetableItems.length === 1 ? "" : "s"
          }`}
          sx={{ borderRadius: 999, fontWeight: 900 }}
        />
      </Stack>

      <Paper elevation={0} sx={CARD_SX}>
        {!hasItems ? (
          <Typography variant="body2" sx={MUTED_SX}>
            No timetable blocks found yet.
          </Typography>
        ) : (
          <StudentTimetableGrid
            items={timetableItems}
            blockTimes={blockTimes}
            onSelectClass={(sectionId, meta) => {
              if (typeof onOpenClass === "function") onOpenClass(sectionId, meta);
            }}
          />
        )}
      </Paper>
    </Box>
  );
}

/* =========================================================
   STUDENT CLASS WORKSPACE (Teacher dashboard replica feel)
   ========================================================= */
export function StudentClassWorkspace({
  sectionId,
  classObj,
  tasks = [],
  units = [],
  unitPlan,
  unitPlanPdf,
  resources = [],
  loading = false,
  error = "",
  onBack,
  onOpenTask,
  onRefresh,
}) {
  const theme = useTheme();

  const classTitle =
    classObj?.subject_name || classObj?.class_name || classObj?.section_code || "Class";

  const teacherLine =
    classObj?.teacher_name || classObj?.teacher_email
      ? `${classObj?.teacher_name || "Teacher"}${
          classObj?.teacher_email ? ` • ${classObj.teacher_email}` : ""
        }`
      : "";

  const [classTab, setClassTab] = React.useState("overview"); // overview | tasks | resources | unitplan
  React.useEffect(() => {
    setClassTab("overview");
  }, [sectionId]);

  const openPdfUrl = React.useCallback((url) => {
    const u = url ? String(url) : "";
    if (!u) return false;
    try {
      window.open(u, "_blank", "noopener,noreferrer");
      return true;
    } catch (_) {
      try {
        window.location.assign(u);
        return true;
      } catch (__) {
        return false;
      }
    }
  }, []);

  const sectionUnits = Array.isArray(unitPlan?.units) ? unitPlan.units : [];

  // ✅ Past vs Upcoming tasks
  const todayIso = React.useMemo(() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }, []);

  const normalizeDueIso = React.useCallback((t) => {
    const raw = t?.due_at || t?._due || "";
    return isoDateOnly(raw);
  }, []);

  const isPastDue = React.useCallback(
    (t) => {
      const dueIso = normalizeDueIso(t);
      if (!dueIso) return false;
      return String(dueIso) < String(todayIso);
    },
    [normalizeDueIso, todayIso]
  );

  const upcomingClassTasks = React.useMemo(() => {
    const list = Array.isArray(tasks) ? [...tasks] : [];
    const filtered = list.filter((t) => !isPastDue(t));
    filtered.sort((a, b) => {
      const ad = normalizeDueIso(a) || "9999-12-31";
      const bd = normalizeDueIso(b) || "9999-12-31";
      return String(ad).localeCompare(String(bd));
    });
    return filtered;
  }, [tasks, isPastDue, normalizeDueIso]);

  const pastClassTasks = React.useMemo(() => {
    const list = Array.isArray(tasks) ? [...tasks] : [];
    const filtered = list.filter((t) => isPastDue(t));
    filtered.sort((a, b) => {
      const ad = normalizeDueIso(a) || "0000-01-01";
      const bd = normalizeDueIso(b) || "0000-01-01";
      return String(bd).localeCompare(String(ad));
    });
    return filtered;
  }, [tasks, isPastDue, normalizeDueIso]);

  // ✅ Task row is clickable (no need to click View)
  const TaskRow = React.useCallback(
    ({ t, source }) => {
      const title = t?._title || t?.title || "Task";
      const due = isoDateOnly(t?.due_at || t?._due) || "—";
      const type = (t?._type || t?.type || "").toString();
      const unitTitle = t?.unit_title || t?._unit_title || "";

      const open = () =>
        typeof onOpenTask === "function" ? onOpenTask(t, source) : null;

      return (
        <Paper
          elevation={0}
          onClick={(e) => {
            e.preventDefault?.();
            e.stopPropagation?.();
            open();
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation?.();
              open();
            }
          }}
          sx={{
            p: 1.35,
            borderRadius: 3,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            border: "1px solid rgba(226,232,240,0.92)",
            borderLeft: `5px solid ${t._color || t.color || "#94a3b8"}`,
            background: "linear-gradient(135deg,#ffffff,#f8fafc)",
            boxShadow: "0 8px 18px rgba(15,23,42,0.05)",
            cursor: "pointer",
            transition: "transform 120ms ease, filter 120ms ease",
            "&:hover": { filter: "brightness(0.99)", transform: "translateY(-1px)" },
            "&:focus-visible": {
              outline: `3px solid ${alpha(theme.palette.primary.main, 0.22)}`,
              outlineOffset: 2,
            },
          }}
          title="Click to open task"
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 950, fontSize: 14 }} noWrap>
              {title}
            </Typography>
            <Typography sx={{ fontSize: 12.5, color: "text.secondary" }} noWrap>
              {type ? `${String(type).toUpperCase()} • ` : ""}
              Due: {due}
            </Typography>
            {unitTitle ? (
              <Typography sx={{ fontSize: 12.5, color: "text.secondary" }} noWrap>
                Unit: {unitTitle}
              </Typography>
            ) : null}
          </Box>

          <Button
            size="small"
            variant="text"
            onClick={(e) => {
              e.preventDefault?.();
              e.stopPropagation?.();
              open();
            }}
            sx={{
              textTransform: "none",
              fontSize: 12.5,
              fontWeight: 950,
              borderRadius: 999,
            }}
          >
            View
          </Button>
        </Paper>
      );
    },
    [onOpenTask, theme.palette.primary.main]
  );

  const topChips = (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      sx={{
        flexWrap: "wrap",
        justifyContent: { xs: "flex-start", md: "flex-end" },
      }}
    >
      <Chip
        size="small"
        icon={<ChecklistIcon />}
        label={`${tasks.length} task${tasks.length === 1 ? "" : "s"}`}
        variant="outlined"
        sx={{ borderRadius: 999, fontWeight: 900 }}
      />
      <Chip
        size="small"
        icon={<MenuBookIcon />}
        label={`${units.length} unit${units.length === 1 ? "" : "s"}`}
        variant="outlined"
        sx={{ borderRadius: 999, fontWeight: 900 }}
      />
      <Chip
        size="small"
        icon={<FolderIcon />}
        label={`${resources.length} resource${resources.length === 1 ? "" : "s"}`}
        variant="outlined"
        sx={{ borderRadius: 999, fontWeight: 900 }}
      />
      <Chip
        size="small"
        variant="outlined"
        label={`Today: ${todayIso}`}
        sx={{ borderRadius: 999, fontWeight: 900 }}
        title="Used to determine Past Tasks"
      />
      {pastClassTasks.length ? (
        <Chip
          size="small"
          variant="outlined"
          color="warning"
          label={`Past: ${pastClassTasks.length}`}
          sx={{ borderRadius: 999, fontWeight: 900 }}
        />
      ) : null}
    </Stack>
  );

  return (
    <Box>
      {/* Top mini-bar */}
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.6 }}>
        <Button
          size="small"
          variant="text"
          startIcon={<ArrowBackIcon />}
          onClick={typeof onBack === "function" ? onBack : undefined}
          sx={{ textTransform: "none", fontWeight: 950, borderRadius: 999 }}
        >
          Back
        </Button>

        <Chip
          size="small"
          variant="outlined"
          label={`Section: ${String(sectionId).slice(0, 8)}…`}
          sx={{ borderRadius: 999, fontWeight: 900 }}
        />

        <Box sx={{ flex: 1 }} />

        <Button
          size="small"
          variant="outlined"
          startIcon={<RefreshIcon />}
          onClick={typeof onRefresh === "function" ? onRefresh : undefined}
          sx={{ borderRadius: 999, textTransform: "none", fontWeight: 950 }}
        >
          Refresh
        </Button>
      </Stack>

      {/* ===== Teacher-style big shell (replica vibe) ===== */}
      <SoftContainer sx={{ mb: 2 }}>
        {/* Header block */}
        <Box sx={{ p: { xs: 2, md: 2.25 } }}>
          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={2}
            alignItems={{ xs: "flex-start", md: "center" }}
            justifyContent="space-between"
          >
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
              <Box
                sx={{
                  width: 52,
                  height: 52,
                  borderRadius: 999,
                  display: "grid",
                  placeItems: "center",
                  background: alpha(theme.palette.primary.main, 0.12),
                  border: `1px solid ${alpha(theme.palette.primary.main, 0.22)}`,
                  boxShadow: `0 14px 30px ${alpha(theme.palette.primary.main, 0.12)}`,
                  flex: "0 0 auto",
                }}
              >
                <MenuBookIcon sx={{ fontSize: 24, color: theme.palette.primary.main }} />
              </Box>

              <Box sx={{ minWidth: 0 }}>
                <Typography variant="h5" sx={{ fontWeight: 950, letterSpacing: "-0.02em" }} noWrap>
                  {classTitle}
                </Typography>
                <Typography variant="body2" sx={{ ...MUTED_SX }} noWrap>
                  {classObj?.class_name ? `Class: ${classObj.class_name}` : "Class workspace"}
                  {classObj?.section_code ? ` • Section: ${classObj.section_code}` : ""}
                  {teacherLine ? ` • ${teacherLine}` : ""}
                </Typography>
              </Box>
            </Stack>

            {topChips}
          </Stack>

          <Divider sx={{ mt: 2, mb: 1.6 }} />
        </Box>

        {/* Content body */}
        <Box sx={{ px: { xs: 2, md: 2.25 }, pb: { xs: 2, md: 2.25 } }}>
          {loading && (
            <Paper elevation={0} sx={{ ...CARD_SX, mb: 2 }}>
              <Typography sx={{ fontWeight: 950 }}>Loading class workspace…</Typography>
            </Paper>
          )}

          {!loading && error && (
            <Paper elevation={0} sx={{ ...CARD_SX, mb: 2 }}>
              <Typography color="error" sx={{ fontWeight: 950 }}>
                {error}
              </Typography>
            </Paper>
          )}

          {!loading && !error ? (
            <>
              {/* ===== Quick actions (ACTIVE now shows SOLID BLUE like your screenshot) ===== */}
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "1fr 1fr 1fr 1fr" },
                  gap: 1.5,
                  mb: 2.25,
                }}
              >
                <MiniActionCard
                  icon={<MenuBookIcon sx={{ fontSize: 22 }} />}
                  title="Class Overview"
                  subtitle="Quick highlights and upcoming tasks."
                  onClick={() => setClassTab("overview")}
                  active={classTab === "overview"}
                />
                <MiniActionCard
                  icon={<ChecklistIcon sx={{ fontSize: 22 }} />}
                  title="Tasks"
                  subtitle="Open the tasks list for this class."
                  onClick={() => setClassTab("tasks")}
                  active={classTab === "tasks"}
                />
                <MiniActionCard
                  icon={<FolderIcon sx={{ fontSize: 22 }} />}
                  title="Resources"
                  subtitle="Files, links, and shared materials."
                  onClick={() => setClassTab("resources")}
                  active={classTab === "resources"}
                />
                <MiniActionCard
                  icon={<StarIcon sx={{ fontSize: 22 }} />}
                  title="Unit Plan"
                  subtitle={unitPlanPdf?.url ? "PDF available (read-only)" : "Coming soon (PDF not published)"}
                  onClick={() => setClassTab("unitplan")}
                  disabled={!unitPlanPdf?.url && !unitPlan && sectionUnits.length === 0 && units.length === 0}
                  active={classTab === "unitplan"}
                />
              </Box>

              {/* =========================
                 TAB CONTENT
                 ========================= */}

              {/* OVERVIEW */}
              {classTab === "overview" ? (
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" },
                    gap: 2.25,
                  }}
                >
                  {/* LEFT: Upcoming tasks */}
                  <Paper elevation={0} sx={CARD_SX}>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <ChecklistIcon fontSize="small" />
                      <Typography variant="h6" sx={CARD_TITLE_SX}>
                        Upcoming Tasks
                      </Typography>

                      <Box sx={{ flex: 1 }} />

                      <Chip
                        size="small"
                        variant="outlined"
                        label={`${upcomingClassTasks.length} upcoming`}
                        sx={{ borderRadius: 999, fontWeight: 900 }}
                      />
                    </Stack>

                    <Divider sx={{ mb: 1.4 }} />

                    {upcomingClassTasks.length === 0 ? (
                      <Typography variant="body2" sx={MUTED_SX}>
                        No upcoming tasks found for this class.
                      </Typography>
                    ) : (
                      <Stack spacing={1.05}>
                        {upcomingClassTasks.slice(0, 15).map((t) => (
                          <TaskRow key={t._task_id || t.task_id} t={t} source="class-upcoming" />
                        ))}
                      </Stack>
                    )}

                    {/* Past tasks summary */}
                    {pastClassTasks.length ? (
                      <>
                        <Divider sx={{ my: 1.75 }} />
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                          <Typography variant="subtitle2" sx={{ fontWeight: 950 }}>
                            Past Tasks
                          </Typography>
                          <Chip
                            size="small"
                            color="warning"
                            variant="outlined"
                            label={`${pastClassTasks.length}`}
                            sx={{ borderRadius: 999, fontWeight: 900 }}
                          />
                          <Box sx={{ flex: 1 }} />
                          <Button
                            size="small"
                            variant="text"
                            onClick={() => setClassTab("tasks")}
                            sx={{ textTransform: "none", fontWeight: 950, borderRadius: 999 }}
                          >
                            View all →
                          </Button>
                        </Stack>

                        <Stack spacing={1.05}>
                          {pastClassTasks.slice(0, 6).map((t) => (
                            <TaskRow key={t._task_id || t.task_id} t={t} source="class-past-preview" />
                          ))}
                        </Stack>
                      </>
                    ) : null}
                  </Paper>

                  {/* RIGHT: Unit Plan + Resources */}
                  <Stack spacing={2.25}>
                    <Paper elevation={0} sx={CARD_SX}>
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                        <AutoStoriesIcon fontSize="small" />
                        <Typography variant="h6" sx={CARD_TITLE_SX}>
                          Unit Plan (Read-only)
                        </Typography>

                        <Box sx={{ flex: 1 }} />
                      </Stack>

                      <Divider sx={{ mb: 1.4 }} />

                      {unitPlanPdf?.url ? (
                        <Stack spacing={0.85}>
                          <Typography sx={{ fontWeight: 950, fontSize: 14.25 }}>
                            {unitPlanPdf?.title || "Unit Plan PDF"}
                          </Typography>

                          <Typography variant="body2" sx={MUTED_SX}>
                            Latest unit plan PDF is available for this class.
                            {unitPlanPdf?.updated_at
                              ? ` • Updated: ${isoDateOnly(unitPlanPdf.updated_at)}`
                              : ""}
                          </Typography>

                          {sectionUnits.length ? (
                            <Box sx={{ mt: 0.75 }}>
                              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                                Available unit PDFs:
                              </Typography>
                              <Stack spacing={0.75} sx={{ mt: 0.8 }}>
                                {sectionUnits
                                  .filter((u) => !!u?.pdf?.url)
                                  .slice(0, 6)
                                  .map((u, idx) => (
                                    <Chip
                                      key={u.unit_id || `${idx}`}
                                      size="small"
                                      variant="outlined"
                                      icon={<PictureAsPdfIcon />}
                                      label={`${u.title || "Unit"} • PDF`}
                                      onClick={() => openPdfUrl(u?.pdf?.url)}
                                      sx={{
                                        borderRadius: 999,
                                        width: "fit-content",
                                        cursor: "pointer",
                                        fontWeight: 900,
                                      }}
                                    />
                                  ))}
                              </Stack>
                            </Box>
                          ) : null}

                          <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            If your browser blocks popups, allow popups for this site and click again.
                          </Typography>
                        </Stack>
                      ) : unitPlan ? (
                        <Stack spacing={0.9}>
                          <Typography sx={{ fontWeight: 950, fontSize: 14.25 }}>
                            Unit Plan
                          </Typography>
                          <Typography variant="body2" sx={MUTED_SX}>
                            Unit plan loaded, but no PDF export was found yet.
                          </Typography>

                          {sectionUnits.length ? (
                            <Stack spacing={0.75} sx={{ mt: 0.75 }}>
                              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                                Units detected from tasks:
                              </Typography>
                              {sectionUnits.slice(0, 8).map((u, idx) => (
                                <Chip
                                  key={u.unit_id || `${u.title}-${idx}`}
                                  size="small"
                                  variant="outlined"
                                  label={u.title || "Unit"}
                                  sx={{ borderRadius: 999, width: "fit-content", fontWeight: 900 }}
                                />
                              ))}
                            </Stack>
                          ) : null}
                        </Stack>
                      ) : units.length ? (
                        <Stack spacing={0.9}>
                          <Typography variant="body2" sx={MUTED_SX}>
                            No PDF found yet. For now, your class units are:
                          </Typography>
                          <Stack spacing={0.75}>
                            {units.slice(0, 6).map((u, idx) => (
                              <Chip
                                key={u.unit_id || `${u.title}-${idx}`}
                                size="small"
                                variant="outlined"
                                label={u.title || "Unit"}
                                sx={{ borderRadius: 999, width: "fit-content", fontWeight: 900 }}
                              />
                            ))}
                          </Stack>
                        </Stack>
                      ) : (
                        <Typography variant="body2" sx={MUTED_SX}>
                          No unit plan PDF yet. Once teachers publish the PDF, you’ll see it here.
                        </Typography>
                      )}
                    </Paper>

                    {/* ✅ Resources list: clicking the row/title works (no need to click Open) */}
                    <Paper elevation={0} sx={CARD_SX}>
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                        <FolderIcon fontSize="small" />
                        <Typography variant="h6" sx={CARD_TITLE_SX}>
                          Resources
                        </Typography>

                        <Box sx={{ flex: 1 }} />
                        <Button
                          size="small"
                          variant="text"
                          onClick={() => setClassTab("resources")}
                          sx={{ textTransform: "none", fontWeight: 950, borderRadius: 999 }}
                        >
                          Open →
                        </Button>
                      </Stack>
                      <Divider sx={{ mb: 1.4 }} />

                      {resources.length === 0 ? (
                        <Typography variant="body2" sx={MUTED_SX}>
                          No resources shared yet.
                        </Typography>
                      ) : (
                        <Stack spacing={1.05}>
                          {resources.slice(0, 8).map((r, idx) => {
                            const openRes = () => {
                              // Kept safe: no new behavior (your backend wiring can be added later).
                            };

                            return (
                              <Paper
                                key={r.resource_id || r.id || `${idx}`}
                                elevation={0}
                                onClick={(e) => {
                                  e.preventDefault?.();
                                  e.stopPropagation?.();
                                  openRes();
                                }}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    e.stopPropagation?.();
                                    openRes();
                                  }
                                }}
                                sx={{
                                  p: 1.2,
                                  borderRadius: 3,
                                  border: "1px solid rgba(226,232,240,0.92)",
                                  background: "linear-gradient(135deg,#ffffff,#f8fafc)",
                                  boxShadow: "0 8px 18px rgba(15,23,42,0.04)",
                                  cursor: "pointer",
                                  transition: "transform 120ms ease, filter 120ms ease",
                                  "&:hover": {
                                    filter: "brightness(0.99)",
                                    transform: "translateY(-1px)",
                                  },
                                  "&:focus-visible": {
                                    outline: `3px solid ${alpha(theme.palette.primary.main, 0.18)}`,
                                    outlineOffset: 2,
                                  },
                                }}
                                title="Click to open"
                              >
                                <Stack
                                  direction="row"
                                  spacing={1}
                                  alignItems="center"
                                  justifyContent="space-between"
                                >
                                  <Box sx={{ minWidth: 0 }}>
                                    <Typography sx={{ fontWeight: 950, fontSize: 13.25 }} noWrap>
                                      {r.title || r.name || "Resource"}
                                    </Typography>
                                    <Typography sx={{ fontSize: 12.5, color: "text.secondary" }} noWrap>
                                      {r.kind ? String(r.kind).toUpperCase() : "FILE/LINK/POST"}
                                      {r.created_at ? ` • ${isoDateOnly(r.created_at)}` : ""}
                                    </Typography>
                                  </Box>

                                  <Button
                                    size="small"
                                    variant="text"
                                    onClick={(e) => {
                                      e.preventDefault?.();
                                      e.stopPropagation?.();
                                      openRes();
                                    }}
                                    sx={{ textTransform: "none", fontWeight: 950, borderRadius: 999 }}
                                  >
                                    Open
                                  </Button>
                                </Stack>
                              </Paper>
                            );
                          })}
                        </Stack>
                      )}

                      <Divider sx={{ my: 1.4 }} />
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>
                        Coming soon: teacher posts, student comments, file downloads, and announcements.
                      </Typography>
                    </Paper>
                  </Stack>
                </Box>
              ) : null}

              {/* TASKS TAB */}
              {classTab === "tasks" ? (
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: { xs: "1fr", lg: "1fr 1fr" },
                    gap: 2.25,
                  }}
                >
                  <Paper elevation={0} sx={CARD_SX}>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <ChecklistIcon fontSize="small" />
                      <Typography variant="h6" sx={CARD_TITLE_SX}>
                        Upcoming Tasks
                      </Typography>
                      <Box sx={{ flex: 1 }} />
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`${upcomingClassTasks.length}`}
                        sx={{ borderRadius: 999, fontWeight: 900 }}
                      />
                    </Stack>
                    <Divider sx={{ mb: 1.4 }} />

                    {upcomingClassTasks.length === 0 ? (
                      <Typography variant="body2" sx={MUTED_SX}>
                        No upcoming tasks for this class.
                      </Typography>
                    ) : (
                      <Stack spacing={1.05}>
                        {upcomingClassTasks.slice(0, 40).map((t) => (
                          <TaskRow key={t._task_id || t.task_id} t={t} source="class-upcoming-tab" />
                        ))}
                      </Stack>
                    )}
                  </Paper>

                  <Paper elevation={0} sx={CARD_SX}>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <ChecklistIcon fontSize="small" />
                      <Typography variant="h6" sx={CARD_TITLE_SX}>
                        Past Tasks
                      </Typography>
                      <Box sx={{ flex: 1 }} />
                      <Chip
                        size="small"
                        color="warning"
                        variant="outlined"
                        label={`${pastClassTasks.length}`}
                        sx={{ borderRadius: 999, fontWeight: 900 }}
                      />
                    </Stack>
                    <Divider sx={{ mb: 1.4 }} />

                    {pastClassTasks.length === 0 ? (
                      <Typography variant="body2" sx={MUTED_SX}>
                        No past tasks for this class.
                      </Typography>
                    ) : (
                      <Stack spacing={1.05}>
                        {pastClassTasks.slice(0, 40).map((t) => (
                          <TaskRow key={t._task_id || t.task_id} t={t} source="class-past-tab" />
                        ))}
                      </Stack>
                    )}
                  </Paper>
                </Box>
              ) : null}

              {/* RESOURCES TAB */}
              {classTab === "resources" ? (
                <Paper elevation={0} sx={CARD_SX}>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <FolderIcon fontSize="small" />
                    <Typography variant="h6" sx={CARD_TITLE_SX}>
                      Resources
                    </Typography>
                    <Box sx={{ flex: 1 }} />
                    <Chip
                      size="small"
                      variant="outlined"
                      label={`${resources.length}`}
                      sx={{ borderRadius: 999, fontWeight: 900 }}
                    />
                  </Stack>

                  <Divider sx={{ mb: 1.4 }} />

                  {resources.length === 0 ? (
                    <Typography variant="body2" sx={MUTED_SX}>
                      No resources shared yet.
                    </Typography>
                  ) : (
                    <Stack spacing={1.05}>
                      {resources.slice(0, 40).map((r, idx) => {
                        const openRes = () => {
                          // Kept safe (no new behavior). Add wiring later if needed.
                        };

                        return (
                          <Paper
                            key={r.resource_id || r.id || `${idx}`}
                            elevation={0}
                            onClick={(e) => {
                              e.preventDefault?.();
                              e.stopPropagation?.();
                              openRes();
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                e.stopPropagation?.();
                                openRes();
                              }
                            }}
                            sx={{
                              p: 1.2,
                              borderRadius: 3,
                              border: "1px solid rgba(226,232,240,0.92)",
                              background: "linear-gradient(135deg,#ffffff,#f8fafc)",
                              boxShadow: "0 8px 18px rgba(15,23,42,0.04)",
                              cursor: "pointer",
                              transition: "transform 120ms ease, filter 120ms ease",
                              "&:hover": {
                                filter: "brightness(0.99)",
                                transform: "translateY(-1px)",
                              },
                              "&:focus-visible": {
                                outline: `3px solid ${alpha(theme.palette.primary.main, 0.18)}`,
                                outlineOffset: 2,
                              },
                            }}
                            title="Click to open"
                          >
                            <Stack
                              direction="row"
                              spacing={1}
                              alignItems="center"
                              justifyContent="space-between"
                            >
                              <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontWeight: 950, fontSize: 13.25 }} noWrap>
                                  {r.title || r.name || "Resource"}
                                </Typography>
                                <Typography sx={{ fontSize: 12.5, color: "text.secondary" }} noWrap>
                                  {r.kind ? String(r.kind).toUpperCase() : "FILE/LINK/POST"}
                                  {r.created_at ? ` • ${isoDateOnly(r.created_at)}` : ""}
                                </Typography>
                              </Box>

                              <Button
                                size="small"
                                variant="text"
                                onClick={(e) => {
                                  e.preventDefault?.();
                                  e.stopPropagation?.();
                                  openRes();
                                }}
                                sx={{
                                  textTransform: "none",
                                  fontWeight: 950,
                                  borderRadius: 999,
                                }}
                              >
                                Open
                              </Button>
                            </Stack>
                          </Paper>
                        );
                      })}
                    </Stack>
                  )}

                  <Divider sx={{ my: 1.4 }} />
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    Coming soon: teacher posts, student comments, file downloads, and announcements.
                  </Typography>
                </Paper>
              ) : null}

              {/* UNIT PLAN TAB */}
              {classTab === "unitplan" ? (
                <Paper elevation={0} sx={CARD_SX}>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <AutoStoriesIcon fontSize="small" />
                    <Typography variant="h6" sx={CARD_TITLE_SX}>
                      Unit Plan (Read-only)
                    </Typography>
                    <Box sx={{ flex: 1 }} />
                  </Stack>

                  <Divider sx={{ mb: 1.4 }} />

                  {sectionUnits.length > 0 ? (
                    <Stack spacing={1}>
                      <Typography variant="subtitle1" sx={{ fontWeight: 950 }}>
                        Units for this class
                      </Typography>

                      <Stack spacing={1.05}>
                        {sectionUnits.map((unit, idx) => {
                          const unitTitle = unit?.title || "Untitled Unit";
                          const unitId = unit?.unit_id ? String(unit.unit_id) : "";
                          const unitPdfUrl = unit?.pdf?.url ? String(unit.pdf.url) : "";
                          const hasUnitPdf = !!unitPdfUrl;
                          const canOpen = hasUnitPdf || !!unitPlanPdf?.url;

                          const openUnit = () => {
                            const opened = hasUnitPdf
                              ? openPdfUrl(unitPdfUrl)
                              : unitPlanPdf?.url
                              ? openPdfUrl(unitPlanPdf.url)
                              : false;
                            return opened;
                          };

                          return (
                            <Paper
                              key={unit.unit_id || `${idx}`}
                              elevation={0}
                              onClick={(e) => {
                                if (!canOpen) return;
                                e.preventDefault?.();
                                e.stopPropagation?.();
                                openUnit();
                              }}
                              role={canOpen ? "button" : undefined}
                              tabIndex={canOpen ? 0 : -1}
                              onKeyDown={(e) => {
                                if (!canOpen) return;
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  e.stopPropagation?.();
                                  openUnit();
                                }
                              }}
                              sx={{
                                p: 1.35,
                                borderRadius: 3,
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 1.25,
                                border: "1px solid rgba(226,232,240,0.92)",
                                borderLeft: `6px solid ${
                                  hasUnitPdf ? theme.palette.primary.main : "#94a3b8"
                                }`,
                                background: "linear-gradient(135deg,#ffffff,#f8fafc)",
                                boxShadow: "0 8px 18px rgba(15,23,42,0.05)",
                                cursor: canOpen ? "pointer" : "default",
                                opacity: canOpen ? 1 : 0.65,
                                transition: "transform 120ms ease, filter 120ms ease",
                                "&:hover": canOpen
                                  ? { filter: "brightness(0.99)", transform: "translateY(-1px)" }
                                  : undefined,
                                "&:focus-visible": canOpen
                                  ? {
                                      outline: `3px solid ${alpha(theme.palette.primary.main, 0.18)}`,
                                      outlineOffset: 2,
                                    }
                                  : undefined,
                              }}
                              title={canOpen ? "Click to open PDF" : "No PDF available yet"}
                            >
                              <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontWeight: 950, fontSize: 14 }} noWrap>
                                  {unitTitle}
                                </Typography>

                                <Typography
                                  variant="caption"
                                  sx={{ color: "text.secondary", display: "block" }}
                                  noWrap
                                >
                                  {unitId ? `Unit ID: ${unitId.slice(0, 8)}…` : "No Unit ID found"}
                                </Typography>

                                <Typography
                                  variant="caption"
                                  sx={{ color: "text.secondary", display: "block" }}
                                  noWrap
                                >
                                  {hasUnitPdf
                                    ? "PDF published"
                                    : unitPlanPdf?.url
                                    ? "No unit PDF, but latest class PDF available"
                                    : "No PDF available yet"}
                                </Typography>
                              </Box>

                              <Button
                                size="small"
                                variant={hasUnitPdf ? "contained" : "outlined"}
                                startIcon={<PictureAsPdfIcon />}
                                disabled={!canOpen}
                                onClick={(e) => {
                                  e.preventDefault?.();
                                  e.stopPropagation?.();
                                  if (!canOpen) return;
                                  openUnit();
                                }}
                                sx={{
                                  textTransform: "none",
                                  fontSize: 12.5,
                                  fontWeight: 950,
                                  borderRadius: 999,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                Open PDF
                              </Button>
                            </Paper>
                          );
                        })}
                      </Stack>

                      {!unitPlanPdf?.url &&
                      sectionUnits.filter((u) => !!u?.pdf?.url).length === 0 ? (
                        <Typography variant="caption" sx={{ color: "text.secondary" }}>
                          No PDFs published yet for this class.
                        </Typography>
                      ) : null}
                    </Stack>
                  ) : (
                    <Typography variant="body2" sx={MUTED_SX}>
                      No units available for this class.
                    </Typography>
                  )}
                </Paper>
              ) : null}
            </>
          ) : null}
        </Box>
      </SoftContainer>
    </Box>
  );
}

export default StudentClassWorkspace;
