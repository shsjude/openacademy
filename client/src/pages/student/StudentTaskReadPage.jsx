//C:\Users\otunb\openacademy\client\src\pages\student\StudentTaskReadPage.jsx
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import FolderIcon from "@mui/icons-material/Folder";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import DownloadIcon from "@mui/icons-material/Download";
import DescriptionIcon from "@mui/icons-material/Description";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import RefreshIcon from "@mui/icons-material/Refresh";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";

import StudentTopBar from "../../components/StudentTopBar";
import StudentSidebar from "../../components/StudentSidebar";
import RichTextEditorLite from "../../components/RichTextEditorLite";

const BRAND_NAME = "SkoolHarbor";
const API_BASE =
  (typeof process !== "undefined" &&
    process.env &&
    (process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL)) ||
  "http://localhost:3001";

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

/**
 * Decide label:
 * - If submitted: EARLY / LATE / ON TIME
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
  if (s === "EARLY")
    return { bgcolor: "#22c55e", color: "white", fontWeight: 900 };
  if (s === "LATE")
    return { bgcolor: "#ef4444", color: "white", fontWeight: 900 };
  if (s === "ON TIME" || s === "ON_TIME")
    return { bgcolor: "#3b82f6", color: "white", fontWeight: 900 };
  if (s === "SUBMITTED")
    return { bgcolor: "#6366f1", color: "white", fontWeight: 900 };
  return { bgcolor: "#64748b", color: "white", fontWeight: 900 }; // WAITING
}

/* =========================
   ✅ Standards + Strands grouping
   (Unit plan style: title + description line + bullet strands)
   ========================= */
function groupStandards(standardsRows = []) {
  const map = new Map();

  for (const r of Array.isArray(standardsRows) ? standardsRows : []) {
    const standardCode =
      safeText(
        r?.standard_code ||
          r?.standard_code_out ||
          r?.standard_code_resolved ||
          ""
      )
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
   - GET  /student/classes
   - GET  /student/tasks/:taskId
   - GET  /student/tasks/:taskId/submission (optional)
   - POST /student/tasks/:taskId/submission (multipart upload)
   - GET  /student/units/:unitId ✅ standards display
   ========================= */

async function fetchStudentClasses({ authHeaders }) {
  if (!authHeaders) return [];
  const res = await fetch(`${API_BASE}/student/classes`, {
    headers: authHeaders,
    cache: "no-store",
  });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.error || "Failed to load classes");
  return Array.isArray(data?.items)
    ? data.items
    : Array.isArray(data?.classes)
    ? data.classes
    : [];
}

async function fetchStudentTask({ authHeaders, taskId }) {
  if (!authHeaders || !taskId) return null;
  const res = await fetch(
    `${API_BASE}/student/tasks/${encodeURIComponent(taskId)}`,
    { headers: authHeaders, cache: "no-store" }
  );
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.error || "Failed to load task");
  return data;
}

async function fetchStudentSubmission({ authHeaders, taskId }) {
  if (!authHeaders || !taskId) return null;

  try {
    const res = await fetch(
      `${API_BASE}/student/tasks/${encodeURIComponent(taskId)}/submission`,
      { headers: authHeaders, cache: "no-store" }
    );
    const data = await readJsonSafe(res);
    if (!res.ok) return null;
    return data;
  } catch {
    return null;
  }
}

async function uploadStudentSubmission({ authHeaders, taskId, files }) {
  if (!authHeaders || !taskId) throw new Error("Missing auth/taskId");
  if (!files || files.length === 0) throw new Error("No files selected");

  const formData = new FormData();
  for (const f of files) formData.append("files", f);
  if (files[0]) formData.append("file", files[0]);

  const res = await fetch(
    `${API_BASE}/student/tasks/${encodeURIComponent(taskId)}/submission`,
    {
      method: "POST",
      headers: authHeaders, // DO NOT set Content-Type
      body: formData,
    }
  );

  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.error || "Failed to upload submission");
  return data;
}

async function fetchUnitForStandardsDisplay({ authHeaders, unitId }) {
  if (!authHeaders || !unitId) return [];

  const url = `${API_BASE}/student/units/${encodeURIComponent(unitId)}`;
  // eslint-disable-next-line no-console
  console.log("[StudentTaskReadPage] fetch unit standards", { url, unitId });

  try {
    const res = await fetch(url, {
      headers: authHeaders,
      cache: "no-store",
    });

    const data = await readJsonSafe(res);

    // eslint-disable-next-line no-console
    console.log("[StudentTaskReadPage] unit standards response", {
      ok: res.ok,
      status: res.status,
      hasUnit: !!data?.unit,
      standardsCount: Array.isArray(data?.standards) ? data.standards.length : 0,
      error: data?.error || null,
      debug: data?.debug || null,
    });

    if (!res.ok) return [];
    return Array.isArray(data?.standards) ? data.standards : [];
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn(
      "[StudentTaskReadPage] unit standards fetch failed",
      e?.message || e
    );
    return [];
  }
}

function safeReadAppUser() {
  try {
    const stored = localStorage.getItem("app_user");
    if (!stored) return null;
    const parsed = JSON.parse(stored);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn("[StudentTaskReadPage] app_user JSON parse failed", e);
    return null;
  }
}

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
  const authHeaders = useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : null),
    [token]
  );

  const navState = location?.state || {};
  const [classes, setClasses] = useState(
    Array.isArray(navState?.classes) ? navState.classes : []
  );
  const [classesLoading, setClassesLoading] = useState(
    !!navState?.classesLoading
  );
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
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [pickedFiles, setPickedFiles] = useState([]);
  const uploadInputRef = useRef(null);

  const [attachedStandardsRows, setAttachedStandardsRows] = useState([]);
  const [attachedStdLoading, setAttachedStdLoading] = useState(false);

  const grouped = useMemo(
    () => groupStandards(attachedStandardsRows),
    [attachedStandardsRows]
  );

  const from = (location.state && location.state.from) || null;

  const handleLogout = async () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl";
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain =
      "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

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
          // eslint-disable-next-line no-console
          console.warn("Failed to clear OIDC storage", e);
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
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
      // eslint-disable-next-line no-console
      console.error("Avatar upload failed:", err);
      alert(err.message || "Failed to upload avatar");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  };

  const loadClasses = useCallback(async () => {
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
  }, [authHeaders]);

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

      const data = await fetchStudentTask({ authHeaders, taskId });
      setTask(data);

      if (data?.section_id) setSelectedClassId(data.section_id);

      setAttachedStdLoading(true);
      const rows = await fetchUnitForStandardsDisplay({
        authHeaders,
        unitId: data?.unit_id,
      });
      setAttachedStandardsRows(Array.isArray(rows) ? rows : []);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("[StudentTaskReadPage] load error", e);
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
      setSubmission(sub);
    } finally {
      setSubLoading(false);
    }
  }, [authHeaders, taskId]);

  useEffect(() => {
    if (!authHeaders) return;
    if (!task) return;
    loadSubmission();
  }, [authHeaders, task, loadSubmission]);

  const dueAt = task?.due_at || null;
  const submittedAt = submission?.submitted_at || null;
  const status = computeSubmissionStatus({ submittedAt, dueAt });
  const files = Array.isArray(submission?.files) ? submission.files : [];
  const isLocked = !!submission?.is_locked || !!submission?.locked;
  const canSubmit = !!task?.allow_dropbox_submission && !isLocked;

  const goBack = () => {
    if (from) navigate(from);
    else navigate("/student/dashboard");
  };

  const openPickFiles = () => {
    if (uploadInputRef.current && !uploadBusy) uploadInputRef.current.click();
  };

  const onPickedFiles = (e) => {
    const list = Array.from(e.target.files || []);
    setPickedFiles(list);
    setUploadError("");
  };

  const doUpload = async () => {
    if (!canSubmit) return;
    if (!pickedFiles.length) {
      setUploadError("Select at least one file to upload.");
      return;
    }

    const tooBig = pickedFiles.find((f) => f.size > 25 * 1024 * 1024);
    if (tooBig) {
      setUploadError(
        "One of the files is larger than 25MB. Please upload smaller files."
      );
      return;
    }

    try {
      setUploadBusy(true);
      setUploadError("");

      const data = await uploadStudentSubmission({
        authHeaders,
        taskId,
        files: pickedFiles,
      });

      setSubmission(data);
      setPickedFiles([]);
      if (uploadInputRef.current) uploadInputRef.current.value = "";
    } catch (e) {
      setUploadError(e?.message || "Failed to upload submission.");
    } finally {
      setUploadBusy(false);
    }
  };

  const handleDownloadAll = () => {
    if (!files.length) return;
    const zipUrl = submission?.zip_url || "";
    if (zipUrl) {
      window.open(zipUrl, "_blank", "noopener,noreferrer");
      return;
    }
    files.forEach((f) => {
      const url = f?.file_url || f?.url || "";
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    });
  };

  const pageTitle = "Task";
  const activeView = "classes";

  const taskTitle =
    safeText(task?.title || "") || (loading ? "Loading…" : "Task");
  const taskType = safeText(task?.type || "").toUpperCase();
  const unitTitle =
    safeText(task?.unit_title || "").trim() ||
    (task?.unit_id ? `Unit: ${task.unit_id}` : "");

  const dueDateLabel = dueAt ? String(dueAt).slice(0, 10) : "—";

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

        <Box
          sx={{
            flexGrow: 1,
            px: { xs: 2.5, md: 4 },
            pt: { xs: 2, md: 3 },
            pb: 4,
          }}
        >
          <Box sx={{ maxWidth: 1100, mx: "auto" }}>
            <Stack
              direction="row"
              spacing={1.25}
              alignItems="center"
              sx={{ mb: 2 }}
            >
              <Button
                startIcon={<ArrowBackIcon />}
                onClick={goBack}
                variant="outlined"
                sx={{ borderRadius: 999 }}
                disabled={uploadBusy}
              >
                Back
              </Button>

              <Chip
                icon={<DescriptionIcon />}
                label={pageTitle}
                variant="outlined"
                sx={{ borderRadius: 999, fontWeight: 700 }}
              />

              {taskType ? (
                <Chip
                  label={taskType}
                  sx={{
                    borderRadius: 999,
                    fontWeight: 900,
                    ml: "auto",
                    bgcolor:
                      taskType === "SUMMATIVE"
                        ? "rgba(124,58,237,0.12)"
                        : "rgba(37,99,235,0.12)",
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
                }}
                sx={{ textTransform: "none" }}
                disabled={loading || subLoading || uploadBusy}
              >
                Refresh
              </Button>
            </Stack>

            <Paper
              elevation={3}
              sx={{
                p: { xs: 2, md: 2.5 },
                borderRadius: 3,
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226,232,240,0.9)",
              }}
            >
              <Stack spacing={2.25}>
                {!authHeaders && (
                  <Alert severity="warning">Waiting for authentication…</Alert>
                )}

                {loading && (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={18} />
                    <Typography variant="body2">Loading task…</Typography>
                  </Stack>
                )}

                {!loading && error && <Alert severity="error">{error}</Alert>}

                {!loading && !error && !task && (
                  <Alert severity="warning">
                    Task not found (or you do not have access).
                  </Alert>
                )}

                {!loading && task && (
                  <>
                    <Box>
                      <Typography variant="h6" sx={{ fontWeight: 900, mb: 0.5 }}>
                        {taskTitle}
                      </Typography>

                      <Stack
                        direction={{ xs: "column", md: "row" }}
                        spacing={1.25}
                        alignItems={{ xs: "flex-start", md: "center" }}
                        justifyContent="space-between"
                      >
                        <Typography
                          variant="body2"
                          sx={{ color: "text.secondary" }}
                        >
                          {unitTitle}
                        </Typography>

                        <Stack direction="row" spacing={1} alignItems="center">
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
                            <Chip
                              label="Dropbox disabled"
                              sx={{ borderRadius: 999, fontWeight: 800 }}
                              variant="outlined"
                            />
                          )}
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
                            value={
                              task?.weight === null || task?.weight === undefined
                                ? "—"
                                : String(task.weight)
                            }
                            disabled
                          />
                        </Stack>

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
                            <Typography sx={{ fontWeight: 900 }}>Standards & Strands</Typography>

                            {attachedStdLoading ? (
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

                          <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.25 }}>
                            These come from the Unit this task belongs to.
                          </Typography>

                          {!attachedStdLoading && grouped.length === 0 ? (
                            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                              No standards/strands found.
                            </Typography>
                          ) : null}

                          {!attachedStdLoading && grouped.length > 0 ? (
                            <Stack spacing={1.75}>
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
                                      p: 1.5,
                                      borderRadius: 2,
                                      border: "1px solid rgba(226,232,240,0.9)",
                                      backgroundColor: "#fff",
                                    }}
                                  >
                                    <Typography sx={{ fontWeight: 900, mb: 0.35 }}>
                                      {heading}
                                    </Typography>

                                    {stdDesc ? (
                                      <Typography
                                        variant="body2"
                                        sx={{ color: "text.secondary", mb: 1.0 }}
                                      >
                                        {stdDesc}
                                      </Typography>
                                    ) : null}

                                    {Array.isArray(g.strands) && g.strands.length > 0 ? (
                                      <Box
                                        component="ul"
                                        sx={{
                                          m: 0,
                                          pl: 2.25,
                                          "& li": { mb: 0.5 },
                                        }}
                                      >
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
                                                sx={{ display: "inline", fontWeight: 600 }}
                                              >
                                                {line}
                                              </Typography>
                                              {s.strand_description ? (
                                                <Typography
                                                  variant="body2"
                                                  sx={{
                                                    display: "block",
                                                    color: "text.secondary",
                                                    mt: 0.2,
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
                                      <Typography variant="body2" sx={{ color: "text.secondary" }}>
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
                          <Typography sx={{ fontWeight: 900, mb: 0.75 }}>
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
                          <Stack direction="row" spacing={1.1} alignItems="center">
                            <FolderIcon />
                            <Typography sx={{ fontWeight: 900, fontSize: 18 }}>
                              Dropbox
                            </Typography>

                            <Chip
                              size="small"
                              label={status}
                              sx={{ borderRadius: 999, ...statusChipSx(status) }}
                            />

                            {isLocked ? (
                              <Chip
                                size="small"
                                label="Locked"
                                variant="outlined"
                                sx={{ borderRadius: 999, fontWeight: 900 }}
                              />
                            ) : null}
                          </Stack>

                          <Stack
                            direction={{ xs: "column", sm: "row" }}
                            spacing={1}
                            alignItems="center"
                          >
                            <Button
                              variant="outlined"
                              startIcon={<DownloadIcon />}
                              sx={{ borderRadius: 999, textTransform: "none" }}
                              disabled={!files.length}
                              onClick={handleDownloadAll}
                            >
                              Download my files
                            </Button>

                            <Button
                              variant="contained"
                              startIcon={
                                uploadBusy ? (
                                  <CircularProgress size={16} />
                                ) : (
                                  <CloudUploadIcon />
                                )
                              }
                              sx={{ borderRadius: 999, textTransform: "none" }}
                              disabled={!canSubmit || uploadBusy}
                              onClick={openPickFiles}
                            >
                              {uploadBusy ? "Uploading…" : files.length ? "Resubmit" : "Submit"}
                            </Button>

                            <input
                              ref={uploadInputRef}
                              type="file"
                              multiple
                              style={{ display: "none" }}
                              onChange={onPickedFiles}
                            />
                          </Stack>
                        </Stack>

                        {!task?.allow_dropbox_submission ? (
                          <Alert severity="info">
                            Dropbox submission is disabled for this task.
                          </Alert>
                        ) : null}

                        {task?.allow_dropbox_submission && isLocked ? (
                          <Alert severity="warning">
                            Submissions are locked for this task.
                          </Alert>
                        ) : null}

                        {subLoading ? (
                          <Stack direction="row" spacing={1} alignItems="center">
                            <CircularProgress size={18} />
                            <Typography variant="body2">
                              Loading your submission…
                            </Typography>
                          </Stack>
                        ) : null}

                        {uploadError ? <Alert severity="error">{uploadError}</Alert> : null}

                        {task?.allow_dropbox_submission && canSubmit ? (
                          <Paper
                            elevation={0}
                            sx={{
                              p: 1.5,
                              borderRadius: 2,
                              border: "1px solid rgba(226,232,240,0.9)",
                              backgroundColor: "rgba(248,250,252,0.9)",
                            }}
                          >
                            <Stack spacing={1}>
                              <Typography sx={{ fontWeight: 900 }}>Upload</Typography>

                              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                Select files, then click <strong>Upload now</strong>.
                              </Typography>

                              {pickedFiles.length > 0 ? (
                                <Stack spacing={0.5}>
                                  {pickedFiles.map((f) => (
                                    <Stack
                                      key={f.name + String(f.size)}
                                      direction="row"
                                      spacing={1}
                                      alignItems="center"
                                    >
                                      <InsertDriveFileIcon fontSize="small" color="action" />
                                      <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                                        {f.name}
                                      </Typography>
                                      <Typography
                                        variant="caption"
                                        sx={{ color: "text.secondary", ml: "auto" }}
                                      >
                                        {(f.size / (1024 * 1024)).toFixed(2)} MB
                                      </Typography>
                                    </Stack>
                                  ))}
                                </Stack>
                              ) : (
                                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                  No files selected yet.
                                </Typography>
                              )}

                              <Stack direction="row" spacing={1} alignItems="center">
                                <Button
                                  variant="contained"
                                  startIcon={
                                    uploadBusy ? (
                                      <CircularProgress size={16} />
                                    ) : (
                                      <CloudUploadIcon />
                                    )
                                  }
                                  sx={{ borderRadius: 999, textTransform: "none" }}
                                  disabled={uploadBusy || pickedFiles.length === 0}
                                  onClick={doUpload}
                                >
                                  {uploadBusy ? "Uploading…" : "Upload now"}
                                </Button>

                                <Button
                                  variant="text"
                                  sx={{ textTransform: "none" }}
                                  disabled={uploadBusy}
                                  onClick={() => {
                                    setPickedFiles([]);
                                    if (uploadInputRef.current) uploadInputRef.current.value = "";
                                    setUploadError("");
                                  }}
                                >
                                  Clear
                                </Button>
                              </Stack>
                            </Stack>
                          </Paper>
                        ) : null}

                        <Divider />

                        <Typography sx={{ fontWeight: 900 }}>My Submission</Typography>

                        {!files.length ? (
                          <Alert severity="info">
                            No files submitted yet.
                            {task?.allow_dropbox_submission && !isLocked
                              ? " Use the Submit button to upload."
                              : ""}
                          </Alert>
                        ) : (
                          <Box
                            sx={{
                              border: "1px solid rgba(226,232,240,0.9)",
                              borderRadius: 3,
                              overflow: "hidden",
                            }}
                          >
                            <Table size="small">
                              <TableHead>
                                <TableRow sx={{ backgroundColor: "rgba(248,250,252,0.9)" }}>
                                  <TableCell sx={{ fontWeight: 900, width: 60 }} />
                                  <TableCell sx={{ fontWeight: 900 }}>File</TableCell>
                                  <TableCell
                                    sx={{
                                      fontWeight: 900,
                                      width: 140,
                                      textAlign: "right",
                                    }}
                                  >
                                    Action
                                  </TableCell>
                                </TableRow>
                              </TableHead>

                              <TableBody>
                                {files.map((f, idx) => {
                                  const name = safeText(
                                    f?.file_name || f?.name || `File ${idx + 1}`
                                  );
                                  const url = f?.file_url || f?.url || "";
                                  return (
                                    <TableRow key={`${name}-${idx}`} hover>
                                      <TableCell>
                                        <InsertDriveFileIcon fontSize="small" color="action" />
                                      </TableCell>

                                      <TableCell>
                                        <Typography sx={{ fontWeight: 800 }} noWrap>
                                          {name}
                                        </Typography>
                                      </TableCell>

                                      <TableCell align="right">
                                        {url ? (
                                          <Button
                                            variant="text"
                                            onClick={() =>
                                              window.open(url, "_blank", "noopener,noreferrer")
                                            }
                                            sx={{ textTransform: "none" }}
                                          >
                                            Open
                                          </Button>
                                        ) : (
                                          <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                            —
                                          </Typography>
                                        )}
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </Box>
                        )}

                        <Stack direction="row" spacing={1.2} alignItems="center">
                          <Avatar
                            src={appUser?.photo_url || appUser?.avatar_url || undefined}
                            sx={{ width: 34, height: 34 }}
                          >
                            {fullName?.[0] || "S"}
                          </Avatar>

                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontWeight: 900, lineHeight: 1.1 }} noWrap>
                              {fullName}
                            </Typography>
                            <Typography variant="caption" sx={{ color: "text.secondary" }} noWrap>
                              Submitted: {submittedAt ? isoToDateValue(submittedAt) : "—"}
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
