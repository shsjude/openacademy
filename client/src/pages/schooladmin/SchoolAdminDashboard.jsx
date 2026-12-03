import { clearDemoSession } from "../../utils/demo";
// src/pages/schooladmin/SchoolAdminDashboard.jsx
import React from "react";
import {
  Toolbar,
  Box,
  Typography,
  Grid,
  Card,
  CardContent,
  Button,
  Chip,
  Stack,
  CircularProgress,
  IconButton,
  Divider,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  MenuItem,
  Paper,
  Tooltip,
  ToggleButton,
  ToggleButtonGroup,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import AddIcon from "@mui/icons-material/Add";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import DeleteIcon from "@mui/icons-material/Delete";
import CloseIcon from "@mui/icons-material/Close";
import EditIcon from "@mui/icons-material/Edit";
import SaveIcon from "@mui/icons-material/Save";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import TodayIcon from "@mui/icons-material/Today";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import ViewWeekIcon from "@mui/icons-material/ViewWeek";

import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "react-oidc-context";

import SchoolAdminSidebar from "../../components/SchoolAdminSidebar";
import SchoolAdminTopBar from "../../components/SchoolAdminTopBar";

const API_BASE = "";

/**
 * Canonical (ABSOLUTE) paths for sidebar navigation.
 * IMPORTANT: set these to match your actual router paths.
 * The "dashboard/dashboard/dashboard..." bug happens when something navigates to "dashboard"
 * as a RELATIVE path inside a nested route.
 */
const SCHOOL_ADMIN_ROUTES = {
  dashboard: "/schooladmin/dashboard",
  // you mentioned the bad URL starts like: /schooladmin/accounts/dashboard/dashboard/...
  // so your accounts base route appears to be: /schooladmin/accounts/dashboard
  accounts: "/schooladmin/accounts/dashboard",
  classes: "/schooladmin/sections",
};

function canonicalizeSchoolAdminPath(pathname) {
  if (!pathname) return pathname;

  // collapse repeated segment runs: /dashboard/dashboard/... -> /dashboard
  let out = pathname.replace(/(\/dashboard)+/g, "/dashboard");

  // if any other repeated segments ever occur, these keep things safe
  out = out.replace(/(\/accounts)+/g, "/accounts");
  out = out.replace(/(\/sections)+/g, "/sections");

  return out;
}

function toDateKey(value) {
  const d = typeof value === "string" ? new Date(value) : new Date(value);
  if (isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function startOfWeek(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay()); // Sunday
  return d;
}

function endOfWeek(date) {
  const s = startOfWeek(date);
  const e = new Date(s);
  e.setDate(e.getDate() + 6);
  e.setHours(23, 59, 59, 999);
  return e;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function clampText(str, max = 18) {
  if (!str) return "";
  const s = String(str);
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1))}…`;
}

const pad2 = (n) => String(n).padStart(2, "0");

function toLocalInputValue(value) {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : new Date(value);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`;
}


function CalendarOverview({ authHeaders, fullName, school }) {
  const theme = useTheme();
  const isSmUp = useMediaQuery(theme.breakpoints.up("sm"));

  const [loading, setLoading] = React.useState(false);
  const [events, setEvents] = React.useState([]);

  // ✅ Default: past week + current week + next 2 weeks
  const [viewMode, setViewMode] = React.useState("4weeks"); // 4weeks | month | week
  const [anchorDate, setAnchorDate] = React.useState(() => new Date());

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [dialogMode, setDialogMode] = React.useState("create"); // create | view | edit
  const [dialogDate, setDialogDate] = React.useState(null);
  const [selectedEvent, setSelectedEvent] = React.useState(null);

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [startAt, setStartAt] = React.useState("");
  const [endAt, setEndAt] = React.useState("");
  const [audienceType, setAudienceType] = React.useState("ALL_SCHOOL");
  const [yearLevels, setYearLevels] = React.useState([]);
  const [availableYearLevels, setAvailableYearLevels] = React.useState([]);
  const [saving, setSaving] = React.useState(false);
  const startOfDay = (d) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };

  const nowMinLocal = React.useMemo(() => {
    // minute precision for datetime-local min
    const n = new Date();
    n.setSeconds(0, 0);
    return toLocalInputValue(n);
  }, []);

  const getMonthRange = React.useCallback((monthDate) => {
    const m = new Date(monthDate);
    const start = new Date(m.getFullYear(), m.getMonth(), 1, 0, 0, 0, 0);
    const end = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59, 999);
    return { start, end };
  }, []);

  const get4WeeksRange = React.useCallback(() => {
    // start at immediate past week
    const start = startOfWeek(addDays(anchorDate, -7));
    const end = endOfWeek(addDays(start, 7 * 3)); // 4 weeks total
    return { start, end };
  }, [anchorDate]);

  const getRange = React.useCallback(() => {
    if (viewMode === "week") return { start: startOfWeek(anchorDate), end: endOfWeek(anchorDate) };
    if (viewMode === "4weeks") return get4WeeksRange();

    const monthFirst = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    return getMonthRange(monthFirst);
  }, [anchorDate, get4WeeksRange, getMonthRange, viewMode]);

  const fetchEvents = React.useCallback(async () => {
    if (!authHeaders) return;
    try {
      setLoading(true);
      const { start, end } = getRange();
      const from = start.toISOString();
      const to = end.toISOString();

      const res = await fetch(
        `${API_BASE}/schooladmin/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { headers: authHeaders }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load events");
      setEvents(data.items || []);
    } catch (err) {
      console.error("Failed to load calendar events:", err);
      alert(err.message || "Failed to load calendar events");
    } finally {
      setLoading(false);
    }
  }, [authHeaders, getRange]);

  const fetchYearLevels = React.useCallback(async () => {
    if (!authHeaders) return;
    try {
      const res = await fetch(`${API_BASE}/schooladmin/classes`, { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load classes");
      const set = new Set();
      (data || []).forEach((c) => c?.year_level && set.add(c.year_level));
      setAvailableYearLevels(Array.from(set).sort());
    } catch (err) {
      console.error("Failed to load year levels:", err);
    }
  }, [authHeaders]);

  React.useEffect(() => {
    fetchEvents();
    fetchYearLevels();
  }, [fetchEvents, fetchYearLevels]);

  const resetForm = () => {
    setTitle("");
    setDescription("");
    setLocation("");
    setStartAt("");
    setEndAt("");
    setAudienceType("ALL_SCHOOL");
    setYearLevels([]);
  };

  const closeDialog = () => {
    if (saving) return;
    setDialogOpen(false);
    setDialogMode("create");
    setDialogDate(null);
    setSelectedEvent(null);
    resetForm();
  };

  const openCreateForDate = (date) => {
    const d = new Date(date);
    d.setHours(9, 0, 0, 0);

    // prevent creating in the past
    const todayStart = startOfDay(new Date());
    if (startOfDay(d).getTime() < todayStart.getTime()) return;

    setDialogMode("create");
    setSelectedEvent(null);
    setDialogDate(d);

    const localStr = toLocalInputValue(d);
    setStartAt(localStr);
    setEndAt("");
    setTitle("");
    setDescription("");
    setLocation("");
    setAudienceType("ALL_SCHOOL");
    setYearLevels([]);
    setDialogOpen(true);
  };

  const openViewForEvent = (evt) => {
    setDialogMode("view");
    setSelectedEvent(evt);
    setDialogDate(evt?.start_at ? new Date(evt.start_at) : null);

    setTitle(evt?.title || "");
    setDescription(evt?.description || "");
    setLocation(evt?.location || "");
    setStartAt(toLocalInputValue(evt?.start_at));
    setEndAt(toLocalInputValue(evt?.end_at));
    setAudienceType(evt?.audience_type || "ALL_SCHOOL");
    setYearLevels(Array.isArray(evt?.year_levels) ? evt.year_levels : []);
    setDialogOpen(true);
  };

  const enterEditMode = () => {
    if (!selectedEvent) return;
    setDialogMode("edit");
  };

  const validateNotPast = (startLocal) => {
    const d = new Date(startLocal);
    if (isNaN(d.getTime())) return { ok: false, msg: "Please choose a valid start date/time." };
    if (d.getTime() < Date.now()) return { ok: false, msg: "You cannot set an event in the past." };
    return { ok: true };
  };

  const handleSave = async (e) => {
    e?.preventDefault?.();

    if (!authHeaders) return alert("You are not authenticated.");
    if (!title.trim()) return alert("Please enter a title.");
    if (!startAt) return alert("Please choose a start date/time.");
    if (audienceType === "GUARDIANS_BY_YEAR" && yearLevels.length === 0) {
      return alert("Please select at least one year level.");
    }

    const v = validateNotPast(startAt);
    if (!v.ok) return alert(v.msg);

    try {
      setSaving(true);

      const body = {
        title: title.trim(),
        description: description.trim() || undefined,
        location: location.trim() || undefined,
        start_at: new Date(startAt).toISOString(),
        end_at: endAt ? new Date(endAt).toISOString() : undefined,
        audience_type: audienceType,
        year_levels: audienceType === "GUARDIANS_BY_YEAR" ? yearLevels : [],
      };

      const isEdit = dialogMode === "edit" && selectedEvent?.event_id;
      const url = isEdit
        ? `${API_BASE}/schooladmin/calendar/events/${selectedEvent.event_id}`
        : `${API_BASE}/schooladmin/calendar/events`;

      const res = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: authHeaders,
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || (isEdit ? "Failed to update event" : "Failed to create event"));

      setEvents((prev) => {
        const next = Array.isArray(prev) ? prev.slice() : [];
        if (isEdit) {
          const idx = next.findIndex((x) => x.event_id === data.event_id);
          if (idx >= 0) next[idx] = data;
          else next.unshift(data);
          return next;
        }
        return [data, ...next];
      });

      setSelectedEvent(data);
      setDialogMode("view");
    } catch (err) {
      console.error("Failed to save calendar event:", err);
      alert(err.message || "Failed to save event");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async (eventId) => {
    if (!authHeaders) return alert("You are not authenticated.");
    if (!window.confirm("Delete this event?")) return;

    try {
      const res = await fetch(`${API_BASE}/schooladmin/calendar/events/${eventId}`, {
        method: "DELETE",
        headers: { Authorization: authHeaders.Authorization },
      });

      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete event");
      }

      setEvents((prev) => prev.filter((e) => e.event_id !== eventId));
      closeDialog();
    } catch (err) {
      console.error("Failed to delete calendar event:", err);
      alert(err.message || "Failed to delete event");
    }
  };

  const formatDateTime = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  };

  const todayKey = toDateKey(new Date());
  const todayStart = startOfDay(new Date());

  const headerLabel = React.useMemo(() => {
    if (viewMode === "week") {
      const s = startOfWeek(anchorDate);
      const e = endOfWeek(anchorDate);
      const left = s.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      const right = e.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
      return `${left} – ${right}`;
    }

    if (viewMode === "4weeks") {
      const { start, end } = get4WeeksRange();
      const left = start.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      const right = end.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
      return `${left} – ${right}`;
    }

    return anchorDate.toLocaleString(undefined, { month: "long", year: "numeric" });
  }, [anchorDate, get4WeeksRange, viewMode]);

  const weekdayLabels = React.useMemo(() => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], []);

  const weeks = React.useMemo(() => {
    const monthFirst = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const start = new Date(monthFirst);
    start.setDate(start.getDate() - start.getDay());
    const allWeeks = [];
    let day = new Date(start);
    for (let w = 0; w < 6; w++) {
      const week = [];
      for (let dd = 0; dd < 7; dd++) {
        week.push(new Date(day));
        day.setDate(day.getDate() + 1);
      }
      allWeeks.push(week);
    }
    return allWeeks;
  }, [anchorDate]);

  const weekDays = React.useMemo(() => {
    const s = startOfWeek(anchorDate);
    return Array.from({ length: 7 }, (_, i) => addDays(s, i));
  }, [anchorDate]);

  const fourWeeksDays = React.useMemo(() => {
    const { start } = get4WeeksRange();
    const out = [];
    let cur = new Date(start);
    for (let w = 0; w < 4; w++) {
      const week = [];
      for (let i = 0; i < 7; i++) {
        week.push(new Date(cur));
        cur.setDate(cur.getDate() + 1);
      }
      out.push(week);
    }
    return out;
  }, [get4WeeksRange]);

  const eventsByDate = React.useMemo(() => {
    const map = {};
    (events || []).forEach((evt) => {
      const key = toDateKey(evt.start_at);
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(evt);
    });

    // sort within a day (time ascending)
    Object.keys(map).forEach((k) => {
      map[k].sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
    });

    return map;
  }, [events]);

  const handlePrev = () => {
    if (viewMode === "week") setAnchorDate((d) => addDays(d, -7));
    else if (viewMode === "4weeks") setAnchorDate((d) => addDays(d, -28));
    else setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  };

  const handleNext = () => {
    if (viewMode === "week") setAnchorDate((d) => addDays(d, 7));
    else if (viewMode === "4weeks") setAnchorDate((d) => addDays(d, 28));
    else setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  };

  const handleToday = () => setAnchorDate(new Date());

  const gridDays =
    viewMode === "week" ? [weekDays] : viewMode === "4weeks" ? fourWeeksDays : weeks;

  const dialogTitleText =
    dialogMode === "create"
      ? `Create Event – ${dialogDate ? dialogDate.toLocaleDateString() : ""}`
      : dialogMode === "edit"
      ? `Edit Event`
      : `Event Details`;

  return (
    <Box>
      <Paper
        elevation={3}
        sx={{
          borderRadius: 4,
          p: { xs: 2.5, md: 3 },
          mb: 2.5,
          background: (t) =>
            `linear-gradient(135deg, ${t.palette.primary.main} 0%, ${t.palette.primary.dark} 60%, rgba(0,0,0,0.15) 100%)`,
          color: "primary.contrastText",
          position: "sticky",
          top: { xs: 72, sm: 80 },
          zIndex: (t) => t.zIndex.appBar - 1,
          overflow: "hidden",
          backdropFilter: "blur(10px)",
        }}
      >
        <Box
          sx={{
            position: "absolute",
            inset: 0,
            opacity: 0.18,
            background:
              "radial-gradient(circle at 25% 10%, rgba(255,255,255,0.7) 0%, transparent 40%), radial-gradient(circle at 80% 30%, rgba(255,255,255,0.55) 0%, transparent 42%)",
          }}
        />
        <Stack
          direction={{ xs: "column", md: "row" }}
          alignItems={{ xs: "flex-start", md: "center" }}
          justifyContent="space-between"
          spacing={2}
          sx={{ position: "relative" }}
        >
          <Box>
            <Typography variant="h5" sx={{ fontWeight: 900, mb: 0.5 }}>
              Welcome back, {fullName}
            </Typography>
            <Typography variant="body2" sx={{ opacity: 0.9, maxWidth: 760 }}>
              You’re managing <b>{school}</b>. Create events here for students, teachers, and guardians. They will see
              them in their calendars instantly.
            </Typography>
          </Box>

          <Stack direction="row" spacing={1} alignItems="center">
            <Chip
              icon={<WorkspacePremiumIcon fontSize="small" />}
              label="School Admin"
              sx={{
                bgcolor: "rgba(255,255,255,0.18)",
                color: "primary.contrastText",
                border: "1px solid rgba(255,255,255,0.25)",
              }}
            />
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => openCreateForDate(new Date())}
              sx={{
                bgcolor: "rgba(255,255,255,0.92)",
                color: "primary.main",
                "&:hover": { bgcolor: "rgba(255,255,255,1)" },
                fontWeight: 800,
                borderRadius: 999,
              }}
            >
              New Event
            </Button>
          </Stack>
        </Stack>
      </Paper>

      <Grid container spacing={3}>
        <Grid item xs={12}>
          <Card elevation={3} sx={{ borderRadius: 4, overflow: "hidden" }}>
            <CardContent sx={{ p: { xs: 2, md: 2.5 } }}>
              <Stack
                direction={{ xs: "column", sm: "row" }}
                alignItems={{ xs: "flex-start", sm: "center" }}
                justifyContent="space-between"
                spacing={1.25}
                sx={{ mb: 2 }}
              >
                <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
                  <IconButton size="small" onClick={handlePrev}>
                    <ChevronLeftIcon />
                  </IconButton>
                  <IconButton size="small" onClick={handleNext}>
                    <ChevronRightIcon />
                  </IconButton>
                  <Typography variant="h6" sx={{ fontWeight: 900 }}>
                    {headerLabel}
                  </Typography>

                  <ToggleButtonGroup
                    size="small"
                    value={viewMode}
                    exclusive
                    onChange={(_, v) => v && setViewMode(v)}
                    sx={{
                      ml: { xs: 0, sm: 1 },
                      "& .MuiToggleButton-root": {
                        borderRadius: 999,
                        px: 1.25,
                      },
                    }}
                  >
                    <ToggleButton value="4weeks">
                      {isSmUp ? "4 Weeks" : "4W"}
                    </ToggleButton>
                    <ToggleButton value="month">
                      <CalendarMonthIcon fontSize="small" style={{ marginRight: 6 }} />
                      {isSmUp ? "Month" : ""}
                    </ToggleButton>
                    <ToggleButton value="week">
                      <ViewWeekIcon fontSize="small" style={{ marginRight: 6 }} />
                      {isSmUp ? "Week" : ""}
                    </ToggleButton>
                  </ToggleButtonGroup>
                </Stack>

                <Stack direction="row" spacing={1} alignItems="center">
                  <Button size="small" startIcon={<TodayIcon />} onClick={handleToday}>
                    Today
                  </Button>
                  <Button size="small" onClick={fetchEvents} disabled={loading}>
                    {loading ? "Refreshing..." : "Refresh"}
                  </Button>
                </Stack>
              </Stack>

              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", mb: 0.75 }}>
                {weekdayLabels.map((label) => (
                  <Box key={label} sx={{ px: 1, py: 0.5 }}>
                    <Typography variant="caption" sx={{ fontWeight: 800, opacity: 0.7 }}>
                      {label}
                    </Typography>
                  </Box>
                ))}
              </Box>

              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 0.75 }}>
                {gridDays.flat().map((dayDate) => {
                  const key = toDateKey(dayDate);
                  const dayEvents = eventsByDate[key] || [];
                  const isToday = key === todayKey;

                  const inCurrentMonth = dayDate.getMonth() === anchorDate.getMonth();
                  const isPastDay = startOfDay(dayDate).getTime() < todayStart.getTime();

                  const cellH =
                    viewMode === "week"
                      ? { xs: 130, sm: 140 }
                      : viewMode === "4weeks"
                      ? { xs: 122, sm: 132 }
                      : { xs: 104, sm: 112, md: 120 };

                  return (
                    <Box
                      key={`${viewMode}-${key}`}
                      onClick={() => (!isPastDay ? openCreateForDate(dayDate) : undefined)}
                      sx={{
                        height: cellH,
                        minHeight: cellH,
                        p: { xs: 0.75, sm: 1 },
                        borderRadius: 3,
                        border: "1px solid",
                        borderColor: isToday ? "primary.main" : "divider",
                        bgcolor: isPastDay
                          ? "grey.100"
                          : inCurrentMonth || viewMode !== "month"
                          ? "background.paper"
                          : "grey.50",
                        cursor: isPastDay ? "not-allowed" : "pointer",
                        opacity: isPastDay ? 0.75 : 1,
                        transition: "all 0.16s ease-out",
                        "&:hover": isPastDay
                          ? {}
                          : {
                              boxShadow: 2,
                              borderColor: "primary.light",
                              transform: "translateY(-1px)",
                            },
                        display: "flex",
                        flexDirection: "column",
                        overflow: "hidden",
                      }}
                    >
                      <Stack
                        direction="row"
                        alignItems="center"
                        justifyContent="space-between"
                        sx={{ mb: 0.75 }}
                      >
                        <Typography
                          variant="caption"
                          sx={{
                            fontWeight: isToday ? 900 : 700,
                            color: inCurrentMonth || viewMode !== "month" ? "text.primary" : "text.secondary",
                          }}
                        >
                          {dayDate.getDate()}
                        </Typography>

                        {dayEvents.length > 0 && (
                          <Chip
                            size="small"
                            label={dayEvents.length}
                            sx={{
                              height: 18,
                              borderRadius: 999,
                              fontWeight: 800,
                              "& .MuiChip-label": { px: 0.75, fontSize: 11 },
                            }}
                            variant="outlined"
                          />
                        )}
                      </Stack>

                      <Box
                        sx={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 0.5,
                          flexGrow: 1,
                          overflow: "hidden",
                        }}
                      >
                        {dayEvents.slice(0, viewMode === "week" ? 4 : 3).map((evt) => {
                          const full = evt.title || "";
                          const short = clampText(full, viewMode === "week" ? 30 : 20);

                          return (
                            <Tooltip key={evt.event_id} title={full} arrow>
                              <Chip
                                clickable
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openViewForEvent(evt);
                                }}
                                label={short}
                                size="small"
                                color={evt.audience_type === "ALL_SCHOOL" ? "primary" : "secondary"}
                                sx={{
                                  height: { xs: 20, sm: 22 },
                                  maxWidth: "100%",
                                  borderRadius: 999,
                                  "& .MuiChip-label": {
                                    px: 1,
                                    display: "block",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    maxWidth: "100%",
                                  },
                                }}
                              />
                            </Tooltip>
                          );
                        })}

                        {dayEvents.length > (viewMode === "week" ? 4 : 3) && (
                          <Typography variant="caption" sx={{ opacity: 0.7, fontWeight: 700 }}>
                            +{dayEvents.length - (viewMode === "week" ? 4 : 3)} more
                          </Typography>
                        )}
                      </Box>
                    </Box>
                  );
                })}
              </Box>

              {loading && (
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1 }}>
                  <CircularProgress size={18} />
                  <Typography variant="caption" sx={{ opacity: 0.7 }}>
                    Loading events…
                  </Typography>
                </Stack>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Dialog open={dialogOpen} onClose={saving ? undefined : closeDialog} fullWidth maxWidth="sm">
        <DialogTitle sx={{ pr: 6 }}>
          <Typography sx={{ fontWeight: 900 }}>{dialogTitleText}</Typography>

          <IconButton
            aria-label="close"
            onClick={closeDialog}
            disabled={saving}
            sx={{ position: "absolute", right: 8, top: 8 }}
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers>
          {dialogMode === "view" && selectedEvent && (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25 }}>
              <Typography variant="subtitle2" sx={{ opacity: 0.7, fontWeight: 800 }}>
                When
              </Typography>
              <Typography variant="body2">
                {formatDateTime(selectedEvent.start_at)}
                {selectedEvent.end_at ? ` – ${formatDateTime(selectedEvent.end_at)}` : ""}
              </Typography>

              {selectedEvent.location && (
                <>
                  <Typography variant="subtitle2" sx={{ mt: 1, opacity: 0.7, fontWeight: 800 }}>
                    Location
                  </Typography>
                  <Typography variant="body2">{selectedEvent.location}</Typography>
                </>
              )}

              <Typography variant="subtitle2" sx={{ mt: 1, opacity: 0.7, fontWeight: 800 }}>
                Audience
              </Typography>
              <Typography variant="body2">
                {selectedEvent.audience_type === "ALL_SCHOOL" ? "Whole School" : "Guardians by Year Level"}
              </Typography>

              {selectedEvent.audience_type === "GUARDIANS_BY_YEAR" &&
                Array.isArray(selectedEvent.year_levels) &&
                selectedEvent.year_levels.length > 0 && (
                  <Typography variant="body2" sx={{ opacity: 0.85 }}>
                    Year Levels: {selectedEvent.year_levels.join(", ")}
                  </Typography>
                )}

              {selectedEvent.description && (
                <>
                  <Typography variant="subtitle2" sx={{ mt: 1, opacity: 0.7, fontWeight: 800 }}>
                    Details
                  </Typography>
                  <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                    {selectedEvent.description}
                  </Typography>
                </>
              )}
            </Box>
          )}

          {(dialogMode === "create" || dialogMode === "edit") && (
            <Box
              component="form"
              onSubmit={handleSave}
              sx={{ display: "flex", flexDirection: "column", gap: 2, mt: 1 }}
            >
              <TextField
                label="Title"
                size="small"
                fullWidth
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />

              <TextField
                label="Description"
                size="small"
                multiline
                minRows={3}
                fullWidth
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />

              <TextField
                label="Location"
                size="small"
                fullWidth
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Assembly Hall, Online (Zoom)"
              />

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  label="Start"
                  type="datetime-local"
                  size="small"
                  fullWidth
                  required
                  InputLabelProps={{ shrink: true }}
                  inputProps={{ min: nowMinLocal }}
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                />
                <TextField
                  label="End (optional)"
                  type="datetime-local"
                  size="small"
                  fullWidth
                  InputLabelProps={{ shrink: true }}
                  inputProps={{ min: startAt || nowMinLocal }}
                  value={endAt}
                  onChange={(e) => setEndAt(e.target.value)}
                />
              </Stack>

              <Divider sx={{ my: 1 }} />

              <TextField
                label="Audience"
                size="small"
                fullWidth
                select
                value={audienceType}
                onChange={(e) => setAudienceType(e.target.value)}
                helperText="Choose who this event is broadcast to"
              >
                <MenuItem value="ALL_SCHOOL">Whole School (all roles)</MenuItem>
                <MenuItem value="GUARDIANS_BY_YEAR">Guardians by Year Level</MenuItem>
              </TextField>

              {audienceType === "GUARDIANS_BY_YEAR" && (
                <TextField
                  label="Year Levels"
                  size="small"
                  fullWidth
                  select
                  SelectProps={{
                    multiple: true,
                    value: yearLevels,
                    onChange: (e) =>
                      setYearLevels(typeof e.target.value === "string" ? e.target.value.split(",") : e.target.value),
                    renderValue: (selected) => (
                      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                        {selected.map((value) => (
                          <Chip key={value} label={value} size="small" />
                        ))}
                      </Box>
                    ),
                  }}
                  helperText={
                    availableYearLevels.length
                      ? "Select one or more year levels"
                      : "No year levels loaded yet – ensure classes have year_level set."
                  }
                >
                  {availableYearLevels.map((yl) => (
                    <MenuItem key={yl} value={yl}>
                      {yl}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </Box>
          )}
        </DialogContent>

        <DialogActions>
          {dialogMode === "view" && selectedEvent && (
            <>
              <Button
                startIcon={<DeleteIcon />}
                color="error"
                onClick={() => handleDeleteEvent(selectedEvent.event_id)}
                disabled={saving}
              >
                Delete
              </Button>
              <Box sx={{ flexGrow: 1 }} />
              <Button startIcon={<EditIcon />} onClick={enterEditMode} disabled={saving}>
                Edit
              </Button>
              <Button onClick={closeDialog} disabled={saving}>
                Close
              </Button>
            </>
          )}

          {(dialogMode === "create" || dialogMode === "edit") && (
            <>
              <Button onClick={closeDialog} disabled={saving}>
                Cancel
              </Button>
              <Button
                onClick={handleSave}
                variant="contained"
                disabled={saving}
                startIcon={dialogMode === "edit" ? <SaveIcon /> : undefined}
              >
                {saving ? "Saving..." : dialogMode === "edit" ? "Save Changes" : "Create Event"}
              </Button>
            </>
          )}
        </DialogActions>
      </Dialog>
    </Box>
  );
}


export default function SchoolAdminDashboard() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "School Admin";
  const school = appUser?.school || appUser?.tenant_name || "My School";

  const [avatarUrl, setAvatarUrl] = React.useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const fileInputRef = React.useRef(null);

  const [mobileOpen, setMobileOpen] = React.useState(false);

  const token = auth?.user?.id_token;
  const authHeaders = React.useMemo(
    () =>
      token
        ? {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          }
        : null,
    [token]
  );

  // ✅ self-heal any path that has become /dashboard/dashboard/dashboard...
  React.useEffect(() => {
    const current = location.pathname || "";
    const canonical = canonicalizeSchoolAdminPath(current);
    if (canonical !== current) {
      navigate(canonical, { replace: true });
    }
  }, [location.pathname, navigate]);

  const activeView = React.useMemo(() => {
    const p = location.pathname || "";
    // support both old and new patterns
    if (p.includes("/schooladmin/users")) return "accounts";
    if (p.includes("/schooladmin/accounts")) return "accounts";
    if (p.includes("/schooladmin/sections")) return "classes";
    return "dashboard";
  }, [location.pathname]);

  const handleViewChange = React.useCallback(
    (view) => {
      const target = SCHOOL_ADMIN_ROUTES[view] || SCHOOL_ADMIN_ROUTES.dashboard;
      const current = canonicalizeSchoolAdminPath(location.pathname || "");
      if (current === target) return;

      // ✅ replace avoids history stacking and reduces accidental repeated navigation
      navigate(target, { replace: true });
    },
    [navigate, location.pathname]
  );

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
        const prefix = "oidc.user:";
        try {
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
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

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

      const res = await fetch("http://localhost:3001/auth/me/avatar", {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.user.id_token}` },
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

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (t) => t.palette.grey[50],
      }}
    >
      {/* ✅ Floating header */}
<SchoolAdminTopBar
  isMdUp={isMdUp}
  onOpenMobileNav={() => setMobileOpen(true)}
  fullName={fullName}
  school={school}
  avatarUrl={avatarUrl}
  uploadingAvatar={uploadingAvatar}
  fileInputRef={fileInputRef}
  onAvatarSelected={handleAvatarSelected}
  onAvatarClick={handleAvatarClick}
  onLogout={handleLogout}
/>
{/* Spacer so content doesn't sit under the fixed AppBar */}
      <Toolbar />

      <Box sx={{ flexGrow: 1, display: "flex", minHeight: 0 }}>
        <SchoolAdminSidebar
          activeView={activeView}
          onViewChange={handleViewChange}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <Box
          component="main"
          sx={{
            flexGrow: 1,
            minWidth: 0,
            px: { xs: 2, md: 3 },
            py: { xs: 2.5, md: 3 },
          }}
        >
          <CalendarOverview
            authHeaders={authHeaders}
            fullName={fullName}
            school={school}
          />
        </Box>
      </Box>

      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          borderTop: (t) => `1px solid ${t.palette.divider}`,
          backgroundColor: "background.paper",
        }}
      >
        <Typography variant="caption" sx={{ opacity: 0.7 }}>
          © 2025 South Pacific Software Solutions Nigeria Limited. All rights
          reserved.
        </Typography>
      </Box>
    </Box>
  );
}
