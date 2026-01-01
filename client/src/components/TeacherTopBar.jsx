// C:\Users\otunb\openacademy\client\src\components\TeacherTopBar.jsx
import React, { useMemo, useState, useEffect, useCallback, useRef } from "react";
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

import { useNavigate } from "react-router-dom";

import MenuIcon from "@mui/icons-material/Menu";
import SearchIcon from "@mui/icons-material/Search";
import HomeIcon from "@mui/icons-material/Home";
import NotificationsIcon from "@mui/icons-material/Notifications";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import LogoutIcon from "@mui/icons-material/Logout";
import SchoolIcon from "@mui/icons-material/School";

const API_ORIGIN =
  process.env.REACT_APP_API_URL ||
  process.env.REACT_APP_API_ORIGIN ||
  "http://localhost:3001";

function toApiUrl(pathOrUrl) {
  const s = String(pathOrUrl || "");
  if (!s) return s;
  if (s.startsWith("http://") || s.startsWith("https://")) return s;
  if (s.startsWith("/")) return `${API_ORIGIN}${s}`;
  return `${API_ORIGIN}/${s}`;
}



/**
 * Try to find an OIDC token (id_token or access_token) from local/session storage.
 * This mirrors StudentTopBar so the unread dot works globally even if authHeaders isn't wired in.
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
  // Home / Dashboard navigation
  onHomeClick,
  homePath = "/teacher/dashboard",

  onMessagesClick = () => {},
  unreadMessagesCount = 0,
  authHeaders,
  messagesUnreadUrl, // optional override: full url or path to unread-count endpoint
  messagesPollIntervalMs = 15000,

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
  const isSmDown = useMediaQuery(theme.breakpoints.down("sm"));
  const navigate = useNavigate();

  const handleHomeClick = useCallback(() => {
    if (typeof onHomeClick === "function") {
      onHomeClick();
      return;
    }
    // Backwards-compat: if existing code wired calendar click, reuse it.
    if (typeof onCalendarClick === "function") {
      onCalendarClick();
      return;
    }
    if (homePath) navigate(homePath);
  }, [navigate, homePath, onHomeClick, onCalendarClick]); // ✅ mobile sizing

  const [localSearch, setLocalSearch] = useState("");
  const [liveUnreadCount, setLiveUnreadCount] = useState(Number(unreadMessagesCount || 0));
  const prevUnreadRef = useRef(Number(unreadMessagesCount || 0));

  const isControlled = useMemo(
    () => typeof searchValue === "string",
    [searchValue]
  );

  useEffect(() => {
    if (isControlled) return;
  }, [isControlled]);

  useEffect(() => {
    const n = Number(unreadMessagesCount || 0);
    setLiveUnreadCount(n);
    prevUnreadRef.current = n;
  }, [unreadMessagesCount]);

  // Poll unread messages count so the mail icon updates on every page
  useEffect(() => {
    let cancelled = false;
    const url = toApiUrl(messagesUnreadUrl || "/teacher/messages/unread-count");

    const parseUnread = (data) =>
      Number(
        data?.count ??
          data?.unreadCount ??
          data?.unread_count ??
          data?.data?.count ??
          data?.data?.unreadCount ??
          0
      );

    const tick = async () => {
      try {
        // Mirror StudentTopBar behavior:
        // - Prefer authHeaders if provided
        // - Otherwise try to read OIDC token from storage
        // - Always include credentials for cookie-based auth
        const tokenFromStorage = readOidcTokenFromStorage();
        const baseHeaders =
          (authHeaders && typeof authHeaders === "object" ? authHeaders : {}) || {};
        const hasAuthHeader = !!(baseHeaders.Authorization || baseHeaders.authorization);

        const headers = {
          "Content-Type": "application/json",
          ...baseHeaders,
          ...(hasAuthHeader
            ? {}
            : tokenFromStorage
            ? { Authorization: `Bearer ${tokenFromStorage}` }
            : {}),
        };

        const res = await fetch(url, {
          method: "GET",
          headers,
          cache: "no-store",
          credentials: "include",
        });

        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (cancelled) return;

        const count = parseUnread(data);
        if (Number.isFinite(count)) {
          setLiveUnreadCount(count);
          prevUnreadRef.current = count;
        }
      } catch {
        // ignore
      }
    };

    tick();

    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    const onFocus = () => tick();

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);

    const id = setInterval(
      tick,
      Math.max(5000, Number(messagesPollIntervalMs || 15000))
    );

    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
  }, [authHeaders, messagesUnreadUrl, messagesPollIntervalMs]);

  const value = isControlled ? searchValue : localSearch;

  // ✅ small/tight sizing for mobile (keep everything, just smaller)
  const sizes = useMemo(() => {
    if (!isSmDown) {
      return {
        toolbarGap: 2,
        toolbarPy: 0,
        toolbarPx: 2,
        iconBtnPad: 0.75,
        leftAvatar: 36,
        rightAvatar: 36,
        titleVariant: "h6",
        titleSx: { fontWeight: 600, letterSpacing: 0.3, lineHeight: 1.1 },
        subVariant: "caption",
        subSx: { opacity: 0.85, display: "block" },
        rightStackSpacing: 1.5,
        logoutPx: 2,
        logoutFont: 13,
      };
    }
    return {
      toolbarGap: 1,
      toolbarPy: 0.5,
      toolbarPx: 1,
      iconBtnPad: 0.4,
      leftAvatar: 28,
      rightAvatar: 28,
      titleVariant: "subtitle2",
      titleSx: { fontWeight: 700, letterSpacing: 0.2, lineHeight: 1.05, fontSize: 13 },
      subVariant: "caption",
      subSx: { opacity: 0.85, display: "block", fontSize: 10, lineHeight: 1.1 },
      rightStackSpacing: 0.75,
      logoutPx: 1.2,
      logoutFont: 12,
    };
  }, [isSmDown]);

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
      <Toolbar
        disableGutters
        sx={{
          display: "flex",
          alignItems: "center",
          gap: sizes.toolbarGap,
          px: sizes.toolbarPx,
          py: sizes.toolbarPy,
          minHeight: { xs: 56, sm: 64 },
          overflow: "hidden",
        }}
      >
        {!isMdUp && (
          <IconButton
            color="inherit"
            edge="start"
            onClick={onToggleSidebar}
            sx={{
              mr: 0,
              p: sizes.iconBtnPad,
              flexShrink: 0,
            }}
          >
            <MenuIcon fontSize={isSmDown ? "small" : "medium"} />
          </IconButton>
        )}

        <Stack
          direction="row"
          alignItems="center"
          spacing={isSmDown ? 0.8 : 1.5}
          sx={{ flexGrow: 1, minWidth: 0 }}
        >
          <Avatar
            sx={{
              width: sizes.leftAvatar,
              height: sizes.leftAvatar,
              bgcolor: "common.white",
              color: "primary.main",
              boxShadow: 2,
              flexShrink: 0,
            }}
          >
            <SchoolIcon fontSize={isSmDown ? "small" : "medium"} />
          </Avatar>

          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant={sizes.titleVariant}
              noWrap
              sx={sizes.titleSx}
              title={brandName}
            >
              {brandName}
            </Typography>
            <Typography
              variant={sizes.subVariant}
              noWrap
              sx={sizes.subSx}
              title={`${school} • Teacher Workspace`}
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
              width: { sm: 240, md: 320 },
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
          sx={{ display: { xs: "none", sm: "flex" }, p: sizes.iconBtnPad }}
          onClick={handleHomeClick}
          aria-label="Home"
          title="Dashboard"
        >
          <HomeIcon fontSize={isSmDown ? "small" : "medium"} />
        </IconButton>

        <IconButton
          aria-label="Messages"
          onClick={onMessagesClick}
          sx={{ p: sizes.iconBtnPad, flexShrink: 0 }}
        >
          <Badge
            color="error"
            variant="dot"
            overlap="circular"
            invisible={!liveUnreadCount || liveUnreadCount === 0}
          >
            {/* ✅ ONLY CHANGE: make the message icon white */}
            <MailOutlineIcon
              fontSize={isSmDown ? "small" : "medium"}
              sx={{ color: "#fff" }}
            />
          </Badge>
        </IconButton>

        <IconButton color="inherit" sx={{ p: sizes.iconBtnPad, flexShrink: 0 }}>
          <Badge
            color="error"
            variant="dot"
            overlap="circular"
            invisible={upcomingCount === 0}
          >
            <NotificationsIcon fontSize={isSmDown ? "small" : "medium"} />
          </Badge>
        </IconButton>

        <Stack
          direction="row"
          spacing={sizes.rightStackSpacing}
          alignItems="center"
          sx={{ flexShrink: 0, minWidth: 0 }}
        >
          <Box
            sx={{
              textAlign: "right",
              display: { xs: "none", sm: "block" },
              maxWidth: 180,
            }}
          >
            <Typography
              variant="body2"
              sx={{ fontWeight: 500 }}
              noWrap
              title={fullName}
            >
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

          <Box sx={{ position: "relative", flexShrink: 0 }}>
            <Avatar
              src={avatarUrl || undefined}
              sx={{
                width: sizes.rightAvatar,
                height: sizes.rightAvatar,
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
                <CircularProgress size={isSmDown ? 16 : 20} color="inherit" />
              </Box>
            )}
          </Box>

          <Button
            color="inherit"
            startIcon={<LogoutIcon fontSize="small" />}
            onClick={onLogout}
            sx={{
              textTransform: "none",
              borderRadius: 999,
              px: sizes.logoutPx,
              ml: { xs: 0.25, sm: 1.5 },
              border: "1px solid rgba(255,255,255,0.6)",
              fontSize: sizes.logoutFont,
              minHeight: isSmDown ? 30 : 36,
              lineHeight: 1,
              flexShrink: 0,
              "& .MuiButton-startIcon": {
                mr: isSmDown ? 0.5 : 0.75,
                ml: 0,
              },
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
