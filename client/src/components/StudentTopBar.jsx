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
  Popover,
  Paper,
  Divider,
  List,
  ListItemButton,
  ListItemText,
  Tooltip,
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

function resolveMaybeRelativeUrl(pathOrUrl, origin) {
  const s = String(pathOrUrl || "").trim();
  if (!s) return "";
  if (s.startsWith("http://") || s.startsWith("https://") || s.startsWith("data:")) return s;
  const base = normalizeOrigin(origin);
  if (s.startsWith("/")) return `${base}${s}`;
  return `${base}/${s}`;
}

/**
 * Try to find an OIDC token (id_token or access_token) from local/session storage.
 * Keeps unread dots working globally even on pages that don't wire authHeaders in.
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

function StudentTopBar({
  brandName,
  school,
  fullName,

  // Role
  roleLabel = "Student",

  // Counters (kept for compatibility, but notifications will now be driven by API polling)
  upcomingCount = 0, // eslint-disable-line no-unused-vars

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

  // 🔔 Notifications (student) - NEW (safe defaults)
  notificationsUnreadEndpoint = "/student/notifications/unread-count",
  notificationsLatestEndpoint = "/student/notifications/latest",
  notificationsPollIntervalMs = 15000,

  // Home / Dashboard navigation
  homePath = "/student/dashboard",
  onHomeClick,

  // Sidebar controls (kept for compatibility)
  sidebarMobileOpen, // eslint-disable-line no-unused-vars
  onToggleSidebar,
}) {
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const isSmDown = useMediaQuery(theme.breakpoints.down("sm"));
  const navigate = useNavigate();

  // Safe ref so Avatar click can open a file dialog even if parent didn't pass one.
  const internalFileRef = useRef(null);
  const effectiveFileRef = fileInputRef || internalFileRef;

  const origin = useMemo(() => normalizeOrigin(apiOrigin), [apiOrigin]);

  const getAuthHeaders = useCallback(() => {
    const token = readOidcTokenFromStorage();
    const baseHeaders = (authHeaders && typeof authHeaders === "object" ? authHeaders : {}) || {};
    const hasAuthHeader = !!(baseHeaders.Authorization || baseHeaders.authorization);

    return {
      "Content-Type": "application/json",
      ...baseHeaders,
      ...(hasAuthHeader ? {} : token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [authHeaders]);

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
    return resolveMaybeRelativeUrl(s, origin);
  }, [avatarUrl, origin]);

  // -----------------------------
  // Messages unread polling
  // -----------------------------
  const [polledUnreadCount, setPolledUnreadCount] = useState(0);

  const effectiveMessagesUnreadCount = useMemo(() => {
    const a = Number(messagesUnreadCount || 0);
    const b = Number(polledUnreadCount || 0);
    return Math.max(a, b);
  }, [messagesUnreadCount, polledUnreadCount]);

  useEffect(() => {
    if (disableMessagePolling) return undefined;

    const endpoint = String(messagesUnreadEndpoint || "").trim();
    if (!origin || !endpoint) return undefined;

    let cancelled = false;
    let timerId = null;

    const tick = async () => {
      try {
        const headers = getAuthHeaders();
        const url = resolveMaybeRelativeUrl(endpoint, origin);
        const res = await fetch(url, { method: "GET", headers, cache: "no-store", credentials: "include" });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (cancelled) return;

        const c = Number(data?.count ?? data?.unreadCount ?? data?.unread_count ?? 0);
        if (Number.isFinite(c)) setPolledUnreadCount(c);
      } catch {
        // ignore polling errors
      }
    };

    tick();

    timerId = setInterval(tick, Math.max(5000, Number(messagePollIntervalMs || 12000)));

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
  }, [disableMessagePolling, messagesUnreadEndpoint, origin, messagePollIntervalMs, getAuthHeaders]);

  // -----------------------------
  // 🔔 Notifications (student) - Teacher-style integration
  // -----------------------------
  const [notifUnread, setNotifUnread] = useState(0);
  const [notifRows, setNotifRows] = useState([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState("");

  const notifAnchorRef = useRef(null);
  const [notifOpen, setNotifOpen] = useState(false);

  // Poll unread notifications count
  useEffect(() => {
    const endpoint = String(notificationsUnreadEndpoint || "").trim();
    if (!origin || !endpoint) return undefined;

    let cancelled = false;

    const parseUnread = (data) =>
      Number(
        data?.unread ??
          data?.count ??
          data?.unreadCount ??
          data?.unread_count ??
          data?.data?.unread ??
          data?.data?.count ??
          0
      );

    const tick = async () => {
      try {
        const headers = getAuthHeaders();
        const url = resolveMaybeRelativeUrl(endpoint, origin);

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
        if (Number.isFinite(count)) setNotifUnread(count);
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

    const id = setInterval(tick, Math.max(5000, Number(notificationsPollIntervalMs || 15000)));

    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
  }, [notificationsUnreadEndpoint, notificationsPollIntervalMs, origin, getAuthHeaders]);

  const fetchLatestNotifications = useCallback(async () => {
    setNotifLoading(true);
    setNotifError("");
    try {
      const headers = getAuthHeaders();
      const base = String(notificationsLatestEndpoint || "/student/notifications/latest").trim();
      const url = resolveMaybeRelativeUrl(`${base}${base.includes("?") ? "&" : "?"}limit=10`, origin);

      const res = await fetch(url, {
        method: "GET",
        headers,
        cache: "no-store",
        credentials: "include",
      });

      if (!res.ok) {
        const t = await res.text().catch(() => "");
        throw new Error(t || `Failed to load notifications (${res.status})`);
      }

      const data = await res.json().catch(() => ({}));

      const rows =
        Array.isArray(data?.notifications)
          ? data.notifications
          : Array.isArray(data?.rows)
          ? data.rows
          : Array.isArray(data)
          ? data
          : [];

      setNotifRows(rows);
    } catch (e) {
      setNotifError(String(e?.message || e || "Failed to load notifications"));
      setNotifRows([]);
    } finally {
      setNotifLoading(false);
    }
  }, [getAuthHeaders, notificationsLatestEndpoint, origin]);

  const markNotificationRead = useCallback(
    async (notificationId) => {
      const id = String(notificationId || "").trim();
      if (!id) return;

      try {
        const headers = getAuthHeaders();
        const url = resolveMaybeRelativeUrl(`/student/notifications/${encodeURIComponent(id)}/read`, origin);

        await fetch(url, {
          method: "PUT",
          headers,
          credentials: "include",
        }).catch(() => null);
      } catch {
        // ignore
      } finally {
        setNotifRows((prev) =>
          prev.map((r) => {
            const rid = String(r?.notification_id || r?.notificationId || "");
            if (rid === id) return { ...r, is_read: true, isRead: true };
            return r;
          })
        );
        setNotifUnread((n) => Math.max(0, Number(n || 0) - 1));
      }
    },
    [getAuthHeaders, origin]
  );

  const resolveNotifLink = useCallback(
    (row) => {
      const link = String(row?.link_path || "").trim();
      if (link) return link;

      // safe fallbacks
      const taskId =
        row?.task_id ||
        row?.taskId ||
        row?.payload_json?.task_id ||
        row?.payload_json?.taskId;

      if (taskId) return `/student/tasks/${taskId}`;

      const submissionId =
        row?.submission_id ||
        row?.submissionId ||
        row?.payload_json?.submission_id ||
        row?.payload_json?.submissionId;

      if (submissionId) return `/student/submissions/${submissionId}`;

      return homePath || "/student/dashboard";
    },
    [homePath]
  );

  const handleNotifToggle = useCallback(async () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next) await fetchLatestNotifications();
  }, [notifOpen, fetchLatestNotifications]);

  const handleNotifClose = useCallback(() => setNotifOpen(false), []);

  const formatWhen = useCallback((isoOrDate) => {
    try {
      const d = isoOrDate ? new Date(isoOrDate) : null;
      if (!d || Number.isNaN(d.getTime())) return "";
      return d.toLocaleString();
    } catch {
      return "";
    }
  }, []);

  // ✅ small/tight sizing for mobile, matches TeacherTopBar behavior (but simpler)
  const sizes = useMemo(() => {
    if (!isSmDown) {
      return {
        iconBtnPad: 0.75,
        leftAvatar: 36,
        rightAvatar: 36,
      };
    }
    return {
      iconBtnPad: 0.4,
      leftAvatar: 34,
      rightAvatar: 34,
    };
  }, [isSmDown]);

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
          overflow: "hidden",
        }}
      >
        {/* Left: hamburger (mobile) */}
        {!isMdUp && (
          <IconButton
            color="inherit"
            edge="start"
            onClick={onToggleSidebar}
            sx={{ mr: 0.5, p: sizes.iconBtnPad }}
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
              width: sizes.leftAvatar,
              height: sizes.leftAvatar,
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
        <IconButton
          color="inherit"
          onClick={handleHomeClick}
          aria-label="Home"
          title="Dashboard"
          sx={{ p: sizes.iconBtnPad }}
        >
          <HomeIcon />
        </IconButton>

        {/* Messages */}
        <IconButton
          color="inherit"
          onClick={handleMessagesClick}
          aria-label="Messages"
          title="Messages"
          sx={{ p: sizes.iconBtnPad }}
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

        {/* 🔔 Notifications (Student) */}
        <IconButton
          ref={notifAnchorRef}
          color="inherit"
          aria-label="Notifications"
          title="Notifications"
          sx={{ p: sizes.iconBtnPad }}
          onClick={handleNotifToggle}
        >
          <Badge color="error" variant="dot" overlap="circular" invisible={!notifUnread || notifUnread === 0}>
            <NotificationsIcon />
          </Badge>
        </IconButton>

        <Popover
          open={notifOpen}
          anchorEl={notifAnchorRef.current}
          onClose={handleNotifClose}
          anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
          transformOrigin={{ vertical: "top", horizontal: "right" }}
          PaperProps={{
            sx: {
              width: { xs: 330, sm: 380 },
              maxWidth: "92vw",
              borderRadius: 2,
              overflow: "hidden",
            },
          }}
        >
          <Paper elevation={0} sx={{ p: 1.25 }}>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography sx={{ fontWeight: 800 }}>Notifications</Typography>

              <Stack direction="row" spacing={1} alignItems="center">
                <Chip
                  size="small"
                  label={`${Math.min(99, Number(notifUnread || 0))} unread`}
                  sx={{
                    bgcolor: "rgba(239,68,68,0.12)",
                    color: "error.main",
                    fontWeight: 700,
                  }}
                />
                <Button size="small" onClick={fetchLatestNotifications} sx={{ textTransform: "none" }}>
                  Refresh
                </Button>
              </Stack>
            </Stack>

            <Divider sx={{ my: 1 }} />

            {notifLoading ? (
              <Stack alignItems="center" justifyContent="center" sx={{ py: 3 }}>
                <CircularProgress size={22} />
                <Typography variant="caption" sx={{ mt: 1, opacity: 0.8 }}>
                  Loading...
                </Typography>
              </Stack>
            ) : notifError ? (
              <Typography variant="body2" sx={{ color: "error.main", px: 0.5, py: 1 }}>
                {notifError}
              </Typography>
            ) : notifRows.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.8, px: 0.5, py: 1 }}>
                No notifications yet.
              </Typography>
            ) : (
              <List dense disablePadding sx={{ maxHeight: 420, overflowY: "auto" }}>
                {notifRows.slice(0, 10).map((row) => {
                  const id = row?.notification_id || row?.notificationId;
                  const isRead = !!(row?.is_read ?? row?.isRead);
                  const title = String(row?.title || "Notification");
                  const body = String(row?.body || "");
                  const when = formatWhen(row?.created_at || row?.createdAt);

                  return (
                    <React.Fragment key={id || Math.random().toString(36)}>
                      <ListItemButton
                        alignItems="flex-start"
                        sx={{
                          borderRadius: 1.5,
                          mb: 0.5,
                          bgcolor: isRead ? "transparent" : "rgba(59,130,246,0.10)",
                        }}
                        onClick={async () => {
                          const link = resolveNotifLink(row);
                          if (id && !isRead) await markNotificationRead(id);
                          handleNotifClose();
                          if (link) navigate(link);
                        }}
                      >
                        <ListItemText
                          primary={
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Typography variant="body2" sx={{ fontWeight: isRead ? 600 : 900 }} noWrap>
                                {title}
                              </Typography>
                              {!isRead && (
                                <Chip
                                  size="small"
                                  label="NEW"
                                  sx={{
                                    height: 18,
                                    fontSize: 10,
                                    bgcolor: "rgba(239,68,68,0.14)",
                                    color: "error.main",
                                    fontWeight: 800,
                                  }}
                                />
                              )}
                            </Stack>
                          }
                          secondary={
                            <Box sx={{ mt: 0.25 }}>
                              <Typography variant="caption" sx={{ display: "block", opacity: 0.8 }} noWrap>
                                {when}
                              </Typography>
                              <Tooltip title={body} placement="top" arrow>
                                <Typography variant="body2" sx={{ opacity: 0.9 }} noWrap>
                                  {body}
                                </Typography>
                              </Tooltip>
                            </Box>
                          }
                        />
                      </ListItemButton>
                      <Divider sx={{ my: 0.25, opacity: 0.4 }} />
                    </React.Fragment>
                  );
                })}
              </List>
            )}
          </Paper>
        </Popover>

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

          {/* Role badge chip */}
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
                width: sizes.rightAvatar,
                height: sizes.rightAvatar,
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
