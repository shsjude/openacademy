// C:\Users\otunb\openacademy\client\src\components\TeacherTopBar.jsx
import React, { useMemo, useState, useEffect } from "react";
import {
  AppBar,
  Toolbar,
  Typography,
  Box,
  IconButton,
  TextField,
  InputAdornment,
  Button,
  Avatar,
  Chip,
  Badge,
  Stack,
  CircularProgress,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import MenuIcon from "@mui/icons-material/Menu";
import SearchIcon from "@mui/icons-material/Search";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import NotificationsIcon from "@mui/icons-material/Notifications";
import LogoutIcon from "@mui/icons-material/Logout";
import SchoolIcon from "@mui/icons-material/School";

function TeacherTopBar({
  brandName,
  school,
  fullName,
  roleLabel = "Teacher",
  upcomingCount = 0,
  avatarUrl,
  uploadingAvatar,
  fileInputRef,
  onAvatarClick,
  onAvatarSelected,
  onLogout,
  onCalendarClick,

  // existing behavior
  onSearchChange,

  // optional
  searchValue, // controlled value (optional)
  onSearchSubmit, // called on Enter (optional)

  sidebarMobileOpen, // (kept for compatibility; not used here)
  onToggleSidebar,
}) {
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));

  const [localSearch, setLocalSearch] = useState("");

  const isControlled = useMemo(
    () => typeof searchValue === "string",
    [searchValue]
  );

  useEffect(() => {
    if (isControlled) return;
  }, [isControlled]);

  const value = isControlled ? searchValue : localSearch;

  return (
    <AppBar
      position="fixed"
      elevation={3}
      color="primary"
      sx={{
        zIndex: (t) => t.zIndex.drawer + 1,
        background:
          "linear-gradient(90deg, rgba(30,64,175,0.98), rgba(37,99,235,0.98))",
      }}
    >
      <Toolbar sx={{ display: "flex", gap: 2 }}>
        {!isMdUp && (
          <IconButton
            color="inherit"
            edge="start"
            onClick={onToggleSidebar}
            sx={{ mr: 1 }}
          >
            <MenuIcon />
          </IconButton>
        )}

        <Stack
          direction="row"
          alignItems="center"
          spacing={1.5}
          sx={{ flexGrow: 1, minWidth: 0 }}
        >
          <Avatar
            sx={{
              width: 36,
              height: 36,
              bgcolor: "common.white",
              color: "primary.main",
              boxShadow: 2,
            }}
          >
            <SchoolIcon />
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="h6"
              noWrap
              sx={{ fontWeight: 600, letterSpacing: 0.3, lineHeight: 1.1 }}
            >
              {brandName}
            </Typography>
            <Typography
              variant="caption"
              noWrap
              sx={{ opacity: 0.85, display: "block" }}
            >
              {school} • Teacher Workspace
            </Typography>
          </Box>
        </Stack>

        <Box
          sx={{
            flexShrink: 0,
            mx: { xs: 0, md: 2 },
            display: { xs: "none", sm: "block" },
          }}
        >
          <TextField
            variant="outlined"
            placeholder="Search students..."
            size="small"
            value={value}
            onChange={(e) => {
              const v = e.target.value;
              if (!isControlled) setLocalSearch(v);

              if (typeof onSearchChange === "function") {
                onSearchChange(e);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const v = (value || "").trim();
                if (typeof onSearchSubmit === "function") {
                  onSearchSubmit(v);
                }
              }
            }}
            sx={{
              width: { sm: 260, md: 320 },
              background: "#ffffff",
              borderRadius: 999,
              "& .MuiOutlinedInput-root": {
                height: 38,
                borderRadius: 999,
                transition: (t) =>
                  t.transitions.create("box-shadow", {
                    duration: t.transitions.duration.shorter,
                  }),
                "&:hover": {
                  boxShadow: "0 0 0 1px rgba(59,130,246,0.4)",
                },
                "&.Mui-focused": {
                  boxShadow: "0 0 0 2px rgba(59,130,246,0.6)",
                },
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
        </Box>

        <IconButton
          color="inherit"
          sx={{ display: { xs: "none", sm: "flex" } }}
          onClick={onCalendarClick}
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

        <Stack direction="row" spacing={1.5} alignItems="center">
          <Box
            sx={{
              textAlign: "right",
              display: { xs: "none", sm: "block" },
              maxWidth: 180,
            }}
          >
            <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap title={fullName}>
              {fullName}
            </Typography>
            <Typography variant="caption" sx={{ opacity: 0.9 }}>
              {roleLabel}
            </Typography>
          </Box>

          <Chip
            label={roleLabel}
            size="small"
            sx={{
              bgcolor: "primary.light",
              color: "primary.contrastText",
              display: { xs: "none", sm: "inline-flex" },
            }}
          />

          <input
            type="file"
            accept="image/*"
            ref={fileInputRef}
            onChange={onAvatarSelected}
            style={{ display: "none" }}
          />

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
              onClick={onAvatarClick}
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

          <Button
            color="inherit"
            startIcon={<LogoutIcon />}
            onClick={onLogout}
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
        </Stack>
      </Toolbar>
    </AppBar>
  );
}

export default TeacherTopBar;
