import { clearDemoSession } from "../../utils/demo";
// C:\Users\otunb\openacademy\client\src\pages\guardian\GuardianTaskReadPage.jsx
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
  CircularProgress,
  Divider,
  Chip,
  Alert,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  Avatar,
  IconButton,
  Tooltip,
  FormHelperText,
  Snackbar,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import FolderIcon from "@mui/icons-material/Folder";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import DownloadIcon from "@mui/icons-material/Download";
import DescriptionIcon from "@mui/icons-material/Description";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import RefreshIcon from "@mui/icons-material/Refresh";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import RateReviewIcon from "@mui/icons-material/RateReview";
import GradingIcon from "@mui/icons-material/Grading";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import GuardianTop from "../../components/GuardianTopBar";
import GuardianSidebar from "../../components/GuardianSidebar";
import RichTextEditorLite from "../../components/RichTextEditorLite";

const BRAND_NAME = "SkoolHarbor";
const API_BASE =
  (typeof process !== "undefined" &&
    process.env &&
    (process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL)) ||
  "";

/* =========================================================
   ✅ Compact spacing presets (clean/pro UI)
   - MUI Stack `spacing` accepts responsive values
   ========================================================= */
function compactSpacing(preset = "section") {
  switch (preset) {
    case "page":
      return { xs: 1.25, md: 1.6 };
    case "section":
      return { xs: 1.0, md: 1.25 };
    case "tight":
      return { xs: 0.75, md: 1.0 };
    case "micro":
      return { xs: 0.5, md: 0.75 };
    default:
      return { xs: 1.0, md: 1.25 };
  }
}

/* =========================================================
   ✅ DEBUG TOGGLE (no rebuild needed)
   - localStorage.setItem("GUARDIAN_TASK_DEBUG","1")
   ========================================================= */
function isGuardianDebugEnabled() {
  try {
    return String(localStorage.getItem("GUARDIAN_TASK_DEBUG") || "") === "1";
  } catch {
    return false;
  }
}
const GUARDIAN_TASK_DEBUG = isGuardianDebugEnabled();
function dlog(...args) {
  if (GUARDIAN_TASK_DEBUG) console.log(...args);
}
function dwarn(...args) {
  if (GUARDIAN_TASK_DEBUG) console.warn(...args);
}
function derror(...args) {
  if (GUARDIAN_TASK_DEBUG) console.error(...args);
}

function safeText(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return String(v);
}

function formatDateTime(v) {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return safeText(v);
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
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

/**
 * ✅ Download MUST NOT open a new tab.
 * - Primary: fetch -> blob -> <a download>
 * - Fallback: direct <a download href="..."> (still no window.open)
 */
async function downloadFile(url, filename) {
  if (!url) return;

  const cleanName = safeText(filename || "download");

  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const blob = await res.blob();
    const objUrl = window.URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = objUrl;
    a.download = cleanName;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();

    window.URL.revokeObjectURL(objUrl);
  } catch (e) {
    dwarn("[GuardianTaskReadPage] downloadFile fallback (anchor download)", {
      url,
      filename: cleanName,
      error: e?.message || e,
    });

    const a = document.createElement("a");
    a.href = url;
    a.download = cleanName;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

// ✅ KEEP THESE HELPERS (DO NOT DELETE) — but we will NOT use them for rendering/calculation
// eslint-disable-next-line no-unused-vars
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
  if (s === "ON TIME" || s === "ON_TIME")
    return { bgcolor: "#3b82f6", color: "white", fontWeight: 900 };
  if (s === "SUBMITTED") return { bgcolor: "#6366f1", color: "white", fontWeight: 900 };
  if (s === "WAITING") return { bgcolor: "#64748b", color: "white", fontWeight: 900 };
  return { bgcolor: "#64748b", color: "white", fontWeight: 900 };
}

/* =========================
   ✅ Standards + Strands grouping
   ========================= */
function groupStandards(standardsRows = []) {
  const map = new Map();

  for (const r of Array.isArray(standardsRows) ? standardsRows : []) {
    const standardCode =
      safeText(r?.standard_code || r?.standard_code_out || r?.standard_code_resolved || "")
        .trim()
        .toUpperCase() || "UNKNOWN";

    if (!map.has(standardCode)) {
      map.set(standardCode, {
        standard_code: standardCode,
        standard_title: safeText(r?.standard_title || "").trim(),
        standard_description: safeText(r?.standard_description || "").trim(),
        strands: [],
      });
    }

    const strandCode = safeText(
      r?.strand_code || r?.strand_code_out || r?.strand_code_resolved || ""
    )
      .trim()
      .toUpperCase();

    const strandTitle = safeText(r?.strand_title || "").trim();
    const strandDescription = safeText(r?.strand_description || "").trim();

    if (strandCode) {
      const bucket = map.get(standardCode);
      const key = `${standardCode}__${strandCode}`;

      if (!bucket._seen) bucket._seen = new Set();
      if (!bucket._seen.has(key)) {
        bucket._seen.add(key);
        bucket.strands.push({
          strand_code: strandCode,
          strand_title: strandTitle,
          strand_description: strandDescription,
        });
      }
    }
  }

  const out = Array.from(map.values()).map((x) => {
    const copy = { ...x };
    delete copy._seen;
    return copy;
  });

  return out;
}

/* =========================
   Guardian endpoints
   ========================= */
async function fetchGuardianDashboard({ authHeaders }) {
  if (!authHeaders) return null;
  const res = await fetch(`${API_BASE}/guardian/dashboard`, {
    headers: authHeaders,
    cache: "no-store",
  });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.message || data?.error || "Failed to load guardian dashboard");
  return data;
}

async function fetchGuardianTask({ authHeaders, taskId, studentId }) {
  if (!authHeaders || !taskId || !studentId) return null;

  const url = `${API_BASE}/guardian/tasks/${encodeURIComponent(taskId)}?student_id=${encodeURIComponent(
    studentId
  )}`;

  const res = await fetch(url, { headers: authHeaders, cache: "no-store" });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.message || data?.error || "Failed to load task");
  return data;
}

async function fetchGuardianUnitStandards({ authHeaders, unitId, studentId }) {
  if (!authHeaders || !unitId || !studentId) return [];
  const url = `${API_BASE}/guardian/units/${encodeURIComponent(
    unitId
  )}/standards?student_id=${encodeURIComponent(studentId)}`;

  try {
    const res = await fetch(url, { headers: authHeaders, cache: "no-store" });
    const data = await readJsonSafe(res);
    if (!res.ok) return [];
    return Array.isArray(data?.standards)
      ? data.standards
      : Array.isArray(data?.rows)
      ? data.rows
      : [];
  } catch {
    return [];
  }
}

// ✅ KEEP THESE HELPERS (DO NOT DELETE) — but we will NOT use them for rendering/calculation
// eslint-disable-next-line no-unused-vars
function normalizeWeightPercent(weight) {
  const n = Number(weight);
  if (!Number.isFinite(n)) return null;
  if (n >= 0 && n < 1) return n * 100;
  if (n >= 1 && n <= 100) return n;
  return null;
}
function normalizeScoreToHundred(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (n >= 0 && n <= 1) return n * 100;
  if (n >= 0 && n <= 100) return n;
  return n;
}
function formatNiceNumber(n, maxDp = 2) {
  if (!Number.isFinite(n)) return "";
  const s = n.toFixed(maxDp);
  return s.replace(/\.?0+$/, "");
}
// eslint-disable-next-line no-unused-vars
function formatScoreOutOf100({ scoreRaw, scoreScaled }) {
  const raw100 = normalizeScoreToHundred(scoreRaw);
  const scaled100 = normalizeScoreToHundred(scoreScaled);
  const pick =
    raw100 !== null && Number.isFinite(raw100)
      ? raw100
      : scaled100 !== null && Number.isFinite(scaled100)
      ? scaled100
      : null;

  if (pick === null) return null;
  const rounded = Math.round(pick * 10) / 10;
  const nice = formatNiceNumber(rounded, 1);
  return `${nice}/100`;
}

function safeReadAppUser() {
  try {
    const stored = localStorage.getItem("app_user");
    if (!stored) return null;
    const parsed = JSON.parse(stored);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function useQuery() {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export default function GuardianTaskReadPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { taskId } = useParams();
  const query = useQuery();

  const studentId = String(query.get("student_id") || "").trim();

  const appUser = safeReadAppUser();
  const fullName = appUser?.full_name || "Guardian";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const handleToggleSidebar = () => setSidebarMobileOpen((v) => !v);
  const handleCloseMobileSidebar = () => setSidebarMobileOpen(false);

  // Keep content aligned with the fixed desktop sidebar
  const [sidebarWidth, setSidebarWidth] = useState(260);

  const TOPBAR_HEIGHT_SM = 64;
  const TOPBAR_HEIGHT_XS = 56;
  const topOffset = isMdUp ? TOPBAR_HEIGHT_SM : TOPBAR_HEIGHT_XS;

  const DESKTOP_SIDEBAR_INSET = 12; // must match GuardianSidebar default
  const DESKTOP_CONTENT_GAP = 12;

  const token = getBearerToken(auth);
  const authHeaders = useMemo(() => (token ? { Authorization: `Bearer ${token}` } : null), [token]);

  const [dashLoading, setDashLoading] = useState(true);
  const [dashError, setDashError] = useState("");
  const [children, setChildren] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [taskPayload, setTaskPayload] = useState(null);

  const [stdLoading, setStdLoading] = useState(false);
  const [attachedStandardsRows, setAttachedStandardsRows] = useState([]);

  const grouped = useMemo(() => groupStandards(attachedStandardsRows), [attachedStandardsRows]);

  // Sidebar classes (so Classes works everywhere, not only dashboard)
  const sidebarStudent = useMemo(() => {
    const kids = Array.isArray(children) ? children : [];
    return kids.find((k) => String(k?.student_id) === String(studentId)) || null;
  }, [children, studentId]);

  const sidebarClasses = useMemo(() => {
    const c = sidebarStudent?.classes;
    return Array.isArray(c) ? c : [];
  }, [sidebarStudent]);

    const taskSectionId = useMemo(() => {
    const sec = String(
      taskPayload?.task?.section_id ||
        taskPayload?.task?.sectionId ||
        taskPayload?.task?.sectionID ||
        taskPayload?.section_id ||
        ""
    ).trim();
    return sec;
  }, [taskPayload]);

  const sidebarSelectedSectionId = useMemo(() => {
    // Prefer section_id from URL; else infer from task payload; else first class
    const sid = String(query.get("section_id") || "").trim();
    if (sid) return sid;

    // If the task knows its section, and that section is one of the child's classes, use it.
    if (taskSectionId) {
      const exists = (sidebarClasses || []).some(
        (c) => String(c?.section_id) === String(taskSectionId)
      );
      if (exists) return taskSectionId;
    }

    return sidebarClasses.length ? String(sidebarClasses[0]?.section_id || "") : "";
  }, [query, sidebarClasses, taskSectionId]);

  
  // Keep URL section_id in sync so sidebar shows the correct class label (e.g., when coming from a task link)
  useEffect(() => {
    const current = String(query.get("section_id") || "").trim();
    if (current) return;
    if (!taskSectionId) return;
    if (!studentId) return;

    const qp = new URLSearchParams(location.search);
    qp.set("student_id", studentId);
    qp.set("section_id", taskSectionId);

    // Preserve any existing return/back hints
    navigate(`${location.pathname}?${qp.toString()}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskSectionId, studentId]);

const handleSelectSidebarClass = useCallback(
    (sectionId) => {
      const sec = String(sectionId || "").trim();
      if (!sec || !studentId) return;
      const qp = new URLSearchParams();
      qp.set("view", "myclass");
      qp.set("student_id", studentId);
      qp.set("section_id", sec);
      navigate(`/guardian/dashboard?${qp.toString()}`);
    },
    [navigate, studentId]
  );

  const [toast, setToast] = useState({ open: false, message: "", severity: "info" });

  useEffect(() => {
    if (GUARDIAN_TASK_DEBUG) {
      dlog("[GuardianTaskReadPage] DEBUG ENABLED", {
        taskId,
        studentId,
        apiBase: API_BASE,
        hasAuthHeaders: !!authHeaders,
        tokenPrefix: token ? String(token).slice(0, 18) + "…" : "",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, studentId, !!authHeaders]);

  useEffect(() => {
    if (isMdUp && sidebarMobileOpen) setSidebarMobileOpen(false);
  }, [isMdUp, sidebarMobileOpen]);

  const handleLogout = async () => {
    const clientId = process.env.REACT_APP_COGNITO_CLIENT_ID;
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain = `https://${process.env.REACT_APP_COGNITO_DOMAIN}`;

    try {
      localStorage.removeItem("app_user");

      if (auth && typeof auth.removeUser === "function") {
        await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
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
          dwarn("Failed to clear OIDC storage", e);
        }
      }
    } catch (err) {
      derror("Error during local logout:", err);
    } finally {
      window.location.href = `${cognitoDomain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(
        logoutUri
      )}`;
    }
  };

  const handleAvatarClick = () => {
    if (fileInputRef.current && !uploadingAvatar) fileInputRef.current.click();
  };

  // Guardian can still upload avatar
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
      derror("Avatar upload failed:", err);
      alert(err.message || "Failed to upload avatar");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  };

  const loadDashboard = useCallback(async () => {
    if (!authHeaders) return;

    try {
      setDashLoading(true);
      setDashError("");
      const data = await fetchGuardianDashboard({ authHeaders });
      const kids = Array.isArray(data?.children) ? data.children : [];
      setChildren(kids);
    } catch (e) {
      setDashError(e?.message || "Failed to load guardian dashboard");
      setChildren([]);
    } finally {
      setDashLoading(false);
    }
  }, [authHeaders]);

  const loadTask = useCallback(async () => {
    if (!authHeaders) return;
    if (!taskId) return;

    if (!studentId) {
      setError("student_id is required in the URL.");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError("");

      dlog("[GuardianTaskReadPage] loadTask() -> fetching", { taskId, studentId });

      const data = await fetchGuardianTask({ authHeaders, taskId, studentId });

      dlog("[GuardianTaskReadPage] loadTask() -> payload", data);

      setTaskPayload(data);

      // standards from unit (guardian route)
      const unitId = data?.task?.unit_id || null;
      if (unitId) {
        setStdLoading(true);
        const rows = await fetchGuardianUnitStandards({ authHeaders, unitId, studentId });
        setAttachedStandardsRows(Array.isArray(rows) ? rows : []);
      } else {
        setAttachedStandardsRows([]);
      }
    } catch (e) {
      derror("[GuardianTaskReadPage] loadTask() error", e);
      setError(e?.message || "Failed to load task");
      setTaskPayload(null);
      setAttachedStandardsRows([]);
    } finally {
      setStdLoading(false);
      setLoading(false);
    }
  }, [authHeaders, taskId, studentId]);

  useEffect(() => {
    if (!authHeaders) return;
    loadDashboard();
  }, [authHeaders, loadDashboard]);

  useEffect(() => {
    if (!authHeaders) return;
    loadTask();
  }, [authHeaders, loadTask]);

  const task = taskPayload?.task || null;
  const grade = taskPayload?.grade || null;

  // backend returns files[] (history) and latest_submission_at
  const files = useMemo(() => {
    return Array.isArray(taskPayload?.files) ? taskPayload.files : [];
  }, [taskPayload?.files]);

  const latestSubmittedAt = taskPayload?.latest_submitted_at || null;

  // ✅ DO NOT CALCULATE STATUS ON FRONTEND — render backend-provided status only
  const submissionStatus =
    safeText(
      taskPayload?.submission_status ||
        taskPayload?.submissionStatus ||
        taskPayload?.status ||
        taskPayload?.task_status ||
        ""
    ).trim() || "—";

  const taskType = safeText(task?.type || "").toUpperCase();
  const unitTitle =
    safeText(task?.unit_title || "").trim() || (task?.unit_id ? `Unit: ${task.unit_id}` : "");
  const taskTitle = safeText(task?.title || "") || (loading ? "Loading…" : "Task");
  const dueAt = task?.due_at || null;
  const dueDateLabel = dueAt ? String(dueAt).slice(0, 10) : "—";

  // ✅ DO NOT CALCULATE / NORMALIZE ANYTHING — render backend-provided fields only
  const displayScore =
    safeText(
      grade?.display_score ||
        grade?.score_display ||
        grade?.score_out_of_100 ||
        grade?.score_out_of ||
        grade?.score_text ||
        grade?.score_label ||
        grade?.score ||
        ""
    ).trim() ||
    (grade?.score_raw !== null && grade?.score_raw !== undefined && grade?.score_raw !== ""
      ? safeText(grade?.score_raw)
      : grade?.score_scaled !== null && grade?.score_scaled !== undefined && grade?.score_scaled !== ""
      ? safeText(grade?.score_scaled)
      : "");

  const displayWeight =
    safeText(
      task?.weight_display ||
        task?.weight_percent_display ||
        task?.weight_percent ||
        task?.weight_text ||
        task?.weight_label ||
        ""
    ).trim() ||
    (task?.weight === null || task?.weight === undefined ? "" : safeText(task?.weight));

  const childName = useMemo(() => {
    const kid = children.find((c) => String(c?.student_id) === String(studentId));
    return kid?.full_name || kid?.student_name || "";
  }, [children, studentId]);

 // ✅ Always go back to the correct subject workspace for THIS task
const goBack = () => {
  // 1) If a caller explicitly provided a returnTo, use it (but only if it’s a safe in-app path)
  const stateReturn =
    (location && location.state && (location.state.returnTo || location.state.from)) || "";

  if (typeof stateReturn === "string" && stateReturn.startsWith("/guardian/")) {
    navigate(stateReturn);
    return;
  }

  // 2) Build the correct workspace URL using (studentId + sectionId)
  //    Prefer: section_id in URL → taskSectionId → sidebarSelectedSectionId
  let sid = "";
  let sec = "";

  try {
    const qp = new URLSearchParams(location.search || "");
    sid =
      String(qp.get("student_id") || qp.get("studentId") || studentId || "").trim() || "";
    sec =
      String(qp.get("section_id") || qp.get("sectionId") || "").trim() ||
      String(taskSectionId || "").trim() ||
      String(sidebarSelectedSectionId || "").trim() ||
      "";
  } catch {
    sid = String(studentId || "").trim();
    sec =
      String(taskSectionId || "").trim() ||
      String(sidebarSelectedSectionId || "").trim() ||
      "";
  }

  // If we have enough to go to the correct workspace, do it.
  if (sid && sec) {
    const backQp = new URLSearchParams();
    backQp.set("view", "myclass");
    backQp.set("student_id", sid);
    backQp.set("section_id", sec);
    navigate(`/guardian/dashboard?${backQp.toString()}`);
    return;
  }

  // 3) Otherwise, fall back to history, then dashboard.
  try {
    if (window?.history?.length > 1) {
      navigate(-1);
      return;
    }
  } catch {
    // ignore
  }

  navigate("/guardian/dashboard");
};


  const hasFeedback = !!safeText(grade?.feedback || "").trim();
  const hasGrade = !!safeText(displayScore).trim();

  const cardSx = {
    borderRadius: 3,
    border: "1px solid rgba(226,232,240,0.9)",
    backgroundColor: "#fff",
  };

  const softCardSx = {
    borderRadius: 3,
    border: "1px solid rgba(226,232,240,0.9)",
    backgroundColor: "rgba(248,250,252,0.85)",
  };

  const sectionTitleSx = {
    fontWeight: 950,
    letterSpacing: "-0.01em",
  };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        background:
          "radial-gradient(900px 400px at 20% 0%, rgba(59,130,246,0.08), transparent 60%), radial-gradient(900px 400px at 85% 10%, rgba(124,58,237,0.06), transparent 55%), rgba(248,250,252,1)",
      }}
    >
      <GuardianTop
        brandName={BRAND_NAME}
        school={school}
        fullName={fullName}
        roleLabel="Guardian"
        upcomingCount={0}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarClick={handleAvatarClick}
        onAvatarSelected={handleAvatarSelected}
        onLogout={handleLogout}
        onHomeClick={() => navigate("/guardian/dashboard")}
        onCalendarClick={() => navigate("/guardian/dashboard")}
        sidebarMobileOpen={sidebarMobileOpen}
        onToggleSidebar={handleToggleSidebar}
        searchValue=""
        onSearchChange={() => {}}
        onSearchSubmit={() => {}}
      />

      <Toolbar />

      <Box sx={{ flexGrow: 1, position: "relative", pb: 3 }}>
        <GuardianSidebar
          activeView={"myclass"}
          onViewChange={(view) => {
            const qp = new URLSearchParams();
            // GuardianSidebar uses: overview | timetable | myclass | messages
            const v = String(view || "overview");
            qp.set("view", v);
            if (studentId) qp.set("student_id", studentId);
            // keep section_id if already present (so class workspace stays stable)
            const sid = String(query.get("section_id") || "").trim();
            if (sid) qp.set("section_id", sid);
            navigate(`/guardian/dashboard?${qp.toString()}`);
            handleCloseMobileSidebar();
          }}
          classes={sidebarClasses}
          selectedSectionId={sidebarSelectedSectionId}
          onSelectSection={handleSelectSidebarClass}
          mobileOpen={sidebarMobileOpen}
          onCloseMobile={handleCloseMobileSidebar}
          schoolName={school}
          topOffset={topOffset}
          onWidthChange={(w) => setSidebarWidth(Number(w) || 260)}
        />

        <Box
          sx={{
            flexGrow: 1,
            px: { xs: 1.25, sm: 2.25, md: 3 },
            pt: `${topOffset + 10}px`,
            pb: 4,
            ml: { xs: 0, md: `${sidebarWidth + DESKTOP_SIDEBAR_INSET + DESKTOP_CONTENT_GAP}px` },
            transition: (t) =>
              t.transitions.create(["margin-left"], { duration: t.transitions.duration.shorter }),
          }}
        >
          <Box
            sx={{
              width: "100%",
              maxWidth: 1180,
              mx: "auto",
            }}
          >
            {/* ===== Header Row ===== */}
            <Paper
              elevation={0}
              sx={{
                ...softCardSx,
                p: { xs: 1.25, md: 1.5 },
                mb: 1.25,
                backdropFilter: "blur(6px)",
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                <Button
                  startIcon={<ArrowBackIcon />}
                  onClick={goBack}
                  variant="outlined"
                  sx={{
                    borderRadius: 999,
                    textTransform: "none",
                    fontWeight: 900,
                    bgcolor: "#fff",
                  }}
                  disabled={loading}
                >
                  Back
                </Button>

                <Chip
                  icon={<DescriptionIcon />}
                  label={"Task"}
                  variant="outlined"
                  sx={{ borderRadius: 999, fontWeight: 900, bgcolor: "#fff" }}
                />

                {taskType ? (
                  <Chip
                    label={taskType}
                    sx={{
                      borderRadius: 999,
                      fontWeight: 950,
                      ml: "auto",
                      bgcolor:
                        taskType === "SUMMATIVE" ? "rgba(124,58,237,0.12)" : "rgba(37,99,235,0.12)",
                      color: taskType === "SUMMATIVE" ? "#7c3aed" : "#2563eb",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                    variant="outlined"
                  />
                ) : (
                  <Box sx={{ ml: "auto" }} />
                )}

                <Button
                  variant="text"
                  startIcon={<RefreshIcon />}
                  onClick={() => {
                    loadDashboard();
                    loadTask();
                  }}
                  sx={{ textTransform: "none", fontWeight: 900 }}
                  disabled={loading || dashLoading}
                >
                  Refresh
                </Button>
              </Stack>
            </Paper>

            {/* ===== Main Card ===== */}
            <Paper
              elevation={3}
              sx={{
                ...cardSx,
                width: "100% !important",
                p: { xs: 1.75, md: 2.25 },
                boxShadow: "0 14px 40px rgba(2, 6, 23, 0.10)",
              }}
            >
              <Stack spacing={compactSpacing("page")}>
                {!authHeaders && <Alert severity="warning">Waiting for authentication…</Alert>}

                {!studentId ? (
                  <Alert severity="error">
                    Missing <b>student_id</b> in URL. Example:
                    <br />
                    <code>/guardian/tasks/&lt;taskId&gt;?student_id=&lt;uuid&gt;</code>
                  </Alert>
                ) : null}

                {GUARDIAN_TASK_DEBUG ? (
                  <Accordion defaultExpanded={false} sx={{ borderRadius: 2, overflow: "hidden" }}>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography sx={{ fontWeight: 950 }}>
                        Debug: Guardian task payload (GUARDIAN_TASK_DEBUG=1)
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Paper
                        elevation={0}
                        sx={{
                          p: 1.25,
                          borderRadius: 2,
                          bgcolor: "rgba(2,6,23,0.03)",
                          border: "1px solid rgba(226,232,240,0.9)",
                          overflow: "auto",
                          maxHeight: 320,
                        }}
                      >
                        <Typography component="pre" sx={{ m: 0, fontSize: 12, whiteSpace: "pre-wrap" }}>
                          {JSON.stringify(
                            {
                              taskId,
                              studentId,
                              payload: taskPayload,
                              attachedStandardsRows,
                            },
                            null,
                            2
                          )}
                        </Typography>
                      </Paper>
                    </AccordionDetails>
                  </Accordion>
                ) : null}

                {loading ? (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={18} />
                    <Typography variant="body2" sx={{ fontWeight: 800 }}>
                      Loading task…
                    </Typography>
                  </Stack>
                ) : null}

                {!loading && error ? <Alert severity="error">{error}</Alert> : null}

                {!loading && !error && dashError ? <Alert severity="warning">{dashError}</Alert> : null}

                {!loading && !error && !task ? (
                  <Alert severity="warning">Task not found (or you do not have access).</Alert>
                ) : null}

                {!loading && task ? (
                  <>
                    {/* ===== Title block ===== */}
                    <Box>
                      <Typography
                        variant="h5"
                        sx={{
                          fontWeight: 950,
                          mb: 0.5,
                          letterSpacing: "-0.025em",
                          lineHeight: 1.15,
                        }}
                      >
                        {taskTitle}
                      </Typography>

                      <Stack
                        direction={{ xs: "column", md: "row" }}
                        spacing={compactSpacing("tight")}
                        alignItems={{ xs: "flex-start", md: "center" }}
                        justifyContent="space-between"
                      >
                        <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 750 }}>
                          {unitTitle}
                          {childName ? ` • Student: ${childName}` : ""}
                        </Typography>

                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                          <Chip
                            icon={<AccessTimeIcon />}
                            label={`Due: ${dueDateLabel}`}
                            sx={{ borderRadius: 999, fontWeight: 900, bgcolor: "#fff" }}
                            variant="outlined"
                          />

                          {hasGrade ? (
                            <Chip
                              icon={<GradingIcon />}
                              label={`Grade: ${displayScore}`}
                              sx={{
                                borderRadius: 999,
                                fontWeight: 950,
                                bgcolor: "rgba(59,130,246,0.10)",
                                color: "#1d4ed8",
                                border: "1px solid rgba(226,232,240,0.9)",
                              }}
                              variant="outlined"
                            />
                          ) : (
                            <Chip
                              label="Not yet graded"
                              sx={{ borderRadius: 999, fontWeight: 900, bgcolor: "#fff" }}
                              variant="outlined"
                            />
                          )}
                        </Stack>
                      </Stack>
                    </Box>

                    <Divider />

                    {/* ===== Main content sections ===== */}
                    <Paper
                      elevation={0}
                      sx={{
                        ...softCardSx,
                        p: { xs: 1.5, md: 1.75 },
                      }}
                    >
                      <Stack spacing={compactSpacing("page")}>
                        {/* ===== Quick meta ===== */}
                        <Paper elevation={0} sx={{ ...cardSx, p: { xs: 1.5, md: 1.75 } }}>
                          <Stack spacing={compactSpacing("section")}>
                            <Typography sx={sectionTitleSx}>Overview</Typography>

                            <Stack direction={{ xs: "column", md: "row" }} spacing={compactSpacing("tight")}>
                              <TextField fullWidth label="Type" value={taskType || "—"} disabled />
                              <TextField fullWidth label="Due Date" value={dueDateLabel} disabled />
                            </Stack>

                            <Divider />

                            {/* ✅ Grade summary (RENDER ONLY, NO CALC) */}
                            <Stack spacing={compactSpacing("tight")}>
                              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                                <GradingIcon fontSize="small" />
                                <Typography sx={{ fontWeight: 950, letterSpacing: "-0.01em" }}>
                                  Student Grade
                                </Typography>

                                {hasGrade ? (
                                  <Chip
                                    size="small"
                                    label={displayScore}
                                    variant="outlined"
                                    sx={{
                                      borderRadius: 999,
                                      ml: "auto",
                                      fontWeight: 950,
                                      bgcolor: "rgba(2,6,23,0.02)",
                                    }}
                                  />
                                ) : (
                                  <Chip
                                    size="small"
                                    label="Not yet graded"
                                    variant="outlined"
                                    sx={{
                                      borderRadius: 999,
                                      ml: "auto",
                                      fontWeight: 900,
                                      bgcolor: "rgba(2,6,23,0.02)",
                                    }}
                                  />
                                )}
                              </Stack>

                              {hasGrade ? (
                                <Stack
                                  direction={{ xs: "column", sm: "row" }}
                                  spacing={compactSpacing("tight")}
                                >
                                  <TextField fullWidth label="Score" value={displayScore} disabled />
                                  <TextField
                                    fullWidth
                                    label="Weight"
                                    value={displayWeight ? safeText(displayWeight) : "—"}
                                    disabled
                                  />
                                </Stack>
                              ) : (
                                <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                                  No grade has been posted for this task yet.
                                </Typography>
                              )}

                              {grade?.graded_at ? (
                                <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700 }}>
                                  Graded: {formatDateTime(grade.graded_at)}
                                </Typography>
                              ) : null}

                              <FormHelperText sx={{ mt: 0.25 }}>
                                This is read-only. Guardians cannot submit.
                              </FormHelperText>
                            </Stack>
                          </Stack>
                        </Paper>

                        {/* ✅ Standards & Strands */}
                        <Paper elevation={0} sx={{ ...cardSx, p: { xs: 1.5, md: 1.75 } }}>
                          <Stack spacing={compactSpacing("section")}>
                            <Stack direction="row" spacing={1} alignItems="center">
                              <AutoStoriesIcon fontSize="small" />
                              <Typography sx={sectionTitleSx}>Standards & Strands</Typography>

                              {stdLoading ? (
                                <Chip
                                  size="small"
                                  label="Loading…"
                                  variant="outlined"
                                  sx={{ borderRadius: 999, ml: "auto" }}
                                />
                              ) : (
                                <Chip
                                  size="small"
                                  label="Read-only"
                                  variant="outlined"
                                  sx={{ borderRadius: 999, ml: "auto" }}
                                />
                              )}
                            </Stack>

                            <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                              These come from the Unit this task belongs to.
                            </Typography>

                            {!stdLoading && grouped.length === 0 ? (
                              <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                                No standards/strands found.
                              </Typography>
                            ) : null}

                            {!stdLoading && grouped.length > 0 ? (
                              <Stack spacing={compactSpacing("section")}>
                                {grouped.map((g) => {
                                  const stdTitle = safeText(g.standard_title || "").trim();
                                  const stdDesc = safeText(g.standard_description || "").trim();
                                  const heading = stdTitle
                                    ? `${g.standard_code} — ${stdTitle}`
                                    : `${g.standard_code}`;

                                  return (
                                    <Box
                                      key={g.standard_code}
                                      sx={{
                                        p: { xs: 1.25, md: 1.4 },
                                        borderRadius: 2.5,
                                        border: "1px solid rgba(226,232,240,0.9)",
                                        backgroundColor: "#fff",
                                      }}
                                    >
                                      <Typography sx={{ fontWeight: 950, mb: 0.25 }}>{heading}</Typography>

                                      {stdDesc ? (
                                        <Typography
                                          variant="body2"
                                          sx={{ color: "text.secondary", mb: 0.8, fontWeight: 650 }}
                                        >
                                          {stdDesc}
                                        </Typography>
                                      ) : null}

                                      {Array.isArray(g.strands) && g.strands.length > 0 ? (
                                        <Box component="ul" sx={{ m: 0, pl: 2.25, "& li": { mb: 0.4 } }}>
                                          {g.strands.map((s) => {
                                            const line = s.strand_title
                                              ? `${s.strand_code} — ${s.strand_title}`
                                              : `${s.strand_code}`;
                                            return (
                                              <li
                                                key={`${g.standard_code}-${s.strand_code}`}
                                                style={{ color: "rgba(15, 23, 42, 0.92)" }}
                                              >
                                                <Typography
                                                  variant="body2"
                                                  sx={{ display: "inline", fontWeight: 800 }}
                                                >
                                                  {line}
                                                </Typography>

                                                {s.strand_description ? (
                                                  <Typography
                                                    variant="body2"
                                                    sx={{
                                                      display: "block",
                                                      color: "text.secondary",
                                                      mt: 0.15,
                                                      fontWeight: 650,
                                                    }}
                                                  >
                                                    {s.strand_description}
                                                  </Typography>
                                                ) : null}
                                              </li>
                                            );
                                          })}
                                        </Box>
                                      ) : (
                                        <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                                          No strands attached for this standard.
                                        </Typography>
                                      )}
                                    </Box>
                                  );
                                })}
                              </Stack>
                            ) : null}
                          </Stack>
                        </Paper>

                        {/* ✅ Description */}
                        <Paper elevation={0} sx={{ ...cardSx, p: { xs: 1.5, md: 1.75 } }}>
                          <Stack spacing={compactSpacing("section")}>
                            <Typography sx={sectionTitleSx}>Description</Typography>

                            <RichTextEditorLite
                              value={safeText(task?.description || "")}
                              onChange={() => {}}
                              disabled
                              readOnly
                              placeholder="No description."
                              minHeight={170}
                              pasteLinesAsBullets
                            />

                            <FormHelperText>
                              Read-only. If you have questions, message the teacher.
                            </FormHelperText>
                          </Stack>
                        </Paper>
                      </Stack>
                    </Paper>

                    {/* ✅ Submission files (history) */}
                    <Paper elevation={0} sx={{ ...cardSx, p: { xs: 1.5, md: 1.75 } }}>
                      <Stack spacing={compactSpacing("section")}>
                        <Stack
                          direction={{ xs: "column", md: "row" }}
                          spacing={compactSpacing("tight")}
                          alignItems={{ xs: "flex-start", md: "center" }}
                          justifyContent="space-between"
                        >
                          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                            <FolderIcon />
                            <Typography sx={{ fontWeight: 950, fontSize: 18, letterSpacing: "-0.01em" }}>
                              Student Submission
                            </Typography>

                            <Chip
                              size="small"
                              label={submissionStatus}
                              sx={{ borderRadius: 999, ...statusChipSx(submissionStatus) }}
                            />
                          </Stack>

                          <Button
                            variant="outlined"
                            startIcon={<DownloadIcon />}
                            sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
                            disabled={!files.length}
                            onClick={() => {
                              files.forEach((f, idx) => {
                                const name = safeText(f?.file_name || f?.name || `file-${idx + 1}`);
                                const url = f?.download_url || f?.downloadUrl || "";
                                if (url) downloadFile(url, name);
                              });
                            }}
                          >
                            Download file(s)
                          </Button>
                        </Stack>

                        <Divider />

                        <Stack
                          direction={{ xs: "column", sm: "row" }}
                          spacing={compactSpacing("tight")}
                          alignItems={{ xs: "flex-start", sm: "center" }}
                          justifyContent="space-between"
                        >
                          <Typography sx={sectionTitleSx}>Submission History</Typography>

                          <Chip
                            size="small"
                            icon={<AccessTimeIcon />}
                            label={`Latest: ${latestSubmittedAt ? formatDateTime(latestSubmittedAt) : "—"}`}
                            variant="outlined"
                            sx={{
                              borderRadius: 999,
                              fontWeight: 900,
                              bgcolor: latestSubmittedAt ? "rgba(2,6,23,0.02)" : "transparent",
                            }}
                          />
                        </Stack>

                        {!files.length ? (
                          <Alert severity="info">No submission uploaded yet.</Alert>
                        ) : (
                          <Box
                            sx={{
                              border: "1px solid rgba(226,232,240,0.9)",
                              borderRadius: 3,
                              overflow: "hidden",
                              backgroundColor: "#fff",
                            }}
                          >
                            <Table size="small">
                              <TableHead>
                                <TableRow sx={{ backgroundColor: "rgba(248,250,252,0.9)" }}>
                                  <TableCell sx={{ fontWeight: 950, width: 56 }} />
                                  <TableCell sx={{ fontWeight: 950 }}>File</TableCell>
                                  <TableCell sx={{ fontWeight: 950, width: 220 }}>Submitted</TableCell>
                                  <TableCell sx={{ fontWeight: 950, width: 220, textAlign: "right" }}>
                                    Action
                                  </TableCell>
                                </TableRow>
                              </TableHead>

                              <TableBody>
                                {files.map((f, idx) => {
                                  const name = safeText(f?.file_name || f?.name || `File ${idx + 1}`);
                                  const previewUrl = f?.preview_url || f?.previewUrl || "";
                                  const downloadUrl = f?.download_url || f?.downloadUrl || "";
                                  const rowSubmittedAt = f?.submitted_at || f?.created_at || null;

                                  return (
                                    <TableRow key={`${name}-${idx}`} hover>
                                      <TableCell>
                                        <InsertDriveFileIcon fontSize="small" color="action" />
                                      </TableCell>

                                      <TableCell>
                                        <Typography sx={{ fontWeight: 850 }} noWrap>
                                          {name}
                                        </Typography>
                                      </TableCell>

                                      <TableCell>
                                        <Typography variant="body2" sx={{ fontWeight: 750 }}>
                                          {rowSubmittedAt ? formatDateTime(rowSubmittedAt) : "—"}
                                        </Typography>
                                      </TableCell>

                                      <TableCell align="right">
                                        <Stack
                                          direction="row"
                                          spacing={0.5}
                                          justifyContent="flex-end"
                                          alignItems="center"
                                        >
                                          <Tooltip title="Preview">
                                            <span>
                                              <IconButton
                                                size="small"
                                                onClick={() => window.open(previewUrl, "_blank", "noopener,noreferrer")}
                                                disabled={!previewUrl}
                                              >
                                                <OpenInNewIcon fontSize="small" />
                                              </IconButton>
                                            </span>
                                          </Tooltip>

                                          <Tooltip title="Download">
                                            <span>
                                              <IconButton
                                                size="small"
                                                onClick={() => downloadFile(downloadUrl, name)}
                                                disabled={!downloadUrl}
                                              >
                                                <DownloadIcon fontSize="small" />
                                              </IconButton>
                                            </span>
                                          </Tooltip>
                                        </Stack>
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </Box>
                        )}

                        {/* ✅ Teacher feedback */}
                        <Paper
                          elevation={0}
                          sx={{
                            p: { xs: 1.5, md: 1.75 },
                            borderRadius: 3,
                            border: "1px solid rgba(226,232,240,0.9)",
                            backgroundColor: hasFeedback ? "rgba(59,130,246,0.06)" : "rgba(2,6,23,0.02)",
                          }}
                        >
                          <Stack spacing={compactSpacing("tight")}>
                            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                              <RateReviewIcon fontSize="small" />
                              <Typography sx={sectionTitleSx}>Teacher Feedback</Typography>

                              {hasGrade ? (
                                <Chip
                                  size="small"
                                  icon={<GradingIcon />}
                                  label={`Score: ${displayScore}`}
                                  sx={{ borderRadius: 999, fontWeight: 900, ml: "auto", bgcolor: "#fff" }}
                                  variant="outlined"
                                />
                              ) : (
                                <Chip
                                  size="small"
                                  label={hasFeedback ? "Available" : "Not yet graded"}
                                  sx={{ borderRadius: 999, fontWeight: 900, ml: "auto", bgcolor: "#fff" }}
                                  variant="outlined"
                                />
                              )}
                            </Stack>

                            {grade?.graded_at ? (
                              <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700 }}>
                                Graded: {formatDateTime(grade.graded_at)}
                              </Typography>
                            ) : null}

                            {hasFeedback ? (
                              <Box
                                sx={{
                                  mt: 0.25,
                                  p: 1.25,
                                  borderRadius: 2.5,
                                  backgroundColor: "#fff",
                                  border: "1px solid rgba(226,232,240,0.9)",
                                }}
                              >
                                <Typography
                                  variant="body2"
                                  sx={{
                                    fontWeight: 700,
                                    whiteSpace: "pre-wrap",
                                    lineHeight: 1.7,
                                  }}
                                >
                                  {safeText(grade?.feedback || "")}
                                </Typography>
                              </Box>
                            ) : (
                              <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                                No feedback has been posted for this task yet.
                              </Typography>
                            )}
                          </Stack>
                        </Paper>

                        {/* Footer mini identity */}
                        <Stack direction="row" spacing={1.2} alignItems="center">
                          <Avatar
                            src={appUser?.photo_url || appUser?.avatar_url || undefined}
                            sx={{ width: 34, height: 34 }}
                          >
                            {fullName?.[0] || "G"}
                          </Avatar>

                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontWeight: 950, lineHeight: 1.1 }} noWrap>
                              {fullName}
                            </Typography>
                            <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700 }} noWrap>
                              Viewing: {childName || "Student"} • Latest:{" "}
                              {latestSubmittedAt ? formatDateTime(latestSubmittedAt) : "—"}
                            </Typography>
                          </Box>

                          <Box sx={{ ml: "auto" }} />
                        </Stack>
                      </Stack>
                    </Paper>
                  </>
                ) : null}
              </Stack>
            </Paper>
          </Box>
        </Box>
      </Box>

      <Snackbar
        open={toast.open}
        autoHideDuration={3500}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={() => setToast((t) => ({ ...t, open: false }))}
          severity={toast.severity || "info"}
          sx={{ borderRadius: 2, fontWeight: 750 }}
          variant="filled"
        >
          {toast.message}
        </Alert>
      </Snackbar>

      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          fontSize: "0.85rem",
          color: "rgba(100, 116, 139, 0.9)",
          borderTop: (t) => `1px solid ${t.palette.divider}`,
          backgroundColor: "background.paper",
        }}
      >
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </Box>
  );
}
