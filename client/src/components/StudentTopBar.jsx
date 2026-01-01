//C:\Users\otunb\openacademy\client\src\components\StudentTopBar.jsx
import React, {useCallback, useEffect, useMemo, useRef, useState} from "react";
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
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import HomeIcon from "@mui/icons-material/Home";
const DEFAULT_API_ORIGIN =
  process.env.REACT_APP_API_URL ||
  process.env.REACT_APP_API_ORIGIN ||
  "http://localhost:3001";

function normalizeOrigin(origin) {
  const s = String(origin || DEFAULT_API_ORIGIN || "").trim();
  return s.replace(/\/$/, "");
}

/**
 * Try to find an OIDC token (id_token or access_token) from local/session storage.
 * This keeps the unread dot working globally even on pages that don't wire auth into the top bar.
 */
function readOidcTokenFromStorage() {
  const storages = [window?.localStorage, window?.sessionStorage].filter(Boolean);
  for (const store of storages) {
    try {
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (!key || !String(key).startsWith("oidc.user:")) continue;
        const raw = store.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);

        const idToken =
          (parsed && typeof parsed.id_token === "string" && parsed.id_token) ||
          (parsed && typeof parsed.idToken === "string" && parsed.idToken) ||
          "";
        if (idToken) return idToken;

        const accessToken =
          (parsed && typeof parsed.access_token === "string" && parsed.access_token) ||
          (parsed && typeof parsed.accessToken === "string" && parsed.accessToken) ||
          "";
        if (accessToken) return accessToken;
      }
    } catch {
      // ignore per-store parse/key errors
    }
  }
  return "";
}

function resolveMaybeRelativeUrl(pathOrUrl, origin) {
  const s = String(pathOrUrl || "").trim();
  if (!s) return "";
  if (s.startsWith("http://") || s.startsWith("https://") || s.startsWith("data:")) return s;
  const base = normalizeOrigin(origin);
  if (s.startsWith("/")) return `${base}${s}`;
  return `${base}/${s}`;
}

/**
 * StudentTopBar
 *
 * Updates:
 * - Removes redundant role text under the name (role shown only as a badge chip).
 * - Removes Search UI and Calendar icon (per request).
 * - Adds a Home icon button that routes to the dashboard (default: /student/dashboard).
 * - Makes avatar reliably show by:
 *    - trimming avatarUrl
 *    - adding imgProps referrerPolicy
 *    - providing safe defaults for fileInputRef + onAvatarClick (clicking avatar opens file picker)
 */
function StudentTopBar({
  brandName,
  school,
  fullName,

  // Role
  roleLabel = "Student",

  // Counters
  upcomingCount = 0,

  // Avatar
  avatarUrl,
  uploadingAvatar,
  fileInputRef,
  onAvatarClick,
  onAvatarSelected,

  // Actions
  onLogout,

  // Messages
  messagesUnreadCount = 0,
  onMessagesClick,
  messagesPath = "/student/messages",

  // Messages (global polling)
  apiOrigin,
  authHeaders,
  messagesUnreadEndpoint = "/student/messages/unread-count",
  messagePollIntervalMs = 12000,
  disableMessagePolling = false,

  // Home / Dashboard navigation
  homePath = "/student/dashboard",
  onHomeClick,

  // Sidebar controls (kept for compatibility)
  sidebarMobileOpen, // eslint-disable-line no-unused-vars
  onToggleSidebar,
}) {
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const navigate = useNavigate();

  // Safe ref so Avatar click can open a file dialog even if parent didn't pass one.
  const internalFileRef = useRef(null);
  const effectiveFileRef = fileInputRef || internalFileRef;

  // If caller doesn't provide an avatar click handler, default to opening the file picker.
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

  const handleMessagesClick = useCallback(() => {
    if (typeof onMessagesClick === "function") {
      onMessagesClick();
      return;
    }
    navigate(messagesPath);
  }, [navigate, messagesPath, onMessagesClick]);

  const handleHomeClick = useCallback(() => {
    if (typeof onHomeClick === "function") {
      onHomeClick();
      return;
    }
    navigate(homePath);
  }, [navigate, homePath, onHomeClick]);

  const safeAvatarUrl = useMemo(() => {
    const s = typeof avatarUrl === "string" ? avatarUrl.trim() : "";
    if (!s) return undefined;
    // Support relative avatar paths ("/uploads/...") while preserving absolute URLs.
    return resolveMaybeRelativeUrl(s, apiOrigin);
  }, [avatarUrl, apiOrigin]);


  const [polledUnreadCount, setPolledUnreadCount] = useState(0);

  const effectiveMessagesUnreadCount = useMemo(() => {
    const a = Number(messagesUnreadCount || 0);
    const b = Number(polledUnreadCount || 0);
    // Use the higher value so a page passing 0 doesn't hide real unread state.
    return Math.max(a, b);
  }, [messagesUnreadCount, polledUnreadCount]);

  // Global unread polling so the red dot shows on *any* page where StudentTopBar is mounted.
  useEffect(() => {
    if (disableMessagePolling) return undefined;

    const origin = normalizeOrigin(apiOrigin);
    const endpoint = String(messagesUnreadEndpoint || "").trim();
    if (!origin || !endpoint) return undefined;

    let cancelled = false;
    let timerId = null;

    const tick = async () => {
      try {
        const token = readOidcTokenFromStorage();
        const baseHeaders = (authHeaders && typeof authHeaders === "object" ? authHeaders : {}) || {};
        const hasAuthHeader = !!(baseHeaders.Authorization || baseHeaders.authorization);
        const headers = {
          "Content-Type": "application/json",
          ...baseHeaders,
          ...(hasAuthHeader ? {} : token ? { Authorization: `Bearer ${token}` } : {}),
        };

        const url = resolveMaybeRelativeUrl(endpoint, origin);
        const res = await fetch(url, { method: "GET", headers, cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (cancelled) return;

        const c = Number(data?.count ?? data?.unreadCount ?? data?.unread_count ?? 0);
        if (Number.isFinite(c)) setPolledUnreadCount(c);
      } catch {
        // ignore polling errors
      }
    };

    const schedule = () => {
      if (timerId) clearInterval(timerId);
      timerId = setInterval(tick, Number(messagePollIntervalMs || 12000));
    };

    // Run immediately + on interval
    tick();
    schedule();

    // Refresh quickly when tab becomes visible or regains focus
    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    const onFocus = () => tick();

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      if (timerId) clearInterval(timerId);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
  }, [apiOrigin, authHeaders, disableMessagePolling, messagePollIntervalMs, messagesUnreadEndpoint]);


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
            onClick={onToggleSidebar}
            sx={{ mr: 0.5 }}
            aria-label="Open menu"
          >
            <MenuIcon />
          </IconButton>
        )}

        {/* Brand block (shrink-safe) */}
        <Stack
          direction="row"
          alignItems="center"
          spacing={{ xs: 1, sm: 1.5 }}
          sx={{
            flexGrow: 1,
            minWidth: 0,
            overflow: "hidden",
          }}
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
          </Box>
        </Stack>

        {/* Home */}
        <IconButton color="inherit" onClick={handleHomeClick} aria-label="Home" title="Dashboard">
          <HomeIcon />
        </IconButton>

        {/* Messages */}
        <IconButton
          color="inherit"
          onClick={handleMessagesClick}
          aria-label="Messages"
          title="Messages"
        >
          <Badge
            color="error"
            variant="dot"
            overlap="circular"
            invisible={Number(effectiveMessagesUnreadCount || 0) === 0}
          >
            <MailOutlineIcon />
          </Badge>
        </IconButton>

        {/* Notifications */}
        <IconButton color="inherit" aria-label="Notifications" title="Notifications">
          <Badge color="error" variant="dot" overlap="circular" invisible={upcomingCount === 0}>
            <NotificationsIcon />
          </Badge>
        </IconButton>

        {/* Right side: user + role badge + avatar + logout */}
        <Stack
          direction="row"
          spacing={{ xs: 0.75, sm: 1.25 }}
          alignItems="center"
          sx={{ flexShrink: 0 }}
        >
          {/* Name (hide on xs) */}
          <Box
            sx={{
              textAlign: "right",
              display: { xs: "none", sm: "block" },
              maxWidth: 240,
            }}
          >
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap title={fullName}>
              {fullName}
            </Typography>
          </Box>

          {/* Role badge chip (matches "School Admin" style) */}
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
              {!safeAvatarUrl && fullName ? String(fullName).trim().charAt(0) : null}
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

export default StudentTopBar;