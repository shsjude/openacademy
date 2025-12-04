// client/src/pages/TeacherDashboard.jsx
import React, { useState, useRef } from "react";
import {
  AppBar,
  Toolbar,
  Typography,
  Box,
  IconButton,
  Drawer,
  List,
  ListItemButton,
  ListItemText,
  ListItemIcon,
  Divider,
  TextField,
  InputAdornment,
  Button,
  Paper,
  Avatar,
  Chip,
  Badge,
  Stack,
  CircularProgress,
} from "@mui/material";

import MenuIcon from "@mui/icons-material/Menu";
import SearchIcon from "@mui/icons-material/Search";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import NotificationsIcon from "@mui/icons-material/Notifications";
import LogoutIcon from "@mui/icons-material/Logout";
import DashboardCustomizeIcon from "@mui/icons-material/DashboardCustomize";
import ClassIcon from "@mui/icons-material/Class";
import EventNoteIcon from "@mui/icons-material/EventNote";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import SchoolIcon from "@mui/icons-material/School";
import { useAuth } from "react-oidc-context";

const BRAND_NAME = "SkoolHarbor";
const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

export default function TeacherDashboard() {
  const auth = useAuth();

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "Teacher";
  const school = appUser?.school || "Your School";

  // avatar is state here so it can update after upload
  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const [open, setOpen] = useState(false);
  const toggleDrawer = () => setOpen(!open);

  // 🔧 FIXED LOGOUT
  const handleLogout = async () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl";
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain =
      "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

    try {
      // Remove your app-specific user
      localStorage.removeItem("app_user");

      // Clear OIDC user stored by react-oidc-context / oidc-client
      if (auth && typeof auth.removeUser === "function") {
        await auth.removeUser();
      } else {
        // Fallback: aggressively clear OIDC storage keys without touching other data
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
      // Always hit Cognito logout to destroy the IdP session cookie
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  const handleAvatarClick = () => {
    if (fileInputRef.current && !uploadingAvatar) {
      fileInputRef.current.click();
    }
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

      if (!res.ok) {
        throw new Error(data.error || "Failed to upload avatar");
      }

      if (data.avatar_url) {
        setAvatarUrl(data.avatar_url);

        // keep localStorage in sync so all dashboards show the same avatar
        const updatedUser = {
          ...(appUser || {}),
          avatar_url: data.avatar_url,
        };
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

  // ===================== CALENDAR LOGIC (unchanged) =====================
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth(); // 0-based

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const calendarDays = [];
  const startDayOffset = firstDay.getDay();

  for (let i = 0; i < startDayOffset; i++) calendarDays.push(null);
  for (let d = 1; d <= lastDay.getDate(); d++) calendarDays.push(d);

  const formatKey = (y, mIndex, d) => `${y}-${mIndex + 1}-${d}`;

  const tasks = [
    { title: "Quiz 1", date: formatKey(year, month, 8), color: "#90caf9" },
    { title: "Case Study", date: formatKey(year, month, 9), color: "#a5d6a7" },
    {
      title: "Lab Report 2",
      date: formatKey(year, month, 10),
      color: "#ef9a9a",
    },
    {
      title: "Midterm Assignment",
      date: formatKey(year, month, 11),
      color: "#ffe082",
    },
    { title: "Tournament", date: formatKey(year, month, 14), color: "#80cbc4" },
  ];

  const upcomingCount = tasks.length;

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
      }}
    >
      {/* ===================== TOP NAVBAR ===================== */}
      <AppBar position="fixed" elevation={3} color="primary">
        <Toolbar sx={{ display: "flex", gap: 2 }}>
          <IconButton edge="start" color="inherit" onClick={toggleDrawer}>
            <MenuIcon />
          </IconButton>

          <Stack
            direction="row"
            alignItems="center"
            spacing={1.5}
            sx={{ flexGrow: 1 }}
          >
            <Avatar
              sx={{
                width: 34,
                height: 34,
                bgcolor: "common.white",
                color: "primary.main",
                fontWeight: 700,
              }}
            >
              SH
            </Avatar>
            <Box>
              <Typography
                variant="h6"
                sx={{ fontWeight: 600, letterSpacing: 0.3, lineHeight: 1.1 }}
              >
                {BRAND_NAME}
              </Typography>
              <Typography
                variant="caption"
                sx={{ opacity: 0.85, display: "block" }}
              >
                {school} • Teacher Workspace
              </Typography>
            </Box>
          </Stack>

          <TextField
            variant="outlined"
            placeholder="Search classes, tasks, students..."
            size="small"
            sx={{
              width: { xs: 0, sm: 260, md: 320 },
              mr: { xs: 0, sm: 1 },
              display: { xs: "none", sm: "block" },
              background: "#ffffff",
              borderRadius: 999,
              "& .MuiOutlinedInput-root": {
                height: 38,
                borderRadius: 999,
              },
            }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />

          <IconButton
            color="inherit"
            sx={{ display: { xs: "none", sm: "flex" } }}
          >
            <CalendarMonthIcon />
          </IconButton>

          <IconButton color="inherit">
            <Badge
              color="error"
              variant="dot"
              overlap="circular"
              invisible={upcomingCount === 0}
            >
              <NotificationsIcon />
            </Badge>
          </IconButton>

          {/* Right-side user info / avatar */}
          <Stack
            direction="row"
            spacing={1.5}
            alignItems="center"
            sx={{ ml: { xs: 0.5, sm: 1.5 } }}
          >
            <Box
              sx={{
                textAlign: "right",
                display: { xs: "none", sm: "block" },
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 500 }}>
                {fullName}
              </Typography>
              <Typography variant="caption" sx={{ opacity: 0.9 }}>
                Teacher
              </Typography>
            </Box>

            <Chip
              label="Teacher"
              size="small"
              sx={{
                bgcolor: "primary.light",
                color: "primary.contrastText",
                display: { xs: "none", sm: "inline-flex" },
              }}
            />

            {/* Hidden file input for avatar upload */}
            <input
              type="file"
              accept="image/*"
              ref={fileInputRef}
              onChange={handleAvatarSelected}
              style={{ display: "none" }}
            />

            {/* Clickable avatar with uploading overlay */}
            <Box sx={{ position: "relative" }}>
              <Avatar
                src={avatarUrl || undefined}
                sx={{
                  width: 36,
                  height: 36,
                  border: "2px solid rgba(255,255,255,0.85)",
                  boxShadow: 2,
                  cursor: uploadingAvatar ? "default" : "pointer",
                }}
                onClick={handleAvatarClick}
              >
                {!avatarUrl && fullName ? fullName.charAt(0) : null}
              </Avatar>
              {uploadingAvatar && (
                <Box
                  sx={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    bgcolor: "rgba(0,0,0,0.35)",
                    borderRadius: "50%",
                  }}
                >
                  <CircularProgress size={20} color="inherit" />
                </Box>
              )}
            </Box>
          </Stack>

          <Button
            color="inherit"
            startIcon={<LogoutIcon />}
            onClick={handleLogout}
            sx={{
              textTransform: "none",
              borderRadius: 999,
              px: 2,
              ml: { xs: 0.5, sm: 1.5 },
              border: "1px solid rgba(255,255,255,0.6)",
              fontSize: 13,
            }}
          >
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      {/* Reserve space for fixed AppBar */}
      <Toolbar />

      {/* ===================== COLLAPSIBLE SIDEBAR ===================== */}
      <Drawer anchor="left" open={open} onClose={toggleDrawer}>
        <Box
          sx={{
            width: 260,
            p: 2,
            background: "#f8fafc",
            height: "100%",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <Box sx={{ mb: 2, display: "flex", alignItems: "center", gap: 1.5 }}>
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
              <Typography
                variant="subtitle1"
                sx={{ fontWeight: 700, letterSpacing: 0.4 }}
              >
                {BRAND_NAME}
              </Typography>
              <Typography
                variant="caption"
                sx={{ color: "text.secondary", display: "block" }}
              >
                {school}
              </Typography>
            </Box>
          </Box>

          <Divider sx={{ mb: 2 }} />

          <List sx={{ flexGrow: 1 }}>
            <ListItemButton>
              <ListItemIcon sx={{ minWidth: 36 }}>
                <DashboardCustomizeIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText primary="Home" />
            </ListItemButton>

            <ListItemButton selected sx={{ borderRadius: 2, mt: 0.5 }}>
              <ListItemIcon sx={{ minWidth: 36 }}>
                <DashboardCustomizeIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText
                primary="Teacher Dashboard"
                primaryTypographyProps={{ fontWeight: 600 }}
              />
            </ListItemButton>

            <ListItemButton sx={{ borderRadius: 2, mt: 0.5 }}>
              <ListItemIcon sx={{ minWidth: 36 }}>
                <ClassIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText primary="Classes" />
            </ListItemButton>

            <ListItemButton sx={{ borderRadius: 2, mt: 0.5 }}>
              <ListItemIcon sx={{ minWidth: 36 }}>
                <EventNoteIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText primary="Calendar" />
            </ListItemButton>

            <ListItemButton sx={{ borderRadius: 2, mt: 0.5 }}>
              <ListItemIcon sx={{ minWidth: 36 }}>
                <PersonOutlineIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText primary="Profile" />
            </ListItemButton>
          </List>

          <Divider sx={{ mt: 2, mb: 1.5 }} />
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            Signed in as {fullName}
          </Typography>
        </Box>
      </Drawer>

      {/* ===================== MAIN CONTENT ===================== */}
      <Box sx={{ p: { xs: 3, md: 4 }, flexGrow: 1 }}>
        <Box sx={{ maxWidth: 1200, mx: "auto" }}>
          {/* PAGE TITLE + CONTEXT */}
          <Stack
            direction={{ xs: "column", md: "row" }}
            justifyContent="space-between"
            alignItems={{ xs: "flex-start", md: "center" }}
            spacing={2}
            sx={{ mb: 3 }}
          >
            <Box>
              <Typography variant="h4" sx={{ fontWeight: 700, mb: 0.5 }}>
                Teacher Dashboard
              </Typography>
              <Typography
                variant="body2"
                sx={{ color: "text.secondary", maxWidth: 520 }}
              >
                Overview of your classes, schedule, and upcoming tasks for{" "}
                {school}.
              </Typography>
            </Box>

            <Chip
              label="Today"
              icon={<CalendarMonthIcon />}
              variant="outlined"
              sx={{
                borderRadius: 999,
                fontSize: 13,
                px: 1,
              }}
            />
          </Stack>

          {/* QUICK ACTION BUTTONS */}
          <Box
            sx={{
              display: "flex",
              gap: 1.5,
              mb: 4,
              flexWrap: "wrap",
            }}
          >
            <Button
              variant="outlined"
              sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
            >
              My Full Calendar
            </Button>
            <Button
              variant="outlined"
              sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
            >
              Timetables
            </Button>
            <Button
              variant="contained"
              sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
            >
              Calendar
            </Button>
            <Button
              variant="outlined"
              sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
            >
              Units
            </Button>
            <Button
              variant="contained"
              color="success"
              sx={{ borderRadius: 999, px: 2.8, fontSize: 13 }}
            >
              Create New Task
            </Button>
          </Box>

          {/* ===================== GRID ===================== */}
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "3fr 2fr" },
              gap: 3,
            }}
          >
            {/* CALENDAR */}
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
                  Week view coming soon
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
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                  (day) => (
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
                  )
                )}

                {calendarDays.map((day, index) => {
                  const dateKey = day ? formatKey(year, month, day) : "";
                  const todaysTasks = tasks.filter((t) => t.date === dateKey);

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

                      {todaysTasks.map((task, i) => (
                        <Box
                          key={i}
                          sx={{
                            background: task.color,
                            fontSize: "0.7rem",
                            px: 1,
                            py: 0.3,
                            borderRadius: 999,
                            mb: 0.5,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {task.title}
                        </Box>
                      ))}
                    </Box>
                  );
                })}
              </Box>
            </Paper>

            {/* UPCOMING TASKS */}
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
                  label={`${upcomingCount} item${
                    upcomingCount === 1 ? "" : "s"
                  }`}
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
        </Box>
      </Box>

      {/* ===================== FOOTER ===================== */}
      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          fontSize: "0.85rem",
          color: "rgba(100, 116, 139, 0.9)",
          borderTop: (theme) => `1px solid ${theme.palette.divider}`,
          backgroundColor: "background.paper",
        }}
      >
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </Box>
  );
}
