// C:\Users\otunb\openacademy\client\src\components\GuardianTopBar.jsx
import React, { useCallback, useMemo, useRef } from "react";
import {
  AppBar,
  Toolbar,
  Typography,
  Box,
  IconButton,
  Button,
  Avatar,
  Chip,
  Badge,
  Stack,
  CircularProgress,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import { useNavigate } from "react-router-dom";

import MenuIcon from "@mui/icons-material/Menu";
import NotificationsIcon from "@mui/icons-material/Notifications";
import LogoutIcon from "@mui/icons-material/Logout";
import SchoolIcon from "@mui/icons-material/School";
import HomeIcon from "@mui/icons-material/Home";
import MailOutlineIcon from "@mui/icons-material/MailOutline";

const DEFAULT_API_ORIGIN =
  process.env.REACT_APP_API_URL || process.env.REACT_APP_API_ORIGIN || "http://localhost:3001";

function normalizeOrigin(origin) {
  const s = String(origin || DEFAULT_API_ORIGIN || "").trim();
  return s.replace(/\/$/, "");
}

function resolveMaybeRelativeUrl(pathOrUrl, origin) {
  const s = String(pathOrUrl || "").trim();
  if (!s) return "";
  if (s.startsWith("http://") || s.startsWith("https://") || s.startsWith("data:")) return s;
  const base = normalizeOrigin(origin);
  if (s.startsWith("/")) return `${base}${s}`;
  return `${base}/${s}`;
}

function initialsFromName(name) {
  const s = String(name || "").trim();
  if (!s) return "?";
  const parts = s.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0][0]?.toUpperCase() || "?";
  return `${(parts[0][0] || "")}${(parts[parts.length - 1][0] || "")}`.toUpperCase();
}

function GuardianTopBar({
  brandName = "SkoolHarbor",
  school = "",
  fullName = "Guardian",
  roleLabel = "Guardian",

  // Counts
  upcomingCount = 0,
  unreadMessages = 0,

  // Avatar
  avatarUrl,
  uploadingAvatar = false,
  fileInputRef,
  onAvatarClick,
  onAvatarSelected,

  // Actions
  onLogout,

  // Navigation
  homePath = "/guardian/dashboard",
  messagesPath = "/guardian/dashboard?view=messages",
  onHomeClick,
  onMessagesClick,

  // Sidebar controls
  onToggleSidebar, // preferred
  onOpenSidebar, // backwards-compatible
}) {
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const navigate = useNavigate();

  const internalFileRef = useRef(null);
  const effectiveFileRef = fileInputRef || internalFileRef;

  const handleAvatarClick = useCallback(() => {
    if (typeof onAvatarClick === "function") {
      onAvatarClick();
      return;
    }
    const el = effectiveFileRef?.current;
    if (el && typeof el.click === "function") el.click();
  }, [effectiveFileRef, onAvatarClick]);

  const handleAvatarSelected = useCallback(
    (e) => {
      if (typeof onAvatarSelected === "function") onAvatarSelected(e);
    },
    [onAvatarSelected]
  );

  const handleHomeClick = useCallback(() => {
    if (typeof onHomeClick === "function") return onHomeClick();
    navigate(homePath);
  }, [navigate, homePath, onHomeClick]);

  const handleMessagesClick = useCallback(() => {
    if (typeof onMessagesClick === "function") return onMessagesClick();
    navigate(messagesPath);
  }, [navigate, messagesPath, onMessagesClick]);

  const safeAvatarUrl = useMemo(() => {
    const s = typeof avatarUrl === "string" ? avatarUrl.trim() : "";
    if (!s) return undefined;
    return resolveMaybeRelativeUrl(s, DEFAULT_API_ORIGIN);
  }, [avatarUrl]);

  const initials = useMemo(() => initialsFromName(fullName), [fullName]);

  const openSidebar = useCallback(() => {
    if (typeof onToggleSidebar === "function") return onToggleSidebar();
    if (typeof onOpenSidebar === "function") return onOpenSidebar();
  }, [onToggleSidebar, onOpenSidebar]);

  return (
    <AppBar
      position="fixed"
      elevation={3}
      color="primary"
      sx={{
        zIndex: (t) => t.zIndex.drawer + 1,
        background: "linear-gradient(90deg, rgba(30,64,175,0.98), rgba(37,99,235,0.98))",
      }}
    >
      <Toolbar
        sx={{
          display: "flex",
          gap: { xs: 1, sm: 2 },
          px: { xs: 1, sm: 2 },
          minHeight: { xs: 56, sm: 64 },
        }}
      >
        {/* Left: hamburger (mobile) */}
        {!isMdUp && (
          <IconButton
            color="inherit"
            edge="start"
            onClick={openSidebar}
            sx={{ mr: 0.5 }}
            aria-label="Open menu"
          >
            <MenuIcon />
          </IconButton>
        )}

        {/* Brand */}
        <Stack
          direction="row"
          alignItems="center"
          spacing={{ xs: 1, sm: 1.5 }}
          sx={{ flexGrow: 1, minWidth: 0, overflow: "hidden" }}
        >
          <Avatar
            sx={{
              width: { xs: 34, sm: 36 },
              height: { xs: 34, sm: 36 },
              bgcolor: "common.white",
              color: "primary.main",
              boxShadow: 2,
              flex: "0 0 auto",
            }}
          >
            <SchoolIcon fontSize="small" />
          </Avatar>

          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="h6"
              noWrap
              sx={{
                fontWeight: 700,
                letterSpacing: 0.2,
                lineHeight: 1.1,
                fontSize: { xs: 15.5, sm: 18 },
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
              title={brandName}
            >
              {brandName}
            </Typography>

            {school ? (
              <Typography
                variant="caption"
                noWrap
                sx={{
                  opacity: 0.85,
                  display: "block",
                  fontSize: { xs: 11.5, sm: 12.25 },
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                title={school}
              >
                {school}
              </Typography>
            ) : null}
          </Box>
        </Stack>

        {/* Home */}
        <IconButton color="inherit" onClick={handleHomeClick} aria-label="Home" title="Overview">
          <HomeIcon />
        </IconButton>

        {/* Mail (replaces search bar) */}
        <IconButton color="inherit" onClick={handleMessagesClick} aria-label="Messages" title="Messages">
          <Badge badgeContent={Number(unreadMessages || 0)} color="error">
            <MailOutlineIcon />
          </Badge>
        </IconButton>

        {/* Notifications */}
        <IconButton color="inherit" aria-label="Notifications" title="Notifications">
          <Badge color="error" variant="dot" overlap="circular" invisible={Number(upcomingCount || 0) === 0}>
            <NotificationsIcon />
          </Badge>
        </IconButton>

        {/* Right: user + role + avatar + logout */}
        <Stack direction="row" spacing={{ xs: 0.75, sm: 1.25 }} alignItems="center" sx={{ flexShrink: 0 }}>
          {/* Name (hide on xs) */}
          <Box sx={{ textAlign: "right", display: { xs: "none", sm: "block" }, maxWidth: 240 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap title={fullName}>
              {fullName}
            </Typography>
          </Box>

          {/* Role chip */}
          <Chip
            icon={<SchoolIcon sx={{ color: "inherit" }} />}
            label={roleLabel}
            size="small"
            sx={{
              bgcolor: "rgba(255,255,255,0.18)",
              color: "primary.contrastText",
              border: "1px solid rgba(255,255,255,0.45)",
              display: { xs: "none", sm: "inline-flex" },
              fontWeight: 800,
              "& .MuiChip-icon": { color: "inherit" },
            }}
          />

          <input
            type="file"
            accept="image/*"
            ref={effectiveFileRef}
            onChange={handleAvatarSelected}
            style={{ display: "none" }}
          />

          {/* Avatar */}
          <Box sx={{ position: "relative" }}>
            <Avatar
              src={safeAvatarUrl}
              imgProps={{ referrerPolicy: "no-referrer" }}
              sx={{
                width: { xs: 34, sm: 36 },
                height: { xs: 34, sm: 36 },
                border: "2px solid rgba(255,255,255,0.85)",
                boxShadow: 2,
                cursor: uploadingAvatar ? "default" : "pointer",
              }}
              onClick={uploadingAvatar ? undefined : handleAvatarClick}
            >
              {!safeAvatarUrl ? initials : null}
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

          {/* Logout: icon-only on xs, full button on sm+ */}
          <Box sx={{ display: { xs: "none", sm: "block" } }}>
            <Button
              color="inherit"
              startIcon={<LogoutIcon />}
              onClick={onLogout}
              sx={{
                textTransform: "none",
                borderRadius: 999,
                px: 2,
                ml: { xs: 0.5, sm: 1.25 },
                border: "1px solid rgba(255,255,255,0.6)",
                fontSize: 13,
                whiteSpace: "nowrap",
              }}
            >
              Logout
            </Button>
          </Box>

          <IconButton
            color="inherit"
            onClick={onLogout}
            aria-label="Logout"
            sx={{
              display: { xs: "flex", sm: "none" },
              border: "1px solid rgba(255,255,255,0.35)",
              borderRadius: 2,
            }}
          >
            <LogoutIcon fontSize="small" />
          </IconButton>
        </Stack>
      </Toolbar>
    </AppBar>
  );
}

export default GuardianTopBar;
