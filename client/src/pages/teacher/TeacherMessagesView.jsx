// C:\Users\otunb\openacademy\client\src\pages\teacher\TeacherMessagesView.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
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
  Checkbox,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import SendIcon from "@mui/icons-material/Send";
import CloseIcon from "@mui/icons-material/Close";
import GroupIcon from "@mui/icons-material/Group";
import PersonIcon from "@mui/icons-material/Person";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { useLocation, useNavigate } from "react-router-dom";
import { API_BASE } from "../../utils/api";

function useQuery() {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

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
  const candidates = [
    c?.section_id,
    c?.section?.section_id,
    c?.sectionId,
    c?.section?.id,
    c?.id,
  ].filter(Boolean);

  const uuid = candidates.find((x) => isUuidLike(x));
  return uuid || candidates[0] || "";
}

function pickClassLabel(c) {
  return (
    c?.name ||
    c?.class_name ||
    c?.subject_name ||
    c?.code ||
    c?.section_code ||
    c?.section?.code ||
    "Class"
  );
}

// Canonical messaging API base.
// - If API_BASE (origin) is set, use absolute requests.
// - If API_BASE is empty, use relative requests (e.g. when front-end is reverse-proxied to the API).
const MESSAGES_API_BASE = (API_BASE ? `${API_BASE}/teacher/messages` : "/teacher/messages").replace(/\/$/, "");


function clog(...args) {
  // eslint-disable-next-line no-console
  console.log("%c[TeacherMessagesView]", "color:#2563eb;font-weight:800", ...args);
}

function toApiUrl(pathOrUrl) {
  const s = String(pathOrUrl || "");
  if (!s) return s;
  if (s.startsWith("http://") || s.startsWith("https://")) return s;

  // If we have a canonical API origin, prefix it. Otherwise keep URLs relative.
  if (!API_BASE) return s.startsWith("/") ? s : `/${s}`;
  return s.startsWith("/") ? `${API_BASE}${s}` : `${API_BASE}/${s}`;
}

/**
 * Determines whether a message should show the delete icon for the current teacher.
 * We don't have the teacher user_id in props here, so we rely on common backend flags.
 */
function canDeleteMessage(m) {
  if (!m || typeof m !== "object") return false;

  // Backend-provided explicit permission flag (preferred)
  if (m.can_delete === true || m.canDelete === true) return true;

  // Common "from me" flags
  if (m.is_from_me === true || m.isFromMe === true) return true;
  if (m.is_outgoing === true || m.isOutgoing === true) return true;
  if (String(m.direction || "").toUpperCase() === "OUT") return true;

  // Role/type checks
  const role = String(m.sender_role || m.senderRole || m.sender_type || m.senderType || "").toUpperCase();
  if (role === "TEACHER") return true;

  // Some schemas set sender_kind / actor_kind
  const kind = String(m.sender_kind || m.senderKind || m.actor_kind || m.actorKind || "").toUpperCase();
  if (kind === "TEACHER") return true;

  return false;
}

export default function TeacherMessagesView({ authHeaders, classes, onUnreadCountChange }) {
  const navigate = useNavigate();
  const location = useLocation();
  const query = useQuery();

  const [threads, setThreads] = useState([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threadsError, setThreadsError] = useState("");

  const [activeThreadId, setActiveThreadId] = useState(null);

  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState("");

  const [draft, setDraft] = useState("");

  // Compose dialog
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeType, setComposeType] = useState("BROADCAST_PARENTS"); // BROADCAST_PARENTS | BROADCAST_STUDENTS | PM_STUDENTS | PM_PARENTS
  const [composeSectionId, setComposeSectionId] = useState("");
  const [roster, setRoster] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState("");
  const [selectedRecipientIds, setSelectedRecipientIds] = useState([]);
  const [composeBody, setComposeBody] = useState("");

  const [rosterDebug, setRosterDebug] = useState(null);

  // Delete dialog
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null); // { messageId, threadId }
  const [deletingId, setDeletingId] = useState(null);

  // Delete thread dialog (archive for this user)
  const [deleteThreadOpen, setDeleteThreadOpen] = useState(false);
  const [deleteThreadTarget, setDeleteThreadTarget] = useState(null); // { threadId, title }
  const [deletingThreadId, setDeletingThreadId] = useState(null);

  const selectedSectionFromQueryRaw = query.get("sectionId") || "";
  const composeFromQuery = query.get("compose") === "1";

  const selectedSectionOptions = useMemo(() => {
    const list = Array.isArray(classes) ? classes : [];
    return list
      .map((c) => {
        const section_id = pickSectionIdFromClass(c);
        const label = pickClassLabel(c);
        const code =
          c?.code ||
          c?.section_code ||
          c?.section?.code ||
          c?.sectionCode ||
          c?.section?.section_code ||
          "";
        return { section_id, label, code };
      })
      .filter((x) => x.section_id);
  }, [classes]);

  const resolvedSectionFromQuery = useMemo(() => {
    const raw = String(selectedSectionFromQueryRaw || "").trim();
    if (!raw) return "";
    if (isUuidLike(raw)) return raw;

    const lower = raw.toLowerCase();
    const hit =
      selectedSectionOptions.find((o) => String(o.code || "").toLowerCase() === lower) ||
      selectedSectionOptions.find((o) => String(o.label || "").toLowerCase() === lower);

    return hit?.section_id || "";
  }, [selectedSectionFromQueryRaw, selectedSectionOptions]);

  const isBroadcast = useMemo(() => String(composeType || "").startsWith("BROADCAST_"), [composeType]);
  const isPm = useMemo(() => String(composeType || "").startsWith("PM_"), [composeType]);
  const targetIsParents = useMemo(() => String(composeType || "").endsWith("PARENTS"), [composeType]);
  const targetIsStudents = useMemo(() => String(composeType || "").endsWith("STUDENTS"), [composeType]);

  const fetchJson = async (url, options = {}) => {
    const method = String(options.method || "GET").toUpperCase();
    const fullUrl = toApiUrl(url);

    const reqHeaders = {
      "Content-Type": "application/json",
      ...(authHeaders || {}),
      ...(options.headers || {}),
    };

    clog("REQUEST", {
      method,
      url: fullUrl,
      authHeaderPresent: !!reqHeaders.Authorization,
      authHeaderPrefix: reqHeaders.Authorization ? String(reqHeaders.Authorization).slice(0, 18) + "…" : null,
    });

    const res = await fetch(fullUrl, {
      ...options,
      headers: reqHeaders,
      cache: "no-store",
    });

    const tmRouter = res.headers.get("x-tm-router");
    const tmReqId = res.headers.get("x-tm-req-id");
    const contentType = res.headers.get("content-type") || "";
    const txt = await res.text();

    let data = null;
    try {
      data = txt ? JSON.parse(txt) : null;
    } catch {
      data = { raw: txt };
    }

    clog("RESPONSE", {
      method,
      url: fullUrl,
      status: res.status,
      ok: res.ok,
      contentType,
      "x-tm-router": tmRouter,
      "x-tm-req-id": tmReqId,
      sample: JSON.stringify(data)?.slice(0, 200),
    });

    if (!res.ok) {
      const msg = data?.error || data?.message || `Request failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      err.payload = data;
      err.headers = { tmRouter, tmReqId };
      throw err;
    }

    if (data && typeof data === "object") {
      data.__headers = { tmRouter, tmReqId };
    }

    return data;
  };

  const loadThreads = async () => {
    setThreadsLoading(true);
    setThreadsError("");
    try {
      const data = await fetchJson(`${MESSAGES_API_BASE}/threads`);
      setThreads(Array.isArray(data?.threads) ? data.threads : []);
      if (onUnreadCountChange) {
        const c = Number(data?.unreadCount ?? data?.count ?? data?.unread_count ?? 0);
        if (!Number.isNaN(c)) onUnreadCountChange(c);
      }
    } catch (e) {
      setThreadsError(e?.message || "Failed to load threads");
    } finally {
      setThreadsLoading(false);
    }
  };

  const loadMessages = async (threadId) => {
    if (!threadId) return;
    setMessagesLoading(true);
    setMessagesError("");
    try {
      const data = await fetchJson(`${MESSAGES_API_BASE}/threads/${encodeURIComponent(threadId)}`);
      setMessages(Array.isArray(data?.messages) ? data.messages : []);

      fetch(`${MESSAGES_API_BASE}/threads/${encodeURIComponent(threadId)}/read`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeaders || {}),
        },
        cache: "no-store",
      }).catch(() => {});

      if (onUnreadCountChange) {
        fetchJson(`${MESSAGES_API_BASE}/unread-count`)
          .then((x) => {
            const c = Number(x?.count ?? x?.unreadCount ?? x?.unread_count ?? 0);
            if (!Number.isNaN(c)) onUnreadCountChange(c);
          })
          .catch(() => {});
      }
    } catch (e) {
      setMessagesError(e?.message || "Failed to load messages");
    } finally {
      setMessagesLoading(false);
    }
  };

  const openDelete = (threadId, messageId) => {
    if (!threadId || !messageId) return;
    setDeleteTarget({ threadId, messageId });
    setDeleteOpen(true);
  };

  const closeDelete = () => {
    setDeleteOpen(false);
    setDeleteTarget(null);
    setDeletingId(null);
  };

  const doDelete = async () => {
    const threadId = deleteTarget?.threadId;
    const messageId = deleteTarget?.messageId;
    if (!threadId || !messageId) return;

    setDeletingId(messageId);
    setMessagesError("");

    try {
      await fetchJson(`${MESSAGES_API_BASE}/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}`, {
        method: "DELETE",
      });

      // Optimistic UI: remove message locally
      setMessages((prev) => prev.filter((x) => (x.message_id || x.id) !== messageId));

      closeDelete();

      // Refresh thread list to update last_message preview / timestamps
      await loadThreads();

      // If thread now has no messages locally, reload for safety
      if (activeThreadId === threadId) {
        // keep it cheap: only reload if we just removed the last message in our local list
        // (or if backend might have re-ordered / changed last_message)
        await loadMessages(threadId);
      }
    } catch (e) {
      setMessagesError(e?.message || "Failed to delete message");
      setDeletingId(null);
    }
  };

  const openDeleteThread = (thread) => {
    const threadId = thread?.thread_id || thread?.threadId || thread?.id;
    if (!threadId) return;
    setDeleteThreadTarget({
      threadId,
      title: threadTitleForList(thread) || thread?.title || "Conversation",
    });
    setDeleteThreadOpen(true);
  };

  const closeDeleteThread = () => {
    setDeleteThreadOpen(false);
    setDeleteThreadTarget(null);
    setDeletingThreadId(null);
  };

  const doDeleteThread = async () => {
    const threadId = deleteThreadTarget?.threadId;
    if (!threadId) return;

    setDeletingThreadId(threadId);
    setThreadsError("");

    try {
      await fetchJson(`${MESSAGES_API_BASE}/threads/${encodeURIComponent(threadId)}`, {
        method: "DELETE",
      });

      // Optimistic UI: remove thread locally
      setThreads((prev) => prev.filter((t) => (t.thread_id || t.threadId || t.id) !== threadId));

      // If we're currently viewing this thread, clear the panel
      if (activeThreadId === threadId) {
        setActiveThreadId(null);
        setMessages([]);
        setDraft("");
      }

      closeDeleteThread();

      // Update unread count + thread list ordering
      await loadThreads();
    } catch (e) {
      setThreadsError(e?.message || "Failed to delete conversation");
      setDeletingThreadId(null);
    }
  };

  useEffect(() => {
    if (!authHeaders?.Authorization) return;
    loadThreads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authHeaders?.Authorization]);

  useEffect(() => {
    if (!composeFromQuery) return;
    setComposeOpen(true);

    const first = selectedSectionOptions?.[0]?.section_id || "";
    setComposeSectionId(resolvedSectionFromQuery || first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeFromQuery, resolvedSectionFromQuery, selectedSectionOptions]);

  // ✅ ONLY LOAD ROSTER FOR PM (NOT FOR BROADCAST)
  const rosterAbortRef = useRef(null);
  useEffect(() => {
    if (!composeOpen) return;

    // if broadcast -> do not fetch roster at all
    if (isBroadcast) {
      setRoster([]);
      setRosterLoading(false);
      setRosterError("");
      setRosterDebug(null);
      setSelectedRecipientIds([]); // broadcast uses backend "all"
      return;
    }

    // PM requires valid section + roster
    if (!composeSectionId || !isUuidLike(composeSectionId)) {
      setRoster([]);
      setRosterLoading(false);
      setRosterDebug(null);
      setRosterError(
        composeSectionId ? "Invalid class selection (missing section_id). Re-select the class." : ""
      );
      return;
    }

    try {
      if (rosterAbortRef.current) rosterAbortRef.current.abort();
    } catch {}
    const controller = new AbortController();
    rosterAbortRef.current = controller;

    setRosterLoading(true);
    setRosterError("");
    setRoster([]);
    setRosterDebug(null);

    const rosterKind = targetIsParents ? "parents" : "students";
    const url = `${MESSAGES_API_BASE}/sections/${encodeURIComponent(composeSectionId)}/${rosterKind}?debug=1`;

    (async () => {
      try {
        const data = await fetchJson(url, { signal: controller.signal });
        const listRaw =
          rosterKind === "parents"
            ? Array.isArray(data?.parents)
              ? data.parents
              : []
            : Array.isArray(data?.students)
              ? data.students
              : [];

        const list =
          rosterKind === "parents"
            ? listRaw.map((p) => ({
                id: p.user_id,
                label: p.full_name || p.email || "Parent",
                avatar_url: p.avatar_url || "",
              }))
            : listRaw.map((s) => ({
                id: s.student_id,
                label: s.full_name || s.student_no || "Student",
                avatar_url: s.avatar_url || "",
              }));

        setRoster(list);

        setRosterDebug({
          url: toApiUrl(url),
          sectionId: composeSectionId,
          count: list.length,
          sample: list.slice(0, 3),
          serverDebug: data?.debug || null,
          headers: data?.__headers || null,
        });

        if (list.length === 0) {
          setRosterError(
            data?.debug
              ? "Backend returned 0 recipients for this class. Check enrollments/student_guardians joins."
              : "Not hitting the teacherMessages router. Check response header x-tm-router."
          );
        }
      } catch (e) {
        if (e?.name === "AbortError") return;

        setRoster([]);
        setRosterDebug({
          url: toApiUrl(url),
          sectionId: composeSectionId,
          status: e?.status,
          error: e?.message,
          payload: e?.payload,
          headers: e?.headers || null,
        });

        if (e?.status === 401) setRosterError("Unauthorized. Token missing/expired.");
        else if (e?.status === 403) setRosterError("Forbidden. You are not allowed for this class.");
        else setRosterError(e?.message || "Failed to load roster");
      } finally {
        setRosterLoading(false);
      }
    })();

    return () => {
      try {
        controller.abort();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeOpen, composeType, composeSectionId, authHeaders?.Authorization, isBroadcast, targetIsParents, targetIsStudents]);

  const onSelectThread = (t) => {
    const id = t?.thread_id || t?.threadId || t?.id;
    if (!id) return;
    setActiveThreadId(id);
    loadMessages(id);
  };

  const activeThread = useMemo(() => {
    return threads.find((t) => (t.thread_id || t.threadId || t.id) === activeThreadId) || null;
  }, [threads, activeThreadId]);

  const sendMessage = async () => {
    const text = (draft || "").trim();
    if (!text || !activeThreadId) return;
    setDraft("");
    try {
      await fetchJson(`${MESSAGES_API_BASE}/threads/${encodeURIComponent(activeThreadId)}/messages`, {
        method: "POST",
        body: JSON.stringify({ body: text, body_format: "PLAIN" }),
      });
      await loadMessages(activeThreadId);
      await loadThreads();
    } catch (e) {
      setDraft(text);
      setMessagesError(e?.message || "Failed to send");
    }
  };

  const openCompose = () => {
    const first = selectedSectionOptions?.[0]?.section_id || "";
    const initial = resolvedSectionFromQuery || first;

    setComposeType("BROADCAST_PARENTS");
    setComposeSectionId(initial);
    setSelectedRecipientIds([]);
    setComposeBody("");
    setRoster([]);
    setRosterError("");
    setRosterDebug(null);
    setComposeOpen(true);

    navigate({ pathname: location.pathname, search: "" }, { replace: true });
  };

  const closeCompose = () => {
    setComposeOpen(false);
    setComposeType("BROADCAST_PARENTS");
    setSelectedRecipientIds([]);
    setComposeBody("");
    setRoster([]);
    setRosterError("");
    setRosterDebug(null);
    navigate({ pathname: location.pathname, search: "" }, { replace: true });
  };

  const toggleRecipient = (id) => {
    setSelectedRecipientIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const createThreadAndSend = async () => {
    const body = (composeBody || "").trim();
    if (!composeSectionId) return;
    if (!body) return;

    if (!isUuidLike(composeSectionId)) {
      setThreadsError("Invalid class selection (missing section_id). Please re-select the class.");
      return;
    }

    // PM must have selections; broadcast must NOT require selections
    if (isPm && selectedRecipientIds.length === 0) return;

    try {
      const payload = {
        section_id: composeSectionId,
        mode: isPm ? "PM" : "BROADCAST",
        target: targetIsParents ? "PARENTS" : "STUDENTS",
        // ✅ match backend: broadcast sends EMPTY arrays (backend decides "all")
        student_ids: targetIsStudents ? (isPm ? selectedRecipientIds : []) : [],
        recipient_user_ids: targetIsParents ? (isPm ? selectedRecipientIds : []) : [],
        body,
        body_format: "PLAIN",
      };

      const data = await fetchJson(`${MESSAGES_API_BASE}/threads`, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      const threadId = data?.thread_id || data?.threadId || null;

      closeCompose();
      await loadThreads();

      if (threadId) {
        setActiveThreadId(threadId);
        await loadMessages(threadId);
      }
    } catch (e) {
      setThreadsError(e?.message || "Failed to start message");
    }
  };

  function threadTitleForList(t) {
    // ✅ Prefer backend title (should include recipient name for PM if backend provides it)
    const title = t?.title;
    if (title) return title;
    return t?.thread_type === "DM" ? "Direct message" : "Group";
  }

  return (
    <Stack spacing={2}>
      <Paper
        elevation={3}
        sx={{
          p: 2,
          borderRadius: 3,
          border: "1px solid rgba(226,232,240,0.9)",
          backgroundColor: "#fff",
        }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
          <Stack direction="row" spacing={1.2} alignItems="center">
            <Box
              sx={{
                width: 38,
                height: 38,
                borderRadius: 2,
                bgcolor: "primary.light",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "primary.contrastText",
              }}
            >
              <MailOutlineIcon />
            </Box>
            <Box>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                Messages
              </Typography>
              <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }}>
                Broadcast to students/parents or send private messages
              </Typography>
            </Box>
          </Stack>

          <Button variant="contained" onClick={openCompose}>
            New message
          </Button>
        </Stack>
      </Paper>

      <Paper
        elevation={3}
        sx={{
          borderRadius: 3,
          border: "1px solid rgba(226,232,240,0.9)",
          backgroundColor: "#fff",
          overflow: "hidden",
        }}
      >
        <Stack direction={{ xs: "column", md: "row" }} sx={{ minHeight: 520 }}>
          {/* Thread list */}
          <Box sx={{ width: { xs: "100%", md: 360 }, borderRight: { md: "1px solid rgba(226,232,240,0.9)" }, overflow: "hidden" }}>
            <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ p: 1.5 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                Conversations
              </Typography>
              <Button size="small" onClick={loadThreads} disabled={threadsLoading}>
                Refresh
              </Button>
            </Stack>
            <Divider />
            {threadsLoading ? (
              <Stack sx={{ p: 2 }} direction="row" spacing={1} alignItems="center">
                <CircularProgress size={18} />
                <Typography variant="body2">Loading…</Typography>
              </Stack>
            ) : threadsError ? (
              <Typography color="error" variant="body2" sx={{ p: 2 }}>
                {threadsError}
              </Typography>
            ) : threads.length === 0 ? (
              <Typography variant="body2" sx={{ p: 2, color: "text.secondary" }}>
                No conversations yet.
              </Typography>
            ) : (
              <List disablePadding>
                {threads.map((t) => {
                  const id = t.thread_id || t.threadId || t.id;
                  const title = threadTitleForList(t);
                  const last = t.last_message_body || "";
                  const unread = Number(t.unread_count || 0) > 0;
                  return (
                    <ListItemButton
                      key={id}
                      selected={id === activeThreadId}
                      onClick={() => onSelectThread(t)}
                      alignItems="flex-start"
                      sx={{ py: 1.1, overflow: "hidden" }}
                    >
                      <Avatar sx={{ mr: 1.2 }} variant="rounded">
                        {t.thread_type === "DM" ? <PersonIcon /> : <GroupIcon />}
                      </Avatar>
                      <ListItemText
                        sx={{ minWidth: 0, pr: 1 }}
                        primary={
                          <Stack direction="row" alignItems="center" spacing={1}>
                            <Typography variant="subtitle2" sx={{ fontWeight: 700, flex: 1, minWidth: 0 }} noWrap>
                              {title}
                            </Typography>
                            {unread && <Badge color="error" variant="dot" />}
                          </Stack>
                        }
                        secondary={
                          <Typography
                            variant="caption"
                            noWrap
                            sx={{
                              color: "text.secondary",
                              display: "block",
                              maxWidth: "100%",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {last}
                          </Typography>
                        }
                      />

                      <IconButton
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeleteThread(t);
                        }}
                        sx={{ ml: 1, mt: 0.3 }}
                        title="Delete conversation"
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </ListItemButton>
                  );
                })}
              </List>
            )}
          </Box>

          {/* Messages */}
          <Box sx={{ flex: 1, display: "flex", flexDirection: "column" }}>
            <Box sx={{ p: 1.5, borderBottom: "1px solid rgba(226,232,240,0.9)" }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>
                {activeThread?.title || "Select a conversation"}
              </Typography>
              {activeThread?.last_message_at && (
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  Updated {fmtTime(activeThread.last_message_at)}
                </Typography>
              )}
            </Box>

            <Box sx={{ flex: 1, p: 2, overflowY: "auto" }}>
              {messagesLoading ? (
                <Stack direction="row" spacing={1} alignItems="center">
                  <CircularProgress size={18} />
                  <Typography variant="body2">Loading messages…</Typography>
                </Stack>
              ) : messagesError ? (
                <Typography color="error" variant="body2">
                  {messagesError}
                </Typography>
              ) : !activeThreadId ? (
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                  Choose a conversation on the left, or start a new message.
                </Typography>
              ) : messages.length === 0 ? (
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                  No messages yet.
                </Typography>
              ) : (
                <Stack spacing={1.2}>
                  {messages.map((m) => {
                    const messageId = m.message_id || m.id;
                    const deletable = canDeleteMessage(m);
                    const isDeleting = deletingId && messageId === deletingId;

                    return (
                      <Paper
                        key={messageId}
                        elevation={0}
                        sx={{
                          p: 1.2,
                          borderRadius: 2,
                          border: "1px solid rgba(226,232,240,0.9)",
                          backgroundColor: "rgba(248,250,252,0.9)",
                        }}
                      >
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Avatar sx={{ width: 26, height: 26 }} src={m.sender_avatar_url || ""}>
                            {(m.sender_full_name || "U").slice(0, 1).toUpperCase()}
                          </Avatar>

                          <Typography variant="subtitle2" sx={{ fontWeight: 800, flex: 1, minWidth: 0 }} noWrap>
                            {m.sender_full_name || "Unknown"}
                          </Typography>

                          <Typography variant="caption" sx={{ color: "text.secondary", mr: 0.5 }}>
                            {fmtTime(m.created_at)}
                          </Typography>

                          {deletable && (
                            <IconButton
                              size="small"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDelete(activeThreadId, messageId);
                              }}
                              disabled={!!isDeleting}
                              sx={{ ml: 0.2 }}
                              title="Delete message"
                            >
                              <DeleteOutlineIcon fontSize="small" />
                            </IconButton>
                          )}
                        </Stack>

                        <Typography variant="body2" sx={{ mt: 0.8, whiteSpace: "pre-wrap" }}>
                          {m.body}
                        </Typography>
                      </Paper>
                    );
                  })}
                </Stack>
              )}
            </Box>

            <Divider />
            <Box sx={{ p: 1.5 }}>
              <Stack direction="row" spacing={1} alignItems="flex-end">
                <TextField
                  fullWidth
                  minRows={1}
                  maxRows={4}
                  multiline
                  placeholder="Type a message…"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={!activeThreadId}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                />
                <IconButton color="primary" onClick={sendMessage} disabled={!activeThreadId || !(draft || "").trim()}>
                  <SendIcon />
                </IconButton>
              </Stack>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Press Enter to send, Shift+Enter for a new line.
              </Typography>
            </Box>
          </Box>
        </Stack>
      </Paper>

      {/* Delete confirm */}
      <Dialog open={deleteOpen} onClose={closeDelete} maxWidth="xs" fullWidth>
        <DialogTitle>Delete message?</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            This will remove the message from the conversation.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDelete} disabled={!!deletingId}>
            Cancel
          </Button>
          <Button variant="contained" color="error" onClick={doDelete} disabled={!!deletingId}>
            {deletingId ? "Deleting…" : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete conversation confirm */}
      <Dialog open={deleteThreadOpen} onClose={closeDeleteThread} maxWidth="xs" fullWidth>
        <DialogTitle>Delete conversation?</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            This will remove the conversation from your list only.
          </Typography>
          {deleteThreadTarget?.title && (
            <Typography variant="subtitle2" sx={{ mt: 1, fontWeight: 700 }} noWrap>
              {deleteThreadTarget.title}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDeleteThread} disabled={!!deletingThreadId}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={doDeleteThread}
            disabled={!!deletingThreadId}
          >
            {deletingThreadId ? "Deleting…" : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Compose */}
      <Dialog open={composeOpen} onClose={closeCompose} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          Start a message
          <IconButton onClick={closeCompose}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers>
          <Stack spacing={2}>
            <TextField
              select
              label="Class"
              value={composeSectionId}
              onChange={(e) => {
                setComposeSectionId(e.target.value);
                setSelectedRecipientIds([]);
                setRoster([]);
                setRosterError("");
                setRosterDebug(null);
              }}
              fullWidth
            >
              {selectedSectionOptions.map((c) => (
                <MenuItem key={c.section_id} value={c.section_id}>
                  {c.label}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              label="Type"
              value={composeType}
              onChange={(e) => {
                const v = e.target.value;
                setComposeType(v);
                setSelectedRecipientIds([]);
                setRoster([]);
                setRosterError("");
                setRosterDebug(null);
              }}
              fullWidth
            >
              <MenuItem value="BROADCAST_PARENTS">Broadcast to parents</MenuItem>
              <MenuItem value="BROADCAST_STUDENTS">Broadcast to students</MenuItem>
              <MenuItem value="PM_STUDENTS">Private message to selected students</MenuItem>
              <MenuItem value="PM_PARENTS">Private message to selected parents</MenuItem>
            </TextField>

            {/* ✅ BROADCAST INFO (NO LIST, NO FETCH) */}
            {composeSectionId && isUuidLike(composeSectionId) && isBroadcast && (
              <Paper variant="outlined" sx={{ p: 1.2, borderRadius: 2, borderColor: "rgba(226,232,240,0.9)" }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>
                  Recipients
                </Typography>
                <Typography variant="body2" sx={{ mt: 0.5, color: "text.secondary" }}>
                  This broadcast will be sent to <b>ALL {targetIsParents ? "parents" : "students"}</b> in this class.
                </Typography>
              </Paper>
            )}

            {/* ✅ PM RECIPIENT SELECTION (CHECKBOX LIST) */}
            {composeSectionId && isUuidLike(composeSectionId) && isPm && (
              <Paper variant="outlined" sx={{ p: 1.2, borderRadius: 2, borderColor: "rgba(226,232,240,0.9)" }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 1 }}>
                  Choose recipients
                </Typography>

                {rosterLoading ? (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={18} />
                    <Typography variant="body2">Loading roster…</Typography>
                  </Stack>
                ) : rosterError ? (
                  <Stack spacing={1}>
                    <Typography color="error" variant="body2">
                      {rosterError}
                    </Typography>
                    {rosterDebug && (
                      <Typography variant="caption" sx={{ color: "text.secondary", whiteSpace: "pre-wrap" }}>
                        {JSON.stringify(rosterDebug, null, 2)}
                      </Typography>
                    )}
                  </Stack>
                ) : roster.length === 0 ? (
                  <Stack spacing={1}>
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                      No recipients found in this class.
                    </Typography>
                    {rosterDebug && (
                      <Typography variant="caption" sx={{ color: "text.secondary", whiteSpace: "pre-wrap" }}>
                        {JSON.stringify(rosterDebug, null, 2)}
                      </Typography>
                    )}
                  </Stack>
                ) : (
                  <List dense disablePadding sx={{ maxHeight: 240, overflowY: "auto" }}>
                    {(() => {
                      const allIds = roster.map((x) => x.id).filter(Boolean);
                      const selectedCount = selectedRecipientIds.filter((id) => allIds.includes(id)).length;
                      const allSelected = allIds.length > 0 && selectedCount === allIds.length;
                      const partiallySelected = selectedCount > 0 && selectedCount < allIds.length;

                      const toggleAll = () => {
                        if (allSelected) setSelectedRecipientIds([]);
                        else setSelectedRecipientIds(allIds);
                      };

                      return (
                        <ListItemButton onClick={toggleAll} sx={{ borderRadius: 1, mx: 0.5, my: 0.25 }}>
                          <Checkbox
                            checked={allSelected}
                            indeterminate={partiallySelected}
                            tabIndex={-1}
                            disableRipple
                            sx={{ p: 0.5, mr: 1 }}
                          />
                          <ListItemText
                            primary={allSelected ? "All selected" : partiallySelected ? "Some selected" : "Select all"}
                            secondary={targetIsParents ? "Parents list" : "Students list"}
                            primaryTypographyProps={{ noWrap: true }}
                            secondaryTypographyProps={{ noWrap: true }}
                          />
                        </ListItemButton>
                      );
                    })()}

                    {roster.map((r) => {
                      const id = r.id;
                      const selected = id ? selectedRecipientIds.includes(id) : false;

                      return (
                        <ListItemButton
                          key={id}
                          onClick={() => id && toggleRecipient(id)}
                          selected={selected}
                          sx={{ borderRadius: 1, mx: 0.5, my: 0.25 }}
                        >
                          <Checkbox checked={selected} tabIndex={-1} disableRipple sx={{ p: 0.5, mr: 1 }} />
                          <Avatar src={r.avatar_url || ""} sx={{ width: 26, height: 26, mr: 1 }}>
                            {(r.label || "?").slice(0, 1).toUpperCase()}
                          </Avatar>
                          <ListItemText
                            primary={r.label}
                            secondary={targetIsParents ? "Parent" : "Student"}
                            primaryTypographyProps={{ noWrap: true }}
                            secondaryTypographyProps={{ noWrap: true }}
                          />
                        </ListItemButton>
                      );
                    })}
                  </List>
                )}
              </Paper>
            )}

            <TextField
              label="Message"
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
              multiline
              minRows={4}
              fullWidth
              placeholder="Write your message…"
            />
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button onClick={closeCompose}>Cancel</Button>
          <Button
            variant="contained"
            onClick={createThreadAndSend}
            disabled={
              !composeSectionId ||
              !(composeBody || "").trim() ||
              (isPm && selectedRecipientIds.length === 0)
            }
          >
            Send
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
