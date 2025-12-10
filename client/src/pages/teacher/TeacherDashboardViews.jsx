import React from "react";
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
//import EventNoteIcon from "@mui/icons-material/EventNote";

// ---------- Attendance colours (ManageBac-style) ----------

export const ATTENDANCE_COLORS = {
  Present: "#4caf50",
  Absent: "#f44336",
  Excused: "#ff9800",
  Late: "#2196f3",
};

// internal helper to get colour by DB status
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

// ---------- Weekly timetable grid constants / helpers (ManageBac-style) ----------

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

// Reuse the same block-times logic as StudentProfile (from localStorage)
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
      console.warn("Failed to load block times from localStorage", e);
    }
    return DEFAULT_BLOCK_TIMES;
  });

  return blockTimes;
}

// Try to infer block number from slot data
function deriveBlockNumberFromSlot(slot, blockTimes) {
  // 1) If backend already sends block_number, use it directly.
  if (slot.block_number) return slot.block_number;

  // 2) Parse from period_name e.g. "P1", "Period 3" etc.
  if (slot.period_name) {
    const m = /(\d+)/.exec(slot.period_name);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= BLOCK_NUMBERS.length) {
        return n;
      }
    }
  }

  // 3) Match by start time against configured blockTimes ("HH:MM - HH:MM")
  if (slot.start_time && blockTimes) {
    const startHHmm = slot.start_time.slice(0, 5);
    const match = Object.entries(blockTimes).find(
      ([, label]) => typeof label === "string" && label.startsWith(startHHmm)
    );
    if (match) {
      const [bnStr] = match;
      const bn = parseInt(bnStr, 10);
      if (Number.isFinite(bn)) return bn;
    }
  }

  // Could not determine a block
  return null;
}

// Build day/block → slot[] map
function buildTeacherTimetableGrid(items = [], blockTimes) {
  const map = {};
  items.forEach((slot) => {
    const day = slot.weekday; // backend uses "weekday" = 1-7
    if (!day) return;

    const block = deriveBlockNumberFromSlot(slot, blockTimes);
    if (!block) return;

    if (!map[day]) map[day] = {};
    if (!map[day][block]) map[day][block] = [];
    map[day][block].push(slot);
  });
  return map;
}

// Generic weekly timetable table (Mon–Fri x P1–P8)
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
                "&:last-of-type": {
                  borderRight: "none",
                },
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
                      "&:last-of-type": {
                        borderRight: "none",
                      },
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
                              ? {
                                  boxShadow: 2,
                                  borderColor: "primary.main",
                                }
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
                            {slot.section_code
                              ? ` • ${slot.section_code}`
                              : ""}
                          </Typography>
                          {(slot.start_time || slot.end_time) && (
                            <Typography
                              variant="caption"
                              sx={{ display: "block", opacity: 0.7 }}
                              noWrap
                            >
                              {slot.period_name ? `${slot.period_name} • ` : ""}
                              {slot.start_time
                                ? slot.start_time.slice(0, 5)
                                : ""}
                              {slot.end_time
                                ? ` - ${slot.end_time.slice(0, 5)}`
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

/**
 * ManageBac-style attendance panel for a single class.
 */
export function ClassAttendancePanel({
  section,
  date,
  onChangeDate,
  attendance,
  loading,
  error,
  onSave,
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
        r.student_id === studentId ? { ...r, attendance_status: statusValue } : r
      )
    );
  };

  const setStatusForAll = (statusValue) => {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        attendance_status: statusValue,
      }))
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
    const result = {
      PRESENT: 0,
      ABSENT: 0,
      EXCUSED: 0,
      LATE: 0,
      UNMARKED: 0,
    };
    rows.forEach((r) => {
      if (!r.attendance_status) {
        result.UNMARKED += 1;
      } else if (result[r.attendance_status] !== undefined) {
        result[r.attendance_status] += 1;
      }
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

      {/* Top summary row */}
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1.5}
        alignItems={{ xs: "flex-start", sm: "center" }}
        justifyContent="space-between"
        sx={{
          mb: 1.5,
          px: 1.5,
          py: 1,
          borderRadius: 2,
          bgcolor: "grey.50",
        }}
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
              sx={{
                minWidth: 36,
                px: 1,
                borderRadius: 999,
                fontSize: 12,
              }}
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
              return (
                <TableRow key={row.student_id}>
                  <TableCell sx={{ fontSize: 13 }}>
                    {row.full_name}
                    {row.year_level ? ` • Year ${row.year_level}` : ""}
                  </TableCell>
                  <TableCell sx={{ fontSize: 13 }}>
                    {row.student_no || "—"}
                  </TableCell>
                  <TableCell sx={{ minWidth: 210 }}>
                    <Stack direction="row" spacing={0.5}>
                      {ATTENDANCE_OPTIONS.map((opt) => {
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

/**
 * Dashboard grid view: calendar + upcoming tasks
 */
export function DashboardGrid({
  today,
  year,
  month,
  calendarDays,
  eventsByDay,
  loadingEvents,
  tasks,
  upcomingCount,
}) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "3fr 2fr" },
        gap: 3,
      }}
    >
      {/* CALENDAR with school-admin events */}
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
          <Typography
            variant="h6"
            sx={{
              fontWeight: 600,
            }}
          >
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
            const todaysEvents = eventsByDay[dateKey] || [];

            return (
              <Box
                key={index}
                sx={{
                  minHeight: 80,
                  p: 1,
                  textAlign: "left",
                  background: day ? "#ffffff" : "#f9fafb",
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

                {todaysEvents.map((evt) => (
                  <Box
                    key={evt.event_id}
                    sx={{
                      background:
                        evt.audience_type === "ALL_SCHOOL"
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
                    }}
                    title={evt.title}
                  >
                    {evt.title}
                  </Box>
                ))}
              </Box>
            );
          })}
        </Box>
      </Paper>

      {/* UPCOMING TASKS (dummy for now) */}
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

        {tasks.map((task, index) => (
          <Paper
            key={index}
            elevation={0}
            sx={{
              p: 1.5,
              mb: 1.5,
              borderRadius: 2,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              borderLeft: `5px solid ${task.color}`,
              background: "linear-gradient(135deg,#fff,#f9fafb)",
              boxShadow: "0 10px 25px rgba(15,23,42,0.06)",
            }}
          >
            <Box>
              <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
                {task.title}
              </Typography>
              <Typography
                sx={{ fontSize: "0.8rem", color: "text.secondary" }}
              >
                Due: {task.date}
              </Typography>
            </Box>

            <Button
              variant="text"
              size="small"
              sx={{
                textTransform: "none",
                fontSize: "0.78rem",
                fontWeight: 500,
              }}
            >
              View
            </Button>
          </Paper>
        ))}
      </Paper>
    </Box>
  );
}

/**
 * Class Workspace (My Classes) – card menu + sections
 */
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
  units,
  unitsLoading,
  unitsError,
  tasks,
  onGoToAttendance,
  initialActiveTab = "overview",
}) {
  const selectedSection = classDetail?.section || null;

  const [activeTab, setActiveTab] = React.useState(initialActiveTab);

  React.useEffect(() => {
    // whenever class changes, reset to initial tab for this view
    setActiveTab(initialActiveTab || "overview");
  }, [selectedClassId, initialActiveTab]);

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
            Select a class from the sidebar to open the class workspace.
          </Typography>
        )}
      </Paper>
    );
  }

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
      {/* Header */}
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

        <Stack
          direction="row"
          spacing={1}
          flexWrap="wrap"
          alignItems="center"
        >
          <Chip
            label={`Today: ${attendanceDate || ""}`}
            size="small"
            sx={{ borderRadius: 999, fontSize: 11 }}
          />
        </Stack>
      </Stack>

      {/* Card menu */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" },
          gap: 2,
          mb: 3,
        }}
      >
        {/* Overview / Highlights */}
        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 2,
            border: (theme) => `1px solid ${theme.palette.divider}`,
            cursor: "pointer",
            bgcolor: activeTab === "overview" ? "grey.50" : "background.paper",
            "&:hover": {
              boxShadow: 2,
            },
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
                See upcoming tasks and quick highlights for this class.
              </Typography>
            </Box>
          </Stack>
        </Paper>

        {/* Units */}
        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 2,
            border: (theme) => `1px solid ${theme.palette.divider}`,
            cursor: "pointer",
            bgcolor: activeTab === "units" ? "grey.50" : "background.paper",
            "&:hover": {
              boxShadow: 2,
            },
          }}
          onClick={() => setActiveTab("units")}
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
                Units & Planning
              </Typography>
              <Typography
                sx={{ fontSize: 12, color: "text.secondary", mt: 0.5 }}
              >
                Browse units for this class and prepare your teaching.
              </Typography>
            </Box>
          </Stack>
        </Paper>

        {/* Attendance (navigates to full page) */}
        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 2,
            border: (theme) => `1px solid ${theme.palette.divider}`,
            cursor: "pointer",
            bgcolor: "background.paper",
            "&:hover": {
              boxShadow: 2,
            },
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
                Open the dedicated attendance page for this class.
              </Typography>
            </Box>
          </Stack>
        </Paper>
      </Box>

      {/* Tab content */}
      {activeTab === "overview" && (
        <Box>
          <Typography
            variant="subtitle2"
            sx={{ fontWeight: 600, mb: 1.5, fontSize: 13 }}
          >
            Upcoming tasks (sample)
          </Typography>

          {(!tasks || tasks.length === 0) && (
            <Typography
              variant="body2"
              sx={{ color: "text.secondary", fontSize: 13 }}
            >
              No upcoming tasks have been added yet.
            </Typography>
          )}

          {tasks &&
            tasks.slice(0, 4).map((task, index) => (
              <Paper
                key={index}
                elevation={0}
                sx={{
                  p: 1.5,
                  mb: 1.5,
                  borderRadius: 2,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  borderLeft: `4px solid ${task.color}`,
                  background: "linear-gradient(135deg,#fff,#f9fafb)",
                }}
              >
                <Box>
                  <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
                    {task.title}
                  </Typography>
                  <Typography
                    sx={{ fontSize: 12, color: "text.secondary" }}
                  >
                    Due: {task.date}
                  </Typography>
                </Box>
                <Chip
                  label="Preview only"
                  size="small"
                  variant="outlined"
                  sx={{ borderRadius: 999, fontSize: 11 }}
                />
              </Paper>
            ))}
        </Box>
      )}

      {activeTab === "units" && (
        <Box sx={{ mt: 1 }}>
          <Typography
            variant="subtitle2"
            sx={{ fontWeight: 600, mb: 1.5, fontSize: 13 }}
          >
            Units for this class
          </Typography>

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
              <Typography variant="body2">Loading units…</Typography>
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
              No units created for this class yet.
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
                  <TableCell sx={{ fontWeight: 600, fontSize: 13 }}>
                    Unit Title
                  </TableCell>
                  <TableCell sx={{ fontWeight: 600, fontSize: 13 }}>
                    Academic Year
                  </TableCell>
                  <TableCell sx={{ fontWeight: 600, fontSize: 13 }}>
                    Term
                  </TableCell>
                  <TableCell sx={{ fontWeight: 600, fontSize: 13 }}>
                    Created
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {units.map((u) => (
                  <TableRow key={u.unit_id} hover>
                    <TableCell sx={{ fontSize: 13 }}>
                      {u.title || "Untitled unit"}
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
                      {u.created_at
                        ? new Date(u.created_at).toLocaleDateString()
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Box>
      )}
    </Paper>
  );
}

/**
 * Full teacher timetable view
 */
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

      {!loading && error && (
        <Typography color="error" variant="body2">
          {error}
        </Typography>
      )}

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

/**
 * Dedicated attendance page for a selected class
 */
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
              <Typography variant="body2">
                Loading class details…
              </Typography>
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
              <strong>Attendance</strong> to mark attendance.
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
          />
        </>
      )}
    </Paper>
  );
}
