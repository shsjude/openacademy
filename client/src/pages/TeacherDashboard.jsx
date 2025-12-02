//client\src\pages\TeacherDashboard.jsx
import React, { useState } from "react";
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
} from "@mui/material";

import MenuIcon from "@mui/icons-material/Menu";
import SearchIcon from "@mui/icons-material/Search";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import NotificationsIcon from "@mui/icons-material/Notifications";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import LogoutIcon from "@mui/icons-material/Logout";

export default function TeacherDashboard() {
  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "Teacher";
  const school = appUser?.school || "Your School";

  const [open, setOpen] = useState(false);
  const toggleDrawer = () => setOpen(!open);

  const handleLogout = () => {
    localStorage.removeItem("app_user");
    window.location.href = "/login";
  };

  // ===================== CALENDAR LOGIC =====================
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

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        background: "linear-gradient(180deg, #f6f7fb 0%, #eef1f7 100%)",
      }}
    >
      {/* ===================== TOP NAVBAR (SOLID COLOR) ===================== */}
      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          backgroundColor: "#1976d2",
          color: "#ffffff",
        }}
      >
        <Toolbar sx={{ display: "flex", gap: 2 }}>
          <IconButton edge="start" color="inherit" onClick={toggleDrawer}>
            <MenuIcon />
          </IconButton>

          <Typography
            variant="h6"
            sx={{ flexGrow: 1, fontWeight: 600, letterSpacing: 0.3 }}
          >
            {school}
          </Typography>

          <TextField
            variant="outlined"
            placeholder="Search"
            size="small"
            sx={{
              width: 280,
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

          <IconButton color="inherit">
            <CalendarMonthIcon />
          </IconButton>

          <IconButton color="inherit">
            <NotificationsIcon />
          </IconButton>

          <Typography
            variant="body2"
            sx={{
              mx: 1,
              fontWeight: 500,
              display: { xs: "none", sm: "block" },
            }}
          >
            {fullName}
          </Typography>

          <IconButton color="inherit">
            <AccountCircleIcon />
          </IconButton>

          <Button
            color="inherit"
            startIcon={<LogoutIcon />}
            onClick={handleLogout}
            sx={{
              textTransform: "none",
              borderRadius: 999,
              px: 2,
              border: "1px solid rgba(255,255,255,0.6)",
            }}
          >
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      <Toolbar />

      {/* ===================== COLLAPSIBLE SIDEBAR ===================== */}
      <Drawer anchor="left" open={open} onClose={toggleDrawer}>
        <Box
          sx={{
            width: 260,
            p: 2,
            background: "#f8fafc",
            height: "100%",
          }}
        >
          <Typography
            variant="h6"
            sx={{ mb: 2, fontWeight: 700, letterSpacing: 0.4 }}
          >
            {school}
          </Typography>

          <Divider sx={{ mb: 2 }} />

          <List>
            <ListItemButton>
              <ListItemText primary="Home" />
            </ListItemButton>

            <ListItemButton selected sx={{ borderRadius: 2 }}>
              <ListItemText primary="Teacher Dashboard" />
            </ListItemButton>

            <ListItemButton>
              <ListItemText primary="Classes" />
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

      {/* ===================== MAIN CONTENT ===================== */}
      <Box sx={{ p: 4, flexGrow: 1 }}>
        <Box sx={{ maxWidth: 1200, mx: "auto" }}>
          {/* PAGE TITLE */}
          <Typography variant="h4" sx={{ fontWeight: 700, mb: 1 }}>
            Teacher Dashboard
          </Typography>
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 3 }}>
            Overview of your classes, schedule and upcoming tasks.
          </Typography>

          {/* BUTTONS */}
          <Box sx={{ display: "flex", gap: 2, mb: 4, flexWrap: "wrap" }}>
            <Button variant="outlined" sx={{ borderRadius: 999, px: 2.5 }}>
              My Full Calendar
            </Button>
            <Button variant="outlined" sx={{ borderRadius: 999, px: 2.5 }}>
              Timetables
            </Button>
            <Button variant="contained" sx={{ borderRadius: 999, px: 2.5 }}>
              Calendar
            </Button>
            <Button variant="outlined" sx={{ borderRadius: 999, px: 2.5 }}>
              Units
            </Button>
            <Button
              variant="contained"
              color="success"
              sx={{ borderRadius: 999, px: 2.5 }}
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
              elevation={0}
              sx={{
                p: 2.5,
                borderRadius: 3,
                width: "100%",
                maxWidth: 780,
                mx: "auto",
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226, 232, 240, 0.9)",
                boxShadow: "0 18px 45px rgba(15, 23, 42, 0.08)",
              }}
            >
              <Typography
                variant="h6"
                sx={{
                  mb: 2,
                  fontWeight: 600,
                  textAlign: "center",
                }}
              >
                {today.toLocaleString("default", { month: "long" })} {year}
              </Typography>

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
                        minHeight: 76,
                        p: 1,
                        textAlign: "left",
                        background: day ? "#ffffff" : "#f9fafb",
                        borderRight: "1px solid #e5e7eb",
                        borderBottom: "1px solid #e5e7eb",
                      }}
                    >
                      <Typography
                        sx={{
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          mb: 0.5,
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
              elevation={0}
              sx={{
                p: 2.5,
                borderRadius: 3,
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226,232,240,0.9)",
                boxShadow: "0 18px 45px rgba(15,23,42,0.08)",
              }}
            >
              <Typography variant="h6" sx={{ mb: 2, fontWeight: 600 }}>
                Upcoming Tasks
              </Typography>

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
                    borderLeft: `5px solid ${task.color}`,
                    background: "linear-gradient(135deg,#fff,#f9fafb)",
                    boxShadow: "0 10px 25px rgba(15,23,42,0.08)",
                  }}
                >
                  <Box>
                    <Typography sx={{ fontWeight: 600 }}>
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
                    sx={{ textTransform: "none", fontSize: "0.75rem" }}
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
          mt: 3,
        }}
      >
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </Box>
  );
}
