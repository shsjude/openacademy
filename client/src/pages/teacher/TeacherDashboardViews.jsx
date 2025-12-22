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
  IconButton,
  Tooltip,
  Divider,
  ToggleButton,
  ToggleButtonGroup,
  TableContainer,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import ClassIcon from "@mui/icons-material/Class";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import GradeIcon from "@mui/icons-material/Grade";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";
import ViewModuleIcon from "@mui/icons-material/ViewModule";
import ViewWeekIcon from "@mui/icons-material/ViewWeek";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import TodayIcon from "@mui/icons-material/Today";
import HistoryIcon from "@mui/icons-material/History";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import ArrowForwardIosIcon from "@mui/icons-material/ArrowForwardIos";
import AssignmentIcon from "@mui/icons-material/Assignment";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";

/* =========================
   SAFE DATE HELPERS (NO AUTO-LOOPING)
   - Fixes date input edge cases:
     * if parent passes Date object => convert
     * if parent passes number timestamp => convert
     * if parent passes ISO w/ time => keep yyyy-mm-dd
     * ignore transient/invalid values (prevents random reselect/jumps)
   ========================= */

function normalizeISODate(value) {
  if (value === null || value === undefined) return "";

  // Accept Date objects
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return "";
    return value.toISOString().slice(0, 10);
  }

  // Accept numeric timestamps
  if (typeof value === "number") {
    const d = new Date(value);
    if (isNaN(d.getTime())) return "";
    return d.toISOString().slice(0, 10);
  }

  const s = String(value).trim();
  if (!s) return "";

  // If backend/parent passes timestamp, keep only yyyy-mm-dd
  const head = s.length >= 10 ? s.slice(0, 10) : s;

  // Must be YYYY-MM-DD
  if (!/^\d{4}-\d{2}-\d{2}$/.test(head)) return "";

  // Validate as real calendar date WITHOUT timezone shifting
  const [yy, mm, dd] = head.split("-").map((x) => parseInt(x, 10));
  if (!Number.isFinite(yy) || !Number.isFinite(mm) || !Number.isFinite(dd))
    return "";
  if (mm < 1 || mm > 12) return "";
  if (dd < 1 || dd > 31) return "";

  const test = new Date(yy, mm - 1, dd);
  if (
    test.getFullYear() !== yy ||
    test.getMonth() !== mm - 1 ||
    test.getDate() !== dd
  ) {
    return "";
  }

  return head;
}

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
        minWidth: 900, // keeps columns readable; TableContainer handles scroll on small screens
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

/**
 * Mobile-first timetable:
 * - Day selector (Mon..Fri)
 * - For selected day: list Period cards (P1..P8) with slots inside
 * - Uses SAME grid mapping as desktop table (no logic change)
 */
function MobileTimetableView({ items, blockTimes, onSlotClick }) {
  const timetableByDayBlock = React.useMemo(
    () => buildTeacherTimetableGrid(items, blockTimes),
    [items, blockTimes]
  );

  const [selectedDay, setSelectedDay] = React.useState(() => {
    // pick today if Mon..Fri, else Monday
    const jsDay = new Date().getDay(); // 0 Sun..6 Sat
    if (jsDay >= 1 && jsDay <= 5) return jsDay;
    return 1;
  });

  const dayObj = React.useMemo(() => {
    return DAYS_OF_WEEK.find((d) => d.value === selectedDay) || DAYS_OF_WEEK[0];
  }, [selectedDay]);

  // ✅ Stable: compute dayBlocks + totalSlots in a single memo (no `|| {}` used in deps)
  const { dayBlocks, totalSlotsInDay } = React.useMemo(() => {
    const blocksForDay =
      (timetableByDayBlock &&
        timetableByDayBlock[selectedDay] &&
        typeof timetableByDayBlock[selectedDay] === "object" &&
        timetableByDayBlock[selectedDay]) ||
      null;

    const safeBlocks = blocksForDay || {};

    let n = 0;
    for (const b of BLOCK_NUMBERS) {
      const arr = safeBlocks[b];
      if (Array.isArray(arr)) n += arr.length;
    }

    return { dayBlocks: safeBlocks, totalSlotsInDay: n };
  }, [timetableByDayBlock, selectedDay]);

  return (
    <Box sx={{ mt: 1 }}>
      <Stack
        direction="row"
        spacing={1}
        alignItems="center"
        justifyContent="space-between"
        sx={{ mb: 1.25, flexWrap: "wrap", gap: 1 }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <Chip
            size="small"
            label={dayObj.label}
            sx={{ borderRadius: 999, fontSize: 12, fontWeight: 700 }}
            color="primary"
            variant="outlined"
          />
          <Typography variant="caption" sx={{ opacity: 0.75 }}>
            {totalSlotsInDay} slot{totalSlotsInDay === 1 ? "" : "s"}
          </Typography>
        </Stack>

        <ToggleButtonGroup
          size="small"
          value={selectedDay}
          exclusive
          onChange={(e, v) => {
            if (!v) return;
            setSelectedDay(v);
          }}
          sx={{
            "& .MuiToggleButton-root": {
              textTransform: "none",
              borderRadius: 999,
              px: 1,
              fontSize: 12,
              height: 32,
            },
          }}
        >
          {DAYS_OF_WEEK.map((d) => (
            <ToggleButton key={d.value} value={d.value}>
              {d.short}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Stack>

      <Stack spacing={1.1}>
        {BLOCK_NUMBERS.map((block) => {
          const timeLabel = blockTimes?.[block] || "";
          const cellItems = Array.isArray(dayBlocks?.[block])
            ? dayBlocks[block]
            : [];
          const has = cellItems.length > 0;

          return (
            <Paper
              key={`m_${selectedDay}_${block}`}
              elevation={0}
              sx={{
                borderRadius: 2,
                border: (theme) => `1px solid ${theme.palette.divider}`,
                overflow: "hidden",
                background: has
                  ? "linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)"
                  : "linear-gradient(180deg, #ffffff 0%, #ffffff 100%)",
              }}
            >
              <Box
                sx={{
                  px: 1.25,
                  py: 1,
                  bgcolor: "grey.50",
                  borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1,
                }}
              >
                <Stack spacing={0.15} sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 800, fontSize: 13 }}>
                    P{block}
                  </Typography>
                  {timeLabel ? (
                    <Typography variant="caption" sx={{ opacity: 0.75 }} noWrap>
                      {timeLabel}
                    </Typography>
                  ) : null}
                </Stack>

                <Chip
                  size="small"
                  variant="outlined"
                  sx={{ borderRadius: 999, fontSize: 11 }}
                  label={has ? `${cellItems.length} slot` : "Free"}
                />
              </Box>

              <Box sx={{ p: 1.25 }}>
                {!has ? (
                  <Typography
                    variant="body2"
                    sx={{ color: "text.secondary", fontSize: 13 }}
                  >
                    No class scheduled.
                  </Typography>
                ) : (
                  <Stack spacing={0.9}>
                    {cellItems.map((slot, idx) => (
                      <Paper
                        key={`m_slot_${block}_${idx}`}
                        elevation={0}
                        onClick={() => onSlotClick && onSlotClick(slot)}
                        sx={{
                          p: 1.1,
                          borderRadius: 2,
                          border: (theme) =>
                            `1px solid ${theme.palette.grey[300]}`,
                          boxShadow: "0 10px 25px rgba(15,23,42,0.05)",
                          cursor: onSlotClick ? "pointer" : "default",
                          "&:hover": onSlotClick
                            ? {
                                borderColor: "primary.main",
                                boxShadow: "0 12px 28px rgba(15,23,42,0.08)",
                              }
                            : undefined,
                        }}
                      >
                        <Typography
                          sx={{ fontWeight: 900, fontSize: 13 }}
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
                          {slot.year_level ? ` • Year ${slot.year_level}` : ""}
                          {slot.section_code ? ` • ${slot.section_code}` : ""}
                        </Typography>

                        {(slot.start_time || slot.end_time) && (
                          <Typography
                            variant="caption"
                            sx={{ display: "block", opacity: 0.75 }}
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
                      </Paper>
                    ))}
                  </Stack>
                )}
              </Box>
            </Paper>
          );
        })}
      </Stack>
    </Box>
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
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));

  React.useEffect(() => {
    setRows(attendance || []);
  }, [attendance]);

  // ✅ Always keep date input stable and valid YYYY-MM-DD (no random jumps)
  const safeDate = React.useMemo(() => normalizeISODate(date), [date]);

  const handleDateChange = (event) => {
    // IMPORTANT:
    // - Do NOT "adjust" date.
    // - Do NOT auto-loop.
    // - Only forward a valid YYYY-MM-DD (ignore transient/invalid values).
    const next = normalizeISODate(event.target.value);
    if (!next) return; // ignore empty/invalid intermediate states
    if (onChangeDate) onChangeDate(next);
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

        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1.25}
          alignItems={{ xs: "stretch", sm: "center" }}
          sx={{ width: { xs: "100%", sm: "auto" } }}
        >
          <TextField
            label="Date"
            type="date"
            size="small"
            value={safeDate}
            onChange={handleDateChange}
            InputLabelProps={{ shrink: true }}
            sx={{ width: { xs: "100%", sm: "auto" } }}
          />
          <Button
            variant="contained"
            size="small"
            color="primary"
            sx={{
              borderRadius: 999,
              px: 2.5,
              fontSize: 13,
              width: { xs: "100%", sm: "auto" },
            }}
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

        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          flexWrap="wrap"
          sx={{ rowGap: 1 }}
        >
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
        <TableContainer
          sx={{
            mt: 1,
            border: (theme) => `1px solid ${theme.palette.divider}`,
            borderRadius: 2,
            overflowX: "auto",
          }}
        >
          <Table size="small" sx={{ minWidth: isMobile ? 720 : 0 }}>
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
        </TableContainer>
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

function startOfDayMs(d) {
  const x = d instanceof Date ? d : new Date(d);
  if (isNaN(x.getTime())) return Date.now();
  return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
}

// Sunday-start week to match your calendar header (Sun..Sat)
function startOfWeekSunday(dateLike) {
  const d = dateLike instanceof Date ? new Date(dateLike) : new Date(dateLike);
  if (isNaN(d.getTime())) return new Date();
  const day = d.getDay(); // 0=Sun
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  start.setDate(start.getDate() - day);
  start.setHours(0, 0, 0, 0);
  return start;
}

function addDays(dateLike, n) {
  const d = dateLike instanceof Date ? new Date(dateLike) : new Date(dateLike);
  d.setDate(d.getDate() + n);
  return d;
}

function fmtRangeLabel(startDate, endDate) {
  const s = startDate instanceof Date ? startDate : new Date(startDate);
  const e = endDate instanceof Date ? endDate : new Date(endDate);
  if (isNaN(s.getTime()) || isNaN(e.getTime())) return "Week";
  const opts = { month: "short", day: "numeric" };
  const sTxt = s.toLocaleDateString(undefined, opts);
  const eTxt = e.toLocaleDateString(undefined, opts);
  const yTxt =
    s.getFullYear() === e.getFullYear()
      ? `${s.getFullYear()}`
      : `${s.getFullYear()}–${e.getFullYear()}`;
  return `${sTxt} – ${eTxt}, ${yTxt}`;
}

function formatDuePretty(iso) {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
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
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));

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

  // =========================
  // ✅ Calendar filter: Month (default) / Week
  // =========================
  const [calendarMode, setCalendarMode] = React.useState("month"); // "month" | "week"
  const [weekAnchor, setWeekAnchor] = React.useState(() =>
    startOfWeekSunday(today || new Date())
  );

  React.useEffect(() => {
    // if "today" changes (rare), keep week anchored around today
    setWeekAnchor(startOfWeekSunday(today || new Date()));
  }, [today]);

  const weekDates = React.useMemo(() => {
    const start = startOfWeekSunday(weekAnchor);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [weekAnchor]);

  const weekLabel = React.useMemo(() => {
    const start = startOfWeekSunday(weekAnchor);
    const end = addDays(start, 6);
    return fmtRangeLabel(start, end);
  }, [weekAnchor]);

  // =========================
  // ✅ Upcoming + Recently Passed (last 14 days)
  // =========================
  const now = new Date();
  const today0 = startOfDayMs(now);
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  const pastCutoff = today0 - fourteenDaysMs;

  const { upcomingTasks, recentlyPastTasks } = React.useMemo(() => {
    const upcoming = [];
    const recentlyPast = [];

    for (const t of normalizedTasks) {
      const dueMs = t?._due ? safeDateMs(t._due) : Number.POSITIVE_INFINITY;

      // No due date -> keep in Upcoming (at bottom)
      if (dueMs === Number.POSITIVE_INFINITY) {
        upcoming.push(t);
        continue;
      }

      // Upcoming: due today or later
      if (dueMs >= today0) {
        upcoming.push(t);
        continue;
      }

      // Recently past: within last 14 days
      if (dueMs < today0 && dueMs >= pastCutoff) {
        recentlyPast.push(t);
      }
    }

    upcoming.sort((a, b) => safeDateMs(a?._due) - safeDateMs(b?._due));
    recentlyPast.sort((a, b) => safeDateMs(b?._due) - safeDateMs(a?._due));

    return { upcomingTasks: upcoming, recentlyPastTasks: recentlyPast };
  }, [normalizedTasks, today0, pastCutoff]);

  const upcomingDisplayCount = upcomingTasks.length;

  const TaskListItem = ({ task, variant }) => {
    const clickable = typeof onTaskView === "function";
    const isPast = variant === "past";

    const onOpen = (e) => {
      if (!clickable) return;
      e.preventDefault();
      e.stopPropagation();
      onTaskView(task);
    };

    const onKeyDown = (e) => {
      if (!clickable) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        onTaskView(task);
      }
    };

    const dueLabel = task?._due ? formatDuePretty(task._due) : "No due date";
    const typeLabel = task?._type ? task._type : "TASK";

    return (
      <Paper
        elevation={0}
        sx={{
          p: 1.35,
          borderRadius: 2.25,
          display: "flex",
          gap: 1.25,
          alignItems: "center",
          border: (theme) => `1px solid ${theme.palette.divider}`,
          background: isPast
            ? "linear-gradient(180deg, #ffffff 0%, #fff7ed 100%)"
            : "linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)",
          boxShadow: "0 10px 25px rgba(15,23,42,0.05)",
          overflow: "hidden",
        }}
      >
        <Box
          sx={{
            width: 40,
            height: 40,
            borderRadius: 2,
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
            bgcolor: `${task._color}18`,
            border: `1px solid ${task._color}33`,
            color: task._color,
          }}
        >
          {isPast ? (
            <HistoryIcon sx={{ fontSize: 20 }} />
          ) : (
            <AssignmentIcon sx={{ fontSize: 20 }} />
          )}
        </Box>

        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Button
            variant="text"
            onClick={onOpen}
            onKeyDown={onKeyDown}
            disabled={!clickable}
            sx={{
              p: 0,
              minWidth: 0,
              width: "100%",
              textTransform: "none",
              justifyContent: "flex-start",
              alignItems: "flex-start",
              lineHeight: 1.15,
              color: "text.primary",
              "&:hover": clickable
                ? { backgroundColor: "transparent", textDecoration: "underline" }
                : undefined,
            }}
          >
            <Typography
              sx={{
                fontWeight: 850,
                fontSize: 14,
                letterSpacing: "-0.01em",
              }}
              noWrap
            >
              {task._title}
            </Typography>
          </Button>

          <Stack direction="row" spacing={0.9} alignItems="center" sx={{ mt: 0.35 }}>
            <Chip
              size="small"
              icon={<AccessTimeIcon sx={{ fontSize: 16 }} />}
              label={isPast ? `Due ${dueLabel}` : `Due ${dueLabel}`}
              sx={{
                height: 24,
                borderRadius: 999,
                fontSize: 11,
                bgcolor: "grey.50",
                "& .MuiChip-icon": { mr: 0.35 },
              }}
              variant="outlined"
            />
            <Chip
              size="small"
              label={typeLabel}
              sx={{
                height: 24,
                borderRadius: 999,
                fontSize: 11,
                bgcolor: `${task._color}12`,
                borderColor: `${task._color}33`,
                color: task._color,
                fontWeight: 700,
              }}
              variant="outlined"
            />
            {!task?._due && (
              <Chip
                size="small"
                icon={<WarningAmberIcon sx={{ fontSize: 16 }} />}
                label="No deadline"
                sx={{
                  height: 24,
                  borderRadius: 999,
                  fontSize: 11,
                  bgcolor: "grey.50",
                  "& .MuiChip-icon": { mr: 0.35 },
                }}
                variant="outlined"
              />
            )}
          </Stack>
        </Box>

        <Tooltip title="Open task">
          <span>
            <IconButton
              size="small"
              onClick={onOpen}
              disabled={!clickable}
              sx={{
                flexShrink: 0,
                borderRadius: 2,
                border: (theme) => `1px solid ${theme.palette.divider}`,
                bgcolor: "#fff",
                "&:hover": clickable ? { bgcolor: "grey.50" } : undefined,
              }}
            >
              <ArrowForwardIosIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </span>
        </Tooltip>
      </Paper>
    );
  };

  // Build calendar cells based on mode
  const renderMonthGrid = () => {
    return (
      <Box
        sx={{
          border: "1px solid #e5e7eb",
          display: "grid",
          gridTemplateColumns: "repeat(7, 1fr)",
          borderRadius: 2,
          overflow: "hidden",
          ...(isMobile
            ? {
                // make month grid usable on phones without horizontal scroll
                "& > div": { minWidth: 0 },
              }
            : {}),
        }}
      >
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((dayName) => (
          <Box
            key={dayName}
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
            {dayName}
          </Box>
        ))}

        {calendarDays.map((day, index) => {
          const dateKey = day ? `${year}-${month + 1}-${day}` : "";
          const todaysEvents = (day && eventsByDay && eventsByDay[dateKey]) || [];

          const dateISO = day
            ? `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(
                2,
                "0"
              )}`
            : "";

          const hasTaskEvent = todaysEvents.some(
            (evt) => evt?.kind === "TASK" || !!evt?.task
          );

          const hasDeadline = day ? dueDaySet.has(dateISO) || hasTaskEvent : false;

          return (
            <Box
              key={index}
              sx={{
                minHeight: isMobile ? 72 : 80,
                p: isMobile ? 0.75 : 1,
                textAlign: "left",
                background: day
                  ? hasDeadline
                    ? "#fee2e2"
                    : "#ffffff"
                  : "#f9fafb",
                borderRight: "1px solid #e5e7eb",
                borderBottom: "1px solid #e5e7eb",
                overflow: "hidden",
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
    );
  };

  const renderWeekGrid = () => {
    return (
      <Box
        sx={{
          border: "1px solid #e5e7eb",
          display: "grid",
          gridTemplateColumns: "repeat(7, 1fr)",
          borderRadius: 2,
          overflow: "hidden",
        }}
      >
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((dayName) => (
          <Box
            key={dayName}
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
            {dayName}
          </Box>
        ))}

        {weekDates.map((d, idx) => {
          const dateKey = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
          const todaysEvents = (eventsByDay && eventsByDay[dateKey]) || [];

          const dateISO = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
            2,
            "0"
          )}-${String(d.getDate()).padStart(2, "0")}`;

          const hasTaskEvent = todaysEvents.some(
            (evt) => evt?.kind === "TASK" || !!evt?.task
          );

          const hasDeadline = dueDaySet.has(dateISO) || hasTaskEvent;

          const isToday =
            d.getFullYear() === today.getFullYear() &&
            d.getMonth() === today.getMonth() &&
            d.getDate() === today.getDate();

          return (
            <Box
              key={`${dateKey}_${idx}`}
              sx={{
                minHeight: isMobile ? 84 : 92,
                p: isMobile ? 0.75 : 1,
                textAlign: "left",
                background: hasDeadline ? "#fee2e2" : "#ffffff",
                borderRight: "1px solid #e5e7eb",
                borderBottom: "1px solid #e5e7eb",
                overflow: "hidden",
              }}
            >
              <Typography
                sx={{
                  fontSize: "0.78rem",
                  fontWeight: 700,
                  mb: 0.5,
                  color: isToday ? "primary.main" : "inherit",
                }}
              >
                {d.getDate()}
                <Typography
                  component="span"
                  sx={{
                    ml: 0.75,
                    fontSize: "0.72rem",
                    fontWeight: 600,
                    opacity: 0.7,
                  }}
                >
                  {d.toLocaleString(undefined, { month: "short" })}
                </Typography>
              </Typography>

              {todaysEvents.map((evt) => {
                const isTask = evt?.kind === "TASK" || !!evt?.task;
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
    );
  };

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
          direction={{ xs: "column", sm: "row" }}
          justifyContent="space-between"
          alignItems={{ xs: "flex-start", sm: "center" }}
          sx={{ mb: 2 }}
          spacing={1.5}
        >
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              {calendarMode === "month"
                ? `${today.toLocaleString("default", { month: "long" })} ${year}`
                : `Week • ${weekLabel}`}
            </Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              {loadingEvents ? "Loading events..." : "School events + task deadlines"}
            </Typography>
          </Box>

          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1}
            alignItems={{ xs: "stretch", sm: "center" }}
            sx={{ width: { xs: "100%", sm: "auto" } }}
          >
            <ToggleButtonGroup
              size="small"
              value={calendarMode}
              exclusive
              onChange={(e, v) => {
                if (!v) return;
                setCalendarMode(v);
              }}
              sx={{
                width: { xs: "100%", sm: "auto" },
                "& .MuiToggleButton-root": {
                  textTransform: "none",
                  fontSize: 12,
                  borderRadius: 999,
                  px: 1.25,
                  flex: { xs: 1, sm: "initial" },
                },
              }}
            >
              <ToggleButton value="month">
                <Stack direction="row" spacing={0.75} alignItems="center">
                  <ViewModuleIcon sx={{ fontSize: 18 }} />
                  <span>Month</span>
                </Stack>
              </ToggleButton>
              <ToggleButton value="week">
                <Stack direction="row" spacing={0.75} alignItems="center">
                  <ViewWeekIcon sx={{ fontSize: 18 }} />
                  <span>Week</span>
                </Stack>
              </ToggleButton>
            </ToggleButtonGroup>

            {calendarMode === "week" && (
              <Stack direction="row" spacing={0.5} alignItems="center">
                <Tooltip title="Previous week">
                  <IconButton
                    size="small"
                    onClick={() => setWeekAnchor((prev) => addDays(prev, -7))}
                  >
                    <ChevronLeftIcon />
                  </IconButton>
                </Tooltip>

                <Tooltip title="This week">
                  <IconButton
                    size="small"
                    onClick={() => setWeekAnchor(startOfWeekSunday(today || new Date()))}
                  >
                    <TodayIcon />
                  </IconButton>
                </Tooltip>

                <Tooltip title="Next week">
                  <IconButton
                    size="small"
                    onClick={() => setWeekAnchor((prev) => addDays(prev, 7))}
                  >
                    <ChevronRightIcon />
                  </IconButton>
                </Tooltip>
              </Stack>
            )}
          </Stack>
        </Stack>

        {calendarMode === "month" ? renderMonthGrid() : renderWeekGrid()}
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
          sx={{ mb: 1.5 }}
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <AssignmentIcon sx={{ fontSize: 20, opacity: 0.85 }} />
            <Typography variant="h6" sx={{ fontWeight: 800 }}>
              Upcoming Tasks
            </Typography>
          </Stack>
          <Chip
            label={`${upcomingDisplayCount} item${
              upcomingDisplayCount === 1 ? "" : "s"
            }`}
            size="small"
            sx={{ borderRadius: 999, fontSize: 11 }}
            color="primary"
            variant="outlined"
          />
        </Stack>

        {upcomingTasks.length === 0 ? (
          <Typography
            variant="body2"
            sx={{ color: "text.secondary", fontSize: 13 }}
          >
            No upcoming tasks.
          </Typography>
        ) : (
          <Stack spacing={1.1}>
            {upcomingTasks.map((task, index) => (
              <TaskListItem
                key={task._task_id || `${index}`}
                task={task}
                variant="upcoming"
              />
            ))}
          </Stack>
        )}

        {/* ✅ Recently past (last 14 days) */}
        <Divider sx={{ my: 2 }} />

        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
          <HistoryIcon sx={{ fontSize: 18, opacity: 0.8 }} />
          <Typography sx={{ fontWeight: 900, fontSize: 13 }}>
            Recently Past (last 14 days)
          </Typography>
          <Chip
            size="small"
            variant="outlined"
            sx={{ borderRadius: 999, fontSize: 11 }}
            label={`${recentlyPastTasks.length}`}
          />
        </Stack>

        {recentlyPastTasks.length === 0 ? (
          <Typography
            variant="body2"
            sx={{ color: "text.secondary", fontSize: 13 }}
          >
            No recently past deadlines.
          </Typography>
        ) : (
          <Stack spacing={1.1}>
            {recentlyPastTasks.map((task, idx) => (
              <TaskListItem
                key={`past_${task._task_id || idx}`}
                task={task}
                variant="past"
              />
            ))}
          </Stack>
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
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));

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

  // ✅ helper: calculate "today" start once for filters (fixes past deadlines showing as upcoming)
  const today0 = React.useMemo(() => startOfDayMs(new Date()), []);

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

  // --------- tiny helper just for UI in overview lists ----------
  const renderTaskCard = (task, variant = "upcoming") => {
    const isPast = variant === "past";
    const dueLabel = task?._due ? formatDuePretty(task._due) : "No due date";

    const open = () => onViewTask(task);

    return (
      <Paper
        key={`${variant}_${task._task_id || task._title}`}
        elevation={0}
        sx={{
          p: 1.35,
          borderRadius: 2.25,
          display: "flex",
          gap: 1.25,
          alignItems: "center",
          border: (theme) => `1px solid ${theme.palette.divider}`,
          background: isPast
            ? "linear-gradient(180deg, #ffffff 0%, #fff7ed 100%)"
            : "linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)",
          boxShadow: "0 10px 25px rgba(15,23,42,0.05)",
          overflow: "hidden",
        }}
      >
        <Box
          sx={{
            width: 40,
            height: 40,
            borderRadius: 2,
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
            bgcolor: `${task._color}18`,
            border: `1px solid ${task._color}33`,
            color: task._color,
          }}
        >
          {isPast ? (
            <HistoryIcon sx={{ fontSize: 20 }} />
          ) : (
            <AssignmentIcon sx={{ fontSize: 20 }} />
          )}
        </Box>

        <Box sx={{ minWidth: 0, flex: 1 }}>
          {/* ✅ title is clickable (no "View" required) */}
          <Button
            variant="text"
            onClick={open}
            sx={{
              p: 0,
              minWidth: 0,
              width: "100%",
              textTransform: "none",
              justifyContent: "flex-start",
              alignItems: "flex-start",
              lineHeight: 1.15,
              color: "text.primary",
              "&:hover": { backgroundColor: "transparent", textDecoration: "underline" },
            }}
          >
            <Typography
              sx={{
                fontWeight: 900,
                fontSize: 14,
                letterSpacing: "-0.01em",
              }}
              noWrap
            >
              {task._title}
            </Typography>
          </Button>

          <Stack direction="row" spacing={0.9} alignItems="center" sx={{ mt: 0.35 }}>
            <Chip
              size="small"
              icon={<AccessTimeIcon sx={{ fontSize: 16 }} />}
              label={`Due ${dueLabel}`}
              sx={{
                height: 24,
                borderRadius: 999,
                fontSize: 11,
                bgcolor: "grey.50",
                "& .MuiChip-icon": { mr: 0.35 },
              }}
              variant="outlined"
            />
            <Chip
              size="small"
              label={task?._type ? task._type : "TASK"}
              sx={{
                height: 24,
                borderRadius: 999,
                fontSize: 11,
                bgcolor: `${task._color}12`,
                borderColor: `${task._color}33`,
                color: task._color,
                fontWeight: 700,
              }}
              variant="outlined"
            />
            {!task?._due && (
              <Chip
                size="small"
                icon={<WarningAmberIcon sx={{ fontSize: 16 }} />}
                label="No deadline"
                sx={{
                  height: 24,
                  borderRadius: 999,
                  fontSize: 11,
                  bgcolor: "grey.50",
                  "& .MuiChip-icon": { mr: 0.35 },
                }}
                variant="outlined"
              />
            )}
          </Stack>
        </Box>

        <Tooltip title="Open task">
          <IconButton
            size="small"
            onClick={open}
            sx={{
              flexShrink: 0,
              borderRadius: 2,
              border: (theme) => `1px solid ${theme.palette.divider}`,
              bgcolor: "#fff",
              "&:hover": { bgcolor: "grey.50" },
            }}
          >
            <ArrowForwardIosIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      </Paper>
    );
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
              <Stack direction="row" spacing={1} alignItems="center">
                <AssignmentIcon sx={{ fontSize: 18, opacity: 0.85 }} />
                <Typography sx={{ fontWeight: 900 }}>Upcoming Tasks</Typography>
              </Stack>

              {(() => {
                const classTasks = normalizedTasks.filter((t) => {
                  if (!selectedSection?.section_id) return true;
                  if (t._section_id)
                    return t._section_id === String(selectedSection.section_id);
                  return true;
                });

                const upcomingOnly = classTasks.filter((t) => {
                  const dueMs = t?._due ? safeDateMs(t._due) : Number.POSITIVE_INFINITY;
                  if (dueMs === Number.POSITIVE_INFINITY) return true;
                  return dueMs >= today0;
                });

                const n = upcomingOnly.length;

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

              const upcomingOnly = classTasks.filter((t) => {
                const dueMs = t?._due ? safeDateMs(t._due) : Number.POSITIVE_INFINITY;
                if (dueMs === Number.POSITIVE_INFINITY) return true;
                return dueMs >= today0;
              });

              const sortedUpcoming = [...upcomingOnly].sort((a, b) => {
                const aMs = a?._due ? safeDateMs(a._due) : Number.POSITIVE_INFINITY;
                const bMs = b?._due ? safeDateMs(b._due) : Number.POSITIVE_INFINITY;
                return aMs - bMs;
              });

              if (sortedUpcoming.length === 0) {
                return (
                  <Typography
                    variant="body2"
                    sx={{ color: "text.secondary", fontSize: 13 }}
                  >
                    No upcoming tasks.
                  </Typography>
                );
              }

              return (
                <Stack spacing={1.1}>
                  {sortedUpcoming.slice(0, 6).map((task) =>
                    renderTaskCard(task, "upcoming")
                  )}
                </Stack>
              );
            })()}

            <Divider sx={{ my: 2 }} />

            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.25 }}>
              <HistoryIcon sx={{ fontSize: 18, opacity: 0.85 }} />
              <Typography sx={{ fontWeight: 900, fontSize: 13 }}>
                Past Tasks
              </Typography>

              {(() => {
                const classTasks = normalizedTasks.filter((t) => {
                  if (!selectedSection?.section_id) return true;
                  if (t._section_id)
                    return t._section_id === String(selectedSection.section_id);
                  return true;
                });

                const past = classTasks.filter((t) => {
                  const dueMs = t?._due ? safeDateMs(t._due) : Number.POSITIVE_INFINITY;
                  return dueMs !== Number.POSITIVE_INFINITY && dueMs < today0;
                });

                return (
                  <Chip
                    size="small"
                    variant="outlined"
                    sx={{ borderRadius: 999, fontSize: 11 }}
                    label={`${past.length}`}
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

              const past = classTasks.filter((t) => {
                const dueMs = t?._due ? safeDateMs(t._due) : Number.POSITIVE_INFINITY;
                return dueMs !== Number.POSITIVE_INFINITY && dueMs < today0;
              });

              const sortedPast = [...past].sort(
                (a, b) => safeDateMs(b._due) - safeDateMs(a._due)
              );

              if (sortedPast.length === 0) {
                return (
                  <Typography
                    variant="body2"
                    sx={{ color: "text.secondary", fontSize: 13 }}
                  >
                    No past tasks for this class yet.
                  </Typography>
                );
              }

              return (
                <Stack spacing={1.1}>
                  {sortedPast.slice(0, 12).map((task) => renderTaskCard(task, "past"))}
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
              sx={{ borderRadius: 999, textTransform: "none", width: { xs: "100%", sm: "auto" } }}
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
            <TableContainer
              sx={{
                mt: 0.5,
                border: (theme) => `1px solid ${theme.palette.divider}`,
                borderRadius: 2,
                overflowX: "auto",
              }}
            >
              <Table size="small" sx={{ minWidth: isMobile ? 860 : 0 }}>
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
                          {u.academic_year || selectedSection.academic_year || "—"}
                        </TableCell>

                        <TableCell sx={{ fontSize: 13 }}>
                          {u.term_number ? `Term ${u.term_number}` : "—"}
                        </TableCell>

                        <TableCell sx={{ fontSize: 13 }}>
                          {u.start_date ? String(u.start_date).slice(0, 10) : "—"}{" "}
                          {u.end_date ? `→ ${String(u.end_date).slice(0, 10)}` : ""}
                        </TableCell>

                        <TableCell>
                          <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ rowGap: 1 }}>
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
            </TableContainer>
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
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));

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
          sx={{
            textTransform: "none",
            borderRadius: 999,
            fontSize: 12,
            width: { xs: "100%", sm: "auto" },
          }}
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
        <>
          {isMobile ? (
            <MobileTimetableView
              items={slots}
              blockTimes={blockTimes}
              onSlotClick={onSlotClick}
            />
          ) : (
            <TableContainer sx={{ overflowX: "auto" }}>
              <WeeklyTimetableTable
                items={slots}
                blockTimes={blockTimes}
                onSlotClick={onSlotClick}
              />
            </TableContainer>
          )}
        </>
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

  const safeDate = React.useMemo(
    () => normalizeISODate(attendanceDate),
    [attendanceDate]
  );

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
              label={`Date: ${safeDate || ""}`}
              size="small"
              sx={{ borderRadius: 999, fontSize: 11 }}
            />
          </Stack>

          <ClassAttendancePanel
            section={selectedSection}
            date={safeDate}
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
