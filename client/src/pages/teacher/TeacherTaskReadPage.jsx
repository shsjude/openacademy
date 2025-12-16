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

import TeacherTopBar from "../../components/TeacherTopBar";
import TeacherSidebar from "../../components/TeacherSidebar";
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
  if (s === "EARLY") return { bgcolor: "#22c55e", color: "white", fontWeight: 900 };
  if (s === "LATE") return { bgcolor: "#ef4444", color: "white", fontWeight: 900 };
  if (s === "ON TIME" || s === "ON_TIME")
    return { bgcolor: "#3b82f6", color: "white", fontWeight: 900 };
  if (s === "SUBMITTED") return { bgcolor: "#6366f1", color: "white", fontWeight: 900 };
  return { bgcolor: "#64748b", color: "white", fontWeight: 900 }; // WAITING
}

/**
 * OPTIONAL (future):
 * GET /teacher/tasks/:taskId/submissions
 */
async function fetchTaskSubmissions({ authHeaders, taskId }) {
  if (!authHeaders || !taskId) return [];
  try {
    const res = await fetch(
      `${API_BASE}/teacher/tasks/${encodeURIComponent(taskId)}/submissions`,
      {
        headers: authHeaders,
        cache: "no-store",
      }
    );
    const data = await readJsonSafe(res);
    if (!res.ok) return [];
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
  const authHeaders = useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : null),
    [token]
  );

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

  // ✅ Standards/Strands
  const [attachedStandardsRows, setAttachedStandardsRows] = useState([]);
  const [attachedStdLoading, setAttachedStdLoading] = useState(false);
  const [attachedStdError, setAttachedStdError] = useState("");

  const grouped = useMemo(() => groupStandards(attachedStandardsRows), [attachedStandardsRows]);

  const from = (location.state && location.state.from) || null;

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

      // ✅ keep form hydrated in read mode (and initial load)
      // If user is currently editing, DO NOT overwrite their changes.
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

    // 2) submissions (optional future endpoint)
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

  const submittedCount = useMemo(() => {
    let c = 0;
    for (const st of rosterStudents) {
      const sub = subByStudent.get(st?.student_id);
      if (sub && (sub?.submitted_at || (Array.isArray(sub?.files) && sub.files.length > 0))) c += 1;
    }
    return c;
  }, [rosterStudents, subByStudent]);

  // ---------------- actions ----------------
  const goBack = () => {
    if (from) navigate(from);
    else navigate("/teacher/units");
  };

  // ✅ FIX: hydrate FIRST, then enable editing (no setTimeout hack)
  const handleStartEdit = () => {
    if (!task) return;

    // ensure form is fully hydrated BEFORE editor becomes editable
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
        {
          method: "DELETE",
          headers: authHeaders,
        }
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

  const pageTitle = "Task";
  const activeView = "units";

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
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
          <Box sx={{ maxWidth: 1100, mx: "auto" }}>
            <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 2 }}>
              <Button
                startIcon={<ArrowBackIcon />}
                onClick={goBack}
                variant="outlined"
                sx={{ borderRadius: 999 }}
                disabled={saving || deleting}
              >
                Back
              </Button>

              <Chip
                icon={<DescriptionIcon />}
                label={pageTitle}
                variant="outlined"
                sx={{ borderRadius: 999, fontWeight: 700 }}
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
                        ? "rgba(124,58,237,0.12)"
                        : "rgba(37,99,235,0.12)",
                    color: String(task.type).toUpperCase() === "SUMMATIVE" ? "#7c3aed" : "#2563eb",
                    border: "1px solid rgba(226,232,240,0.9)",
                  }}
                  variant="outlined"
                />
              )}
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
                <Box>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="h6" sx={{ fontWeight: 900, mb: 0.5 }} noWrap>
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
                          sx={{ borderRadius: 999, textTransform: "none" }}
                          onClick={handleStartEdit}
                          disabled={loading || !task}
                        >
                          Edit
                        </Button>
                      ) : (
                        <Button
                          variant="contained"
                          startIcon={saving ? <CircularProgress size={16} /> : <SaveIcon />}
                          sx={{ borderRadius: 999, textTransform: "none" }}
                          onClick={handleSave}
                          disabled={saving}
                        >
                          {saving ? "Saving…" : "Save"}
                        </Button>
                      )}

                      <Button
                        variant="outlined"
                        color="error"
                        startIcon={<DeleteOutlineIcon />}
                        sx={{ borderRadius: 999, textTransform: "none" }}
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
                        backgroundColor: "rgba(248,250,252,0.8)",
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
                            <Typography sx={{ fontWeight: 900 }}>Standards & Strands</Typography>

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
                                      sx={{ borderRadius: 999, fontWeight: 800 }}
                                    />
                                    <Typography sx={{ fontWeight: 800 }}>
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
                                          label={`${s.strand_code}${
                                            s.strand_title ? ` — ${s.strand_title}` : ""
                                          }`}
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

                        {/* ✅ Rich Description (edit OR read-only render) */}
                        <Box>
                          <Typography sx={{ fontWeight: 900, mb: 0.75 }}>Description</Typography>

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

                        <Stack
                          direction="row"
                          spacing={1}
                          justifyContent="space-between"
                          alignItems="center"
                        >
                          <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            {editing
                              ? "You can edit the task fields. Standards/Strands are read-only."
                              : "Read-only view."}
                          </Typography>

                          {editing ? (
                            <Button
                              variant="text"
                              onClick={handleCancelEdit}
                              sx={{ textTransform: "none" }}
                              disabled={saving}
                            >
                              Cancel
                            </Button>
                          ) : (
                            <Button variant="text" onClick={loadTask} sx={{ textTransform: "none" }}>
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
                            <Typography sx={{ fontWeight: 900, fontSize: 18 }}>Dropbox</Typography>

                            <Chip
                              size="small"
                              label={`${submittedCount}/${rosterStudents.length} Students`}
                              sx={{
                                borderRadius: 999,
                                fontWeight: 900,
                                bgcolor: "rgba(34,197,94,0.12)",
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
                              sx={{ borderRadius: 999, textTransform: "none" }}
                              onClick={handlePrepareZip}
                            >
                              Prepare all files as ZIP
                            </Button>

                            <Button
                              variant="outlined"
                              startIcon={<LockIcon />}
                              sx={{ borderRadius: 999, textTransform: "none" }}
                              onClick={handleLockAll}
                            >
                              Lock All Submissions
                            </Button>

                            <Button
                              variant="outlined"
                              startIcon={<AccessTimeIcon />}
                              sx={{ borderRadius: 999, textTransform: "none" }}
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
                                <TableRow sx={{ backgroundColor: "rgba(248,250,252,0.9)" }}>
                                  <TableCell sx={{ fontWeight: 900, width: 120 }}>Status</TableCell>
                                  <TableCell sx={{ fontWeight: 900, width: 260 }}>Student</TableCell>
                                  <TableCell sx={{ fontWeight: 900 }}>File(s)</TableCell>
                                  <TableCell sx={{ fontWeight: 900, width: 120, textAlign: "center" }}>
                                    Annotation
                                  </TableCell>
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
                                  const files = Array.isArray(sub?.files) ? sub.files : [];
                                  const submittedAt = sub?.submitted_at || null;

                                  const status = computeSubmissionStatus({
                                    submittedAt,
                                    dueAt: task?.due_at || (dueDate ? `${dueDate}T00:00:00.000Z` : null),
                                  });

                                  const annotationCount = Number(sub?.annotation_count || 0);

                                  return (
                                    <TableRow key={studentId || displayName} hover>
                                      <TableCell>
                                        <Chip
                                          size="small"
                                          label={status}
                                          sx={{ borderRadius: 999, ...statusChipSx(status) }}
                                        />
                                      </TableCell>

                                      <TableCell>
                                        <Stack direction="row" spacing={1.2} alignItems="center">
                                          <Avatar
                                            src={avatar || undefined}
                                            alt={displayName}
                                            sx={{ width: 34, height: 34 }}
                                          >
                                            {displayName?.[0] || "S"}
                                          </Avatar>

                                          <Box sx={{ minWidth: 0 }}>
                                            <Typography sx={{ fontWeight: 900, lineHeight: 1.1 }} noWrap>
                                              {displayName}
                                            </Typography>
                                            <Typography variant="caption" sx={{ color: "text.secondary" }} noWrap>
                                              {studentId ? `ID: ${studentId}` : ""}
                                            </Typography>
                                          </Box>

                                          <Box sx={{ ml: "auto" }}>
                                            <Tooltip title="Lock student submission (UI placeholder)">
                                              <span>
                                                <IconButton size="small" disabled>
                                                  <LockIcon fontSize="small" />
                                                </IconButton>
                                              </span>
                                            </Tooltip>
                                          </Box>
                                        </Stack>
                                      </TableCell>

                                      <TableCell>
                                        {files.length === 0 ? (
                                          <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                            No Submissions
                                          </Typography>
                                        ) : (
                                          <Stack spacing={0.75}>
                                            {files.map((f, idx) => {
                                              const name = safeText(f?.file_name || f?.name || `File ${idx + 1}`);
                                              const url = f?.file_url || f?.url || "";
                                              return (
                                                <Stack
                                                  key={`${studentId}-${idx}`}
                                                  direction="row"
                                                  spacing={1}
                                                  alignItems="center"
                                                >
                                                  <InsertDriveFileIcon fontSize="small" color="action" />
                                                  {url ? (
                                                    <Button
                                                      variant="text"
                                                      onClick={() =>
                                                        window.open(url, "_blank", "noopener,noreferrer")
                                                      }
                                                      sx={{
                                                        textTransform: "none",
                                                        justifyContent: "flex-start",
                                                        px: 0.5,
                                                      }}
                                                    >
                                                      {name}
                                                    </Button>
                                                  ) : (
                                                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                                      {name}
                                                    </Typography>
                                                  )}

                                                  <Box sx={{ ml: "auto" }}>
                                                    <Tooltip title="Open / annotate (UI placeholder)">
                                                      <span>
                                                        <IconButton size="small" disabled>
                                                          <DescriptionIcon fontSize="small" />
                                                        </IconButton>
                                                      </span>
                                                    </Tooltip>
                                                  </Box>
                                                </Stack>
                                              );
                                            })}
                                          </Stack>
                                        )}
                                      </TableCell>

                                      <TableCell align="center">
                                        <Box
                                          sx={{
                                            width: 34,
                                            height: 34,
                                            borderRadius: "50%",
                                            display: "inline-flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            border: "2px solid rgba(226,232,240,0.9)",
                                            color: "rgba(100,116,139,0.9)",
                                            fontWeight: 900,
                                          }}
                                        >
                                          {annotationCount || 0}
                                        </Box>
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </Box>
                        )}

                        {!subLoading && task?.allow_dropbox_submission && submissions.length === 0 && (
                          <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            Note: “files submitted” will show once you add a submissions endpoint.
                          </Typography>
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

      <Dialog open={confirmOpen} onClose={() => (deleting ? null : setConfirmOpen(false))}>
        <DialogTitle>Delete task?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            This will permanently delete <strong>{task?.title || "this task"}</strong>.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setConfirmOpen(false)}
            disabled={deleting}
            sx={{ textTransform: "none" }}
          >
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            startIcon={deleting ? <CircularProgress size={16} /> : <DeleteOutlineIcon />}
            onClick={handleDelete}
            disabled={deleting}
            sx={{ textTransform: "none" }}
          >
            {deleting ? "Deleting…" : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
