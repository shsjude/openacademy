// C:\Users\otunb\openacademy\client\src\pages\teacher\TeacherTaskReadPage.jsx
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
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  TablePagination,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import {
  Accordion,
  AccordionSummary,
  AccordionDetails,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";

import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HistoryToggleOffIcon from "@mui/icons-material/HistoryToggleOff";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EditIcon from "@mui/icons-material/Edit";
import SaveIcon from "@mui/icons-material/Save";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import DownloadIcon from "@mui/icons-material/Download";
import DescriptionIcon from "@mui/icons-material/Description";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import RefreshIcon from "@mui/icons-material/Refresh";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import HighlightAltIcon from "@mui/icons-material/HighlightAlt";
import VisibilityIcon from "@mui/icons-material/Visibility";
import SearchIcon from "@mui/icons-material/Search";
import FilterAltIcon from "@mui/icons-material/FilterAlt";
import CloseIcon from "@mui/icons-material/Close";
import ListAltIcon from "@mui/icons-material/ListAlt";
import CancelIcon from "@mui/icons-material/Cancel";
import ChatBubbleOutlineIcon from "@mui/icons-material/ChatBubbleOutline";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import TaskAltRoundedIcon from "@mui/icons-material/TaskAltRounded";
import CloudDownloadRoundedIcon from "@mui/icons-material/CloudDownloadRounded";
import PictureAsPdfRoundedIcon from "@mui/icons-material/PictureAsPdfRounded";
import DescriptionRoundedIcon from "@mui/icons-material/DescriptionRounded";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";

import TeacherTopBar from "../../components/TeacherTopBar";
import TeacherSidebar from "../../components/TeacherSidebar";
import RichTextEditorLite from "../../components/RichTextEditorLite";

import PdfReviewCenterDialog from "./PdfReviewCenterDialog";

/* =========================
   Config + shared styles
   ========================= */
const BRAND_NAME = "SkoolHarbor";
const API_BASE =
  (typeof process !== "undefined" &&
    process.env &&
    process.env.REACT_APP_API_URL) ||
  (typeof process !== "undefined" &&
    process.env &&
    process.env.REACT_APP_API_BASE_URL) ||
  "http://localhost:3001";

/**
 * ✅ Typography polish (no logic changes)
 * - Inter first, then clean system fallbacks
 * - We avoid ultra-heavy weights (950/980) that look “cartoonish” on many Windows setups.
 */
const APP_FONT =
  "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, 'Apple Color Emoji','Segoe UI Emoji'";

const FW = {
  regular: 500,
  medium: 560,
  semibold: 650,
  bold: 720,
  heavy: 780,
};

const CARD_SX = {
  p: { xs: 2, md: 2.5 },
  borderRadius: 3,
  backgroundColor: "#ffffff",
  border: "1px solid rgba(226,232,240,0.9)",
  boxShadow: "0 10px 30px rgba(2,6,23,0.04)",
};

const SUBCARD_SX = {
  p: { xs: 1.5, md: 2 },
  borderRadius: 3,
  backgroundColor: "rgba(248,250,252,0.85)",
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

const PILL_BTN_SX = {
  borderRadius: 999,
  textTransform: "none",
  fontWeight: FW.bold,
  letterSpacing: "-0.01em",
};

const MODAL_PAPER_SX = {
  borderRadius: 4,
  border: "1px solid rgba(226,232,240,0.9)",
  boxShadow: "0 30px 90px rgba(2,6,23,0.18)",
  overflow: "hidden",
  backgroundImage:
    "radial-gradient(900px 220px at 12% 0%, rgba(59,130,246,0.10), transparent 70%), radial-gradient(900px 220px at 88% 0%, rgba(99,102,241,0.08), transparent 70%)",
};

const MODAL_TITLE_SX = {
  px: 2.25,
  py: 1.6,
  display: "flex",
  alignItems: "center",
  gap: 1.25,
  borderBottom: "1px solid rgba(226,232,240,0.9)",
  backgroundColor: "rgba(255,255,255,0.86)",
  backdropFilter: "blur(8px)",
};

const MODAL_ACTIONS_SX = {
  px: 2.25,
  py: 1.4,
  borderTop: "1px solid rgba(226,232,240,0.9)",
  backgroundColor: "rgba(248,250,252,0.85)",
};

const MODAL_ICON_WRAP_SX = {
  width: 38,
  height: 38,
  borderRadius: 12,
  display: "grid",
  placeItems: "center",
  border: "1px solid rgba(226,232,240,0.9)",
  backgroundColor: "#fff",
};

const KICKER_SX = {
  color: "text.secondary",
  fontWeight: FW.bold,
  letterSpacing: "0.10em",
  textTransform: "uppercase",
};

/* =========================
   Tiny helpers
   ========================= */
function safeText(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return String(v);
}
function isoToDateValue(v) {
  if (!v) return "";
  return String(v).slice(0, 10);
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
    return { bgcolor: "#22c55e", color: "white", fontWeight: FW.bold };
  if (s === "LATE")
    return { bgcolor: "#ef4444", color: "white", fontWeight: FW.bold };
  if (s === "ON TIME" || s === "ON_TIME")
    return { bgcolor: "#3b82f6", color: "white", fontWeight: FW.bold };
  if (s === "SUBMITTED")
    return { bgcolor: "#6366f1", color: "white", fontWeight: FW.bold };
  return { bgcolor: "#64748b", color: "white", fontWeight: FW.bold };
}

/* =========================
   Grade helpers (NEW)
   ========================= */
function toNum(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
}
function clamp(n, lo, hi) {
  if (n === null || n === undefined) return n;
  return Math.max(lo, Math.min(hi, n));
}
function weightNumSafe(v) {
  const n = toNum(v);
  if (n === null) return 1;
  if (!Number.isFinite(n) || n <= 0) return 1;
  return n;
}
function computeWeightedPoints(scoreRaw100, weightVal) {
  const s = toNum(scoreRaw100);
  if (s === null) return null;
  const w = weightNumSafe(weightVal);
  const pct = clamp(s, 0, 100) / 100;
  const points = pct * w;
  return Number.isFinite(points) ? points : null;
}
function fmt2(n) {
  const x = toNum(n);
  if (x === null) return "";
  return (Math.round(x * 100) / 100).toFixed(2);
}

/* =========================
   URL normalization + auth-aware fetch
   ========================= */
function isAbsoluteUrl(u) {
  return /^https?:\/\//i.test(String(u || ""));
}
function normalizeUrl(u) {
  const s = String(u || "").trim();
  if (!s) return "";
  if (isAbsoluteUrl(s)) return s;
  if (s.startsWith("/")) return `${API_BASE}${s}`;
  return `${API_BASE}/${s}`;
}
function shouldSendAuthHeader(url) {
  const u = String(url || "");
  if (!u) return false;
  const abs = normalizeUrl(u);
  return abs.startsWith(String(API_BASE).replace(/\/+$/, "") + "/");
}

/* =========================
   File helpers
   ========================= */
function getFileUrls(f) {
  const open =
    safeText(f?.file_open_url || "") ||
    safeText(f?.open_url || "") ||
    safeText(f?.url_open || "") ||
    "";
  const download =
    safeText(f?.file_download_url || "") ||
    safeText(f?.download_url || "") ||
    safeText(f?.url_download || "") ||
    "";
  const proxy =
    safeText(f?.proxy_url || "") ||
    safeText(f?.file_proxy_url || "") ||
    safeText(f?.proxy_open_url || "") ||
    safeText(f?.open_proxy_url || "") ||
    safeText(f?.proxy || "") ||
    "";
  const legacy = safeText(f?.file_url || f?.url || "");
  return {
    open_url: open || legacy || download || proxy,
    download_url: download || legacy || open || proxy,
    proxy_url: proxy || "",
    legacy_url: legacy || open || download || proxy,
    content_type: safeText(f?.content_type || ""),
    file_key: safeText(f?.file_key || f?.s3_key || f?.key || ""),
  };
}
function getFileName(f, fallback) {
  const n = safeText(f?.file_name || f?.name || "");
  return n || fallback || "File";
}
function guessExt(name = "") {
  const n = String(name || "");
  const idx = n.lastIndexOf(".");
  if (idx === -1) return "";
  return n.slice(idx + 1).toLowerCase();
}
function isPdfLike({ contentType, name }) {
  const ct = String(contentType || "").toLowerCase();
  const ext = guessExt(name);
  return ct.includes("pdf") || ext === "pdf";
}
function isDocxLike({ contentType, name }) {
  const ct = String(contentType || "").toLowerCase();
  const ext = guessExt(name);
  return (
    ext === "docx" ||
    ct.includes("officedocument.wordprocessingml.document") ||
    ct.includes("application/msword") ||
    ct.includes("word")
  );
}
function openInNewTab(url) {
  if (!url) return;
  try {
    window.open(url, "_blank", "noopener,noreferrer");
  } catch {
    window.location.href = url;
  }
}

/* =========================
   ✅ ArrayBuffer detachment fix helpers
   ========================= */
function toU8Copy(input) {
  if (!input) return null;
  try {
    if (input instanceof Uint8Array) return new Uint8Array(input);
    if (input instanceof ArrayBuffer) return new Uint8Array(input.slice(0));
    if (ArrayBuffer.isView(input) && input.buffer)
      return new Uint8Array(input.buffer.slice(0));
  } catch {
    // ignore
  }
  return null;
}

/* =========================
   API helpers
   ========================= */
async function fetchPdfBytes({ url, authHeaders }) {
  const abs = normalizeUrl(url);
  if (!abs) throw new Error("Missing PDF URL");
  const headers =
    shouldSendAuthHeader(abs) && authHeaders ? authHeaders : undefined;

  const res = await fetch(abs, { headers, cache: "no-store" });
  const ct = res.headers.get("content-type") || "";
  if (!res.ok) {
    const maybe = await readJsonSafe(res);
    const msg =
      maybe?.error || maybe?.message || `PDF fetch failed (${res.status})`;
    throw new Error(msg);
  }

  const buf = await res.arrayBuffer();
  const u8 = toU8Copy(buf);
  if (!u8 || !u8.byteLength) throw new Error("Empty PDF bytes");

  const headLen = Math.min(12, u8.byteLength);
  const head = Array.from(u8.slice(0, headLen))
    .map((b) => String.fromCharCode(b))
    .join("");
  if (!head.startsWith("%PDF")) {
    throw new Error(
      `Backend did not return PDF bytes. content-type="${ct}". head="${head}"`
    );
  }

  return u8;
}

/** ✅ Multiple submissions endpoint:
 * GET /teacher/tasks/:taskId/submissions/all
 */
async function fetchTaskSubmissions({ authHeaders, taskId }) {
  if (!authHeaders || !taskId) return [];
  try {
    const res = await fetch(
      `${API_BASE}/teacher/tasks/${encodeURIComponent(taskId)}/submissions/all`,
      {
        headers: authHeaders,
        cache: "no-store",
      }
    );
    const data = await readJsonSafe(res);
    if (!res.ok) {
      // fallback older endpoint if exists
      try {
        const res2 = await fetch(
          `${API_BASE}/teacher/tasks/${encodeURIComponent(taskId)}/submissions`,
          {
            headers: authHeaders,
            cache: "no-store",
          }
        );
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

async function fetchRosterFromAttendance({ authHeaders, sectionId, date }) {
  if (!authHeaders || !sectionId)
    return { students: [], error: "", isClassDay: true };
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  const res = await fetch(
    `${API_BASE}/teacher/classes/${encodeURIComponent(
      sectionId
    )}/attendance?${params.toString()}`,
    {
      headers: authHeaders,
      cache: "no-store",
    }
  );
  const data = await readJsonSafe(res);
  if (data?.is_class_day === false)
    return { students: [], error: "", isClassDay: false };
  if (!res.ok) throw new Error(data?.error || "Failed to load class roster");
  return {
    students: Array.isArray(data?.students) ? data.students : [],
    error: "",
    isClassDay: true,
  };
}
async function fetchRosterAlways({ authHeaders, sectionId }) {
  if (!authHeaders || !sectionId) return [];
  const res = await fetch(
    `${API_BASE}/teacher/classes/${encodeURIComponent(sectionId)}/roster`,
    {
      headers: authHeaders,
      cache: "no-store",
    }
  );
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(data?.error || "Failed to load roster");
  return Array.isArray(data?.students) ? data.students : [];
}

/* =========================
   ✅ Feedback + Grade bundle (NEW)
   - One call hydrates both feedback + score_raw(/100)
   ========================= */
async function fetchGradeBundleForSubmission({ authHeaders, submissionId }) {
  const empty = { feedback: "", score_raw: null, score_scaled: null };
  if (!authHeaders || !submissionId) return empty;

  const urlA = `${API_BASE}/teacher/submissions/${encodeURIComponent(
    submissionId
  )}/feedback`;
  const urlB = `${API_BASE}/teacher/submissions/${encodeURIComponent(
    submissionId
  )}`;

  const tryGet = async (url) => {
    const res = await fetch(url, { headers: authHeaders, cache: "no-store" });
    const data = await readJsonSafe(res);
    if (!res.ok)
      throw new Error(
        data?.error || data?.message || `Failed to load (HTTP ${res.status})`
      );
    const grade = data?.grade || data?.grades || data?.item?.grade || null;
    const fb = safeText(
      grade?.feedback ?? grade?.notes ?? grade?.teacher_feedback ?? ""
    ).trim();
    const sr = grade?.score_raw ?? grade?.score ?? grade?.scoreRaw ?? null;
    const ss =
      grade?.score_scaled ?? grade?.scaled ?? grade?.scoreScaled ?? null;
    return { feedback: fb, score_raw: sr, score_scaled: ss };
  };

  try {
    return await tryGet(urlA);
  } catch (e1) {
    try {
      return await tryGet(urlB);
    } catch (e2) {
      // eslint-disable-next-line no-console
      console.warn(
        "[GRADE_BUNDLE][GET] failed",
        submissionId,
        e2?.message || e2
      );
      return empty;
    }
  }
}

/* =========================
   Standards + strands grouping
   ========================= */
function groupStandards(standardsRows = []) {
  const map = new Map();
  for (const r of Array.isArray(standardsRows) ? standardsRows : []) {
    const sc = safeText(r?.standard_code || "").trim() || "UNKNOWN";
    if (!map.has(sc))
      map.set(sc, {
        standard_code: sc,
        standard_title: safeText(r?.standard_title || "").trim(),
        standard_description: safeText(r?.standard_description || "").trim(),
        strands: [],
      });

    if (r?.strand_code)
      map.get(sc).strands.push({
        strand_code: safeText(r?.strand_code || "").trim(),
        strand_title: safeText(r?.strand_title || "").trim(),
        strand_description: safeText(r?.strand_description || "").trim(), // ✅ ADD THIS
      });
  }
  return Array.from(map.values());
}

/* =========================
   Attempts dialog (all attempts)
   ========================= */
function AttemptsDialog({
  open,
  onClose,
  student,
  attempts,
  dueAt,
  onOpenFile,
  onDownloadFile,
}) {
  const studentName = student?.displayName || "Student";
  const count = attempts?.length || 0;

  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL"); // ALL | PDF | DOCX | OTHER
  const [expanded, setExpanded] = useState(false); // panel id or false

  useEffect(() => {
    if (!open) return;
    setQ("");
    setTypeFilter("ALL");
    setExpanded(false);
  }, [open]);

  const normalized = useMemo(() => {
    const list = Array.isArray(attempts) ? attempts : [];

    const norm = list.map((att, idx) => {
      const submittedAt = att?.submitted_at || null;
      const files = Array.isArray(att?.files) ? att.files : [];
      const submissionId = att?.submission_id || null;
      const status = computeSubmissionStatus({ submittedAt, dueAt });

      const files2 = files.map((f, fIdx) => {
        const fname = getFileName(f, `File ${fIdx + 1}`);
        const urls = getFileUrls(f);
        const openUrl = normalizeUrl(
          urls.open_url || urls.download_url || urls.legacy_url || ""
        );
        const ct = urls.content_type || "";
        const pdfOk = isPdfLike({ contentType: ct, name: fname });
        const docxOk = isDocxLike({ contentType: ct, name: fname });

        const kind = pdfOk ? "PDF" : docxOk ? "DOCX" : "OTHER";
        return {
          f,
          fname,
          openUrl,
          contentType: ct,
          pdfOk,
          docxOk,
          kind,
        };
      });

      const labelNo = list.length - idx;

      return {
        idx,
        labelNo,
        submissionId,
        submittedAt,
        status,
        files: files2,
      };
    });

    const query = String(q || "")
      .trim()
      .toLowerCase();

    const filtered = norm.filter((a) => {
      const typeOk =
        typeFilter === "ALL"
          ? true
          : typeFilter === "OTHER"
          ? a.files.some((x) => x.kind === "OTHER")
          : a.files.some((x) => x.kind === typeFilter);

      const queryOk =
        !query ||
        a.files.some((x) =>
          String(x.fname || "")
            .toLowerCase()
            .includes(query)
        ) ||
        String(a.status || "")
          .toLowerCase()
          .includes(query) ||
        String(a.submittedAt || "")
          .toLowerCase()
          .includes(query);

      return typeOk && queryOk;
    });

    return filtered;
  }, [attempts, dueAt, q, typeFilter]);

  const totals = useMemo(() => {
    const all = Array.isArray(attempts) ? attempts : [];
    let pdf = 0,
      docx = 0,
      other = 0;

    for (const att of all) {
      const files = Array.isArray(att?.files) ? att.files : [];
      for (const f of files) {
        const fname = getFileName(f, "File");
        const ct = safeText(getFileUrls(f)?.content_type || "");
        if (isPdfLike({ contentType: ct, name: fname })) pdf += 1;
        else if (isDocxLike({ contentType: ct, name: fname })) docx += 1;
        else other += 1;
      }
    }
    return { pdf, docx, other, allAttempts: all.length };
  }, [attempts]);

  const headerHint = useMemo(() => {
    if (!count) return "No submissions yet.";
    return `${count} attempt${count === 1 ? "" : "s"} • Latest-first`;
  }, [count]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="md"
      PaperProps={{ sx: MODAL_PAPER_SX }}
      slotProps={{
        backdrop: {
          sx: {
            backgroundColor: "rgba(2,6,23,0.55)",
            backdropFilter: "blur(6px)",
          },
        },
      }}
    >
      <DialogTitle
        sx={{
          ...MODAL_TITLE_SX,
          position: "sticky",
          top: 0,
          zIndex: 2,
        }}
      >
        <Box sx={MODAL_ICON_WRAP_SX}>
          <HistoryToggleOffIcon fontSize="small" />
        </Box>

        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography
            sx={{
              fontWeight: FW.heavy,
              letterSpacing: "-0.02em",
              lineHeight: 1.15,
            }}
            noWrap
          >
            Submission History
          </Typography>
          <Typography
            variant="body2"
            sx={{ color: "text.secondary", mt: 0.35, fontWeight: FW.medium }}
            noWrap
          >
            {studentName} • {headerHint}
          </Typography>
        </Box>

        <Chip
          size="small"
          label="Annotate burns into PDF"
          variant="outlined"
          sx={{
            borderRadius: 999,
            fontWeight: FW.semibold,
            bgcolor: "rgba(255,255,255,0.75)",
          }}
        />

        <IconButton
          onClick={onClose}
          sx={{ ...ICON_BTN_SX, width: 38, height: 38 }}
          size="small"
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ pt: 2, pb: 2.25 }}>
        <Stack spacing={1.25} sx={{ mb: 1.75 }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1}
            alignItems={{ xs: "stretch", sm: "center" }}
          >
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
                "& .MuiInputBase-root": {
                  borderRadius: 3,
                  fontWeight: FW.medium,
                },
                "& .MuiInputLabel-root": { fontWeight: FW.semibold },
              }}
            />

            <ToggleButtonGroup
              size="small"
              value={typeFilter}
              exclusive
              onChange={(_, v) => v && setTypeFilter(v)}
              sx={{
                "& .MuiToggleButton-root": {
                  borderRadius: 999,
                  px: 1.25,
                  textTransform: "none",
                  fontWeight: FW.semibold,
                  letterSpacing: "-0.01em",
                },
              }}
            >
              <ToggleButton value="ALL">All</ToggleButton>
              <ToggleButton value="PDF">PDF ({totals.pdf})</ToggleButton>
              <ToggleButton value="DOCX">DOCX ({totals.docx})</ToggleButton>
              <ToggleButton value="OTHER">Other ({totals.other})</ToggleButton>
            </ToggleButtonGroup>
          </Stack>

          {count > 0 && (
            <Alert
              severity="info"
              icon={<TaskAltRoundedIcon fontSize="small" />}
              sx={{
                borderRadius: 3,
                border: "1px solid rgba(226,232,240,0.9)",
                bgcolor: "rgba(99,102,241,0.06)",
                "& .MuiAlert-message": { fontWeight: FW.medium },
              }}
            >
              Click an attempt to expand. Use <b>Annotate</b> to burn notes into
              PDFs. Downloads always use the signed URL.
            </Alert>
          )}
        </Stack>

        {!count ? (
          <Alert
            severity="info"
            sx={{
              borderRadius: 3,
              border: "1px solid rgba(226,232,240,0.9)",
              bgcolor: "rgba(59,130,246,0.08)",
              "& .MuiAlert-message": { fontWeight: FW.medium },
            }}
          >
            No submissions yet.
          </Alert>
        ) : !normalized.length ? (
          <Alert
            severity="info"
            sx={{
              borderRadius: 3,
              border: "1px solid rgba(226,232,240,0.9)",
              bgcolor: "rgba(59,130,246,0.08)",
              "& .MuiAlert-message": { fontWeight: FW.medium },
            }}
          >
            No attempts match your filters.
          </Alert>
        ) : (
          <Stack spacing={1.1}>
            {normalized.map((att) => {
              const panelId = `attempt-${att.submissionId || att.idx}`;
              const status = att.status;
              const statusSx = statusChipSx(status);

              const leftStripe =
                String(status || "").toUpperCase() === "LATE"
                  ? "rgba(239,68,68,0.70)"
                  : String(status || "").toUpperCase() === "WAITING"
                  ? "rgba(100,116,139,0.70)"
                  : String(status || "").toUpperCase() === "EARLY"
                  ? "rgba(34,197,94,0.70)"
                  : "rgba(59,130,246,0.70)";

              const firstFile = att.files?.[0] || null;
              const firstIcon = firstFile?.pdfOk ? (
                <PictureAsPdfRoundedIcon fontSize="small" />
              ) : firstFile?.docxOk ? (
                <DescriptionRoundedIcon fontSize="small" />
              ) : (
                <InsertDriveFileIcon fontSize="small" />
              );
              const firstType = firstFile?.pdfOk
                ? "PDF"
                : firstFile?.docxOk
                ? "DOCX"
                : firstFile
                ? "FILE"
                : "";
              const firstName = firstFile?.fname || "";

              return (
                <Accordion
                  key={panelId}
                  expanded={expanded === panelId}
                  onChange={(_, isExp) => setExpanded(isExp ? panelId : false)}
                  elevation={0}
                  sx={{
                    borderRadius: 3,
                    overflow: "hidden",
                    border: "1px solid rgba(226,232,240,0.9)",
                    boxShadow: "0 12px 30px rgba(2,6,23,0.05)",
                    "&:before": { display: "none" },
                  }}
                >
                  <AccordionSummary
                    expandIcon={<ExpandMoreIcon />}
                    sx={{
                      backgroundColor: "rgba(248,250,252,0.85)",
                      px: 1.5,
                      py: 0.9,
                      position: "relative",
                      "&:hover": { backgroundColor: "rgba(241,245,249,0.9)" },
                      "&:before": {
                        content: '""',
                        position: "absolute",
                        left: 0,
                        top: 0,
                        bottom: 0,
                        width: 6,
                        backgroundColor: leftStripe,
                      },
                      "& .MuiAccordionSummary-content": { my: 0.25 },
                    }}
                  >
                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      spacing={1.05}
                      alignItems={{ xs: "flex-start", sm: "center" }}
                      justifyContent="space-between"
                      sx={{ width: "100%", minWidth: 0 }}
                    >
                      <Stack
                        direction="row"
                        spacing={1}
                        alignItems="center"
                        sx={{ flexWrap: "wrap", minWidth: 0, flex: 1 }}
                      >
                        <Chip
                          size="small"
                          label={`Attempt ${att.labelNo}`}
                          sx={{ borderRadius: 999, fontWeight: FW.semibold }}
                          variant="outlined"
                        />
                        <Chip
                          size="small"
                          label={status}
                          sx={{ borderRadius: 999, ...statusSx }}
                        />
                        <Chip
                          size="small"
                          icon={<AccessTimeIcon fontSize="small" />}
                          label={
                            att.submittedAt
                              ? formatDateTime(att.submittedAt)
                              : "Submitted"
                          }
                          variant="outlined"
                          sx={{ borderRadius: 999, fontWeight: FW.semibold }}
                        />
                        <Chip
                          size="small"
                          label={`${att.files.length} file${
                            att.files.length === 1 ? "" : "s"
                          }`}
                          variant="outlined"
                          sx={{ borderRadius: 999, fontWeight: FW.semibold }}
                        />

                        {firstFile ? (
                          <Box
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 0.9,
                              minWidth: 0,
                              flex: 1,
                              ml: { xs: 0, sm: 0.5 },
                              px: 1,
                              py: 0.55,
                              borderRadius: 999,
                              border: "1px solid rgba(226,232,240,0.9)",
                              bgcolor: "rgba(255,255,255,0.72)",
                            }}
                          >
                            <Box
                              sx={{
                                width: 28,
                                height: 28,
                                borderRadius: 999,
                                display: "grid",
                                placeItems: "center",
                                border: "1px solid rgba(226,232,240,0.9)",
                                bgcolor: "#fff",
                                flex: "0 0 auto",
                              }}
                            >
                              {firstIcon}
                            </Box>
                            <Typography
                              variant="body2"
                              sx={{
                                fontWeight: FW.semibold,
                                letterSpacing: "-0.01em",
                                minWidth: 0,
                                flex: 1,
                              }}
                              noWrap
                              title={firstName}
                            >
                              {firstName}
                            </Typography>
                            <Chip
                              size="small"
                              label={firstType}
                              variant="outlined"
                              sx={{
                                borderRadius: 999,
                                fontWeight: FW.semibold,
                                bgcolor: "rgba(248,250,252,0.9)",
                              }}
                            />
                          </Box>
                        ) : null}
                      </Stack>

                      <Typography
                        variant="caption"
                        sx={{
                          color: "text.secondary",
                          fontWeight: FW.semibold,
                        }}
                      >
                        {att.submissionId
                          ? `ID: ${String(att.submissionId).slice(0, 8)}…`
                          : "—"}
                      </Typography>
                    </Stack>
                  </AccordionSummary>

                  <AccordionDetails sx={{ pt: 1.25, pb: 1.5 }}>
                    {att.files.length ? (
                      <List
                        dense
                        disablePadding
                        sx={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 0.75,
                        }}
                      >
                        {att.files.map((x, fIdx) => {
                          const typeIcon = x.pdfOk ? (
                            <PictureAsPdfRoundedIcon fontSize="small" />
                          ) : x.docxOk ? (
                            <DescriptionRoundedIcon fontSize="small" />
                          ) : (
                            <InsertDriveFileIcon fontSize="small" />
                          );

                          const typeLabel = x.pdfOk
                            ? "PDF"
                            : x.docxOk
                            ? "DOCX"
                            : "FILE";

                          return (
                            <ListItem
                              key={`${panelId}-f-${fIdx}`}
                              sx={{
                                borderRadius: 2.5,
                                border: "1px solid rgba(226,232,240,0.9)",
                                backgroundColor: "rgba(248,250,252,0.75)",
                                px: 1.25,
                                py: 1,
                              }}
                              secondaryAction={
                                <Stack
                                  direction="row"
                                  spacing={1}
                                  alignItems="center"
                                  sx={{ flexWrap: "wrap" }}
                                >
                                  <Tooltip
                                    title={
                                      x.pdfOk
                                        ? "Annotate (PDF)"
                                        : "Annotate requires PDF"
                                    }
                                  >
                                    <span>
                                      <Button
                                        size="small"
                                        variant="outlined"
                                        startIcon={<HighlightAltIcon />}
                                        onClick={() =>
                                          x.pdfOk &&
                                          onOpenFile({
                                            submissionId: att.submissionId,
                                            fileObj: x.f,
                                          })
                                        }
                                        disabled={!att.submissionId || !x.pdfOk}
                                        sx={PILL_BTN_SX}
                                      >
                                        Annotate
                                      </Button>
                                    </span>
                                  </Tooltip>

                                  <Button
                                    size="small"
                                    variant="contained"
                                    startIcon={
                                      x.docxOk ? (
                                        <VisibilityIcon />
                                      ) : (
                                        <OpenInNewIcon />
                                      )
                                    }
                                    onClick={() =>
                                      x.docxOk
                                        ? onOpenFile({
                                            submissionId: att.submissionId,
                                            fileObj: x.f,
                                          })
                                        : openInNewTab(x.openUrl)
                                    }
                                    disabled={!x.openUrl || !att.submissionId}
                                    sx={PILL_BTN_SX}
                                  >
                                    View
                                  </Button>

                                  <Button
                                    size="small"
                                    variant="text"
                                    startIcon={<CloudDownloadRoundedIcon />}
                                    onClick={() =>
                                      onDownloadFile(x.openUrl, x.fname)
                                    }
                                    disabled={!x.openUrl}
                                    sx={{
                                      ...PILL_BTN_SX,
                                      fontWeight: FW.semibold,
                                    }}
                                  >
                                    Download
                                  </Button>
                                </Stack>
                              }
                            >
                              <ListItemIcon sx={{ minWidth: 40 }}>
                                <Box
                                  sx={{
                                    width: 34,
                                    height: 34,
                                    ...MODAL_ICON_WRAP_SX,
                                  }}
                                >
                                  {typeIcon}
                                </Box>
                              </ListItemIcon>

                              <ListItemText
                                primary={
                                  <Typography
                                    sx={{ fontWeight: FW.bold }}
                                    noWrap
                                    title={x.fname}
                                  >
                                    {x.fname}
                                  </Typography>
                                }
                                secondary={
                                  <Stack
                                    direction="row"
                                    spacing={1}
                                    alignItems="center"
                                    sx={{ mt: 0.25, flexWrap: "wrap" }}
                                  >
                                    <Chip
                                      size="small"
                                      label={typeLabel}
                                      variant="outlined"
                                      sx={{
                                        borderRadius: 999,
                                        fontWeight: FW.semibold,
                                      }}
                                    />
                                    <Typography
                                      variant="caption"
                                      sx={{
                                        color: "text.secondary",
                                        fontWeight: FW.medium,
                                      }}
                                      noWrap
                                    >
                                      {x.pdfOk
                                        ? "Annotatable"
                                        : x.docxOk
                                        ? "Preview supported"
                                        : "Open in new tab"}
                                    </Typography>
                                  </Stack>
                                }
                              />
                            </ListItem>
                          );
                        })}
                      </List>
                    ) : (
                      <Typography
                        variant="body2"
                        sx={{ color: "text.secondary", fontWeight: FW.medium }}
                      >
                        Submitted (no file metadata)
                      </Typography>
                    )}
                  </AccordionDetails>
                </Accordion>
              );
            })}
          </Stack>
        )}
      </DialogContent>

      <DialogActions sx={MODAL_ACTIONS_SX}>
        <Button
          onClick={onClose}
          sx={PILL_BTN_SX}
          variant="outlined"
          startIcon={<CloseIcon />}
        >
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/* =========================
   Student submission card
   ✅ Now includes Grade (/100) + weighted points preview (NEW)
   ========================= */
function StudentSubmissionCard({
  row,
  onOpenLatestFile,
  onOpenAttempts,
  onDownloadLatestFile,

  feedbackValue,
  onFeedbackChange,
  savingFeedback,

  isEditingFeedback,
  onStartEditFeedback,
  onCancelEditFeedback,

  savedFeedback,

  // NEW: grade props
  gradeValue,
  savedGrade,
  onGradeChange,
  taskWeight,
  taskType,

  onSaveFeedback, // now saves BOTH feedback + grade (payload includes score_raw)
}) {
  const submissionId = row?.latestSubmissionId || null;
  const latestFiles = Array.isArray(row?.latestFiles) ? row.latestFiles : [];
  const hasSubmission = !!submissionId;

  const fileObj = latestFiles?.[0] || null;
  const fname = fileObj ? getFileName(fileObj, "File") : "";
  const urls = fileObj ? getFileUrls(fileObj) : null;
  const openUrl = urls
    ? normalizeUrl(urls.open_url || urls.download_url || urls.legacy_url || "")
    : "";
  const ct = urls ? urls.content_type || "" : "";
  const pdfOk = fileObj ? isPdfLike({ contentType: ct, name: fname }) : false;
  const docxOk = fileObj ? isDocxLike({ contentType: ct, name: fname }) : false;

  const hasFeedbackSaved = !!String(savedFeedback || "").trim();

  const savedScoreNum = toNum(savedGrade);
  const hasGradeSaved = savedScoreNum !== null;

  const draftScoreNum = toNum(gradeValue);
  const hasDraftGrade = draftScoreNum !== null;

  const hasAnyText = !!String(feedbackValue || "").trim();

  // lock if ANY saved exists and not currently editing
  const readOnly = (hasFeedbackSaved || hasGradeSaved) && !isEditingFeedback;

  const weightV = weightNumSafe(taskWeight);
  const weightedPoints = computeWeightedPoints(draftScoreNum, weightV);
  const weightedPointsSaved = computeWeightedPoints(savedScoreNum, weightV);

  const fileTypeChip = pdfOk ? (
    <Chip
      size="small"
      icon={<PictureAsPdfRoundedIcon fontSize="small" />}
      label="PDF"
      sx={{ borderRadius: 999, fontWeight: FW.semibold }}
    />
  ) : docxOk ? (
    <Chip
      size="small"
      icon={<DescriptionRoundedIcon fontSize="small" />}
      label="DOCX"
      sx={{ borderRadius: 999, fontWeight: FW.semibold }}
    />
  ) : (
    <Chip
      size="small"
      label="FILE"
      variant="outlined"
      sx={{ borderRadius: 999, fontWeight: FW.semibold }}
    />
  );

  const gradeChipLabel = hasGradeSaved
    ? `Graded: ${fmt2(savedScoreNum)}/100`
    : "Not graded";
  const weightChipLabel =
    String(taskType || "").toUpperCase() === "SUMMATIVE"
      ? `Weight (Summative): ${fmt2(weightV)}`
      : `Weight: ${fmt2(weightV)}`;

  return (
    <Paper
      elevation={0}
      sx={{
        borderRadius: 3.25,
        border: "1px solid rgba(226,232,240,0.9)",
        backgroundColor: "#fff",
        overflow: "hidden",
        boxShadow: "0 14px 40px rgba(2,6,23,0.06)",
      }}
    >
      <Box sx={{ p: { xs: 1.75, md: 2.25 } }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1.5}
          alignItems={{ xs: "stretch", sm: "center" }}
        >
          <Stack
            direction="row"
            spacing={1.1}
            alignItems="center"
            sx={{ minWidth: 0, flex: 1 }}
          >
            <Avatar
              src={row.avatar || ""}
              alt={row.displayName}
              sx={{ width: 40, height: 40 }}
            >
              {String(row.displayName || "S")
                .slice(0, 1)
                .toUpperCase()}
            </Avatar>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography
                sx={{ fontWeight: FW.heavy, letterSpacing: "-0.02em" }}
                noWrap
                title={row.displayName}
              >
                {row.displayName}
              </Typography>
              <Stack
                direction="row"
                spacing={0.75}
                alignItems="center"
                sx={{ mt: 0.55, flexWrap: "wrap" }}
              >
                <Chip
                  size="small"
                  label={row.status}
                  sx={{ borderRadius: 999, ...statusChipSx(row.status) }}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  sx={{ borderRadius: 999, fontWeight: FW.semibold }}
                  label={
                    row.latestSubmittedAt
                      ? `Submitted • ${formatDateTime(row.latestSubmittedAt)}`
                      : "No submission yet"
                  }
                  icon={<AccessTimeIcon fontSize="small" />}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  sx={{ borderRadius: 999, fontWeight: FW.semibold }}
                  label={`${row.attempts?.length || 0} attempt${
                    (row.attempts?.length || 0) === 1 ? "" : "s"
                  }`}
                />

                {/* NEW: grade + weight visibility */}
                <Chip
                  size="small"
                  icon={<WorkspacePremiumIcon fontSize="small" />}
                  label={gradeChipLabel}
                  sx={{
                    borderRadius: 999,
                    fontWeight: FW.semibold,
                    bgcolor: hasGradeSaved
                      ? "rgba(16,185,129,0.12)"
                      : "rgba(148,163,184,0.10)",
                    color: hasGradeSaved ? "rgb(6,95,70)" : "rgb(51,65,85)",
                    border: "1px solid rgba(226,232,240,0.9)",
                  }}
                  variant="outlined"
                />
                <Chip
                  size="small"
                  label={weightChipLabel}
                  variant="outlined"
                  sx={{
                    borderRadius: 999,
                    fontWeight: FW.semibold,
                    bgcolor: "rgba(255,255,255,0.70)",
                  }}
                />

                {(hasFeedbackSaved || hasAnyText) && (
                  <Chip
                    size="small"
                    icon={<ChatBubbleOutlineIcon fontSize="small" />}
                    label={
                      hasFeedbackSaved ? "Feedback saved" : "Feedback draft"
                    }
                    sx={{
                      borderRadius: 999,
                      fontWeight: FW.semibold,
                      bgcolor: hasFeedbackSaved
                        ? "rgba(16,185,129,0.12)"
                        : "rgba(59,130,246,0.10)",
                      color: hasFeedbackSaved
                        ? "rgb(6,95,70)"
                        : "rgb(30,64,175)",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                    variant="outlined"
                  />
                )}
              </Stack>
            </Box>
          </Stack>

          <Stack
            direction="row"
            spacing={1}
            justifyContent={{ xs: "flex-start", sm: "flex-end" }}
            alignItems="center"
          >
            <Button
              variant="outlined"
              startIcon={<ListAltIcon />}
              onClick={() => onOpenAttempts(row)}
              sx={PILL_BTN_SX}
              disabled={!row.attempts?.length}
            >
              Attempts
            </Button>
          </Stack>
        </Stack>

        <Divider sx={{ my: 1.35 }} />

        <Stack spacing={1.25}>
          <Box>
            <Typography variant="caption" sx={KICKER_SX}>
              Latest submission
            </Typography>

            <Box
              sx={{
                mt: 0.9,
                borderRadius: 3,
                border: "1px solid rgba(226,232,240,0.9)",
                backgroundColor: "rgba(248,250,252,0.75)",
                p: 1.25,
              }}
            >
              {!hasSubmission ? (
                <Typography
                  variant="body2"
                  sx={{ color: "text.secondary", fontWeight: FW.medium }}
                >
                  —
                </Typography>
              ) : !fileObj ? (
                <Typography
                  variant="body2"
                  sx={{ color: "text.secondary", fontWeight: FW.medium }}
                >
                  Submitted (no file)
                </Typography>
              ) : (
                <Stack spacing={1.15}>
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1}
                    alignItems={{ xs: "stretch", sm: "center" }}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      sx={{ minWidth: 0, flex: 1 }}
                    >
                      <Box
                        sx={{ width: 34, height: 34, ...MODAL_ICON_WRAP_SX }}
                      >
                        {pdfOk ? (
                          <PictureAsPdfRoundedIcon fontSize="small" />
                        ) : docxOk ? (
                          <DescriptionRoundedIcon fontSize="small" />
                        ) : (
                          <InsertDriveFileIcon fontSize="small" />
                        )}
                      </Box>

                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography
                          sx={{
                            fontWeight: FW.bold,
                            minWidth: 0,
                            letterSpacing: "-0.01em",
                          }}
                          noWrap
                          title={fname}
                        >
                          {fname}
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{
                            color: "text.secondary",
                            fontWeight: FW.medium,
                          }}
                          noWrap
                        >
                          {pdfOk
                            ? "PDF • Annotate available"
                            : docxOk
                            ? "DOCX • Preview available"
                            : "File"}
                        </Typography>
                      </Box>

                      {fileTypeChip}
                    </Stack>

                    <Stack
                      direction="row"
                      spacing={1}
                      justifyContent="flex-end"
                      sx={{ flexWrap: "wrap" }}
                    >
                      <Button
                        variant="contained"
                        size="small"
                        startIcon={
                          docxOk ? <VisibilityIcon /> : <OpenInNewIcon />
                        }
                        onClick={() =>
                          docxOk
                            ? onOpenLatestFile({ submissionId, fileObj })
                            : openInNewTab(openUrl)
                        }
                        disabled={!submissionId || !openUrl}
                        sx={PILL_BTN_SX}
                      >
                        View
                      </Button>

                      <Tooltip
                        title={
                          pdfOk ? "Annotate (PDF)" : "Annotate requires PDF"
                        }
                      >
                        <span>
                          <Button
                            variant="outlined"
                            size="small"
                            startIcon={<HighlightAltIcon />}
                            onClick={() =>
                              pdfOk &&
                              onOpenLatestFile({ submissionId, fileObj })
                            }
                            disabled={!submissionId || !pdfOk}
                            sx={PILL_BTN_SX}
                          >
                            Annotate
                          </Button>
                        </span>
                      </Tooltip>

                      <Button
                        variant="text"
                        size="small"
                        startIcon={<DownloadIcon />}
                        onClick={() => onDownloadLatestFile(openUrl, fname)}
                        disabled={!openUrl}
                        sx={{ ...PILL_BTN_SX, fontWeight: FW.semibold }}
                      >
                        Download
                      </Button>
                    </Stack>
                  </Stack>

                  {/* Grade + Feedback */}
                  <Box
                    sx={{
                      borderRadius: 3,
                      border: "1px solid rgba(226,232,240,0.9)",
                      backgroundColor: "#fff",
                      p: 1.25,
                    }}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      sx={{ mb: 0.9 }}
                    >
                      <Box
                        sx={{ width: 34, height: 34, ...MODAL_ICON_WRAP_SX }}
                      >
                        <WorkspacePremiumIcon fontSize="small" />
                      </Box>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography
                          sx={{
                            fontWeight: FW.heavy,
                            letterSpacing: "-0.02em",
                          }}
                        >
                          Grade & Feedback
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{
                            color: "text.secondary",
                            fontWeight: FW.medium,
                          }}
                          noWrap
                        >
                          Grade is out of 100. Weighted points preview uses task
                          weight for term gradebook.
                        </Typography>
                      </Box>

                      {(hasFeedbackSaved || hasGradeSaved) &&
                      !isEditingFeedback ? (
                        <Chip
                          size="small"
                          label="Locked"
                          variant="outlined"
                          sx={{
                            borderRadius: 999,
                            fontWeight: FW.semibold,
                            bgcolor: "rgba(148,163,184,0.10)",
                          }}
                        />
                      ) : (
                        <Chip
                          size="small"
                          label="Editable"
                          variant="outlined"
                          sx={{
                            borderRadius: 999,
                            fontWeight: FW.semibold,
                            bgcolor: "rgba(59,130,246,0.08)",
                          }}
                        />
                      )}
                    </Stack>

                    {/* NEW: Grade row */}
                    <Stack
                      direction={{ xs: "column", md: "row" }}
                      spacing={1.25}
                      alignItems={{ xs: "stretch", md: "center" }}
                      sx={{ mb: 1 }}
                    >
                      <TextField
                        label="Score"
                        value={gradeValue ?? ""}
                        onChange={(e) => onGradeChange(e.target.value)}
                        disabled={savingFeedback}
                        InputProps={{
                          readOnly,
                          endAdornment: (
                            <InputAdornment position="end">/100</InputAdornment>
                          ),
                        }}
                        type="number"
                        inputProps={{ min: 0, max: 100, step: 1 }}
                        sx={{
                          minWidth: { xs: "100%", md: 220 },
                          "& .MuiInputBase-root": {
                            borderRadius: 3,
                            fontWeight: FW.medium,
                            backgroundColor: readOnly
                              ? "rgba(148,163,184,0.10)"
                              : hasDraftGrade
                              ? "rgba(16,185,129,0.06)"
                              : "rgba(248,250,252,0.75)",
                          },
                          "& .MuiOutlinedInput-notchedOutline": {
                            borderColor: "rgba(226,232,240,0.9)",
                          },
                          "& .MuiInputLabel-root": { fontWeight: FW.semibold },
                        }}
                        helperText={
                          submissionId
                            ? hasDraftGrade
                              ? `Weighted points: ${fmt2(
                                  weightedPoints
                                )} (weight ${fmt2(weightV)})`
                              : hasGradeSaved
                              ? `Saved weighted points: ${fmt2(
                                  weightedPointsSaved
                                )} (weight ${fmt2(weightV)})`
                              : "Enter 0–100"
                            : "No submission"
                        }
                      />

                      <Stack
                        direction="row"
                        spacing={1}
                        alignItems="center"
                        sx={{ flexWrap: "wrap" }}
                      >
                        <Chip
                          size="small"
                          label={`Weight: ${fmt2(weightV)}`}
                          variant="outlined"
                          sx={{
                            borderRadius: 999,
                            fontWeight: FW.semibold,
                            bgcolor: "rgba(248,250,252,0.75)",
                          }}
                        />
                        <Chip
                          size="small"
                          label={
                            hasDraftGrade
                              ? `Weighted: ${fmt2(weightedPoints)}`
                              : hasGradeSaved
                              ? `Weighted: ${fmt2(weightedPointsSaved)}`
                              : "Weighted: —"
                          }
                          variant="outlined"
                          sx={{
                            borderRadius: 999,
                            fontWeight: FW.semibold,
                            bgcolor: "rgba(248,250,252,0.75)",
                          }}
                        />
                        {String(taskType || "").toUpperCase() ===
                          "SUMMATIVE" && (
                          <Chip
                            size="small"
                            label="Summative"
                            variant="outlined"
                            sx={{
                              borderRadius: 999,
                              fontWeight: FW.semibold,
                              bgcolor: "rgba(124,58,237,0.10)",
                              color: "#6d28d9",
                              border: "1px solid rgba(226,232,240,0.9)",
                            }}
                          />
                        )}
                      </Stack>
                    </Stack>

                    {/* Feedback textbox */}
                    <TextField
                      value={safeText(feedbackValue)}
                      onChange={(e) => onFeedbackChange(e.target.value)}
                      placeholder={
                        hasSubmission
                          ? "Write feedback for this submission…"
                          : "—"
                      }
                      fullWidth
                      multiline
                      minRows={3}
                      maxRows={10}
                      disabled={savingFeedback}
                      InputProps={{ readOnly }}
                      sx={{
                        "& .MuiInputBase-root": {
                          borderRadius: 3,
                          lineHeight: 1.6,
                          fontWeight: FW.medium,
                          letterSpacing: "-0.01em",
                          backgroundColor: readOnly
                            ? "rgba(148,163,184,0.10)"
                            : hasAnyText
                            ? "rgba(16,185,129,0.06)"
                            : "rgba(248,250,252,0.75)",
                        },
                        "& .MuiOutlinedInput-notchedOutline": {
                          borderColor: "rgba(226,232,240,0.9)",
                        },
                        "& .MuiInputLabel-root": { fontWeight: FW.semibold },
                      }}
                    />

                    <Stack
                      direction="row"
                      spacing={1}
                      justifyContent="flex-end"
                      sx={{ mt: 1.1, flexWrap: "wrap" }}
                    >
                      {(hasFeedbackSaved || hasGradeSaved) &&
                      !isEditingFeedback ? (
                        <Button
                          variant="outlined"
                          size="small"
                          startIcon={<EditIcon />}
                          onClick={onStartEditFeedback}
                          disabled={!submissionId}
                          sx={PILL_BTN_SX}
                        >
                          Edit
                        </Button>
                      ) : (
                        <>
                          {(hasFeedbackSaved || hasGradeSaved) &&
                            isEditingFeedback && (
                              <Button
                                variant="text"
                                size="small"
                                startIcon={<CancelIcon />}
                                onClick={onCancelEditFeedback}
                                disabled={savingFeedback}
                                sx={PILL_BTN_SX}
                              >
                                Cancel
                              </Button>
                            )}
                          <Button
                            variant="contained"
                            size="small"
                            startIcon={
                              savingFeedback ? (
                                <CircularProgress size={16} />
                              ) : (
                                <SaveIcon />
                              )
                            }
                            onClick={onSaveFeedback}
                            disabled={savingFeedback}
                            sx={PILL_BTN_SX}
                          >
                            {savingFeedback
                              ? "Saving…"
                              : "Save Grade & Feedback"}
                          </Button>
                        </>
                      )}
                    </Stack>
                  </Box>
                </Stack>
              )}
            </Box>
          </Box>
        </Stack>
      </Box>
    </Paper>
  );
}

/* =========================================================
   Main page
   ========================================================= */
export default function TeacherTaskReadPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { taskId } = useParams();

  const stored = (() => {
    try {
      return localStorage.getItem("app_user");
    } catch {
      return null;
    }
  })();
  const appUser = (() => {
    try {
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  })();

  const fullName = appUser?.full_name || "Teacher";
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
  const [classesError, setClassesError] = useState(
    navState?.classesError || ""
  );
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

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [type, setType] = useState("FORMATIVE");
  const [dueDate, setDueDate] = useState("");
  const [weight, setWeight] = useState("1");
  const [description, setDescription] = useState("");
  const [allowDropbox, setAllowDropbox] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [rosterDate, setRosterDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState("");
  const [rosterStudents, setRosterStudents] = useState([]);

  const [subLoading, setSubLoading] = useState(false);
  const [submissions, setSubmissions] = useState([]);

  const [attachedStandardsRows, setAttachedStandardsRows] = useState([]);
  const [attachedStdLoading, setAttachedStdLoading] = useState(false);
  const [attachedStdError, setAttachedStdError] = useState("");

  const grouped = useMemo(
    () => groupStandards(attachedStandardsRows),
    [attachedStandardsRows]
  );
  const from = (location.state && location.state.from) || null;

  // review modal
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewMeta, setReviewMeta] = useState(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [reviewPdfBytes, setReviewPdfBytes] = useState(null);

  const [snack, setSnack] = useState({ open: false, msg: "" });

  // submissions list UX
  const [studentSearch, setStudentSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // attempts dialog
  const [attemptsOpen, setAttemptsOpen] = useState(false);
  const [attemptsStudent, setAttemptsStudent] = useState(null);
  const [attemptsList, setAttemptsList] = useState([]);

  // ✅ feedback state
  const [feedbackDrafts, setFeedbackDrafts] = useState({});
  const [savingFeedbackId, setSavingFeedbackId] = useState(null);

  // ✅ server-saved feedback values (separate from drafts)
  const [feedbackSavedById, setFeedbackSavedById] = useState({}); // { [submissionId]: "saved feedback from server" }

  // ✅ NEW: grade drafts + saved grades
  const [gradeDrafts, setGradeDrafts] = useState({}); // { [submissionId]: "90" }
  const [gradeSavedById, setGradeSavedById] = useState({}); // { [submissionId]: 90 }

  // ✅ NEW: grade drafts + saved grades for students with NO submission yet
  const [gradeDraftsByStudent, setGradeDraftsByStudent] = useState({}); // { [studentId]: "90" }
  const [gradeSavedByStudent, setGradeSavedByStudent] = useState({}); // { [studentId]: 90 }

  // ✅ which submissions are in "edit" mode (we reuse this for BOTH grade + feedback)
  const [feedbackEditingIds, setFeedbackEditingIds] = useState({}); // { [submissionId]: true }

  const hydrateFormFromTask = useCallback((t) => {
    setTitle(safeText(t?.title || ""));
    setType(safeText(t?.type || "FORMATIVE").toUpperCase());
    setDueDate(isoToDateValue(t?.due_at));
    setWeight(
      t?.weight === undefined || t?.weight === null ? "1" : String(t.weight)
    );
    setDescription(t?.description ? safeText(t.description) : "");
    setAllowDropbox(!!t?.allow_dropbox_submission);
  }, []);

  const handleLogout = async () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl";
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain =
      "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";
    try {
      localStorage.removeItem("app_user");
      if (auth && typeof auth.removeUser === "function")
        await auth.removeUser();
      else {
        try {
          const prefix = "oidc.user:";
          Object.keys(sessionStorage).forEach(
            (k) => k.startsWith(prefix) && sessionStorage.removeItem(k)
          );
          Object.keys(localStorage).forEach(
            (k) => k.startsWith(prefix) && localStorage.removeItem(k)
          );
        } catch {}
      }
    } catch {
      // ignore
    } finally {
      window.location.href = `${cognitoDomain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(
        logoutUri
      )}`;
    }
  };

  const handleAvatarClick = () =>
    fileInputRef.current && !uploadingAvatar && fileInputRef.current.click();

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
      if (!auth?.user?.id_token && !auth?.user?.access_token) {
        alert("You are not authenticated.");
        event.target.value = "";
        return;
      }

      setUploadingAvatar(true);
      const formData = new FormData();
      formData.append("avatar", file);

      const res = await fetch(`${API_BASE}/auth/me/avatar`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getBearerToken(auth)}` },
        body: formData,
      });
      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || "Failed to upload avatar");

      if (data?.avatar_url) {
        setAvatarUrl(data.avatar_url);
        const updatedUser = { ...(appUser || {}), avatar_url: data.avatar_url };
        localStorage.setItem("app_user", JSON.stringify(updatedUser));
      }
    } catch (err) {
      alert(err?.message || "Failed to upload avatar");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  };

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
      setClassesError(e?.message || "Failed to load classes");
      setClasses([]);
    } finally {
      setClassesLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    if (!authHeaders) return;
    if (Array.isArray(navState?.classes) && navState.classes.length) return;
    fetchClasses();
  }, [authHeaders, navState?.classes, fetchClasses]);

  const loadTask = useCallback(async () => {
    if (!authHeaders || !taskId) return;
    try {
      setLoading(true);
      setError("");
      const res = await fetch(
        `${API_BASE}/teacher/tasks/${encodeURIComponent(taskId)}`,
        {
          headers: authHeaders,
          cache: "no-store",
        }
      );
      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || "Failed to load task");
      setTask(data);
      if (!editing) hydrateFormFromTask(data);
      if (data?.section_id) setSelectedClassId(data.section_id);
    } catch (e) {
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

  const fetchUnitForStandardsDisplay = useCallback(
    async (unitId) => {
      if (!authHeaders || !unitId) return;
      setAttachedStdLoading(true);
      setAttachedStdError("");
      setAttachedStandardsRows([]);
      try {
        const res = await fetch(
          `${API_BASE}/teacher/units/${encodeURIComponent(unitId)}`,
          {
            headers: authHeaders,
            cache: "no-store",
          }
        );
        const data = await readJsonSafe(res);
        if (!res.ok)
          throw new Error(
            data?.error || "Failed to load Unit standards/strands."
          );
        const rows = Array.isArray(data?.standards) ? data.standards : [];
        setAttachedStandardsRows(rows);
        if (!rows.length)
          setAttachedStdError(
            "No standards/strands are attached to this Unit yet. Add them in Unit Planning (Edit Unit)."
          );
      } catch (e) {
        setAttachedStdError(
          e?.message || "Failed to load Unit standards/strands."
        );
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

  const loadDropboxData = useCallback(async () => {
    if (!authHeaders || !task?.section_id) return;

    try {
      setRosterLoading(true);
      setRosterError("");
      setRosterStudents([]);

      const attendanceRoster = await fetchRosterFromAttendance({
        authHeaders,
        sectionId: task.section_id,
        date: rosterDate,
      });

      let finalRoster = [];
      if (attendanceRoster?.isClassDay === false)
        finalRoster = await fetchRosterAlways({
          authHeaders,
          sectionId: task.section_id,
        });
      else {
        const s = Array.isArray(attendanceRoster?.students)
          ? attendanceRoster.students
          : [];
        finalRoster = s.length
          ? s
          : await fetchRosterAlways({
              authHeaders,
              sectionId: task.section_id,
            });
      }

      setRosterStudents(finalRoster);
      setRosterError("");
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

    try {
      setSubLoading(true);
      const subs = await fetchTaskSubmissions({
        authHeaders,
        taskId: task.task_id,
      });
      setSubmissions(Array.isArray(subs) ? subs : []);
    } finally {
      setSubLoading(false);
    }
  }, [authHeaders, task?.section_id, task?.task_id, rosterDate]);

  useEffect(() => {
    if (!authHeaders || !task) return;
    loadDropboxData();
  }, [authHeaders, task, loadDropboxData]);

  const attemptsByStudent = useMemo(() => {
    const map = new Map();
    const raw = Array.isArray(submissions) ? submissions : [];
    if (!raw.length) return map;

    const normalizeAttempt = (row) => ({
      submission_id: row?.submission_id || row?.id || row?.submissionId || null,
      submitted_at: row?.submitted_at || row?.submittedAt || null,
      files: Array.isArray(row?.files) ? row.files : [],
      graded: row?.graded === true,
      grade_id: row?.grade_id || row?.grade?.grade_id || null,
      feedback: safeText(
        row?.feedback ??
          row?.teacher_feedback ??
          row?.comment ??
          row?.comments ??
          row?.grade_feedback ??
          row?.grade?.feedback ??
          row?.grade?.teacher_feedback ??
          row?.grades?.feedback ??
          row?.grades?.teacher_feedback ??
          ""
      ).trim(),
      score_raw: row?.score_raw ?? row?.grade?.score_raw ?? null,
      score_scaled: row?.score_scaled ?? row?.grade?.score_scaled ?? null,
    });

    const sortDesc = (list) =>
      (Array.isArray(list) ? list : []).slice().sort((x, y) => {
        const tx = x?.submitted_at ? new Date(x.submitted_at).getTime() : 0;
        const ty = y?.submitted_at ? new Date(y.submitted_at).getTime() : 0;
        return ty - tx;
      });

    const hasHistoryShape = raw.some((r) => Array.isArray(r?.history));
    if (hasHistoryShape) {
      for (const r of raw) {
        const sid = r?.student_id;
        if (!sid) continue;
        const attempts = (Array.isArray(r?.history) ? r.history : [])
          .map(normalizeAttempt)
          .filter(
            (a) => a.submission_id || a.submitted_at || (a.files || []).length
          );
        map.set(sid, sortDesc(attempts));
      }
      return map;
    }

    for (const row of raw) {
      const sid = row?.student_id;
      if (!sid) continue;
      if (!map.has(sid)) map.set(sid, []);
      map.get(sid).push(normalizeAttempt(row));
    }

    for (const [sid, list] of map.entries()) map.set(sid, sortDesc(list));
    return map;
  }, [submissions]);

  const dueAtForStatus =
    task?.due_at || (dueDate ? `${dueDate}T00:00:00.000Z` : null);

  // ✅ submissions/all returns one row per student containing grade fields (even with no submissions)
  // We keep a quick lookup map so Teacher view can display grades for "no submission yet" rows.
  const submissionsMetaByStudent = useMemo(() => {
    const map = new Map();
    const raw = Array.isArray(submissions) ? submissions : [];
    for (const r of raw) {
      const sid = r?.student_id;
      if (!sid) continue;
      map.set(String(sid), r);
    }
    return map;
  }, [submissions]);


  const studentRows = useMemo(() => {
    const rows = [];
    for (const st of rosterStudents) {
      const studentId = st?.student_id;
      const first = safeText(st?.first_name || "");
      const last = safeText(st?.last_name || "");
      const displayName =
        safeText(st?.display_name).trim() ||
        safeText(st?.full_name).trim() ||
        `${last}${last && first ? ", " : ""}${first}`.trim() ||
        "Student";
      const avatar = st?.photo_url || st?.avatar_url || "";
      const attempts = attemptsByStudent.get(studentId) || [];
      const latest = attempts[0] || null;
      const latestSubmittedAt = latest?.submitted_at || null;
      const status = computeSubmissionStatus({
        submittedAt: latestSubmittedAt,
        dueAt: dueAtForStatus,
      });

      const latestFiles = Array.isArray(latest?.files) ? latest.files : [];
      const latestSubmissionId = latest?.submission_id || null;

      const meta = submissionsMetaByStudent.get(String(studentId || "")) || null;

      // Grade/feedback are stored at the student-level in /teacher/tasks/:taskId/submissions/all
      // (even when there is NO submission yet). Fall back to attempt-level fields if present.
      const latestFeedback = safeText(meta?.feedback ?? latest?.feedback ?? "").trim();

      const latestScoreRaw =
        meta?.score_raw ?? (latest?.score_raw ?? null);

      rows.push({
        studentId: studentId || displayName,
        displayName,
        avatar,
        attempts,
        latest,
        latestFiles,
        latestSubmissionId,
        latestSubmittedAt,
        latestFeedback,
        latestScoreRaw,
        status,
      });
    }
    return rows;
  }, [rosterStudents, attemptsByStudent, dueAtForStatus, submissionsMetaByStudent]);

  
  // ✅ hydrate saved grades for students with NO submission from /submissions/all
  // so the Teacher view can display "Not graded" vs an actual score.
  useEffect(() => {
    const raw = Array.isArray(submissions) ? submissions : [];
    if (!raw.length) return;

    // 1) seed saved grades by student
    setGradeSavedByStudent((prev) => {
      const next = { ...prev };
      for (const r of raw) {
        const sid = r?.student_id ? String(r.student_id) : "";
        if (!sid) continue;
        const sr = r?.score_raw ?? r?.grade?.score_raw ?? null;
        if (sr === null || sr === undefined) continue;
        if (next[sid] === undefined) next[sid] = sr;
      }
      return next;
    });

    // 2) seed grade drafts by student (only if empty)
    setGradeDraftsByStudent((prev) => {
      const next = { ...prev };
      for (const r of raw) {
        const sid = r?.student_id ? String(r.student_id) : "";
        if (!sid) continue;
        if (next[sid] !== undefined && next[sid] !== null && next[sid] !== "")
          continue;
        const sr = r?.score_raw ?? r?.grade?.score_raw ?? null;
        next[sid] = sr === null || sr === undefined ? "" : String(sr);
      }
      return next;
    });
  }, [submissions]);

// seed feedback drafts from latest
  useEffect(() => {
    setFeedbackDrafts((prev) => {
      const next = { ...prev };
      for (const r of studentRows) {
        const sid = r?.latestSubmissionId ? String(r.latestSubmissionId) : "";
        if (!sid) continue;
        if (next[sid] === undefined || next[sid] === null)
          next[sid] = safeText(r?.latestFeedback || "");
      }
      return next;
    });
  }, [studentRows]);

  // seed grade drafts from latest
  useEffect(() => {
    setGradeDrafts((prev) => {
      const next = { ...prev };
      for (const r of studentRows) {
        const sid = r?.latestSubmissionId ? String(r.latestSubmissionId) : "";
        if (!sid) continue;
        if (next[sid] === undefined || next[sid] === null || next[sid] === "") {
          const sr = r?.latestScoreRaw;
          next[sid] = sr === null || sr === undefined ? "" : String(sr);
        }
      }
      return next;
    });
  }, [studentRows]);

  // hydrate saved feedback + grade from server for latest submissions
  useEffect(() => {
    if (!authHeaders) return;

    const latestIds = Array.from(
      new Set(
        studentRows
          .map((r) => r?.latestSubmissionId)
          .filter(Boolean)
          .map((x) => String(x))
      )
    );
    if (!latestIds.length) return;

    let cancelled = false;

    (async () => {
      try {
        const concurrency = 6;
        let i = 0;

        while (i < latestIds.length && !cancelled) {
          const batch = latestIds.slice(i, i + concurrency);
          i += concurrency;

          const results = await Promise.all(
            batch.map(async (sid) => {
              const bundle = await fetchGradeBundleForSubmission({
                authHeaders,
                submissionId: sid,
              });
              return [sid, bundle];
            })
          );

          if (cancelled) return;

          setFeedbackSavedById((prev) => {
            const next = { ...prev };
            for (const [sid, b] of results)
              next[sid] = safeText(b?.feedback ?? "").trim();
            return next;
          });

          setGradeSavedById((prev) => {
            const next = { ...prev };
            for (const [sid, b] of results) next[sid] = b?.score_raw ?? null;
            return next;
          });

          setFeedbackDrafts((prev) => {
            const next = { ...prev };
            for (const [sid, b] of results) {
              if (!feedbackEditingIds[sid])
                next[sid] = safeText(b?.feedback ?? "").trim();
            }
            return next;
          });

          setGradeDrafts((prev) => {
            const next = { ...prev };
            for (const [sid, b] of results) {
              if (!feedbackEditingIds[sid]) {
                const sr = b?.score_raw ?? null;
                next[sid] = sr === null || sr === undefined ? "" : String(sr);
              }
            }
            return next;
          });
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn("[GRADE_BUNDLE][HYDRATE] failed", e?.message || e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authHeaders, studentRows, feedbackEditingIds]);

  const filteredRows = useMemo(() => {
    const q = String(studentSearch || "")
      .trim()
      .toLowerCase();
    const f = String(statusFilter || "ALL").toUpperCase();

    const out = studentRows.filter((r) => {
      const nameOk =
        !q ||
        String(r.displayName || "")
          .toLowerCase()
          .includes(q);
      let statusOk = true;
      if (f !== "ALL") {
        const s = String(r.status || "").toUpperCase();
        if (f === "SUBMITTED") statusOk = s !== "WAITING";
        else statusOk = s === f;
      }
      return nameOk && statusOk;
    });

    const rank = (s) => {
      const t = String(s || "").toUpperCase();
      if (t === "LATE") return 0;
      if (t === "WAITING") return 3;
      if (t === "ON TIME" || t === "ON_TIME") return 1;
      if (t === "EARLY") return 2;
      return 2;
    };
    out.sort((a, b) => {
      const ra = rank(a.status);
      const rb = rank(b.status);
      if (ra !== rb) return ra - rb;
      return String(a.displayName || "").localeCompare(
        String(b.displayName || "")
      );
    });

    return out;
  }, [studentRows, studentSearch, statusFilter]);

  useEffect(() => {
    setPage(0);
  }, [studentSearch, statusFilter, rowsPerPage, rosterDate, taskId]);

  const pagedRows = useMemo(() => {
    const start = page * rowsPerPage;
    const end = start + rowsPerPage;
    return filteredRows.slice(start, end);
  }, [filteredRows, page, rowsPerPage]);

  const handleCancelEdit = useCallback(() => {
    if (!task) return;
    hydrateFormFromTask(task);
    setEditing(false);
  }, [task, hydrateFormFromTask]);

  const handleSave = async () => {
    if (!task || !authHeaders) return;
    const t = String(title || "").trim();
    if (!t) return setError("Title cannot be empty.");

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
        `${API_BASE}/teacher/units/${encodeURIComponent(
          task.unit_id
        )}/tasks/${encodeURIComponent(task.task_id)}`,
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
        `${API_BASE}/teacher/units/${encodeURIComponent(
          task.unit_id
        )}/tasks/${encodeURIComponent(task.task_id)}`,
        { method: "DELETE", headers: authHeaders }
      );
      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || "Failed to delete task");
      setConfirmOpen(false);
      navigate(from || "/teacher/units");
    } catch (e) {
      setError(e?.message || "Failed to delete task");
    } finally {
      setDeleting(false);
    }
  };

  const downloadFile = useCallback((url, name) => {
    if (!url) return;
    const abs = normalizeUrl(url);
    try {
      const a = document.createElement("a");
      a.href = abs;
      a.target = "_self";
      a.rel = "noopener noreferrer";
      a.download = safeText(name || "");
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      window.location.href = abs;
    }
  }, []);

  const openReviewOrPreview = useCallback(
    async ({
      submissionId,
      fileObj,
      studentName,
      submittedAt,
      latestFeedback,
    }) => {
      const name = getFileName(fileObj, "File");
      const urls = getFileUrls(fileObj);

      const openUrlAbs = normalizeUrl(
        urls.open_url || urls.download_url || urls.legacy_url || ""
      );
      const proxyUrlAbs = normalizeUrl(urls.proxy_url || "");
      const downloadUrlAbs = normalizeUrl(urls.download_url || "");
      const ct = urls.content_type || "";
      const fileKey = urls.file_key || "";

      const pdfOk = isPdfLike({ contentType: ct, name });
      const docxOk = isDocxLike({ contentType: ct, name });

      const bestForDocx = openUrlAbs || downloadUrlAbs;
      const bestForPdfFetch = proxyUrlAbs || openUrlAbs || downloadUrlAbs;

      if (!submissionId)
        return setSnack({
          open: true,
          msg: "No submission_id for this attempt yet.",
        });
      if (!openUrlAbs && !proxyUrlAbs && !downloadUrlAbs)
        return setSnack({
          open: true,
          msg: "No file URL provided by backend.",
        });

      setReviewOpen(true);
      setReviewMeta({
        mode: pdfOk ? "pdf" : docxOk ? "docx" : "unsupported",
        submissionId,
        fileUrl: docxOk ? bestForDocx : bestForPdfFetch,
        openUrl: openUrlAbs || bestForPdfFetch,
        fileName: name,
        contentType: ct,
        fileKey,
        studentName: safeText(studentName || ""),
        submittedAt: submittedAt || null,
        latestFeedback: safeText(latestFeedback || ""),
      });

      setReviewError("");
      setReviewPdfBytes(null);

      if (docxOk) {
        if (!bestForDocx || !isAbsoluteUrl(bestForDocx))
          setReviewError(
            "DOCX preview needs a signed (public) URL. Use Download if preview is blank."
          );
        return;
      }
      if (!pdfOk)
        return setReviewError(
          "This file type is not supported for in-app preview. Use Open/Download."
        );

      try {
        setReviewLoading(true);
        const bytes = await fetchPdfBytes({
          url: bestForPdfFetch,
          authHeaders,
        });
        setReviewPdfBytes(bytes);
      } catch (e) {
        setReviewError(
          `Failed to prepare PDF. ${e?.message ? `(${e.message})` : ""}`
        );
      } finally {
        setReviewLoading(false);
      }
    },
    [authHeaders]
  );

  const closeReview = useCallback(() => {
    setReviewOpen(false);
    setReviewMeta(null);
    setReviewLoading(false);
    setReviewError("");
    setReviewPdfBytes(null);
  }, []);

  // backend: PUT /teacher/submissions/:submissionId/file (raw PDF bytes)
  const uploadAnnotatedPdf = useCallback(
    async ({ bytes, submissionId, content_type }) => {
      if (!authHeaders) throw new Error("Not authenticated.");
      if (!submissionId) throw new Error("Missing submissionId.");

      let blob;

      if (bytes instanceof Blob) {
        blob = bytes.type
          ? bytes
          : new Blob([bytes], { type: content_type || "application/pdf" });
      } else if (bytes instanceof Uint8Array) {
        blob = new Blob([bytes], { type: content_type || "application/pdf" });
      } else if (bytes instanceof ArrayBuffer) {
        blob = new Blob([new Uint8Array(bytes)], {
          type: content_type || "application/pdf",
        });
      } else if (bytes && bytes.buffer instanceof ArrayBuffer) {
        blob = new Blob([new Uint8Array(bytes.buffer)], {
          type: content_type || "application/pdf",
        });
      } else {
        try {
          blob = new Blob([new Uint8Array(bytes)], {
            type: content_type || "application/pdf",
          });
        } catch {
          throw new Error(
            "Unsupported bytes type. Expected Blob | Uint8Array | ArrayBuffer."
          );
        }
      }

      const url = `${API_BASE}/teacher/submissions/${encodeURIComponent(
        submissionId
      )}/file`;

      // eslint-disable-next-line no-console
      console.log("[ANNOTATE][UPLOAD] PUT", {
        url,
        submissionId,
        size: blob.size,
        type: blob.type,
      });

      const res = await fetch(url, {
        method: "PUT",
        headers: {
          ...authHeaders,
          "Content-Type": content_type || "application/pdf",
          "Cache-Control": "no-store",
        },
        body: blob,
      });

      const data = await readJsonSafe(res);
      if (!res.ok) {
        // eslint-disable-next-line no-console
        console.error("[ANNOTATE][UPLOAD] failed", {
          status: res.status,
          data,
        });
        throw new Error(
          data?.error || `Failed to save annotated PDF (HTTP ${res.status}).`
        );
      }

      setSnack({
        open: true,
        msg: "Annotated PDF saved (latest file updated).",
      });

      if (task?.task_id) {
        try {
          const subs = await fetchTaskSubmissions({
            authHeaders,
            taskId: task.task_id,
          });
          setSubmissions(Array.isArray(subs) ? subs : []);
        } catch (e) {
          // eslint-disable-next-line no-console
          console.warn(
            "[ANNOTATE][UPLOAD] refresh submissions failed",
            e?.message || e
          );
        }
      }

      return data;
    },
    [authHeaders, task?.task_id]
  );

  // ✅ Save feedback + grade (/100) to backend (NEW)
  const saveFeedbackForSubmission = useCallback(
    async ({ submissionId, feedback, score_raw }) => {
      if (!authHeaders) throw new Error("Not authenticated.");
      if (!submissionId) throw new Error("Missing submissionId.");

      const feedbackTrim = safeText(feedback || "").trim();

      // If feedback-only (no score), backend expects PUT /teacher/submissions/:id/feedback
      const isFeedbackOnly = score_raw === null && feedbackTrim !== "";

      const tryPut = async (url, payload) => {
        const res = await fetch(url, {
          method: "PUT",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify(payload),
        });
        const data = await readJsonSafe(res);
        if (!res.ok)
          throw new Error(
            data?.error || data?.message || `Failed to save (HTTP ${res.status})`
          );
        return data;
      };

      const urlSubmission = `${API_BASE}/teacher/submissions/${encodeURIComponent(
        submissionId
      )}`;
      const urlFeedback = `${API_BASE}/teacher/submissions/${encodeURIComponent(
        submissionId
      )}/feedback`;

      const payloadSubmission = {
        feedback: feedbackTrim,
        score_raw: score_raw === null ? null : score_raw,
      };
      const payloadFeedbackOnly = { feedback: feedbackTrim };

      // eslint-disable-next-line no-console
      console.log("[GRADE+FEEDBACK][SAVE] PUT", {
        submissionId,
        url: isFeedbackOnly ? urlFeedback : urlSubmission,
        payload: isFeedbackOnly ? payloadFeedbackOnly : payloadSubmission,
      });

      if (isFeedbackOnly) {
        await tryPut(urlFeedback, payloadFeedbackOnly);
      } else {
        // grading (and optional feedback) goes to /teacher/submissions/:submissionId
        await tryPut(urlSubmission, payloadSubmission);
      }

      // hydrate fresh
      const fresh = await fetchGradeBundleForSubmission({
        authHeaders,
        submissionId,
      });

      setFeedbackSavedById((prev) => ({
        ...prev,
        [submissionId]: safeText(fresh?.feedback ?? "").trim(),
      }));
      setFeedbackDrafts((prev) => ({
        ...prev,
        [submissionId]: safeText(fresh?.feedback ?? "").trim(),
      }));

      setGradeSavedById((prev) => ({
        ...prev,
        [submissionId]: fresh?.score_raw ?? null,
      }));
      setGradeDrafts((prev) => ({
        ...prev,
        [submissionId]:
          fresh?.score_raw === null || fresh?.score_raw === undefined
            ? ""
            : String(fresh.score_raw),
      }));

      setFeedbackEditingIds((prev) => {
        const next = { ...prev };
        delete next[submissionId];
        return next;
      });

      setSnack({ open: true, msg: "Grade & feedback saved." });

      if (task?.task_id) {
        const subs = await fetchTaskSubmissions({
          authHeaders,
          taskId: task.task_id,
        });
        setSubmissions(Array.isArray(subs) ? subs : []);
      }
    },
    [authHeaders, task?.task_id]
  );

  // ✅ Save grade when student has NO submission yet
  const saveGradeForStudentNoSubmission = useCallback(
    async ({ taskId, studentId, score_raw }) => {
      if (!authHeaders) throw new Error("Not authenticated.");
      if (!taskId) throw new Error("Missing taskId.");
      if (!studentId) throw new Error("Missing studentId.");

      const scoreN = toNum(score_raw);
      if (scoreN === null) throw new Error("Score is required.");
      const scoreClamped = clamp(scoreN, 0, 100);

      const url = `${API_BASE}/teacher/tasks/${encodeURIComponent(
        taskId
      )}/grades/${encodeURIComponent(studentId)}`;

      const payload = { score_raw: scoreClamped };

      // eslint-disable-next-line no-console
      console.log("[GRADE][NO_SUBMISSION][SAVE] PUT", {
        taskId,
        studentId,
        url,
        payload,
      });

      const res = await fetch(url, {
        method: "PUT",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(payload),
      });
      const data = await readJsonSafe(res);
      if (!res.ok)
        throw new Error(
          data?.error ||
            data?.message ||
            `Failed to save grade (HTTP ${res.status})`
        );

      setGradeSavedByStudent((prev) => ({ ...prev, [studentId]: scoreClamped }));
      setGradeDraftsByStudent((prev) => ({
        ...prev,
        [studentId]: String(scoreClamped),
      }));

      return data;
    },
    [authHeaders]
  );

  const openAttempts = useCallback((row) => {
    setAttemptsStudent(row);
    setAttemptsList(row?.attempts || []);
    setAttemptsOpen(true);
  }, []);

  const submittedCount = useMemo(() => {
    let c = 0;
    for (const r of studentRows) {
      if (
        r.latestSubmittedAt ||
        (r.latestFiles || []).length ||
        r.latestSubmissionId
      )
        c += 1;
    }
    return c;
  }, [studentRows]);

  const openLatestFile = useCallback(
    ({ submissionId, fileObj, studentName, submittedAt, latestFeedback }) =>
      openReviewOrPreview({
        submissionId,
        fileObj,
        studentName,
        submittedAt,
        latestFeedback,
      }),
    [openReviewOrPreview]
  );

  // task weight for weighted preview in cards
  const taskWeightForGradebook = useMemo(() => {
    // prefer task.weight from API, fallback to form state weight
    return weightNumSafe(task?.weight ?? weight ?? 1);
  }, [task?.weight, weight]);

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (t) => t.palette.grey[50],
        fontFamily: APP_FONT,
        "& .MuiTypography-root": { fontFamily: APP_FONT },
        "& .MuiButton-root": { fontFamily: APP_FONT },
        "& .MuiInputBase-root": { fontFamily: APP_FONT },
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

      <Box sx={{ height: 64 }} />

      <Box sx={{ flexGrow: 1, display: "flex", alignItems: "stretch", pb: 3 }}>
        <TeacherSidebar
          activeView="units"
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

        <Box
          sx={{
            flexGrow: 1,
            px: { xs: 2.5, md: 4 },
            pt: { xs: 2, md: 3 },
            pb: 4,
          }}
        >
          <Box sx={{ maxWidth: 1180, mx: "auto" }}>
            <Stack
              direction="row"
              spacing={1.25}
              alignItems="center"
              sx={{ mb: 2 }}
            >
              <Button
                startIcon={<ArrowBackIcon />}
                onClick={() =>
                  from ? navigate(from) : navigate("/teacher/units")
                }
                variant="outlined"
                sx={PILL_BTN_SX}
                disabled={saving || deleting}
              >
                Back
              </Button>
              <Chip
                icon={<DescriptionIcon />}
                label="Task"
                variant="outlined"
                sx={{ borderRadius: 999, fontWeight: FW.semibold }}
              />
              {task?.type && (
                <Chip
                  label={String(task.type).toUpperCase()}
                  sx={{
                    borderRadius: 999,
                    fontWeight: FW.semibold,
                    ml: "auto",
                    bgcolor:
                      String(task.type).toUpperCase() === "SUMMATIVE"
                        ? "rgba(124,58,237,0.10)"
                        : "rgba(37,99,235,0.10)",
                    color:
                      String(task.type).toUpperCase() === "SUMMATIVE"
                        ? "#6d28d9"
                        : "#1d4ed8",
                    border: "1px solid rgba(226,232,240,0.9)",
                  }}
                  variant="outlined"
                />
              )}
            </Stack>

            <Paper elevation={2} sx={CARD_SX}>
              <Stack spacing={2.25}>
                <Box>
                  <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                    spacing={2}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Typography
                        variant="h5"
                        sx={{
                          fontWeight: FW.heavy,
                          mb: 0.5,
                          letterSpacing: "-0.03em",
                        }}
                        noWrap
                      >
                        {task?.title || (loading ? "Loading…" : "Task")}
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{ color: "text.secondary", fontWeight: FW.medium }}
                      >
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
                          sx={PILL_BTN_SX}
                          onClick={() => {
                            if (!task) return;
                            hydrateFormFromTask(task);
                            setEditing(true);
                          }}
                          disabled={loading || !task}
                        >
                          Edit
                        </Button>
                      ) : (
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Button
                            variant="contained"
                            startIcon={
                              saving ? (
                                <CircularProgress size={16} />
                              ) : (
                                <SaveIcon />
                              )
                            }
                            sx={PILL_BTN_SX}
                            onClick={handleSave}
                            disabled={saving}
                          >
                            {saving ? "Saving…" : "Save"}
                          </Button>
                          <Button
                            variant="outlined"
                            startIcon={<CancelIcon />}
                            sx={PILL_BTN_SX}
                            onClick={handleCancelEdit}
                            disabled={saving}
                          >
                            Cancel
                          </Button>
                        </Stack>
                      )}

                      <Tooltip title="Refresh task + dropbox">
                        <span>
                          <IconButton
                            size="small"
                            sx={{ ...ICON_BTN_SX, width: 38, height: 38 }}
                            onClick={() => {
                              loadTask();
                              if (task) loadDropboxData();
                            }}
                            disabled={loading || saving || deleting}
                          >
                            <RefreshIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>

                      <Tooltip title="Delete task">
                        <span>
                          <IconButton
                            size="small"
                            sx={{ ...ICON_BTN_SX, width: 38, height: 38 }}
                            onClick={() => setConfirmOpen(true)}
                            disabled={loading || !task || saving}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </Stack>
                  </Stack>
                </Box>

                <Divider />

                {!authHeaders && (
                  <Alert severity="warning">Waiting for authentication…</Alert>
                )}

                {loading && (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={18} />
                    <Typography variant="body2" sx={{ fontWeight: FW.medium }}>
                      Loading task…
                    </Typography>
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
                    {/* Task details */}
                    <Paper elevation={0} sx={SUBCARD_SX}>
                      <Stack spacing={2}>
                        <TextField
                          fullWidth
                          label="Task Title"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          disabled={!editing || saving}
                          sx={{
                            "& .MuiInputBase-root": {
                              borderRadius: 3,
                              fontWeight: FW.medium,
                            },
                            "& .MuiInputLabel-root": {
                              fontWeight: FW.semibold,
                            },
                          }}
                        />

                        <Stack
                          direction={{ xs: "column", md: "row" }}
                          spacing={2}
                        >
                          <TextField
                            select
                            label="Type"
                            value={type}
                            onChange={(e) => setType(e.target.value)}
                            disabled={!editing || saving}
                            fullWidth
                            sx={{
                              "& .MuiInputBase-root": {
                                borderRadius: 3,
                                fontWeight: FW.medium,
                              },
                              "& .MuiInputLabel-root": {
                                fontWeight: FW.semibold,
                              },
                            }}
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
                            sx={{
                              "& .MuiInputBase-root": {
                                borderRadius: 3,
                                fontWeight: FW.medium,
                              },
                              "& .MuiInputLabel-root": {
                                fontWeight: FW.semibold,
                              },
                            }}
                          />

                          <TextField
                            label="Weight"
                            type="number"
                            value={weight}
                            onChange={(e) => setWeight(e.target.value)}
                            disabled={!editing || saving}
                            fullWidth
                            inputProps={{ min: 0.01, step: 0.25 }}
                            sx={{
                              "& .MuiInputBase-root": {
                                borderRadius: 3,
                                fontWeight: FW.medium,
                              },
                              "& .MuiInputLabel-root": {
                                fontWeight: FW.semibold,
                              },
                            }}
                          />
                        </Stack>

                        <TextField
                          select
                          label="Allow Dropbox Submissions"
                          value={allowDropbox ? "YES" : "NO"}
                          onChange={(e) =>
                            setAllowDropbox(e.target.value === "YES")
                          }
                          disabled={!editing || saving}
                          fullWidth
                          sx={{
                            "& .MuiInputBase-root": {
                              borderRadius: 3,
                              fontWeight: FW.medium,
                            },
                            "& .MuiInputLabel-root": {
                              fontWeight: FW.semibold,
                            },
                          }}
                        >
                          <MenuItem value="YES">Yes</MenuItem>
                          <MenuItem value="NO">No</MenuItem>
                        </TextField>

                        <Paper
                          elevation={0}
                          sx={{
                            p: 2,
                            borderRadius: 3,
                            backgroundColor: "#fff",
                            border: "1px solid rgba(226,232,240,0.9)",
                          }}
                        >
                          <Stack
                            direction="row"
                            spacing={1}
                            alignItems="center"
                            sx={{ mb: 1 }}
                          >
                            <AutoStoriesIcon fontSize="small" />
                            <Typography
                              sx={{
                                fontWeight: FW.heavy,
                                letterSpacing: "-0.02em",
                              }}
                            >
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
                              sx={{
                                borderRadius: 999,
                                fontWeight: FW.semibold,
                                ml: attachedStdLoading ? 1 : "auto",
                              }}
                            />
                          </Stack>

                          <Typography
                            variant="body2"
                            sx={{
                              color: "text.secondary",
                              mb: 1.25,
                              fontWeight: FW.medium,
                            }}
                          >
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
                                    borderRadius: 2.5,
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
                                      sx={{
                                        borderRadius: 999,
                                        fontWeight: FW.semibold,
                                      }}
                                    />
                                    <Typography sx={{ fontWeight: FW.bold }}>
                                      {g.standard_title || "Standard"}
                                    </Typography>
                                  </Stack>
                                  {g.strands?.length > 0 ? (
                                    <Stack spacing={0.9}>
                                      {g.strands.map((s) => {
                                        const label = `${s.strand_code}${
                                          s.strand_title
                                            ? ` — ${s.strand_title}`
                                            : ""
                                        }`;

                                        return (
                                          <Box
                                            key={`${g.standard_code}-${s.strand_code}`}
                                            sx={{}}
                                          >
                                            <Chip
                                              size="small"
                                              variant="outlined"
                                              label={label}
                                              sx={{ borderRadius: 999 }}
                                            />

                                            {s.strand_description ? (
                                              <Typography
                                                variant="body2"
                                                sx={{
                                                  color: "text.secondary",
                                                  fontWeight: FW.medium,
                                                  mt: 0.35,
                                                  ml: 0.5,
                                                  lineHeight: 1.6,
                                                }}
                                              >
                                                {s.strand_description}
                                              </Typography>
                                            ) : null}
                                          </Box>
                                        );
                                      })}
                                    </Stack>
                                  ) : (
                                    <Typography
                                      variant="body2"
                                      sx={{
                                        color: "text.secondary",
                                        fontWeight: FW.medium,
                                      }}
                                    >
                                      No strands attached for this standard.
                                    </Typography>
                                  )}
                                </Box>
                              ))}
                            </Stack>
                          )}

                          {!attachedStdLoading &&
                            !grouped.length &&
                            !attachedStdError && (
                              <Typography
                                variant="body2"
                                sx={{
                                  color: "text.secondary",
                                  fontWeight: FW.medium,
                                }}
                              >
                                No standards/strands found.
                              </Typography>
                            )}
                        </Paper>

                        <Box>
                          <Stack
                            direction="row"
                            spacing={1}
                            alignItems="center"
                            sx={{ mb: 1 }}
                          >
                            <DescriptionIcon fontSize="small" />
                            <Typography
                              sx={{
                                fontWeight: FW.heavy,
                                letterSpacing: "-0.02em",
                              }}
                            >
                              Task Description
                            </Typography>
                          </Stack>

                          {editing ? (
                            <RichTextEditorLite
                              value={description}
                              onChange={setDescription}
                            />
                          ) : (
                            <Paper
                              elevation={0}
                              sx={{
                                p: 2,
                                borderRadius: 3,
                                border: "1px solid rgba(226,232,240,0.9)",
                                backgroundColor: "#fff",
                              }}
                            >
                              {String(description || "").trim() ? (
                                <Box
                                  sx={{
                                    "& *": { fontFamily: APP_FONT },
                                    "& p, & li": {
                                      lineHeight: 1.7,
                                      letterSpacing: "-0.01em",
                                    },
                                  }}
                                  dangerouslySetInnerHTML={{
                                    __html: String(description || ""),
                                  }}
                                />
                              ) : (
                                <Typography
                                  variant="body2"
                                  sx={{
                                    color: "text.secondary",
                                    fontWeight: FW.medium,
                                  }}
                                >
                                  No description.
                                </Typography>
                              )}
                            </Paper>
                          )}
                        </Box>
                      </Stack>
                    </Paper>

                    {/* Dropbox submissions */}
                    <Paper elevation={0} sx={SUBCARD_SX}>
                      <Stack spacing={1.5}>
                        <Stack
                          direction={{ xs: "column", md: "row" }}
                          spacing={1.25}
                          alignItems={{ xs: "stretch", md: "center" }}
                          justifyContent="space-between"
                        >
                          <Stack spacing={0.25}>
                            <Typography
                              sx={{
                                fontWeight: FW.heavy,
                                letterSpacing: "-0.02em",
                              }}
                            >
                              Dropbox Submissions
                            </Typography>
                            <Typography
                              variant="body2"
                              sx={{
                                color: "text.secondary",
                                fontWeight: FW.medium,
                              }}
                            >
                              Grade is out of 100. Weighted points preview uses
                              task weight for term gradebook.
                            </Typography>
                          </Stack>

                          <Stack
                            direction="row"
                            spacing={1}
                            alignItems="center"
                            sx={{ flexWrap: "wrap" }}
                          >
                            <Chip
                              size="small"
                              label={`${submittedCount}/${rosterStudents.length} submitted`}
                              variant="outlined"
                              sx={{
                                borderRadius: 999,
                                fontWeight: FW.semibold,
                                bgcolor: "#fff",
                              }}
                            />
                            <Chip
                              size="small"
                              label={`Task weight: ${fmt2(
                                taskWeightForGradebook
                              )}`}
                              variant="outlined"
                              sx={{
                                borderRadius: 999,
                                fontWeight: FW.semibold,
                                bgcolor: "#fff",
                              }}
                            />
                            <TextField
                              size="small"
                              type="date"
                              label="Roster Date"
                              value={rosterDate}
                              onChange={(e) => setRosterDate(e.target.value)}
                              InputLabelProps={{ shrink: true }}
                              sx={{
                                minWidth: 170,
                                "& .MuiInputBase-root": {
                                  borderRadius: 3,
                                  fontWeight: FW.medium,
                                },
                                "& .MuiInputLabel-root": {
                                  fontWeight: FW.semibold,
                                },
                              }}
                            />
                            <Tooltip title="Reload roster + submissions">
                              <span>
                                <IconButton
                                  size="small"
                                  sx={{ ...ICON_BTN_SX, width: 38, height: 38 }}
                                  onClick={loadDropboxData}
                                  disabled={
                                    !authHeaders || rosterLoading || subLoading
                                  }
                                >
                                  {rosterLoading || subLoading ? (
                                    <CircularProgress size={18} />
                                  ) : (
                                    <RefreshIcon fontSize="small" />
                                  )}
                                </IconButton>
                              </span>
                            </Tooltip>
                          </Stack>
                        </Stack>

                        {rosterError ? (
                          <Alert severity="warning">{rosterError}</Alert>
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
                              "& .MuiInputBase-root": {
                                borderRadius: 3,
                                fontWeight: FW.medium,
                              },
                            }}
                          />

                          <TextField
                            size="small"
                            select
                            label="Status"
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            InputProps={{
                              startAdornment: (
                                <InputAdornment position="start">
                                  <FilterAltIcon fontSize="small" />
                                </InputAdornment>
                              ),
                            }}
                            sx={{
                              minWidth: 200,
                              "& .MuiInputBase-root": {
                                borderRadius: 3,
                                fontWeight: FW.medium,
                              },
                              "& .MuiInputLabel-root": {
                                fontWeight: FW.semibold,
                              },
                            }}
                          >
                            <MenuItem value="ALL">All</MenuItem>
                            <MenuItem value="SUBMITTED">Submitted</MenuItem>
                            <MenuItem value="WAITING">Waiting</MenuItem>
                            <MenuItem value="LATE">Late</MenuItem>
                            <MenuItem value="ON TIME">On time</MenuItem>
                            <MenuItem value="EARLY">Early</MenuItem>
                          </TextField>
                        </Stack>

                        {rosterLoading || subLoading ? (
                          <Stack
                            direction="row"
                            spacing={1}
                            alignItems="center"
                          >
                            <CircularProgress size={18} />
                            <Typography
                              variant="body2"
                              sx={{ fontWeight: FW.medium }}
                            >
                              Loading submissions…
                            </Typography>
                          </Stack>
                        ) : null}

                        <Stack spacing={1.25}>
                          {pagedRows.map((row) => {
                            const sid = row?.latestSubmissionId
                              ? String(row.latestSubmissionId)
                              : "";

                            const draftVal =
                              sid && feedbackDrafts[sid] !== undefined
                                ? feedbackDrafts[sid]
                                : safeText(row.latestFeedback || "");
                            const isEditingFeedback = !!(
                              sid && feedbackEditingIds[sid]
                            );
                            const savedFeedback = sid
                              ? safeText(feedbackSavedById[sid] ?? "")
                              : "";

                            const gradeDraft = sid
                              ? gradeDrafts[sid] ?? ""
                              : gradeDraftsByStudent[row.studentId] ?? "";

                            // ✅ saved grade can exist even with NO submission (stored in grades table)
                            const savedGrade = sid
                              ? gradeSavedById[sid] ?? row.latestScoreRaw ?? null
                              : gradeSavedByStudent[row.studentId] ??
                                row.latestScoreRaw ??
                                null;

                            return (
                              <StudentSubmissionCard
                                key={row.studentId}
                                row={row}
                                onOpenLatestFile={({ submissionId, fileObj }) =>
                                  openLatestFile({
                                    submissionId,
                                    fileObj,
                                    studentName: row.displayName,
                                    submittedAt: row.latestSubmittedAt,
                                    latestFeedback: draftVal,
                                  })
                                }
                                onOpenAttempts={openAttempts}
                                onDownloadLatestFile={downloadFile}
                                feedbackValue={draftVal}
                                savedFeedback={savedFeedback}
                                onFeedbackChange={(val) => {
                                  if (!sid) return;
                                  setFeedbackDrafts((prev) => ({
                                    ...prev,
                                    [sid]: val,
                                  }));
                                }}
                                // NEW grade wiring
                                gradeValue={gradeDraft}
                                savedGrade={savedGrade}
                                onGradeChange={(val) => {
                                  if (sid) {
                                    setGradeDrafts((prev) => ({
                                      ...prev,
                                      [sid]: val,
                                    }));
                                  } else {
                                    setGradeDraftsByStudent((prev) => ({
                                      ...prev,
                                      [row.studentId]: val,
                                    }));
                                  }
                                }}
                                taskWeight={taskWeightForGradebook}
                                taskType={task?.type || type}
                                savingFeedback={savingFeedbackId === (sid ? sid : `student:${row.studentId}`)}
                                isEditingFeedback={isEditingFeedback}
                                onStartEditFeedback={() => {
                                  const key = sid ? sid : `student:${row.studentId}`;
                                  setFeedbackEditingIds((prev) => ({
                                    ...prev,
                                    [key]: true,
                                  }));
                                }}
                                onCancelEditFeedback={async () => {
                                  const key = sid ? sid : `student:${row.studentId}`;

                                  if (sid) {
                                    const fresh = await fetchGradeBundleForSubmission({
                                      authHeaders,
                                      submissionId: sid,
                                    });

                                    setFeedbackSavedById((prev) => ({
                                      ...prev,
                                      [sid]: safeText(fresh?.feedback ?? "").trim(),
                                    }));
                                    setFeedbackDrafts((prev) => ({
                                      ...prev,
                                      [sid]: safeText(fresh?.feedback ?? "").trim(),
                                    }));

                                    setGradeSavedById((prev) => ({
                                      ...prev,
                                      [sid]: fresh?.score_raw ?? null,
                                    }));
                                    setGradeDrafts((prev) => ({
                                      ...prev,
                                      [sid]:
                                        fresh?.score_raw === null ||
                                        fresh?.score_raw === undefined
                                          ? ""
                                          : String(fresh.score_raw),
                                    }));
                                  } else {
                                    // no submission: just revert grade draft to last saved (if any)
                                    setGradeDraftsByStudent((prev) => ({
                                      ...prev,
                                      [row.studentId]:
                                        gradeSavedByStudent[row.studentId] === null ||
                                        gradeSavedByStudent[row.studentId] === undefined
                                          ? ""
                                          : String(gradeSavedByStudent[row.studentId]),
                                    }));
                                  }

                                  setFeedbackEditingIds((prev) => {
                                    const next = { ...prev };
                                    delete next[key];
                                    return next;
                                  });
                                }}
                                onSaveFeedback={async () => {
                                  const key = sid ? sid : `student:${row.studentId}`;

                                  // validate score if present
                                  const scoreN = toNum(
                                    sid ? gradeDrafts[sid] ?? gradeDraft : gradeDraftsByStudent[row.studentId] ?? gradeDraft
                                  );
                                  const scoreClamped =
                                    scoreN === null
                                      ? null
                                      : clamp(scoreN, 0, 100);
                                  if (
                                    scoreN !== null &&
                                    (scoreClamped < 0 || scoreClamped > 100)
                                  ) {
                                    return setSnack({
                                      open: true,
                                      msg: "Score must be between 0 and 100.",
                                    });
                                  }

                                  try {
                                    setSavingFeedbackId(key);
                                    if (sid) {
                                      await saveFeedbackForSubmission({
                                        submissionId: sid,
                                        feedback: feedbackDrafts[sid] ?? draftVal,
                                        score_raw: scoreClamped,
                                      });
                                    } else {
                                      if (scoreClamped === null)
                                        return setSnack({
                                          open: true,
                                          msg: "Score is required when there is no submission.",
                                        });

                                      await saveGradeForStudentNoSubmission({
                                        taskId: task?.task_id,
                                        studentId: row.studentId,
                                        score_raw: scoreClamped,
                                      });

                                      setFeedbackEditingIds((prev) => {
                                        const next = { ...prev };
                                        delete next[key];
                                        return next;
                                      });

                                      setSnack({ open: true, msg: "Grade saved." });
                                    }
                                  } catch (e) {
                                    setSnack({
                                      open: true,
                                      msg:
                                        e?.message ||
                                        "Failed to save grade/feedback.",
                                    });
                                  } finally {
                                    setSavingFeedbackId(null);
                                  }
                                }}
                              />
                            );
                          })}
                          {!pagedRows.length ? (
                            <Alert severity="info">
                              No students match your filters.
                            </Alert>
                          ) : null}
                        </Stack>

                        <TablePagination
                          component="div"
                          count={filteredRows.length}
                          page={page}
                          onPageChange={(_, next) => setPage(next)}
                          rowsPerPage={rowsPerPage}
                          onRowsPerPageChange={(e) =>
                            setRowsPerPage(parseInt(e.target.value, 10))
                          }
                          rowsPerPageOptions={[5, 10, 25, 50]}
                        />
                      </Stack>
                    </Paper>
                  </>
                )}
              </Stack>
            </Paper>

            {/* Confirm delete (modern modal) */}
            <Dialog
              open={confirmOpen}
              onClose={() => setConfirmOpen(false)}
              maxWidth="xs"
              fullWidth
              PaperProps={{ sx: MODAL_PAPER_SX }}
              slotProps={{
                backdrop: {
                  sx: {
                    backgroundColor: "rgba(2,6,23,0.55)",
                    backdropFilter: "blur(6px)",
                  },
                },
              }}
            >
              <DialogTitle sx={MODAL_TITLE_SX}>
                <Box
                  sx={{
                    ...MODAL_ICON_WRAP_SX,
                    bgcolor: "rgba(239,68,68,0.08)",
                    borderColor: "rgba(239,68,68,0.18)",
                  }}
                >
                  <WarningAmberRoundedIcon fontSize="small" />
                </Box>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography
                    sx={{
                      fontWeight: FW.heavy,
                      letterSpacing: "-0.02em",
                      lineHeight: 1.15,
                    }}
                    noWrap
                  >
                    Delete task?
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.secondary",
                      mt: 0.35,
                      fontWeight: FW.medium,
                    }}
                    noWrap
                  >
                    This action can’t be undone.
                  </Typography>
                </Box>
                <IconButton
                  onClick={() => setConfirmOpen(false)}
                  sx={{ ...ICON_BTN_SX, width: 38, height: 38 }}
                  size="small"
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              </DialogTitle>

              <DialogContent sx={{ pt: 2, pb: 2 }}>
                <Alert
                  severity="warning"
                  sx={{
                    borderRadius: 3,
                    border: "1px solid rgba(226,232,240,0.9)",
                    bgcolor: "rgba(245,158,11,0.10)",
                    "& .MuiAlert-message": { fontWeight: FW.medium },
                  }}
                >
                  Deleting will remove the task from this unit. Students will no
                  longer see it.
                </Alert>
              </DialogContent>

              <DialogActions sx={MODAL_ACTIONS_SX}>
                <Button
                  onClick={() => setConfirmOpen(false)}
                  sx={PILL_BTN_SX}
                  variant="outlined"
                  disabled={deleting}
                >
                  Cancel
                </Button>
                <Button
                  variant="contained"
                  color="error"
                  startIcon={
                    deleting ? (
                      <CircularProgress size={16} />
                    ) : (
                      <DeleteOutlineIcon />
                    )
                  }
                  onClick={handleDelete}
                  sx={PILL_BTN_SX}
                  disabled={deleting}
                >
                  {deleting ? "Deleting…" : "Delete"}
                </Button>
              </DialogActions>
            </Dialog>

            {/* Attempts */}
            <AttemptsDialog
              open={attemptsOpen}
              onClose={() => setAttemptsOpen(false)}
              student={attemptsStudent}
              attempts={attemptsList}
              dueAt={dueAtForStatus}
              onOpenFile={openReviewOrPreview}
              onDownloadFile={downloadFile}
            />

            {/* Review / annotation modal (handled in PdfReviewCenterDialog) */}
            <PdfReviewCenterDialog
              open={reviewOpen}
              onClose={closeReview}
              meta={reviewMeta}
              pdfBytes={reviewPdfBytes}
              loading={reviewLoading}
              error={reviewError}
              onPdfRenderError={(msg) => setReviewError(msg)}
              onUploadAnnotated={uploadAnnotatedPdf}
            />

            <Snackbar
              open={snack.open}
              autoHideDuration={2600}
              onClose={() => setSnack({ open: false, msg: "" })}
              message={snack.msg}
              action={
                <IconButton
                  size="small"
                  color="inherit"
                  onClick={() => setSnack({ open: false, msg: "" })}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              }
            />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
