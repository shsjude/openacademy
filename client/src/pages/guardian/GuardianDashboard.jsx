import { clearDemoSession } from "../../utils/demo";
// C:\Users\otunb\openacademy\client\src\pages\guardian\GuardianDashboard.jsx
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import {
  Box,
  Button,
  CircularProgress,
  Paper,
  Typography,
  useMediaQuery,
  useTheme,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  Divider,
  Stack,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  Card as MuiCard,
  CardContent,
  Chip,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Tooltip,
  Popover,
  TextField,
  InputAdornment,
  Tabs,
  Tab,
  Badge,
} from "@mui/material";
import { useLocation, useNavigate } from "react-router-dom";
import {
  getStoredSectionForStudent,
  getUnitPlanPdfUrl,
  extractSectionIdFromTimetableItem,
} from "./guardianDashboardUtils";
import { StudentClassWorkspace } from "../student/StudentDashboardViews";
import { useAuth } from "react-oidc-context";

import CloseIcon from "@mui/icons-material/Close";
import DashboardRoundedIcon from "@mui/icons-material/DashboardRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import MailOutlineRoundedIcon from "@mui/icons-material/MailOutlineRounded";
import AccountCircleRoundedIcon from "@mui/icons-material/AccountCircleRounded";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";


import GuardianTopBar from "../../components/GuardianTopBar";
import GuardianMessagesView from "./GuardianMessagesView";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip, Legend } from "recharts";
const API_BASE = process.env.REACT_APP_API_URL || "";

// Colors for attendance statuses (match StudentProfile)
const ATTENDANCE_COLORS = {
  Present: "#4caf50",
  Absent: "#f44336",
  Excused: "#ff9800",
  Late: "#2196f3",
};

const TOPBAR_HEIGHT_SM = 64;
const TOPBAR_HEIGHT_XS = 56;


const SIDEBAR_WIDTH_EXPANDED = 268;
const SIDEBAR_WIDTH_COLLAPSED = 84;

function GuardianDashboardSidebar({
  activeView,
  onViewChange,
  classes = [],
  selectedSectionId,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
  topOffset,
  collapsed,
  onToggleCollapsed,
  onWidthChange,
  onProfileClick,
  unreadMessages = 0,
}) {
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));

  const width = collapsed ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH_EXPANDED;

  // Keep parent layout in sync
  useEffect(() => {
    if (typeof onWidthChange === "function") onWidthChange(width);
  }, [width, onWidthChange]);

  const [classesAnchorEl, setClassesAnchorEl] = useState(null);
  const [classSearch, setClassSearch] = useState("");

  const openClasses = Boolean(classesAnchorEl);
  const closeClasses = () => {
    setClassesAnchorEl(null);
    setClassSearch("");
  };

  const safeCloseMobile = () => {
    if (!isMdUp && typeof onCloseMobile === "function") onCloseMobile();
  };

  const handleNav = (view) => {
    if (typeof onViewChange === "function") onViewChange(view);
    closeClasses();
    safeCloseMobile();
  };

  const handleSelectClass = (sectionId) => {
    if (typeof onSelectSection === "function") onSelectSection(sectionId);
    closeClasses();
    safeCloseMobile();
  };

  const filteredClasses = useMemo(() => {
    const q = String(classSearch || "").trim().toLowerCase();
    const arr = Array.isArray(classes) ? classes : [];
    if (!q) return arr;
    return arr.filter((c) => {
      const hay = [
        c?.subject_name,
        c?.section_code,
        c?.teacher_name,
        c?.year_level,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [classes, classSearch]);

  const selectedClass = useMemo(() => {
    const arr = Array.isArray(classes) ? classes : [];
    return arr.find((c) => String(c?.section_id) === String(selectedSectionId)) || null;
  }, [classes, selectedSectionId]);

  const paperSx = {
    width,
    boxSizing: "border-box",
    borderRight: "1px solid rgba(0,0,0,0.08)",
    top: `${topOffset}px`,
    height: `calc(100vh - ${topOffset}px)`,
    borderTopRightRadius: 18,
    borderBottomRightRadius: 18,
    overflow: "hidden",
    background: "rgba(255,255,255,0.96)",
    backdropFilter: "saturate(180%) blur(10px)",
  };

  const drawer = (
    <Box sx={{ height: "100%", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <Box
        sx={{
          px: collapsed ? 1 : 1.5,
          py: 1.25,
          display: "flex",
          alignItems: "center",
          justifyContent: collapsed ? "center" : "space-between",
          gap: 1,
        }}
      >
        {!collapsed ? (
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 900, fontSize: 13.5 }} noWrap>
              Navigation
            </Typography>
            <Typography sx={{ fontSize: 12, color: "text.secondary" }} noWrap>
              Parent/Guardian
            </Typography>
          </Box>
        ) : null}

        <Tooltip title={collapsed ? "Expand" : "Collapse"}>
          <IconButton
            size="small"
            onClick={() => typeof onToggleCollapsed === "function" && onToggleCollapsed()}
            sx={{
              border: "1px solid rgba(0,0,0,0.08)",
              bgcolor: "rgba(255,255,255,0.9)",
            }}
          >
            {collapsed ? (
              <ChevronRightRoundedIcon fontSize="small" />
            ) : (
              <ChevronLeftRoundedIcon fontSize="small" />
            )}
          </IconButton>
        </Tooltip>
      </Box>

      <Divider />

      {/* Menu */}
      <Box sx={{ p: 0.75, flex: 1, overflowY: "auto" }}>
        <List dense sx={{ py: 0 }}>
          <Tooltip title={collapsed ? "Overview" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              selected={activeView === "overview"}
              onClick={() => handleNav("overview")}
              sx={{
                borderRadius: 2,
                mb: 0.5,
                "&.Mui-selected": {
                  bgcolor: "rgba(25,118,210,0.10)",
                },
              }}
            >
              <ListItemIcon sx={{ minWidth: 42 }}>
                <DashboardRoundedIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed ? <ListItemText primary="Overview" /> : null}
            </ListItemButton>
          </Tooltip>

          <Tooltip title={collapsed ? "Timetable" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              selected={activeView === "timetable"}
              onClick={() => handleNav("timetable")}
              sx={{
                borderRadius: 2,
                mb: 0.5,
                "&.Mui-selected": { bgcolor: "rgba(25,118,210,0.10)" },
              }}
            >
              <ListItemIcon sx={{ minWidth: 42 }}>
                <ScheduleRoundedIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed ? <ListItemText primary="Timetable" /> : null}
            </ListItemButton>
          </Tooltip>

          <Tooltip title={collapsed ? "Classes" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              onClick={(e) => setClassesAnchorEl(e.currentTarget)}
              sx={{
                borderRadius: 2,
                mb: 0.5,
              }}
            >
              <ListItemIcon sx={{ minWidth: 42 }}>
                <MenuBookRoundedIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed ? (
                <ListItemText
                  primary="Classes"
                  secondary={
                    selectedClass
                      ? `${selectedClass.section_code || ""}${selectedClass.subject_name ? ` • ${selectedClass.subject_name}` : ""}`
                      : Array.isArray(classes) && classes.length
                      ? `${classes.length} available`
                      : "None"
                  }
                  secondaryTypographyProps={{ noWrap: true }}
                />
              ) : null}
              {!collapsed ? <OpenInNewRoundedIcon sx={{ opacity: 0.6 }} fontSize="small" /> : null}
            </ListItemButton>
          </Tooltip>

          <Tooltip title={collapsed ? "Messages" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              selected={activeView === "messages"}
              onClick={() => handleNav("messages")}
              sx={{
                borderRadius: 2,
                mb: 0.5,
                "&.Mui-selected": { bgcolor: "rgba(25,118,210,0.10)" },
              }}
            >
              <ListItemIcon sx={{ minWidth: 42 }}>
                <MailOutlineRoundedIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed ? (
                <ListItemText
                  primary="Messages"
                  secondary={unreadMessages ? `${unreadMessages} unread` : undefined}
                />
              ) : null}
            </ListItemButton>
          </Tooltip>

          <Divider sx={{ my: 1 }} />

          <Tooltip title={collapsed ? "Profile" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              onClick={() => {
                closeClasses();
                safeCloseMobile();
                if (typeof onProfileClick === "function") onProfileClick();
              }}
              sx={{ borderRadius: 2 }}
            >
              <ListItemIcon sx={{ minWidth: 42 }}>
                <AccountCircleRoundedIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed ? <ListItemText primary="Profile" secondary="Selected child" /> : null}
            </ListItemButton>
          </Tooltip>
        </List>
      </Box>

      <Divider />

      <Box sx={{ p: 1 }}>
        <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
          Tip: Use <b>Classes</b> to switch. Profile is always available.
        </Typography>
      </Box>

      {/* Classes popover */}
      <Popover
        open={openClasses}
        anchorEl={classesAnchorEl}
        onClose={closeClasses}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        PaperProps={{
          sx: {
            width: 380,
            maxWidth: "92vw",
            borderRadius: 3,
            overflow: "hidden",
            border: "1px solid rgba(0,0,0,0.08)",
          },
        }}
      >
        <Box sx={{ p: 1.25 }}>
          <Typography sx={{ fontWeight: 900, fontSize: 14 }}>
            Classes
          </Typography>
          <Typography sx={{ fontSize: 12, color: "text.secondary", mt: 0.25 }}>
            Choose a class to open the workspace.
          </Typography>
        </Box>
        <Divider />
        <Box sx={{ p: 1.25 }}>
          <TextField
            fullWidth
            size="small"
            value={classSearch}
            onChange={(e) => setClassSearch(e.target.value)}
            placeholder="Search subject, code, teacher…"
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRoundedIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
        </Box>

        <Divider />
        <Box sx={{ maxHeight: 420, overflowY: "auto", p: 0.75 }}>
          {filteredClasses.length ? (
            <List dense sx={{ py: 0 }}>
              {filteredClasses.map((c) => {
                const isSelected = String(c.section_id) === String(selectedSectionId);
                return (
                  <ListItemButton
                    key={c.section_id}
                    selected={isSelected}
                    onClick={() => handleSelectClass(c.section_id)}
                    sx={{
                      borderRadius: 2,
                      mb: 0.5,
                      "&.Mui-selected": {
                        bgcolor: "rgba(25,118,210,0.10)",
                      },
                    }}
                  >
                    <ListItemText
                      primary={
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
                          <Typography sx={{ fontWeight: 850 }} noWrap>
                            {c.section_code || "—"}
                          </Typography>
                          {c.year_level ? (
                            <Chip size="small" label={c.year_level} variant="outlined" />
                          ) : null}
                        </Box>
                      }
                      secondary={
                        [
                          c.subject_name ? c.subject_name : null,
                          c.teacher_name ? `Teacher: ${c.teacher_name}` : null,
                        ]
                          .filter(Boolean)
                          .join(" • ")
                      }
                      secondaryTypographyProps={{ noWrap: true }}
                    />
                  </ListItemButton>
                );
              })}
            </List>
          ) : (
            <Box sx={{ p: 2 }}>
              <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                No classes found.
              </Typography>
            </Box>
          )}
        </Box>

        <Divider />
        <Box sx={{ p: 1.25, display: "flex", justifyContent: "flex-end", gap: 1 }}>
          <Button variant="outlined" onClick={closeClasses} sx={{ textTransform: "none" }}>
            Close
          </Button>
          <Button
            variant="contained"
            onClick={() => selectedSectionId && handleSelectClass(selectedSectionId)}
            disabled={!selectedSectionId}
            sx={{ textTransform: "none" }}
          >
            Open Selected
          </Button>
        </Box>
      </Popover>
    </Box>
  );

  return (
    <Drawer
      variant={isMdUp ? "permanent" : "temporary"}
      open={isMdUp ? true : mobileOpen}
      onClose={onCloseMobile}
      ModalProps={{ keepMounted: true }}
      PaperProps={{ sx: paperSx }}
      sx={{
        width,
        flexShrink: 0,
        "& .MuiDrawer-paper": paperSx,
        display: { xs: "block", md: "block" },
      }}
    >
      {drawer}
    </Drawer>
  );
}

function fmtDateTime(isoOrDateKey) {
  if (!isoOrDateKey) return "—";
  // dateKey like YYYY-MM-DD
  if (
    typeof isoOrDateKey === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(isoOrDateKey)
  ) {
    const d = new Date(isoOrDateKey + "T00:00:00");
    return isNaN(d.getTime())
      ? isoOrDateKey
      : d.toLocaleDateString(undefined, {
          weekday: "short",
          year: "numeric",
          month: "short",
          day: "numeric",
        });
  }
  const d = new Date(isoOrDateKey);
  if (isNaN(d.getTime())) return String(isoOrDateKey);
  return d.toLocaleString(undefined, {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function pickDescription(obj) {
  if (!obj) return "";
  return (
    obj.description ||
    obj.details ||
    obj.body ||
    obj.note ||
    obj.notes ||
    obj.message ||
    obj.content ||
    ""
  );
}

function useQuery() {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search || ""), [search]);
}

const DEBUG_GUARDIAN_DASH = true;


// Extract task_id safely (prevents backend 'invalid_task_id' when a whole object is passed)
function extractTaskId(v) {
  if (!v) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    // common shapes across calendar/workspace components
    return (
      String(
        v.task_id ??
          v.taskId ??
          v.id ??
          v.task?.task_id ??
          v.task?.taskId ??
          v.task?.id ??
          ""
      ).trim()
    );
  }
  return String(v).trim();
}

function extractStudentId(v) {
  if (!v) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    return (
      String(
        v.student_id ??
          v.studentId ??
          v.student?.student_id ??
          v.student?.studentId ??
          v.id ??
          ""
      ).trim()
    );
  }
  return String(v).trim();
}


// Timetable constants (ManageBac-style)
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

function coerceInt(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function inferBlockNumber(item) {
  if (!item) return null;
  const direct =
    coerceInt(item.block_number) ??
    coerceInt(item.block) ??
    coerceInt(item.period_number) ??
    coerceInt(item.period) ??
    null;
  if (direct) return direct;

  const name = String(item.period_name || item.block_name || "").trim();
  const m = name.match(/(\d+)/);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function normalizeDayValue(item) {
  const raw = item?.day_of_week ?? item?.weekday ?? item?.day ?? null;
  const n = coerceInt(raw);
  if (n && n >= 1 && n <= 7) return n;
  if (typeof raw === "string") {
    const s = raw.toLowerCase();
    if (s.startsWith("mon")) return 1;
    if (s.startsWith("tue")) return 2;
    if (s.startsWith("wed")) return 3;
    if (s.startsWith("thu")) return 4;
    if (s.startsWith("fri")) return 5;
    if (s.startsWith("sat")) return 6;
    if (s.startsWith("sun")) return 7;
  }
  return null;
}

// ---------- Timetable Grid (desktop/table) ----------
function TimetableGrid({ items, blockTimes, onSelectItem }) {
  const timetableByDayBlock = useMemo(() => {
    const map = {};
    (items || []).forEach((item) => {
      const day = item.day_of_week;
      const block = item.block_number;
      if (!day || !block) return;
      if (!map[day]) map[day] = {};
      if (!map[day][block]) map[day][block] = [];
      map[day][block].push(item);
    });
    return map;
  }, [items]);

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
                      cellItems.map((item, idx) => (
                        <Box
                          key={`${day.value}-${block}-${idx}`}
                          onClick={() => {
                            if (typeof onSelectItem === "function") onSelectItem(item);
                          }}
                          sx={{
                            cursor:
                              typeof onSelectItem === "function" ? "pointer" : "default",
                            transition: "filter 120ms ease",
                            "&:hover":
                              typeof onSelectItem === "function"
                                ? { filter: "brightness(0.98)" }
                                : undefined,

                            mb: 0.75,
                            p: 1,
                            borderRadius: 1.5,
                            bgcolor: "background.paper",
                            border: (theme) =>
                              `1px solid ${theme.palette.grey[300]}`,
                            boxShadow: 1,
                            fontSize: 12,
                          }}
                        >
                          <Typography
                            variant="body2"
                            sx={{ fontWeight: 500, fontSize: 13 }}
                            noWrap
                          >
                            {item.subject_name ||
                              item.class_name ||
                              item.section_code ||
                              item.period_name}
                          </Typography>
                          <Typography
                            variant="caption"
                            sx={{ display: "block", opacity: 0.8 }}
                            noWrap
                          >
                            {item.section_code || ""}
                            {item.class_name ? ` • ${item.class_name}` : ""}
                          </Typography>
                          {item.year_level && (
                            <Typography
                              variant="caption"
                              sx={{ display: "block", opacity: 0.7 }}
                              noWrap
                            >
                              {item.year_level}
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

// ---------- Timetable Mobile (cards/list) ----------
function TimetableMobile({ items, blockTimes, onSelectItem }) {
  const normalized = useMemo(() => {
    const safe = Array.isArray(items) ? items : [];
    // stable sort: day asc then block asc
    return safe.slice().sort((a, b) => {
      const da = a.day_of_week || 0;
      const db = b.day_of_week || 0;
      if (da !== db) return da - db;
      const ba = a.block_number || 0;
      const bb = b.block_number || 0;
      if (ba !== bb) return ba - bb;
      return 0;
    });
  }, [items]);

  const groups = useMemo(() => {
    const map = new Map();
    normalized.forEach((it) => {
      const day = it.day_of_week || 0;
      const block = it.block_number || 0;
      const key = `${day}-${block}`;
      if (!map.has(key)) map.set(key, { day, block, items: [] });
      map.get(key).items.push(it);
    });
    return Array.from(map.values());
  }, [normalized]);

  const dayLabel = (dayValue) =>
    DAYS_OF_WEEK.find((d) => d.value === dayValue)?.label || `Day ${dayValue}`;

  if (!groups.length) {
    return (
      <Typography variant="body2" sx={{ opacity: 0.7 }}>
        No timetable blocks assigned for this student.
      </Typography>
    );
  }

  return (
    <Stack spacing={1.25}>
      {groups.map((g) => {
        const timeLabel = blockTimes?.[g.block] || "";
        return (
          <MuiCard
            key={`${g.day}-${g.block}`}
            variant="outlined"
            sx={{ borderRadius: 2, overflow: "hidden" }}
          >
            <Box
              sx={{
                px: 1.5,
                py: 1,
                bgcolor: "grey.50",
                borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 1,
              }}
            >
              <Box>
                <Typography
                  variant="body2"
                  sx={{ fontWeight: 700, lineHeight: 1.2 }}
                >
                  {dayLabel(g.day)} • P{g.block}
                </Typography>
                {timeLabel ? (
                  <Typography variant="caption" sx={{ opacity: 0.75 }}>
                    {timeLabel}
                  </Typography>
                ) : null}
              </Box>
              <Chip
                size="small"
                label={`${g.items.length} ${
                  g.items.length === 1 ? "class" : "classes"
                }`}
                variant="outlined"
              />
            </Box>

            <CardContent sx={{ p: 1.5 }}>
              <Stack spacing={1}>
                {g.items.map((it, idx) => (
                  <Box
                    key={`${g.day}-${g.block}-${idx}`}
                    onClick={() => {
                      if (typeof onSelectItem === "function") onSelectItem(it);
                    }}
                    sx={{
                      cursor:
                        typeof onSelectItem === "function" ? "pointer" : "default",
                      transition: "filter 120ms ease",
                      "&:hover":
                        typeof onSelectItem === "function"
                          ? { filter: "brightness(0.98)" }
                          : undefined,

                      p: 1.25,
                      borderRadius: 2,
                      border: (theme) => `1px solid ${theme.palette.divider}`,
                      bgcolor: "background.paper",
                    }}
                  >
                    <Typography
                      sx={{ fontWeight: 800, fontSize: 14, lineHeight: 1.2 }}
                      noWrap
                    >
                      {it.subject_name ||
                        it.class_name ||
                        it.section_code ||
                        it.period_name}
                    </Typography>
                    <Typography
                      sx={{ fontSize: 12, color: "text.secondary" }}
                      noWrap
                    >
                      {it.section_code || ""}
                      {it.class_name ? ` • ${it.class_name}` : ""}
                    </Typography>
                    {it.year_level ? (
                      <Typography
                        sx={{
                          fontSize: 12,
                          color: "text.secondary",
                          opacity: 0.85,
                        }}
                        noWrap
                      >
                        {it.year_level}
                      </Typography>
                    ) : null}
                  </Box>
                ))}
              </Stack>
            </CardContent>
          </MuiCard>
        );
      })}
    </Stack>
  );
}

export default function GuardianDashboard() {
  const auth = useAuth();

  const authToken = useMemo(() => {
    return auth?.user?.id_token || auth?.user?.access_token || "";
  }, [auth?.user]);

  const authHeaders = useMemo(() => {
    if (!authToken) return {};
    return { Authorization: `Bearer ${authToken}` };
  }, [authToken]);
  const navigate = useNavigate();
  const location = useLocation();
  const query = useQuery();

  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const isSmDown = useMediaQuery(theme.breakpoints.down("sm"));
  const topOffset = useMemo(
    () => (isMdUp ? TOPBAR_HEIGHT_SM : TOPBAR_HEIGHT_XS),
    [isMdUp]
  );

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const school = appUser?.school || "Your School";
  const guardianId = appUser?.guardian_id;

  // Avatar (state so it updates after upload)
  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  // Sidebar (mobile)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Sidebar width (desktop) - updated by GuardianSidebar collapse
  const [sidebarWidth, setSidebarWidth] = useState(260);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("guardian_sidebar_collapsed") === "1";
    } catch {
      return false;
    }
  });

  // Keep sidebar width stable and predictable (and save preference)
  useEffect(() => {
    const w = sidebarCollapsed ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH_EXPANDED;
    setSidebarWidth(w);
    try {
      localStorage.setItem("guardian_sidebar_collapsed", sidebarCollapsed ? "1" : "0");
    } catch {}
  }, [sidebarCollapsed]);

  const handleToggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((v) => !v);
  }, []);

  // View
  const initialView = useMemo(() => {
    const v = String(query.get("view") || "overview").toLowerCase();
    if (["overview", "timetable", "myclass", "messages"].includes(v)) return v;
    return "overview";
  }, [query]);
  const [currentView, setCurrentView] = useState(initialView);

  // Keep state in sync with URL query changes (back/forward, direct links)
  useEffect(() => {
    setCurrentView(initialView);
  }, [initialView]);

  const setView = useCallback(
    (view) => {
      const v = String(view || "overview").toLowerCase();
      const qp = new URLSearchParams(location.search || "");
      qp.set("view", v);
      // Keep student_id/section_id in URL so page is reloadable
      navigate(`/guardian/dashboard?${qp.toString()}`, { replace: false });
      setCurrentView(v);
      setMobileSidebarOpen(false);
    },
    [location.search, navigate]
  );


  // Data
  const [loading, setLoading] = useState(true);
  const [guardian, setGuardian] = useState(null);

  const guardianName = useMemo(() => {
    return guardian?.full_name || appUser?.full_name || "Guardian";
  }, [guardian, appUser]);
  const [children, setChildren] = useState([]);
  const [unreadMessages, setUnreadMessages] = useState(0);

  // Calendar + timetable
  const [calendarCursor, setCalendarCursor] = useState(() => new Date());
  const [calendarData, setCalendarData] = useState({ month: "", days: {} });
  const [calendarLoading, setCalendarLoading] = useState(false);

  // Calendar item dialog (click event/task to view details)
  const [openCalendarItemDialog, setOpenCalendarItemDialog] = useState(false);
  const [selectedCalendarItem, setSelectedCalendarItem] = useState(null);

  const closeCalendarItemDialog = useCallback(() => {
    setOpenCalendarItemDialog(false);
    setSelectedCalendarItem(null);
  }, []);

  const [timetableItems, setTimetableItems] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState(() => {
    const sid =
      query.get("student_id") ||
      localStorage.getItem("guardian_selected_student_id") ||
      "";
    return sid;
  });

  // ✅ Sync selected student_id with URL query (reloadable / back-forward)
  useEffect(() => {
    const sid = query.get("student_id") || "";
    if (sid && sid !== selectedStudentId) {
      setSelectedStudentId(sid);
      try {
        localStorage.setItem("guardian_selected_student_id", sid);
      } catch {}
    }
  }, [query, selectedStudentId]);
  const [timetableLoading, setTimetableLoading] = useState(false);

  // ---------- Class Workspace data (guardian routes) ----------
  // (Defined early so hooks below can safely reference it without ESLint no-use-before-define.)
  const effectiveStudentId = useMemo(() => {
    return selectedStudentId || children?.[0]?.student_id || "";
  }, [selectedStudentId, children]);


  // Block times (same logic as StudentProfile + schooladmin)
  const [blockTimes] = useState(() => {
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

  // Default selected child (first) and keep selection if still valid
  useEffect(() => {
    const first = children?.[0]?.student_id || "";
    if (!first) {
      setSelectedStudentId("");
      return;
    }
    const exists = children?.some((c) => c.student_id === selectedStudentId);
    if (!selectedStudentId || !exists) setSelectedStudentId(first);
  }, [children, selectedStudentId]);

  const [selectedClassSectionId, setSelectedClassSectionId] = useState(() => {
      const qSection = query.get("section_id") || query.get("sectionId") || "";
      if (qSection) return qSection;
  
      const sid =
        query.get("student_id") ||
        localStorage.getItem("guardian_selected_student_id") ||
        "";
      if (sid) {
        try {
          const k = `guardian_selected_section_id_${sid}`;
          const saved = localStorage.getItem(k);
          if (saved) return saved;
        } catch {}
      }
      return "";
    });


  
  // ---------- URL -> state sync (restore class workspace on refresh) ----------
  useEffect(() => {
    if (currentView !== "myclass") return;

    const sid = effectiveStudentId || selectedStudentId || "";
    const desired = getStoredSectionForStudent({
      search: location.search,
      studentId: sid,
    });
    if (!desired) return;

    if (desired !== selectedClassSectionId)
      setSelectedClassSectionId(String(desired));

    // If URL is missing section_id, patch it so reloads are stable
    try {
      const qp = new URLSearchParams(location.search || "");
      if (!qp.get("section_id") && !qp.get("sectionId")) {
        qp.set("view", "myclass");
        qp.set("section_id", String(desired));
        if (sid) qp.set("student_id", sid);
        navigate(`/guardian/dashboard?${qp.toString()}`, { replace: true });
      }
    } catch {}
  }, [
    currentView,
    location.search,
    effectiveStudentId,
    selectedStudentId,
    selectedClassSectionId,
    navigate,
  ]);


  // ---------- Open selected child's profile ----------
  const openSelectedChildProfile = useCallback(
    (sidOverride) => {
      const sid =
        sidOverride || selectedStudentId || children?.[0]?.student_id || "";
      if (!sid) {
        console.warn(
          "[GuardianDashboard] openSelectedChildProfile: missing student_id"
        );
        return;
      }

      // Persist selection for sidebar/profile fallbacks
      try {
        localStorage.setItem("guardian_selected_student_id", sid);
      } catch {
        /* ignore */
      }

      const qp = new URLSearchParams(location.search || "");
      qp.set("student_id", sid);

      // If we're coming from a class workspace flow, ensure section_id is preserved.
      // This makes the Profile -> Back behavior land on the *exact* last class visited.
      const secFromUrl = qp.get("section_id") || qp.get("sectionId") || "";
      const sec =
        secFromUrl ||
        String(selectedClassSectionId || "").trim() ||
        String(localStorage.getItem(`guardian_selected_section_id_${sid}`) || "").trim();

      if (sec) {
        qp.set("section_id", sec);
        qp.set("view", "myclass");
      }

      const returnTo = `${location.pathname}${location.search || ""}`;

      // Navigate to the guardian read-only student profile page (preserve returnTo in state)
      navigate(`/guardian/students/${sid}/profile?${qp.toString()}`, {
        state: { returnTo },
      });
    },
    [
      children,
      selectedStudentId,
      selectedClassSectionId,
      navigate,
      location.pathname,
      location.search,
    ]
  );
  // ---------- Keep selected student synced to URL + localStorage ----------
  useEffect(() => {
    if (!selectedStudentId) {
      try {
        localStorage.removeItem("guardian_selected_student_id");
      } catch (e) {}
      const next = new URLSearchParams(location.search);
      if (next.has("student_id")) {
        next.delete("student_id");
        navigate(`${location.pathname}?${next.toString()}`, { replace: true });
      }
      return;
    }

    try {
      localStorage.setItem("guardian_selected_student_id", selectedStudentId);
    } catch (e) {
      console.warn("Failed to persist guardian_selected_student_id", e);
    }

    const next = new URLSearchParams(location.search);
    // Preserve view + any other params; just enforce student_id
    next.set("student_id", selectedStudentId);

    // Avoid unnecessary re-renders / history spam
    if (next.toString() !== String(location.search || "").replace(/^\?/, "")) {
      navigate(`${location.pathname}?${next.toString()}`, { replace: true });
    }
  }, [selectedStudentId, location.pathname, location.search, navigate]);

  // ---------- Logout ----------
  const handleLogout = async () => {
    const clientId = process.env.REACT_APP_COGNITO_CLIENT_ID;
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain =
      `https://${process.env.REACT_APP_COGNITO_DOMAIN}`;

    try {
      localStorage.removeItem("app_user");
      if (auth && typeof auth.removeUser === "function") {
        await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
      } else {
        try {
          const prefix = "oidc.user:";
          Object.keys(sessionStorage).forEach((key) => {
            if (key.startsWith(prefix)) sessionStorage.removeItem(key);
          });
          Object.keys(localStorage).forEach((key) => {
            if (key.startsWith(prefix)) localStorage.removeItem(key);
          });
        } catch (e) {
          console.warn("Failed to clear OIDC storage", e);
        }
      }
    } catch (err) {
      console.error("Error during local logout:", err);
    } finally {
      window.location.href = `${cognitoDomain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(
        logoutUri
      )}`;
    }
  };

  // ---------- Avatar upload ----------
  const handleAvatarClick = () => {
    if (fileInputRef.current && !uploadingAvatar) fileInputRef.current.click();
  };

  const handleAvatarSelected = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      if (!file.type.startsWith("image/")) {
        alert("Please select an image file (JPG, PNG, or WEBP).");
        event.target.value = "";
        return;
      }

      if (file.size > 2 * 1024 * 1024) {
        alert("Please select an image smaller than 2MB.");
        event.target.value = "";
        return;
      }

      if (!auth?.user?.id_token) {
        alert("You are not authenticated.");
        event.target.value = "";
        return;
      }

      setUploadingAvatar(true);

      const formData = new FormData();
      formData.append("avatar", file);

      const res = await fetch(`${API_BASE}/auth/me/avatar`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${auth.user.id_token}`,
        },
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) throw new Error(data.error || "Failed to upload avatar");

      if (data.avatar_url) {
        setAvatarUrl(data.avatar_url);
        const updatedUser = { ...(appUser || {}), avatar_url: data.avatar_url };
        localStorage.setItem("app_user", JSON.stringify(updatedUser));
      }
    } catch (err) {
      console.error("Avatar upload failed:", err);
      alert(err.message || "Failed to upload avatar");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  };

  // ---------- Fetch dashboard ----------
  useEffect(() => {
    if (!guardianId) {
      setLoading(false);
      return;
    }

    async function loadData() {
      try {
        const base = process.env.REACT_APP_API_URL || API_BASE;
        const res = await fetch(
          `${base}/guardian/dashboard?guardian_id=${guardianId}`,
          {
            method: "GET",
            headers: { ...authHeaders },
            credentials: "include",
          }
        );
        const data = await res.json();
        if (res.ok) {
          setGuardian(data.guardian);
          setChildren(data.children || []);
        }
      } catch (err) {
        console.error("Guardian dashboard error:", err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [guardianId, authHeaders]);

  // ---------- Fetch calendar (always for overview) ----------
  useEffect(() => {
    if (!guardianId) return;

    const y = calendarCursor.getFullYear();
    const m = calendarCursor.getMonth() + 1;
    const pad2 = (n) => String(n).padStart(2, "0");
    const monthStr = `${y}-${pad2(m)}`;

    async function loadCalendar() {
      setCalendarLoading(true);
      try {
        const base = process.env.REACT_APP_API_URL || API_BASE;
        const url = `${base}/guardian/calendar?guardian_id=${guardianId}&month=${monthStr}`;
        const res = await fetch(url, {
          method: "GET",
          headers: { ...authHeaders },
          credentials: "include",
        });
        const data = await res.json();
        if (res.ok) setCalendarData(data || { month: monthStr, days: {} });
      } catch (err) {
        console.error("[GuardianDashboard] calendar fetch error:", err);
      } finally {
        setCalendarLoading(false);
      }
    }

    loadCalendar();
  }, [guardianId, calendarCursor, authHeaders]);

  // ---------- Fetch timetable (only when needed) ----------
  useEffect(() => {
    if (!guardianId) return;
    if (currentView !== "timetable") return;

    const studentId = selectedStudentId || children?.[0]?.student_id;
    if (!studentId) {
      setTimetableItems([]);
      return;
    }

    async function loadTimetable() {
      setTimetableLoading(true);
      try {
        const base = process.env.REACT_APP_API_URL || API_BASE;
        const url = `${base}/guardian/timetable?guardian_id=${guardianId}&student_id=${studentId}`;
        const res = await fetch(url, {
          method: "GET",
          headers: { ...authHeaders },
          credentials: "include",
        });
        const data = await res.json();
        if (res.ok)
          setTimetableItems(Array.isArray(data?.items) ? data.items : []);
        else setTimetableItems([]);
      } catch (err) {
        console.error("[GuardianDashboard] timetable fetch error:", err);
        setTimetableItems([]);
      } finally {
        setTimetableLoading(false);
      }
    }

    loadTimetable();
  }, [guardianId, currentView, children, selectedStudentId, authHeaders]);

  
  const firstChild = useMemo(() => {
    const selected = children?.find((c) => c.student_id === selectedStudentId);
    return (
      selected ||
      children?.[0] || {
        full_name: "No child assigned",
        class_name: "—",
        teacher_name: "—",
        teachers: [],
        subjects: [],
        attendance: { present: 0, absent: 0, late: 0 },
      }
    );
  }, [children, selectedStudentId]);

  // ---------- Classes (Student Class Workspace replica; guardian routes only) ----------
  const guardianClasses = useMemo(() => {
    const child =
      (children || []).find((c) => c.student_id === selectedStudentId) ||
      (children || [])[0] ||
      null;

    const raw =
      child?.classes ||
      child?.sections ||
      child?.enrollments ||
      child?.my_classes ||
      child?.myclass ||
      [];

    const arr = Array.isArray(raw) ? raw : [];
    const norm = arr
      .map((it) => {
        const section_id =
          it?.section_id ||
          it?.sectionId ||
          it?.section?.section_id ||
          it?.section?.sectionId ||
          it?.id ||
          it?.section?.id ||
          null;

        const subject_name =
          it?.subject_name ||
          it?.subject ||
          it?.class_name ||
          it?.name ||
          it?.title ||
          it?.section_name ||
          it?.section?.name ||
          it?.section?.title ||
          "";

        const section_code =
          it?.section_code ||
          it?.code ||
          it?.section?.code ||
          it?.sectionCode ||
          "";

        const teacher_name =
          it?.teacher_name ||
          it?.teacher ||
          it?.teacher_full_name ||
          it?.teacherName ||
          it?.section?.teacher_name ||
          "";

        const year_level =
          it?.year_level || it?.year || it?.grade_level || it?.grade || "";

        return section_id
          ? {
              section_id,
              subject_name,
              section_code,
              teacher_name,
              year_level,
              _raw: it,
            }
          : null;
      })
      .filter(Boolean);

    // de-dupe by section_id
    const seen = new Set();
    const unique = [];
    for (const c of norm) {
      if (seen.has(c.section_id)) continue;
      seen.add(c.section_id);
      unique.push(c);
    }
    return unique;
  }, [children, selectedStudentId]);
  // ✅ Keep selected class in sync with URL (and persist per-student)
  useEffect(() => {
    const qSection = query.get("section_id") || query.get("sectionId") || "";
    if (qSection && qSection !== selectedClassSectionId) {
      setSelectedClassSectionId(qSection);
    }
    // Persist current selection per-student for better UX
    const sid = effectiveStudentId || selectedStudentId || "";
    if (sid && selectedClassSectionId) {
      try {
        localStorage.setItem(`guardian_selected_section_id_${sid}`, selectedClassSectionId);
      } catch {}
    }
  }, [query, selectedClassSectionId, effectiveStudentId, selectedStudentId]);


  // ✅ Persist an explicit "last class workspace URL" per-student.
  // This is used as a safe fallback when a user refreshes on Profile and `location.state` is lost.
  useEffect(() => {
    const sid = effectiveStudentId || selectedStudentId || "";
    if (!sid || !selectedClassSectionId) return;
    try {
      const qp = new URLSearchParams();
      qp.set("view", "myclass");
      qp.set("student_id", sid);
      qp.set("section_id", selectedClassSectionId);
      localStorage.setItem(
        `guardian_last_class_url_${sid}`,
        `/guardian/dashboard?${qp.toString()}`
      );
    } catch {
      /* ignore */
    }
  }, [effectiveStudentId, selectedStudentId, selectedClassSectionId]);


  const selectedClassObj = useMemo(() => {
    const found = guardianClasses.find(
      (c) => c.section_id === selectedClassSectionId
    );
    if (!found) return null;
    return {
      section_id: found.section_id,
      subject_name: found.subject_name,
      section_code: found.section_code,
      teacher_name: found.teacher_name,
      year_level: found.year_level,
    };
  }, [guardianClasses, selectedClassSectionId]);

  // ✅ When guardian selects a class, keep URL reloadable and trigger workspace reload
  const handleSelectClassSection = useCallback(
    (sectionId) => {
      const section = String(sectionId || "").trim();
      if (!section) return;

      setSelectedClassSectionId(section);

      // Persist per-student
      const sid = effectiveStudentId || selectedStudentId || "";
      if (sid) {
        try {
          localStorage.setItem(`guardian_selected_section_id_${sid}`, section);
          try {
            localStorage.setItem(
              `guardian_last_workspace_${sid}`,
              JSON.stringify({ view: "myclass", section_id: section })
            );
          } catch {}
        } catch {}
      }

      // Keep URL reloadable (view=myclass&student_id=...&section_id=...)
      try {
        const qp = new URLSearchParams(location.search || "");
        qp.set("view", "myclass");
        qp.set("section_id", section);
        const sid2 =
          effectiveStudentId ||
          selectedStudentId ||
          qp.get("student_id") ||
          children?.[0]?.student_id ||
          "";
        if (sid2) {
          qp.set("student_id", sid2);
          try {
            localStorage.setItem("guardian_selected_student_id", sid2);
          } catch {}
        }
        navigate(`/guardian/dashboard?${qp.toString()}`, { replace: false });
      } catch (e) {
        console.warn(
          "[GuardianDashboard] handleSelectClassSection URL update failed:",
          e
        );
      }
    },
    [effectiveStudentId, selectedStudentId, children, location.search, navigate]
  );


/* =========================================================
   ✅ Guardian: open Messages from shared StudentClassWorkspace
   ---------------------------------------------------------
   StudentClassWorkspace was originally built for the STUDENT
   portal and some builds hard-navigate to /student/messages.
   When we reuse it inside GuardianDashboard, that route is
   blocked by role guards → "Access Denied".

   We pass this handler into common prop names that different
   StudentClassWorkspace versions may call, so the message
   icon beside teacher email opens the Guardian inbox instead.
   ========================================================= */
const openMessagesFromWorkspace = useCallback(
  (...args) => {
    // Supports signatures:
    //   (sectionId)
    //   (event, sectionId)
    //   ({ sectionId, section_id, section }, ...)
    let sectionId = "";
    let evt = null;

    if (args.length >= 1 && args[0] && typeof args[0] === "object") {
      // event?
      if (typeof args[0].preventDefault === "function") {
        evt = args[0];
        sectionId = String(args[1] || "").trim();
      } else {
        // payload object
        const o = args[0] || {};
        sectionId = String(o.sectionId || o.section_id || o.section || o.sectionID || "").trim();
      }
    } else {
      sectionId = String(args[0] || "").trim();
    }

    if (evt) {
      try {
        evt.preventDefault();
        evt.stopPropagation();
      } catch {}
    }

    const section = sectionId || String(selectedClassSectionId || "").trim();
    if (!section) return;

    const sid = String(effectiveStudentId || selectedStudentId || "").trim();

    try {
      const qp = new URLSearchParams(location.search || "");
      qp.set("view", "messages");
      qp.set("section_id", section);
      if (sid) qp.set("student_id", sid);

      // Keep any other context params (like student selection) intact
      navigate(`/guardian/dashboard?${qp.toString()}`, { replace: false });
    } catch (e) {
      console.warn("[GuardianDashboard] openMessagesFromWorkspace failed:", e);
      // Safe fallback
      const sidQ = sid ? `&student_id=${encodeURIComponent(sid)}` : "";
      navigate(`/guardian/dashboard?view=messages&section_id=${encodeURIComponent(section)}${sidQ}`, {
        replace: false,
      });
    }
  },
  [effectiveStudentId, selectedStudentId, selectedClassSectionId, location.search, navigate]
);



const DEBUG_UNITPLAN =
  typeof window !== "undefined" &&
  (window.localStorage.getItem("DEBUG_UNITPLAN") === "1" ||
    // allow query param ?debugUnitPlan=1
    (() => {
      try {
        const qp = new URLSearchParams(window.location.search || "");
        return qp.get("debugUnitPlan") === "1";
      } catch {
        return false;
      }
    })());

const [cwLoading, setCwLoading] = useState(false);
const [cwError, setCwError] = useState("");
const [cwUnits, setCwUnits] = useState([]);
const [cwTasks, setCwTasks] = useState([]);
const [cwResources, setCwResources] = useState([]);
const [cwUnitPlan, setCwUnitPlan] = useState(null);
const [cwUnitPlanPdf, setCwUnitPlanPdf] = useState(null);

  
// ✅ Workspace units for the shared StudentClassWorkspace:
// Guardian consolidated workspace may return unit plan exports under `unit_plan` while `units` can be empty.
// We already merge PDF exports onto cwUnits in normalization, but we also fallback to cwUnitPlan if units are empty
// so the UI never shows "No units available" when PDFs exist.
// ✅ Unit plan units can come back in different shapes depending on endpoint/version.
// We normalize it once so both the shared StudentClassWorkspace and the PDF viewer can rely on it.
const unitPlanUnits = useMemo(() => {
  if (!cwUnitPlan) return [];
  if (Array.isArray(cwUnitPlan)) return cwUnitPlan;

  // common backend shapes: { units: [...] } or { unit_plan: [...] }
  const maybe =
    cwUnitPlan?.units ||
    cwUnitPlan?.unit_plan ||
    cwUnitPlan?.unitPlan ||
    cwUnitPlan?.data?.units ||
    cwUnitPlan?.data?.unit_plan ||
    null;

  return Array.isArray(maybe) ? maybe : [];
}, [cwUnitPlan]);

// ✅ Workspace units for the shared StudentClassWorkspace:
// Guardian consolidated workspace may return unit plan exports under `unit_plan` while `units` can be empty.
// We already merge PDF exports onto cwUnits in normalization, but we also fallback to unitPlanUnits if units are empty
// so the UI never shows "No units available" when PDFs exist.

// ✅ Some StudentClassWorkspace builds expect `unitPlan` to be an object wrapper (e.g. unitPlan.units or unitPlan.data.units).
// To be compatible with both array- and object-based shapes, we provide a stable wrapper that contains the units array in
// multiple common locations.
const unitPlanForWorkspace = useMemo(() => {
  const arr = Array.isArray(unitPlanUnits) ? unitPlanUnits : [];
  return {
    units: arr,
    unit_plan: arr,
    data: { units: arr, unit_plan: arr },
  };
}, [unitPlanUnits]);

const workspaceUnits = useMemo(() => {
  const unitsArr = Array.isArray(cwUnits) ? cwUnits : [];
  if (unitsArr.length) return unitsArr;

  const planArr = Array.isArray(unitPlanUnits) ? unitPlanUnits : [];
  if (!planArr.length) return [];

  return planArr.map((u) => {
    const pdfVal =
      u?.pdf ||
      u?.unitPlanPdf ||
      u?.unit_plan_pdf ||
      u?.pdf_url ||
      u?.proxy_url ||
      u?.url ||
      null;

    return {
      ...(u || {}),
      unit_id: u?.unit_id ?? u?.unitId ?? u?.id,
      title: u?.title || u?.name || u?.unit_title || "Unit Plan",

      // Normalize PDF export fields for downstream components (StudentClassWorkspace expects object-ish shapes in some builds)
      pdf: pdfVal,
      unitPlanPdf: pdfVal,
      unit_plan_pdf: pdfVal,
      pdf_url: pdfVal,
      proxy_url:
        typeof pdfVal === "string"
          ? pdfVal
          : pdfVal?.proxy_url || pdfVal?.url || null,
      url: typeof pdfVal === "string" ? pdfVal : pdfVal?.url || null,
    };
  });
}, [cwUnits, unitPlanUnits]);


// ✅ If the workspace provides per-unit PDFs but cwUnitPlanPdf is empty, pick the first one.
// This prevents the UI from claiming "no PDF export" when exports exist but the top-level payload shape varies.
// ✅ ALSO: If the workspace didn't include any PDF metadata but we do have a unit_id,
// build the proxy URL in the same shape the backend supports (?stream=1) so the UI can open it.
useEffect(() => {
  if (cwUnitPlanPdf) return;

  const unitsArr = Array.isArray(workspaceUnits) ? workspaceUnits : [];
  const firstWithPdf = unitsArr.find(
    (u) =>
      u?.pdf ||
      u?.unitPlanPdf ||
      u?.unit_plan_pdf ||
      u?.pdf_url ||
      u?.proxy_url ||
      u?.url
  );

  if (firstWithPdf) {
    const pdfVal =
      firstWithPdf.pdf ||
      firstWithPdf.unitPlanPdf ||
      firstWithPdf.unit_plan_pdf ||
      firstWithPdf.pdf_url ||
      firstWithPdf.proxy_url ||
      firstWithPdf.url ||
      null;

    if (pdfVal) {
      setCwUnitPlanPdf(pdfVal);
      return;
    }
  }

  // Fallback: construct proxy URL from first unit_id
  const firstWithId = unitsArr.find((u) => u?.unit_id);
  const sid = effectiveStudentId || selectedStudentId || "";

  if (firstWithId?.unit_id && sid) {
    setCwUnitPlanPdf({
      proxy_url: `/guardian/units/${firstWithId.unit_id}/unit-plan/pdf?student_id=${encodeURIComponent(
        sid
      )}&stream=1`,
    });
  }
}, [cwUnitPlanPdf, workspaceUnits, effectiveStudentId, selectedStudentId]);



// Unit Plan PDF viewer
const [unitPlanPdfOpen, setUnitPlanPdfOpen] = useState(false);
const [unitPlanPdfBlobUrl, setUnitPlanPdfBlobUrl] = useState("");
const [unitPlanPdfLoading, setUnitPlanPdfLoading] = useState(false);
const [unitPlanPdfError, setUnitPlanPdfError] = useState("");

// IMPORTANT: Guardian backend returns `proxy_url` as a *relative* path (e.g. "/guardian/units/:id/unit-plan/pdf?...").
// If we feed that directly to an iframe from the React dev server, it will hit :3000 and 404.
// So we normalize to an absolute API URL when needed.
const unitPlanPdfUrl = useMemo(() => {
  const raw = getUnitPlanPdfUrl(cwUnitPlanPdf);
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw; // signed S3 URL
  if (raw.startsWith("/")) return `${API_BASE}${raw}`; // proxy URL (server)
  return `${API_BASE}/${raw}`; // defensive
}, [cwUnitPlanPdf]);

// ✅ Some versions of StudentClassWorkspace expect an "object-ish" PDF descriptor (e.g. { proxy_url, url }).
// If we pass a plain string, the UI may incorrectly show "no PDF export was found" even when the PDF loads fine.
const unitPlanPdfForWorkspace = useMemo(() => {
  const blob = unitPlanPdfBlobUrl || "";
  const abs = unitPlanPdfUrl || "";
  const best = blob || abs || "";

  // If nothing resolved, fall back to whatever the workspace provided.
  if (!best) return cwUnitPlanPdf ?? null;

  const base =
    cwUnitPlanPdf && typeof cwUnitPlanPdf === "object" && !Array.isArray(cwUnitPlanPdf)
      ? { ...(cwUnitPlanPdf || {}) }
      : {};

  const url =
    base.proxy_url ||
    base.url ||
    base.signed_url ||
    base.pdf_url ||
    base.pdf ||
    best;

  return {
    ...base,
    url,
    proxy_url: base.proxy_url || url,
    _resolved_url: best,
    _is_blob: String(best).startsWith("blob:"),
  };
}, [cwUnitPlanPdf, unitPlanPdfBlobUrl, unitPlanPdfUrl]);

// Cleanup blob URLs to avoid memory leaks
useEffect(() => {
  return () => {
    try {
      if (unitPlanPdfBlobUrl) URL.revokeObjectURL(unitPlanPdfBlobUrl);
    } catch {}
  };
}, [unitPlanPdfBlobUrl]);

const fetchUnitPlanPdfBlobUrl = useCallback(async () => {
  const url = unitPlanPdfUrl || "";
  if (!url) return "";

  // If it's already a blob URL or a signed URL, we can use it directly.
  if (String(url).startsWith("blob:")) return url;

  // If it is a direct signed URL (http/https) and does NOT require auth header, we can use it.
  // But if it is our API proxy URL, it typically requires Authorization header,
  // so we fetch it as a blob and open/render locally.
  try {
    setUnitPlanPdfError("");
    setUnitPlanPdfLoading(true);

    const res = await fetch(url, {
      method: "GET",
      headers: { ...authHeaders },
      credentials: "include",
    });

    // If backend returns JSON payload instead of bytes, try to resolve url/proxy_url
    const ct = String(res.headers.get("content-type") || "").toLowerCase();

    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      throw new Error(
        `PDF fetch failed (${res.status}) ${bodyText ? `- ${bodyText.slice(0, 180)}` : ""}`.trim()
      );
    }

    if (ct.includes("application/json")) {
      const j = await res.json().catch(() => null);
      const next =
        (j && (j.proxy_url || j.url || j.pdf_url || j.signed_url || j.pdf)) || "";
      if (!next) {
        throw new Error("PDF endpoint returned JSON but no url/proxy_url was found.");
      }
      const normalized =
        /^https?:\/\//i.test(next) ? next : next.startsWith("/") ? `${API_BASE}${next}` : `${API_BASE}/${next}`;
      // recurse once
      const res2 = await fetch(normalized, {
        method: "GET",
        headers: { ...authHeaders },
        credentials: "include",
      });
      if (!res2.ok) {
        const bodyText2 = await res2.text().catch(() => "");
        throw new Error(
          `PDF fetch failed (${res2.status}) ${bodyText2 ? `- ${bodyText2.slice(0, 180)}` : ""}`.trim()
        );
      }
      const blob2 = await res2.blob();
      const objUrl2 = URL.createObjectURL(blob2);
      setUnitPlanPdfBlobUrl((prev) => {
        try {
          if (prev && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
        } catch {}
        return objUrl2;
      });
      return objUrl2;
    }

    // If HTML came back, it usually means auth header was not applied server-side or route redirected.
    // Still try to render bytes as PDF if possible.
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);

    setUnitPlanPdfBlobUrl((prev) => {
      try {
        if (prev && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
      } catch {}
      return objUrl;
    });

    return objUrl;
  } catch (e) {
    console.error("[GuardianDashboard] Unit plan PDF fetch error:", e);
    setUnitPlanPdfError(e?.message || "Failed to load unit plan PDF.");
    return "";
  } finally {
    setUnitPlanPdfLoading(false);
  }
}, [unitPlanPdfUrl, authHeaders]);

const handleOpenUnitPlanPdf = useCallback(
  async ({ newTab = false } = {}) => {
    // Always open dialog so user sees feedback; newTab is optional
    setUnitPlanPdfOpen(true);

    // ✅ IMPORTANT: Popup blockers will block window.open if it happens AFTER an await.
    // So if we want a new tab, we MUST open a placeholder tab synchronously on click,
    // then navigate it once the PDF blob URL is ready.
    let popup = null;
    if (newTab) {
      try {
        popup = window.open("about:blank", "_blank", "noopener,noreferrer");
      } catch {
        popup = null;
      }
    }

    const blobUrl = await fetchUnitPlanPdfBlobUrl();

    if (!blobUrl) {
      try {
        if (popup && !popup.closed) popup.close();
      } catch {}
      return;
    }

    if (newTab) {
      try {
        if (popup && !popup.closed) {
          popup.location.href = blobUrl;
          popup.focus?.();
          return;
        }
      } catch (e) {
        console.warn("[GuardianDashboard] popup navigate failed:", e);
      }

      // Fallback if popup was blocked or closed
      try {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.click();
      } catch (e) {
        console.warn("[GuardianDashboard] fallback open failed:", e);
      }
    }
  },
  [fetchUnitPlanPdfBlobUrl]
);






  // ✅ Split tasks into upcoming vs past for StudentClassWorkspace parity
  const { cwUpcomingTasks, cwPastTasks } = useMemo(() => {
    const now = new Date();
    const upcoming = [];
    const past = [];

    for (const t of Array.isArray(cwTasks) ? cwTasks : []) {
      const dueRaw = t?.due_at ?? t?.dueAt ?? t?.due ?? null;
      const due = dueRaw ? new Date(dueRaw) : null;

      // If no due date, treat as upcoming (so it doesn't disappear)
      if (!due || Number.isNaN(due.getTime())) {
        upcoming.push(t);
        continue;
      }

      if (due.getTime() < now.getTime()) past.push(t);
      else upcoming.push(t);
    }

    // Sort upcoming: soonest first; past: most recent first
    const toTime = (x) => {
      const d = x?.due_at ?? x?.dueAt ?? x?.due ?? null;
      const dt = d ? new Date(d) : null;
      const ms = dt && !Number.isNaN(dt.getTime()) ? dt.getTime() : null;
      return ms;
    };

    upcoming.sort((a, b) => {
      const ta = toTime(a);
      const tb = toTime(b);
      if (ta == null && tb == null) return 0;
      if (ta == null) return 1;
      if (tb == null) return -1;
      return ta - tb;
    });

    past.sort((a, b) => {
      const ta = toTime(a);
      const tb = toTime(b);
      if (ta == null && tb == null) return 0;
      if (ta == null) return 1;
      if (tb == null) return -1;
      return tb - ta;
    });

    return { cwUpcomingTasks: upcoming, cwPastTasks: past };
  }, [cwTasks]);


  // ✅ Prevent 'loads then disappears' by caching + aborting stale requests
  const cwAbortRef = useRef(null);
  const cwReqRef = useRef(0);
  const cwCacheRef = useRef(new Map());


const fetchGuardianClassWorkspace = useCallback(
  async (sectionId, { silent = false } = {}) => {
    if (!sectionId || !effectiveStudentId) return;

    const cacheKey = `${effectiveStudentId}::${sectionId}`;

    // ✅ If we have cached data, show it immediately (no UI flicker)
  const cached = cwCacheRef.current.get(cacheKey);

if (cached && !silent) {
  const cachedTasks = Array.isArray(cached.tasks)
    ? cached.tasks
    : [
        ...(Array.isArray(cached.upcomingTasks) ? cached.upcomingTasks : []),
        ...(Array.isArray(cached.pastTasks) ? cached.pastTasks : []),
      ];

  setCwTasks(cachedTasks);
  setCwUnits(Array.isArray(cached.units) ? cached.units : []);
  setCwResources(Array.isArray(cached.resources) ? cached.resources : []);
  setCwUnitPlan(cached.unitPlan ?? null);
  setCwUnitPlanPdf(cached.unitPlanPdf ?? null);
}


    // ✅ Cancel any in-flight request (prevents out-of-order overwrites)
    try {
      if (cwAbortRef.current) cwAbortRef.current.abort();
    } catch {}
    const controller = new AbortController();
    cwAbortRef.current = controller;

    const reqId = ++cwReqRef.current;

    if (!silent) setCwLoading(true);
    if (!silent) setCwError("");

    try {
      // Prefer consolidated endpoint (fastest + most stable)
      let payload = null;
      try {
        const res = await fetch(
          `${API_BASE}/guardian/classes/${sectionId}/workspace?student_id=${effectiveStudentId}`,
          { headers: { ...authHeaders }, signal: controller.signal }
        );
        if (res.ok) {
        payload = await res.json();

        // ✅ Also fetch the unit-plan list (includes PDF export metadata).
        // The workspace endpoint may not include units in some cases, but the unit-plan endpoint does.
        try {
          const upUrl = `${API_BASE}/guardian/classes/${sectionId}/unit-plan?student_id=${encodeURIComponent(
            effectiveStudentId
          )}`;
          const upRes = await fetch(upUrl, { headers: { ...authHeaders }, signal: controller.signal });
          if (upRes.ok) {
            const upJson = await upRes.json();
            // attach for downstream normalization
            payload = { ...(payload || {}), _unitPlanList: upJson };
          }
        } catch {}
      }
      } catch {}

      // Fallbacks (older routes)
      if (!payload) {
        const [summaryRes, upcomingRes, pastRes, unitsRes, resourcesRes, unitPlanRes] =
          await Promise.all([
            fetch(
              `${API_BASE}/guardian/classes/${sectionId}/overview?student_id=${effectiveStudentId}`,
              { headers: { ...authHeaders }, signal: controller.signal }
            ),
            fetch(
              `${API_BASE}/guardian/classes/${sectionId}/tasks/upcoming?student_id=${effectiveStudentId}`,
              { headers: { ...authHeaders }, signal: controller.signal }
            ),
            fetch(
              `${API_BASE}/guardian/classes/${sectionId}/tasks/past?student_id=${effectiveStudentId}`,
              { headers: { ...authHeaders }, signal: controller.signal }
            ),
            fetch(
              `${API_BASE}/guardian/classes/${sectionId}/units?student_id=${effectiveStudentId}`,
              { headers: { ...authHeaders }, signal: controller.signal }
            ),
            fetch(
              `${API_BASE}/guardian/classes/${sectionId}/resources?student_id=${effectiveStudentId}`,
              { headers: { ...authHeaders }, signal: controller.signal }
            ),
            fetch(
              `${API_BASE}/guardian/classes/${sectionId}/unit-plan?student_id=${effectiveStudentId}`,
              { headers: { ...authHeaders }, signal: controller.signal }
            ),
          ]);

        const safeJson = async (r) => {
          try {
            if (!r?.ok) return null;
            return await r.json();
          } catch {
            return null;
          }
        };

        payload = {
          summary: await safeJson(summaryRes),
          upcomingTasks: await safeJson(upcomingRes),
          pastTasks: await safeJson(pastRes),
          units: await safeJson(unitsRes),
          resources: await safeJson(resourcesRes),
          unitPlanPdf: await safeJson(unitPlanRes),
        };
      }


      if (DEBUG_UNITPLAN) {
        try {
          console.log("[GuardianDashboard][UnitPlan] workspace payload", {
            sectionId,
            studentId: effectiveStudentId,
            hasWorkspaceRoute: !!payload?.section,
            unitPlanPdf: payload?.unitPlanPdf,
            unitPlan: payload?.unitPlan,
            units: payload?.units,
          });
        } catch {}
      }

      // ✅ If a newer request has started, ignore this response
      if (reqId !== cwReqRef.current) return;

      const normalized = (() => {
        // ✅ guardian.js "workspace" returns { tasks: [...] } (NOT split).
        // Older/fallback routes may return upcoming/past separately.
        const directTasks =
          (Array.isArray(payload?.tasks) && payload.tasks) ||
          (Array.isArray(payload?.tasks?.items) && payload.tasks.items) ||
          (Array.isArray(payload?.tasks?.tasks) && payload.tasks.tasks) ||
          (Array.isArray(payload?.tasks?.rows) && payload.tasks.rows) ||
          null;

        const upcomingFromApi =
          payload?.upcomingTasks?.items ||
          payload?.upcomingTasks ||
          payload?.tasks?.upcoming ||
          [];
        const pastFromApi =
          payload?.pastTasks?.items ||
          payload?.pastTasks ||
          payload?.tasks?.past ||
          [];

        const tasksCombined = directTasks
          ? [...directTasks]
          : [
              ...(Array.isArray(upcomingFromApi) ? upcomingFromApi : []),
              ...(Array.isArray(pastFromApi) ? pastFromApi : []),
            ];

        // De-dupe by task_id/id if present
        const seen = new Set();
        const tasks = [];
        for (const t of tasksCombined) {
          const id = t?.task_id ?? t?.taskId ?? t?.id;
          if (id == null) {
            tasks.push(t);
            continue;
          }
          const key = String(id);
          if (seen.has(key)) continue;
          seen.add(key);
          tasks.push(t);
        }

        // Also keep split lists in cache for older code paths
        const splitUpcoming = [];
        const splitPast = [];
        if (directTasks) {
          const now = Date.now();
          for (const t of tasks) {
            const d = t?.due_at ?? t?.dueAt ?? t?.due ?? null;
            const dt = d ? new Date(d) : null;
            const ms = dt && !Number.isNaN(dt.getTime()) ? dt.getTime() : null;
            if (ms != null && ms < now) splitPast.push(t);
            else splitUpcoming.push(t);
          }
        } else {
          // When API already split tasks, preserve the split
          splitUpcoming.push(...(Array.isArray(upcomingFromApi) ? upcomingFromApi : []));
          splitPast.push(...(Array.isArray(pastFromApi) ? pastFromApi : []));
        }

        return {
          tasks,
          upcomingTasks: splitUpcoming,
          pastTasks: splitPast,
          units: (() => {
            // ✅ In guardian workspace, PDF exports are returned under `unit_plan` (array),
            // while `units` may be a plain units list (no pdf). Merge them so UI behaves like Student.
            const apiUnitsRaw =
              payload?.units?.items ||
              payload?.units ||
              payload?.unitPlan?.units ||
              payload?._unitPlanList?.units ||
              [];

            const planUnitsRaw = (() => {
              const p = payload?.unit_plan || payload?.unitPlan || payload?._unitPlanList || payload?.plan || null;
              if (Array.isArray(p)) return p;
              if (p && typeof p === "object" && Array.isArray(p.units)) return p.units;
              return [];
            })();

            const apiUnits = Array.isArray(apiUnitsRaw) ? apiUnitsRaw : [];
            const planUnits = Array.isArray(planUnitsRaw) ? planUnitsRaw : [];

            // Map unit_id -> plan unit (with pdf)
            const planById = new Map();
            for (const u of planUnits) {
              const id = u?.unit_id ?? u?.unitId ?? u?.id ?? null;
              if (id == null) continue;
              planById.set(String(id), u);
            }

            // Merge: keep api unit fields, but attach pdf from plan when available
            if (apiUnits.length > 0) {
              return apiUnits.map((u) => {
                const id = u?.unit_id ?? u?.unitId ?? u?.id ?? null;
                const planU = id != null ? planById.get(String(id)) : null;
                const pdf = planU?.pdf || planU?.unitPlanPdf || planU?.unit_plan_pdf || null;
                return pdf ? { ...u, pdf } : u;
              });
            }

            // If api didn't return units, fall back to plan units (still gives pdf + title)
            return planUnits;
          })(),
          resources:
            payload?.resources?.items ||
            payload?.resources ||
            payload?.sharedResources ||
            [],
          unitPlan: (() => {
            const plan = payload?.unitPlan || payload?.unit_plan || payload?.plan || null;
            if (Array.isArray(plan)) return plan;
            if (plan && typeof plan === "object") {
              if (Array.isArray(plan.units)) return plan.units;
              if (Array.isArray(plan.items)) return plan.items;
            }
            return null;
          })(),
          unitPlanPdf: (() => {
            // Backend consolidated workspace returns: unit_plan: [{..., pdf: { url, proxy_url }}]
            const direct =
              payload?.unitPlanPdf?.pdf ||
              payload?.unitPlanPdf ||
              payload?.unitPlan?.pdf ||
              null;

            if (direct) return direct;

            // Try the consolidated workspace shape (unit_plan array)
            const plan = payload?.unit_plan || payload?.unitPlan || payload?.plan || null;

            // If it's an array, prefer the newest unit with a pdf export
            if (Array.isArray(plan)) {
              for (const u of plan) {
                const pdf = u?.pdf || u?.unitPlanPdf || u?.unit_plan_pdf || null;
                if (pdf) return pdf;
              }
            }

            // If it's an object, it may contain `units` or `pdf`
            if (plan && typeof plan === "object") {
              if (plan.latest_pdf) return plan.latest_pdf;
              if (plan.pdf) return plan.pdf;
              const units = Array.isArray(plan.units) ? plan.units : [];
              for (const u of units) {
                const pdf = u?.pdf || u?.unitPlanPdf || null;
                if (pdf) return pdf;
              }
            }

            return null;
          })(),

        };
      })();


      if (DEBUG_UNITPLAN) {
        try {
          console.log("[GuardianDashboard][UnitPlan] normalized", {
            unitPlanPdf: normalized?.unitPlanPdf,
            unitPlanPdfUrl: (() => {
              try {
                const raw = getUnitPlanPdfUrl(normalized?.unitPlanPdf);
                if (!raw) return "";
                return /^https?:\/\//i.test(raw)
                  ? raw
                  : raw.startsWith("/")
                  ? `${API_BASE}${raw}`
                  : `${API_BASE}/${raw}`;
              } catch {
                return "";
              }
            })(),
            unitPlan: normalized?.unitPlan,
            unitsWithPdf: Array.isArray(normalized?.units)
              ? normalized.units.filter((u) => u?.pdf).length
              : 0,
          });
        } catch {}
      }

      setCwTasks(Array.isArray(normalized.tasks) ? normalized.tasks : []);
      setCwUnits(Array.isArray(normalized.units) ? normalized.units : []);
      setCwResources(Array.isArray(normalized.resources) ? normalized.resources : []);
      setCwUnitPlan(normalized.unitPlan ?? null);
      setCwUnitPlanPdf(normalized.unitPlanPdf ?? null);

      cwCacheRef.current.set(cacheKey, normalized);
    } catch (e) {
      // Ignore abort errors
      if (e?.name === "AbortError") return;

      if (reqId !== cwReqRef.current) return;

      // ✅ Keep previous data on screen; only surface the error
      setCwError(e?.message || "Failed to load workspace.");
    } finally {
      if (reqId === cwReqRef.current && !silent) setCwLoading(false);
    }
  },
  [effectiveStudentId, authHeaders, DEBUG_UNITPLAN]
);

useEffect(() => {
  if (currentView !== "myclass") return;
  if (!selectedClassSectionId) return;
  if (!effectiveStudentId) return;

  fetchGuardianClassWorkspace(selectedClassSectionId);
}, [currentView, selectedClassSectionId, effectiveStudentId, fetchGuardianClassWorkspace]);

// Reset selection when switching to Classes view or when student changes
useEffect(() => {
  if (currentView !== "myclass") return;

  if (guardianClasses.length === 0) {
    if (selectedClassSectionId) setSelectedClassSectionId("");
    return;
  }

  // Prefer URL / stored last selection over defaulting to the first class
  const sid = effectiveStudentId || selectedStudentId || "";
  const stored = getStoredSectionForStudent({ search: location.search, studentId: sid });
  const desired = String(selectedClassSectionId || stored || "").trim();

  if (!desired) {
    handleSelectClassSection(guardianClasses[0].section_id);
    return;
  }

  const stillExists = guardianClasses.some((c) => c.section_id === desired);
  if (!stillExists) {
    handleSelectClassSection(guardianClasses[0].section_id);
    return;
  }

  if (desired !== selectedClassSectionId) setSelectedClassSectionId(desired);
}, [
  currentView,
  guardianClasses,
  selectedClassSectionId,
  effectiveStudentId,
  selectedStudentId,
  location.search,
  handleSelectClassSection,
]);


  // Layout sizing
  const DESKTOP_SIDENAV_INSET = 12;
  const DESKTOP_SIDENAV_GAP = 12;
  const contentLeftPad = useMemo(
    () =>
      isMdUp
        ? `${sidebarWidth + DESKTOP_SIDENAV_INSET + DESKTOP_SIDENAV_GAP}px`
        : "0px",
    [isMdUp, sidebarWidth]
  );


// Preload the unit plan PDF as a blob URL when available (proxy endpoints need Authorization header).
// This allows the shared StudentClassWorkspace to open/render the PDF without hitting auth-protected URLs in a new tab.
useEffect(() => {
  if (!unitPlanPdfUrl) return;
  // Fire-and-forget; UI buttons will still work even if preload fails.
  fetchUnitPlanPdfBlobUrl();
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [unitPlanPdfUrl]);

  // ---------- Calendar helpers ----------
  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();
  const monthLabel = calendarCursor.toLocaleString("default", {
    month: "long",
  });

  const calendarDays = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    const days = [];
    const startOffset = firstDay.getDay();

    for (let i = 0; i < startOffset; i++) days.push(null);
    for (let d = 1; d <= lastDay.getDate(); d++) days.push(d);

    return days;
  }, [year, month]);

  const pad2 = (n) => String(n).padStart(2, "0");
  const formatKey = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;

  // ---------- Render helpers ----------
  const Card = ({ title, subtitle, right, children: cardChildren }) => (
    <Paper
      elevation={0}
      sx={{
        p: { xs: 2, sm: 2.5 },
        borderRadius: 3,
        backgroundColor: "#ffffff",
        border: "1px solid rgba(226,232,240,0.9)",
        overflow: "hidden",
      }}
    >
      {title ? (
        <Box
          sx={{
            mb: subtitle ? 0.75 : 1.25,
            display: "flex",
            alignItems: subtitle ? "flex-start" : "center",
            justifyContent: "space-between",
            gap: 1.5,
          }}
        >
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography
              variant="h6"
              sx={{ fontWeight: 800, fontSize: { xs: 16, sm: 18 } }}
            >
              {title}
            </Typography>
            {subtitle ? (
              <Typography sx={{ color: "text.secondary", fontSize: 13, mt: 0.25 }}>
                {subtitle}
              </Typography>
            ) : null}
          </Box>
          {right ? <Box sx={{ flexShrink: 0 }}>{right}</Box> : null}
        </Box>
      ) : null}
      {cardChildren}
    </Paper>
  );

  const handleCalendarItemClick = useCallback(
    (item, meta = {}) => {
      const kind = meta?.__kind || item?.__kind;

      // ✅ If it's a TASK, go straight to the task read page (same behavior as Student)
      if (kind === "TASK") {
        const taskId = extractTaskId(item);
        const studentId = extractStudentId(item);

        if (DEBUG_GUARDIAN_DASH) {
          // eslint-disable-next-line no-console
          console.log("[GuardianDashboard] TASK click -> navigate", {
            taskId,
            studentId,
            item,
            meta,
          });
        }

        if (taskId && studentId) {
          navigate(`/guardian/tasks/${taskId}?student_id=${studentId}`);
          return;
        }
        // Fall through to dialog if missing ids
      }

      if (DEBUG_GUARDIAN_DASH) {
        // eslint-disable-next-line no-console
        console.log("[GuardianDashboard] calendar item click", {
          kind,
          item,
          meta,
        });
      }

      setSelectedCalendarItem({ ...item, ...meta });
      setOpenCalendarItemDialog(true);
    },
    [navigate]
  );

  const renderCalendar = () => {
    const cellMinHeight = { xs: 78, sm: 90, md: 96 };

    return (
      <Card title="Overview" subtitle="Calendar and key items for this month">
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            mb: 1.5,
          }}
        >
          <Button
            variant="outlined"
            size="small"
            onClick={() =>
              setCalendarCursor(
                (d) => new Date(d.getFullYear(), d.getMonth() - 1, 1)
              )
            }
            sx={{ borderRadius: 999, px: 1.75, textTransform: "none" }}
          >
            Prev
          </Button>

          <Typography
            sx={{
              fontWeight: 800,
              textAlign: "center",
              fontSize: { xs: 14.5, sm: 16 },
            }}
          >
            {monthLabel} {year}
          </Typography>

          <Button
            variant="outlined"
            size="small"
            onClick={() =>
              setCalendarCursor(
                (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)
              )
            }
            sx={{ borderRadius: 999, px: 1.75, textTransform: "none" }}
          >
            Next
          </Button>
        </Box>

        {calendarLoading ? (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              py: 1,
            }}
          >
            <CircularProgress size={22} />
          </Box>
        ) : null}


        {/* Unit Plan PDF (single instance; not inside day cells) */}
        <Dialog
          open={unitPlanPdfOpen}
          onClose={() => setUnitPlanPdfOpen(false)}
          fullWidth
          maxWidth="lg"
        >
          <Box sx={{ display: "flex", alignItems: "center", px: 2, py: 1.25 }}>
            <Typography sx={{ fontWeight: 900, flex: 1 }}>Unit Plan (PDF)</Typography>
            {unitPlanPdfUrl ? (
              <Button
                variant="text"
                size="small"
                onClick={() => handleOpenUnitPlanPdf({ newTab: true })}
                sx={{ textTransform: "none", fontWeight: 800 }}
              >
                Open in new tab
              </Button>
            ) : null}
            <Button
              variant="outlined"
              size="small"
              onClick={() => setUnitPlanPdfOpen(false)}
              sx={{ ml: 1, borderRadius: 999, textTransform: "none", fontWeight: 800 }}
            >
              Close
            </Button>
          </Box>
          <Box
            sx={{
              height: "78vh",
              borderTop: "1px solid rgba(226,232,240,0.9)",
              position: "relative",
            }}
          >
            {unitPlanPdfUrl ? (
              <Box sx={{ width: "100%", height: "100%", position: "relative" }}>
                {(unitPlanPdfLoading || unitPlanPdfError) && (
                  <Box
                    sx={{
                      position: "absolute",
                      top: 10,
                      left: 10,
                      right: 10,
                      zIndex: 2,
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      px: 1.25,
                      py: 0.75,
                      borderRadius: 2,
                      border: "1px solid rgba(226,232,240,0.9)",
                      background: "rgba(255,255,255,0.92)",
                      backdropFilter: "blur(6px)",
                    }}
                  >
                    {unitPlanPdfLoading ? (
                      <>
                        <CircularProgress size={18} />
                        <Typography sx={{ fontSize: 13, fontWeight: 800 }}>
                          Loading PDF…
                        </Typography>
                      </>
                    ) : (
                      <Typography sx={{ fontSize: 13, fontWeight: 800, color: "error.main" }}>
                        {unitPlanPdfError}
                      </Typography>
                    )}
                  </Box>
                )}

                <iframe
                  title="unit-plan-pdf"
                  src={unitPlanPdfBlobUrl || unitPlanPdfUrl}
                  style={{ width: "100%", height: "100%", border: 0 }}
                />
              </Box>
            ) : (
              <Box sx={{ p: 2 }}>
                <Typography sx={{ color: "text.secondary", fontSize: 13 }}>
                  No unit plan PDF available for this class.
                </Typography>
              </Box>
            )}
          </Box>
        </Dialog>
        <Box
          sx={{
            border: "1px solid rgba(226,232,240,0.95)",
            borderRadius: 2,
            overflow: "hidden",
            display: "grid",
            gridTemplateColumns: "repeat(7, 1fr)",
            userSelect: "none",
          }}
        >
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <Box
              key={d}
              sx={{
                textAlign: "center",
                py: 1,
                fontWeight: 800,
                background: "#f8fafc",
                borderRight: "1px solid rgba(226,232,240,0.95)",
                borderBottom: "1px solid rgba(226,232,240,0.95)",
                fontSize: 12,
              }}
            >
              {d}
            </Box>
          ))}

          {calendarDays.map((day, i) => {
            const dateKey = day ? formatKey(year, month, day) : "";
            const bucket = dateKey ? calendarData?.days?.[dateKey] : null;
            const dayEvents = bucket?.events || [];
            const dayTasks = bucket?.tasks || [];
            const count = dayEvents.length + dayTasks.length;

            return (
              <Box
                key={i}
                sx={{
                  p: 1,
                  minHeight: cellMinHeight,
                  background: day ? "#fff" : "#f8fafc",
                  borderRight: "1px solid rgba(226,232,240,0.95)",
                  borderBottom: "1px solid rgba(226,232,240,0.95)",
                  overflow: "hidden",
                }}
              >
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "baseline",
                    justifyContent: "space-between",
                    gap: 1,
                  }}
                >
                  <Typography sx={{ fontSize: 12, fontWeight: 900 }}>
                    {day || ""}
                  </Typography>
                  {!!day && count > 0 ? (
                    <Typography
                      sx={{
                        fontSize: 11,
                        color: "text.secondary",
                        fontWeight: 700,
                      }}
                    >
                      {count}
                    </Typography>
                  ) : null}
                </Box>

                {/* School events */}
                {dayEvents.slice(0, 2).map((ev, idx) => (
                  <Box
                    onClick={() =>
                      handleCalendarItemClick(ev, {
                        __kind: "EVENT",
                        __dateKey: dateKey,
                      })
                    }
                    role="button"
                    tabIndex={0}
                    key={`e-${idx}`}
                    title={ev?.title || "School event"}
                    sx={{
                      mt: 0.5,
                      cursor: "pointer",
                      "&:hover": { filter: "brightness(0.98)" },
                      px: 1,
                      py: 0.35,
                      borderRadius: 999,
                      background: "#dbeafe",
                      color: "#1e3a8a",
                      fontSize: 11,
                      fontWeight: 700,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {ev?.title || "School event"}
                  </Box>
                ))}

                {/* Child tasks */}
                {dayTasks.slice(0, 2).map((t, idx) => (
                  <Box
                    onClick={() =>
                      handleCalendarItemClick(t, {
                        __kind: "TASK",
                        __dateKey: dateKey,
                      })
                    }
                    role="button"
                    tabIndex={0}
                    key={`t-${idx}`}
                    title={t?.title || "Task"}
                    sx={{
                      mt: 0.5,
                      cursor: "pointer",
                      "&:hover": { filter: "brightness(0.98)" },
                      px: 1,
                      py: 0.35,
                      borderRadius: 999,
                      background: "#dcfce7",
                      color: "#14532d",
                      fontSize: 11,
                      fontWeight: 700,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {t?.title || "Task"}
                  </Box>
                ))}

                {count > 4 ? (
                  <Typography
                    sx={{
                      mt: 0.5,
                      fontSize: 11.5,
                      color: "text.secondary",
                      fontWeight: 700,
                    }}
                  >
                    + more
                  </Typography>
                ) : null}
              </Box>
            );
          })}
        </Box>
      </Card>
    );
  };

  const renderTimetable = () => {
    const currentChild =
      children?.find((c) => c.student_id === selectedStudentId) || null;

    // Normalize timetable items so this page matches the StudentProfile timetable grid.
    const normalizedItems = (
      Array.isArray(timetableItems) ? timetableItems : []
    )
      .map((it) => {
        const day = normalizeDayValue(it);
        const block = inferBlockNumber(it);
        return {
          ...it,
          day_of_week: day,
          block_number: block,
          section_code:
            it.section_code || it.section || it.sectionName || it.section_name,
          year_level: it.year_level || it.year || it.grade_level || it.grade,
        };
      })
      .filter((it) => it.day_of_week && it.block_number);

    return (
      <Card
        title="Timetable"
        subtitle="Weekly schedule for the selected child"
        right={
          <FormControl size="small" sx={{ minWidth: 220 }}>
            <InputLabel id="guardian-tt-student">Student</InputLabel>
            <Select
              labelId="guardian-tt-student"
              value={selectedStudentId || ""}
              label="Student"
              onChange={(e) => {
                const sid = e.target.value;
                setSelectedStudentId(sid);
                try {
                  localStorage.setItem("guardian_selected_student_id", sid);
                } catch {}
                const qp = new URLSearchParams(location.search || "");
                qp.set("student_id", sid);
                if (!qp.get("view")) qp.set("view", "timetable");
                navigate(`/guardian/dashboard?${qp.toString()}`, {
                  replace: false,
                });
              }}
            >
              {children.map((c) => (
                <MenuItem key={c.student_id} value={c.student_id}>
                  {c.full_name ||
                    `${c.first_name || ""} ${c.last_name || ""}`.trim() ||
                    c.student_id}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        }
      >
        {timetableLoading ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 2 }}>
            <CircularProgress size={22} />
          </Box>
        ) : !currentChild ? (
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            No child selected.
          </Typography>
        ) : (
          <Box>
            {isSmDown ? (
              <TimetableMobile
                items={normalizedItems}
                blockTimes={blockTimes}
                onSelectItem={(it) => {
                  const sectionId = extractSectionIdFromTimetableItem(it);
                  if (!sectionId) return;
                  handleSelectClassSection(sectionId);
                }}
              />
            ) : (
              <TimetableGrid
                  items={normalizedItems}
                  blockTimes={blockTimes}
                  onSelectItem={(it) => {
                    const sectionId = extractSectionIdFromTimetableItem(it);
                    if (!sectionId) return;
                    handleSelectClassSection(sectionId);
                  }}
                />
            )}
          </Box>
        )}
      </Card>
    );
  };

  const renderMyClass = () => (
    <Card
      title="Class Workspace"
      subtitle="Select a class from the left sidebar (Classes) to view the workspace."
    >
      {/* ✅ We no longer show the classes list inside the workspace.
          Navigation between classes is handled by the GuardianSidebar submenu. */}

      {!selectedClassSectionId || !selectedClassObj ? (
        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 2,
            border: "1px solid rgba(226,232,240,0.95)",
            background: "#ffffff",
          }}
        >
          <Typography sx={{ fontWeight: 900, mb: 0.75 }}>
            No class selected
          </Typography>
          <Typography sx={{ color: "text.secondary", fontSize: 13 }}>
            Use the left sidebar → <b>Classes</b> → pick a class to open its
            workspace.
          </Typography>
        </Paper>
      ) : (
        <Box sx={{ minWidth: 0 }}>
          <StudentClassWorkspace
            key={`${effectiveStudentId || ""}-${selectedClassSectionId || ""}`}
            sectionId={selectedClassSectionId}
            classObj={selectedClassObj}
            tasks={cwTasks}
            upcomingTasks={cwUpcomingTasks}
            pastTasks={cwPastTasks}
            units={workspaceUnits}
            unitPlan={unitPlanForWorkspace}
            unitPlanPdf={unitPlanPdfForWorkspace}
            resources={cwResources}
            loading={cwLoading}
            error={cwError}
            onOpenMessages={openMessagesFromWorkspace}
            onOpenMessage={openMessagesFromWorkspace}
            onMessageTeacher={openMessagesFromWorkspace}
            onOpenTeacherMessage={openMessagesFromWorkspace}
            onComposeMessage={openMessagesFromWorkspace}
            onBack={null}
            onRefresh={() => fetchGuardianClassWorkspace(selectedClassSectionId)}
            onOpenTask={(task) => {
              // ✅ Some components pass the whole task object, not the id
              const sid = effectiveStudentId || selectedStudentId || "";
              const tid = extractTaskId(task);
              if (!tid || !sid) return;
              navigate(`/guardian/tasks/${tid}?student_id=${sid}`);
            }}
          />
        </Box>
      )}
    </Card>
  );


  const renderRightPanel = () => {
    const currentChild =
      (children || []).find((c) => c.student_id === selectedStudentId) ||
      firstChild ||
      null;

    const p = Number(currentChild?.attendance?.present ?? 0) || 0;
    const a = Number(currentChild?.attendance?.absent ?? 0) || 0;
    const e = Number(currentChild?.attendance?.excused ?? 0) || 0;
    const l = Number(currentChild?.attendance?.late ?? 0) || 0;

    const pieData = [
      { name: "Present", value: p },
      { name: "Absent", value: a },
      { name: "Excused", value: e },
      { name: "Late", value: l },
    ].filter((d) => Number(d.value) > 0);

    const totalPie = pieData.reduce((sum, d) => sum + (Number(d.value) || 0), 0);

    return (
      <Stack spacing={3}>
        <Card title="Selected Child" subtitle="Quick snapshot">
          <Stack spacing={1.25}>
            <FormControl size="small" sx={{ minWidth: 240, maxWidth: 420 }}>
              <InputLabel id="guardian-child-select">Child</InputLabel>
              <Select
                labelId="guardian-child-select"
                value={selectedStudentId || ""}
                label="Child"
                onChange={(e) => {
                  const sid = e.target.value;
                  setSelectedStudentId(sid);
                  try {
                    localStorage.setItem("guardian_selected_student_id", sid);
                  } catch {}
                  const qp = new URLSearchParams(location.search || "");
                  qp.set("student_id", sid);
                  navigate(`/guardian/dashboard?${qp.toString()}`, { replace: false });
                }}
              >
                {(children || []).map((c) => (
                  <MenuItem key={c.student_id} value={c.student_id}>
                    {c.full_name ||
                      `${c.first_name || ""} ${c.last_name || ""}`.trim() ||
                      c.student_id}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <Box
              sx={{
                p: 1.5,
                borderRadius: 2,
                border: "1px solid rgba(226,232,240,0.95)",
                bgcolor: "#fff",
              }}
            >
            </Box>
          </Stack>
        </Card>

        <Card title="Attendance Summary" subtitle="For the selected child">
          <Stack spacing={1.25}>
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              <Chip label={`Present: ${p}`} color="success" variant="outlined" />
              <Chip label={`Absent: ${a}`} color="error" variant="outlined" />
              <Chip label={`Late: ${l}`} color="info" variant="outlined" />
            </Box>

            <Box
              sx={{
                mt: 1,
                height: 220,
                minHeight: 220,
                width: "100%",
                borderRadius: 2,
                border: "1px solid rgba(226,232,240,0.95)",
                background: "#fff",
              }}
            >
              {pieData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={2}
                      label={false}
                    >
                      {pieData.map((entry) => (
                        <Cell
                          key={`cell-${entry.name}`}
                          fill={ATTENDANCE_COLORS[entry.name] || "#8884d8"}
                        />
                      ))}
                    </Pie>
                    <RechartsTooltip
                      formatter={(value, name) => [
                        `${value ?? 0} (${totalPie ? Math.round((value / totalPie) * 100) : 0}%)`,
                        name,
                      ]}
                    />
                    <Legend verticalAlign="bottom" height={24} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <Box
                  sx={{
                    height: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "text.secondary",
                    fontSize: 13,
                    px: 2,
                    textAlign: "center",
                  }}
                >
                  No attendance records yet.
                </Box>
              )}
            </Box>


            <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>
              Tip: Click <b>Profile</b> to see detailed attendance history and reports.
            </Typography>
          </Stack>
        </Card>
      </Stack>
    );
  };

  const renderMessages = () => {
    return (
      <Box sx={{ width: "100%", height: "100%" }}>
        <GuardianMessagesView
          authHeaders={authHeaders}
          classes={guardianClasses} // already normalized in your dashboard
          onUnreadCountChange={(n) => setUnreadMessages(Number(n) || 0)}
          withChrome={false}
          backPath="/guardian/dashboard"
        />
      </Box>
    );
  };

// ---------- Loading ----------
  if (loading) {
    return (
      <Box
        sx={{
          height: "100vh",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box
      sx={{
        minHeight: "100vh",
        background: "linear-gradient(180deg,#f6f7fb 0%,#eef1f7 100%)",
      }}
    >
      {/* Top bar (fixed) */}
      <GuardianTopBar
        brandName="SkoolHarbor"
        school={school}
        fullName={guardianName}
        roleLabel="Guardian"
        upcomingCount={0}
        unreadMessages={unreadMessages}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarClick={handleAvatarClick}
        onAvatarSelected={handleAvatarSelected}
        onLogout={handleLogout}
        homePath="/guardian/dashboard?view=overview"
        messagesPath="/guardian/dashboard?view=messages"
        onHomeClick={() => setView("overview")}
        onMessagesClick={() => setView("messages")}
        onToggleSidebar={() => setMobileSidebarOpen((v) => !v)}
      />

      {/* Sidebar */}
      <GuardianDashboardSidebar
        activeView={currentView}
        onViewChange={setView}
        classes={guardianClasses}
        selectedSectionId={selectedClassSectionId}
        onSelectSection={handleSelectClassSection}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        topOffset={topOffset}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={handleToggleSidebarCollapsed}
        onWidthChange={(w) => setSidebarWidth(w)}
        onProfileClick={openSelectedChildProfile}
        unreadMessages={unreadMessages}
      />
{/* Main */}
      <Box
        component="main"
        sx={{
          pt: `${topOffset + 16}px`,
          pb: 4,
          px: { xs: 1.25, sm: 2.5, md: 3.5 },
          ml: { xs: 0, md: contentLeftPad },
          transition: theme.transitions.create(["margin-left"], {
            duration: theme.transitions.duration.shorter,
          }),
        }}
      >
        <Box sx={{ maxWidth: 1200, mx: "auto" }}>
          {/* Page header */}
          {currentView !== "messages" ? (
            <Box sx={{ mb: 2.25 }}>
              <Typography
                sx={{ fontWeight: 950, fontSize: { xs: 22, sm: 26 } }}
              >
               Parent/Guardian Dashboard
              </Typography>
              <Typography
                sx={{ color: "text.secondary", fontSize: 13.5, mt: 0.5 }}
              >
                Use the side menu to switch between Overview, Timetable, and My
                Class.
              </Typography>
            </Box>
          ) : null}

          {/* Quick switch */} 
          <Paper
            elevation={0}
            sx={{
              mb: 2.5,
              p: 1,
              borderRadius: 3,
              border: "1px solid rgba(15, 23, 42, 0.08)",
              background: "rgba(255,255,255,0.8)",
              backdropFilter: "blur(8px)",
              display: "flex",
              alignItems: "center",
              gap: 1,
              position: "sticky",
              top: { xs: 64, md: 72 },
              zIndex: 2,
            }}
          >
            <Tabs
              value={currentView}
              onChange={(_, v) => setView(v)}
              variant="scrollable"
              scrollButtons="auto"
              sx={{
                minHeight: 42,
                "& .MuiTab-root": {
                  minHeight: 42,
                  textTransform: "none",
                  borderRadius: 999,
                  px: 2,
                },
                "& .MuiTabs-indicator": { height: 0 },
              }}
            >
              <Tab value="overview" label="Overview" />
              <Tab value="timetable" label="Timetable" />
              <Tab value="myclass" label="Classes" />
              <Tab
                value="messages"
                label={
                  <Badge
                    color="primary"
                    badgeContent={unreadMessages || 0}
                    overlap="circular"
                    max={99}
                    sx={{ "& .MuiBadge-badge": { fontSize: 11, height: 18, minWidth: 18 } }}
                  >
                    <span>Messages</span>
                  </Badge>
                }
              />
            </Tabs>

            <Box sx={{ flex: 1 }} />

            <Button
              variant="outlined"
              size="small"
              onClick={() => openSelectedChildProfile()}
              sx={{ borderRadius: 999, textTransform: "none", px: 2 }}
            >
              Profile
            </Button>

            {currentView === "myclass" && selectedClassSectionId ? (
              <Button
                variant="contained"
                size="small"
                onClick={() => fetchGuardianClassWorkspace(selectedClassSectionId, { silent: false })}
                sx={{ borderRadius: 999, textTransform: "none", px: 2 }}
              >
                Refresh
              </Button>
            ) : null}
          </Paper>

          {/* Views */}
          {currentView === "messages" ? (
            renderMessages()
          ) : currentView === "timetable" ? (
            <Box>{renderTimetable()}</Box>
          ) : currentView === "myclass" ? (
            renderMyClass()
          ) : (
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" },
                gap: 3,
              }}
            >
              {renderCalendar()}
              {renderRightPanel()}
            </Box>
          )}

          {/* Footer */}
          <Box
            sx={{
              mt: 5,
              py: 2,
              textAlign: "center",
              color: "rgba(100, 116, 139, 0.9)",
              fontSize: 13,
            }}
          >
            © 2025 South Pacific Software Solutions Nigeria Limited.
          </Box>
        </Box>
      </Box>

      {/* Calendar item details dialog */}
      <Dialog
        open={openCalendarItemDialog}
        onClose={closeCalendarItemDialog}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            pr: 1,
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography
              sx={{ fontWeight: 900, fontSize: 16 }}
              noWrap
              title={selectedCalendarItem?.title || ""}
            >
              {selectedCalendarItem?.title ||
                selectedCalendarItem?.name ||
                "Details"}
            </Typography>
            <Typography
              sx={{ color: "text.secondary", fontSize: 12.5, mt: 0.25 }}
            >
              {(selectedCalendarItem?.__kind || "").toString().toUpperCase() ||
                "ITEM"}{" "}
              •{" "}
              {fmtDateTime(
                selectedCalendarItem?.start_time ||
                  selectedCalendarItem?.start ||
                  selectedCalendarItem?.date ||
                  selectedCalendarItem?.__dateKey
              )}
            </Typography>
          </Box>

          <IconButton
            onClick={closeCalendarItemDialog}
            size="small"
            aria-label="Close"
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <Divider />

        <DialogContent sx={{ pt: 2 }}>
          <Stack spacing={1.25}>
            <Box>
              <Typography
                sx={{ fontSize: 12, color: "text.secondary", fontWeight: 800 }}
              >
                Description
              </Typography>
              <Typography sx={{ mt: 0.5, whiteSpace: "pre-wrap" }}>
                {pickDescription(selectedCalendarItem) ||
                  "No description provided."}
              </Typography>
            </Box>

            {selectedCalendarItem?.location ||
            selectedCalendarItem?.venue ||
            selectedCalendarItem?.room ? (
              <Box>
                <Typography
                  sx={{
                    fontSize: 12,
                    color: "text.secondary",
                    fontWeight: 800,
                  }}
                >
                  Location
                </Typography>
                <Typography sx={{ mt: 0.5 }}>
                  {selectedCalendarItem?.location ||
                    selectedCalendarItem?.venue ||
                    selectedCalendarItem?.room}
                </Typography>
              </Box>
            ) : null}
          </Stack>
        </DialogContent>

        <DialogActions sx={{ px: 3, pb: 2, gap: 1 }}>
          {selectedCalendarItem?.__kind === "TASK" &&
          selectedCalendarItem?.task_id ? (
            <Button
              variant="outlined"
              sx={{ borderRadius: 999, textTransform: "none" }}
              onClick={() => {
                const sid =
                  selectedCalendarItem?.student_id ||
                  selectedStudentId ||
                  children?.[0]?.student_id ||
                  "";
                navigate(
                  `/guardian/tasks/${selectedCalendarItem.task_id}?student_id=${sid}`
                );
                closeCalendarItemDialog();
              }}
            >
              Open task
            </Button>
          ) : null}

          <Button
            onClick={closeCalendarItemDialog}
            variant="contained"
            sx={{ borderRadius: 999, textTransform: "none" }}
          >
            Close
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
