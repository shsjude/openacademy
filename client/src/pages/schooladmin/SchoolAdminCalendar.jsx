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
} from "@mui/material";

import DeleteIcon from "@mui/icons-material/Delete";
//import EventAvailableIcon from "@mui/icons-material/EventAvailable";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import TodayIcon from "@mui/icons-material/Today";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SchoolIcon from "@mui/icons-material/School";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";

import { useAuth } from "react-oidc-context";
import { useNavigate } from "react-router-dom";

const API_BASE = "http://localhost:3001";

function toDateKey(value) {
  const d = typeof value === "string" ? new Date(value) : new Date(value);
  if (isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function SchoolAdminCalendar() {
  const auth = useAuth();
  const navigate = useNavigate();

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const school =
    appUser?.school || appUser?.tenant_name || appUser?.tenant_code || "My School";
  const fullName = appUser?.full_name || "School Admin";
  const [avatarUrl] = React.useState(appUser?.avatar_url || "");

  const [loading, setLoading] = React.useState(false);
  const [events, setEvents] = React.useState([]);

  // current visible month (1st of month)
  const [currentMonth, setCurrentMonth] = React.useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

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

  // Load events for the currently visible month
  const fetchEvents = React.useCallback(
    async (monthDate) => {
      if (!authHeaders) return;
      try {
        setLoading(true);

        const { start, end } = getMonthRange(monthDate);
        const from = start.toISOString();
        const to = end.toISOString();

        const res = await fetch(
          `${API_BASE}/schooladmin/calendar/events?from=${encodeURIComponent(
            from
          )}&to=${encodeURIComponent(to)}`,
          {
            headers: authHeaders,
          }
        );

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load events");
        }

        setEvents(data.items || []);
      } catch (err) {
        console.error("Failed to load calendar events:", err);
        alert(err.message || "Failed to load calendar events");
      } finally {
        setLoading(false);
      }
    },
    [authHeaders, getMonthRange]
  );

  // Load distinct year_levels from classes (for the multi-select)
  const fetchYearLevels = React.useCallback(async () => {
    if (!authHeaders) return;
    try {
      const res = await fetch(`${API_BASE}/schooladmin/classes`, {
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load classes");
      }

      const set = new Set();
      (data || []).forEach((c) => {
        if (c.year_level) {
          set.add(c.year_level);
        }
      });

      setAvailableYearLevels(Array.from(set).sort());
    } catch (err) {
      console.error("Failed to load year levels:", err);
    }
  }, [authHeaders]);

  React.useEffect(() => {
    fetchEvents(currentMonth);
    fetchYearLevels();
  }, [fetchEvents, fetchYearLevels, currentMonth]);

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

  // open dialog with a specific date pre-filled
  const openDialogForDate = (date) => {
    const d = new Date(date);
    d.setHours(9, 0, 0, 0); // default 9am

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
    if (!authHeaders) {
      alert("You are not authenticated.");
      return;
    }

    if (!title.trim()) {
      alert("Please enter a title.");
      return;
    }
    if (!startAt) {
      alert("Please choose a start date/time.");
      return;
    }

    if (audienceType === "GUARDIANS_BY_YEAR" && yearLevels.length === 0) {
      alert("Please select at least one year level.");
      return;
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
      if (!res.ok) {
        throw new Error(data.error || "Failed to create event");
      }

      // add into current list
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
    if (!authHeaders) {
      alert("You are not authenticated.");
      return;
    }
    if (!window.confirm("Delete this event?")) return;

    try {
      const res = await fetch(
        `${API_BASE}/schooladmin/calendar/events/${eventId}`,
        {
          method: "DELETE",
          headers: {
            Authorization: authHeaders.Authorization,
          },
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

  // ====== calendar calculations ======
  const monthLabel = React.useMemo(
    () =>
      currentMonth.toLocaleString(undefined, {
        month: "long",
        year: "numeric",
      }),
    [currentMonth]
  );

  const weeks = React.useMemo(() => {
    const firstOfMonth = new Date(
      currentMonth.getFullYear(),
      currentMonth.getMonth(),
      1
    );
    const start = new Date(firstOfMonth);
    // start on Sunday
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
  }, [currentMonth]);

  const eventsByDate = React.useMemo(() => {
    const map = {};
    events.forEach((evt) => {
      const key = toDateKey(evt.start_at);
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(evt);
    });
    return map;
  }, [events]);

  const todayKey = toDateKey(new Date());

  const handleMonthChange = (delta) => {
    setCurrentMonth((prev) => {
      const d = new Date(prev);
      d.setMonth(d.getMonth() + delta);
      return new Date(d.getFullYear(), d.getMonth(), 1);
    });
  };

  const handleToday = () => {
    const now = new Date();
    setCurrentMonth(new Date(now.getFullYear(), now.getMonth(), 1));
  };

  const weekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const handleBack = () => {
    navigate("/schooladmin/dashboard");
  };

  const handleLogout = async () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl";
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain =
      "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

    try {
      localStorage.removeItem("app_user");

      if (auth && typeof auth.removeUser === "function") {
        await auth.removeUser();
      } else {
        try {
          const prefix = "oidc.user:";
          Object.keys(sessionStorage).forEach((key) => {
            if (key.startsWith(prefix)) {
              sessionStorage.removeItem(key);
            }
          });
          Object.keys(localStorage).forEach((key) => {
            if (key.startsWith(prefix)) {
              localStorage.removeItem(key);
            }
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

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
      }}
    >
      {/* APP BAR (matches SectionManagement style) */}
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
              sx={{
                bgcolor: "primary.light",
                color: "primary.contrastText",
              }}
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

          <Button
            color="inherit"
            sx={{ ml: 2 }}
            onClick={() => navigate("/schooladmin/dashboard")}
          >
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
          {/* HEADER PAPER WITH BACK TO DASHBOARD (same placement as Sections page) */}
          <Paper
            elevation={3}
            sx={{
              mb: 3,
              p: { xs: 2.5, md: 3 },
              borderRadius: 3,
            }}
          >
            <Stack
              direction={{ xs: "column", md: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "flex-start", md: "center" }}
              spacing={2}
            >
              <Box>
                <Typography
                  variant="h5"
                  fontWeight="bold"
                  sx={{ mb: 0.5 }}
                >
                  School Calendar
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ opacity: 0.75, maxWidth: 640 }}
                >
                  Create and manage events for <strong>{school}</strong>. Events
                  appear on student and guardian calendars, either for the whole
                  school or specific year levels.
                </Typography>
              </Box>

              <Tooltip title="Back to School Admin Dashboard">
                <Button
                  variant="outlined"
                  startIcon={<ArrowBackIcon />}
                  onClick={handleBack}
                >
                  Back to Dashboard
                </Button>
              </Tooltip>
            </Stack>
          </Paper>

          {/* ROW WITH NEW EVENT BUTTON (aligned to right, below header) */}
          <Box
            sx={{
              mb: 2,
              display: "flex",
              justifyContent: "flex-end",
            }}
          >
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => openDialogForDate(new Date())}
            >
              New Event
            </Button>
          </Box>

          {/* CALENDAR + UPCOMING EVENTS */}
          <Grid container spacing={3}>
            {/* Month view calendar */}
            <Grid item xs={12} md={8}>
              <Card elevation={3} sx={{ borderRadius: 3 }}>
                <CardContent>
                  <Stack
                    direction="row"
                    alignItems="center"
                    justifyContent="space-between"
                    sx={{ mb: 2 }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center">
                      <IconButton
                        size="small"
                        onClick={() => handleMonthChange(-1)}
                      >
                        <ChevronLeftIcon />
                      </IconButton>
                      <IconButton
                        size="small"
                        onClick={() => handleMonthChange(1)}
                      >
                        <ChevronRightIcon />
                      </IconButton>
                      <Typography variant="h6">{monthLabel}</Typography>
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
                        onClick={() => fetchEvents(currentMonth)}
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
                      mb: 0.5,
                    }}
                  >
                    {weekdayLabels.map((label) => (
                      <Box
                        key={label}
                        sx={{
                          px: 1,
                          py: 0.5,
                        }}
                      >
                        <Typography
                          variant="caption"
                          sx={{ fontWeight: 600, opacity: 0.7 }}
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
                      gap: 0.5,
                    }}
                  >
                    {weeks.flat().map((dayDate) => {
                      const key = toDateKey(dayDate);
                      const dayEvents = eventsByDate[key] || [];
                      const isToday = key === todayKey;
                      const inCurrentMonth =
                        dayDate.getMonth() === currentMonth.getMonth();

                      return (
                        <Box
                          key={key}
                          onClick={() => openDialogForDate(dayDate)}
                          sx={{
                            minHeight: 80,
                            p: 0.5,
                            borderRadius: 1.5,
                            border: "1px solid",
                            borderColor: isToday ? "primary.main" : "divider",
                            bgcolor: inCurrentMonth
                              ? "background.paper"
                              : "grey.50",
                            cursor: "pointer",
                            "&:hover": {
                              boxShadow: 2,
                              borderColor: "primary.light",
                            },
                            display: "flex",
                            flexDirection: "column",
                          }}
                        >
                          <Typography
                            variant="caption"
                            sx={{
                              fontWeight: isToday ? 700 : 500,
                              color: inCurrentMonth
                                ? "text.primary"
                                : "text.secondary",
                              mb: 0.5,
                            }}
                          >
                            {dayDate.getDate()}
                          </Typography>

                          <Box
                            sx={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 0.3,
                              flexGrow: 1,
                              overflow: "hidden",
                            }}
                          >
                            {dayEvents.slice(0, 3).map((evt) => (
                              <Chip
                                key={evt.event_id}
                                label={evt.title}
                                size="small"
                                color={
                                  evt.audience_type === "ALL_SCHOOL"
                                    ? "primary"
                                    : "secondary"
                                }
                                sx={{
                                  maxWidth: "100%",
                                  "& .MuiChip-label": {
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                  },
                                }}
                              />
                            ))}
                            {dayEvents.length > 3 && (
                              <Typography
                                variant="caption"
                                sx={{ opacity: 0.7 }}
                              >
                                +{dayEvents.length - 3} more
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

            {/* Upcoming events list */}
            <Grid item xs={12} md={4}>
              <Card elevation={3} sx={{ borderRadius: 3, height: "100%" }}>
                <CardContent sx={{ pb: 1 }}>
                  <Typography variant="h6" sx={{ mb: 1.5 }}>
                    Upcoming Events
                  </Typography>

                  {events.length === 0 && !loading && (
                    <Typography variant="body2" sx={{ opacity: 0.7 }}>
                      No events scheduled yet. Click a date in the calendar or
                      use the New Event button to add one.
                    </Typography>
                  )}

                  <List dense>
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
                            borderRadius: 2,
                            mb: 0.5,
                            border: (theme) =>
                              `1px solid ${theme.palette.divider}`,
                          }}
                        >
                          <ListItemText
                            primary={
                              <Stack
                                direction="row"
                                spacing={1}
                                alignItems="center"
                              >
                                <Typography variant="subtitle2">
                                  {evt.title}
                                </Typography>
                                <Chip
                                  size="small"
                                  label={
                                    evt.audience_type === "ALL_SCHOOL"
                                      ? "All School"
                                      : "Guardians by Year"
                                  }
                                  color="primary"
                                  variant="outlined"
                                />
                              </Stack>
                            }
                            secondary={
                              <Box sx={{ mt: 0.5 }}>
                                <Typography
                                  variant="body2"
                                  sx={{ opacity: 0.8 }}
                                >
                                  {formatDateTime(evt.start_at)}
                                  {evt.end_at
                                    ? ` – ${formatDateTime(evt.end_at)}`
                                    : ""}
                                </Typography>
                                {evt.location && (
                                  <Typography
                                    variant="body2"
                                    sx={{ opacity: 0.8 }}
                                  >
                                    Location: {evt.location}
                                  </Typography>
                                )}
                                {evt.audience_type === "GUARDIANS_BY_YEAR" &&
                                  Array.isArray(evt.year_levels) &&
                                  evt.year_levels.length > 0 && (
                                    <Typography
                                      variant="body2"
                                      sx={{ opacity: 0.8 }}
                                    >
                                      Year Levels:{" "}
                                      {evt.year_levels.join(", ")}
                                    </Typography>
                                  )}
                                {evt.description && (
                                  <Typography
                                    variant="body2"
                                    sx={{ opacity: 0.9, mt: 0.5 }}
                                  >
                                    {evt.description}
                                  </Typography>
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

      {/* Create / edit event dialog (opened by clicking a day) */}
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
                    <Box
                      sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}
                    >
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
          borderTop: (theme) => `1px solid ${theme.palette.divider}`,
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
