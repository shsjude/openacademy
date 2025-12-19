// C:\Users\otunb\openacademy\client\src\pages\teacher\TeacherTaskReadPage.jsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "react-oidc-context";

import {
  Box,
  Paper,
  Stack,
  Typography,
  Toolbar,
  Button,
  TextField,
  MenuItem,
  CircularProgress,
  Divider,
  Chip,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  Avatar,
  IconButton,
  Tooltip,
  FormHelperText,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EditIcon from "@mui/icons-material/Edit";
import SaveIcon from "@mui/icons-material/Save";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import FolderIcon from "@mui/icons-material/Folder";
import LockIcon from "@mui/icons-material/Lock";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import DownloadIcon from "@mui/icons-material/Download";
import DescriptionIcon from "@mui/icons-material/Description";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import HistoryIcon from "@mui/icons-material/History";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import RefreshIcon from "@mui/icons-material/Refresh";

import TeacherTopBar from "../../components/TeacherTopBar";
import TeacherSidebar from "../../components/TeacherSidebar";
import RichTextEditorLite from "../../components/RichTextEditorLite";

const BRAND_NAME = "SkoolHarbor";
const API_BASE =
  (typeof process !== "undefined" &&
    process.env &&
    (process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL)) ||
  "http://localhost:3001";

const APP_FONT =
  "Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, 'Apple Color Emoji','Segoe UI Emoji'";

function safeText(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return String(v);
}

function isoToDateValue(v) {
  if (!v) return "";
  const s = String(v);
  return s.slice(0, 10);
}

function getBearerToken(auth) {
  const u = auth?.user || null;
  return (
    (u && typeof u.id_token === "string" && u.id_token) ||
    (u && typeof u.access_token === "string" && u.access_token) ||
    ""
  );
}

async function readJsonSafe(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function formatDateTime(v) {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return safeText(v);
  try {
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return d.toISOString();
  }
}

/**
 * Decide label:
 * - If submitted: EARLY / LATE / ON TIME / SUBMITTED
 * - If not: WAITING
 */
function computeSubmissionStatus({ submittedAt, dueAt }) {
  if (!submittedAt) return "WAITING";
  if (!dueAt) return "SUBMITTED";

  const sub = new Date(submittedAt).getTime();
  const due = new Date(dueAt).getTime();

  if (Number.isNaN(sub) || Number.isNaN(due)) return "SUBMITTED";
  if (sub < due) return "EARLY";
  if (sub === due) return "ON TIME";
  return "LATE";
}

function statusChipSx(status) {
  const s = String(status || "").toUpperCase();
  if (s === "EARLY") return { bgcolor: "#22c55e", color: "white", fontWeight: 900 };
  if (s === "LATE") return { bgcolor: "#ef4444", color: "white", fontWeight: 900 };
  if (s === "ON TIME" || s === "ON_TIME") return { bgcolor: "#3b82f6", color: "white", fontWeight: 900 };
  if (s === "SUBMITTED") return { bgcolor: "#6366f1", color: "white", fontWeight: 900 };
  return { bgcolor: "#64748b", color: "white", fontWeight: 900 }; // WAITING
}

/**
 * ✅ Multiple submissions endpoint:
 * GET /teacher/tasks/:taskId/submissions/all
 *
 * Returns roster students with `history: []` per student.
 */
async function fetchTaskSubmissions({ authHeaders, taskId }) {
  if (!authHeaders || !taskId) return [];
  try {
    const res = await fetch(
      `${API_BASE}/teacher/tasks/${encodeURIComponent(taskId)}/submissions/all`,
      { headers: authHeaders, cache: "no-store" }
    );

    const data = await readJsonSafe(res);

    // Fallback: if the /all endpoint isn't available yet, silently try the "latest" endpoint
    if (!res.ok) {
      try {
        const res2 = await fetch(`${API_BASE}/teacher/tasks/${encodeURIComponent(taskId)}/submissions`, {
          headers: authHeaders,
          cache: "no-store",
        });
        const data2 = await readJsonSafe(res2);
        if (!res2.ok) return [];
        return Array.isArray(data2?.submissions) ? data2.submissions : [];
      } catch {
        return [];
      }
    }

    return Array.isArray(data?.submissions) ? data.submissions : [];
  } catch {
    return [];
  }
}

/**
 * Attendance roster endpoint (date-aware).
 * IMPORTANT: This page is Dropbox; we do NOT show the "no class day / attendance locked" warning here.
 * We will still try this endpoint first because it can return roster quickly on normal class days.
 */
async function fetchRosterFromAttendance({ authHeaders, sectionId, date }) {
  if (!authHeaders || !sectionId) return { students: [], error: "", isClassDay: true };

  const params = new URLSearchParams();
  if (date) params.set("date", date);

  const res = await fetch(
    `${API_BASE}/teacher/classes/${encodeURIComponent(sectionId)}/attendance?${params.toString()}`,
    { headers: authHeaders, cache: "no-store" }
  );

  const data = await readJsonSafe(res);

  // If API says it's not a class day, DO NOT surface any warning on this page.
  // We simply signal caller to use fallback roster endpoint.
  if (data?.is_class_day === false) {
    return { students: [], error: "", isClassDay: false };
  }

  if (!res.ok) throw new Error(data?.error || "Failed to load class roster");

  return {
    students: Array.isArray(data?.students) ? data.students : [],
    error: "",
    isClassDay: true,
  };
}

/**
 * ✅ Fallback roster endpoint (ALWAYS returns students)
 * GET /teacher/classes/:sectionId/roster
 */
async function fetchRosterAlways({ authHeaders, sectionId }) {
  if (!authHeaders || !sectionId) return [];
  const res = await fetch(`${API_BASE}/teacher/classes/${encodeURIComponent(sectionId)}/roster`, {
    headers: authHeaders,
    cache: "no-store",
  });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.error || "Failed to load roster");
  return Array.isArray(data?.students) ? data.students : [];
}

/* =========================
   ✅ Standards + Strands grouping
   ========================= */
function groupStandards(standardsRows = []) {
  const map = new Map();
  for (const r of Array.isArray(standardsRows) ? standardsRows : []) {
    const sc = safeText(r?.standard_code || "").trim() || "UNKNOWN";
    if (!map.has(sc)) {
      map.set(sc, {
        standard_code: sc,
        standard_title: safeText(r?.standard_title || "").trim(),
        standard_description: safeText(r?.standard_description || "").trim(),
        strands: [],
      });
    }
    if (r?.strand_code) {
      map.get(sc).strands.push({
        strand_code: safeText(r?.strand_code || "").trim(),
        strand_title: safeText(r?.strand_title || "").trim(),
      });
    }
  }
  return Array.from(map.values());
}

/* =========================
   ✅ File open helpers (NO preview dialog)
   ========================= */
function getFileUrls(f) {
  const open = safeText(f?.file_open_url || "") || safeText(f?.open_url || "");
  const download = safeText(f?.file_download_url || "") || safeText(f?.download_url || "");
  const legacy = safeText(f?.file_url || f?.url || "");
  return {
    open_url: open || legacy,
    download_url: download || legacy,
    legacy_url: legacy || open || download,
  };
}

const CARD_SX = {
  p: { xs: 2, md: 2.5 },
  borderRadius: 3,
  backgroundColor: "#ffffff",
  border: "1px solid rgba(226,232,240,0.9)",
};

const ICON_BTN_SX = {
  width: 34,
  height: 34,
  borderRadius: 999,
  border: "1px solid rgba(226,232,240,0.9)",
  backgroundColor: "#fff",
  flex: "0 0 auto",
  "&:hover": { backgroundColor: "rgba(15,23,42,0.04)" },
};

export default function TeacherTaskReadPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { taskId } = useParams();

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "Teacher";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  // topbar avatar
  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const token = getBearerToken(auth);
  const authHeaders = useMemo(() => (token ? { Authorization: `Bearer ${token}` } : null), [token]);

  // sidebar class data
  const navState = location?.state || {};
  const [classes, setClasses] = useState(Array.isArray(navState?.classes) ? navState.classes : []);
  const [classesLoading, setClassesLoading] = useState(!!navState?.classesLoading);
  const [classesError, setClassesError] = useState(navState?.classesError || "");
  const [selectedClassId, setSelectedClassId] = useState(
    navState?.selectedClassId ||
      navState?.selectedSection?.section_id ||
      navState?.section_id ||
      null
  );
  const selectedSection = navState?.selectedSection || null;

  // task state
  const [loading, setLoading] = useState(true);
  const [task, setTask] = useState(null);
  const [error, setError] = useState("");

  // edit state
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [type, setType] = useState("FORMATIVE");
  const [dueDate, setDueDate] = useState("");
  const [weight, setWeight] = useState("1");
  const [description, setDescription] = useState("");
  const [allowDropbox, setAllowDropbox] = useState(false);

  // delete confirm
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Dropbox roster state
  const [rosterDate, setRosterDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState("");
  const [rosterStudents, setRosterStudents] = useState([]);

  // submissions
  const [subLoading, setSubLoading] = useState(false);
  const [submissions, setSubmissions] = useState([]);

  // ✅ Attempt dialog
  const [attemptsOpen, setAttemptsOpen] = useState(false);
  const [attemptsStudent, setAttemptsStudent] = useState(null);

  // ✅ Standards/Strands
  const [attachedStandardsRows, setAttachedStandardsRows] = useState([]);
  const [attachedStdLoading, setAttachedStdLoading] = useState(false);
  const [attachedStdError, setAttachedStdError] = useState("");

  const grouped = useMemo(() => groupStandards(attachedStandardsRows), [attachedStandardsRows]);

  const from = (location.state && location.state.from) || null;

  // ✅ DOC/DOCX preview dialog state
  const [docPreviewOpen, setDocPreviewOpen] = useState(false);
  const [docPreviewName, setDocPreviewName] = useState("");
  const [docPreviewOpenUrl, setDocPreviewOpenUrl] = useState("");
  const [docPreviewDownloadUrl, setDocPreviewDownloadUrl] = useState("");
  const [docPreviewEmbedUrl, setDocPreviewEmbedUrl] = useState("");

  const isDocFile = useCallback((name, url) => {
    const n = safeText(name || "").toLowerCase();
    const u = safeText(url || "").toLowerCase();
    return n.endsWith(".docx") || n.endsWith(".doc") || u.includes(".docx") || u.includes(".doc");
  }, []);

  const buildOfficeEmbedUrl = useCallback((fileUrl) => {
    const u = safeText(fileUrl || "");
    if (!u) return "";
    return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(u)}`;
  }, []);

  const openDocPreview = useCallback(
    ({ name, openUrl, downloadUrl }) => {
      const resolvedOpen = safeText(openUrl || "");
      const resolvedDownload = safeText(downloadUrl || "");
      const resolved = resolvedOpen || resolvedDownload;

      if (!resolved) return;

      setDocPreviewName(safeText(name || "Document"));
      setDocPreviewOpenUrl(resolvedOpen || resolved);
      setDocPreviewDownloadUrl(resolvedDownload || resolved);
      setDocPreviewEmbedUrl(buildOfficeEmbedUrl(resolvedOpen || resolved));
      setDocPreviewOpen(true);
    },
    [buildOfficeEmbedUrl]
  );

  const closeDocPreview = useCallback(() => {
    setDocPreviewOpen(false);
    setDocPreviewName("");
    setDocPreviewOpenUrl("");
    setDocPreviewDownloadUrl("");
    setDocPreviewEmbedUrl("");
  }, []);

  const openFileInBrowser = useCallback(
    (url, name) => {
      if (!url) return;

      // ✅ DOC/DOCX: open in scrollable preview dialog (so it does NOT auto-download)
      if (isDocFile(name, url)) {
        openDocPreview({ name, openUrl: url, downloadUrl: url });
        return;
      }

      window.open(url, "_blank", "noopener,noreferrer");
    },
    [isDocFile, openDocPreview]
  );

  const downloadFile = useCallback((url, name) => {
    if (!url) return;
    try {
      const a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.download = safeText(name || "");
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }, []);

  const hydrateFormFromTask = useCallback((t) => {
    setTitle(safeText(t?.title || ""));
    setType(safeText(t?.type || "FORMATIVE").toUpperCase());
    setDueDate(isoToDateValue(t?.due_at));
    setWeight(t?.weight === undefined || t?.weight === null ? "1" : String(t.weight));
    setDescription(t?.description ? safeText(t.description) : "");
    setAllowDropbox(!!t?.allow_dropbox_submission);
  }, []);

  // ---------------- logout ----------------
  const handleLogout = async () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl";
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain = "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

    try {
      localStorage.removeItem("app_user");

      if (auth && typeof auth.removeUser === "function") {
        await auth.removeUser();
      } else {
        try {
          const prefix = "oidc.user:";
          Object.keys(sessionStorage).forEach((key) => {
            if (key.startsWith(prefix)) sessionStorage.removeItem(key);
          });
          Object.keys(localStorage).forEach((key) => {
            if (key.startsWith(prefix)) localStorage.removeItem(key);
          });
        } catch (e) {
          console.warn("Failed to clear OIDC storage", e);
        }
      }
    } catch (err) {
      console.error("Error during local logout:", err);
    } finally {
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  const handleAvatarClick = () => {
    if (fileInputRef.current && !uploadingAvatar) fileInputRef.current.click();
  };

  const handleAvatarSelected = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      if (!file.type.startsWith("image/")) {
        alert("Please select an image file (JPG, PNG, or WEBP).");
        event.target.value = "";
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        alert("Please select an image smaller than 2MB.");
        event.target.value = "";
        return;
      }
      if (!auth?.user?.id_token) {
        alert("You are not authenticated.");
        event.target.value = "";
        return;
      }

      setUploadingAvatar(true);

      const formData = new FormData();
      formData.append("avatar", file);

      const res = await fetch(`${API_BASE}/auth/me/avatar`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.user.id_token}` },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to upload avatar");

      if (data.avatar_url) {
        setAvatarUrl(data.avatar_url);
        const updatedUser = { ...(appUser || {}), avatar_url: data.avatar_url };
        localStorage.setItem("app_user", JSON.stringify(updatedUser));
      }
    } catch (err) {
      console.error("Avatar upload failed:", err);
      alert(err.message || "Failed to upload avatar");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  };

  // ---------------- load sidebar classes if not passed ----------------
  const fetchClasses = useCallback(async () => {
    if (!authHeaders) return;
    try {
      setClassesLoading(true);
      setClassesError("");

      const res = await fetch(`${API_BASE}/teacher/classes`, {
        headers: authHeaders,
        cache: "no-store",
      });

      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || "Failed to load classes");

      setClasses(Array.isArray(data?.items) ? data.items : []);
    } catch (e) {
      setClassesError(e.message || "Failed to load classes");
      setClasses([]);
    } finally {
      setClassesLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    if (!authHeaders) return;
    if (Array.isArray(navState?.classes) && navState.classes.length) return;
    fetchClasses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authHeaders]);

  // ---------------- load task ----------------
  const loadTask = useCallback(async () => {
    if (!authHeaders) return;
    if (!taskId) return;

    try {
      setLoading(true);
      setError("");

      const res = await fetch(`${API_BASE}/teacher/tasks/${encodeURIComponent(taskId)}`, {
        headers: authHeaders,
        cache: "no-store",
      });

      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || "Failed to load task");

      setTask(data);

      if (!editing) {
        hydrateFormFromTask(data);
      }

      if (data?.section_id) setSelectedClassId(data.section_id);
    } catch (e) {
      console.error("[TeacherTaskReadPage] load error", e);
      setError(e?.message || "Failed to load task");
      setTask(null);
    } finally {
      setLoading(false);
    }
  }, [authHeaders, taskId, hydrateFormFromTask, editing]);

  useEffect(() => {
    if (!authHeaders) return;
    loadTask();
  }, [authHeaders, loadTask]);

  // ✅ Load unit standards/strands
  const fetchUnitForStandardsDisplay = useCallback(
    async (unitId) => {
      if (!authHeaders || !unitId) return;

      setAttachedStdLoading(true);
      setAttachedStdError("");
      setAttachedStandardsRows([]);

      try {
        const res = await fetch(`${API_BASE}/teacher/units/${encodeURIComponent(unitId)}`, {
          headers: authHeaders,
          cache: "no-store",
        });
        const data = await readJsonSafe(res);
        if (!res.ok) throw new Error(data?.error || "Failed to load Unit standards/strands.");

        const rows = Array.isArray(data?.standards) ? data.standards : [];
        setAttachedStandardsRows(rows);

        if (!rows.length) {
          setAttachedStdError(
            "No standards/strands are attached to this Unit yet. Add them in Unit Planning (Edit Unit)."
          );
        }
      } catch (e) {
        setAttachedStdError(e?.message || "Failed to load Unit standards/strands.");
        setAttachedStandardsRows([]);
      } finally {
        setAttachedStdLoading(false);
      }
    },
    [authHeaders]
  );

  useEffect(() => {
    setAttachedStandardsRows([]);
    setAttachedStdError("");
    if (task?.unit_id) fetchUnitForStandardsDisplay(task.unit_id);
  }, [task?.unit_id, fetchUnitForStandardsDisplay]);

  // ---------------- load roster + submissions when task ready ----------------
  const loadDropboxData = useCallback(async () => {
    if (!authHeaders) return;
    if (!task?.section_id) return;

    // 1) roster (attendance first, then fallback roster endpoint)
    try {
      setRosterLoading(true);
      setRosterError("");
      setRosterStudents([]);

      const attendanceRoster = await fetchRosterFromAttendance({
        authHeaders,
        sectionId: task.section_id,
        date: rosterDate,
      });

      if (attendanceRoster?.isClassDay === false) {
        const fallbackStudents = await fetchRosterAlways({
          authHeaders,
          sectionId: task.section_id,
        });
        setRosterStudents(fallbackStudents);
        setRosterError("");
      } else {
        const s = Array.isArray(attendanceRoster?.students) ? attendanceRoster.students : [];
        if (s.length > 0) {
          setRosterStudents(s);
          setRosterError("");
        } else {
          const fallbackStudents = await fetchRosterAlways({
            authHeaders,
            sectionId: task.section_id,
          });
          setRosterStudents(fallbackStudents);
          setRosterError(fallbackStudents.length ? "" : "");
        }
      }
    } catch (e) {
      try {
        const fallbackStudents = await fetchRosterAlways({
          authHeaders,
          sectionId: task.section_id,
        });
        setRosterStudents(fallbackStudents);
        setRosterError("");
      } catch (e2) {
        setRosterError(e2?.message || e?.message || "Failed to load roster");
        setRosterStudents([]);
      }
    } finally {
      setRosterLoading(false);
    }

    // 2) submissions (multi-submissions supported)
    try {
      setSubLoading(true);
      const subs = await fetchTaskSubmissions({ authHeaders, taskId: task.task_id });
      setSubmissions(Array.isArray(subs) ? subs : []);
    } finally {
      setSubLoading(false);
    }
  }, [authHeaders, task?.section_id, task?.task_id, rosterDate]);

  useEffect(() => {
    if (!authHeaders) return;
    if (!task) return;
    loadDropboxData();
  }, [authHeaders, task, loadDropboxData]);

  // Map submissions by student_id for quick lookup
  const subByStudent = useMemo(() => {
    const map = new Map();
    for (const s of Array.isArray(submissions) ? submissions : []) {
      if (s?.student_id) map.set(s.student_id, s);
    }
    return map;
  }, [submissions]);

  // Normalize: support BOTH shapes:
  // - old/latest endpoint: { submitted_at, files: [] }
  // - new/all endpoint:    { history: [{ submitted_at, files: [] }, ...] }
  function getLatestAttempt(sub) {
    if (!sub) return null;
    const hist = Array.isArray(sub?.history) ? sub.history : null;
    if (hist && hist.length > 0) return hist[0];
    if (sub?.submitted_at || (Array.isArray(sub?.files) && sub.files.length > 0)) {
      return {
        submission_id: sub?.submission_id || null,
        submitted_at: sub?.submitted_at || null,
        notes: sub?.notes || null,
        graded: sub?.graded === true,
        grade_id: sub?.grade_id || null,
        files: Array.isArray(sub?.files) ? sub.files : [],
      };
    }
    return null;
  }

  function getAttemptHistory(sub) {
    if (!sub) return [];
    const hist = Array.isArray(sub?.history) ? sub.history : null;
    if (hist) return hist;
    const latest = getLatestAttempt(sub);
    return latest ? [latest] : [];
  }

  const submittedCount = useMemo(() => {
    let c = 0;
    for (const st of rosterStudents) {
      const sub = subByStudent.get(st?.student_id);
      const latest = getLatestAttempt(sub);
      const files = Array.isArray(latest?.files) ? latest.files : [];
      const submittedAt = latest?.submitted_at || null;
      if (submittedAt || files.length > 0) c += 1;
    }
    return c;
  }, [rosterStudents, subByStudent]);

  // ---------------- actions ----------------
  const goBack = () => {
    if (from) navigate(from);
    else navigate("/teacher/units");
  };

  // ✅ FIX: hydrate FIRST, then enable editing
  const handleStartEdit = () => {
    if (!task) return;
    hydrateFormFromTask(task);
    setEditing(true);
  };

  const handleCancelEdit = () => {
    if (task) hydrateFormFromTask(task);
    setEditing(false);
  };

  const handleSave = async () => {
    if (!task || !authHeaders) return;

    const t = String(title || "").trim();
    if (!t) {
      setError("Title cannot be empty.");
      return;
    }

    // Normalize “empty” HTML -> null
    const html = String(description || "").trim();
    const textOnly = html
      .replace(/<\/?[^>]+(>|$)/g, "")
      .replace(/\u00A0/g, " ")
      .trim();
    const normalizedDesc = textOnly.length ? html : "";

    const payload = {
      title: t,
      type: String(type || "").toUpperCase(),
      due_at: dueDate ? `${dueDate}T00:00:00.000Z` : null,
      weight: weight === "" ? 1 : Number(weight),
      description: normalizedDesc === "" ? null : String(normalizedDesc),
      allow_dropbox_submission: !!allowDropbox,
    };

    try {
      setSaving(true);
      setError("");

      const res = await fetch(
        `${API_BASE}/teacher/units/${encodeURIComponent(task.unit_id)}/tasks/${encodeURIComponent(
          task.task_id
        )}`,
        {
          method: "PUT",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || "Failed to update task");

      setTask(data);
      hydrateFormFromTask(data);
      setEditing(false);
    } catch (e) {
      console.error("[TeacherTaskReadPage] save error", e);
      setError(e?.message || "Failed to update task");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!task || !authHeaders) return;

    try {
      setDeleting(true);
      setError("");

      const res = await fetch(
        `${API_BASE}/teacher/units/${encodeURIComponent(task.unit_id)}/tasks/${encodeURIComponent(
          task.task_id
        )}`,
        { method: "DELETE", headers: authHeaders }
      );

      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || "Failed to delete task");

      setConfirmOpen(false);
      goBack();
    } catch (e) {
      console.error("[TeacherTaskReadPage] delete error", e);
      setError(e?.message || "Failed to delete task");
    } finally {
      setDeleting(false);
    }
  };

  // Dropbox header actions (UI only for now)
  const handlePrepareZip = () => {
    alert("ZIP export endpoint not implemented yet. Add it server-side and I’ll wire it.");
  };
  const handleLockAll = () => {
    alert("Lock submissions endpoint not implemented yet. Add it server-side and I’ll wire it.");
  };
  const handleExtendDueDate = () => {
    alert("Extend due date UI can be added. Tell me if you want a small inline date/time editor here.");
  };

  const handleOpenAttempts = (studentRow, studentSub) => {
    const latest = getLatestAttempt(studentSub);
    const history = getAttemptHistory(studentSub);
    setAttemptsStudent({
      student: studentRow || null,
      sub: studentSub || null,
      latest: latest || null,
      history: Array.isArray(history) ? history : [],
    });
    setAttemptsOpen(true);
  };

  const handleCloseAttempts = () => {
    setAttemptsOpen(false);
    setAttemptsStudent(null);
  };

  const pageTitle = "Task";
  const activeView = "units";

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
        fontFamily: APP_FONT,
      }}
    >
      <TeacherTopBar
        brandName={BRAND_NAME}
        school={school}
        fullName={fullName}
        roleLabel="Teacher"
        upcomingCount={0}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarClick={handleAvatarClick}
        onAvatarSelected={handleAvatarSelected}
        onLogout={handleLogout}
        onCalendarClick={() => navigate("/teacher/dashboard")}
        sidebarMobileOpen={false}
        onToggleSidebar={() => {}}
        searchValue=""
        onSearchChange={() => {}}
        onSearchSubmit={() => {}}
      />

      <Toolbar />

      <Box sx={{ flexGrow: 1, display: "flex", alignItems: "stretch", pb: 3 }}>
        <TeacherSidebar
          activeView={activeView}
          onViewChange={(view) => {
            switch (view) {
              case "classes":
                navigate("/teacher/classes");
                break;
              case "timetable":
                navigate("/teacher/timetable");
                break;
              case "attendance":
                navigate("/teacher/attendance");
                break;
              case "units":
                navigate("/teacher/units");
                break;
              case "calendar":
              case "dashboard":
              default:
                navigate("/teacher/dashboard");
                break;
            }
          }}
          selectedClassId={selectedClassId}
          selectedSection={selectedSection}
          classes={classes}
          classesLoading={classesLoading}
          classesError={classesError}
          onSelectClass={(sectionId) => setSelectedClassId(sectionId)}
          mobileOpen={false}
          onCloseMobile={() => {}}
        />

        <Box sx={{ flexGrow: 1, px: { xs: 2.5, md: 4 }, pt: { xs: 2, md: 3 }, pb: 4 }}>
          <Box sx={{ maxWidth: 1180, mx: "auto" }}>
            <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 2 }}>
              <Button
                startIcon={<ArrowBackIcon />}
                onClick={goBack}
                variant="outlined"
                sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                disabled={saving || deleting}
              >
                Back
              </Button>

              <Chip
                icon={<DescriptionIcon />}
                label={pageTitle}
                variant="outlined"
                sx={{ borderRadius: 999, fontWeight: 800 }}
              />

              {task?.type && (
                <Chip
                  label={String(task.type).toUpperCase()}
                  sx={{
                    borderRadius: 999,
                    fontWeight: 900,
                    ml: "auto",
                    bgcolor:
                      String(task.type).toUpperCase() === "SUMMATIVE"
                        ? "rgba(124,58,237,0.10)"
                        : "rgba(37,99,235,0.10)",
                    color: String(task.type).toUpperCase() === "SUMMATIVE" ? "#6d28d9" : "#1d4ed8",
                    border: "1px solid rgba(226,232,240,0.9)",
                  }}
                  variant="outlined"
                />
              )}
            </Stack>

            <Paper elevation={2} sx={CARD_SX}>
              <Stack spacing={2.25}>
                <Box>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography
                        variant="h5"
                        sx={{ fontWeight: 950, mb: 0.5, letterSpacing: "-0.02em" }}
                        noWrap
                      >
                        {task?.title || (loading ? "Loading…" : "Task")}
                      </Typography>
                      <Typography variant="body2" sx={{ color: "text.secondary" }}>
                        {task?.unit_title
                          ? `Unit: ${task.unit_title}`
                          : task?.unit_id
                          ? `Unit: ${task.unit_id}`
                          : ""}
                      </Typography>
                    </Box>

                    <Stack direction="row" spacing={1} alignItems="center">
                      {!editing ? (
                        <Button
                          variant="contained"
                          startIcon={<EditIcon />}
                          sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
                          onClick={handleStartEdit}
                          disabled={loading || !task}
                        >
                          Edit
                        </Button>
                      ) : (
                        <Button
                          variant="contained"
                          startIcon={saving ? <CircularProgress size={16} /> : <SaveIcon />}
                          sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
                          onClick={handleSave}
                          disabled={saving}
                        >
                          {saving ? "Saving…" : "Save"}
                        </Button>
                      )}

                      <Button
                        variant="outlined"
                        startIcon={<RefreshIcon />}
                        sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                        onClick={() => {
                          loadTask();
                          if (task) loadDropboxData();
                        }}
                        disabled={loading || saving || deleting}
                      >
                        Refresh
                      </Button>

                      <Button
                        variant="outlined"
                        color="error"
                        startIcon={<DeleteOutlineIcon />}
                        sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                        onClick={() => setConfirmOpen(true)}
                        disabled={loading || !task || saving}
                      >
                        Delete
                      </Button>
                    </Stack>
                  </Stack>
                </Box>

                <Divider />

                {!authHeaders && <Alert severity="warning">Waiting for authentication…</Alert>}

                {loading && (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={18} />
                    <Typography variant="body2">Loading task…</Typography>
                  </Stack>
                )}

                {!loading && error && <Alert severity="error">{error}</Alert>}

                {!loading && !error && !task && (
                  <Alert severity="warning">Task not found (or you do not have access).</Alert>
                )}

                {!loading && task && (
                  <>
                    {/* Task info */}
                    <Paper
                      elevation={0}
                      sx={{
                        p: 2,
                        borderRadius: 3,
                        backgroundColor: "rgba(248,250,252,0.85)",
                        border: "1px solid rgba(226,232,240,0.9)",
                      }}
                    >
                      <Stack spacing={2}>
                        <TextField
                          fullWidth
                          label="Task Title"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          disabled={!editing || saving}
                        />

                        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                          <TextField
                            select
                            label="Type"
                            value={type}
                            onChange={(e) => setType(e.target.value)}
                            disabled={!editing || saving}
                            fullWidth
                          >
                            <MenuItem value="FORMATIVE">FORMATIVE</MenuItem>
                            <MenuItem value="SUMMATIVE">SUMMATIVE</MenuItem>
                          </TextField>

                          <TextField
                            label="Due Date"
                            type="date"
                            value={dueDate}
                            onChange={(e) => setDueDate(e.target.value)}
                            InputLabelProps={{ shrink: true }}
                            disabled={!editing || saving}
                            fullWidth
                          />

                          <TextField
                            label="Weight"
                            type="number"
                            value={weight}
                            onChange={(e) => setWeight(e.target.value)}
                            disabled={!editing || saving}
                            fullWidth
                            inputProps={{ min: 0.01, step: 0.25 }}
                          />
                        </Stack>

                        {/* ✅ Standards & Strands */}
                        <Paper
                          elevation={0}
                          sx={{
                            p: 2,
                            borderRadius: 3,
                            backgroundColor: "#fff",
                            border: "1px solid rgba(226,232,240,0.9)",
                          }}
                        >
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                            <AutoStoriesIcon fontSize="small" />
                            <Typography sx={{ fontWeight: 950, letterSpacing: "-0.01em" }}>
                              Standards & Strands
                            </Typography>

                            {attachedStdLoading && (
                              <Chip
                                size="small"
                                label="Loading…"
                                variant="outlined"
                                sx={{ borderRadius: 999, ml: "auto" }}
                              />
                            )}

                            <Chip
                              size="small"
                              label="Read-only"
                              variant="outlined"
                              sx={{ borderRadius: 999, ml: attachedStdLoading ? 1 : "auto" }}
                            />
                          </Stack>

                          <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.25 }}>
                            These are attached to the Unit this task belongs to.
                          </Typography>

                          {attachedStdError && (
                            <Alert severity="warning" sx={{ mb: 1.5 }}>
                              {attachedStdError}
                            </Alert>
                          )}

                          {!attachedStdLoading && grouped.length > 0 && (
                            <Stack spacing={1.25}>
                              {grouped.map((g) => (
                                <Box
                                  key={g.standard_code}
                                  sx={{
                                    p: 1.25,
                                    borderRadius: 2,
                                    border: "1px solid rgba(226,232,240,0.9)",
                                    backgroundColor: "#fff",
                                  }}
                                >
                                  <Stack
                                    direction="row"
                                    spacing={1}
                                    alignItems="center"
                                    sx={{ mb: 0.75, flexWrap: "wrap" }}
                                  >
                                    <Chip
                                      size="small"
                                      label={g.standard_code}
                                      sx={{ borderRadius: 999, fontWeight: 900 }}
                                    />
                                    <Typography sx={{ fontWeight: 900 }}>
                                      {g.standard_title || "Standard"}
                                    </Typography>
                                  </Stack>

                                  {g.strands?.length > 0 ? (
                                    <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
                                      {g.strands.map((s) => (
                                        <Chip
                                          key={`${g.standard_code}-${s.strand_code}`}
                                          size="small"
                                          variant="outlined"
                                          label={`${s.strand_code}${s.strand_title ? ` — ${s.strand_title}` : ""}`}
                                          sx={{ borderRadius: 999 }}
                                        />
                                      ))}
                                    </Stack>
                                  ) : (
                                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                      No strands attached for this standard.
                                    </Typography>
                                  )}
                                </Box>
                              ))}
                            </Stack>
                          )}

                          {!attachedStdLoading && !grouped.length && !attachedStdError && (
                            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                              No standards/strands found.
                            </Typography>
                          )}
                        </Paper>

                        {/* ✅ Rich Description */}
                        <Box>
                          <Typography sx={{ fontWeight: 950, mb: 0.75, letterSpacing: "-0.01em" }}>
                            Description
                          </Typography>

                          <RichTextEditorLite
                            value={description}
                            onChange={setDescription}
                            disabled={saving || !editing}
                            readOnly={!editing}
                            placeholder="Optional instructions for students..."
                            minHeight={170}
                            pasteLinesAsBullets
                          />

                          {editing && (
                            <FormHelperText sx={{ mt: 0.75 }}>
                              Tip: Use bullets/numbering. Tab / Shift+Tab to indent/outdent lists.
                            </FormHelperText>
                          )}
                        </Box>

                        <Stack direction="row" spacing={1} justifyContent="space-between" alignItems="center">
                          <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            {editing
                              ? "You can edit the task fields. Standards/Strands are read-only."
                              : "Read-only view."}
                          </Typography>

                          {editing ? (
                            <Button
                              variant="text"
                              onClick={handleCancelEdit}
                              sx={{ textTransform: "none", fontWeight: 800 }}
                              disabled={saving}
                            >
                              Cancel
                            </Button>
                          ) : (
                            <Button
                              variant="text"
                              onClick={loadTask}
                              sx={{ textTransform: "none", fontWeight: 800 }}
                            >
                              Refresh
                            </Button>
                          )}
                        </Stack>
                      </Stack>
                    </Paper>

                    {/* DROPBOX */}
                    <Paper
                      elevation={0}
                      sx={{
                        mt: 1,
                        p: 2,
                        borderRadius: 3,
                        backgroundColor: "#fff",
                        border: "1px solid rgba(226,232,240,0.9)",
                      }}
                    >
                      <Stack spacing={1.5}>
                        <Stack
                          direction={{ xs: "column", md: "row" }}
                          spacing={1.25}
                          alignItems={{ xs: "flex-start", md: "center" }}
                          justifyContent="space-between"
                        >
                          <Stack direction="row" spacing={1.1} alignItems="center">
                            <FolderIcon />
                            <Typography sx={{ fontWeight: 950, fontSize: 18, letterSpacing: "-0.01em" }}>
                              Dropbox
                            </Typography>

                            <Chip
                              size="small"
                              label={`${submittedCount}/${rosterStudents.length} Students`}
                              sx={{
                                borderRadius: 999,
                                fontWeight: 900,
                                bgcolor: "rgba(34,197,94,0.10)",
                                color: "#16a34a",
                                border: "1px solid rgba(226,232,240,0.9)",
                              }}
                              variant="outlined"
                            />
                          </Stack>

                          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems="center">
                            <TextField
                              size="small"
                              type="date"
                              label="Roster Date"
                              value={rosterDate}
                              onChange={(e) => setRosterDate(e.target.value)}
                              InputLabelProps={{ shrink: true }}
                              sx={{ minWidth: 190 }}
                            />

                            <Button
                              variant="outlined"
                              startIcon={<DownloadIcon />}
                              sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                              onClick={handlePrepareZip}
                            >
                              Prepare all files as ZIP
                            </Button>

                            <Button
                              variant="outlined"
                              startIcon={<LockIcon />}
                              sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                              onClick={handleLockAll}
                            >
                              Lock All Submissions
                            </Button>

                            <Button
                              variant="outlined"
                              startIcon={<AccessTimeIcon />}
                              sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                              onClick={handleExtendDueDate}
                            >
                              Extend Due Date
                            </Button>
                          </Stack>
                        </Stack>

                        {(rosterError || (task?.allow_dropbox_submission && subLoading)) && (
                          <Stack spacing={1}>
                            {rosterError && <Alert severity="warning">{rosterError}</Alert>}
                            {task?.allow_dropbox_submission && subLoading && (
                              <Alert severity="info">Loading submissions…</Alert>
                            )}
                          </Stack>
                        )}

                        {(rosterLoading || (!rosterLoading && !task?.section_id)) && (
                          <Stack direction="row" spacing={1} alignItems="center">
                            <CircularProgress size={18} />
                            <Typography variant="body2">Loading roster…</Typography>
                          </Stack>
                        )}

                        {!rosterLoading && rosterStudents.length === 0 && !rosterError && (
                          <Alert severity="info">No students found for this class.</Alert>
                        )}

                        {!rosterLoading && rosterStudents.length > 0 && (
                          <Box
                            sx={{
                              border: "1px solid rgba(226,232,240,0.9)",
                              borderRadius: 3,
                              overflow: "hidden",
                            }}
                          >
                            <Table size="small">
                              <TableHead>
                                <TableRow sx={{ backgroundColor: "rgba(248,250,252,0.95)" }}>
                                  <TableCell sx={{ fontWeight: 950, width: 140 }}>Status</TableCell>
                                  <TableCell sx={{ fontWeight: 950, width: 320 }}>Student</TableCell>
                                  <TableCell sx={{ fontWeight: 950 }}>Submission</TableCell>
                                </TableRow>
                              </TableHead>

                              <TableBody>
                                {rosterStudents.map((st) => {
                                  const studentId = st?.student_id;

                                  const first = safeText(st?.first_name || "");
                                  const last = safeText(st?.last_name || "");
                                  const displayName =
                                    safeText(st?.display_name).trim() ||
                                    safeText(st?.full_name).trim() ||
                                    `${last}${last && first ? ", " : ""}${first}`.trim() ||
                                    "Student";

                                  const avatar = st?.photo_url || st?.avatar_url || "";

                                  const sub = subByStudent.get(studentId) || null;
                                  const history = getAttemptHistory(sub);
                                  const latest = getLatestAttempt(sub);

                                  const files = Array.isArray(latest?.files) ? latest.files : [];
                                  const submittedAt = latest?.submitted_at || null;

                                  const status = computeSubmissionStatus({
                                    submittedAt,
                                    dueAt: task?.due_at || (dueDate ? `${dueDate}T00:00:00.000Z` : null),
                                  });

                                  const attemptsCount = history.length;

                                  return (
                                    <TableRow key={studentId || displayName} hover>
                                      <TableCell>
                                        <Stack spacing={0.75} alignItems="flex-start">
                                          <Chip
                                            size="small"
                                            label={status}
                                            sx={{ borderRadius: 999, ...statusChipSx(status) }}
                                          />
                                          {submittedAt && (
                                            <Typography variant="caption" sx={{ color: "text.secondary" }}>
                                              {formatDateTime(submittedAt)}
                                            </Typography>
                                          )}
                                        </Stack>
                                      </TableCell>

                                      <TableCell>
                                        <Stack direction="row" spacing={1.2} alignItems="center">
                                          <Avatar src={avatar || undefined} alt={displayName} sx={{ width: 34, height: 34 }}>
                                            {displayName?.[0] || "S"}
                                          </Avatar>

                                          <Box sx={{ minWidth: 0 }}>
                                            <Typography sx={{ fontWeight: 950, lineHeight: 1.1 }} noWrap>
                                              {displayName}
                                            </Typography>
                                            <Typography variant="caption" sx={{ color: "text.secondary" }} noWrap>
                                              {studentId ? `ID: ${studentId}` : ""}
                                            </Typography>
                                          </Box>

                                          <Box sx={{ ml: "auto" }}>
                                            <Tooltip title="Lock student submission (UI placeholder)">
                                              <span>
                                                <IconButton size="small" disabled sx={ICON_BTN_SX}>
                                                  <LockIcon fontSize="small" />
                                                </IconButton>
                                              </span>
                                            </Tooltip>
                                          </Box>
                                        </Stack>
                                      </TableCell>

                                      <TableCell>
                                        {attemptsCount === 0 ? (
                                          <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                            No Submissions
                                          </Typography>
                                        ) : (
                                          <Stack spacing={0.9}>
                                            {/* Latest attempt */}
                                            <Stack spacing={0.6}>
                                              {files.length === 0 ? (
                                                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                                  Submitted (no file metadata)
                                                </Typography>
                                              ) : (
                                                files.map((f, idx) => {
                                                  const name = safeText(f?.file_name || f?.name || `File ${idx + 1}`);
                                                  const urls = getFileUrls(f);
                                                  const openUrl = urls.open_url;
                                                  const downloadUrl = urls.download_url;

                                                  return (
                                                    <Stack
                                                      key={`${studentId}-latest-${idx}`}
                                                      direction="row"
                                                      spacing={1}
                                                      alignItems="center"
                                                      sx={{
                                                        px: 0.75,
                                                        py: 0.25,
                                                        borderRadius: 2,
                                                        "&:hover": { backgroundColor: "rgba(15,23,42,0.03)" },
                                                      }}
                                                    >
                                                      <InsertDriveFileIcon fontSize="small" color="action" />

                                                      {(openUrl || downloadUrl) ? (
                                                        <>
                                                          <Button
                                                            variant="text"
                                                            onClick={() =>
                                                              openFileInBrowser(openUrl || downloadUrl, name)
                                                            }
                                                            sx={{
                                                              textTransform: "none",
                                                              justifyContent: "flex-start",
                                                              px: 0.5,
                                                              fontWeight: 900,
                                                              minWidth: 0,
                                                              maxWidth: "100%",
                                                            }}
                                                          >
                                                            <Typography
                                                              component="span"
                                                              sx={{
                                                                fontWeight: 900,
                                                                whiteSpace: "nowrap",
                                                                overflow: "hidden",
                                                                textOverflow: "ellipsis",
                                                                maxWidth: { xs: 220, md: 520 },
                                                                display: "inline-block",
                                                              }}
                                                            >
                                                              {name}
                                                            </Typography>
                                                          </Button>

                                                          {/* ✅ No preview column: only Open + Download */}
                                                          <Box
                                                            sx={{
                                                              ml: "auto",
                                                              display: "inline-flex",
                                                              alignItems: "center",
                                                              gap: 0.75,
                                                              flexWrap: "nowrap",
                                                              flexShrink: 0,
                                                              pl: 1,
                                                            }}
                                                          >
                                                            <Tooltip title="Open in new tab">
                                                              <span>
                                                                <IconButton
                                                                  size="small"
                                                                  sx={ICON_BTN_SX}
                                                                  onClick={() =>
                                                                    openFileInBrowser(openUrl || downloadUrl, name)
                                                                  }
                                                                  disabled={!openUrl && !downloadUrl}
                                                                >
                                                                  <OpenInNewIcon fontSize="small" />
                                                                </IconButton>
                                                              </span>
                                                            </Tooltip>

                                                            <Tooltip title="Download file">
                                                              <span>
                                                                <IconButton
                                                                  size="small"
                                                                  sx={ICON_BTN_SX}
                                                                  onClick={() => downloadFile(downloadUrl || openUrl, name)}
                                                                  disabled={!downloadUrl && !openUrl}
                                                                >
                                                                  <DownloadIcon fontSize="small" />
                                                                </IconButton>
                                                              </span>
                                                            </Tooltip>
                                                          </Box>
                                                        </>
                                                      ) : (
                                                        <Typography variant="body2" sx={{ fontWeight: 900 }}>
                                                          {name}
                                                        </Typography>
                                                      )}
                                                    </Stack>
                                                  );
                                                })
                                              )}
                                            </Stack>

                                            {/* Attempts control */}
                                            <Stack direction="row" spacing={1} alignItems="center">
                                              <Chip
                                                size="small"
                                                icon={<HistoryIcon fontSize="small" />}
                                                label={`Attempts: ${attemptsCount}`}
                                                variant="outlined"
                                                sx={{
                                                  borderRadius: 999,
                                                  fontWeight: 950,
                                                  bgcolor: "rgba(99,102,241,0.06)",
                                                  border: "1px solid rgba(226,232,240,0.9)",
                                                }}
                                              />
                                              <Button
                                                size="small"
                                                variant="text"
                                                onClick={() => handleOpenAttempts(st, sub)}
                                                sx={{ textTransform: "none", fontWeight: 900 }}
                                              >
                                                View history
                                              </Button>
                                            </Stack>
                                          </Stack>
                                        )}
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </Box>
                        )}
                      </Stack>
                    </Paper>
                  </>
                )}
              </Stack>
            </Paper>
          </Box>
        </Box>
      </Box>

      <Box
        sx={{
          py: 2.25,
          textAlign: "center",
          fontSize: "0.85rem",
          color: "rgba(100, 116, 139, 0.9)",
          borderTop: (theme) => `1px solid ${theme.palette.divider}`,
          backgroundColor: "background.paper",
          fontFamily: APP_FONT,
        }}
      >
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>

      {/* Delete confirm */}
      <Dialog open={confirmOpen} onClose={() => (deleting ? null : setConfirmOpen(false))}>
        <DialogTitle sx={{ fontWeight: 950 }}>Delete task?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            This will permanently delete <strong>{task?.title || "this task"}</strong>.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setConfirmOpen(false)}
            disabled={deleting}
            sx={{ textTransform: "none", fontWeight: 800 }}
          >
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            startIcon={deleting ? <CircularProgress size={16} /> : <DeleteOutlineIcon />}
            onClick={handleDelete}
            disabled={deleting}
            sx={{ textTransform: "none", fontWeight: 900, borderRadius: 2 }}
          >
            {deleting ? "Deleting…" : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ✅ DOC/DOCX Preview dialog (NEW) */}
      <Dialog
        open={docPreviewOpen}
        onClose={closeDocPreview}
        fullWidth
        maxWidth="md"
        PaperProps={{ sx: { borderRadius: 3 } }}
      >
        <DialogTitle sx={{ fontWeight: 950 }}>
          Document preview
          <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }} noWrap>
            {docPreviewName || "Document"}
          </Typography>
        </DialogTitle>

        <DialogContent dividers sx={{ p: 0, backgroundColor: "rgba(248,250,252,0.6)" }}>
          {docPreviewEmbedUrl ? (
            <Box
              sx={{
                width: "100%",
                height: { xs: "70vh", md: "72vh" },
                backgroundColor: "#fff",
              }}
            >
              <iframe
                title="DOC Preview"
                src={docPreviewEmbedUrl}
                style={{ width: "100%", height: "100%", border: "0" }}
                sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-downloads"
              />
            </Box>
          ) : (
            <Box sx={{ p: 2 }}>
              <Alert severity="warning">
                Preview unavailable. Use “Open in new tab” or “Download”.
              </Alert>
            </Box>
          )}
        </DialogContent>

        <DialogActions sx={{ px: 2, py: 1.25 }}>
          <Button onClick={closeDocPreview} sx={{ textTransform: "none", fontWeight: 900 }}>
            Close
          </Button>

          <Box sx={{ flex: 1 }} />

         {/* <Button
            variant="outlined"
            startIcon={<OpenInNewIcon />}
            sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
            onClick={() => {
              if (docPreviewOpenUrl) window.open(docPreviewOpenUrl, "_blank", "noopener,noreferrer");
              else if (docPreviewDownloadUrl)
                window.open(docPreviewDownloadUrl, "_blank", "noopener,noreferrer");
            }}
            disabled={!docPreviewOpenUrl && !docPreviewDownloadUrl}
          >
            Open in new tab
          </Button> */ }

          <Button
            variant="contained"
            startIcon={<DownloadIcon />}
            sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
            onClick={() => downloadFile(docPreviewDownloadUrl || docPreviewOpenUrl, docPreviewName)}
            disabled={!docPreviewDownloadUrl && !docPreviewOpenUrl}
          >
            Download
          </Button>
        </DialogActions>
      </Dialog>

      {/* ✅ Attempts dialog (kept) */}
      <Dialog
        open={attemptsOpen}
        onClose={handleCloseAttempts}
        fullWidth
        maxWidth="md"
        PaperProps={{ sx: { borderRadius: 3 } }}
      >
        <DialogTitle sx={{ fontWeight: 950 }}>
          Submission history
          <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
            {safeText(
              attemptsStudent?.student?.display_name ||
                attemptsStudent?.student?.full_name ||
                attemptsStudent?.student?.first_name ||
                ""
            ) || "Student"}
          </Typography>
        </DialogTitle>

        <DialogContent dividers sx={{ backgroundColor: "rgba(248,250,252,0.6)" }}>
          {attemptsStudent?.history?.length ? (
            <Stack spacing={1.25}>
              {attemptsStudent.history.map((a, idx) => {
                const attemptNo = idx + 1;
                const submittedAt = a?.submitted_at || null;
                const files = Array.isArray(a?.files) ? a.files : [];
                return (
                  <Paper
                    key={a?.submission_id || `${attemptNo}-${submittedAt || "na"}`}
                    elevation={0}
                    sx={{
                      p: 1.5,
                      borderRadius: 3,
                      backgroundColor: "#fff",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack spacing={1}>
                      <Stack
                        direction={{ xs: "column", sm: "row" }}
                        spacing={1}
                        alignItems={{ xs: "flex-start", sm: "center" }}
                        justifyContent="space-between"
                      >
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Chip
                            size="small"
                            label={`Attempt ${attemptNo}`}
                            sx={{ borderRadius: 999, fontWeight: 950 }}
                            variant="outlined"
                          />
                          {submittedAt && (
                            <Chip
                              size="small"
                              icon={<AccessTimeIcon fontSize="small" />}
                              label={formatDateTime(submittedAt)}
                              sx={{
                                borderRadius: 999,
                                fontWeight: 900,
                                bgcolor: "rgba(2,132,199,0.08)",
                                border: "1px solid rgba(226,232,240,0.9)",
                              }}
                              variant="outlined"
                            />
                          )}
                        </Stack>

                        <Typography variant="caption" sx={{ color: "text.secondary" }}>
                          {a?.submission_id ? `Submission ID: ${a.submission_id}` : ""}
                        </Typography>
                      </Stack>

                      {files.length === 0 ? (
                        <Typography variant="body2" sx={{ color: "text.secondary" }}>
                          No file attached for this attempt.
                        </Typography>
                      ) : (
                        <Stack spacing={0.75}>
                          {files.map((f, fIdx) => {
                            const name = safeText(f?.file_name || f?.name || `File ${fIdx + 1}`);
                            const urls = getFileUrls(f);
                            const openUrl = urls.open_url;
                            const downloadUrl = urls.download_url;

                            return (
                              <Stack
                                key={`${a?.submission_id || attemptNo}-file-${fIdx}`}
                                direction="row"
                                spacing={1}
                                alignItems="center"
                                sx={{
                                  px: 0.75,
                                  py: 0.25,
                                  borderRadius: 2,
                                  "&:hover": { backgroundColor: "rgba(15,23,42,0.03)" },
                                }}
                              >
                                <InsertDriveFileIcon fontSize="small" color="action" />

                                {(openUrl || downloadUrl) ? (
                                  <>
                                    <Button
                                      variant="text"
                                      onClick={() => openFileInBrowser(openUrl || downloadUrl, name)}
                                      sx={{
                                        textTransform: "none",
                                        justifyContent: "flex-start",
                                        px: 0.5,
                                        fontWeight: 900,
                                        minWidth: 0,
                                      }}
                                    >
                                      <Typography
                                        component="span"
                                        sx={{
                                          fontWeight: 900,
                                          whiteSpace: "nowrap",
                                          overflow: "hidden",
                                          textOverflow: "ellipsis",
                                          maxWidth: { xs: 220, md: 560 },
                                          display: "inline-block",
                                        }}
                                      >
                                        {name}
                                      </Typography>
                                    </Button>

                                    <Box
                                      sx={{
                                        ml: "auto",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 0.75,
                                        flexWrap: "nowrap",
                                        flexShrink: 0,
                                        pl: 1,
                                      }}
                                    >
                                      <Tooltip title="Open in new tab">
                                        <span>
                                          <IconButton
                                            size="small"
                                            sx={ICON_BTN_SX}
                                            onClick={() => openFileInBrowser(openUrl || downloadUrl, name)}
                                            disabled={!openUrl && !downloadUrl}
                                          >
                                            <OpenInNewIcon fontSize="small" />
                                          </IconButton>
                                        </span>
                                      </Tooltip>

                                      <Tooltip title="Download file">
                                        <span>
                                          <IconButton
                                            size="small"
                                            sx={ICON_BTN_SX}
                                            onClick={() => downloadFile(downloadUrl || openUrl, name)}
                                            disabled={!downloadUrl && !openUrl}
                                          >
                                            <DownloadIcon fontSize="small" />
                                          </IconButton>
                                        </span>
                                      </Tooltip>
                                    </Box>
                                  </>
                                ) : (
                                  <Typography variant="body2" sx={{ fontWeight: 900 }}>
                                    {name}
                                  </Typography>
                                )}
                              </Stack>
                            );
                          })}
                        </Stack>
                      )}

                      {a?.notes ? (
                        <Box>
                          <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 950 }}>
                            Notes
                          </Typography>
                          <Typography variant="body2">{safeText(a.notes)}</Typography>
                        </Box>
                      ) : null}
                    </Stack>
                  </Paper>
                );
              })}
            </Stack>
          ) : (
            <Alert severity="info">No submission history available for this student.</Alert>
          )}
        </DialogContent>

        <DialogActions>
          <Button onClick={handleCloseAttempts} sx={{ textTransform: "none", fontWeight: 900 }}>
            Close
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
