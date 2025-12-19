// C:\Users\otunb\openacademy\client\src\pages\teacher\TeacherDashboardViews.jsx

import React from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "react-oidc-context";
import {
  Box,
  Paper,
  Stack,
  Typography,
  Chip,
  Button,
  CircularProgress,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TextField,
} from "@mui/material";

import ClassIcon from "@mui/icons-material/Class";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import GradeIcon from "@mui/icons-material/Grade";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";

/* =========================
   ATTENDANCE COLOURS
   ========================= */

export const ATTENDANCE_COLORS = {
  Present: "#4caf50",
  Absent: "#f44336",
  Excused: "#ff9800",
  Late: "#2196f3",
};

function getAttendanceColorByStatus(status) {
  switch (status) {
    case "PRESENT":
      return ATTENDANCE_COLORS.Present;
    case "ABSENT":
      return ATTENDANCE_COLORS.Absent;
    case "EXCUSED":
      return ATTENDANCE_COLORS.Excused;
    case "LATE":
      return ATTENDANCE_COLORS.Late;
    default:
      return undefined;
  }
}

/* =========================
   WEEKLY TIMETABLE GRID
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

function useBlockTimes() {
  const [blockTimes] = React.useState(() => {
    try {
      if (typeof window === "undefined") return DEFAULT_BLOCK_TIMES;
      const saved = localStorage.getItem("section_block_times");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          return { ...DEFAULT_BLOCK_TIMES, ...parsed };
        }
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn("Failed to load block times from localStorage", e);
    }
    return DEFAULT_BLOCK_TIMES;
  });

  return blockTimes;
}

function deriveBlockNumberFromSlot(slot, blockTimes) {
  if (slot?.block_number) return slot.block_number;

  if (slot?.period_name) {
    const m = /(\d+)/.exec(slot.period_name);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= BLOCK_NUMBERS.length) return n;
    }
  }

  if (slot?.start_time && blockTimes) {
    const startHHmm = String(slot.start_time).slice(0, 5);
    const match = Object.entries(blockTimes).find(
      ([, label]) => typeof label === "string" && label.startsWith(startHHmm)
    );
    if (match) {
      const [bnStr] = match;
      const bn = parseInt(bnStr, 10);
      if (Number.isFinite(bn)) return bn;
    }
  }

  return null;
}

function buildTeacherTimetableGrid(items = [], blockTimes) {
  const map = {};
  items.forEach((slot) => {
    const day = slot?.weekday;
    if (!day) return;

    const block = deriveBlockNumberFromSlot(slot, blockTimes);
    if (!block) return;

    if (!map[day]) map[day] = {};
    if (!map[day][block]) map[day][block] = [];
    map[day][block].push(slot);
  });
  return map;
}

function WeeklyTimetableTable({ items, blockTimes, onSlotClick }) {
  const timetableByDayBlock = React.useMemo(
    () => buildTeacherTimetableGrid(items, blockTimes),
    [items, blockTimes]
  );

  return (
    <Table
      size="small"
      sx={{
        tableLayout: "fixed",
        borderCollapse: "separate",
        borderSpacing: 0,
        border: (theme) => `1px solid ${theme.palette.divider}`,
        borderRadius: 2,
        overflow: "hidden",
        backgroundColor: "background.paper",
        mt: 1,
      }}
    >
      <TableHead>
        <TableRow>
          <TableCell
            sx={{
              width: 130,
              backgroundColor: "grey.50",
              borderRight: (theme) => `1px solid ${theme.palette.divider}`,
              borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
            }}
          >
            <Typography variant="caption" sx={{ fontWeight: 600 }}>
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
                sx={{ fontWeight: 600, display: "block" }}
              >
                {day.label}
              </Typography>
            </TableCell>
          ))}
        </TableRow>
      </TableHead>

      <TableBody>
        {BLOCK_NUMBERS.map((block) => {
          const timeLabel = blockTimes?.[block] || "";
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
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                  P{block}
                </Typography>
                {timeLabel && (
                  <Typography
                    variant="caption"
                    sx={{ display: "block", opacity: 0.7 }}
                  >
                    {timeLabel}
                  </Typography>
                )}
              </TableCell>

              {DAYS_OF_WEEK.map((day) => {
                const cellItems =
                  (timetableByDayBlock[day.value] || {})[block] || [];

                return (
                  <TableCell
                    key={day.value}
                    sx={{
                      p: 0.75,
                      verticalAlign: "top",
                      borderRight: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                      borderBottom: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                      "&:last-of-type": { borderRight: "none" },
                    }}
                  >
                    {cellItems.length === 0 ? (
                      <Box sx={{ minHeight: 72 }} />
                    ) : (
                      cellItems.map((slot, idx) => (
                        <Box
                          key={`${day.value}-${block}-${idx}`}
                          onClick={() => onSlotClick && onSlotClick(slot)}
                          sx={{
                            mb: 0.75,
                            p: 1,
                            borderRadius: 1.5,
                            bgcolor: "background.paper",
                            border: (theme) =>
                              `1px solid ${theme.palette.grey[300]}`,
                            boxShadow: 1,
                            fontSize: 12,
                            cursor: onSlotClick ? "pointer" : "default",
                            "&:hover": onSlotClick
                              ? { boxShadow: 2, borderColor: "primary.main" }
                              : undefined,
                          }}
                        >
                          <Typography
                            variant="body2"
                            sx={{ fontWeight: 500, fontSize: 13 }}
                            noWrap
                          >
                            {slot.subject_name ||
                              slot.class_name ||
                              slot.section_code}
                          </Typography>

                          <Typography
                            variant="caption"
                            sx={{ display: "block", opacity: 0.8 }}
                            noWrap
                          >
                            {slot.class_name ? slot.class_name : ""}
                            {slot.year_level
                              ? ` • Year ${slot.year_level}`
                              : ""}
                            {slot.section_code ? ` • ${slot.section_code}` : ""}
                          </Typography>

                          {(slot.start_time || slot.end_time) && (
                            <Typography
                              variant="caption"
                              sx={{ display: "block", opacity: 0.7 }}
                              noWrap
                            >
                              {slot.period_name ? `${slot.period_name} • ` : ""}
                              {slot.start_time
                                ? String(slot.start_time).slice(0, 5)
                                : ""}
                              {slot.end_time
                                ? ` - ${String(slot.end_time).slice(0, 5)}`
                                : ""}
                              {slot.room ? ` • Room ${slot.room}` : ""}
                            </Typography>
                          )}
                        </Box>
                      ))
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

/* =========================
   ATTENDANCE PANEL
   ========================= */

export function ClassAttendancePanel({
  section,
  date,
  onChangeDate,
  attendance,
  loading,
  error,
  onSave,
  onStudentClick,
}) {
  const [rows, setRows] = React.useState(attendance || []);

  React.useEffect(() => {
    setRows(attendance || []);
  }, [attendance]);

  const handleDateChange = (event) => {
    const newDate = event.target.value;
    if (onChangeDate) onChangeDate(newDate);
  };

  const setStatusForStudent = (studentId, statusValue) => {
    setRows((prev) =>
      prev.map((r) =>
        r.student_id === studentId
          ? { ...r, attendance_status: statusValue }
          : r
      )
    );
  };

  const setStatusForAll = (statusValue) => {
    setRows((prev) =>
      prev.map((r) => ({ ...r, attendance_status: statusValue }))
    );
  };

  const setRemarkForStudent = (studentId, remarkValue) => {
    setRows((prev) =>
      prev.map((r) =>
        r.student_id === studentId ? { ...r, remark: remarkValue } : r
      )
    );
  };

  const handleSave = () => {
    if (!onSave) return;
    const records = rows
      .filter((r) => r.attendance_status && r.attendance_status.length > 0)
      .map((r) => ({
        student_id: r.student_id,
        status: r.attendance_status,
        remark: r.remark || null,
      }));
    onSave(records);
  };

  const summary = React.useMemo(() => {
    const result = { PRESENT: 0, ABSENT: 0, EXCUSED: 0, LATE: 0, UNMARKED: 0 };
    rows.forEach((r) => {
      if (!r.attendance_status) result.UNMARKED += 1;
      else if (result[r.attendance_status] !== undefined)
        result[r.attendance_status] += 1;
    });
    return result;
  }, [rows]);

  const ATTENDANCE_OPTIONS = [
    { value: "PRESENT", label: "P", fullLabel: "Present" },
    { value: "ABSENT", label: "A", fullLabel: "Absent" },
    { value: "EXCUSED", label: "E", fullLabel: "Excused" },
    { value: "LATE", label: "L", fullLabel: "Late" },
  ];

  return (
    <Box sx={{ mt: 3 }}>
      <Stack
        direction={{ xs: "column", md: "row" }}
        justifyContent="space-between"
        alignItems={{ xs: "flex-start", md: "center" }}
        spacing={2}
        sx={{ mb: 2 }}
      >
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
            Daily Attendance
          </Typography>
          <Typography
            variant="body2"
            sx={{ color: "text.secondary", fontSize: 13 }}
          >
            Mark attendance for students enrolled in this class.
          </Typography>
        </Box>

        <Stack direction="row" spacing={2} alignItems="center">
          <TextField
            label="Date"
            type="date"
            size="small"
            value={date || ""}
            onChange={handleDateChange}
            InputLabelProps={{ shrink: true }}
          />
          <Button
            variant="contained"
            size="small"
            color="primary"
            sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
            disabled={loading || rows.length === 0}
            onClick={handleSave}
          >
            Save Attendance
          </Button>
        </Stack>
      </Stack>

      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1.5}
        alignItems={{ xs: "flex-start", sm: "center" }}
        justifyContent="space-between"
        sx={{ mb: 1.5, px: 1.5, py: 1, borderRadius: 2, bgcolor: "grey.50" }}
      >
        <Stack direction="row" spacing={1} flexWrap="wrap">
          <Chip
            size="small"
            label={`Present: ${summary.PRESENT}`}
            sx={{
              backgroundColor: `${ATTENDANCE_COLORS.Present}22`,
              color: ATTENDANCE_COLORS.Present,
            }}
          />
          <Chip
            size="small"
            label={`Absent: ${summary.ABSENT}`}
            sx={{
              backgroundColor: `${ATTENDANCE_COLORS.Absent}22`,
              color: ATTENDANCE_COLORS.Absent,
            }}
          />
          <Chip
            size="small"
            label={`Excused: ${summary.EXCUSED}`}
            sx={{
              backgroundColor: `${ATTENDANCE_COLORS.Excused}22`,
              color: ATTENDANCE_COLORS.Excused,
            }}
          />
          <Chip
            size="small"
            label={`Late: ${summary.LATE}`}
            sx={{
              backgroundColor: `${ATTENDANCE_COLORS.Late}22`,
              color: ATTENDANCE_COLORS.Late,
            }}
          />
          <Chip
            size="small"
            label={`Unmarked: ${summary.UNMARKED}`}
            variant="outlined"
          />
        </Stack>

        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="caption" sx={{ opacity: 0.8 }}>
            Mark all as:
          </Typography>
          {ATTENDANCE_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              size="small"
              variant="outlined"
              sx={{ minWidth: 36, px: 1, borderRadius: 999, fontSize: 12 }}
              onClick={() => setStatusForAll(opt.value)}
            >
              {opt.label}
            </Button>
          ))}
        </Stack>
      </Stack>

      {loading && (
        <Box
          sx={{
            py: 3,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 1,
          }}
        >
          <CircularProgress size={22} />
          <Typography variant="body2">Loading attendance…</Typography>
        </Box>
      )}

      {!loading && error && (
        <Typography color="error" variant="body2" sx={{ mb: 1.5 }}>
          {error}
        </Typography>
      )}

      {!loading && !error && rows.length === 0 && (
        <Typography
          variant="body2"
          sx={{ color: "text.secondary", fontSize: 13 }}
        >
          No students enrolled in this class yet.
        </Typography>
      )}

      {!loading && !error && rows.length > 0 && (
        <Table
          size="small"
          sx={{
            mt: 1,
            border: (theme) => `1px solid ${theme.palette.divider}`,
            borderRadius: 2,
            overflow: "hidden",
          }}
        >
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 600, fontSize: 13 }}>
                Student
              </TableCell>
              <TableCell sx={{ fontWeight: 600, fontSize: 13 }}>
                Student No
              </TableCell>
              <TableCell sx={{ fontWeight: 600, fontSize: 13 }}>
                Status
              </TableCell>
              <TableCell sx={{ fontWeight: 600, fontSize: 13 }}>
                Remark
              </TableCell>
            </TableRow>
          </TableHead>

          <TableBody>
            {rows.map((row) => {
              const currentStatus = row.attendance_status || "";
              const clickable = typeof onStudentClick === "function";

              return (
                <TableRow key={row.student_id}>
                  <TableCell sx={{ fontSize: 13 }}>
                    {clickable ? (
                      <Button
                        variant="text"
                        onClick={() => onStudentClick(row)}
                        sx={{
                          p: 0,
                          minWidth: 0,
                          textTransform: "none",
                          justifyContent: "flex-start",
                          fontWeight: 700,
                          fontSize: 13,
                          lineHeight: 1.2,
                          "&:hover": { textDecoration: "underline" },
                        }}
                      >
                        {row.full_name || "Unnamed student"}
                      </Button>
                    ) : (
                      <Typography sx={{ fontWeight: 700, fontSize: 13 }}>
                        {row.full_name || "Unnamed student"}
                      </Typography>
                    )}

                    <Typography
                      variant="caption"
                      sx={{ display: "block", opacity: 0.8 }}
                    >
                      {row.year_level ? `Year ${row.year_level}` : ""}
                    </Typography>
                  </TableCell>

                  <TableCell sx={{ fontSize: 13 }}>
                    {row.student_no || "—"}
                  </TableCell>

                  <TableCell sx={{ minWidth: 210 }}>
                    <Stack direction="row" spacing={0.5}>
                      {[
                        { value: "PRESENT", label: "P" },
                        { value: "ABSENT", label: "A" },
                        { value: "EXCUSED", label: "E" },
                        { value: "LATE", label: "L" },
                      ].map((opt) => {
                        const isSelected = currentStatus === opt.value;
                        const color = getAttendanceColorByStatus(opt.value);
                        return (
                          <Button
                            key={opt.value}
                            size="small"
                            variant={isSelected ? "contained" : "outlined"}
                            onClick={() =>
                              setStatusForStudent(row.student_id, opt.value)
                            }
                            sx={
                              isSelected && color
                                ? {
                                    minWidth: 36,
                                    px: 0,
                                    fontSize: 12,
                                    borderRadius: 999,
                                    bgcolor: color,
                                    color: "#fff",
                                  }
                                : {
                                    minWidth: 36,
                                    px: 0,
                                    fontSize: 12,
                                    borderRadius: 999,
                                  }
                            }
                          >
                            {opt.label}
                          </Button>
                        );
                      })}
                    </Stack>
                  </TableCell>

                  <TableCell sx={{ width: 260 }}>
                    <TextField
                      size="small"
                      fullWidth
                      variant="outlined"
                      value={row.remark || ""}
                      onChange={(e) =>
                        setRemarkForStudent(row.student_id, e.target.value)
                      }
                      placeholder="Optional comment"
                      InputProps={{ sx: { fontSize: 13 } }}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Box>
  );
}

/* =========================
   TASK NORMALIZATION (DB-FIRST)
   - NO PLACEHOLDERS
   - matches your backend:
     task_id, unit_id, section_id, title, type, due_at, weight, ...
   ========================= */

function pick(obj, keys, fallback = undefined) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null) return obj[k];
  }
  return fallback;
}

function taskColorFromType(type) {
  const t = String(type || "")
    .toUpperCase()
    .trim();
  if (t === "SUMMATIVE") return "#7c3aed"; // purple
  if (t === "FORMATIVE") return "#2563eb"; // blue
  return "#94a3b8"; // slate
}

function normalizeTask(t) {
  if (!t || typeof t !== "object") return null;

  // DB ids
  const id = pick(t, ["task_id", "taskId", "id"]);
  const sectionId = pick(t, ["section_id", "sectionId"]);
  const unitId = pick(t, ["unit_id", "unitId"]);

  // DB title/type/due
  const title = pick(t, ["title", "task_title", "name"], "");
  const type = pick(t, ["type", "task_type"], "");

  // Your DB uses due_at (timestamp)
  const dueRaw = pick(t, ["due_at", "dueAt", "due_date", "dueDate", "date"]);
  const dueISO = dueRaw ? String(dueRaw).slice(0, 10) : "";

  // If you ever add a color column later, we'll respect it
  const color = pick(t, ["color", "task_color"], taskColorFromType(type));

  return {
    ...t,
    _task_id: id != null ? String(id) : "",
    _section_id: sectionId != null ? String(sectionId) : "",
    _unit_id: unitId != null ? String(unitId) : "",
    _title: String(title || "").trim() || "Untitled task",
    _type: String(type || "")
      .toUpperCase()
      .trim(),
    _due: dueISO,
    _color: String(color || taskColorFromType(type)),
  };
}

function safeDateMs(isoOrAnything) {
  if (!isoOrAnything) return Number.POSITIVE_INFINITY;
  const ms = new Date(isoOrAnything).getTime();
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

/* =========================
   DASHBOARD GRID
   ========================= */

export function DashboardGrid({
  today,
  year,
  month,
  calendarDays,
  eventsByDay,
  loadingEvents,
  tasks,
  upcomingCount,
  onTaskView, // ✅ optional handler (no placeholders)
  onEventClick, // ✅ handles calendar event clicks (TASK => view, SCHOOL => dialog)
}) {
  const normalizedTasks = React.useMemo(() => {
    return (Array.isArray(tasks) ? tasks : []).map(normalizeTask).filter(Boolean);
  }, [tasks]);

  // ✅ deadline day set (ISO yyyy-mm-dd) so calendar can highlight entire cell
  const dueDaySet = React.useMemo(() => {
    const s = new Set();
    normalizedTasks.forEach((t) => {
      if (t && t._due) s.add(String(t._due));
    });
    return s;
  }, [normalizedTasks]);

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "3fr 2fr" },
        gap: 3,
      }}
    >
      <Paper
        elevation={3}
        sx={{
          p: 2.5,
          borderRadius: 3,
          width: "100%",
          maxWidth: 780,
          mx: "auto",
          backgroundColor: "#ffffff",
          border: "1px solid rgba(226, 232, 240, 0.9)",
        }}
      >
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          sx={{ mb: 2 }}
        >
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            {today.toLocaleString("default", { month: "long" })} {year}
          </Typography>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {loadingEvents ? "Loading events..." : "School events"}
          </Typography>
        </Stack>

        <Box
          sx={{
            border: "1px solid #e5e7eb",
            display: "grid",
            gridTemplateColumns: "repeat(7, 1fr)",
            borderRadius: 2,
            overflow: "hidden",
          }}
        >
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
            <Box
              key={day}
              sx={{
                background: "#f9fafb",
                py: 1,
                borderRight: "1px solid #e5e7eb",
                borderBottom: "1px solid #e5e7eb",
                fontWeight: 600,
                textAlign: "center",
                fontSize: 13,
              }}
            >
              {day}
            </Box>
          ))}

          {calendarDays.map((day, index) => {
            const dateKey = day ? `${year}-${month + 1}-${day}` : "";
            const todaysEvents =
              (day && eventsByDay && eventsByDay[dateKey]) || [];

            // ✅ ISO key for task due comparisons
            const dateISO = day
              ? `${year}-${String(month + 1).padStart(2, "0")}-${String(
                  day
                ).padStart(2, "0")}`
              : "";

            const hasTaskEvent = todaysEvents.some(
              (evt) => evt?.kind === "TASK" || !!evt?.task
            );

            const hasDeadline = day ? dueDaySet.has(dateISO) || hasTaskEvent : false;

            return (
              <Box
                key={index}
                sx={{
                  minHeight: 80,
                  p: 1,
                  textAlign: "left",
                  background: day
                    ? hasDeadline
                      ? "#fee2e2" // ✅ full-cell red background for deadline days
                      : "#ffffff"
                    : "#f9fafb",
                  borderRight: "1px solid #e5e7eb",
                  borderBottom: "1px solid #e5e7eb",
                }}
              >
                <Typography
                  sx={{
                    fontSize: "0.78rem",
                    fontWeight: 600,
                    mb: 0.5,
                    color:
                      day &&
                      day === today.getDate() &&
                      month === today.getMonth() &&
                      year === today.getFullYear()
                        ? "primary.main"
                        : "inherit",
                  }}
                >
                  {day || ""}
                </Typography>

                {todaysEvents.map((evt) => {
                  const isTask = evt?.kind === "TASK" || !!evt?.task;

                  // ✅ NOW: both school events and tasks are clickable (if handler exists)
                  const clickable = typeof onEventClick === "function";

                  const handleClick = (e) => {
                    if (!clickable) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onEventClick(evt);
                  };

                  const handleKeyDown = (e) => {
                    if (!clickable) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      onEventClick(evt);
                    }
                  };

                  return (
                    <Box
                      key={evt.event_id}
                      onClick={handleClick}
                      onKeyDown={handleKeyDown}
                      role={clickable ? "button" : undefined}
                      tabIndex={clickable ? 0 : -1}
                      sx={{
                        background: isTask
                          ? `${evt.color || evt?.task?.color || "#94a3b8"}22`
                          : evt.audience_type === "ALL_SCHOOL"
                          ? "#e3f2fd"
                          : "#ede7f6",
                        fontSize: "0.7rem",
                        px: 1,
                        py: 0.3,
                        borderRadius: 999,
                        mb: 0.4,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        cursor: clickable ? "pointer" : "default",
                        outline: "none",
                        "&:hover": clickable ? { filter: "brightness(0.98)" } : undefined,
                        "&:focus-visible": clickable
                          ? { boxShadow: "0 0 0 3px rgba(59,130,246,0.25)" }
                          : undefined,
                      }}
                      title={
                        isTask
                          ? `Task: ${evt.title || "Task"} (click to view)`
                          : `${evt.title || "School Event"} (click to view)`
                      }
                    >
                      {evt.title}
                    </Box>
                  );
                })}
              </Box>
            );
          })}
        </Box>
      </Paper>

      <Paper
        elevation={3}
        sx={{
          p: 2.5,
          borderRadius: 3,
          backgroundColor: "#ffffff",
          border: "1px solid rgba(226,232,240,0.9)",
        }}
      >
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          sx={{ mb: 2 }}
        >
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            Upcoming Tasks
          </Typography>
          <Chip
            label={`${upcomingCount} item${upcomingCount === 1 ? "" : "s"}`}
            size="small"
            sx={{ borderRadius: 999, fontSize: 11 }}
            color="primary"
            variant="outlined"
          />
        </Stack>

        {normalizedTasks.length === 0 ? (
          <Typography
            variant="body2"
            sx={{ color: "text.secondary", fontSize: 13 }}
          >
            No tasks.
          </Typography>
        ) : (
          normalizedTasks.map((task, index) => (
            <Paper
              key={task._task_id || `${index}`}
              elevation={0}
              sx={{
                p: 1.5,
                mb: 1.5,
                borderRadius: 2,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                borderLeft: `5px solid ${task._color}`,
                background: "linear-gradient(135deg,#fff,#f9fafb)",
                boxShadow: "0 10px 25px rgba(15,23,42,0.06)",
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600, fontSize: 14 }} noWrap>
                  {task._title}
                </Typography>
                <Typography
                  sx={{ fontSize: "0.8rem", color: "text.secondary" }}
                  noWrap
                >
                  {task._type ? `${task._type} • ` : ""}Due: {task._due || "—"}
                </Typography>
              </Box>

              <Button
                variant="text"
                size="small"
                onClick={() => onTaskView && onTaskView(task)}
                sx={{
                  textTransform: "none",
                  fontSize: "0.78rem",
                  fontWeight: 500,
                  flexShrink: 0,
                }}
              >
                View
              </Button>
            </Paper>
          ))
        )}
      </Paper>
    </Box>
  );
}


/* =========================
   CLASSES VIEW
   ========================= */

function unitsListStateKey(sectionId) {
  return `teacher_units_list_state:${sectionId || "none"}`;
}

/* =========================
   API BASE + TOKEN HELPERS
   ========================= */

const API_BASE =
  (typeof process !== "undefined" &&
    process.env &&
    (process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL)) ||
  "http://localhost:3001";

function getBearerToken(auth) {
  const u = auth?.user || null;
  const idToken =
    (u && typeof u.id_token === "string" && u.id_token) ||
    (u && typeof u.idToken === "string" && u.idToken) ||
    "";

  if (idToken) return idToken;

  const accessToken =
    (u && typeof u.access_token === "string" && u.access_token) ||
    (u && typeof u.accessToken === "string" && u.accessToken) ||
    "";

  return accessToken || "";
}

async function openPdfAuthenticated(auth, unitId) {
  const token = getBearerToken(auth);

  if (!token) throw new Error("Missing auth token (OIDC user not ready)");
  if (!unitId || typeof unitId !== "string")
    throw new Error("Missing/invalid unitId");

  const url = `${API_BASE}/teacher/units/${encodeURIComponent(
    unitId
  )}/pdf?json=1`;

  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    throw new Error(
      `PDF fetch failed (${res.status}): ${text || res.statusText}`
    );
  }

  if (!data?.url || typeof data.url !== "string") {
    throw new Error("PDF URL missing in response");
  }

  window.open(data.url, "_blank", "noopener,noreferrer");
}

/* =========================
   ClassesView
   ========================= */

export function ClassesView({
  selectedClassId,
  classDetail,
  loadingDetail,
  detailError,

  attendanceDate,
  onChangeAttendanceDate,
  attendance,
  attendanceLoading,
  attendanceError,
  onSaveAttendance,

  onStudentClick,

  units,
  unitsLoading,
  unitsError,
  tasks,

  onGoToAttendance,
  onGoToUnits,
  onGoToGradebook,
  initialActiveTab = "overview",
  onUnitsChanged,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();

  const selectedSection = classDetail?.section || null;
  const [activeTab, setActiveTab] = React.useState(initialActiveTab);
  const [pdfBusyUnitId, setPdfBusyUnitId] = React.useState(null);

  React.useEffect(() => {
    setActiveTab(initialActiveTab || "overview");
  }, [selectedClassId, initialActiveTab]);

  React.useEffect(() => {
    if (!selectedSection?.section_id) return;
    if (activeTab !== "units") return;

    const key = unitsListStateKey(selectedSection.section_id);
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (typeof data?.scrollY === "number") {
        requestAnimationFrame(() => window.scrollTo(0, data.scrollY));
      }
    } catch (_) {}
  }, [activeTab, selectedSection?.section_id]);

  // ✅ NO PLACEHOLDERS: render only what DB returns via parent fetch
  const normalizedTasks = React.useMemo(() => {
    return (Array.isArray(tasks) ? tasks : [])
      .map(normalizeTask)
      .filter(Boolean);
  }, [tasks]);

  if (!selectedClassId || !selectedSection) {
    return (
      <Paper
        elevation={3}
        sx={{
          p: 3,
          borderRadius: 3,
          backgroundColor: "#ffffff",
          border: "1px solid rgba(226,232,240,0.9)",
        }}
      >
        {loadingDetail ? (
          <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 3 }}>
            <CircularProgress size={22} />
            <Typography variant="body2">Loading class details…</Typography>
          </Stack>
        ) : detailError ? (
          <Typography color="error" variant="body2">
            {detailError}
          </Typography>
        ) : (
          <Typography
            variant="body2"
            sx={{ color: "text.secondary", fontSize: 13 }}
          >
            Select a class from the sidebar to open the class workspace.
          </Typography>
        )}
      </Paper>
    );
  }

  const saveUnitsListState = () => {
    const key = unitsListStateKey(selectedSection.section_id);
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({
          scrollY: window.scrollY,
          at: Date.now(),
          from: `${location.pathname}${location.search}`,
        })
      );
    } catch (_) {}
  };

  const goCreatePlan = () => {
    saveUnitsListState();
    navigate(
      `/teacher/units/${encodeURIComponent(selectedSection.section_id)}/new`,
      {
        state: {
          returnTo: `${location.pathname}${location.search}`,
          returnScrollKey: unitsListStateKey(selectedSection.section_id),
        },
      }
    );
  };

  const goEditPlan = (unitId, extraState = {}) => {
    if (!unitId) return;
    saveUnitsListState();
    navigate(
      `/teacher/units/${encodeURIComponent(
        selectedSection.section_id
      )}/${encodeURIComponent(unitId)}`,
      {
        state: {
          returnTo: `${location.pathname}${location.search}`,
          returnScrollKey: unitsListStateKey(selectedSection.section_id),
          ...extraState,
        },
      }
    );
  };

  const onViewTask = (task) => {
    if (!task?._task_id) return;

    navigate(`/teacher/tasks/${encodeURIComponent(task._task_id)}`, {
      state: {
        from: `${location.pathname}${location.search}`,
      },
    });
  };

  const openUnitPdf = async (unitId) => {
    if (!unitId) return;
    if (pdfBusyUnitId) return;

    setPdfBusyUnitId(unitId);

    try {
      await openPdfAuthenticated(auth, unitId);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("[View PDF] Failed to open unit PDF", e);
      alert(
        e?.message ||
          "Failed to open PDF. Please try again (or regenerate the PDF)."
      );
    } finally {
      setPdfBusyUnitId(null);
    }
  };

  return (
    <Paper
      elevation={3}
      sx={{
        p: 3,
        borderRadius: 3,
        backgroundColor: "#ffffff",
        border: "1px solid rgba(226,232,240,0.9)",
      }}
    >
      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={2}
        justifyContent="space-between"
        alignItems={{ xs: "flex-start", md: "center" }}
        sx={{ mb: 2.5 }}
      >
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: 2,
              bgcolor: "primary.light",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "primary.contrastText",
            }}
          >
            <ClassIcon />
          </Box>

          <Box>
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              {selectedSection.subject_name
                ? `${selectedSection.subject_name} (${selectedSection.class_name})`
                : selectedSection.class_name}
            </Typography>
            <Typography
              variant="body2"
              sx={{ color: "text.secondary", fontSize: 13 }}
            >
              {selectedSection.year_level
                ? `Year ${selectedSection.year_level}`
                : "Year level N/A"}
              {selectedSection.section_code
                ? ` • ${selectedSection.section_code}`
                : ""}
              {selectedSection.academic_year
                ? ` • ${selectedSection.academic_year}`
                : ""}
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" spacing={1} flexWrap="wrap" alignItems="center">
          <Chip
            label={`Today: ${attendanceDate || ""}`}
            size="small"
            sx={{ borderRadius: 999, fontSize: 11 }}
          />
        </Stack>
      </Stack>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "repeat(4, minmax(0, 1fr))" },
          gap: 2,
          mb: 3,
        }}
      >
        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 2,
            border: (theme) => `1px solid ${theme.palette.divider}`,
            cursor: "pointer",
            bgcolor: activeTab === "overview" ? "grey.50" : "background.paper",
            "&:hover": { boxShadow: 2 },
          }}
          onClick={() => setActiveTab("overview")}
        >
          <Stack direction="row" spacing={1.5} alignItems="flex-start">
            <Box
              sx={{
                width: 32,
                height: 32,
                borderRadius: 1.5,
                bgcolor: "primary.light",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "primary.contrastText",
              }}
            >
              <ClassIcon fontSize="small" />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
                Class Overview
              </Typography>
              <Typography
                sx={{ fontSize: 12, color: "text.secondary", mt: 0.5 }}
              >
                Quick highlights and upcoming tasks.
              </Typography>
            </Box>
          </Stack>
        </Paper>

        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 2,
            border: (theme) => `1px solid ${theme.palette.divider}`,
            cursor: "pointer",
            bgcolor: activeTab === "units" ? "grey.50" : "background.paper",
            "&:hover": { boxShadow: 2 },
          }}
          onClick={() => {
            setActiveTab("units");
            if (onGoToUnits) onGoToUnits();
          }}
        >
          <Stack direction="row" spacing={1.5} alignItems="flex-start">
            <Box
              sx={{
                width: 32,
                height: 32,
                borderRadius: 1.5,
                bgcolor: "secondary.light",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "secondary.contrastText",
              }}
            >
              <AutoStoriesIcon fontSize="small" />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
                Unit Planning
              </Typography>
              <Typography
                sx={{ fontSize: 12, color: "text.secondary", mt: 0.5 }}
              >
                Create and manage unit plans.
              </Typography>
            </Box>
          </Stack>
        </Paper>

        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 2,
            border: (theme) => `1px solid ${theme.palette.divider}`,
            cursor: "pointer",
            bgcolor: "background.paper",
            "&:hover": { boxShadow: 2 },
          }}
          onClick={() => onGoToAttendance && onGoToAttendance()}
        >
          <Stack direction="row" spacing={1.5} alignItems="flex-start">
            <Box
              sx={{
                width: 32,
                height: 32,
                borderRadius: 1.5,
                bgcolor: "success.light",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "success.contrastText",
              }}
            >
              <FactCheckIcon fontSize="small" />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
                Mark Attendance
              </Typography>
              <Typography
                sx={{ fontSize: 12, color: "text.secondary", mt: 0.5 }}
              >
                Open the attendance page.
              </Typography>
            </Box>
          </Stack>
        </Paper>

        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 2,
            border: (theme) => `1px solid ${theme.palette.divider}`,
            cursor: "pointer",
            bgcolor: "background.paper",
            "&:hover": { boxShadow: 2 },
          }}
          onClick={() => onGoToGradebook && onGoToGradebook()}
        >
          <Stack direction="row" spacing={1.5} alignItems="flex-start">
            <Box
              sx={{
                width: 32,
                height: 32,
                borderRadius: 1.5,
                bgcolor: "warning.light",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "warning.contrastText",
              }}
            >
              <GradeIcon fontSize="small" />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
                Gradebook
              </Typography>
              <Typography
                sx={{ fontSize: 12, color: "text.secondary", mt: 0.5 }}
              >
                Coming next (tasks & grades).
              </Typography>
            </Box>
          </Stack>
        </Paper>
      </Box>

      {activeTab === "overview" && (
        <Box sx={{ mt: 1 }}>
          <Paper
            elevation={0}
            sx={{
              p: 2,
              borderRadius: 2,
              border: (theme) => `1px solid ${theme.palette.divider}`,
              bgcolor: "grey.50",
            }}
          >
            <Typography sx={{ fontWeight: 800, mb: 0.5 }}>
              Quick actions
            </Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Use the cards above to jump to Units, Attendance, and Gradebook.
            </Typography>
          </Paper>

          <Paper
            elevation={0}
            sx={{
              mt: 2,
              p: 2,
              borderRadius: 2,
              border: (theme) => `1px solid ${theme.palette.divider}`,
              backgroundColor: "#ffffff",
            }}
          >
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              sx={{ mb: 1.25 }}
            >
              <Typography sx={{ fontWeight: 800 }}>Upcoming Tasks</Typography>

              {(() => {
                const filtered = normalizedTasks.filter((t) => {
                  if (!selectedSection?.section_id) return true;
                  if (t._section_id)
                    return t._section_id === String(selectedSection.section_id);
                  return true;
                });
                const n = filtered.length;

                return (
                  <Chip
                    label={`${n} item${n === 1 ? "" : "s"}`}
                    size="small"
                    sx={{ borderRadius: 999, fontSize: 11 }}
                    variant="outlined"
                    color="primary"
                  />
                );
              })()}
            </Stack>

            {(() => {
              const classTasks = normalizedTasks.filter((t) => {
                if (!selectedSection?.section_id) return true;
                if (t._section_id)
                  return t._section_id === String(selectedSection.section_id);
                return true;
              });

              const sorted = [...classTasks].sort(
                (a, b) => safeDateMs(a._due) - safeDateMs(b._due)
              );

              if (sorted.length === 0) {
                return (
                  <Typography
                    variant="body2"
                    sx={{ color: "text.secondary", fontSize: 13 }}
                  >
                    No tasks.
                  </Typography>
                );
              }

              return (
                <Stack spacing={1.25}>
                  {sorted.slice(0, 6).map((task, idx) => (
                    <Paper
                      key={task._task_id || `${idx}`}
                      elevation={0}
                      sx={{
                        p: 1.5,
                        borderRadius: 2,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        borderLeft: `5px solid ${task._color}`,
                        background: "linear-gradient(135deg,#fff,#f9fafb)",
                        boxShadow: "0 10px 25px rgba(15,23,42,0.06)",
                      }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 700, fontSize: 14 }} noWrap>
                          {task._title}
                        </Typography>
                        <Typography
                          sx={{ fontSize: "0.8rem", color: "text.secondary" }}
                          noWrap
                        >
                          {task._type ? `${task._type} • ` : ""}Due:{" "}
                          {task._due || "—"}
                        </Typography>
                      </Box>

                      <Button
                        variant="text"
                        size="small"
                        onClick={() => onViewTask(task)}
                        sx={{
                          textTransform: "none",
                          fontSize: "0.78rem",
                          fontWeight: 500,
                          flexShrink: 0,
                        }}
                      >
                        View
                      </Button>
                    </Paper>
                  ))}
                </Stack>
              );
            })()}
          </Paper>
        </Box>
      )}

      {activeTab === "units" && (
        <Box sx={{ mt: 1 }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            justifyContent="space-between"
            alignItems={{ xs: "flex-start", sm: "center" }}
            spacing={1.5}
            sx={{ mb: 1.5 }}
          >
            <Box>
              <Typography
                variant="subtitle2"
                sx={{ fontWeight: 700, fontSize: 13 }}
              >
                Unit Planning
              </Typography>
              <Typography
                variant="body2"
                sx={{ color: "text.secondary", fontSize: 13 }}
              >
                Create unit plans tied to SUPERADMIN standards/strands.
              </Typography>
            </Box>

            <Button
              variant="contained"
              startIcon={<AddIcon />}
              sx={{ borderRadius: 999, textTransform: "none" }}
              onClick={goCreatePlan}
            >
              Create Unit Plan
            </Button>
          </Stack>

          {unitsLoading && (
            <Box
              sx={{
                py: 2,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 1,
              }}
            >
              <CircularProgress size={20} />
              <Typography variant="body2">Loading unit plans…</Typography>
            </Box>
          )}

          {!unitsLoading && unitsError && (
            <Typography color="error" variant="body2">
              {unitsError}
            </Typography>
          )}

          {!unitsLoading && !unitsError && (!units || units.length === 0) && (
            <Typography
              variant="body2"
              sx={{ color: "text.secondary", fontSize: 13 }}
            >
              No unit plans created yet. Click <strong>Create Unit Plan</strong>.
            </Typography>
          )}

          {!unitsLoading && !unitsError && units && units.length > 0 && (
            <Table
              size="small"
              sx={{
                mt: 0.5,
                border: (theme) => `1px solid ${theme.palette.divider}`,
                borderRadius: 2,
                overflow: "hidden",
              }}
            >
              <TableHead>
                <TableRow>
                  <TableCell sx={{ fontWeight: 700, fontSize: 13 }}>
                    Unit Title
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, fontSize: 13 }}>
                    Academic Year
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, fontSize: 13 }}>
                    Term
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, fontSize: 13 }}>
                    Dates
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, fontSize: 13, width: 260 }}>
                    Actions
                  </TableCell>
                </TableRow>
              </TableHead>

              <TableBody>
                {units.map((u) => {
                  const busy = pdfBusyUnitId === u.unit_id;
                  return (
                    <TableRow key={u.unit_id} hover>
                      <TableCell sx={{ fontSize: 13 }}>
                        <Typography sx={{ fontWeight: 700, fontSize: 13 }}>
                          {u.title || "Untitled unit"}
                        </Typography>
                      </TableCell>

                      <TableCell sx={{ fontSize: 13 }}>
                        {u.academic_year ||
                          selectedSection.academic_year ||
                          "—"}
                      </TableCell>

                      <TableCell sx={{ fontSize: 13 }}>
                        {u.term_number ? `Term ${u.term_number}` : "—"}
                      </TableCell>

                      <TableCell sx={{ fontSize: 13 }}>
                        {u.start_date ? String(u.start_date).slice(0, 10) : "—"}{" "}
                        {u.end_date
                          ? `→ ${String(u.end_date).slice(0, 10)}`
                          : ""}
                      </TableCell>

                      <TableCell>
                        <Stack direction="row" spacing={1}>
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<EditIcon />}
                            sx={{ borderRadius: 999, textTransform: "none" }}
                            onClick={() => goEditPlan(u.unit_id)}
                            disabled={busy}
                          >
                            Edit
                          </Button>

                          <Button
                            size="small"
                            variant="contained"
                            sx={{ borderRadius: 999, textTransform: "none" }}
                            onClick={() => openUnitPdf(u.unit_id)}
                            disabled={busy}
                          >
                            {busy ? "Opening…" : "View PDF"}
                          </Button>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}

          {onUnitsChanged ? (
            <Button
              variant="text"
              size="small"
              sx={{ mt: 1.5, textTransform: "none" }}
              onClick={() => onUnitsChanged()}
            >
              Refresh unit list
            </Button>
          ) : null}
        </Box>
      )}
    </Paper>
  );
}

/* =========================
   TIMETABLE VIEW
   ========================= */

export function TimetableView({
  loading,
  error,
  slots,
  academicYear,
  termNumber,
  onRefresh,
  onSlotClick,
}) {
  const hasSlots = slots && slots.length > 0;
  const blockTimes = useBlockTimes();

  return (
    <Paper
      elevation={3}
      sx={{
        p: 2.5,
        borderRadius: 3,
        backgroundColor: "#ffffff",
        border: "1px solid rgba(226,232,240,0.9)",
      }}
    >
      <Stack
        direction={{ xs: "column", sm: "row" }}
        justifyContent="space-between"
        alignItems={{ xs: "flex-start", sm: "center" }}
        spacing={1.5}
        sx={{ mb: 2 }}
      >
        <Box>
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            My Timetable
          </Typography>
          <Typography
            variant="body2"
            sx={{ color: "text.secondary", fontSize: 13 }}
          >
            {academicYear ? `Academic year ${academicYear}` : "Academic year"}
            {termNumber ? ` • Term ${termNumber}` : ""}
          </Typography>
        </Box>

        <Button
          size="small"
          variant="outlined"
          onClick={onRefresh}
          sx={{ textTransform: "none", borderRadius: 999, fontSize: 12 }}
        >
          Refresh
        </Button>
      </Stack>

      {loading && (
        <Box
          sx={{
            py: 4,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 1,
          }}
        >
          <CircularProgress size={22} />
          <Typography variant="body2">Loading timetable…</Typography>
        </Box>
      )}

      {!loading && error && <Typography color="error">{error}</Typography>}

      {!loading && !error && !hasSlots && (
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          No timetable slots defined yet.
        </Typography>
      )}

      {!loading && !error && hasSlots && (
        <WeeklyTimetableTable
          items={slots}
          blockTimes={blockTimes}
          onSlotClick={onSlotClick}
        />
      )}
    </Paper>
  );
}

/* =========================
   ATTENDANCE VIEW
   ========================= */

export function AttendanceView({
  selectedClassId,
  classDetail,
  loadingDetail,
  detailError,
  attendanceDate,
  onChangeAttendanceDate,
  attendance,
  attendanceLoading,
  attendanceError,
  onSaveAttendance,
  onStudentClick,
}) {
  const selectedSection = classDetail?.section || null;

  return (
    <Paper
      elevation={3}
      sx={{
        p: 3,
        borderRadius: 3,
        backgroundColor: "#ffffff",
        border: "1px solid rgba(226,232,240,0.9)",
      }}
    >
      {!selectedClassId || !selectedSection ? (
        <>
          {loadingDetail ? (
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{ py: 3 }}
            >
              <CircularProgress size={22} />
              <Typography variant="body2">Loading class details…</Typography>
            </Stack>
          ) : detailError ? (
            <Typography color="error" variant="body2">
              {detailError}
            </Typography>
          ) : (
            <Typography
              variant="body2"
              sx={{ color: "text.secondary", fontSize: 13 }}
            >
              Select a class from the sidebar, then choose{" "}
              <strong>Attendance</strong>.
            </Typography>
          )}
        </>
      ) : (
        <>
          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={2}
            justifyContent="space-between"
            alignItems={{ xs: "flex-start", md: "center" }}
            sx={{ mb: 2.5 }}
          >
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Box
                sx={{
                  width: 40,
                  height: 40,
                  borderRadius: 2,
                  bgcolor: "success.light",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "success.contrastText",
                }}
              >
                <FactCheckIcon />
              </Box>

              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  Attendance •{" "}
                  {selectedSection.subject_name
                    ? `${selectedSection.subject_name} (${selectedSection.class_name})`
                    : selectedSection.class_name}
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ color: "text.secondary", fontSize: 13 }}
                >
                  {selectedSection.year_level
                    ? `Year ${selectedSection.year_level}`
                    : "Year level N/A"}
                  {selectedSection.section_code
                    ? ` • ${selectedSection.section_code}`
                    : ""}
                  {selectedSection.academic_year
                    ? ` • ${selectedSection.academic_year}`
                    : ""}
                </Typography>
              </Box>
            </Stack>

            <Chip
              label={`Date: ${attendanceDate || ""}`}
              size="small"
              sx={{ borderRadius: 999, fontSize: 11 }}
            />
          </Stack>

          <ClassAttendancePanel
            section={selectedSection}
            date={attendanceDate}
            onChangeDate={onChangeAttendanceDate}
            attendance={attendance}
            loading={attendanceLoading}
            error={attendanceError}
            onSave={onSaveAttendance}
            onStudentClick={onStudentClick}
          />
        </>
      )}
    </Paper>
  );
}

/* =========================
   GRADEBOOK PLACEHOLDER
   ========================= */

export function GradebookView({
  selectedClassId,
  classDetail,
  loadingDetail,
  detailError,
}) {
  const selectedSection = classDetail?.section || null;

  return (
    <Paper
      elevation={3}
      sx={{
        p: 3,
        borderRadius: 3,
        backgroundColor: "#ffffff",
        border: "1px solid rgba(226,232,240,0.9)",
      }}
    >
      {!selectedClassId || !selectedSection ? (
        <>
          {loadingDetail ? (
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{ py: 3 }}
            >
              <CircularProgress size={22} />
              <Typography variant="body2">Loading class details…</Typography>
            </Stack>
          ) : detailError ? (
            <Typography color="error" variant="body2">
              {detailError}
            </Typography>
          ) : (
            <Typography
              variant="body2"
              sx={{ color: "text.secondary", fontSize: 13 }}
            >
              Select a class, then open <strong>Gradebook</strong>.
            </Typography>
          )}
        </>
      ) : (
        <>
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 2 }}>
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: 2,
                bgcolor: "warning.light",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "warning.contrastText",
              }}
            >
              <GradeIcon />
            </Box>
            <Box>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                Gradebook • {selectedSection.class_name}
              </Typography>
              <Typography
                variant="body2"
                sx={{ color: "text.secondary", fontSize: 13 }}
              >
                This will be wired after Tasks/Assessments are tied to
                Standards/Strands + Grades.
              </Typography>
            </Box>
          </Stack>

          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: "grey.50" }}>
            <Typography sx={{ fontWeight: 700, mb: 0.5 }}>
              Next wiring (when we build it)
            </Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              - Create assessment tasks (Tasks table) per unit
              <br />
              - Link tasks to standards/strands (task_standards join table)
              <br />
              - Record grades (Grades table) per task per student
              <br />- Display summary by student and by standard
            </Typography>
          </Paper>
        </>
      )}
    </Paper>
  );
}
