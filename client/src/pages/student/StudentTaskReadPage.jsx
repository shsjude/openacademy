// C:\Users\otunb\openacademy\client\src\pages\student\StudentTaskReadPage.jsx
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
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Snackbar,
  Accordion,
  AccordionSummary,
  AccordionDetails,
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
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import RateReviewIcon from "@mui/icons-material/RateReview";
import GradingIcon from "@mui/icons-material/Grading";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import StudentTopBar from "../../components/StudentTopBar";
import StudentSidebar from "../../components/StudentSidebar";
import RichTextEditorLite from "../../components/RichTextEditorLite";

const BRAND_NAME = "SkoolHarbor";
const API_BASE =
  (typeof process !== "undefined" &&
    process.env &&
    (process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL)) ||
  "http://localhost:3001";

/* =========================================================
   ✅ DEBUG TOGGLE (no rebuild needed)
   - localStorage.setItem("STUDENT_GRADES_DEBUG","1")
   ========================================================= */
function isStudentGradesDebugEnabled() {
  try {
    return String(localStorage.getItem("STUDENT_GRADES_DEBUG") || "") === "1";
  } catch {
    return false;
  }
}
const STUDENT_GRADES_DEBUG = isStudentGradesDebugEnabled();
function dlog(...args) {
  if (STUDENT_GRADES_DEBUG) console.log(...args);
}
function dwarn(...args) {
  if (STUDENT_GRADES_DEBUG) console.warn(...args);
}
function derror(...args) {
  if (STUDENT_GRADES_DEBUG) console.error(...args);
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
    dwarn("[StudentTaskReadPage] downloadFile fallback (anchor download)", {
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
   Student endpoints (expected)
   ========================= */

async function fetchStudentClasses({ authHeaders }) {
  if (!authHeaders) return [];
  const res = await fetch(`${API_BASE}/student/classes`, {
    headers: authHeaders,
    cache: "no-store",
  });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.error || "Failed to load classes");
  return Array.isArray(data?.items) ? data.items : Array.isArray(data?.classes) ? data.classes : [];
}

async function fetchStudentTask({ authHeaders, taskId }) {
  if (!authHeaders || !taskId) return null;
  const res = await fetch(`${API_BASE}/student/tasks/${encodeURIComponent(taskId)}`, {
    headers: authHeaders,
    cache: "no-store",
  });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.error || "Failed to load task");
  return data;
}

async function fetchStudentSubmission({ authHeaders, taskId }) {
  if (!authHeaders || !taskId) return null;

  try {
    const res = await fetch(`${API_BASE}/student/tasks/${encodeURIComponent(taskId)}/submission`, {
      headers: authHeaders,
      cache: "no-store",
    });
    const data = await readJsonSafe(res);
    if (!res.ok) return null;
    return data;
  } catch {
    return null;
  }
}

async function uploadStudentSubmission({ authHeaders, taskId, file }) {
  if (!authHeaders || !taskId) throw new Error("Missing auth/taskId");
  if (!file) throw new Error("No file selected");

  const formData = new FormData();
  formData.append("file", file);
  formData.append("files", file);

  const res = await fetch(`${API_BASE}/student/tasks/${encodeURIComponent(taskId)}/submission`, {
    method: "POST",
    headers: authHeaders,
    body: formData,
  });

  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.error || "Failed to upload submission");
  return data;
}

async function fetchUnitForStandardsDisplay({ authHeaders, unitId }) {
  if (!authHeaders || !unitId) return [];

  const url = `${API_BASE}/student/units/${encodeURIComponent(unitId)}`;

  try {
    const res = await fetch(url, { headers: authHeaders, cache: "no-store" });
    const data = await readJsonSafe(res);
    if (!res.ok) return [];
    return Array.isArray(data?.standards) ? data.standards : [];
  } catch {
    return [];
  }
}

/**
 * ✅ Student feedback endpoint
 * GET /student/tasks/:taskId/feedback
 *
 * 🔥 DEBUG: logs status + body when STUDENT_GRADES_DEBUG=1
 */
async function fetchStudentTaskFeedback({ authHeaders, taskId }) {
  if (!authHeaders || !taskId) return null;

  const url = `${API_BASE}/student/tasks/${encodeURIComponent(taskId)}/feedback`;

  try {
    dlog("[StudentTaskReadPage] fetchStudentTaskFeedback -> request", { url });

    const res = await fetch(url, {
      headers: authHeaders,
      cache: "no-store",
    });

    const data = await readJsonSafe(res);

    dlog("[StudentTaskReadPage] fetchStudentTaskFeedback -> response", {
      url,
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      body: data,
    });

    if (!res.ok) return null;
    return data;
  } catch (e) {
    derror("[StudentTaskReadPage] fetchStudentTaskFeedback -> error", {
      url,
      error: e?.message || e,
    });
    return null;
  }
}

/**
 * ✅ Delete a single attempt
 * DELETE /student/tasks/:taskId/submission/:submissionId
 */
async function deleteStudentSubmissionAttempt({ authHeaders, taskId, submissionId }) {
  if (!authHeaders || !taskId || !submissionId) throw new Error("Missing auth/taskId/submissionId");

  const res = await fetch(
    `${API_BASE}/student/tasks/${encodeURIComponent(taskId)}/submission/${encodeURIComponent(
      submissionId
    )}`,
    {
      method: "DELETE",
      headers: authHeaders,
      cache: "no-store",
    }
  );

  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.error || "Failed to delete submission attempt");
  return data;
}

function safeReadAppUser() {
  try {
    const stored = localStorage.getItem("app_user");
    if (!stored) return null;
    const parsed = JSON.parse(stored);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (e) {
    dwarn("[StudentTaskReadPage] app_user JSON parse failed", e);
    return null;
  }
}

/**
 * ✅ Extract "latest feedback"
 *
 * 🔥 DEBUG: returns raw pointers so we can see what shape you got.
 */
function extractLatestFeedback({ feedbackPayload, submissionPayload }) {
  const fp = feedbackPayload || {};
  const sp = submissionPayload || {};

  // try many possible shapes (because backend might send grade under different keys)
  const candidateGrade =
    fp?.grade ||
    fp?.latest_grade ||
    fp?.latestGrade ||
    fp?.result ||
    fp?.feedback ||
    fp?.data?.grade ||
    fp?.data?.latest_grade ||
    fp?.data?.latestGrade ||
    fp?.payload?.grade ||
    fp?.payload?.latest_grade ||
    fp?.payload?.latestGrade ||
    sp?.grade ||
    sp?.latest_grade ||
    sp?.latestGrade ||
    sp?.grading ||
    sp?.result ||
    null;

  const feedback =
    safeText(
      candidateGrade?.feedback ??
        fp?.feedback ??
        fp?.comment ??
        fp?.notes ??
        sp?.feedback ??
        sp?.comment ??
        ""
    ).trim() || "";

  const scoreRaw =
    candidateGrade?.score_raw ??
    candidateGrade?.scoreRaw ??
    candidateGrade?.raw ??
    fp?.score_raw ??
    fp?.scoreRaw ??
    fp?.raw ??
    null;

  const scoreScaled =
    candidateGrade?.score_scaled ??
    candidateGrade?.scoreScaled ??
    candidateGrade?.scaled ??
    fp?.score_scaled ??
    fp?.scoreScaled ??
    fp?.scaled ??
    null;

  const gradedAt =
    candidateGrade?.graded_at ??
    candidateGrade?.gradedAt ??
    candidateGrade?.updated_at ??
    candidateGrade?.updatedAt ??
    fp?.graded_at ??
    fp?.gradedAt ??
    null;

  const hasFeedback =
    !!(feedback && String(feedback).trim() !== "") ||
    !!fp?.has_feedback ||
    !!fp?.hasFeedback ||
    !!sp?.has_feedback ||
    !!sp?.hasFeedback;

  return {
    feedback,
    scoreRaw,
    scoreScaled,
    gradedAt,
    hasFeedback,

    // debug pointers (only used if debug panel open)
    __debug: {
      feedbackPayloadKeys: fp && typeof fp === "object" ? Object.keys(fp) : [],
      gradeCandidateKeys:
        candidateGrade && typeof candidateGrade === "object" ? Object.keys(candidateGrade) : [],
      candidateGrade,
      fp,
      sp,
    },
  };
}

/**
 * ✅ Normalize task weight into a percentage (0..100)
 * - If weight is 0..1 => treat as fraction (e.g. 0.2 => 20%)
 * - If weight is 1..100 => treat as percent already (e.g. 20 => 20%)
 * - Otherwise => null (unknown)
 */
function normalizeWeightPercent(weight) {
  const n = Number(weight);
  if (!Number.isFinite(n)) return null;

  // Treat ONLY 0..(<1) as fraction => percent (0.1 => 10%)
  if (n >= 0 && n < 1) return n * 100;

  // Treat 1..100 as already percent (1 => 1%, 10 => 10%, 100 => 100%)
  if (n >= 1 && n <= 100) return n;

  return null;
}

/* =========================================================
   ✅ GRADE FIX (frontend): always display as x/100 nicely
   - Backend returns score_raw as string like "80.00"
   - Some sources might send 0..1 (fraction). Support that too.
   ========================================================= */
function normalizeScoreToHundred(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;

  // If someone stored fraction (0.8), treat as 80
  if (n >= 0 && n <= 1) return n * 100;

  // If already looks like 0..100, keep
  if (n >= 0 && n <= 100) return n;

  // If > 100, we still keep it (but gradebook probably won't)
  return n;
}

function formatNiceNumber(n, maxDp = 2) {
  if (!Number.isFinite(n)) return "";
  const s = n.toFixed(maxDp);
  // trim trailing zeros + dangling dot
  return s.replace(/\.?0+$/, "");
}

/**
 * ✅ Format score as x/100 (best effort)
 * - Prefers scoreScaled if present
 * - Falls back to scoreRaw
 * - Handles string decimals from Postgres (e.g. "80.00")
 */
function formatScoreOutOf100({ scoreRaw, scoreScaled }) {
  // Student view should show the *raw* score (out of 100).
  // Some backends may also send `score_scaled` which can represent a weighted/derived value.
  // We only fall back to scaled when raw is missing.
  const raw100 = normalizeScoreToHundred(scoreRaw);
  const scaled100 = normalizeScoreToHundred(scoreScaled);

  const pick =
    raw100 !== null && Number.isFinite(raw100)
      ? raw100
      : scaled100 !== null && Number.isFinite(scaled100)
      ? scaled100
      : null;

  if (pick === null) return null;

  // show up to 1dp (but trim 80.0 -> 80)
  const rounded = Math.round(pick * 10) / 10;
  const nice = formatNiceNumber(rounded, 1);
  return `${nice}/100`;
}


const VISUALLY_HIDDEN_INPUT = {
  border: 0,
  clip: "rect(0 0 0 0)",
  clipPath: "inset(50%)",
  height: 1,
  margin: -1,
  overflow: "hidden",
  padding: 0,
  position: "absolute",
  whiteSpace: "nowrap",
  width: 1,
};

export default function StudentTaskReadPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { taskId } = useParams();

  const appUser = safeReadAppUser();

  const fullName = appUser?.full_name || "Student";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const token = getBearerToken(auth);
  const authHeaders = useMemo(() => (token ? { Authorization: `Bearer ${token}` } : null), [token]);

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

  const [loading, setLoading] = useState(true);
  const [task, setTask] = useState(null);
  const [error, setError] = useState("");

  const [subLoading, setSubLoading] = useState(false);
  const [submission, setSubmission] = useState(null);

  const [fbLoading, setFbLoading] = useState(false);
  const [feedbackPayload, setFeedbackPayload] = useState(null);

  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [lastPickedName, setLastPickedName] = useState("");

  const uploadInputRef = useRef(null);

  const [attachedStandardsRows, setAttachedStandardsRows] = useState([]);
  const [attachedStdLoading, setAttachedStdLoading] = useState(false);

  const grouped = useMemo(() => groupStandards(attachedStandardsRows), [attachedStandardsRows]);

  const from = (location.state && location.state.from) || null;

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [toast, setToast] = useState({ open: false, message: "", severity: "info" });

  const showToast = (message, severity = "info") => {
    setToast({ open: true, message: safeText(message), severity });
  };

  useEffect(() => {
    if (STUDENT_GRADES_DEBUG) {
      dlog("[StudentTaskReadPage] DEBUG ENABLED", {
        taskId,
        apiBase: API_BASE,
        hasAuthHeaders: !!authHeaders,
        tokenPrefix: token ? String(token).slice(0, 18) + "…" : "",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, !!authHeaders]);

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

  const loadClasses = useCallback(
    async () => {
      if (!authHeaders) return;
      try {
        setClassesLoading(true);
        setClassesError("");
        const items = await fetchStudentClasses({ authHeaders });
        setClasses(items);
      } catch (e) {
        setClassesError(e?.message || "Failed to load classes");
        setClasses([]);
      } finally {
        setClassesLoading(false);
      }
    },
    [authHeaders]
  );

  useEffect(() => {
    if (!authHeaders) return;
    if (Array.isArray(navState?.classes) && navState.classes.length) return;
    loadClasses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authHeaders]);

  const loadTask = useCallback(async () => {
    if (!authHeaders || !taskId) return;

    try {
      setLoading(true);
      setError("");

      dlog("[StudentTaskReadPage] loadTask() -> fetching task", { taskId });

      const data = await fetchStudentTask({ authHeaders, taskId });

      dlog("[StudentTaskReadPage] loadTask() -> task loaded", {
        taskId,
        task: data,
      });

      setTask(data);

      if (data?.section_id) setSelectedClassId(data.section_id);

      setAttachedStdLoading(true);
      const rows = await fetchUnitForStandardsDisplay({
        authHeaders,
        unitId: data?.unit_id,
      });
      setAttachedStandardsRows(Array.isArray(rows) ? rows : []);
    } catch (e) {
      derror("[StudentTaskReadPage] load error", e);
      setError(e?.message || "Failed to load task");
      setTask(null);
      setAttachedStandardsRows([]);
    } finally {
      setAttachedStdLoading(false);
      setLoading(false);
    }
  }, [authHeaders, taskId]);

  useEffect(() => {
    if (!authHeaders) return;
    loadTask();
  }, [authHeaders, loadTask]);

  const loadSubmission = useCallback(async () => {
    if (!authHeaders || !taskId) return;

    try {
      setSubLoading(true);
      const sub = await fetchStudentSubmission({ authHeaders, taskId });

      dlog("[StudentTaskReadPage] loadSubmission() -> response", {
        taskId,
        submission: sub,
      });

      setSubmission(sub);
    } finally {
      setSubLoading(false);
    }
  }, [authHeaders, taskId]);

  const loadFeedback = useCallback(async () => {
    if (!authHeaders || !taskId) return;

    try {
      setFbLoading(true);

      dlog("[StudentTaskReadPage] loadFeedback() -> start", { taskId });

      const fb = await fetchStudentTaskFeedback({ authHeaders, taskId });

      dlog("[StudentTaskReadPage] loadFeedback() -> payload", { taskId, fb });

      setFeedbackPayload(fb);
    } finally {
      setFbLoading(false);
    }
  }, [authHeaders, taskId]);

  useEffect(() => {
    if (!authHeaders) return;
    if (!task) return;
    loadSubmission();
    loadFeedback();
  }, [authHeaders, task, loadSubmission, loadFeedback]);

  const dueAt = task?.due_at || null;
  const submittedAt = submission?.submitted_at || null;
  const status = computeSubmissionStatus({ submittedAt, dueAt });

  // ✅ FIX eslint warning: memoize files so hook deps stay stable
  const files = useMemo(() => {
    return Array.isArray(submission?.files) ? submission.files : [];
  }, [submission?.files]);

  const isLocked = !!submission?.is_locked || !!submission?.locked;
  const canSubmit = !!task?.allow_dropbox_submission && !isLocked;

  const latestFeedback = useMemo(
    () => extractLatestFeedback({ feedbackPayload, submissionPayload: submission }),
    [feedbackPayload, submission]
  );

  useEffect(() => {
    if (!STUDENT_GRADES_DEBUG) return;
    dlog("[StudentTaskReadPage] extracted latestFeedback", {
      taskId,
      extracted: {
        scoreRaw: latestFeedback?.scoreRaw,
        scoreScaled: latestFeedback?.scoreScaled,
        gradedAt: latestFeedback?.gradedAt,
        hasFeedback: latestFeedback?.hasFeedback,
        feedbackLen: (latestFeedback?.feedback || "").length,
      },
      debug: latestFeedback?.__debug,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, latestFeedback?.scoreRaw, latestFeedback?.scoreScaled, latestFeedback?.gradedAt]);

  const hasFeedback = !!latestFeedback.hasFeedback && !!latestFeedback.feedback;

  // ✅ FIX: treat "80.00" (string) as a real grade, and also handle fractions (0.8)
  const numericScore100 = useMemo(() => {
    const s100 = normalizeScoreToHundred(latestFeedback?.scoreScaled);
    if (s100 !== null) return s100;
    const r100 = normalizeScoreToHundred(latestFeedback?.scoreRaw);
    return r100;
  }, [latestFeedback?.scoreRaw, latestFeedback?.scoreScaled]);

  const hasGradeNumbers = numericScore100 !== null;

  // ✅ Grade UI helpers (out of 100 + weighted contribution)
  const weightPercent = useMemo(() => normalizeWeightPercent(task?.weight), [task?.weight]);

  const scoreOutOf100 = useMemo(
    () =>
      formatScoreOutOf100({
        scoreRaw: latestFeedback.scoreRaw,
        scoreScaled: latestFeedback.scoreScaled,
      }),
    [latestFeedback.scoreRaw, latestFeedback.scoreScaled]
  );

  const weightedContribution = useMemo(() => {
    if (!hasGradeNumbers) return null;
    if (weightPercent === null) return null;

    const score100 = Number(numericScore100);
    if (!Number.isFinite(score100)) return null;

    // Term contribution: (score/100) * weight%
    const contrib = (score100 / 100) * weightPercent;
    const rounded = Math.round(contrib * 100) / 100; // 2dp
    return rounded;
  }, [hasGradeNumbers, numericScore100, weightPercent]);

  // ✅ Identify the latest attempt (hide delete icon for this attempt)
  const latestAttemptSubmissionId = useMemo(() => {
    if (!Array.isArray(files) || files.length === 0) return null;

    let bestId = null;
    let bestTime = -1;

    for (const f of files) {
      const id = f?.submission_id ?? null;
      if (!id) continue;

      const tRaw =
        f?.submitted_at || f?.created_at || f?.uploaded_at || submission?.submitted_at || null;

      const t = tRaw ? new Date(tRaw).getTime() : NaN;
      const time = Number.isNaN(t) ? -1 : t;

      if (time > bestTime) {
        bestTime = time;
        bestId = id;
      }
    }

    if (!bestId) {
      const firstWithId = files.find((x) => !!x?.submission_id);
      return firstWithId?.submission_id ?? null;
    }

    return bestId;
  }, [files, submission?.submitted_at]);

  const goBack = () => {
    if (from) navigate(from);
    else navigate("/student/dashboard");
  };

  const handlePickAndSubmit = async (e) => {
    const file = e.target.files?.[0] || null;

    if (uploadInputRef.current) uploadInputRef.current.value = "";
    if (!file) return;

    setUploadError("");
    setLastPickedName(file.name || "");

    if (!canSubmit) {
      setUploadError("Submissions are locked or disabled for this task.");
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setUploadError("File is larger than 25MB. Please upload a smaller file.");
      return;
    }

    try {
      setUploadBusy(true);
      setUploadError("");

      const data = await uploadStudentSubmission({ authHeaders, taskId, file });
      setSubmission(data);

      loadFeedback();
      showToast("Uploaded successfully.", "success");
    } catch (err) {
      derror("[StudentTaskReadPage] upload failed", err);
      setUploadError(err?.message || "Failed to upload submission.");
      showToast(err?.message || "Upload failed.", "error");
    } finally {
      setUploadBusy(false);
    }
  };

  const handleDownloadAll = () => {
    if (!files.length) return;

    const zipUrl = submission?.zip_download_url || submission?.zip_url || "";
    if (zipUrl) {
      downloadFile(zipUrl, "my-submission-files.zip");
      return;
    }

    files.forEach((f, idx) => {
      const name = safeText(f?.file_name || f?.name || `file-${idx + 1}`);
      const url =
        f?.download_url ||
        f?.downloadUrl ||
        f?.download ||
        f?.file_download_url ||
        f?.file_url ||
        f?.url ||
        "";
      if (url) downloadFile(url, name);
    });
  };

  const openDeleteDialog = (fileRow) => {
    if (!fileRow?.submission_id) return;

    // ✅ Safety: never even open the dialog for latest attempt
    if (latestAttemptSubmissionId && fileRow.submission_id === latestAttemptSubmissionId) {
      showToast("You cannot delete your latest submission attempt for this task.", "warning");
      return;
    }

    setDeleteTarget({
      submission_id: fileRow.submission_id,
      file_name: safeText(fileRow.file_name || fileRow.name || "file"),
      submitted_at: fileRow.submitted_at || fileRow.created_at || null,
    });
    setDeleteDialogOpen(true);
  };

  const closeDeleteDialog = () => {
    if (deleteBusy) return;
    setDeleteDialogOpen(false);
    setDeleteTarget(null);
  };

  const confirmDeleteAttempt = async () => {
    if (!deleteTarget?.submission_id) return;
    if (!authHeaders) {
      showToast("Not authenticated.", "error");
      return;
    }
    if (isLocked) {
      showToast("Submissions are locked for this task.", "warning");
      return;
    }

    // ✅ Safety: never allow deleting the latest attempt (portfolio rule)
    if (latestAttemptSubmissionId && deleteTarget.submission_id === latestAttemptSubmissionId) {
      showToast("You cannot delete your latest submission attempt for this task.", "warning");
      setDeleteDialogOpen(false);
      setDeleteTarget(null);
      return;
    }

    try {
      setDeleteBusy(true);
      const payload = await deleteStudentSubmissionAttempt({
        authHeaders,
        taskId,
        submissionId: deleteTarget.submission_id,
      });

      setSubmission(payload);
      loadFeedback();

      setDeleteDialogOpen(false);
      setDeleteTarget(null);
      showToast("Attempt deleted.", "success");
    } catch (e) {
      derror("[StudentTaskReadPage] delete attempt failed", e);
      showToast(e?.message || "Failed to delete attempt.", "error");
    } finally {
      setDeleteBusy(false);
    }
  };

  const pageTitle = "Task";
  const activeView = "classes";

  const taskTitle = safeText(task?.title || "") || (loading ? "Loading…" : "Task");
  const taskType = safeText(task?.type || "").toUpperCase();
  const unitTitle =
    safeText(task?.unit_title || "").trim() || (task?.unit_id ? `Unit: ${task.unit_id}` : "");

  const dueDateLabel = dueAt ? String(dueAt).slice(0, 10) : "—";

  const hasSubmitted = files.length > 0;
  const submitBtnLabel = uploadBusy ? "Uploading…" : hasSubmitted ? "Resubmit" : "Select file";
  const submitBtnIcon = uploadBusy ? (
    <CloudUploadIcon />
  ) : hasSubmitted ? (
    <CheckCircleIcon />
  ) : (
    <UploadFileIcon />
  );

  const submittedDateTimeLabel = submittedAt ? formatDateTime(submittedAt) : "—";

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
      }}
    >
      <StudentTopBar
        brandName={BRAND_NAME}
        school={school}
        fullName={fullName}
        roleLabel="Student"
        upcomingCount={0}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarClick={handleAvatarClick}
        onAvatarSelected={handleAvatarSelected}
        onLogout={handleLogout}
        onCalendarClick={() => navigate("/student/dashboard")}
        sidebarMobileOpen={false}
        onToggleSidebar={() => {}}
        searchValue=""
        onSearchChange={() => {}}
        onSearchSubmit={() => {}}
      />

      <Toolbar />

      <Box sx={{ flexGrow: 1, display: "flex", alignItems: "stretch", pb: 3 }}>
        <StudentSidebar
          activeView={activeView}
          onViewChange={(view) => {
            switch (view) {
              case "classes":
                navigate("/student/classes");
                break;
              case "timetable":
                navigate("/student/timetable");
                break;
              case "calendar":
              case "dashboard":
              default:
                navigate("/student/dashboard");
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
          <Box sx={{ maxWidth: 1100, mx: "auto" }}>
            <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 2 }}>
              <Button
                startIcon={<ArrowBackIcon />}
                onClick={goBack}
                variant="outlined"
                sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                disabled={uploadBusy || deleteBusy}
              >
                Back
              </Button>

              <Chip
                icon={<DescriptionIcon />}
                label={pageTitle}
                variant="outlined"
                sx={{ borderRadius: 999, fontWeight: 800 }}
              />

              {taskType ? (
                <Chip
                  label={taskType}
                  sx={{
                    borderRadius: 999,
                    fontWeight: 900,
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
                  loadTask();
                  loadSubmission();
                  loadFeedback();
                }}
                sx={{ textTransform: "none", fontWeight: 800 }}
                disabled={loading || subLoading || fbLoading || uploadBusy || deleteBusy}
              >
                Refresh
              </Button>
            </Stack>

            <Paper
              elevation={3}
              sx={{
                p: { xs: 2, md: 2.75 },
                borderRadius: 3,
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226,232,240,0.9)",
              }}
            >
              <Stack spacing={2.25}>
                {!authHeaders && <Alert severity="warning">Waiting for authentication…</Alert>}

                {/* ✅ DEBUG PANEL (only when enabled) */}
                {STUDENT_GRADES_DEBUG ? (
                  <Accordion defaultExpanded={false} sx={{ borderRadius: 2, overflow: "hidden" }}>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography sx={{ fontWeight: 950 }}>
                        Debug: Student grades payload (STUDENT_GRADES_DEBUG=1)
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Stack spacing={1.25}>
                        <Typography variant="body2" sx={{ fontWeight: 800 }}>
                          Task ID: {taskId}
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 800 }}>
                          API_BASE: {API_BASE}
                        </Typography>

                        <Paper
                          elevation={0}
                          sx={{
                            p: 1.25,
                            borderRadius: 2,
                            bgcolor: "rgba(2,6,23,0.03)",
                            border: "1px solid rgba(226,232,240,0.9)",
                            overflow: "auto",
                            maxHeight: 260,
                          }}
                        >
                          <Typography component="pre" sx={{ m: 0, fontSize: 12, whiteSpace: "pre-wrap" }}>
                            {JSON.stringify(
                              {
                                extracted: {
                                  scoreRaw: latestFeedback?.scoreRaw,
                                  scoreScaled: latestFeedback?.scoreScaled,
                                  gradedAt: latestFeedback?.gradedAt,
                                  hasFeedback: latestFeedback?.hasFeedback,
                                  feedback: latestFeedback?.feedback,
                                },
                                numericScore100,
                                scoreOutOf100,
                                weightedContribution,
                                weightPercent,
                                feedbackPayload: feedbackPayload,
                                submissionPayload: submission,
                                taskPayload: task,
                                debug: latestFeedback?.__debug,
                              },
                              null,
                              2
                            )}
                          </Typography>
                        </Paper>

                        <Alert severity="info" sx={{ borderRadius: 2 }}>
                          Check your Console too — we log the exact fetch response from
                          <code> /student/tasks/:taskId/feedback</code>.
                        </Alert>
                      </Stack>
                    </AccordionDetails>
                  </Accordion>
                ) : null}

                {loading && (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={18} />
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      Loading task…
                    </Typography>
                  </Stack>
                )}

                {!loading && error && <Alert severity="error">{error}</Alert>}

                {!loading && !error && !task && (
                  <Alert severity="warning">Task not found (or you do not have access).</Alert>
                )}

                {!loading && task && (
                  <>
                    <Box>
                      <Typography
                        variant="h5"
                        sx={{
                          fontWeight: 950,
                          mb: 0.6,
                          letterSpacing: "-0.02em",
                        }}
                      >
                        {taskTitle}
                      </Typography>

                      <Stack
                        direction={{ xs: "column", md: "row" }}
                        spacing={1.25}
                        alignItems={{ xs: "flex-start", md: "center" }}
                        justifyContent="space-between"
                      >
                        <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 700 }}>
                          {unitTitle}
                        </Typography>

                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                          <Chip
                            icon={<AccessTimeIcon />}
                            label={`Due: ${dueDateLabel}`}
                            sx={{ borderRadius: 999, fontWeight: 800 }}
                            variant="outlined"
                          />

                          {task?.allow_dropbox_submission ? (
                            <Chip
                              icon={<FolderIcon />}
                              label="Dropbox enabled"
                              sx={{
                                borderRadius: 999,
                                fontWeight: 900,
                                bgcolor: "rgba(34,197,94,0.12)",
                                color: "#16a34a",
                                border: "1px solid rgba(226,232,240,0.9)",
                              }}
                              variant="outlined"
                            />
                          ) : (
                            <Chip label="Dropbox disabled" sx={{ borderRadius: 999, fontWeight: 800 }} variant="outlined" />
                          )}

                          {/* ✅ Student grade chip (quick-glance) */}
                          {!fbLoading && scoreOutOf100 ? (
                            <Chip
                              icon={<GradingIcon />}
                              label={`My Grade: ${scoreOutOf100}`}
                              sx={{
                                borderRadius: 999,
                                fontWeight: 950,
                                bgcolor: "rgba(59,130,246,0.10)",
                                color: "#1d4ed8",
                                border: "1px solid rgba(226,232,240,0.9)",
                              }}
                              variant="outlined"
                            />
                          ) : null}
                        </Stack>
                      </Stack>
                    </Box>

                    <Divider />

                    <Paper
                      elevation={0}
                      sx={{
                        p: 2,
                        borderRadius: 3,
                        backgroundColor: "rgba(248,250,252,0.8)",
                        border: "1px solid rgba(226,232,240,0.9)",
                      }}
                    >
                      <Stack spacing={2}>
                        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                          <TextField fullWidth label="Type" value={taskType || "—"} disabled />
                          <TextField fullWidth label="Due Date" value={dueDateLabel} disabled />
                          <TextField
                            fullWidth
                            label="Weight"
                            value={task?.weight === null || task?.weight === undefined ? "—" : String(task.weight)}
                            disabled
                          />
                        </Stack>

                        {/* ✅ Student grade summary (out of 100 + weighted contribution) */}
                        <Paper
                          elevation={0}
                          sx={{
                            p: 2,
                            borderRadius: 3,
                            backgroundColor: "#fff",
                            border: "1px solid rgba(226,232,240,0.9)",
                          }}
                        >
                          <Stack spacing={1}>
                            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                              <GradingIcon fontSize="small" />
                              <Typography sx={{ fontWeight: 950, letterSpacing: "-0.01em" }}>My Grade</Typography>

                              {fbLoading ? (
                                <Chip size="small" label="Loading…" variant="outlined" sx={{ borderRadius: 999, ml: "auto", fontWeight: 900 }} />
                              ) : scoreOutOf100 ? (
                                <Chip size="small" label={scoreOutOf100} variant="outlined" sx={{ borderRadius: 999, ml: "auto", fontWeight: 950 }} />
                              ) : (
                                <Chip size="small" label="Not yet graded" variant="outlined" sx={{ borderRadius: 999, ml: "auto", fontWeight: 900 }} />
                              )}
                            </Stack>

                            {scoreOutOf100 ? (
                              <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 0.25 }}>
                                <TextField fullWidth label="Score (out of 100)" value={scoreOutOf100} disabled />
                                <TextField
                                  fullWidth
                                  label="Weight (for term grade)"
                                  value={
                                    weightPercent === null
                                      ? task?.weight === null || task?.weight === undefined
                                        ? "—"
                                        : String(task.weight)
                                      : `${formatNiceNumber(weightPercent, 2)}%`
                                  }
                                  disabled
                                />
                                <TextField
                                  fullWidth
                                  label="Weighted contribution"
                                  value={weightedContribution === null || weightPercent === null ? "—" : `${formatNiceNumber(weightedContribution, 2)} / 100`}
                                  disabled
                                />
                              </Stack>
                            ) : (
                              <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                                Your teacher has not posted a grade for this task yet.
                              </Typography>
                            )}

                            {latestFeedback.gradedAt ? (
                              <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700 }}>
                                Graded: {formatDateTime(latestFeedback.gradedAt)}
                              </Typography>
                            ) : null}

                            <FormHelperText sx={{ mt: 0.25 }}>
                              This shows the latest posted grade for this task. Term totals are calculated in the gradebook.
                            </FormHelperText>
                          </Stack>
                        </Paper>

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

                            {attachedStdLoading ? (
                              <Chip size="small" label="Loading…" variant="outlined" sx={{ borderRadius: 999, ml: "auto" }} />
                            ) : (
                              <Chip size="small" label="Read-only" variant="outlined" sx={{ borderRadius: 999, ml: "auto" }} />
                            )}
                          </Stack>

                          <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.25, fontWeight: 650 }}>
                            These come from the Unit this task belongs to.
                          </Typography>

                          {!attachedStdLoading && grouped.length === 0 ? (
                            <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                              No standards/strands found.
                            </Typography>
                          ) : null}

                          {!attachedStdLoading && grouped.length > 0 ? (
                            <Stack spacing={1.75}>
                              {grouped.map((g) => {
                                const stdTitle = safeText(g.standard_title || "").trim();
                                const stdDesc = safeText(g.standard_description || "").trim();
                                const heading = stdTitle ? `${g.standard_code} — ${stdTitle}` : `${g.standard_code}`;

                                return (
                                  <Box
                                    key={g.standard_code}
                                    sx={{
                                      p: 1.5,
                                      borderRadius: 2,
                                      border: "1px solid rgba(226,232,240,0.9)",
                                      backgroundColor: "#fff",
                                    }}
                                  >
                                    <Typography sx={{ fontWeight: 950, mb: 0.35 }}>{heading}</Typography>

                                    {stdDesc ? (
                                      <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.0, fontWeight: 650 }}>
                                        {stdDesc}
                                      </Typography>
                                    ) : null}

                                    {Array.isArray(g.strands) && g.strands.length > 0 ? (
                                      <Box component="ul" sx={{ m: 0, pl: 2.25, "& li": { mb: 0.5 } }}>
                                        {g.strands.map((s) => {
                                          const line = s.strand_title ? `${s.strand_code} — ${s.strand_title}` : `${s.strand_code}`;

                                          return (
                                            <li
                                              key={`${g.standard_code}-${s.strand_code}`}
                                              style={{ color: "rgba(15, 23, 42, 0.92)" }}
                                            >
                                              <Typography variant="body2" sx={{ display: "inline", fontWeight: 750 }}>
                                                {line}
                                              </Typography>

                                              {s.strand_description ? (
                                                <Typography
                                                  variant="body2"
                                                  sx={{
                                                    display: "block",
                                                    color: "text.secondary",
                                                    mt: 0.2,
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
                        </Paper>

                        <Box>
                          <Typography sx={{ fontWeight: 950, mb: 0.75, letterSpacing: "-0.01em" }}>
                            Description
                          </Typography>

                          <RichTextEditorLite
                            value={safeText(task?.description || "")}
                            onChange={() => {}}
                            disabled
                            readOnly
                            placeholder="No description."
                            minHeight={170}
                            pasteLinesAsBullets
                          />

                          <FormHelperText sx={{ mt: 0.75 }}>
                            Read-only. If you have questions, message your teacher.
                          </FormHelperText>
                        </Box>
                      </Stack>
                    </Paper>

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
                          <Stack direction="row" spacing={1.1} alignItems="center" flexWrap="wrap">
                            <FolderIcon />
                            <Typography sx={{ fontWeight: 950, fontSize: 18, letterSpacing: "-0.01em" }}>
                              Dropbox
                            </Typography>

                            <Chip size="small" label={status} sx={{ borderRadius: 999, ...statusChipSx(status) }} />

                            {isLocked ? (
                              <Chip size="small" label="Locked" variant="outlined" sx={{ borderRadius: 999, fontWeight: 900 }} />
                            ) : null}

                            {hasFeedback ? (
                              <Chip
                                size="small"
                                label="Portfolio mode"
                                variant="outlined"
                                sx={{ borderRadius: 999, fontWeight: 900, bgcolor: "rgba(2,6,23,0.02)" }}
                              />
                            ) : null}
                          </Stack>

                          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems="center">
                            <Button
                              variant="outlined"
                              startIcon={<DownloadIcon />}
                              sx={{ borderRadius: 999, textTransform: "none", fontWeight: 850 }}
                              disabled={!files.length}
                              onClick={handleDownloadAll}
                            >
                              Download my files
                            </Button>

                            <Button
                              component="label"
                              variant="contained"
                              startIcon={submitBtnIcon}
                              sx={{
                                borderRadius: 999,
                                textTransform: "none",
                                fontWeight: 900,
                                position: "relative",
                                px: 2.25,
                                minWidth: 190,
                                transition: "transform 120ms ease, box-shadow 120ms ease",
                                boxShadow: "0 6px 18px rgba(2, 6, 23, 0.10)",
                                "&:hover": {
                                  transform: uploadBusy ? "none" : "translateY(-1px)",
                                  boxShadow: uploadBusy
                                    ? "0 6px 18px rgba(2, 6, 23, 0.10)"
                                    : "0 10px 26px rgba(2, 6, 23, 0.14)",
                                },
                                "&:active": { transform: uploadBusy ? "none" : "translateY(0px)" },
                              }}
                              disabled={!canSubmit || uploadBusy || deleteBusy}
                              onClick={() => {
                                setUploadError("");
                                setLastPickedName("");
                                if (uploadInputRef.current) uploadInputRef.current.value = "";
                              }}
                            >
                              {uploadBusy ? (
                                <Stack direction="row" spacing={1} alignItems="center">
                                  <CircularProgress size={16} color="inherit" />
                                  <span>Uploading…</span>
                                </Stack>
                              ) : (
                                submitBtnLabel
                              )}

                              <input
                                ref={uploadInputRef}
                                type="file"
                                onChange={handlePickAndSubmit}
                                style={VISUALLY_HIDDEN_INPUT}
                              />
                            </Button>
                          </Stack>
                        </Stack>

                        {!task?.allow_dropbox_submission ? (
                          <Alert severity="info">Dropbox submission is disabled for this task.</Alert>
                        ) : null}
                        {task?.allow_dropbox_submission && isLocked ? (
                          <Alert severity="warning">Submissions are locked for this task.</Alert>
                        ) : null}

                        {subLoading ? (
                          <Stack direction="row" spacing={1} alignItems="center">
                            <CircularProgress size={18} />
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                              Loading your submission…
                            </Typography>
                          </Stack>
                        ) : null}

                        {uploadError ? <Alert severity="error">{uploadError}</Alert> : null}

                        {task?.allow_dropbox_submission && canSubmit ? (
                          <Alert severity="info" sx={{ borderRadius: 2 }}>
                            One file per submission. You can resubmit multiple times — your history stays below.
                            {lastPickedName ? ` Last selected: ${lastPickedName}` : ""}
                          </Alert>
                        ) : null}

                        <Divider />

                        <Stack
                          direction={{ xs: "column", sm: "row" }}
                          spacing={1}
                          alignItems={{ xs: "flex-start", sm: "center" }}
                          justifyContent="space-between"
                        >
                          <Typography sx={{ fontWeight: 950, letterSpacing: "-0.01em" }}>My Submission</Typography>

                          <Chip
                            size="small"
                            icon={<AccessTimeIcon />}
                            label={`Latest: ${submittedDateTimeLabel}`}
                            variant="outlined"
                            sx={{
                              borderRadius: 999,
                              fontWeight: 850,
                              bgcolor: submittedAt ? "rgba(2,6,23,0.02)" : "transparent",
                            }}
                          />
                        </Stack>

                        {!files.length ? (
                          <Alert severity="info">
                            No files submitted yet.
                            {task?.allow_dropbox_submission && !isLocked ? " Use the Select file button to upload." : ""}
                          </Alert>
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
                                  <TableCell sx={{ fontWeight: 950, width: 220, textAlign: "right" }}>Action</TableCell>
                                </TableRow>
                              </TableHead>

                              <TableBody>
                                {files.map((f, idx) => {
                                  const name = safeText(f?.file_name || f?.name || `File ${idx + 1}`);

                                  const previewUrl =
                                    f?.preview_url || f?.previewUrl || f?.preview || f?.file_url || f?.url || "";

                                  const downloadUrl =
                                    f?.download_url ||
                                    f?.downloadUrl ||
                                    f?.download ||
                                    f?.file_download_url ||
                                    f?.file_url ||
                                    f?.url ||
                                    "";

                                  const dlName = name || `file-${idx + 1}`;

                                  const rowSubmittedAt =
                                    f?.submitted_at ||
                                    f?.created_at ||
                                    f?.uploaded_at ||
                                    submission?.submitted_at ||
                                    null;

                                  const attemptId = f?.submission_id || null;

                                  // ✅ portfolio rule: never show delete for latest attempt
                                  const isLatestAttempt =
                                    !!attemptId &&
                                    !!latestAttemptSubmissionId &&
                                    attemptId === latestAttemptSubmissionId;

                                  return (
                                    <TableRow key={`${name}-${idx}`} hover>
                                      <TableCell>
                                        <InsertDriveFileIcon fontSize="small" color="action" />
                                      </TableCell>

                                      <TableCell>
                                        <Typography sx={{ fontWeight: 850 }} noWrap>
                                          {name}
                                        </Typography>
                                        {attemptId ? (
                                          <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 650 }}>
                                            Attempt ID: {String(attemptId).slice(0, 8)}…
                                            {isLatestAttempt ? " • Latest" : ""}
                                          </Typography>
                                        ) : null}
                                      </TableCell>

                                      <TableCell>
                                        <Typography variant="body2" sx={{ fontWeight: 750 }}>
                                          {rowSubmittedAt ? formatDateTime(rowSubmittedAt) : "—"}
                                        </Typography>
                                      </TableCell>

                                      <TableCell align="right">
                                        <Stack direction="row" spacing={0.5} justifyContent="flex-end" alignItems="center">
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
                                                onClick={() => downloadFile(downloadUrl, dlName)}
                                                disabled={!downloadUrl}
                                              >
                                                <DownloadIcon fontSize="small" />
                                              </IconButton>
                                            </span>
                                          </Tooltip>

                                          {/* ✅ DELETE: DO NOT RENDER AT ALL for latest attempt */}
                                          {!isLatestAttempt ? (
                                            <Tooltip title={isLocked ? "Locked (cannot delete)" : "Delete this attempt"}>
                                              <span>
                                                <IconButton
                                                  size="small"
                                                  disabled={isLocked || deleteBusy || !attemptId}
                                                  onClick={() => openDeleteDialog(f)}
                                                >
                                                  <DeleteOutlineIcon fontSize="small" />
                                                </IconButton>
                                              </span>
                                            </Tooltip>
                                          ) : (
                                            <Box sx={{ width: 40 }} />
                                          )}
                                        </Stack>
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </Box>
                        )}

                        {/* ✅ LATEST FEEDBACK */}
                        <Paper
                          elevation={0}
                          sx={{
                            p: 2,
                            borderRadius: 3,
                            border: "1px solid rgba(226,232,240,0.9)",
                            backgroundColor: hasFeedback ? "rgba(59,130,246,0.06)" : "rgba(2,6,23,0.02)",
                          }}
                        >
                          <Stack spacing={1}>
                            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                              <RateReviewIcon fontSize="small" />
                              <Typography sx={{ fontWeight: 950, letterSpacing: "-0.01em" }}>
                                Teacher Feedback (Latest)
                              </Typography>

                              {fbLoading ? (
                                <Chip size="small" label="Loading…" variant="outlined" sx={{ borderRadius: 999, fontWeight: 900, ml: "auto" }} />
                              ) : scoreOutOf100 ? (
                                <Chip
                                  size="small"
                                  icon={<GradingIcon />}
                                  label={`Score: ${scoreOutOf100}`}
                                  sx={{ borderRadius: 999, fontWeight: 900, ml: "auto" }}
                                  variant="outlined"
                                />
                              ) : (
                                <Chip
                                  size="small"
                                  label={hasFeedback ? "Available" : "Not yet graded"}
                                  sx={{ borderRadius: 999, fontWeight: 900, ml: "auto" }}
                                  variant="outlined"
                                />
                              )}
                            </Stack>

                            {latestFeedback.gradedAt ? (
                              <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700 }}>
                                Graded: {formatDateTime(latestFeedback.gradedAt)}
                              </Typography>
                            ) : null}

                            {hasFeedback ? (
                              <Box
                                sx={{
                                  mt: 0.5,
                                  p: 1.5,
                                  borderRadius: 2,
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
                                  {latestFeedback.feedback}
                                </Typography>
                              </Box>
                            ) : (
                              <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                                No feedback has been posted for this task yet.
                              </Typography>
                            )}
                          </Stack>
                        </Paper>

                        <Stack direction="row" spacing={1.2} alignItems="center">
                          <Avatar src={appUser?.photo_url || appUser?.avatar_url || undefined} sx={{ width: 34, height: 34 }}>
                            {fullName?.[0] || "S"}
                          </Avatar>

                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontWeight: 950, lineHeight: 1.1 }} noWrap>
                              {fullName}
                            </Typography>
                            <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700 }} noWrap>
                              Latest: {submittedAt ? formatDateTime(submittedAt) : "—"}
                            </Typography>
                          </Box>

                          <Box sx={{ ml: "auto" }}>
                            <Tooltip title="Annotations will appear here when enabled">
                              <span>
                                <IconButton size="small" disabled>
                                  <DescriptionIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                          </Box>
                        </Stack>
                      </Stack>
                    </Paper>
                  </>
                )}
              </Stack>
            </Paper>
          </Box>
        </Box>
      </Box>

      {/* ✅ Delete Attempt Confirm Dialog */}
      <Dialog open={deleteDialogOpen} onClose={closeDeleteDialog} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 950, letterSpacing: "-0.01em" }}>Delete attempt?</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1}>
            <Alert severity="warning" sx={{ borderRadius: 2 }}>
              This will permanently remove this attempt from your submission history.
            </Alert>

            <Typography sx={{ fontWeight: 850 }}>{safeText(deleteTarget?.file_name || "")}</Typography>

            <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
              Submitted: {deleteTarget?.submitted_at ? formatDateTime(deleteTarget.submitted_at) : "—"}
            </Typography>

            {isLocked ? (
              <Alert severity="info" sx={{ borderRadius: 2 }}>
                This task is locked, so attempts cannot be deleted.
              </Alert>
            ) : null}

            {latestAttemptSubmissionId && deleteTarget?.submission_id === latestAttemptSubmissionId ? (
              <Alert severity="info" sx={{ borderRadius: 2 }}>
                Your latest submission attempt cannot be deleted (portfolio requirement).
              </Alert>
            ) : null}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button
            onClick={closeDeleteDialog}
            variant="outlined"
            sx={{ borderRadius: 999, textTransform: "none", fontWeight: 850 }}
            disabled={deleteBusy}
          >
            Cancel
          </Button>
          <Button
            onClick={confirmDeleteAttempt}
            variant="contained"
            color="error"
            startIcon={deleteBusy ? <CircularProgress size={16} color="inherit" /> : <DeleteOutlineIcon />}
            sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
            disabled={
              deleteBusy ||
              isLocked ||
              (latestAttemptSubmissionId && deleteTarget?.submission_id === latestAttemptSubmissionId)
            }
          >
            {deleteBusy ? "Deleting…" : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ✅ Toast */}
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
          borderTop: (theme) => `1px solid ${theme.palette.divider}`,
          backgroundColor: "background.paper",
        }}
      >
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </Box>
  );
}
