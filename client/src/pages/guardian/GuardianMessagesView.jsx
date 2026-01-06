// client/src/pages/guardian/GuardianMessagesView.jsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import { useLocation, useNavigate } from "react-router-dom";
import GuardianTopBar from "../../components/GuardianTopBar";
import {
  Avatar,
  Badge,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Toolbar,
  Typography,
} from "@mui/material";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import SendIcon from "@mui/icons-material/Send";
import CloseIcon from "@mui/icons-material/Close";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import PersonIcon from "@mui/icons-material/Person";
import GroupIcon from "@mui/icons-material/Group";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";

function fmtTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString();
}

function isUuidLike(v) {
  const s = String(v || "");
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

function pickSectionIdFromClass(c) {
  const candidates = [c?.section_id, c?.section?.section_id, c?.sectionId, c?.section?.id, c?.id].filter(Boolean);
  const uuid = candidates.find((x) => isUuidLike(x));
  return uuid || candidates[0] || "";
}

function pickClassLabel(c) {
  return c?.name || c?.class_name || c?.subject_name || c?.code || c?.section_code || c?.section?.code || "Class";
}

/**
 * ✅ pick teacher name from whatever shape the backend sends
 */
function pickTeacherNameFromClass(c) {
  const raw =
    c?.teacher_name ||
    c?.teacherName ||
    c?.teacher_full_name ||
    c?.teacherFullName ||
    c?.teacher_display_name ||
    c?.teacherDisplayName ||
    c?.teacher?.full_name ||
    c?.teacher?.fullName ||
    c?.teacher?.name ||
    c?.teacher?.display_name ||
    c?.teacherUser?.full_name ||
    c?.teacherUser?.fullName ||
    c?.teacher_user_full_name ||
    c?.teacherUserFullName ||
    c?.section?.teacher_name ||
    c?.section?.teacherName ||
    c?.section?.teacher_full_name ||
    c?.section?.teacherFullName ||
    c?.section?.teacher?.full_name ||
    c?.section?.teacher?.fullName ||
    c?.section?.teacher?.name ||
    "";

  const s = String(raw || "").trim();
  if (!s || s.toLowerCase() === "null" || s.toLowerCase() === "undefined") return "";
  return s;
}

function pickThreadId(t) {
  return t?.thread_id || t?.threadId || t?.id || null;
}

function threadSortKey(t) {
  const raw =
    t?.last_message_at ||
    t?.lastMessageAt ||
    t?.updated_at ||
    t?.updatedAt ||
    t?.created_at ||
    t?.createdAt ||
    null;
  const ms = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(ms) ? ms : 0;
}

const API_ORIGIN =
  process.env.REACT_APP_API_URL ||
  process.env.REACT_APP_API_ORIGIN ||
  "http://localhost:3001";

const API_BASE = `${API_ORIGIN.replace(/\/$/, "")}/guardian/messages`;

function toApiUrl(pathOrUrl) {
  const s = String(pathOrUrl || "");
  if (!s) return s;
  if (s.startsWith("http://") || s.startsWith("https://")) return s;
  if (s.startsWith("/")) return `${API_ORIGIN}${s}`;
  return `${API_ORIGIN}/${s}`;
}

/**
 * Try to find an OIDC token even if parent didn't pass authHeaders.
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

function getBearerToken(auth) {
  const u = auth?.user || null;

  const idToken =
    (u && typeof u.id_token === "string" && u.id_token) ||
    (u && typeof u.idToken === "string" && u.idToken) ||
    "";
  if (idToken) return idToken;

  const accessToken =
    (u && typeof u.access_token === "string" && u.access_token) ||
    (u && typeof u.accessToken === "string" && u.accessToken) ||
    "";
  if (accessToken) return accessToken;

  return readOidcTokenFromStorage();
}

function normalizeAuthHeaders(h) {
  if (!h || typeof h !== "object") return null;
  if (h.Authorization || h.authorization) return h;
  return h;
}

/**
 * ✅ Unread should reflect INCOMING messages only
 */
const SELF_ROLE = "GUARDIAN";

function normalizeRole(v) {
  const s = String(v || "").trim();
  return s ? s.toUpperCase() : "";
}

function pickLastSenderRoleFromThread(t) {
  const raw =
    t?.last_message_sender_role ||
    t?.lastMessageSenderRole ||
    t?.last_sender_role ||
    t?.lastSenderRole ||
    t?.last_message_from_role ||
    t?.lastMessageFromRole ||
    t?.last_message_role ||
    t?.lastMessageRole ||
    t?.last_sender?.role ||
    t?.lastSender?.role ||
    t?.last_message?.sender_role ||
    t?.lastMessage?.sender_role ||
    "";
  return normalizeRole(raw);
}

function computeIncomingUnreadForThread(t) {
  const rawUnread = Number(t?.unread_count || t?.unreadCount || 0);
  if (!Number.isFinite(rawUnread) || rawUnread <= 0) return 0;

  const lastRole = pickLastSenderRoleFromThread(t);
  if (lastRole && lastRole === SELF_ROLE) return 0;
  return rawUnread;
}

function computeIncomingUnreadTotal(list) {
  const arr = Array.isArray(list) ? list : [];
  return arr.reduce((acc, t) => acc + computeIncomingUnreadForThread(t), 0);
}

function SimpleSiteFooter() {
  return (
    <Box
      component="footer"
      sx={{
        mt: 0,
        py: 2.25,
        px: { xs: 2, md: 4 },
        borderTop: "1px solid rgba(226,232,240,0.9)",
        background:
          "linear-gradient(180deg, rgba(248,250,252,0.92) 0%, rgba(255,255,255,0.98) 100%)",
        flexShrink: 0,
      }}
    >
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1}
        alignItems={{ xs: "flex-start", sm: "center" }}
        justifyContent="space-between"
      >
        <Typography sx={{ fontWeight: 800, fontSize: 13.25, color: "text.secondary" }}>
          © {new Date().getFullYear()} SkoolHarbor
        </Typography>
        <Typography sx={{ fontSize: 13.25, color: "text.secondary" }}>Student Portal</Typography>
      </Stack>
    </Box>
  );
}

export default function GuardianMessagesView({
  authHeaders,
  classes,
  onUnreadCountChange,
  withChrome = true,
  topBarProps = {},
  backPath = "/guardian/dashboard",
  footer = null,
}) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const dashboardMessagesPath = useMemo(() => {
    const base = String(backPath || "/guardian/dashboard");
    const joiner = base.includes("?") ? "&" : "?";
    return `${base}${joiner}view=messages`;
  }, [backPath]);

  const topBarFileInputRef = useRef(null);

  const derivedTopBarFullName = useMemo(() => {
    return (
      topBarProps?.fullName ||
      auth?.user?.profile?.name ||
      auth?.user?.profile?.full_name ||
      auth?.user?.profile?.preferred_username ||
      ""
    );
  }, [topBarProps, auth?.user]);

  const derivedTopBarAvatarUrl = useMemo(() => {
    const raw =
      topBarProps?.avatarUrl ||
      auth?.user?.profile?.picture ||
      auth?.user?.profile?.avatar_url ||
      auth?.user?.profile?.avatarUrl ||
      "";
    return raw ? toApiUrl(raw) : "";
  }, [topBarProps, auth?.user]);

  const defaultAvatarClick = useCallback(() => {
    if (topBarFileInputRef.current && typeof topBarFileInputRef.current.click === "function") {
      topBarFileInputRef.current.click();
    }
  }, []);

  const mergedTopBarProps = useMemo(() => {
    return {
      ...topBarProps,
      fullName: topBarProps?.fullName ?? derivedTopBarFullName,
      avatarUrl: topBarProps?.avatarUrl ?? derivedTopBarAvatarUrl,
      fileInputRef: topBarProps?.fileInputRef ?? topBarFileInputRef,
      onAvatarClick: topBarProps?.onAvatarClick ?? defaultAvatarClick,
      onAvatarSelected: topBarProps?.onAvatarSelected ?? (() => {}),
    };
  }, [topBarProps, derivedTopBarFullName, derivedTopBarAvatarUrl, defaultAvatarClick]);

  const handleBack = useCallback(() => {
    navigate(backPath || "/guardian/dashboard", { replace: true });
  }, [navigate, backPath]);

  // ✅ FIX ESLINT + stabilize token derivation
  const token = useMemo(() => getBearerToken(auth), [auth]);

  const effectiveAuthHeaders = useMemo(() => {
    const base = normalizeAuthHeaders(authHeaders) || {};
    if (base.Authorization || base.authorization) return base;
    if (!token) return Object.keys(base).length ? base : null;
    return { ...base, Authorization: `Bearer ${token}` };
  }, [authHeaders, token]);

  const authHeaderValue = useMemo(() => {
    const h = effectiveAuthHeaders || {};
    return h.Authorization || h.authorization || "";
  }, [effectiveAuthHeaders]);

  const [unreadCount, setUnreadCount] = useState(0);

  const activeThreadLastAtRef = useRef(0);
  const [threads, setThreads] = useState([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threadsError, setThreadsError] = useState("");

  const [activeThreadId, setActiveThreadId] = useState(null);

  const activeThreadIdRef = useRef(null);
  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState("");

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeSectionId, setComposeSectionId] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [startingThread, setStartingThread] = useState(false);

  const [deleteThreadOpen, setDeleteThreadOpen] = useState(false);
  const [deleteThreadTarget, setDeleteThreadTarget] = useState(null);
  const [deletingThreadId, setDeletingThreadId] = useState(null);

  const lastSendRef = useRef({ key: "", at: 0 });

  const messagesBoxRef = useRef(null);
  const messagesEndRef = useRef(null);

  const selectedSectionOptions = useMemo(() => {
    const list = Array.isArray(classes) ? classes : [];
    return list
      .map((c) => {
        const section_id = pickSectionIdFromClass(c);
        const baseLabel = pickClassLabel(c);
        const teacherName = pickTeacherNameFromClass(c);
        const code =
          c?.code ||
          c?.section_code ||
          c?.section?.code ||
          c?.sectionCode ||
          c?.section?.section_code ||
          "";
        const label = teacherName ? `${baseLabel} - ${teacherName}` : baseLabel;
        return { section_id, label, code, baseLabel, teacherName };
      })
      .filter((x) => x.section_id);
  }, [classes]);

  const openCompose = useCallback(
    (initialSectionId) => {
      const desired = String(initialSectionId || "").trim();
      const first = selectedSectionOptions[0]?.section_id || "";
      const chosen = desired || first;

      setComposeSectionId(chosen);
      setComposeBody("");
      setComposeOpen(true);
    },
    [selectedSectionOptions]
  );

  // ✅ Use refs so parent rerenders don't create loops
  const onUnreadCountChangeRef = useRef(onUnreadCountChange);
  useEffect(() => {
    onUnreadCountChangeRef.current = onUnreadCountChange;
  }, [onUnreadCountChange]);

  const fetchJson = useCallback(
    async (url, options = {}) => {
      const method = String(options.method || "GET").toUpperCase();
      const fullUrl = toApiUrl(url);

      const reqHeaders = {
        ...(options.headers || {}),
        ...(effectiveAuthHeaders || {}),
      };

      const hasBody = typeof options.body !== "undefined" && options.body !== null;
      if (hasBody && !reqHeaders["Content-Type"] && !reqHeaders["content-type"]) {
        reqHeaders["Content-Type"] = "application/json";
      }

      const res = await fetch(fullUrl, {
        ...options,
        method,
        headers: reqHeaders,
        cache: "no-store",
      });

      const txt = await res.text();
      let data = null;
      try {
        data = txt ? JSON.parse(txt) : null;
      } catch {
        data = { raw: txt };
      }

      if (!res.ok) {
        const msg =
          data?.error ||
          data?.message ||
          (res.status === 401 ? "Unauthorized (missing/expired token)" : null) ||
          `Request failed (${res.status})`;
        const err = new Error(msg);
        err.status = res.status;
        err.payload = data;
        throw err;
      }

      return data;
    },
    [effectiveAuthHeaders]
  );

  const fetchJsonRef = useRef(fetchJson);
  useEffect(() => {
    fetchJsonRef.current = fetchJson;
  }, [fetchJson]);

  const loadThreads = useCallback(async () => {
    setThreadsLoading(true);
    setThreadsError("");
    try {
      const data = await fetchJsonRef.current(`${API_BASE}/threads`);
      const list = Array.isArray(data?.threads) ? data.threads : [];
      setThreads(list);

      const currentActiveId = activeThreadIdRef.current;
      const exists = (id) => list.some((t) => pickThreadId(t) === id);

      const mostRecentId =
        list
          .slice()
          .sort((a, b) => threadSortKey(b) - threadSortKey(a))
          .map((t) => pickThreadId(t))
          .find(Boolean) || null;

      if (currentActiveId) {
        if (!exists(currentActiveId)) {
          setActiveThreadId(mostRecentId);
          setMessages([]);
        }
      } else {
        if (mostRecentId) setActiveThreadId(mostRecentId);
      }

      const incomingUnreadTotal = computeIncomingUnreadTotal(list);
      setUnreadCount(incomingUnreadTotal);

      const cb = onUnreadCountChangeRef.current;
      if (cb) cb(incomingUnreadTotal);
    } catch (e) {
      setThreadsError(e?.message || "Failed to load threads");
      setThreads([]);
      setUnreadCount(0);
      const cb = onUnreadCountChangeRef.current;
      if (cb) cb(0);
    } finally {
      setThreadsLoading(false);
    }
  }, []);

  const loadThreadsRef = useRef(loadThreads);
  useEffect(() => {
    loadThreadsRef.current = loadThreads;
  }, [loadThreads]);

  const scrollToBottom = useCallback((behavior = "auto") => {
    const el = messagesEndRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior, block: "end" });
      return;
    }
    const box = messagesBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, []);

  // ✅ De-dupe /read calls (prevents spam if parent rerenders)
  const lastReadRef = useRef({ threadId: null, at: 0 });

  const loadMessages = useCallback(async (threadId) => {
    if (!threadId) return;

    setMessagesLoading(true);
    setMessagesError("");

    try {
      const data = await fetchJsonRef.current(`${API_BASE}/threads/${encodeURIComponent(threadId)}`);
      const list = Array.isArray(data?.messages) ? data.messages : [];
      setMessages(list);

      try {
        const newest = list.reduce((acc, m) => {
          const raw = m?.created_at || m?.createdAt || m?.sent_at || m?.sentAt || null;
          const ms = raw ? new Date(raw).getTime() : 0;
          return ms > acc ? ms : acc;
        }, 0);
        if (Number.isFinite(newest) && newest > 0) activeThreadLastAtRef.current = newest;
      } catch {
        // ignore
      }

      requestAnimationFrame(() => scrollToBottom("auto"));
      setTimeout(() => scrollToBottom("auto"), 0);

      // Mark read (deduped)
      const now = Date.now();
      const last = lastReadRef.current;
      const tooSoonSameThread = last.threadId === threadId && now - last.at < 8000; // 8s window

      if (!tooSoonSameThread) {
        lastReadRef.current = { threadId, at: now };
        fetchJsonRef
          .current(`${API_BASE}/threads/${encodeURIComponent(threadId)}/read`, {
            method: "POST",
            body: JSON.stringify({}),
          })
          .then(() => loadThreadsRef.current())
          .catch(() => {});
      }
    } catch (e) {
      setMessagesError(e?.message || "Failed to load messages");
      setMessages([]);
    } finally {
      setMessagesLoading(false);
    }
  }, [scrollToBottom]);

  const loadMessagesRef = useRef(loadMessages);
  useEffect(() => {
    loadMessagesRef.current = loadMessages;
  }, [loadMessages]);

  // Deep-link support: /guardian/messages?section_id=<uuid>
  const deepLinkHandledRef = useRef(false);

  useEffect(() => {
    if (deepLinkHandledRef.current) return;

    const search = String(location?.search || "");
    if (!search) return;
    if (!authHeaderValue) return;

    const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
    const passedSectionId = params.get("section_id") || params.get("sectionId") || params.get("section") || "";
    const chosen = String(passedSectionId || "").trim();
    if (!chosen) return;

    (async () => {
      try {
        const url = toApiUrl(`${API_BASE}/threads/ensure`);
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(effectiveAuthHeaders || {}),
          },
          body: JSON.stringify({ section_id: chosen }),
          cache: "no-store",
        });

        const txt = await res.text();
        let data = null;
        try {
          data = txt ? JSON.parse(txt) : null;
        } catch {
          data = { raw: txt };
        }

        if (!res.ok) {
          const msg = data?.error || data?.message || `Request failed (${res.status})`;
          throw new Error(msg);
        }

        const threadId = data?.thread_id || data?.threadId || data?.id || null;
        if (threadId) {
          setComposeOpen(false);
          setActiveThreadId(threadId);
          deepLinkHandledRef.current = true;

          try {
            const next = new URLSearchParams(params);
            next.delete("section_id");
            next.delete("sectionId");
            next.delete("section");
            if (!withChrome) next.set("view", "messages");
            const pathname = location?.pathname || (withChrome ? "/guardian/messages" : "/guardian/dashboard");
            const searchStr = next.toString();
            navigate(`${pathname}${searchStr ? `?${searchStr}` : ""}`, { replace: true });
          } catch {
            navigate(dashboardMessagesPath, { replace: true });
          }
        }
      } catch (e) {
        setThreadsError(e?.message || "Failed to open conversation");
        deepLinkHandledRef.current = true;
      }
    })();
  }, [
    location?.search,
    authHeaderValue,
    effectiveAuthHeaders,
    navigate,
    withChrome,
    location?.pathname,
    dashboardMessagesPath,
  ]);

  const activeThread = useMemo(() => {
    return threads.find((t) => (t.thread_id || t.threadId || t.id) === activeThreadId) || null;
  }, [threads, activeThreadId]);

  // Initial load
  const initialLoadedRef = useRef(false);
  useEffect(() => {
    if (!authHeaderValue) return;
    if (initialLoadedRef.current) return;
    initialLoadedRef.current = true;
    loadThreadsRef.current();
  }, [authHeaderValue]);

  // Load messages when thread changes
  useEffect(() => {
    if (activeThreadId) loadMessagesRef.current(activeThreadId);
  }, [activeThreadId]);

  /**
   * ✅ Polling: one loop, no pile-up (90s)
   */
  const pollTimerRef = useRef(null);

  useEffect(() => {
    if (!authHeaderValue) return undefined;

    const POLL_MS = 90_000;
    let cancelled = false;
    let inFlight = false;

    const clearTimer = () => {
      if (pollTimerRef.current) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    const scheduleNext = (fn) => {
      clearTimer();
      if (cancelled) return;
      pollTimerRef.current = window.setTimeout(fn, POLL_MS);
    };

    const tick = async () => {
      if (cancelled) return;
      if (inFlight) return scheduleNext(tick);

      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return scheduleNext(tick);
      }

      inFlight = true;
      try {
        const data = await fetchJsonRef.current(`${API_BASE}/threads`);
        if (cancelled) return;

        const list = Array.isArray(data?.threads) ? data.threads : [];
        setThreads(list);

        const incomingUnreadTotal = computeIncomingUnreadTotal(list);
        setUnreadCount(incomingUnreadTotal);

        const cb = onUnreadCountChangeRef.current;
        if (cb) cb(incomingUnreadTotal);

        const currentId = activeThreadIdRef.current;
        if (currentId) {
          const t = list.find((x) => (x.thread_id || x.threadId || x.id) === currentId);
          if (t && threadSortKey(t) > (activeThreadLastAtRef.current || 0)) {
            await loadMessagesRef.current(currentId);
          }
        }
      } catch {
        // ignore polling errors
      } finally {
        inFlight = false;
        scheduleNext(tick);
      }
    };

    scheduleNext(tick);

    return () => {
      cancelled = true;
      clearTimer();
    };
  }, [authHeaderValue]);

  useEffect(() => {
    if (!activeThreadId) return;
    if (messagesLoading) return;
    requestAnimationFrame(() => scrollToBottom("auto"));
    const t = setTimeout(() => scrollToBottom("auto"), 50);
    return () => clearTimeout(t);
  }, [activeThreadId, messagesLoading, messages, scrollToBottom]);

  const handleStartThread = async () => {
    setThreadsError("");
    const sectionId = String(composeSectionId || "").trim();
    const body = String(composeBody || "").trim();
    if (!sectionId) return setThreadsError("Pick a class to message.");
    if (!body) return setThreadsError("Write a message first.");

    setStartingThread(true);
    try {
      const created = await fetchJsonRef.current(`${API_BASE}/threads`, {
        method: "POST",
        body: JSON.stringify({ section_id: sectionId, body }),
      });

      // mark read (best effort)
      try {
        const tid = created?.thread_id || created?.threadId || created?.id || null;
        if (tid) {
          await fetchJsonRef.current(`${API_BASE}/threads/${encodeURIComponent(tid)}/read`, {
            method: "POST",
            body: JSON.stringify({}),
          });
          lastReadRef.current = { threadId: tid, at: Date.now() };
        }
      } catch {}

      setComposeOpen(false);
      await loadThreadsRef.current();
    } catch (e) {
      setThreadsError(e?.message || "Failed to send message");
    } finally {
      setStartingThread(false);
    }
  };

  const handleSend = async () => {
    if (!activeThreadId) return;

    const body = String(draft || "").trim();
    if (!body) return;
    if (sending) return;

    const now = Date.now();
    const key = `${activeThreadId}::${body}`;
    if (lastSendRef.current.key === key && now - lastSendRef.current.at < 2000) return;
    lastSendRef.current = { key, at: now };

    setMessagesError("");
    setSending(true);
    try {
      await fetchJsonRef.current(`${API_BASE}/threads/${encodeURIComponent(activeThreadId)}/messages`, {
        method: "POST",
        body: JSON.stringify({ body }),
      });

      setDraft("");

      // mark read (best effort) + update lastReadRef so we don’t spam /read
      try {
        await fetchJsonRef.current(`${API_BASE}/threads/${encodeURIComponent(activeThreadId)}/read`, {
          method: "POST",
          body: JSON.stringify({}),
        });
        lastReadRef.current = { threadId: activeThreadId, at: Date.now() };
      } catch {}

      await loadMessagesRef.current(activeThreadId);
      scrollToBottom("smooth");
      await loadThreadsRef.current();
    } catch (e) {
      setMessagesError(e?.message || "Failed to send");
    } finally {
      setSending(false);
    }
  };

  const handleConfirmDeleteThread = async () => {
    const threadId = deleteThreadTarget?.threadId;
    if (!threadId) return;

    setDeletingThreadId(threadId);
    setThreadsError("");

    try {
      await fetchJsonRef.current(`${API_BASE}/threads/${encodeURIComponent(threadId)}`, { method: "DELETE" });
      setDeleteThreadOpen(false);
      setDeleteThreadTarget(null);

      if (activeThreadId === threadId) {
        setActiveThreadId(null);
        setMessages([]);
      }

      await loadThreadsRef.current();
    } catch (e) {
      setThreadsError(e?.message || "Failed to delete thread");
    } finally {
      setDeletingThreadId(null);
    }
  };

  const chrome = (
    <>
      <GuardianTopBar
        {...mergedTopBarProps}
        unreadMessages={Number(unreadCount || 0)}
        messagesUnreadCount={Number(unreadCount || 0)}
        messagesPath={dashboardMessagesPath}
        onMessagesClick={() => navigate(dashboardMessagesPath)}
      />
      <Toolbar />
    </>
  );

  return (
    <Box
      sx={{
        height: "100vh",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        background: "linear-gradient(180deg,#f8fbff 0%, #ffffff 60%, #ffffff 100%)",
      }}
    >
      {withChrome ? chrome : null}

      <Box sx={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <Box
          sx={{
            px: { xs: 1.5, sm: 2.25, md: 4 },
            pt: { xs: 1.5, sm: 2 },
            pb: { xs: 1.5, sm: 2 },
            maxWidth: { xs: "100%", xl: 1400 },
            mx: "auto",
            width: "100%",
            flex: 1,
            minHeight: 0,
            display: "flex",
          }}
        >
          <Paper
            elevation={0}
            sx={{
              p: { xs: 1, sm: 2 },
              borderRadius: 4,
              border: "1px solid rgba(226,232,240,0.9)",
              boxShadow: "0 16px 40px rgba(15,23,42,0.06)",
              overflow: "hidden",
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1, flexShrink: 0 }}>
              <MailOutlineIcon />
              <Typography variant="h6" sx={{ fontWeight: 950, letterSpacing: "-0.02em" }}>
                Messages
              </Typography>

              <Box sx={{ flex: 1 }} />

              <Button
                variant="outlined"
                startIcon={<ArrowBackIcon />}
                onClick={handleBack}
                sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
              >
                Back
              </Button>

              <Button
                variant="contained"
                onClick={openCompose}
                sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
              >
                New message
              </Button>
            </Stack>

            {!!threadsError && (
              <Typography sx={{ color: "error.main", mb: 1, flexShrink: 0 }}>{threadsError}</Typography>
            )}

            <Divider sx={{ mb: 1.5, flexShrink: 0 }} />

            <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ flex: 1, minHeight: 0 }}>
              {/* Threads */}
              <Paper
                variant="outlined"
                sx={{
                  width: { xs: "100%", md: 360 },
                  minWidth: 0,
                  borderRadius: 3,
                  overflow: "hidden",
                  display: "flex",
                  flexDirection: "column",
                  minHeight: 0,
                  flex: { xs: "0 0 260px", md: "0 0 auto" },
                }}
              >
                <Box sx={{ p: 1.25, borderBottom: "1px solid rgba(0,0,0,0.08)", flexShrink: 0 }}>
                  <Typography sx={{ fontWeight: 900 }}>Inbox</Typography>
                  {!authHeaderValue && (
                    <Typography sx={{ mt: 0.5, fontSize: 12.5, color: "warning.main" }}>
                      Token not found yet. If this stays, your auth context isn't providing an id_token/access_token.
                    </Typography>
                  )}
                </Box>

                {threadsLoading ? (
                  <Box sx={{ p: 2, display: "grid", placeItems: "center", flex: 1, minHeight: 0 }}>
                    <CircularProgress size={22} />
                  </Box>
                ) : (
                  <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
                    <List dense disablePadding>
                      {threads.map((t) => {
                        const id = t.thread_id || t.threadId || t.id;
                        const title =
                          t.title ||
                          t.thread_title ||
                          t.dm_other_name ||
                          t.other_name ||
                          t.other_user_name ||
                          t.otherUserName ||
                          (t.thread_type === "DM" ? "Direct message" : "Thread");

                        const incomingUnread = computeIncomingUnreadForThread(t);
                        const unread = incomingUnread > 0;

                        const last = t.last_message_body || t.lastMessageBody || "";

                        return (
                          <ListItemButton
                            key={id}
                            selected={id === activeThreadId}
                            onClick={() => setActiveThreadId(id)}
                            sx={{ alignItems: "flex-start", py: 1.15 }}
                          >
                            <ListItemText
                              primary={
                                <Stack direction="row" spacing={1} alignItems="center">
                                  <Typography sx={{ fontWeight: 900 }} noWrap>
                                    {title}
                                  </Typography>
                                  {unread && <Badge color="error" variant="dot" />}
                                </Stack>
                              }
                              secondary={
                                <Typography sx={{ fontSize: 12.5, color: "text.secondary" }} noWrap>
                                  {last || ""}
                                </Typography>
                              }
                            />
                            <IconButton
                              edge="end"
                              size="small"
                              aria-label="Delete thread"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setDeleteThreadTarget({ threadId: id, title });
                                setDeleteThreadOpen(true);
                              }}
                            >
                              <DeleteOutlineIcon fontSize="small" />
                            </IconButton>
                          </ListItemButton>
                        );
                      })}

                      {threads.length === 0 && (
                        <Box sx={{ p: 2 }}>
                          <Typography sx={{ color: "text.secondary" }}>No threads yet.</Typography>
                        </Box>
                      )}
                    </List>
                  </Box>
                )}
              </Paper>

              {/* Messages */}
              <Paper
                variant="outlined"
                sx={{
                  flex: 1,
                  minWidth: 0,
                  borderRadius: 3,
                  overflow: "hidden",
                  display: "flex",
                  flexDirection: "column",
                  minHeight: 0,
                }}
              >
                <Box
                  sx={{
                    p: 1.25,
                    borderBottom: "1px solid rgba(0,0,0,0.08)",
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    flexShrink: 0,
                  }}
                >
                  {activeThread ? (
                    <>
                      {activeThread.thread_type === "DM" ? (
                        <PersonIcon fontSize="small" />
                      ) : (
                        <GroupIcon fontSize="small" />
                      )}
                      <Typography sx={{ fontWeight: 950 }} noWrap>
                        {activeThread.title || activeThread.thread_title || "Conversation"}
                      </Typography>
                      <Box sx={{ flex: 1 }} />
                      <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>
                        {fmtTime(activeThread.last_message_at || activeThread.lastMessageAt)}
                      </Typography>
                    </>
                  ) : (
                    <Typography sx={{ fontWeight: 800, color: "text.secondary" }}>Select a thread</Typography>
                  )}
                </Box>

                <Box
                  ref={messagesBoxRef}
                  sx={{
                    p: 1.25,
                    flex: 1,
                    minHeight: 0,
                    overflowY: "auto",
                  }}
                >
                  {messagesLoading ? (
                    <Box sx={{ display: "grid", placeItems: "center", mt: 6 }}>
                      <CircularProgress size={22} />
                    </Box>
                  ) : !!messagesError ? (
                    <Typography sx={{ color: "error.main" }}>{messagesError}</Typography>
                  ) : messages.length === 0 ? (
                    <Typography sx={{ color: "text.secondary" }}>
                      {activeThreadId ? "No messages yet." : "Choose a conversation on the left, or start a new message."}
                    </Typography>
                  ) : (
                    <>
                      <Stack spacing={1}>
                        {messages.map((m) => {
                          const id = m.message_id || m.messageId || m.id;
                          const body = m.body || m.text || "";
                          const senderName =
                            m.sender_full_name ||
                            m.senderFullName ||
                            (m.sender_role ? String(m.sender_role).toLowerCase() : "") ||
                            "User";
                          const when = fmtTime(m.created_at || m.createdAt);

                          return (
                            <Paper key={id} variant="outlined" sx={{ p: 1.15, borderRadius: 2.5 }}>
                              <Stack direction="row" spacing={1} alignItems="center">
                                <Avatar
                                  src={m.sender_avatar_url || m.senderAvatarUrl || ""}
                                  sx={{ width: 28, height: 28 }}
                                />
                                <Typography sx={{ fontWeight: 900, fontSize: 13.5 }}>{senderName}</Typography>
                                <Box sx={{ flex: 1 }} />
                                <Typography sx={{ fontSize: 12, color: "text.secondary" }}>{when}</Typography>
                              </Stack>

                              <Typography sx={{ mt: 0.75, whiteSpace: "pre-wrap" }}>{body}</Typography>
                            </Paper>
                          );
                        })}
                      </Stack>

                      <div ref={messagesEndRef} />
                    </>
                  )}
                </Box>

                <Divider sx={{ flexShrink: 0 }} />

                <Box sx={{ p: 1.25, flexShrink: 0 }}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <TextField
                      fullWidth
                      size="small"
                      placeholder={activeThreadId ? "Type a message..." : "Pick a thread first"}
                      value={draft}
                      disabled={!activeThreadId || sending}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                    />
                    <IconButton
                      color="primary"
                      disabled={!activeThreadId || !String(draft || "").trim() || sending}
                      onClick={handleSend}
                      aria-label="Send"
                    >
                      {sending ? <CircularProgress size={20} /> : <SendIcon />}
                    </IconButton>
                  </Stack>
                  <Typography sx={{ mt: 0.75, fontSize: 12.5, color: "text.secondary" }}>
                    Tip: Press Enter to send • Shift+Enter for a new line
                  </Typography>
                </Box>
              </Paper>
            </Stack>

            {/* Compose dialog */}
            <Dialog open={composeOpen} onClose={() => setComposeOpen(false)} fullWidth maxWidth="sm">
              <DialogTitle sx={{ fontWeight: 950 }}>
                New message
                <IconButton
                  onClick={() => setComposeOpen(false)}
                  sx={{ position: "absolute", right: 8, top: 8 }}
                  aria-label="Close"
                >
                  <CloseIcon />
                </IconButton>
              </DialogTitle>
              <DialogContent dividers>
                <Stack spacing={1.25}>
                  <TextField
                    select
                    label="Class"
                    value={composeSectionId}
                    onChange={(e) => setComposeSectionId(e.target.value)}
                    fullWidth
                    size="small"
                  >
                    {selectedSectionOptions.map((s) => (
                      <MenuItem key={s.section_id} value={s.section_id}>
                        {s.label} {s.code ? `(${s.code})` : ""}
                      </MenuItem>
                    ))}
                    {selectedSectionOptions.length === 0 && (
                      <MenuItem value="" disabled>
                        No classes loaded
                      </MenuItem>
                    )}
                  </TextField>

                  <TextField
                    label="Message"
                    value={composeBody}
                    onChange={(e) => setComposeBody(e.target.value)}
                    fullWidth
                    multiline
                    minRows={4}
                    placeholder="Write to your teacher..."
                  />
                </Stack>
              </DialogContent>
              <DialogActions>
                <Button onClick={() => setComposeOpen(false)} variant="outlined">
                  Cancel
                </Button>
                <Button
                  onClick={handleStartThread}
                  variant="contained"
                  disabled={startingThread || !String(composeBody || "").trim()}
                  startIcon={startingThread ? <CircularProgress size={16} /> : null}
                >
                  Send
                </Button>
              </DialogActions>
            </Dialog>

            {/* Delete thread dialog */}
            <Dialog open={deleteThreadOpen} onClose={() => setDeleteThreadOpen(false)} fullWidth maxWidth="xs">
              <DialogTitle sx={{ fontWeight: 950 }}>Delete thread?</DialogTitle>
              <DialogContent dividers>
                <Typography sx={{ color: "text.secondary" }}>
                  This deletes the thread for you and the participant. Are you sure you want to proceed?
                </Typography>
                <Typography sx={{ mt: 1, fontWeight: 900 }}>{deleteThreadTarget?.title || "Thread"}</Typography>
              </DialogContent>
              <DialogActions>
                <Button onClick={() => setDeleteThreadOpen(false)} variant="outlined">
                  Cancel
                </Button>
                <Button
                  onClick={handleConfirmDeleteThread}
                  variant="contained"
                  color="error"
                  disabled={!!deletingThreadId}
                  startIcon={deletingThreadId ? <CircularProgress size={16} /> : null}
                >
                  Delete
                </Button>
              </DialogActions>
            </Dialog>
          </Paper>
        </Box>
      </Box>

      {withChrome ? footer || <SimpleSiteFooter /> : null}
    </Box>
  );
}
