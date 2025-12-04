import React, { useState, useEffect, useRef } from "react";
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
  Divider,
  TextField,
  InputAdornment,
  Button,
  Paper,
  CircularProgress,
  Avatar,
  Stack,
} from "@mui/material";

import MenuIcon from "@mui/icons-material/Menu";
import SearchIcon from "@mui/icons-material/Search";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import NotificationsIcon from "@mui/icons-material/Notifications";
import LogoutIcon from "@mui/icons-material/Logout";
import { useAuth } from "react-oidc-context";

const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

export default function GuardianDashboard() {
  const auth = useAuth();

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const guardianName = appUser?.full_name || "Guardian";
  const school = appUser?.school || "Your School";

  // ✅ avatar is state so it can update after upload
  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  // ✅ use guardian_id, NOT user_id
  const guardianId = appUser?.guardian_id;

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [guardian, setGuardian] = useState(null);
  const [children, setChildren] = useState([]);

  const toggleDrawer = () => setOpen(!open);


  // ---------- Logout (same behavior as before) ----------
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

  // === avatar upload handlers (same pattern as TeacherDashboard) ===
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

        // keep localStorage in sync so ALL dashboards see same avatar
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
      // reset input so selecting same file again still triggers change
      event.target.value = "";
    }
  };

  // =================== FETCH DATA ===================
  useEffect(() => {
    if (!guardianId) return;

    async function loadData() {
      try {
        const res = await fetch(
          `${process.env.REACT_APP_API_URL}/guardian/dashboard?guardian_id=${guardianId}`
        );
        const data = await res.json();

        if (res.ok) {
          setGuardian(data.guardian);
          setChildren(data.children);
        }
      } catch (err) {
        console.error("Guardian dashboard error:", err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [guardianId]);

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

  const firstChild = children[0] || {
    full_name: "No child assigned",
    class_name: "—",
    teacher_name: "—",
    subjects: [],
    attendance: { present: 0, absent: 0, late: 0 },
  };

  // =================== CALENDAR LOGIC ===================
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const calendarDays = [];
  const startOffset = firstDay.getDay();

  for (let i = 0; i < startOffset; i++) calendarDays.push(null);
  for (let d = 1; d <= lastDay.getDate(); d++) calendarDays.push(d);

  const formatKey = (y, m, d) => `${y}-${m + 1}-${d}`;

  // =================== HARD-CODED TASKS ===================
  const tasks = [
    { title: "Math Quiz", date: formatKey(year, month, 6), color: "#90caf9" },
    {
      title: "Biology Lab Report",
      date: formatKey(year, month, 9),
      color: "#ef9a9a",
    },
    {
      title: "English Reading Test",
      date: formatKey(year, month, 12),
      color: "#a5d6a7",
    },
    { title: "Field Trip", date: formatKey(year, month, 16), color: "#ffe082" },
    {
      title: "Computer Science Project",
      date: formatKey(year, month, 22),
      color: "#80cbc4",
    },
  ];

  return (
    <Box
      sx={{
        minHeight: "100vh",
        background: "linear-gradient(180deg,#f6f7fb 0%,#eef1f7 100%)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* ================= TOP NAVBAR ================= */}
      <AppBar
        position="fixed"
        elevation={0}
        sx={{ backgroundColor: "#1976d2", color: "#fff" }}
      >
        <Toolbar sx={{ display: "flex", gap: 2 }}>
          <IconButton color="inherit" onClick={toggleDrawer}>
            <MenuIcon />
          </IconButton>

          <Typography variant="h6" sx={{ flexGrow: 1, fontWeight: 600 }}>
            {school}
          </Typography>

          <TextField
            placeholder="Search"
            size="small"
            sx={{ width: 260, background: "#fff", borderRadius: 999 }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />

          <IconButton color="inherit">
            <CalendarMonthIcon />
          </IconButton>

          <IconButton color="inherit">
            <NotificationsIcon />
          </IconButton>

          <Stack direction="row" spacing={1.5} alignItems="center">
            <Typography variant="body2" sx={{ fontWeight: 500 }}>
              {guardianName}
            </Typography>

            {/* Hidden file input for avatar upload */}
            <input
              type="file"
              accept="image/*"
              ref={fileInputRef}
              onChange={handleAvatarSelected}
              style={{ display: "none" }}
            />

            {/* Clickable avatar with uploading overlay (same UX as teacher) */}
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
                {!avatarUrl && guardianName
                  ? guardianName.charAt(0)
                  : null}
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
            sx={{ textTransform: "none", borderRadius: 999, px: 2, ml: 1 }}
          >
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      <Toolbar />

      {/* ================= SIDE NAV ================= */}
      <Drawer anchor="left" open={open} onClose={toggleDrawer}>
        <Box sx={{ width: 260, p: 2, background: "#f8fafc", height: "100%" }}>
          <Typography variant="h6" sx={{ mb: 2, fontWeight: 700 }}>
            {school}
          </Typography>

          <Divider sx={{ mb: 2 }} />

          <List>
            <ListItemButton>
              <ListItemText primary="Home" />
            </ListItemButton>
            <ListItemButton selected sx={{ borderRadius: 2 }}>
              <ListItemText primary="Guardian Dashboard" />
            </ListItemButton>
            <ListItemButton>
              <ListItemText primary="My Child" />
            </ListItemButton>
            <ListItemButton>
              <ListItemText primary="Calendar" />
            </ListItemButton>
            <ListItemButton>
              <ListItemText primary="Profile" />
            </ListItemButton>
          </List>
        </Box>
      </Drawer>

      {/* ================= MAIN CONTENT ================= */}
      <Box sx={{ p: 4, flexGrow: 1 }}>
        <Box sx={{ maxWidth: 1200, mx: "auto" }}>
          <Typography variant="h4" sx={{ fontWeight: 700, mb: 1 }}>
            Guardian Dashboard
          </Typography>

          <Typography variant="body2" sx={{ color: "text.secondary", mb: 3 }}>
            Welcome, {guardian?.full_name}. Below is an overview of{" "}
            <strong>{firstChild.full_name}</strong> in{" "}
            <strong>{firstChild.class_name}</strong>{" "}
            <strong>{firstChild.teachers?.[0] || "—"}</strong>'s Homeroom.
          </Typography>

          {/* ================= BUTTONS ================= */}
          <Box sx={{ display: "flex", gap: 2, mb: 4 }}>
            <Button variant="outlined" sx={{ borderRadius: 999, px: 2.5 }}>
              My Full Calendar
            </Button>
            <Button variant="contained" sx={{ borderRadius: 999, px: 2.5 }}>
              Calendar
            </Button>
            <Button variant="outlined" sx={{ borderRadius: 999, px: 2.5 }}>
              Events
            </Button>
          </Box>

          {/* ================= GRID ================= */}
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "3fr 2fr" },
              gap: 3,
            }}
          >
            {/* ================= CALENDAR ================= */}
            <Paper
              elevation={0}
              sx={{
                p: 2.5,
                borderRadius: 3,
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226,232,240,0.9)",
              }}
            >
              <Typography
                variant="h6"
                sx={{ mb: 2, fontWeight: 600, textAlign: "center" }}
              >
                {today.toLocaleString("default", { month: "long" })} {year}
              </Typography>

              <Box
                sx={{
                  border: "1px solid #e5e7eb",
                  borderRadius: 2,
                  overflow: "hidden",
                  display: "grid",
                  gridTemplateColumns: "repeat(7, 1fr)",
                }}
              >
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <Box
                    key={d}
                    sx={{
                      textAlign: "center",
                      py: 1,
                      fontWeight: 600,
                      background: "#f9fafb",
                      borderRight: "1px solid #e5e7eb",
                      borderBottom: "1px solid #e5e7eb",
                    }}
                  >
                    {d}
                  </Box>
                ))}

                {calendarDays.map((day, i) => {
                  const dateKey = day ? formatKey(year, month, day) : "";
                  const todaysTasks = tasks.filter((t) => t.date === dateKey);

                  return (
                    <Box
                      key={i}
                      sx={{
                        p: 1,
                        minHeight: 80,
                        background: day ? "#fff" : "#f9fafb",
                        borderRight: "1px solid #e5e7eb",
                        borderBottom: "1px solid #e5e7eb",
                      }}
                    >
                      <Typography sx={{ fontSize: "0.8rem", fontWeight: 600 }}>
                        {day || ""}
                      </Typography>

                      {todaysTasks.map((task, idx) => (
                        <Box
                          key={idx}
                          sx={{
                            background: task.color,
                            fontSize: "0.7rem",
                            px: 1,
                            py: 0.3,
                            mt: 0.5,
                            borderRadius: 999,
                            whiteSpace: "nowrap",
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

            {/* ================= RIGHT PANEL ================= */}
            <Paper
              elevation={0}
              sx={{
                p: 2.5,
                borderRadius: 3,
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226,232,240,0.9)",
              }}
            >
              <Typography variant="h6" sx={{ mb: 2, fontWeight: 600 }}>
                {firstChild.full_name} – Details
              </Typography>

              {/* ================= SUBJECTS ================= */}
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
                Subjects
              </Typography>

              {firstChild.subjects.length === 0 ? (
                <Typography sx={{ color: "text.secondary", mb: 2 }}>
                  No subjects assigned.
                </Typography>
              ) : (
                firstChild.subjects.map((subj, idx) => (
                  <Paper
                    key={idx}
                    elevation={0}
                    sx={{
                      p: 1,
                      mb: 1,
                      borderRadius: 2,
                      background: "#f7f9fc",
                      border: "1px solid #e5e7eb",
                    }}
                  >
                    {subj}
                  </Paper>
                ))
              )}

              {/* ================= ATTENDANCE ================= */}
              <Typography
                variant="subtitle1"
                sx={{ fontWeight: 600, mt: 3, mb: 1 }}
              >
                Attendance
              </Typography>

              <Paper
                elevation={0}
                sx={{
                  p: 2,
                  borderRadius: 2,
                  border: "1px solid #e5e7eb",
                  background: "#f7f9fc",
                }}
              >
                <Typography>
                  Present: {firstChild.attendance?.present}
                </Typography>
                <Typography>Absent: {firstChild.attendance?.absent}</Typography>
                <Typography>Late: {firstChild.attendance?.late}</Typography>
              </Paper>
            </Paper>
          </Box>
        </Box>
      </Box>

      {/* ================= FOOTER ================= */}
      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          color: "rgba(100, 116, 139, 0.9)",
          fontSize: "0.85rem",
        }}
      >
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </Box>
  );
}
