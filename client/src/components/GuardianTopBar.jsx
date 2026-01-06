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

/**
 * ✅ Append / enforce student_id in a guardian task URL.
 * - Works with:
 *   /guardian/tasks/<taskId>
 *   /guardian/tasks/<taskId>?foo=1
 *   absolute URLs too (we only use path+query for navigate)
 */
function ensureStudentIdInLink(link, studentId) {
  const rawLink = String(link || "").trim();
  const sid = String(studentId || "").trim();
  if (!rawLink) return rawLink;
  if (!sid) return rawLink; // can't enforce without a student_id

  // Separate hash (if any)
  const [beforeHash, hash = ""] = rawLink.split("#");
  const hashPart = hash ? `#${hash}` : "";

  // Separate query
  const [pathPart, queryPart = ""] = beforeHash.split("?");
  const params = new URLSearchParams(queryPart);

  // If already present and non-empty, keep it
  const existing = String(params.get("student_id") || "").trim();
  if (!existing) params.set("student_id", sid);

  const qs = params.toString();
  return `${pathPart}${qs ? `?${qs}` : ""}${hashPart}`;
}

function GuardianTopBar({
  brandName = "SkoolHarbor",
  school = "",
  fullName = "Guardian",
  roleLabel = "Guardian",

  // Counts (kept for backward compatibility)
  upcomingCount = 0, // eslint-disable-line no-unused-vars

  // ✅ Back-compat: some pages pass unreadMessages, others pass messagesUnreadCount
  unreadMessages = 0,
  messagesUnreadCount = undefined,

  // ✅ optional auth headers used for polling.
  authHeaders = null,

  // ✅ allow disabling polling if a parent wants full control
  enableUnreadPolling = true,
  unreadPollMs = 25_000,

  // 🔔 Notifications (guardian) polling controls
  enableNotificationsPolling = true,
  notificationsPollMs = 15_000,
  notificationsUnreadEndpoint = "/guardian/notifications/unread-count",
  notificationsLatestEndpoint = "/guardian/notifications/latest",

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
  const isSmDown = useMediaQuery(theme.breakpoints.down("sm"));
  const navigate = useNavigate();

  const apiOrigin = useMemo(() => normalizeOrigin(DEFAULT_API_ORIGIN), []);
  const internalFileRef = useRef(null);
  const effectiveFileRef = fileInputRef || internalFileRef;

  const getAuthHeaders = useCallback(() => {
    const base = normalizeAuthHeaders(authHeaders) || {};
    const hasAuth = !!(base.Authorization || base.authorization);
    if (hasAuth) {
      return {
        "Content-Type": "application/json",
        ...base,
      };
    }

    const token = readOidcTokenFromStorage();
    return {
      "Content-Type": "application/json",
      ...base,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [authHeaders]);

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
    return resolveMaybeRelativeUrl(s, apiOrigin);
  }, [avatarUrl, apiOrigin]);

  const initials = useMemo(() => initialsFromName(fullName), [fullName]);

  const openSidebar = useCallback(() => {
    if (typeof onToggleSidebar === "function") return onToggleSidebar();
    if (typeof onOpenSidebar === "function") return onOpenSidebar();
  }, [onToggleSidebar, onOpenSidebar]);

  /**
   * ✅ Provided unread (from parent props) — keep as-is (backwards compatible)
   */
  const providedUnread = useMemo(() => {
    const a = Number(unreadMessages || 0);
    const b = Number(messagesUnreadCount || 0);
    return Number.isFinite(a) && a !== 0 ? a : b;
  }, [unreadMessages, messagesUnreadCount]);

  const [providedStamp, setProvidedStamp] = useState(0);
  const lastProvidedRef = useRef(providedUnread);

  useEffect(() => {
    if (lastProvidedRef.current !== providedUnread) {
      lastProvidedRef.current = providedUnread;
      setProvidedStamp(Date.now());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providedUnread]);

  /**
   * ✅ Global unread polling for messages
   */
  const [polledUnread, setPolledUnread] = useState(0);
  const [polledStamp, setPolledStamp] = useState(0);
  const polledUnreadRef = useRef(0);

  const unreadUrl = useMemo(
    () => resolveMaybeRelativeUrl("/guardian/messages/unread-count", apiOrigin),
    [apiOrigin]
  );

  const fetchUnreadCount = useCallback(async () => {
    const headers = getAuthHeaders();

    const res = await fetch(unreadUrl, {
      method: "GET",
      headers,
      cache: "no-store",
      credentials: "include",
    });

    if (!res.ok) return;

    const data = await res.json().catch(() => null);
    const next = Number(data?.count || 0);
    if (!Number.isFinite(next)) return;

    if (polledUnreadRef.current !== next) {
      polledUnreadRef.current = next;
      setPolledUnread(next);
      setPolledStamp(Date.now());
    } else {
      if (!polledStamp) setPolledStamp(Date.now());
    }
  }, [getAuthHeaders, unreadUrl, polledStamp]);

  useEffect(() => {
    if (!enableUnreadPolling) return undefined;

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

    tick();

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
  }, [enableUnreadPolling, unreadPollMs, fetchUnreadCount]);

  const effectiveUnread = useMemo(() => {
    const a = Number.isFinite(Number(providedUnread)) ? Number(providedUnread) : 0;
    const b = Number.isFinite(Number(polledUnread)) ? Number(polledUnread) : 0;

    if (!providedStamp && polledStamp) return b;
    if (providedStamp >= polledStamp) return a;
    return b;
  }, [providedUnread, polledUnread, providedStamp, polledStamp]);

  const handleMessagesClick = useCallback(async () => {
    if (typeof onMessagesClick === "function") {
      onMessagesClick();
    } else {
      navigate(messagesPath);
    }
    fetchUnreadCount().catch(() => {});
  }, [fetchUnreadCount, navigate, messagesPath, onMessagesClick]);

  // -----------------------------
  // 🔔 Notifications (guardian)
  // -----------------------------
  const [notifUnread, setNotifUnread] = useState(0);
  const [notifUnreadStamp, setNotifUnreadStamp] = useState(0);
  const [notifRows, setNotifRows] = useState([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState("");

  const notifAnchorRef = useRef(null);
  const [notifOpen, setNotifOpen] = useState(false);

  const notifUnreadUrl = useMemo(() => {
    const ep = String(notificationsUnreadEndpoint || "").trim();
    if (!ep) return "";
    return resolveMaybeRelativeUrl(ep, apiOrigin);
  }, [notificationsUnreadEndpoint, apiOrigin]);

  const notifLatestUrlBase = useMemo(() => {
    const ep = String(notificationsLatestEndpoint || "").trim();
    if (!ep) return "";
    return resolveMaybeRelativeUrl(ep, apiOrigin);
  }, [notificationsLatestEndpoint, apiOrigin]);

  const parseUnread = useCallback((data) => {
    const n =
      data?.unread ??
      data?.count ??
      data?.unreadCount ??
      data?.unread_count ??
      data?.data?.unread ??
      data?.data?.count ??
      0;
    const v = Number(n);
    return Number.isFinite(v) ? v : 0;
  }, []);

  const fetchNotifUnread = useCallback(async () => {
    if (!notifUnreadUrl) return;

    const headers = getAuthHeaders();
    const res = await fetch(notifUnreadUrl, {
      method: "GET",
      headers,
      cache: "no-store",
      credentials: "include",
    });

    if (!res.ok) return;

    const data = await res.json().catch(() => null);
    const next = parseUnread(data);

    setNotifUnread(next);
    setNotifUnreadStamp(Date.now());
  }, [getAuthHeaders, notifUnreadUrl, parseUnread]);

  useEffect(() => {
    if (!enableNotificationsPolling) return undefined;
    if (!notifUnreadUrl) return undefined;

    let cancelled = false;
    let timerId = null;
    let inFlight = false;

    const tick = async () => {
      if (cancelled) return;
      if (inFlight) return;

      inFlight = true;
      try {
        await fetchNotifUnread();
      } catch {
        // ignore
      } finally {
        inFlight = false;
      }
    };

    tick();
    timerId = window.setInterval(tick, Math.max(5000, Number(notificationsPollMs || 15000)));

    const onVis = () => {
      if (document.visibilityState === "visible") fetchNotifUnread().catch(() => {});
    };
    const onFocus = () => fetchNotifUnread().catch(() => {});

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      if (timerId) window.clearInterval(timerId);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
  }, [enableNotificationsPolling, notifUnreadUrl, notificationsPollMs, fetchNotifUnread]);

  const fetchLatestNotifications = useCallback(async () => {
    if (!notifLatestUrlBase) return;

    setNotifLoading(true);
    setNotifError("");
    try {
      const headers = getAuthHeaders();
      const url = `${notifLatestUrlBase}${notifLatestUrlBase.includes("?") ? "&" : "?"}limit=10`;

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
  }, [getAuthHeaders, notifLatestUrlBase]);

  const markNotificationRead = useCallback(
    async (notificationId) => {
      const id = String(notificationId || "").trim();
      if (!id) return;

      try {
        const headers = getAuthHeaders();
        const url = resolveMaybeRelativeUrl(
          `/guardian/notifications/${encodeURIComponent(id)}/read`,
          apiOrigin
        );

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
        setNotifUnreadStamp(Date.now());
      }
    },
    [getAuthHeaders, apiOrigin]
  );

  /**
   * ✅ IMPORTANT: Guardian task read requires student_id in URL:
   * /guardian/tasks/<taskId>?student_id=<uuid>
   *
   * We:
   *  1) use link_path if provided, but enforce student_id
   *  2) else build from task_id + student_id
   */
  const resolveNotifLink = useCallback(
    (row) => {
      const sid =
        row?.student_id ||
        row?.studentId ||
        row?.payload_json?.student_id ||
        row?.payload_json?.studentId ||
        "";

      const rawLink = String(row?.link_path || row?.linkPath || "").trim();

      // If backend gave a link, enforce student_id on it
      if (rawLink) return ensureStudentIdInLink(rawLink, sid);

      // Otherwise, build a safe guardian task link
      const taskId =
        row?.task_id ||
        row?.taskId ||
        row?.payload_json?.task_id ||
        row?.payload_json?.taskId ||
        "";

      if (taskId && sid) return `/guardian/tasks/${taskId}?student_id=${encodeURIComponent(String(sid))}`;

      // last resort
      return homePath || "/guardian/dashboard";
    },
    [homePath]
  );

  const handleNotifToggle = useCallback(async () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next) {
      await fetchLatestNotifications();
      fetchNotifUnread().catch(() => {});
    }
  }, [notifOpen, fetchLatestNotifications, fetchNotifUnread]);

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

  const effectiveNotifUnread = useMemo(() => {
    if (!notifUnreadStamp) return Number(notifUnread || 0);
    return Number(notifUnread || 0);
  }, [notifUnread, notifUnreadStamp]);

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
        {!isMdUp && (
          <IconButton
            color="inherit"
            edge="start"
            onClick={openSidebar}
            sx={{ mr: 0.5, p: sizes.iconBtnPad }}
            aria-label="Open menu"
          >
            <MenuIcon />
          </IconButton>
        )}

        <Stack
          direction="row"
          alignItems="center"
          spacing={{ xs: 1, sm: 1.5 }}
          sx={{ flexGrow: 1, minWidth: 0, overflow: "hidden" }}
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

        <IconButton
          color="inherit"
          onClick={handleHomeClick}
          aria-label="Home"
          title="Overview"
          sx={{ p: sizes.iconBtnPad }}
        >
          <HomeIcon />
        </IconButton>

        <IconButton
          color="inherit"
          onClick={handleMessagesClick}
          aria-label="Messages"
          title="Messages"
          sx={{ p: sizes.iconBtnPad }}
        >
          <Badge
            badgeContent={Number(effectiveUnread || 0)}
            color="error"
            invisible={Number(effectiveUnread || 0) <= 0}
          >
            <MailOutlineIcon />
          </Badge>
        </IconButton>

        <IconButton
          ref={notifAnchorRef}
          color="inherit"
          aria-label="Notifications"
          title="Notifications"
          sx={{ p: sizes.iconBtnPad }}
          onClick={handleNotifToggle}
        >
          <Badge
            color="error"
            variant="dot"
            overlap="circular"
            invisible={Number(effectiveNotifUnread || 0) <= 0}
          >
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
              width: { xs: 330, sm: 400 },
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
                  label={`${Math.min(99, Number(effectiveNotifUnread || 0))} unread`}
                  sx={{
                    bgcolor: "rgba(239,68,68,0.12)",
                    color: "error.main",
                    fontWeight: 700,
                  }}
                />
                <Button
                  size="small"
                  onClick={() => {
                    fetchLatestNotifications();
                    fetchNotifUnread().catch(() => {});
                  }}
                  sx={{ textTransform: "none" }}
                >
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

                  // ✅ FIX: always include student_id for guardian task links
                  const link = resolveNotifLink(row);

                  const downloadUrl = String(row?.download_url || "").trim(); // FULL link from backend

                  return (
                    <React.Fragment key={id || `${title}_${when}_${Math.random().toString(36)}`}>
                      <ListItemButton
                        alignItems="flex-start"
                        sx={{
                          borderRadius: 1.5,
                          mb: 0.5,
                          bgcolor: isRead ? "transparent" : "rgba(59,130,246,0.10)",
                        }}
                        onClick={async () => {
                          if (id && !isRead) await markNotificationRead(id);
                          handleNotifClose();
                          if (link) navigate(link);
                        }}
                      >
                        <ListItemText
                          primary={
                            <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                              <Typography
                                variant="body2"
                                sx={{ fontWeight: isRead ? 600 : 900, minWidth: 0 }}
                                noWrap
                              >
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

                              {downloadUrl ? (
                                <Box sx={{ mt: 0.75 }}>
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    sx={{ textTransform: "none", borderRadius: 999 }}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      window.open(downloadUrl, "_blank", "noopener,noreferrer");
                                    }}
                                  >
                                    View submission
                                  </Button>
                                </Box>
                              ) : null}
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

        <Stack direction="row" spacing={{ xs: 0.75, sm: 1.25 }} alignItems="center" sx={{ flexShrink: 0 }}>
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
                width: sizes.rightAvatar,
                height: sizes.rightAvatar,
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
