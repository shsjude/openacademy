import { clearDemoSession } from "../../utils/demo";
// client/src/pages/schooladmin/SchoolAdminTaskCreatePage.jsx
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useTheme } from "@mui/material/styles";

import {
  Box,
  Paper,
  Stack,
  Typography,
  Toolbar,
  Drawer,
  useMediaQuery,
  Button,
  Chip,
  Divider,
  TextField,
  MenuItem,
  CircularProgress,
  Alert,
  Checkbox,
  FormControlLabel,
  FormHelperText,
  Avatar,
  IconButton,
  Tooltip,
  InputAdornment,
  TablePagination,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AddTaskIcon from "@mui/icons-material/AddTask";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import EditIcon from "@mui/icons-material/Edit";
import SaveIcon from "@mui/icons-material/Save";
import DeleteIcon from "@mui/icons-material/Delete";
import RefreshIcon from "@mui/icons-material/Refresh";
import SearchIcon from "@mui/icons-material/Search";
import FilterAltIcon from "@mui/icons-material/FilterAlt";
import VisibilityIcon from "@mui/icons-material/Visibility";
import DownloadIcon from "@mui/icons-material/Download";
import ListAltIcon from "@mui/icons-material/ListAlt";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import PictureAsPdfRoundedIcon from "@mui/icons-material/PictureAsPdfRounded";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import SchoolIcon from "@mui/icons-material/School";

import SchoolAdminTopBar from "../../components/SchoolAdminTopBar";
import SchoolAdminSidebar from "../../components/SchoolAdminSidebar";
import RichTextEditorLite from "../../components/RichTextEditorLite";

const API_BASE = process.env.REACT_APP_API_URL || "";

/* =========================================================
   Small utilities
   ========================================================= */

function fromLocalDatetimeInputValue(v) {
  if (!v) return null;
  return v;
}

function safeText(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return String(v);
}

function parsePositiveNumber(value, fallback = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return n;
}
function isPositiveNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0;
}

function clampScore0to100(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, n));
}

function safeJsonParse(str) {
  try {
    return JSON.parse(str);
  } catch {
    return null;
  }
}

async function readBodySafe(res) {
  const text = await res.text();
  if (!text) return { text: "", json: null, isHtml: false };
  const trimmed = text.trim();
  const isHtml =
    trimmed.startsWith("<!DOCTYPE") ||
    trimmed.startsWith("<html") ||
    trimmed.startsWith("<head") ||
    trimmed.startsWith("<body") ||
    trimmed.startsWith("<div") ||
    trimmed.startsWith("<");
  const json = isHtml ? null : safeJsonParse(text);
  return { text, json, isHtml };
}

async function apiJson(token, path, { method = "GET", body, headers } = {}) {
  const endpoint = `${API_BASE}${path}`;
  const res = await fetch(endpoint, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(headers || {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const { json, text, isHtml } = await readBodySafe(res);
  if (!res.ok) {
    const msg =
      (json && (json.error || json.message)) ||
      (isHtml ? `Server returned HTML (${res.status})` : `Request failed (${res.status})`);
    const err = new Error(msg);
    err.status = res.status;
    err.payload = json || text;
    throw err;
  }
  return json;
}

async function tryApiJson(token, attempts) {
  let lastErr = null;
  for (const a of attempts) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await apiJson(token, a.path, a.opts || {});
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("Request failed");
}

/* =========================================================
   Standards grouping (Teacher-like: full title + strands)
   ========================================================= */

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

/* =========================================================
   Submissions helpers (file open must work even w/out auth header)
   ========================================================= */

function normalizeUrl(u) {
  const s = String(u || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("/")) return `${API_BASE}${s}`;
  return `${API_BASE}/${s}`;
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
  if (s === "EARLY") return { bgcolor: "#22c55e", color: "white", fontWeight: 800 };
  if (s === "LATE") return { bgcolor: "#ef4444", color: "white", fontWeight: 800 };
  if (s === "ON TIME" || s === "ON_TIME") return { bgcolor: "#3b82f6", color: "white", fontWeight: 800 };
  if (s === "SUBMITTED") return { bgcolor: "#6366f1", color: "white", fontWeight: 800 };
  return { bgcolor: "#64748b", color: "white", fontWeight: 800 };
}

function isPdfLike({ contentType, name }) {
  const ct = String(contentType || "").toLowerCase();
  const n = String(name || "").toLowerCase();
  return ct.includes("pdf") || n.endsWith(".pdf");
}

function getStudentDisplayName(s) {
  const full = safeText(s?.full_name || "").trim();
  if (full) return full;
  const first = safeText(s?.first_name || "").trim();
  const last = safeText(s?.last_name || "").trim();
  const joined = `${first} ${last}`.trim();
  if (joined) return joined;
  const sn = safeText(s?.student_no || "").trim();
  return sn ? `Student ${sn}` : "Student";
}

function getStudentSearchBlob(s) {
  const parts = [
    getStudentDisplayName(s),
    safeText(s?.first_name || ""),
    safeText(s?.last_name || ""),
    safeText(s?.student_no || ""),
    safeText(s?.email || ""),
    safeText(s?.year_level || ""),
  ];
  return parts.join(" ").toLowerCase();
}

async function fetchSchoolAdminTaskSubmissionsAll(token, taskId) {
  if (!token || !taskId) return { students: [], task: null };
  const data = await apiJson(token, `/schooladmin/tasks/${encodeURIComponent(taskId)}/submissions/all`);
  return {
    students: Array.isArray(data?.students) ? data.students : [],
    task: data?.task || null,
  };
}

/**
 * IMPORTANT:
 * - Signed URLs open in a new tab without Authorization header.
 * - Proxy URLs (/schooladmin/submissions/:id/file) require Authorization header,
 *   so they will 401 if you just window.open them.
 * This helper prefers signed URLs, and falls back to an authenticated fetch->blob->objectURL.
 */
async function openFileSmart({ token, file, mode }) {
  // mode: "open" | "download"
  const signedInline = normalizeUrl(file?.file_signed_inline_url || "");
  const signedDownload = normalizeUrl(file?.file_signed_download_url || "");
  const proxyOpen = normalizeUrl(file?.file_proxy_url_abs || file?.file_proxy_url || "");
  const proxyDownload = normalizeUrl(
    file?.file_proxy_download_url_abs ||
      file?.file_proxy_download_url ||
      (file?.file_proxy_url ? `${file.file_proxy_url}?download=1` : "") ||
      ""
  );

  const targetUrl =
    mode === "download"
      ? signedDownload || proxyDownload || signedInline || proxyOpen
      : signedInline || proxyOpen || signedDownload || proxyDownload;

  if (
    targetUrl &&
    /^https?:\/\//i.test(targetUrl) &&
    !targetUrl.includes(`${API_BASE.replace(/\/$/, "")}/schooladmin/`)
  ) {
    try {
      window.open(targetUrl, "_blank", "noopener,noreferrer");
      return;
    } catch {
      window.location.href = targetUrl;
      return;
    }
  }

  if (!token || !targetUrl) return;

  const res = await fetch(targetUrl, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const msg = text || `Failed to open file (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);

  if (mode === "download") {
    const a = document.createElement("a");
    a.href = url;
    a.download = safeText(file?.file_name || "download");
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return;
  }

  try {
    window.open(url, "_blank", "noopener,noreferrer");
  } catch {
    window.location.href = url;
  }
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/* =========================================================
   Grade update API (SchoolAdmin-first; teacher fallback)
   ========================================================= */

async function upsertGradeForTaskStudent({ token, taskId, studentId, score_raw, feedback }) {
  const payload = { score_raw, feedback };
  return await tryApiJson(token, [
    {
      path: `/schooladmin/grades/tasks/${encodeURIComponent(taskId)}/students/${encodeURIComponent(studentId)}`,
      opts: { method: "PUT", body: payload },
    },
    {
      path: `/teacher/grades/tasks/${encodeURIComponent(taskId)}/students/${encodeURIComponent(studentId)}`,
      opts: { method: "PUT", body: payload },
    },
  ]);
}

async function upsertGradeForSubmission({ token, submissionId, score_raw, feedback }) {
  const payload = { score_raw, feedback };
  return await tryApiJson(token, [
    {
      path: `/schooladmin/grades/submissions/${encodeURIComponent(submissionId)}`,
      opts: { method: "PUT", body: payload },
    },
    {
      path: `/teacher/grades/submissions/${encodeURIComponent(submissionId)}`,
      opts: { method: "PUT", body: payload },
    },
  ]);
}

/* =========================================================
   UI components: Student card + Attempts dialog
   ========================================================= */

function StudentSubmissionCardSchoolAdmin({
  token,
  taskId,
  student,
  dueAt,
  taskWeight,
  onOpenAttempts,
  onAfterGradeSaved,
}) {
  const displayName = getStudentDisplayName(student);
  const avatarUrl = safeText(student?.avatar_url || "");
  const yearLevel = safeText(student?.year_level || "");
  const studentNo = safeText(student?.student_no || "");
  const email = safeText(student?.email || "");

  const attempts = Array.isArray(student?.history) ? student.history : [];
  const latest = attempts[0] || null;
  const submittedAt = latest?.submitted_at || null;
  const status = computeSubmissionStatus({ submittedAt, dueAt });

  const files = Array.isArray(latest?.files) ? latest.files : [];
  const f0 = files[0] || null;

  const scoreRawCurrent = student?.score_raw ?? null;
  const feedbackCurrent = safeText(student?.feedback ?? "").trim();

  const [editing, setEditing] = useState(false);
  const [scoreDraft, setScoreDraft] = useState(
    scoreRawCurrent === null || scoreRawCurrent === undefined ? "" : String(scoreRawCurrent)
  );
  const [feedbackDraft, setFeedbackDraft] = useState(feedbackCurrent);
  const [savingGrade, setSavingGrade] = useState(false);
  const [gradeOk, setGradeOk] = useState("");
  const [gradeErr, setGradeErr] = useState("");

  useEffect(() => {
    if (editing) return;
    setScoreDraft(scoreRawCurrent === null || scoreRawCurrent === undefined ? "" : String(scoreRawCurrent));
    setFeedbackDraft(feedbackCurrent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoreRawCurrent, feedbackCurrent]);

  const weightedPoints =
    scoreRawCurrent === null || scoreRawCurrent === undefined || scoreRawCurrent === ""
      ? null
      : (() => {
          const s = Number(scoreRawCurrent);
          const w = Number(taskWeight);
          if (!Number.isFinite(s) || !Number.isFinite(w) || w <= 0) return null;
          const pct = Math.max(0, Math.min(100, s)) / 100;
          const pts = pct * w;
          return Number.isFinite(pts) ? Math.round(pts * 100) / 100 : null;
        })();

  const fileName = safeText(f0?.file_name || "Submission File");
  const contentType = safeText(f0?.content_type || "");
  const pdf = isPdfLike({ contentType, name: fileName });

  const canOpen = !!f0 && (safeText(f0?.file_signed_inline_url || "") || safeText(f0?.file_proxy_url || ""));
  const canDownload =
    !!f0 &&
    (safeText(f0?.file_signed_download_url || "") ||
      safeText(f0?.file_proxy_download_url || "") ||
      safeText(f0?.file_proxy_url || ""));

  const handleOpenLatest = async () => {
    if (!f0) return;
    await openFileSmart({ token, file: f0, mode: "open" });
  };

  const handleDownloadLatest = async () => {
    if (!f0) return;
    await openFileSmart({ token, file: f0, mode: "download" });
  };

  const handleSaveGrade = async () => {
    setGradeOk("");
    setGradeErr("");

    if (!token) {
      setGradeErr("You are not authenticated.");
      return;
    }
    if (!taskId) {
      setGradeErr("Missing task context.");
      return;
    }

    const score = clampScore0to100(scoreDraft);
    if (score === null) {
      setGradeErr("Score must be a number (0–100).");
      return;
    }

    const submissionId = latest?.submission_id || null;

    try {
      setSavingGrade(true);

      if (submissionId) {
        await upsertGradeForSubmission({
          token,
          submissionId,
          score_raw: score,
          feedback: feedbackDraft === "" ? null : feedbackDraft,
        });
      } else {
        await upsertGradeForTaskStudent({
          token,
          taskId,
          studentId: student?.student_id,
          score_raw: score,
          feedback: feedbackDraft === "" ? null : feedbackDraft,
        });
      }

      setGradeOk("Saved");
      setEditing(false);

      if (typeof onAfterGradeSaved === "function") {
        onAfterGradeSaved({
          student_id: student?.student_id,
          score_raw: score,
          feedback: feedbackDraft === "" ? null : feedbackDraft,
        });
      }

      setTimeout(() => setGradeOk(""), 1800);
    } catch (e) {
      setGradeErr(e?.message || "Failed to save grade.");
    } finally {
      setSavingGrade(false);
    }
  };

  const handleCancelEdit = () => {
    setGradeErr("");
    setGradeOk("");
    setEditing(false);
    setScoreDraft(scoreRawCurrent === null || scoreRawCurrent === undefined ? "" : String(scoreRawCurrent));
    setFeedbackDraft(feedbackCurrent);
  };

  return (
    <Paper
      elevation={0}
      sx={{
        borderRadius: 3,
        border: "1px solid rgba(226,232,240,0.9)",
        backgroundColor: "#fff",
        overflow: "hidden",
      }}
    >
      <Box
        sx={{
          p: 1.5,
          display: "flex",
          alignItems: "flex-start",
          gap: 1.25,
        }}
      >
        <Avatar src={avatarUrl} alt={displayName} sx={{ width: 44, height: 44 }} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1}
            alignItems={{ xs: "flex-start", sm: "center" }}
            sx={{ minWidth: 0 }}
          >
            <Typography sx={{ fontWeight: 900, letterSpacing: "-0.02em" }} noWrap title={displayName}>
              {displayName}
            </Typography>

            <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
              <Chip size="small" label={status} sx={{ borderRadius: 999, ...statusChipSx(status) }} />
              {yearLevel ? (
                <Chip size="small" variant="outlined" label={`Year ${yearLevel}`} sx={{ borderRadius: 999, fontWeight: 700 }} />
              ) : null}
              {studentNo ? (
                <Chip size="small" variant="outlined" label={`No: ${studentNo}`} sx={{ borderRadius: 999, fontWeight: 700 }} />
              ) : null}
            </Stack>

            <Box sx={{ flex: 1 }} />
            <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
              {!editing ? (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<EditIcon />}
                  onClick={() => {
                    setGradeErr("");
                    setGradeOk("");
                    setEditing(true);
                  }}
                  sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                >
                  Edit grade
                </Button>
              ) : (
                <>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={handleCancelEdit}
                    disabled={savingGrade}
                    sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="small"
                    variant="contained"
                    color="success"
                    startIcon={savingGrade ? <CircularProgress size={16} /> : <SaveIcon />}
                    onClick={handleSaveGrade}
                    disabled={savingGrade}
                    sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}
                  >
                    Save
                  </Button>
                </>
              )}
            </Stack>
          </Stack>

          <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.4, fontWeight: 600 }}>
            {submittedAt ? `Submitted: ${formatDateTime(submittedAt)}` : "No submission yet"}
            {email ? ` • ${email}` : ""}
          </Typography>

          <Divider sx={{ my: 1.25 }} />

          <Stack spacing={1.1}>
            <Stack
              direction={{ xs: "column", md: "row" }}
              spacing={1}
              alignItems={{ xs: "stretch", md: "center" }}
              justifyContent="space-between"
            >
              <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
                <Chip
                  size="small"
                  icon={pdf ? <PictureAsPdfRoundedIcon fontSize="small" /> : <InsertDriveFileIcon fontSize="small" />}
                  label={f0 ? fileName : "No file"}
                  variant="outlined"
                  sx={{
                    borderRadius: 999,
                    fontWeight: 700,
                    maxWidth: { xs: "100%", sm: 520 },
                    "& .MuiChip-label": { overflow: "hidden", textOverflow: "ellipsis" },
                  }}
                />
                <Chip
                  size="small"
                  icon={<ListAltIcon fontSize="small" />}
                  label={`Attempts: ${attempts.length}`}
                  variant="outlined"
                  sx={{ borderRadius: 999, fontWeight: 700 }}
                />
              </Stack>

              <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
                <Tooltip title="Open latest file">
                  <span>
                    <IconButton
                      size="small"
                      onClick={() => handleOpenLatest().catch(() => {})}
                      disabled={!canOpen}
                      sx={{
                        border: "1px solid rgba(226,232,240,0.9)",
                        backgroundColor: "#fff",
                        "&:hover": { backgroundColor: "rgba(15,23,42,0.04)" },
                      }}
                    >
                      <VisibilityIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>

                <Tooltip title="Download latest file">
                  <span>
                    <IconButton
                      size="small"
                      onClick={() => handleDownloadLatest().catch(() => {})}
                      disabled={!canDownload}
                      sx={{
                        border: "1px solid rgba(226,232,240,0.9)",
                        backgroundColor: "#fff",
                        "&:hover": { backgroundColor: "rgba(15,23,42,0.04)" },
                      }}
                    >
                      <DownloadIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>

                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<ListAltIcon />}
                  onClick={() => onOpenAttempts(student)}
                  sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
                >
                  Attempts
                </Button>
              </Stack>
            </Stack>

            <Paper
              elevation={0}
              sx={{
                p: 1.25,
                borderRadius: 2.5,
                border: "1px solid rgba(226,232,240,0.9)",
                backgroundColor: "rgba(248,250,252,0.7)",
              }}
            >
              <Stack spacing={1}>
                <Stack direction={{ xs: "column", md: "row" }} spacing={1.25} alignItems={{ md: "center" }}>
                  <Box sx={{ minWidth: 220 }}>
                    <Typography sx={{ fontWeight: 900, letterSpacing: "-0.01em" }}>Grade</Typography>
                    <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                      Out of 100
                      {weightedPoints !== null ? ` • Weighted: ${weightedPoints}` : ""}
                    </Typography>
                  </Box>

                  <TextField
                    size="small"
                    value={
                      editing
                        ? scoreDraft
                        : scoreRawCurrent === null || scoreRawCurrent === undefined
                        ? ""
                        : String(scoreRawCurrent)
                    }
                    onChange={(e) => setScoreDraft(e.target.value)}
                    placeholder="—"
                    label="Score (/100)"
                    InputLabelProps={{ shrink: true }}
                    fullWidth
                    disabled={!editing || savingGrade}
                    inputProps={{ inputMode: "numeric", pattern: "[0-9]*", min: 0, max: 100 }}
                  />

                  <TextField
                    size="small"
                    value={editing ? feedbackDraft : feedbackCurrent}
                    onChange={(e) => setFeedbackDraft(e.target.value)}
                    placeholder="—"
                    label="Feedback"
                    InputLabelProps={{ shrink: true }}
                    fullWidth
                    disabled={!editing || savingGrade}
                  />
                </Stack>

                {(gradeErr || gradeOk) && (
                  <Stack direction="row" spacing={1} alignItems="center">
                    {gradeOk ? (
                      <Chip
                        icon={<CheckCircleIcon />}
                        size="small"
                        label={gradeOk}
                        sx={{ borderRadius: 999, fontWeight: 900, bgcolor: "rgba(34,197,94,0.12)" }}
                      />
                    ) : null}
                    {gradeErr ? (
                      <Chip
                        icon={<ErrorOutlineIcon />}
                        size="small"
                        label={gradeErr}
                        sx={{ borderRadius: 999, fontWeight: 900, bgcolor: "rgba(239,68,68,0.10)" }}
                      />
                    ) : null}
                  </Stack>
                )}
              </Stack>
            </Paper>
          </Stack>
        </Box>
      </Box>
    </Paper>
  );
}

function AttemptsDialogSchoolAdmin({ token, open, onClose, student, dueAt }) {
  const name = getStudentDisplayName(student);
  const attempts = useMemo(() => {
    return Array.isArray(student?.history) ? student.history : [];
  }, [student]);

  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL"); // ALL | PDF | OTHER

  useEffect(() => {
    if (!open) return;
    setQ("");
    setTypeFilter("ALL");
  }, [open]);

  const rows = useMemo(() => {
    const query = String(q || "").trim().toLowerCase();
    const list = attempts.map((att, idx) => {
      const submittedAt = att?.submitted_at || null;
      const status = computeSubmissionStatus({ submittedAt, dueAt });
      const files = Array.isArray(att?.files) ? att.files : [];
      const filesNorm = files.map((f) => {
        const fileName = safeText(f?.file_name || "File");
        const ct = safeText(f?.content_type || "");
        const pdf = isPdfLike({ contentType: ct, name: fileName });

        return {
          raw: f,
          fileName,
          contentType: ct,
          pdf,
        };
      });
      return {
        idx,
        submissionId: att?.submission_id || null,
        submittedAt,
        status,
        files: filesNorm,
      };
    });

    const filtered = list.filter((a) => {
      const typeOk =
        typeFilter === "ALL"
          ? true
          : typeFilter === "PDF"
          ? a.files.some((f) => f.pdf)
          : a.files.some((f) => !f.pdf);

      const queryOk =
        !query ||
        String(a.submittedAt || "").toLowerCase().includes(query) ||
        String(a.status || "").toLowerCase().includes(query) ||
        a.files.some((f) => String(f.fileName || "").toLowerCase().includes(query));

      return typeOk && queryOk;
    });

    return filtered;
  }, [attempts, dueAt, q, typeFilter]);

  const handleOpen = async (fileObj) => {
    if (!fileObj) return;
    await openFileSmart({ token, file: fileObj, mode: "open" });
  };

  const handleDownload = async (fileObj) => {
    if (!fileObj) return;
    await openFileSmart({ token, file: fileObj, mode: "download" });
  };

  if (!open) return null;

  return (
    <Box
      sx={{
        position: "fixed",
        inset: 0,
        zIndex: 1400,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        px: 2,
        backgroundColor: "rgba(2,6,23,0.55)",
        backdropFilter: "blur(6px)",
      }}
      onClick={onClose}
    >
      <Paper
        elevation={6}
        sx={{
          width: "100%",
          maxWidth: 920,
          borderRadius: 4,
          overflow: "hidden",
          border: "1px solid rgba(226,232,240,0.9)",
          boxShadow: "0 30px 90px rgba(2,6,23,0.18)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <Box
          sx={{
            px: 2.25,
            py: 1.6,
            display: "flex",
            alignItems: "center",
            gap: 1.25,
            borderBottom: "1px solid rgba(226,232,240,0.9)",
            backgroundColor: "rgba(255,255,255,0.86)",
            backdropFilter: "blur(8px)",
          }}
        >
          <Box
            sx={{
              width: 38,
              height: 38,
              borderRadius: 12,
              display: "grid",
              placeItems: "center",
              border: "1px solid rgba(226,232,240,0.9)",
              backgroundColor: "#fff",
            }}
          >
            <ListAltIcon fontSize="small" />
          </Box>

          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontWeight: 950, letterSpacing: "-0.02em", lineHeight: 1.15 }} noWrap>
              Submission History
            </Typography>
            <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.35, fontWeight: 650 }} noWrap>
              {name} • {attempts.length} attempt{attempts.length === 1 ? "" : "s"} (latest first)
            </Typography>
          </Box>

          <IconButton
            size="small"
            onClick={onClose}
            sx={{
              width: 38,
              height: 38,
              borderRadius: 999,
              border: "1px solid rgba(226,232,240,0.9)",
              backgroundColor: "#fff",
              "&:hover": { backgroundColor: "rgba(15,23,42,0.04)" },
            }}
          >
            ✕
          </IconButton>
        </Box>

        <Box sx={{ p: 2 }}>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ xs: "stretch", sm: "center" }}>
            <TextField
              size="small"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search files, status, date…"
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              }}
              sx={{
                flex: 1,
                minWidth: 240,
                "& .MuiInputBase-root": { borderRadius: 3, fontWeight: 650 },
              }}
            />
            <TextField
              size="small"
              select
              label="Type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              InputLabelProps={{ shrink: true }}
              sx={{ minWidth: 160, "& .MuiInputBase-root": { borderRadius: 3, fontWeight: 650 } }}
            >
              <MenuItem value="ALL">All</MenuItem>
              <MenuItem value="PDF">PDF</MenuItem>
              <MenuItem value="OTHER">Other</MenuItem>
            </TextField>
          </Stack>

          <Divider sx={{ my: 1.5 }} />

          {!attempts.length ? (
            <Alert
              severity="info"
              sx={{
                borderRadius: 3,
                border: "1px solid rgba(226,232,240,0.9)",
                bgcolor: "rgba(59,130,246,0.08)",
                "& .MuiAlert-message": { fontWeight: 650 },
              }}
            >
              No submissions yet.
            </Alert>
          ) : !rows.length ? (
            <Alert
              severity="info"
              sx={{
                borderRadius: 3,
                border: "1px solid rgba(226,232,240,0.9)",
                bgcolor: "rgba(59,130,246,0.08)",
                "& .MuiAlert-message": { fontWeight: 650 },
              }}
            >
              No attempts match your filters.
            </Alert>
          ) : (
            <Stack spacing={1.1}>
              {rows.map((att) => {
                const statusSx = statusChipSx(att.status);
                return (
                  <Paper
                    key={`att-${att.submissionId || att.idx}`}
                    elevation={0}
                    sx={{
                      borderRadius: 3,
                      border: "1px solid rgba(226,232,240,0.9)",
                      backgroundColor: "rgba(248,250,252,0.75)",
                      p: 1.25,
                    }}
                  >
                    <Stack
                      direction={{ xs: "column", md: "row" }}
                      spacing={1}
                      alignItems={{ xs: "stretch", md: "center" }}
                      justifyContent="space-between"
                    >
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
                        <Chip size="small" label={att.status} sx={{ borderRadius: 999, ...statusSx }} />
                        <Chip
                          size="small"
                          variant="outlined"
                          label={att.submittedAt ? formatDateTime(att.submittedAt) : "Submitted"}
                          sx={{ borderRadius: 999, fontWeight: 700 }}
                        />
                        <Chip
                          size="small"
                          variant="outlined"
                          label={`${att.files.length} file${att.files.length === 1 ? "" : "s"}`}
                          sx={{ borderRadius: 999, fontWeight: 700 }}
                        />
                      </Stack>

                      <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 700 }}>
                        {att.submissionId ? `ID: ${String(att.submissionId).slice(0, 8)}…` : "—"}
                      </Typography>
                    </Stack>

                    {att.files.length ? (
                      <Stack spacing={0.8} sx={{ mt: 1 }}>
                        {att.files.map((f, i) => (
                          <Paper
                            key={`f-${att.submissionId || att.idx}-${i}`}
                            elevation={0}
                            sx={{
                              p: 1,
                              borderRadius: 2.5,
                              border: "1px solid rgba(226,232,240,0.9)",
                              backgroundColor: "#fff",
                              display: "flex",
                              alignItems: "center",
                              gap: 1,
                            }}
                          >
                            <Box
                              sx={{
                                width: 30,
                                height: 30,
                                borderRadius: 999,
                                display: "grid",
                                placeItems: "center",
                                border: "1px solid rgba(226,232,240,0.9)",
                                backgroundColor: "rgba(248,250,252,0.85)",
                                flex: "0 0 auto",
                              }}
                            >
                              {f.pdf ? <PictureAsPdfRoundedIcon fontSize="small" /> : <InsertDriveFileIcon fontSize="small" />}
                            </Box>

                            <Typography sx={{ fontWeight: 800, minWidth: 0, flex: 1 }} noWrap title={f.fileName}>
                              {f.fileName}
                            </Typography>

                            <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
                              <Tooltip title="Open">
                                <span>
                                  <IconButton
                                    size="small"
                                    onClick={() => handleOpen(f.raw).catch(() => {})}
                                    disabled={!f?.raw}
                                    sx={{
                                      border: "1px solid rgba(226,232,240,0.9)",
                                      backgroundColor: "#fff",
                                      "&:hover": { backgroundColor: "rgba(15,23,42,0.04)" },
                                    }}
                                  >
                                    <VisibilityIcon fontSize="small" />
                                  </IconButton>
                                </span>
                              </Tooltip>
                              <Tooltip title="Download">
                                <span>
                                  <IconButton
                                    size="small"
                                    onClick={() => handleDownload(f.raw).catch(() => {})}
                                    disabled={!f?.raw}
                                    sx={{
                                      border: "1px solid rgba(226,232,240,0.9)",
                                      backgroundColor: "#fff",
                                      "&:hover": { backgroundColor: "rgba(15,23,42,0.04)" },
                                    }}
                                  >
                                    <DownloadIcon fontSize="small" />
                                  </IconButton>
                                </span>
                              </Tooltip>
                            </Stack>
                          </Paper>
                        ))}
                      </Stack>
                    ) : (
                      <Typography variant="body2" sx={{ mt: 1, color: "text.secondary", fontWeight: 650 }}>
                        No files on this attempt.
                      </Typography>
                    )}
                  </Paper>
                );
              })}
            </Stack>
          )}
        </Box>
      </Paper>
    </Box>
  );
}

/* =========================================================
   Page
   ========================================================= */

export default function SchoolAdminTaskCreatePage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();

  const taskIdFromParams = params?.taskId ? String(params.taskId) : "";
  const taskIdFromQuery = useMemo(() => {
    const sp = new URLSearchParams(location.search || "");
    return sp.get("taskId") || "";
  }, [location.search]);

  const taskId = taskIdFromParams || taskIdFromQuery;

  const sectionIdFromQuery = useMemo(() => {
    const sp = new URLSearchParams(location.search || "");
    return sp.get("sectionId") || "";
  }, [location.search]);

  const navState = location?.state || {};
  const initialSectionId =
    sectionIdFromQuery ||
    navState?.selectedClassId ||
    navState?.selectedSection?.section_id ||
    navState?.section_id ||
    "";

  const initialUnitId = navState?.unitId || navState?.unit_id || "";

  const token = auth?.user?.id_token;

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "School Admin";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));

  const fileInputRef = React.useRef(null);

  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);

  const [classes, setClasses] = useState(Array.isArray(navState?.classes) ? navState.classes : []);
  const [classesLoading, setClassesLoading] = useState(!!navState?.classesLoading);
  const [classesError, setClassesError] = useState(navState?.classesError || "");

  const [selectedClassId, setSelectedClassId] = useState(initialSectionId || "");
  const selectedSection = navState?.selectedSection || null;

  const [units, setUnits] = useState(Array.isArray(navState?.units) ? navState.units : []);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsError, setUnitsError] = useState("");

  const [attachedStandardsRows, setAttachedStandardsRows] = useState([]);
  const [attachedStdLoading, setAttachedStdLoading] = useState(false);
  const [attachedStdError, setAttachedStdError] = useState("");

  const [unitId, setUnitId] = useState(initialUnitId ? String(initialUnitId) : "");
  const [title, setTitle] = useState("");
  const [type, setType] = useState("FORMATIVE");
  const [dueAt, setDueAt] = useState("");
  const [weight, setWeight] = useState("1");
  const [description, setDescription] = useState("");
  const [allowDropboxSubmission, setAllowDropboxSubmission] = useState(false);

  const [taskLoaded, setTaskLoaded] = useState(false);
  const [isEditing, setIsEditing] = useState(!taskId);

  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [pageOk, setPageOk] = useState("");

  /* =========================
     Other Sections (below sidebar)
     ========================= */
  const [allSections, setAllSections] = useState([]);
  const [sectionsLoading, setSectionsLoading] = useState(false);
  const [sectionsSearch, setSectionsSearch] = useState("");
  const [sectionsError, setSectionsError] = useState("");

  useEffect(() => {
    if (!token) return;

    let ignore = false;

    (async () => {
      try {
        setSectionsLoading(true);
        setSectionsError("");

        const data = await tryApiJson(token, [
          { path: "/schooladmin/sections?page=1&limit=200&search=" },
          { path: "/schooladmin/sections" },
        ]);

        if (ignore) return;

        const items = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : [];
        setAllSections(items);
      } catch (e) {
        if (!ignore) {
          setAllSections([]);
          setSectionsError(e?.message || "Failed to load sections");
        }
      } finally {
        if (!ignore) setSectionsLoading(false);
      }
    })();

    return () => {
      ignore = true;
    };
  }, [token]);

  const filteredSectionsForNav = useMemo(() => {
    const q = (sectionsSearch || "").trim().toLowerCase();
    if (!q) return allSections;

    return (allSections || []).filter((s) => {
      const code = (s?.code || "").toLowerCase();
      const className = (s?.class_name || "").toLowerCase();
      const subjectName = (s?.subject_name || "").toLowerCase();
      const subjectCode = (s?.subject_code || "").toLowerCase();
      const year = (s?.year_level || "").toLowerCase();
      const teacher = (s?.teacher_name || "").toLowerCase();
      return (
        code.includes(q) ||
        className.includes(q) ||
        subjectName.includes(q) ||
        subjectCode.includes(q) ||
        year.includes(q) ||
        teacher.includes(q)
      );
    });
  }, [allSections, sectionsSearch]);

  const openOtherSectionTasks = (sec) => {
    if (!sec?.section_id) return;
    navigate(`/schooladmin/sections/${encodeURIComponent(sec.section_id)}/overview`);
  };

  /* =========================
     Submissions state
     ========================= */
  const [subLoading, setSubLoading] = useState(false);
  const [subError, setSubError] = useState("");
  const [subStudents, setSubStudents] = useState([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [subPage, setSubPage] = useState(0);
  const [subRowsPerPage, setSubRowsPerPage] = useState(8);

  const [attemptsOpen, setAttemptsOpen] = useState(false);
  const [attemptsStudent, setAttemptsStudent] = useState(null);

  const dueAtIso = useMemo(() => {
    if (!dueAt) return null;
    return dueAt;
  }, [dueAt]);

  const taskWeightForGradebook = useMemo(() => {
    const n = Number(weight);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }, [weight]);

  const loadSchoolAdminSubmissions = useCallback(async () => {
    if (!token || !taskId) return;

    setSubLoading(true);
    setSubError("");

    try {
      const { students } = await fetchSchoolAdminTaskSubmissionsAll(token, taskId);
      setSubStudents(Array.isArray(students) ? students : []);
      setSubPage(0);
    } catch (e) {
      setSubError(e?.message || "Failed to load submissions.");
      setSubStudents([]);
    } finally {
      setSubLoading(false);
    }
  }, [token, taskId]);

  useEffect(() => {
    if (!token) return;
    if (!taskId) return;
    loadSchoolAdminSubmissions();
  }, [token, taskId, loadSchoolAdminSubmissions]);

  const submittedCount = useMemo(() => {
    let c = 0;
    for (const s of Array.isArray(subStudents) ? subStudents : []) {
      const latest = Array.isArray(s?.history) ? s.history[0] : null;
      if (latest?.submitted_at) c += 1;
    }
    return c;
  }, [subStudents]);

  const filteredSubmissionStudents = useMemo(() => {
    const list = Array.isArray(subStudents) ? subStudents : [];
    const q = String(studentSearch || "").trim().toLowerCase();

    const filtered = list.filter((s) => {
      const blob = getStudentSearchBlob(s);
      const qOk = !q || blob.includes(q);

      const latest = Array.isArray(s?.history) ? s.history[0] : null;
      const status = computeSubmissionStatus({ submittedAt: latest?.submitted_at || null, dueAt: dueAtIso });

      const sf = String(statusFilter || "ALL").toUpperCase();
      const statusOk =
        sf === "ALL"
          ? true
          : sf === "SUBMITTED"
          ? status !== "WAITING"
          : sf === "WAITING"
          ? status === "WAITING"
          : sf === String(status || "").toUpperCase();

      return qOk && statusOk;
    });

    filtered.sort((a, b) => {
      const an = getStudentDisplayName(a).toLowerCase();
      const bn = getStudentDisplayName(b).toLowerCase();
      if (an < bn) return -1;
      if (an > bn) return 1;
      const asn = safeText(a?.student_no || "").toLowerCase();
      const bsn = safeText(b?.student_no || "").toLowerCase();
      if (asn < bsn) return -1;
      if (asn > bsn) return 1;
      return 0;
    });

    return filtered;
  }, [subStudents, studentSearch, statusFilter, dueAtIso]);

  const pagedSubmissionStudents = useMemo(() => {
    const start = subPage * subRowsPerPage;
    const end = start + subRowsPerPage;
    return filteredSubmissionStudents.slice(start, end);
  }, [filteredSubmissionStudents, subPage, subRowsPerPage]);

  const openAttempts = useCallback((student) => {
    setAttemptsStudent(student || null);
    setAttemptsOpen(true);
  }, []);

  const onAfterGradeSaved = useCallback((patch) => {
    setSubStudents((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      return list.map((s) => {
        if (s?.student_id !== patch?.student_id) return s;
        return {
          ...s,
          score_raw: patch?.score_raw ?? s?.score_raw,
          feedback: patch?.feedback ?? s?.feedback,
        };
      });
    });
  }, []);

  // ---------- logout ----------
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
          // eslint-disable-next-line no-console
          console.warn("Failed to clear OIDC storage", e);
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("Error during local logout:", err);
    } finally {
     window.location.href = `${cognitoDomain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  // ---------- fetch classes/sections ----------
  const fetchClasses = useCallback(async () => {
    if (!token) return;

    try {
      setClassesLoading(true);
      setClassesError("");

      const data = await tryApiJson(token, [{ path: "/schooladmin/sections" }, { path: "/teacher/classes" }]);
      const items = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : [];
      setClasses(items);
    } catch (e) {
      setClassesError(e?.message || "Failed to load sections/classes");
      setClasses([]);
    } finally {
      setClassesLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    if (Array.isArray(navState?.classes) && navState.classes.length) return;
    fetchClasses();
  }, [token, navState?.classes, fetchClasses]);

  // ---------- fetch units for selected section ----------
  const fetchUnitsForClass = useCallback(
    async (sectionId) => {
      if (!token || !sectionId) return;
      try {
        setUnitsLoading(true);
        setUnitsError("");

        const data = await tryApiJson(token, [
          { path: `/schooladmin/sections/${encodeURIComponent(sectionId)}/units` },
          { path: `/schooladmin/classes/${encodeURIComponent(sectionId)}/units` },
          { path: `/schooladmin/sections/${encodeURIComponent(sectionId)}/units/list` },
          { path: `/teacher/classes/${encodeURIComponent(sectionId)}/units` },
        ]);

        const list = Array.isArray(data?.units) ? data.units : Array.isArray(data?.items) ? data.items : [];
        setUnits(list);
      } catch (e) {
        setUnitsError(e?.message || "Failed to load units");
        setUnits([]);
      } finally {
        setUnitsLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    if (!token) return;
    if (!selectedClassId) return;
    if (Array.isArray(navState?.units) && navState.units.length) return;
    fetchUnitsForClass(selectedClassId);
  }, [token, selectedClassId, navState?.units, fetchUnitsForClass]);

  useEffect(() => {
    if (unitId) return;
    if (initialUnitId) {
      setUnitId(String(initialUnitId));
      return;
    }
    if (Array.isArray(units) && units.length > 0) {
      setUnitId(String(units[0]?.unit_id || ""));
    }
  }, [units, unitId, initialUnitId]);

  // ---------- fetch unit standards/strands ----------
  const fetchUnitForStandardsDisplay = useCallback(
    async (uId) => {
      if (!token || !uId) return;

      setAttachedStdLoading(true);
      setAttachedStdError("");
      setAttachedStandardsRows([]);

      try {
        const data = await tryApiJson(token, [
          { path: `/schooladmin/units/${encodeURIComponent(uId)}` },
          { path: `/teacher/units/${encodeURIComponent(uId)}` },
        ]);

        const rows = Array.isArray(data?.standards) ? data.standards : [];
        setAttachedStandardsRows(rows);

        if (!rows.length) {
          setAttachedStdError("No standards/strands are attached to this Unit yet. Add them in Unit Planning (Edit Unit).");
        }
      } catch (e) {
        setAttachedStdError(e?.message || "Failed to load Unit standards/strands.");
        setAttachedStandardsRows([]);
      } finally {
        setAttachedStdLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    setAttachedStandardsRows([]);
    setAttachedStdError("");
    if (unitId) fetchUnitForStandardsDisplay(unitId);
  }, [unitId, fetchUnitForStandardsDisplay]);

  const grouped = useMemo(() => groupStandards(attachedStandardsRows), [attachedStandardsRows]);

  // ---------- load task (if taskId present) ----------
  useEffect(() => {
    if (!token) return;
    if (!taskId) return;

    let alive = true;
    (async () => {
      try {
        setPageError("");
        setPageOk("");
        setTaskLoaded(false);

        const data = await tryApiJson(token, [
          { path: `/schooladmin/tasks/${encodeURIComponent(taskId)}` },
          { path: `/teacher/tasks/${encodeURIComponent(taskId)}` },
        ]);

        const t = data?.task || data?.item || data || {};
        if (!alive) return;

        const secId = t?.section_id ? String(t.section_id) : "";
        if (secId && !selectedClassId) setSelectedClassId(secId);

        const uId = t?.unit_id ? String(t.unit_id) : "";
        if (uId) setUnitId(uId);

        setTitle(t?.title || "");
        setType(String(t?.type || "FORMATIVE").toUpperCase().trim());
        setWeight(t?.weight != null ? String(t.weight) : "1");

        const due = t?.due_at ? String(t.due_at) : "";
        setDueAt(due ? due.slice(0, 16) : "");

        setDescription(t?.description || "");
        setAllowDropboxSubmission(!!t?.allow_dropbox_submission);

        setTaskLoaded(true);
        setIsEditing(false);
      } catch (e) {
        if (!alive) return;
        if (e?.status === 401 || e?.status === 403) {
          setPageError("Session expired. Please login again.");
          try {
            if (auth?.removeUser) await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
          } catch (_) {}
          navigate("/login", { replace: true });
          return;
        }
        setPageError(e?.message || "Failed to load task");
      }
    })();

    return () => {
      alive = false;
    };
  }, [token, taskId, auth, navigate, selectedClassId]);

  // ---------- submit (create/update) ----------
  const handleSave = async () => {
    setPageError("");
    setPageOk("");

    if (!token) {
      setPageError("You are not authenticated.");
      navigate("/login", { replace: true });
      return;
    }

    const secId = String(selectedClassId || "").trim();
    if (!secId && !taskId) {
      setPageError("Missing section context. Please open this page from a Section (class) first.");
      return;
    }

    const uId = String(unitId || "").trim();
    if (!uId) {
      setPageError("Please select a Unit.");
      return;
    }

    const t = String(title || "").trim();
    if (!t) {
      setPageError("Title is required.");
      return;
    }

    const wNum = parsePositiveNumber(weight, 1);
    if (!Number.isFinite(wNum) || wNum <= 0) {
      setPageError("Weight must be a positive number.");
      return;
    }

    const html = String(description || "").trim();
    const textOnly = html.replace(/<\/?[^>]+(>|$)/g, "").replace(/\u00A0/g, " ").trim();
    const normalizedDesc = textOnly.length ? html : "";

    const payload = {
      title: t,
      type: String(type || "FORMATIVE").toUpperCase().trim(),
      weight: wNum,
      due_at: fromLocalDatetimeInputValue(dueAt) || null,
      description: normalizedDesc || null,
      allow_dropbox_submission: !!allowDropboxSubmission,
    };

    try {
      setSaving(true);

      if (!taskId) {
        await tryApiJson(token, [
          { path: `/schooladmin/units/${encodeURIComponent(uId)}/tasks`, opts: { method: "POST", body: payload } },
          { path: `/teacher/units/${encodeURIComponent(uId)}/tasks`, opts: { method: "POST", body: payload } },
        ]);

        setPageOk("Task created successfully.");

        if (secId) {
          navigate(`/schooladmin/sections/${encodeURIComponent(secId)}/overview`, {
            replace: true,
            state: { selectedClassId: secId, taskCreated: true },
          });
        } else {
          navigate("/schooladmin/sections", { replace: true });
        }
        return;
      }

      await tryApiJson(token, [
        { path: `/schooladmin/tasks/${encodeURIComponent(taskId)}`, opts: { method: "PUT", body: payload } },
        { path: `/schooladmin/tasks/${encodeURIComponent(taskId)}`, opts: { method: "PATCH", body: payload } },
        { path: `/teacher/tasks/${encodeURIComponent(taskId)}`, opts: { method: "PUT", body: payload } },
        { path: `/teacher/tasks/${encodeURIComponent(taskId)}`, opts: { method: "PATCH", body: payload } },
      ]);

      setPageOk("Task saved.");
      setIsEditing(false);
    } catch (e) {
      if (e?.status === 401 || e?.status === 403) {
        setPageError("Session expired. Please login again.");
        try {
          if (auth?.removeUser) await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
        } catch (_) {}
        navigate("/login", { replace: true });
        return;
      }
      setPageError(e?.message || (taskId ? "Failed to save task" : "Failed to create task"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!taskId) return;
    const ok = window.confirm("Delete this task? This cannot be undone.");
    if (!ok) return;

    setPageError("");
    setPageOk("");

    try {
      setSaving(true);

      await tryApiJson(token, [
        { path: `/schooladmin/tasks/${encodeURIComponent(taskId)}`, opts: { method: "DELETE" } },
        { path: `/teacher/tasks/${encodeURIComponent(taskId)}`, opts: { method: "DELETE" } },
      ]);

      const secId = String(selectedClassId || "").trim();
      if (secId) navigate(`/schooladmin/sections/${encodeURIComponent(secId)}/overview`, { replace: true });
      else navigate("/schooladmin/sections", { replace: true });
    } catch (e) {
      setPageError(e?.message || "Failed to delete task");
    } finally {
      setSaving(false);
    }
  };

  const isReadOnly = taskId ? !isEditing : false;

  const weightHasError = useMemo(() => {
    if (weight === "" || weight === null || weight === undefined) return true;
    return !isPositiveNumber(weight);
  }, [weight]);

  const pageTitle = taskId ? "Task" : "Create New Task";

  const backTarget = useCallback(() => {
    const secId = String(selectedClassId || "").trim();
    if (secId) {
      navigate(`/schooladmin/sections/${encodeURIComponent(secId)}/overview`);
      return;
    }
    navigate(-1);
  }, [navigate, selectedClassId]);

  // Keep "Other Sections" visually inside the sidebar column so widths always match.
  // (SchoolAdminSidebar supports a bottomSlot for exactly this use-case.)
  const otherSectionsSlot = (
    <Box sx={{ display: { xs: "none", lg: "block" } }}>
      <Box sx={{ px: 1.5, pb: 1.5 }}>
        <Paper
          elevation={3}
          sx={{
            borderRadius: 3,
            border: "1px solid rgba(226,232,240,0.9)",
            bgcolor: "background.paper",
            overflow: "hidden",
          }}
        >
          <Box sx={{ p: 1.5 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
              <SchoolIcon fontSize="small" />
              <Typography sx={{ fontWeight: 900 }}>Other Sections</Typography>
            </Stack>

            <TextField
              size="small"
              placeholder="Search sections…"
              value={sectionsSearch}
              onChange={(e) => setSectionsSearch(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" sx={{ opacity: 0.7 }} />
                  </InputAdornment>
                ),
              }}
              fullWidth
              sx={{
                "& .MuiInputBase-root": { borderRadius: 3, fontWeight: 650 },
              }}
            />
          </Box>

          <Divider />

          {sectionsLoading ? (
            <Box sx={{ py: 2.5, textAlign: "center" }}>
              <CircularProgress size={22} />
            </Box>
          ) : sectionsError ? (
            <Box sx={{ p: 1.5 }}>
              <Alert severity="warning" sx={{ borderRadius: 3 }}>
                {sectionsError}
              </Alert>
            </Box>
          ) : filteredSectionsForNav.length === 0 ? (
            <Box sx={{ p: 1.5 }}>
              <Typography variant="body2" sx={{ opacity: 0.75 }}>
                No sections found.
              </Typography>
            </Box>
          ) : (
            <List
              dense
              disablePadding
              subheader={
                <ListSubheader disableSticky sx={{ bgcolor: "transparent", lineHeight: 1.8 }}>
                  Open a section overview (tasks are inside)
                </ListSubheader>
              }
              sx={{
                maxHeight: 320,
                overflowY: "auto",
                px: 1,
                pb: 1,
              }}
            >
              {filteredSectionsForNav.map((sec) => {
                const active = String(sec.section_id) === String(selectedClassId);
                const primary = sec.code || "—";
                const secondaryParts = [];
                if (sec.year_level) secondaryParts.push(sec.year_level);
                if (sec.subject_code) secondaryParts.push(sec.subject_code);
                if (sec.class_name) secondaryParts.push(sec.class_name);
                const secondary = secondaryParts.join(" • ");

                return (
                  <ListItemButton
                    key={sec.section_id}
                    onClick={() => openOtherSectionTasks(sec)}
                    selected={active}
                    sx={{
                      borderRadius: 2,
                      mb: 0.5,
                      alignItems: "flex-start",
                    }}
                  >
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ pr: 1 }}>
                          <Typography sx={{ fontWeight: active ? 900 : 700 }}>{primary}</Typography>
                          {active && (
                            <Chip
                              size="small"
                              label="Current"
                              sx={{ height: 20, fontSize: 11, borderRadius: 999 }}
                              color="primary"
                            />
                          )}
                        </Stack>
                      }
                      secondary={
                        <Typography variant="caption" sx={{ opacity: 0.8 }}>
                          {secondary || "—"}
                        </Typography>
                      }
                    />
                  </ListItemButton>
                );
              })}
            </List>
          )}
        </Paper>
      </Box>
    </Box>
  );

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (t) => t.palette.grey[50],
      }}
    >
      <SchoolAdminTopBar
        isMdUp={isMdUp}
        onOpenMobileNav={() => setSidebarMobileOpen(true)}
        fullName={fullName}
        school={school}
        avatarUrl={appUser?.avatar_url || ""}
        uploadingAvatar={false}
        fileInputRef={fileInputRef}
        onAvatarSelected={() => {}}
        onAvatarClick={() => fileInputRef.current && fileInputRef.current.click()}
        onLogout={handleLogout}
      />

      <Drawer
        variant="temporary"
        open={sidebarMobileOpen}
        onClose={() => setSidebarMobileOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: "block", md: "none" },
          "& .MuiDrawer-paper": { boxSizing: "border-box" },
        }}
      >
        <Box sx={{ width: 320, maxWidth: "80vw" }}>
          <SchoolAdminSidebar
            // Sidebar only highlights dashboard/accounts/sections; for this page we want "Sections" active.
            activeView="classes"
            onViewChange={(view) => {
              switch (view) {
                case "classes":
                  navigate("/schooladmin/sections");
                  break;
                case "units":
                  navigate("/schooladmin/units");
                  break;
                case "tasks":
                  navigate("/schooladmin/tasks");
                  break;
                case "calendar":
                  navigate("/schooladmin/calendar");
                  break;
                case "timetable":
                  navigate("/schooladmin/timetable");
                  break;
                case "attendance":
                  navigate("/schooladmin/attendance");
                  break;
                case "dashboard":
                default:
                  navigate("/schooladmin/dashboard");
                  break;
              }
              setSidebarMobileOpen(false);
            }}
            selectedClassId={selectedClassId || null}
            selectedSection={selectedSection}
            classes={classes}
            classesLoading={classesLoading}
            classesError={classesError}
            onSelectClass={(sid) => {
              setSelectedClassId(sid);
              setUnits([]);
              setUnitId("");
              setSidebarMobileOpen(false);
            }}
          />
        </Box>
      </Drawer><Toolbar />

      <Box sx={{ flexGrow: 1, display: "flex", alignItems: "stretch", pb: 3 }}>
        {/* LEFT COLUMN: Sidebar + "Other Sections" below it */}
        <Box sx={{ display: { xs: "none", md: "flex" }, flexDirection: "column", minHeight: 0, flexShrink: 0 }}>
          <SchoolAdminSidebar
            // Sidebar only highlights dashboard/accounts/sections; for this page we want "Sections" active.
            activeView="classes"
            onViewChange={(view) => {
              switch (view) {
                case "classes":
                  navigate("/schooladmin/sections");
                  break;
                case "units":
                  navigate("/schooladmin/units");
                  break;
                case "tasks":
                  navigate("/schooladmin/tasks");
                  break;
                case "calendar":
                  navigate("/schooladmin/calendar");
                  break;
                case "timetable":
                  navigate("/schooladmin/timetable");
                  break;
                case "attendance":
                  navigate("/schooladmin/attendance");
                  break;
                case "dashboard":
                default:
                  navigate("/schooladmin/dashboard");
                  break;
              }
            }}
            selectedClassId={selectedClassId || null}
            selectedSection={selectedSection}
            classes={classes}
            classesLoading={classesLoading}
            classesError={classesError}
            onSelectClass={(sid) => {
              setSelectedClassId(sid);
              setUnits([]);
              setUnitId("");
              setAttachedStandardsRows([]);
              setAttachedStdError("");
              setUnitsError("");
              if (sid) fetchUnitsForClass(sid);

              setSubStudents([]);
              setSubError("");
              setStudentSearch("");
              setStatusFilter("ALL");
              setSubPage(0);
            }}
            mobileOpen={sidebarMobileOpen}
            onCloseMobile={() => setSidebarMobileOpen(false)}
            bottomSlot={otherSectionsSlot}
          />
        </Box>

        {/* MAIN */}
        <Box
          sx={{
            flexGrow: 1,
            minWidth: 0,
            px: { xs: 2.5, md: 4 },
            pt: { xs: 2, md: 3 },
            pb: 4,
          }}
        >
          <Box sx={{ maxWidth: 1100, width: "100%" }}>
            <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 2 }}>
              <Button startIcon={<ArrowBackIcon />} onClick={backTarget} variant="outlined" sx={{ borderRadius: 999 }}>
                Back
              </Button>

              <Chip icon={<AddTaskIcon />} label={pageTitle} variant="outlined" sx={{ borderRadius: 999, fontWeight: 700 }} />

              {taskId ? (
                <Chip label={isReadOnly ? "Read-only" : "Editing"} variant="outlined" sx={{ borderRadius: 999, ml: "auto" }} />
              ) : (
                <Box sx={{ ml: "auto" }} />
              )}

              {taskId ? (
                <Button
                  variant="outlined"
                  startIcon={<EditIcon />}
                  sx={{ borderRadius: 999 }}
                  onClick={() => setIsEditing(true)}
                  disabled={saving || !taskLoaded}
                >
                  Edit
                </Button>
              ) : null}

              {taskId ? (
                <Button
                  variant="outlined"
                  color="error"
                  startIcon={<DeleteIcon />}
                  sx={{ borderRadius: 999 }}
                  onClick={handleDelete}
                  disabled={saving || !taskLoaded}
                >
                  Delete
                </Button>
              ) : null}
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
                  <Typography variant="h6" sx={{ fontWeight: 900, mb: 0.5 }}>
                    Task Details
                  </Typography>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    {taskId
                      ? "View this task in read-only mode, or click Edit to update it."
                      : "Create a new task inside a section. The task will be locked to the section automatically."}
                  </Typography>
                </Box>

                <Divider />

                {(pageError || pageOk) && (
                  <Stack spacing={1}>
                    {pageError && <Alert severity="error">{pageError}</Alert>}
                    {pageOk && <Alert severity="success">{pageOk}</Alert>}
                  </Stack>
                )}

                <TextField
                  select
                  label="Unit"
                  value={unitId || ""}
                  onChange={(e) => setUnitId(e.target.value || "")}
                  fullWidth
                  disabled={isReadOnly || !selectedClassId || unitsLoading}
                  helperText={
                    unitsError
                      ? unitsError
                      : !selectedClassId
                      ? "Missing section context"
                      : unitsLoading
                      ? "Loading units…"
                      : "Select the unit this task belongs to"
                  }
                >
                  {(units || []).map((u) => (
                    <MenuItem key={u.unit_id} value={u.unit_id}>
                      {u.title || u.unit_title || u.name || "Unit"}
                      {u.term_number ? ` • Term ${u.term_number}` : ""}
                    </MenuItem>
                  ))}
                </TextField>

                <TextField
                  label="Title *"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Quiz: Photosynthesis Basics"
                  fullWidth
                  inputProps={{ maxLength: 200 }}
                  disabled={isReadOnly}
                />

                <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems="stretch">
                  <TextField
                    select
                    label="Type *"
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                    fullWidth
                    helperText="FORMATIVE or SUMMATIVE"
                    disabled={isReadOnly}
                  >
                    <MenuItem value="FORMATIVE">FORMATIVE</MenuItem>
                    <MenuItem value="SUMMATIVE">SUMMATIVE</MenuItem>
                  </TextField>

                  <TextField
                    label="Due Date & Time"
                    type="datetime-local"
                    value={dueAt}
                    onChange={(e) => setDueAt(e.target.value)}
                    fullWidth
                    InputLabelProps={{ shrink: true }}
                    helperText="Optional"
                    disabled={isReadOnly}
                  />

                  <TextField
                    label="Weight"
                    type="number"
                    value={String(weight)}
                    onChange={(e) => setWeight(e.target.value)}
                    fullWidth
                    error={weightHasError}
                    inputProps={{ min: 0.01, step: 0.25 }}
                    helperText={weightHasError ? "Must be a positive number" : "out of 100%"}
                    disabled={isReadOnly}
                  />
                </Stack>

                <Paper
                  elevation={0}
                  sx={{
                    p: 2,
                    borderRadius: 3,
                    backgroundColor: "rgba(248,250,252,0.8)",
                    border: "1px solid rgba(226,232,240,0.9)",
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <AutoStoriesIcon fontSize="small" />
                    <Typography sx={{ fontWeight: 900 }}>Standards & Strands</Typography>

                    {attachedStdLoading && (
                      <Chip size="small" label="Loading…" variant="outlined" sx={{ borderRadius: 999, ml: "auto" }} />
                    )}

                    <Chip
                      size="small"
                      label="Read-only"
                      variant="outlined"
                      sx={{ borderRadius: 999, ml: attachedStdLoading ? 1 : "auto" }}
                    />
                  </Stack>

                  <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.25 }}>
                    These are the standards/strands already attached to this Unit (same as Teacher view). To change them, edit the Unit.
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
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.75, flexWrap: "wrap" }}>
                            <Chip size="small" label={g.standard_code} sx={{ borderRadius: 999, fontWeight: 800 }} />
                            <Typography sx={{ fontWeight: 900 }}>{g.standard_title || "Standard"}</Typography>
                          </Stack>

                          {g.standard_description ? (
                            <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650, mb: 1 }}>
                              {g.standard_description}
                            </Typography>
                          ) : null}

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

                <Paper
                  elevation={0}
                  sx={{
                    p: 2,
                    borderRadius: 3,
                    backgroundColor: "rgba(248,250,252,0.8)",
                    border: "1px solid rgba(226,232,240,0.9)",
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <FactCheckIcon fontSize="small" />
                    <Typography sx={{ fontWeight: 900 }}>Task Description</Typography>
                    <Chip size="small" label="Students will see this" variant="outlined" sx={{ borderRadius: 999, ml: "auto" }} />
                  </Stack>

                  <RichTextEditorLite
                    value={description}
                    onChange={setDescription}
                    placeholder="Explain what students must do, what to submit, and any rules. Use bullets/numbering for steps."
                    disabled={saving || isReadOnly}
                    minHeight={170}
                    pasteLinesAsBullets
                  />

                  <FormHelperText sx={{ mt: 0.75 }}>Tip: Use Tab / Shift+Tab to indent/outdent bullet points.</FormHelperText>

                  <Divider sx={{ my: 2 }} />

                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={allowDropboxSubmission}
                        onChange={(e) => setAllowDropboxSubmission(e.target.checked)}
                        disabled={isReadOnly}
                      />
                    }
                    label="Allow Dropbox submission (students will submit a file)"
                  />
                </Paper>

                {taskId ? (
                  <Paper
                    elevation={0}
                    sx={{
                      p: 2,
                      borderRadius: 3,
                      backgroundColor: "rgba(248,250,252,0.8)",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack spacing={1.5}>
                      <Stack
                        direction={{ xs: "column", md: "row" }}
                        spacing={1.25}
                        alignItems={{ xs: "stretch", md: "center" }}
                        justifyContent="space-between"
                      >
                        <Stack spacing={0.25}>
                          <Typography sx={{ fontWeight: 900, letterSpacing: "-0.02em" }}>Student Submissions</Typography>
                          <Typography variant="body2" sx={{ color: "text.secondary", fontWeight: 650 }}>
                            Open files (uses signed URLs first) and edit grades + feedback.
                          </Typography>
                        </Stack>

                        <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap" }}>
                          <Chip
                            size="small"
                            label={`${submittedCount}/${subStudents.length} submitted`}
                            variant="outlined"
                            sx={{ borderRadius: 999, fontWeight: 800, bgcolor: "#fff" }}
                          />
                          <Chip
                            size="small"
                            label={`Task weight: ${Number(taskWeightForGradebook).toFixed(2)}`}
                            variant="outlined"
                            sx={{ borderRadius: 999, fontWeight: 800, bgcolor: "#fff" }}
                          />
                          <Tooltip title="Reload submissions">
                            <span>
                              <IconButton
                                size="small"
                                onClick={loadSchoolAdminSubmissions}
                                disabled={!token || subLoading}
                                sx={{
                                  width: 38,
                                  height: 38,
                                  borderRadius: 999,
                                  border: "1px solid rgba(226,232,240,0.9)",
                                  backgroundColor: "#fff",
                                  "&:hover": { backgroundColor: "rgba(15,23,42,0.04)" },
                                }}
                              >
                                {subLoading ? <CircularProgress size={18} /> : <RefreshIcon fontSize="small" />}
                              </IconButton>
                            </span>
                          </Tooltip>
                        </Stack>
                      </Stack>

                      {!allowDropboxSubmission ? (
                        <Alert severity="info" sx={{ borderRadius: 3 }}>
                          Dropbox submission is disabled for this task. Students may not have files to submit.
                        </Alert>
                      ) : null}

                      {subError ? (
                        <Alert severity="warning" sx={{ borderRadius: 3 }}>
                          {subError}
                        </Alert>
                      ) : null}

                      <Stack
                        direction={{ xs: "column", md: "row" }}
                        spacing={1.25}
                        alignItems={{ xs: "stretch", md: "center" }}
                      >
                        <TextField
                          size="small"
                          placeholder="Search student…"
                          value={studentSearch}
                          onChange={(e) => setStudentSearch(e.target.value)}
                          InputProps={{
                            startAdornment: (
                              <InputAdornment position="start">
                                <SearchIcon fontSize="small" />
                              </InputAdornment>
                            ),
                          }}
                          sx={{
                            flex: 1,
                            minWidth: 240,
                            "& .MuiInputBase-root": { borderRadius: 3, fontWeight: 650 },
                          }}
                        />

                        <TextField
                          size="small"
                          select
                          label="Status"
                          value={statusFilter}
                          onChange={(e) => setStatusFilter(e.target.value)}
                          InputLabelProps={{ shrink: true }}
                          sx={{
                            minWidth: 200,
                            "& .MuiInputBase-root": { borderRadius: 3, fontWeight: 650 },
                          }}
                          SelectProps={{ IconComponent: FilterAltIcon }}
                        >
                          <MenuItem value="ALL">ALL</MenuItem>
                          <MenuItem value="SUBMITTED">SUBMITTED</MenuItem>
                          <MenuItem value="WAITING">WAITING</MenuItem>
                          <MenuItem value="EARLY">EARLY</MenuItem>
                          <MenuItem value="ON TIME">ON TIME</MenuItem>
                          <MenuItem value="LATE">LATE</MenuItem>
                        </TextField>
                      </Stack>

                      {subLoading ? (
                        <Alert severity="info" sx={{ borderRadius: 3 }}>
                          Loading submissions…
                        </Alert>
                      ) : !filteredSubmissionStudents.length ? (
                        <Alert severity="info" sx={{ borderRadius: 3 }}>
                          No students match your filters.
                        </Alert>
                      ) : (
                        <Stack spacing={1.25}>
                          {pagedSubmissionStudents.map((s) => (
                            <StudentSubmissionCardSchoolAdmin
                              key={s.student_id}
                              token={token}
                              taskId={taskId}
                              student={s}
                              dueAt={dueAtIso}
                              taskWeight={taskWeightForGradebook}
                              onOpenAttempts={openAttempts}
                              onAfterGradeSaved={onAfterGradeSaved}
                            />
                          ))}

                          <TablePagination
                            component="div"
                            count={filteredSubmissionStudents.length}
                            page={subPage}
                            onPageChange={(_, p) => setSubPage(p)}
                            rowsPerPage={subRowsPerPage}
                            onRowsPerPageChange={(e) => {
                              const v = Number(e.target.value);
                              setSubRowsPerPage(Number.isFinite(v) && v > 0 ? v : 8);
                              setSubPage(0);
                            }}
                            rowsPerPageOptions={[5, 8, 10, 20]}
                            sx={{
                              borderRadius: 3,
                              border: "1px solid rgba(226,232,240,0.9)",
                              backgroundColor: "#fff",
                              "& .MuiTablePagination-toolbar": { px: 1.5 },
                            }}
                          />
                        </Stack>
                      )}
                    </Stack>
                  </Paper>
                ) : null}

                <Stack
                  direction={{ xs: "column", md: "row" }}
                  spacing={1.5}
                  alignItems={{ xs: "stretch", md: "center" }}
                  justifyContent="flex-end"
                >
                  <Button variant="outlined" sx={{ borderRadius: 999 }} onClick={backTarget} disabled={saving}>
                    Cancel
                  </Button>

                  <Button
                    variant="contained"
                    color="success"
                    startIcon={saving ? <CircularProgress size={18} /> : taskId ? <SaveIcon /> : <AddTaskIcon />}
                    sx={{ borderRadius: 999, px: 3 }}
                    onClick={handleSave}
                    disabled={
                      saving ||
                      (!taskId && (!selectedClassId || !unitId)) ||
                      !unitId ||
                      weightHasError ||
                      (taskId && isReadOnly)
                    }
                  >
                    {saving ? "Saving…" : taskId ? "Save Changes" : "Create Task"}
                  </Button>
                </Stack>

                {taskId && isReadOnly ? (
                  <Alert severity="info">
                    This task is currently in read-only mode. Click <b>Edit</b> to make changes.
                  </Alert>
                ) : null}

                {taskId && !taskLoaded ? <Alert severity="info">Loading task…</Alert> : null}
              </Stack>
            </Paper>
          </Box>
        </Box>
      </Box>

      <AttemptsDialogSchoolAdmin
        token={token}
        open={attemptsOpen}
        onClose={() => setAttemptsOpen(false)}
        student={attemptsStudent}
        dueAt={dueAtIso}
      />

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
