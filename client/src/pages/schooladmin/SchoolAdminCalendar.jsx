import { clearDemoSession } from "../../utils/demo";
  // src/pages/schooladmin/SchoolAdminCalendar.jsx
import React from "react";
import {
  AppBar,
  Toolbar,
  Avatar,
  Box,
  Typography,
  Card,
  CardContent,
  TextField,
  MenuItem,
  Button,
  Stack,
  Grid,
  Chip,
  Divider,
  IconButton,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Paper,
  Tooltip,
  ToggleButton,
  ToggleButtonGroup,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import DeleteIcon from "@mui/icons-material/Delete";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import TodayIcon from "@mui/icons-material/Today";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SchoolIcon from "@mui/icons-material/School";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import ViewWeekIcon from "@mui/icons-material/ViewWeek";

import { useAuth } from "react-oidc-context";
import { useNavigate } from "react-router-dom";

const API_BASE = "";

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

export default function SchoolAdminCalendar() {
  const auth = useAuth();
  const navigate = useNavigate();

  const theme = useTheme();
  const isSmUp = useMediaQuery(theme.breakpoints.up("sm"));

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const school =
    appUser?.school ||
    appUser?.tenant_name ||
    appUser?.tenant_code ||
    "My School";
  const fullName = appUser?.full_name || "School Admin";
  const [avatarUrl] = React.useState(appUser?.avatar_url || "");

  const [loading, setLoading] = React.useState(false);
  const [events, setEvents] = React.useState([]);

  const [viewMode, setViewMode] = React.useState("month"); // month | week
  const [anchorDate, setAnchorDate] = React.useState(() => new Date());

  // create-event dialog state
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [dialogDate, setDialogDate] = React.useState(null);

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [startAt, setStartAt] = React.useState("");
  const [endAt, setEndAt] = React.useState("");
  const [audienceType, setAudienceType] = React.useState("ALL_SCHOOL");
  const [yearLevels, setYearLevels] = React.useState([]);
  const [availableYearLevels, setAvailableYearLevels] = React.useState([]);
  const [saving, setSaving] = React.useState(false);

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

  const getMonthRange = React.useCallback((monthDate) => {
    const m = new Date(monthDate);
    const start = new Date(m.getFullYear(), m.getMonth(), 1, 0, 0, 0, 0);
    const end = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59, 999);
    return { start, end };
  }, []);

  const getRange = React.useCallback(() => {
    if (viewMode === "week") {
      return { start: startOfWeek(anchorDate), end: endOfWeek(anchorDate) };
    }
    const monthFirst = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth(),
      1
    );
    return getMonthRange(monthFirst);
  }, [anchorDate, getMonthRange, viewMode]);

  const fetchEvents = React.useCallback(async () => {
    if (!authHeaders) return;
    try {
      setLoading(true);
      const { start, end } = getRange();
      const from = start.toISOString();
      const to = end.toISOString();

      const res = await fetch(
        `${API_BASE}/schooladmin/calendar/events?from=${encodeURIComponent(
          from
        )}&to=${encodeURIComponent(to)}`,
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
      const res = await fetch(`${API_BASE}/schooladmin/classes`, {
        headers: authHeaders,
      });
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
    setDialogOpen(false);
    setDialogDate(null);
    resetForm();
  };

  const openDialogForDate = (date) => {
    const d = new Date(date);
    d.setHours(9, 0, 0, 0);
    const pad = (n) => String(n).padStart(2, "0");
    const localStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
      d.getDate()
    )}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

    setDialogDate(d);
    setStartAt(localStr);
    setEndAt("");
    setTitle("");
    setDescription("");
    setLocation("");
    setAudienceType("ALL_SCHOOL");
    setYearLevels([]);
    setDialogOpen(true);
  };

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    if (!authHeaders) return alert("You are not authenticated.");
    if (!title.trim()) return alert("Please enter a title.");
    if (!startAt) return alert("Please choose a start date/time.");
    if (audienceType === "GUARDIANS_BY_YEAR" && yearLevels.length === 0) {
      return alert("Please select at least one year level.");
    }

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

      const res = await fetch(`${API_BASE}/schooladmin/calendar/events`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create event");

      setEvents((prev) => [data, ...prev]);
      closeDialog();
    } catch (err) {
      console.error("Failed to create calendar event:", err);
      alert(err.message || "Failed to create event");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async (eventId) => {
    if (!authHeaders) return alert("You are not authenticated.");
    if (!window.confirm("Delete this event?")) return;

    try {
      const res = await fetch(
        `${API_BASE}/schooladmin/calendar/events/${eventId}`,
        {
          method: "DELETE",
          headers: { Authorization: authHeaders.Authorization },
        }
      );

      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete event");
      }

      setEvents((prev) => prev.filter((e) => e.event_id !== eventId));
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
  const weekdayLabels = React.useMemo(
    () => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    []
  );

  const weeks = React.useMemo(() => {
    const monthFirst = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth(),
      1
    );
    const start = new Date(monthFirst);
    start.setDate(start.getDate() - start.getDay());
    const allWeeks = [];
    let day = new Date(start);
    for (let w = 0; w < 6; w++) {
      const week = [];
      for (let d = 0; d < 7; d++) {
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

  const eventsByDate = React.useMemo(() => {
    const map = {};
    (events || []).forEach((evt) => {
      const key = toDateKey(evt.start_at);
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(evt);
    });
    return map;
  }, [events]);

  const headerLabel = React.useMemo(() => {
    if (viewMode === "week") {
      const s = startOfWeek(anchorDate);
      const e = endOfWeek(anchorDate);
      const sameMonth =
        s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
      const left = s.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      });
      const right = e.toLocaleDateString(undefined, {
        month: sameMonth ? "short" : "short",
        day: "numeric",
        year: "numeric",
      });
      return `${left} – ${right}`;
    }
    return anchorDate.toLocaleString(undefined, {
      month: "long",
      year: "numeric",
    });
  }, [anchorDate, viewMode]);

  const handlePrev = () => {
    if (viewMode === "week") setAnchorDate((d) => addDays(d, -7));
    else setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  };

  const handleNext = () => {
    if (viewMode === "week") setAnchorDate((d) => addDays(d, 7));
    else setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  };

  const handleToday = () => setAnchorDate(new Date());

  const handleBack = () => navigate("/schooladmin/dashboard");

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
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  const gridDays = viewMode === "week" ? [weekDays] : weeks;

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (t) => t.palette.grey[50],
      }}
    >
      {/* APP BAR */}
      <AppBar position="static" color="primary" elevation={3}>
        <Toolbar>
          <IconButton
            edge="start"
            color="inherit"
            onClick={handleBack}
            sx={{ mr: 2 }}
          >
            <ArrowBackIcon />
          </IconButton>

          <Stack
            direction="row"
            spacing={1.5}
            alignItems="center"
            sx={{ flexGrow: 1 }}
          >
            <Avatar
              sx={{
                width: 36,
                height: 36,
                bgcolor: "common.white",
                color: "primary.main",
              }}
            >
              <SchoolIcon />
            </Avatar>
            <Box>
              <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
                SkoolHarbor
              </Typography>
              <Typography variant="caption" sx={{ opacity: 0.85 }}>
                School: {school} • Calendar
              </Typography>
            </Box>
          </Stack>

          <Stack direction="row" spacing={2} alignItems="center">
            <Box sx={{ textAlign: "right" }}>
              <Typography variant="body2">{fullName}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.8 }}>
                School Admin
              </Typography>
            </Box>
            <Chip
              size="small"
              icon={<WorkspacePremiumIcon fontSize="small" />}
              label="School Admin"
              sx={{ bgcolor: "primary.light", color: "primary.contrastText" }}
            />
            <Avatar
              src={avatarUrl || undefined}
              sx={{
                width: 40,
                height: 40,
                ml: 1,
                border: "2px solid rgba(255,255,255,0.85)",
                boxShadow: 2,
              }}
            >
              {!avatarUrl && fullName ? fullName.charAt(0) : null}
            </Avatar>
          </Stack>

          <Button color="inherit" sx={{ ml: 2 }} onClick={handleBack}>
            Dashboard
          </Button>

          <Button color="inherit" onClick={handleLogout}>
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      {/* MAIN CONTENT */}
      <Box
        sx={{
          flexGrow: 1,
          py: { xs: 3, md: 4 },
          px: { xs: 2, md: 4 },
          display: "flex",
          justifyContent: "center",
        }}
      >
        <Box sx={{ width: "100%", maxWidth: 1200 }}>
          {/* HEADER */}
          <Paper
            elevation={3}
            sx={{ mb: 3, p: { xs: 2.5, md: 3 }, borderRadius: 4 }}
          >
            <Stack
              direction={{ xs: "column", md: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "flex-start", md: "center" }}
              spacing={2}
            >
              <Box>
                <Typography variant="h5" fontWeight={900} sx={{ mb: 0.5 }}>
                  School Calendar
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ opacity: 0.75, maxWidth: 720 }}
                >
                  Create and manage events for <strong>{school}</strong>. Events
                  appear on student and guardian calendars for the whole school
                  or specific year levels.
                </Typography>
              </Box>

              <Stack direction="row" spacing={1} alignItems="center">
                <Tooltip title="Back to School Admin Dashboard">
                  <Button
                    variant="outlined"
                    startIcon={<ArrowBackIcon />}
                    onClick={handleBack}
                  >
                    Back
                  </Button>
                </Tooltip>
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  onClick={() => openDialogForDate(new Date())}
                >
                  New Event
                </Button>
              </Stack>
            </Stack>
          </Paper>

          <Grid container spacing={3}>
            {/* Calendar */}
            <Grid item xs={12} md={8}>
              <Card elevation={3} sx={{ borderRadius: 4 }}>
                <CardContent sx={{ p: { xs: 2, md: 2.5 } }}>
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    alignItems={{ xs: "flex-start", sm: "center" }}
                    justifyContent="space-between"
                    spacing={1.25}
                    sx={{ mb: 2 }}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      sx={{ flexWrap: "wrap" }}
                    >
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
                        <ToggleButton value="month">
                          <CalendarMonthIcon
                            fontSize="small"
                            style={{ marginRight: 6 }}
                          />
                          {isSmUp ? "Month" : ""}
                        </ToggleButton>
                        <ToggleButton value="week">
                          <ViewWeekIcon
                            fontSize="small"
                            style={{ marginRight: 6 }}
                          />
                          {isSmUp ? "Week" : ""}
                        </ToggleButton>
                      </ToggleButtonGroup>
                    </Stack>

                    <Stack direction="row" spacing={1} alignItems="center">
                      <Button
                        size="small"
                        startIcon={<TodayIcon />}
                        onClick={handleToday}
                      >
                        Today
                      </Button>
                      <Button
                        size="small"
                        onClick={fetchEvents}
                        disabled={loading}
                      >
                        {loading ? "Refreshing..." : "Refresh"}
                      </Button>
                    </Stack>
                  </Stack>

                  {/* Weekday headers */}
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "repeat(7, 1fr)",
                      mb: 0.75,
                    }}
                  >
                    {weekdayLabels.map((label) => (
                      <Box key={label} sx={{ px: 1, py: 0.5 }}>
                        <Typography
                          variant="caption"
                          sx={{ fontWeight: 800, opacity: 0.7 }}
                        >
                          {label}
                        </Typography>
                      </Box>
                    ))}
                  </Box>

                  {/* Days grid */}
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "repeat(7, 1fr)",
                      gap: 0.75,
                    }}
                  >
                    {gridDays.flat().map((dayDate) => {
                      const key = toDateKey(dayDate);
                      const dayEvents = eventsByDate[key] || [];
                      const isToday = key === todayKey;
                      const inCurrentMonth =
                        dayDate.getMonth() === anchorDate.getMonth();

                      const cellMinH =
                        viewMode === "week" ? 120 : { xs: 92, md: 104 };

                      return (
                        <Box
                          key={`${viewMode}-${key}`}
                          onClick={() => openDialogForDate(dayDate)}
                          sx={{
                            minHeight: cellMinH,
                            p: 1,
                            borderRadius: 3,
                            border: "1px solid",
                            borderColor: isToday ? "primary.main" : "divider",
                            bgcolor:
                              inCurrentMonth || viewMode === "week"
                                ? "background.paper"
                                : "grey.50",
                            cursor: "pointer",
                            transition: "all 0.16s ease-out",
                            "&:hover": {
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
                                color:
                                  inCurrentMonth || viewMode === "week"
                                    ? "text.primary"
                                    : "text.secondary",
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
                                  "& .MuiChip-label": {
                                    px: 0.75,
                                    fontSize: 11,
                                  },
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
                            {dayEvents.slice(0, 2).map((evt) => {
                              const full = evt.title || "";
                              const short = clampText(
                                full,
                                viewMode === "week" ? 26 : 18
                              );

                              return (
                                <Tooltip key={evt.event_id} title={full} arrow>
                                  <Chip
                                    label={short}
                                    size="small"
                                    color={
                                      evt.audience_type === "ALL_SCHOOL"
                                        ? "primary"
                                        : "secondary"
                                    }
                                    sx={{
                                      height: 22,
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

                            {dayEvents.length > 2 && (
                              <Typography
                                variant="caption"
                                sx={{ opacity: 0.7, fontWeight: 700 }}
                              >
                                +{dayEvents.length - 2} more
                              </Typography>
                            )}
                          </Box>
                        </Box>
                      );
                    })}
                  </Box>
                </CardContent>
              </Card>
            </Grid>

            {/* Upcoming events */}
            <Grid item xs={12} md={4}>
              <Card elevation={3} sx={{ borderRadius: 4, height: "100%" }}>
                <CardContent sx={{ pb: 1.5 }}>
                  <Stack
                    direction="row"
                    alignItems="center"
                    justifyContent="space-between"
                    sx={{ mb: 1.5 }}
                  >
                    <Box>
                      <Typography variant="h6" sx={{ fontWeight: 900 }}>
                        Upcoming Events
                      </Typography>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Clean preview (no huge blocks)
                      </Typography>
                    </Box>

                    <Chip
                      size="small"
                      label={loading ? "Loading..." : `${events.length} total`}
                      variant="outlined"
                    />
                  </Stack>

                  {events.length === 0 && !loading && (
                    <Paper
                      elevation={0}
                      sx={{
                        p: 2,
                        borderRadius: 3,
                        border: "1px dashed",
                        borderColor: "divider",
                        bgcolor: "rgba(0,0,0,0.02)",
                      }}
                    >
                      <Typography variant="body2" sx={{ opacity: 0.75 }}>
                        No events scheduled yet. Click a day on the calendar or
                        use New Event.
                      </Typography>
                    </Paper>
                  )}

                  <List dense sx={{ mt: 0.5 }}>
                    {events
                      .slice()
                      .sort(
                        (a, b) =>
                          new Date(a.start_at).getTime() -
                          new Date(b.start_at).getTime()
                      )
                      .map((evt) => (
                        <ListItem
                          key={evt.event_id}
                          alignItems="flex-start"
                          sx={{
                            borderRadius: 3,
                            mb: 0.75,
                            border: "1px solid",
                            borderColor: "divider",
                            bgcolor: "background.paper",
                          }}
                        >
                          <ListItemText
                            primary={
                              <Stack
                                direction="row"
                                spacing={1}
                                alignItems="center"
                                sx={{ minWidth: 0 }}
                              >
                                <Tooltip title={evt.title || ""} arrow>
                                  <Typography
                                    variant="subtitle2"
                                    sx={{ fontWeight: 900, minWidth: 0 }}
                                    noWrap
                                  >
                                    {evt.title}
                                  </Typography>
                                </Tooltip>

                                <Chip
                                  size="small"
                                  label={
                                    evt.audience_type === "ALL_SCHOOL"
                                      ? "All School"
                                      : "Guardians by Year"
                                  }
                                  color="primary"
                                  variant="outlined"
                                  sx={{ flexShrink: 0 }}
                                />
                              </Stack>
                            }
                            secondary={
                              <Box sx={{ mt: 0.5 }}>
                                <Typography
                                  variant="body2"
                                  sx={{ opacity: 0.85 }}
                                >
                                  {formatDateTime(evt.start_at)}
                                  {evt.end_at
                                    ? ` – ${formatDateTime(evt.end_at)}`
                                    : ""}
                                </Typography>

                                {evt.location && (
                                  <Typography
                                    variant="body2"
                                    sx={{ opacity: 0.75 }}
                                  >
                                    Location: {evt.location}
                                  </Typography>
                                )}

                                {evt.audience_type === "GUARDIANS_BY_YEAR" &&
                                  Array.isArray(evt.year_levels) &&
                                  evt.year_levels.length > 0 && (
                                    <Typography
                                      variant="body2"
                                      sx={{ opacity: 0.75 }}
                                    >
                                      Year Levels: {evt.year_levels.join(", ")}
                                    </Typography>
                                  )}

                                {evt.description && (
                                  <Tooltip title={evt.description} arrow>
                                    <Typography
                                      variant="body2"
                                      sx={{
                                        opacity: 0.9,
                                        mt: 0.5,
                                        display: "-webkit-box",
                                        WebkitLineClamp: 2,
                                        WebkitBoxOrient: "vertical",
                                        overflow: "hidden",
                                      }}
                                    >
                                      {evt.description}
                                    </Typography>
                                  </Tooltip>
                                )}
                              </Box>
                            }
                          />

                          <ListItemSecondaryAction>
                            <IconButton
                              edge="end"
                              aria-label="delete"
                              onClick={() => handleDeleteEvent(evt.event_id)}
                              size="small"
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </ListItemSecondaryAction>
                        </ListItem>
                      ))}
                  </List>
                </CardContent>
              </Card>
            </Grid>
          </Grid>
        </Box>
      </Box>

      {/* Create event dialog */}
      <Dialog
        open={dialogOpen}
        onClose={saving ? undefined : closeDialog}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>
          {dialogDate
            ? `Create Event – ${dialogDate.toLocaleDateString()}`
            : "Create Event"}
        </DialogTitle>
        <DialogContent dividers>
          <Box
            component="form"
            onSubmit={handleCreateEvent}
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
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
              />
              <TextField
                label="End (optional)"
                type="datetime-local"
                size="small"
                fullWidth
                InputLabelProps={{ shrink: true }}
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
              <MenuItem value="GUARDIANS_BY_YEAR">
                Guardians by Year Level
              </MenuItem>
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
                    setYearLevels(
                      typeof e.target.value === "string"
                        ? e.target.value.split(",")
                        : e.target.value
                    ),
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
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog} disabled={saving}>
            Cancel
          </Button>
          <Button
            onClick={handleCreateEvent}
            variant="contained"
            disabled={saving}
          >
            {saving ? "Saving..." : "Create Event"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* FOOTER */}
      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          opacity: 0.7,
          borderTop: (t) => `1px solid ${t.palette.divider}`,
          backgroundColor: "background.paper",
        }}
      >
        <Typography variant="caption">
          © 2025 South Pacific Software Solutions Nigeria Limited. All rights
          reserved.
        </Typography>
      </Box>
    </Box>
  );
} 
