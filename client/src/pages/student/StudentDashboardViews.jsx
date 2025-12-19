//C:\Users\otunb\openacademy\client\src\pages\student\StudentDashboardViews.jsx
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
} from "@mui/material";

import EventIcon from "@mui/icons-material/Event";
import ChecklistIcon from "@mui/icons-material/Checklist";
import ScheduleIcon from "@mui/icons-material/Schedule";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import FolderIcon from "@mui/icons-material/Folder";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import RefreshIcon from "@mui/icons-material/Refresh";

function isoDateOnly(v) {
  if (!v) return "";
  const s = String(v);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

/* =========================
   Shared card style (pro + consistent)
   ========================= */
const CARD_SX = {
  p: 2.75,
  borderRadius: 3,
  backgroundColor: "#fff",
  border: "1px solid rgba(226,232,240,0.92)",
  boxShadow: "0 18px 50px rgba(15,23,42,0.06)",
};

const CARD_TITLE_SX = { fontWeight: 950, letterSpacing: "-0.02em" };
const MUTED_SX = { color: "text.secondary", fontSize: 13.5 };

/* =========================
   TIMETABLE CONSTANTS (ManageBac-style)
   ========================= */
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

/* =========================
   TIMETABLE GRID (Full weekly block layout)
   ========================= */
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
    <Table
      size="small"
      sx={{
        tableLayout: "fixed",
        borderCollapse: "separate",
        borderSpacing: 0,
        border: (theme) => `1px solid ${theme.palette.divider}`,
        borderRadius: 2.5,
        overflow: "hidden",
        backgroundColor: "background.paper",
      }}
    >
      <TableHead>
        <TableRow>
          <TableCell
            sx={{
              width: 150,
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
                      p: 0.85,
                      verticalAlign: "top",
                      borderRight: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                      borderBottom: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                      "&:last-of-type": { borderRight: "none" },
                    }}
                  >
                    {cellItems.length === 0 ? (
                      <Box sx={{ minHeight: 78 }} />
                    ) : (
                      cellItems.map((it, idx) => {
                        const title =
                          it.subject_name ||
                          it.class_name ||
                          it.section_code ||
                          "Class";

                        const subtitleParts = [];
                        if (it.section_code)
                          subtitleParts.push(it.section_code);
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
                              console.log(
                                "[StudentTimetableGrid] block click -> open class",
                                {
                                  section_id: it.section_id,
                                  day: it.day_of_week,
                                  block: it.block_number,
                                  raw: it.raw,
                                }
                              );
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
                                console.log(
                                  "[StudentTimetableGrid] block key -> open class",
                                  {
                                    section_id: it.section_id,
                                    day: it.day_of_week,
                                    block: it.block_number,
                                  }
                                );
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
                              mb: 0.85,
                              p: 1.15,
                              borderRadius: 2.25,
                              bgcolor: "background.paper",
                              border: (theme) =>
                                `1px solid ${theme.palette.grey[300]}`,
                              boxShadow: "0 10px 25px rgba(15,23,42,0.06)",
                              cursor: canOpen ? "pointer" : "default",
                              transition:
                                "transform 120ms ease, filter 120ms ease",
                              "&:hover": canOpen
                                ? {
                                    filter: "brightness(0.985)",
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
  );
}

export function StudentStatsRow({
  schoolEventsCount = 0,
  tasksCount = 0,
  timetableCount = 0,
}) {
  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      sx={{ flexWrap: "wrap" }}
    >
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

export function StudentCalendarCard({
  title,
  year,
  monthIndex0,
  calendarDays = [],
  eventsByDay = {},
  dueDaySet,
  pad2,
  openTask,
  openSchoolEvent, // ✅ NEW
}) {
  return (
    <Paper elevation={0} sx={CARD_SX}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        sx={{ mb: 2 }}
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
          borderRadius: 2.5,
          overflow: "hidden",
          background: "#fff",
        }}
      >
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
          <Box
            key={day}
            sx={{
              background: "linear-gradient(180deg,#fbfdff,#f8fafc)",
              py: 1.05,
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
                minHeight: 98,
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
                        if (typeof openTask === "function") {
                          openTask(evt?.task || evt, "calendar-pill");
                        }
                        return;
                      }

                      if (typeof openSchoolEvent === "function") {
                        openSchoolEvent(evt, "calendar-school-event");
                      }
                    }}
                    role={canOpen ? "button" : undefined}
                    tabIndex={canOpen ? 0 : -1}
                    onKeyDown={(e) => {
                      if (!canOpen) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation?.();

                        if (isTask) {
                          if (typeof openTask === "function") {
                            openTask(evt?.task || evt, "calendar-pill-key");
                          }
                        } else {
                          if (typeof openSchoolEvent === "function") {
                            openSchoolEvent(evt, "calendar-school-event-key");
                          }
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
                        ? { filter: "brightness(0.985)" }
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

export function StudentTasksCard({ tasks = [], onOpenTask }) {
  return (
    <Paper elevation={0} sx={CARD_SX}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        sx={{ mb: 1.25 }}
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

      <Divider sx={{ mb: 1.75 }} />

      {tasks.length === 0 ? (
        <Typography variant="body2" sx={MUTED_SX}>
          No tasks due this month.
        </Typography>
      ) : (
        <Stack spacing={1.25}>
          {tasks.map((t) => (
            <Paper
              key={t._task_id}
              elevation={0}
              sx={{
                p: 1.6,
                borderRadius: 2.5,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                borderLeft: `5px solid ${t._color}`,
                background: "linear-gradient(135deg,#ffffff,#f8fafc)",
                boxShadow: "0 10px 25px rgba(15,23,42,0.06)",
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 950, fontSize: 14.25 }} noWrap>
                  {t._title}
                </Typography>
                <Typography
                  sx={{ fontSize: 12.5, color: "text.secondary" }}
                  noWrap
                >
                  {t._type ? `${t._type} • ` : ""}Due: {t._due || "—"}
                </Typography>
              </Box>

              <Button
                size="small"
                variant="text"
                onClick={() =>
                  typeof onOpenTask === "function"
                    ? onOpenTask(t, "tasks-list")
                    : null
                }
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
          ))}
        </Stack>
      )}
    </Paper>
  );
}

/* =========================
   Timetable preview card
   ========================= */
export function StudentTimetableCard({ timetableItems = [], onOpenTimetable }) {
  const count = Array.isArray(timetableItems) ? timetableItems.length : 0;

  return (
    <Paper elevation={0} sx={CARD_SX}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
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

      <Divider sx={{ mb: 1.75 }} />

      <Typography variant="body2" sx={MUTED_SX}>
        View your full weekly timetable in block format.
      </Typography>

      <Box sx={{ mt: 1.75 }}>
        <Button
          size="small"
          variant="contained"
          onClick={() =>
            typeof onOpenTimetable === "function" ? onOpenTimetable() : null
          }
          sx={{
            borderRadius: 999,
            textTransform: "none",
            fontWeight: 950,
            px: 2,
          }}
        >
          Open timetable
        </Button>
      </Box>
    </Paper>
  );
}

/* =========================
   FULL TIMETABLE VIEW (block-style grid)
   ========================= */
export function StudentTimetableView({
  timetableItems = [],
  blockTimes,
  onBack,
  onOpenClass,
}) {
  const hasItems = Array.isArray(timetableItems) && timetableItems.length > 0;

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2.25 }}>
        <Button
          size="small"
          variant="text"
          startIcon={<ArrowBackIcon />}
          onClick={typeof onBack === "function" ? onBack : undefined}
          sx={{ textTransform: "none", fontWeight: 950, borderRadius: 999 }}
        >
          Back
        </Button>

        <Typography
          variant="h5"
          sx={{ fontWeight: 950, letterSpacing: "-0.02em" }}
        >
          My Timetable
        </Typography>

        <Box sx={{ flex: 1 }} />

        <Chip
          size="small"
          variant="outlined"
          label={`${
            Array.isArray(timetableItems) ? timetableItems.length : 0
          } slot${
            Array.isArray(timetableItems) && timetableItems.length === 1
              ? ""
              : "s"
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
              console.log("[StudentTimetableView] onSelectClass", {
                sectionId,
                meta,
              });
              if (typeof onOpenClass === "function")
                onOpenClass(sectionId, meta);
            }}
          />
        )}
      </Paper>
    </Box>
  );
}

/* =========================
   STUDENT CLASS WORKSPACE
   ========================= */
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
  const classTitle =
    classObj?.subject_name ||
    classObj?.class_name ||
    classObj?.section_code ||
    "Class";

  const teacherLine =
    classObj?.teacher_name || classObj?.teacher_email
      ? `${classObj?.teacher_name || "Teacher"}${
          classObj?.teacher_email ? ` • ${classObj.teacher_email}` : ""
        }`
      : "";

  const openPdf = React.useCallback(() => {
    const url = unitPlanPdf?.url || "";
    console.log("[StudentClassWorkspace] openPdf()", {
      hasUrl: !!url,
      source: unitPlanPdf?.source || null,
      kind: unitPlanPdf?.kind || null,
    });
    if (!url) return;
    try {
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (_) {
      try {
        window.location.assign(url);
      } catch (__) {}
    }
  }, [unitPlanPdf]);

  const sectionUnits = Array.isArray(unitPlan?.units) ? unitPlan.units : [];

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2.25 }}>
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

      <Paper elevation={0} sx={{ ...CARD_SX, mb: 3 }}>
        <Stack
          direction={{ xs: "column", md: "row" }}
          spacing={2}
          alignItems={{ xs: "flex-start", md: "center" }}
          justifyContent="space-between"
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="h5"
              sx={{ fontWeight: 950, letterSpacing: "-0.02em" }}
              noWrap
            >
              {classTitle}
            </Typography>
            <Typography variant="body2" sx={MUTED_SX}>
              {classObj?.class_name ? `Class: ${classObj.class_name}` : ""}
              {classObj?.section_code
                ? ` • Section: ${classObj.section_code}`
                : ""}
              {teacherLine ? ` • ${teacherLine}` : ""}
            </Typography>
          </Box>

          <Stack
            direction="row"
            spacing={1}
            alignItems="center"
            sx={{ flexWrap: "wrap" }}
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
              label={`${resources.length} resource${
                resources.length === 1 ? "" : "s"
              }`}
              variant="outlined"
              sx={{ borderRadius: 999, fontWeight: 900 }}
            />
          </Stack>
        </Stack>
      </Paper>

      {loading && (
        <Paper
          elevation={0}
          sx={{
            p: 3,
            borderRadius: 3,
            border: "1px solid rgba(226,232,240,0.9)",
            mb: 3,
          }}
        >
          <Typography sx={{ fontWeight: 950 }}>
            Loading class workspace…
          </Typography>
        </Paper>
      )}

      {!loading && error && (
        <Paper
          elevation={0}
          sx={{
            p: 3,
            borderRadius: 3,
            border: "1px solid rgba(226,232,240,0.9)",
            mb: 3,
          }}
        >
          <Typography color="error" sx={{ fontWeight: 950 }}>
            {error}
          </Typography>
        </Paper>
      )}

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" },
          gap: 3,
        }}
      >
        {/* LEFT: Upcoming tasks */}
        <Paper elevation={0} sx={CARD_SX}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
            <ChecklistIcon fontSize="small" />
            <Typography variant="h6" sx={CARD_TITLE_SX}>
              Upcoming Tasks
            </Typography>
          </Stack>
          <Divider sx={{ mb: 1.75 }} />

          {tasks.length === 0 ? (
            <Typography variant="body2" sx={MUTED_SX}>
              No tasks found for this class yet.
            </Typography>
          ) : (
            <Stack spacing={1.25}>
              {tasks.slice(0, 15).map((t) => (
                <Paper
                  key={t._task_id || t.task_id}
                  elevation={0}
                  sx={{
                    p: 1.6,
                    borderRadius: 2.5,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    borderLeft: `5px solid ${t._color || t.color || "#94a3b8"}`,
                    background: "linear-gradient(135deg,#ffffff,#f8fafc)",
                    boxShadow: "0 10px 25px rgba(15,23,42,0.06)",
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography
                      sx={{ fontWeight: 950, fontSize: 14.25 }}
                      noWrap
                    >
                      {t._title || t.title || "Task"}
                    </Typography>
                    <Typography
                      sx={{ fontSize: 12.5, color: "text.secondary" }}
                      noWrap
                    >
                      {t._type || t.type
                        ? `${String(t._type || t.type).toUpperCase()} • `
                        : ""}
                      Due: {isoDateOnly(t.due_at || t._due) || "—"}
                    </Typography>
                    {(t.unit_title || t._unit_title) && (
                      <Typography
                        sx={{ fontSize: 12.5, color: "text.secondary" }}
                        noWrap
                      >
                        Unit: {t.unit_title || t._unit_title}
                      </Typography>
                    )}
                  </Box>

                  <Button
                    size="small"
                    variant="text"
                    onClick={() =>
                      typeof onOpenTask === "function"
                        ? onOpenTask(t, "class-upcoming")
                        : null
                    }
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
              ))}
            </Stack>
          )}
        </Paper>

        {/* RIGHT: Unit Plan PDF + Resources */}
        <Stack spacing={3}>
          <Paper elevation={0} sx={CARD_SX}>
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{ mb: 1 }}
            >
              <AutoStoriesIcon fontSize="small" />
              <Typography variant="h6" sx={CARD_TITLE_SX}>
                Unit Plan (Read-only)
              </Typography>

              <Box sx={{ flex: 1 }} />

              {unitPlanPdf?.url ? (
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<PictureAsPdfIcon />}
                  onClick={openPdf}
                  sx={{
                    borderRadius: 999,
                    textTransform: "none",
                    fontWeight: 950,
                    px: 2,
                  }}
                >
                  Open latest PDF
                </Button>
              ) : null}
            </Stack>

            <Divider sx={{ mb: 1.75 }} />

            {unitPlanPdf?.url ? (
              <Stack spacing={0.9}>
                <Typography sx={{ fontWeight: 950, fontSize: 14.5 }}>
                  {unitPlanPdf?.title || "Unit Plan PDF"}
                </Typography>

                <Typography variant="body2" sx={MUTED_SX}>
                  Latest unit plan PDF is available for this class.
                  {unitPlanPdf?.updated_at
                    ? ` • Updated: ${isoDateOnly(unitPlanPdf.updated_at)}`
                    : ""}
                </Typography>

                <Stack
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  sx={{ mt: 0.5, flexWrap: "wrap" }}
                >
                  <Chip
                    size="small"
                    variant="outlined"
                    label={
                      unitPlanPdf?.filename
                        ? `File: ${unitPlanPdf.filename}`
                        : "PDF"
                    }
                    sx={{ borderRadius: 999, fontWeight: 900 }}
                  />
                  <Chip
                    size="small"
                    variant="outlined"
                    label={
                      unitPlanPdf?.kind
                        ? `Source: ${unitPlanPdf.kind}`
                        : "Source: URL"
                    }
                    sx={{ borderRadius: 999, fontWeight: 900 }}
                  />
                  {unitPlanPdf?.meta?.unit_id ? (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={`Unit: ${String(unitPlanPdf.meta.unit_id).slice(
                        0,
                        8
                      )}…`}
                      sx={{ borderRadius: 999, fontWeight: 900 }}
                    />
                  ) : null}
                </Stack>

                {sectionUnits.length ? (
                  <Box sx={{ mt: 1 }}>
                    <Typography
                      variant="caption"
                      sx={{ color: "text.secondary" }}
                    >
                      Available unit plan PDFs (if published):
                    </Typography>
                    <Stack spacing={0.75} sx={{ mt: 0.9 }}>
                      {sectionUnits
                        .filter((u) => !!u?.pdf?.url)
                        .slice(0, 6)
                        .map((u, idx) => (
                          <Chip
                            key={u.unit_id || `${idx}`}
                            size="small"
                            variant="outlined"
                            label={`${u.title || "Unit"} • PDF`}
                            onClick={() => {
                              const url = u?.pdf?.url ? String(u.pdf.url) : "";
                              if (!url) return;
                              try {
                                window.open(
                                  url,
                                  "_blank",
                                  "noopener,noreferrer"
                                );
                              } catch (_) {
                                try {
                                  window.location.assign(url);
                                } catch (__) {}
                              }
                            }}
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
                  If your browser blocks popups, allow popups for this site and
                  click again.
                </Typography>
              </Stack>
            ) : unitPlan ? (
              <Stack spacing={1}>
                <Typography sx={{ fontWeight: 950, fontSize: 14.5 }}>
                  Unit Plan
                </Typography>
                <Typography variant="body2" sx={MUTED_SX}>
                  Unit plan loaded, but no PDF export was found yet.
                </Typography>

                {sectionUnits.length ? (
                  <Stack spacing={0.75} sx={{ mt: 1 }}>
                    <Typography
                      variant="caption"
                      sx={{ color: "text.secondary" }}
                    >
                      Units detected from tasks:
                    </Typography>
                    {sectionUnits.slice(0, 8).map((u, idx) => (
                      <Chip
                        key={u.unit_id || `${u.title}-${idx}`}
                        size="small"
                        variant="outlined"
                        label={u.title || "Unit"}
                        sx={{
                          borderRadius: 999,
                          width: "fit-content",
                          fontWeight: 900,
                        }}
                      />
                    ))}
                  </Stack>
                ) : null}
              </Stack>
            ) : units.length ? (
              <Stack spacing={1}>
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
                      sx={{
                        borderRadius: 999,
                        width: "fit-content",
                        fontWeight: 900,
                      }}
                    />
                  ))}
                </Stack>
              </Stack>
            ) : (
              <Typography variant="body2" sx={MUTED_SX}>
                No unit plan PDF yet. Once teachers finalize unit planning and
                publish the PDF, you’ll see it here.
              </Typography>
            )}
          </Paper>

          <Paper elevation={0} sx={CARD_SX}>
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{ mb: 1 }}
            >
              <FolderIcon fontSize="small" />
              <Typography variant="h6" sx={CARD_TITLE_SX}>
                Resources
              </Typography>
            </Stack>
            <Divider sx={{ mb: 1.75 }} />

            {resources.length === 0 ? (
              <Typography variant="body2" sx={MUTED_SX}>
                No resources shared yet. Teachers will post handouts, files,
                links, and class posts here.
              </Typography>
            ) : (
              <Stack spacing={1.15}>
                {resources.slice(0, 8).map((r, idx) => (
                  <Paper
                    key={r.resource_id || r.id || `${idx}`}
                    elevation={0}
                    sx={{
                      p: 1.35,
                      borderRadius: 2.5,
                      border: "1px solid rgba(226,232,240,0.92)",
                      background: "linear-gradient(135deg,#ffffff,#f8fafc)",
                      boxShadow: "0 10px 25px rgba(15,23,42,0.05)",
                    }}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      justifyContent="space-between"
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography
                          sx={{ fontWeight: 950, fontSize: 13.25 }}
                          noWrap
                        >
                          {r.title || r.name || "Resource"}
                        </Typography>
                        <Typography
                          sx={{ fontSize: 12.5, color: "text.secondary" }}
                          noWrap
                        >
                          {r.kind
                            ? String(r.kind).toUpperCase()
                            : "FILE/LINK/POST"}{" "}
                          {r.created_at
                            ? ` • ${isoDateOnly(r.created_at)}`
                            : ""}
                        </Typography>
                      </Box>

                      <Button
                        size="small"
                        variant="text"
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
                ))}
              </Stack>
            )}

            <Divider sx={{ my: 1.75 }} />
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Coming soon: teacher posts, student comments, file downloads, and
              class announcements.
            </Typography>
          </Paper>
        </Stack>
      </Box>
    </Box>
  );
}
