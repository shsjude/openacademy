// client/src/components/GuardianTopBar.jsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  process.env.REACT_APP_API_URL ||
  process.env.REACT_APP_API_ORIGIN ||
  "http://localhost:3001";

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

/**
 * 🔐 Token helpers (no dependency on react-oidc-context here)
 * We read any stored OIDC token from localStorage/sessionStorage.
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
      // ignore
    }
  }
  return "";
}

function normalizeAuthHeaders(h) {
  if (!h || typeof h !== "object") return null;
  return h;
}

function GuardianTopBar({
  brandName = "SkoolHarbor",
  school = "",
  fullName = "Guardian",
  roleLabel = "Guardian",

  // Counts
  upcomingCount = 0,

  // ✅ Back-compat: some pages pass unreadMessages, others pass messagesUnreadCount
  unreadMessages = 0,
  messagesUnreadCount = undefined,

  // ✅ optional auth headers used for polling unread count.
  authHeaders = null,

  // ✅ allow disabling polling if a parent wants full control
  enableUnreadPolling = true,
  unreadPollMs = 25_000,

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

  /**
   * ✅ Provided unread (from parent props) — keep as-is (backwards compatible)
   * NOTE: we track "freshness" so 0 after reading will override stale polled values.
   */
  const providedUnread = useMemo(() => {
    const a = Number(unreadMessages || 0);
    const b = Number(messagesUnreadCount || 0);
    return Number.isFinite(a) && a !== 0 ? a : b;
  }, [unreadMessages, messagesUnreadCount]);

  const [providedStamp, setProvidedStamp] = useState(0);
  const lastProvidedRef = useRef(providedUnread);

  useEffect(() => {
    // stamp updates when the *value changes*
    if (lastProvidedRef.current !== providedUnread) {
      lastProvidedRef.current = providedUnread;
      setProvidedStamp(Date.now());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providedUnread]);

  /**
   * ✅ Global unread polling so the red dot updates on *any* page
   */
  const [polledUnread, setPolledUnread] = useState(0);
  const [polledStamp, setPolledStamp] = useState(0);
  const polledUnreadRef = useRef(0);

  const effectiveAuthHeaders = useMemo(() => {
    const base = normalizeAuthHeaders(authHeaders) || {};
    const hasAuth = !!(base.Authorization || base.authorization);

    if (hasAuth) return base;

    const token = readOidcTokenFromStorage();
    if (!token) return Object.keys(base).length ? base : null;

    return {
      ...base,
      Authorization: `Bearer ${token}`,
    };
  }, [authHeaders]);

  const apiOrigin = useMemo(() => normalizeOrigin(DEFAULT_API_ORIGIN), []);
  const unreadUrl = useMemo(() => `${apiOrigin}/guardian/messages/unread-count`, [apiOrigin]);

  const fetchUnreadCount = useCallback(async () => {
    if (!effectiveAuthHeaders) return;

    const res = await fetch(unreadUrl, {
      method: "GET",
      headers: { ...(effectiveAuthHeaders || {}) },
      cache: "no-store",
    });

    if (!res.ok) return;

    const txt = await res.text();
    let data = null;
    try {
      data = txt ? JSON.parse(txt) : null;
    } catch {
      data = null;
    }

    const next = Number(data?.count || 0);
    if (!Number.isFinite(next)) return;

    if (polledUnreadRef.current !== next) {
      polledUnreadRef.current = next;
      setPolledUnread(next);
      setPolledStamp(Date.now());
    } else {
      // still update stamp occasionally so "freshness" reflects that polling is alive
      // but don't spam renders; only bump if we have no stamp yet
      if (!polledStamp) setPolledStamp(Date.now());
    }
  }, [effectiveAuthHeaders, unreadUrl, polledStamp]);

  useEffect(() => {
    if (!enableUnreadPolling) return undefined;
    if (!effectiveAuthHeaders) return undefined;

    let cancelled = false;
    let timeoutId = null;
    let inFlight = false;

    const tick = async () => {
      if (cancelled) return;
      if (inFlight) {
        timeoutId = window.setTimeout(tick, unreadPollMs);
        return;
      }

      inFlight = true;
      try {
        await fetchUnreadCount();
      } catch {
        // ignore
      } finally {
        inFlight = false;
        if (!cancelled) timeoutId = window.setTimeout(tick, unreadPollMs);
      }
    };

    // immediate + loop
    tick();

    // refresh on focus/visibility (feels instant)
    const onVis = () => {
      if (document.visibilityState === "visible") fetchUnreadCount().catch(() => {});
    };
    const onFocus = () => fetchUnreadCount().catch(() => {});

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
  }, [enableUnreadPolling, effectiveAuthHeaders, unreadPollMs, fetchUnreadCount]);

  /**
   * ✅ FIXED: choose the most recently updated source, NOT Math.max.
   * - When you read messages, MessagesView will push unread=0 (providedUnread)
   * - That becomes newest -> badge clears immediately, even if polledUnread is stale.
   */
  const effectiveUnread = useMemo(() => {
    const a = Number.isFinite(Number(providedUnread)) ? Number(providedUnread) : 0;
    const b = Number.isFinite(Number(polledUnread)) ? Number(polledUnread) : 0;

    // If we’ve never stamped provided, fall back to polled.
    if (!providedStamp && polledStamp) return b;

    // Prefer whatever updated most recently.
    if (providedStamp >= polledStamp) return a;
    return b;
  }, [providedUnread, polledUnread, providedStamp, polledStamp]);

  const handleMessagesClick = useCallback(async () => {
    // Go to messages
    if (typeof onMessagesClick === "function") {
      onMessagesClick();
    } else {
      navigate(messagesPath);
    }

    // Immediately refresh unread from server (helps clear badge right after reading)
    // (safe; ignores errors)
    fetchUnreadCount().catch(() => {});
  }, [fetchUnreadCount, navigate, messagesPath, onMessagesClick]);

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

        {/* Mail */}
        <IconButton color="inherit" onClick={handleMessagesClick} aria-label="Messages" title="Messages">
          <Badge
            badgeContent={Number(effectiveUnread || 0)}
            color="error"
            invisible={Number(effectiveUnread || 0) <= 0}
          >
            <MailOutlineIcon />
          </Badge>
        </IconButton>

        {/* Notifications */}
        <IconButton color="inherit" aria-label="Notifications" title="Notifications">
          <Badge
            color="error"
            variant="dot"
            overlap="circular"
            invisible={Number(upcomingCount || 0) === 0}
          >
            <NotificationsIcon />
          </Badge>
        </IconButton>

        {/* Right: user + role + avatar + logout */}
        <Stack
          direction="row"
          spacing={{ xs: 0.75, sm: 1.25 }}
          alignItems="center"
          sx={{ flexShrink: 0 }}
        >
          <Box sx={{ textAlign: "right", display: { xs: "none", sm: "block" }, maxWidth: 240 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap title={fullName}>
              {fullName}
            </Typography>
          </Box>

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
