// src/pages/schooladmin/SchoolAdminGradebookTermView.jsx (replicated from teacher view)
import React, { useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "react-oidc-context";

import SchoolAdminSidebar from "../../components/SchoolAdminSidebar";
import SchoolAdminTopBar from "../../components/SchoolAdminTopBar";

import {
  Box,
  Toolbar,
  Paper,
  Stack,
  Typography,
  Chip,
  Button,
  CircularProgress,
  Tooltip,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableContainer,
  useTheme,
  useMediaQuery,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  TextField,
  Alert,
  Tabs,
  Tab,
  Divider,
  IconButton,
  Skeleton,
} from "@mui/material";

import GradeIcon from "@mui/icons-material/Grade";
import RefreshIcon from "@mui/icons-material/Refresh";
import LaunchIcon from "@mui/icons-material/Launch";
import SchoolIcon from "@mui/icons-material/School";
import NumbersIcon from "@mui/icons-material/Numbers";
import PercentIcon from "@mui/icons-material/Percent";
import CommentIcon from "@mui/icons-material/Comment";
import EditIcon from "@mui/icons-material/Edit";
import SaveIcon from "@mui/icons-material/Save";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";

import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as ReTooltip,
  Legend,
} from "recharts";

/* =========================
   API Helpers
   ========================= */

const API_BASE =
  (typeof process !== "undefined" &&
    process.env &&
    (process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL)) ||
  "http://localhost:3001";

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

  return accessToken || "";
}

async function fetchJsonAuthed(auth, url, { method = "GET", body } = {}) {
  const token = getBearerToken(auth);
  if (!token) throw new Error("Missing auth token (OIDC user not ready)");

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    throw new Error(
      `Request failed (${res.status}): ${text || res.statusText || "Unknown error"}`
    );
  }

  return data;
}

async function fetchBlobAuthed(auth, url) {
  const token = getBearerToken(auth);
  if (!token) throw new Error("Missing auth token (OIDC user not ready)");

  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/pdf",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `PDF request failed (${res.status}): ${text || res.statusText || "Unknown error"}`
    );
  }

  return res.blob();
}

/* =========================
   Small utils
   ========================= */

function toStr(x) {
  if (x === null || x === undefined) return "";
  return String(x);
}

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}

function clamp0to100(x) {
  const n = toNum(x);
  if (n === null) return null;
  if (n < 0) return 0;
  if (n > 100) return 100;
  return n;
}

function percentFmt(x) {
  const n = toNum(x);
  if (n === null) return "—";
  return `${Math.round(n * 10) / 10}%`;
}

function compactDue(iso) {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function stableKey(studentId, taskId) {
  return `${String(studentId)}::${String(taskId)}`;
}

function termLabelFromNumber(n) {
  const tn = Number(n);
  if (!Number.isFinite(tn)) return "Term";
  if (tn === 1) return "First Term";
  if (tn === 2) return "Second Term";
  if (tn === 3) return "Third Term";
  return `Term ${tn}`;
}

function truncateLabel(s, max = 18) {
  const t = toStr(s).trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}…`;
}

/* =========================================================
   Term math
   ========================================================= */
function computeTermPercent({ studentId, tasksInTerm, gradeByStudentTask }) {
  const totalWeight = (tasksInTerm || []).reduce((a, t) => a + (toNum(t.weight) ?? 0), 0);
  if (totalWeight <= 0) return null;

  let earnedPoints = 0;
  for (const t of tasksInTerm) {
    const k = stableKey(studentId, t.task_id);
    const g = gradeByStudentTask.get(k);
    const sc = toNum(g?.score_raw);
    const w = toNum(t.weight) ?? 0;
    if (sc !== null) earnedPoints += (sc / 100) * w;
  }

  return (earnedPoints / totalWeight) * 100;
}

/* =========================================================
   Professional Stacked Column + Trend (Recharts)
   ========================================================= */
function PerformanceChartRecharts({ tasks, getScore, height = 360, maxBars = 14, showTrend = true }) {
  const theme = useTheme();

  const earnedColor = theme.palette.warning.main;
  const remainingColor = theme.palette.grey[200];
  const trendColor = theme.palette.info.main;

  const data = React.useMemo(() => {
    return (tasks || []).slice(0, maxBars).map((t, idx) => {
      const sc = clamp0to100(getScore(t));
      const score = sc === null ? null : sc;
      return {
        idx,
        taskId: t.task_id,
        name: truncateLabel(t.title || "Task", 20),
        fullName: toStr(t.title || "Task"),
        earned: score === null ? 0 : score,
        remaining: score === null ? 100 : 100 - score,
        score: score === null ? null : score,
      };
    });
  }, [tasks, getScore, maxBars]);

  const hasMore = (tasks || []).length > maxBars;
  const hasAny = data.length > 0;

  const containerMinWidth = Math.max(860, data.length * 84);
  const gridStroke = theme.palette.divider;

  const CustomTooltip = ({ active, payload, label }) => {
    if (!active || !payload || !payload.length) return null;

    const row = payload?.[0]?.payload || null;
    const earned = payload.find((p) => p.dataKey === "earned")?.value ?? 0;
    const remaining = payload.find((p) => p.dataKey === "remaining")?.value ?? 0;

    return (
      <Box
        sx={{
          bgcolor: "background.paper",
          border: (t) => `1px solid ${t.palette.divider}`,
          borderRadius: 2,
          boxShadow: "0 14px 40px rgba(0,0,0,0.14)",
          p: 1.25,
          minWidth: 220,
        }}
      >
        <Typography sx={{ fontWeight: 950, fontSize: 13 }}>
          {row?.fullName || label || "Task"}
        </Typography>
        <Divider sx={{ my: 0.75 }} />
        <Stack spacing={0.4}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="caption" sx={{ opacity: 0.75 }}>
              Earned
            </Typography>
            <Typography variant="caption" sx={{ fontWeight: 950 }}>
              {Math.round(Number(earned) * 10) / 10}%
            </Typography>
          </Stack>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="caption" sx={{ opacity: 0.75 }}>
              Remaining
            </Typography>
            <Typography variant="caption" sx={{ fontWeight: 950 }}>
              {Math.round(Number(remaining) * 10) / 10}%
            </Typography>
          </Stack>
          {row?.score !== null ? (
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="caption" sx={{ opacity: 0.75 }}>
                Score
              </Typography>
              <Typography variant="caption" sx={{ fontWeight: 950 }}>
                {Math.round(Number(row.score) * 10) / 10}%
              </Typography>
            </Stack>
          ) : (
            <Typography variant="caption" sx={{ opacity: 0.75 }}>
              Not graded yet
            </Typography>
          )}
        </Stack>
      </Box>
    );
  };

  return (
    <Box>
      <Box
        sx={{
          borderRadius: 2.75,
          border: (t) => `1px solid ${t.palette.divider}`,
          bgcolor: "background.paper",
          overflowX: "auto",
          p: { xs: 1.25, md: 2 },
        }}
      >
        {!hasAny ? (
          <Box sx={{ height, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Typography variant="body2" sx={{ opacity: 0.75 }}>
              No tasks in this term.
            </Typography>
          </Box>
        ) : (
          <Box sx={{ minWidth: containerMinWidth, height }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 12, right: 18, left: 0, bottom: 40 }}>
                <CartesianGrid stroke={gridStroke} strokeDasharray="4 6" />
                <XAxis
                  dataKey="name"
                  interval={0}
                  tickMargin={14}
                  tick={{ fontSize: 12, fill: theme.palette.text.secondary }}
                  angle={-25}
                  textAnchor="end"
                  height={56}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 12, fill: theme.palette.text.secondary }}
                  tickMargin={10}
                  width={42}
                />
                <ReTooltip content={<CustomTooltip />} />
                <Legend
                  wrapperStyle={{
                    paddingTop: 6,
                    fontSize: 12,
                    color: theme.palette.text.secondary,
                  }}
                />
                <Bar
                  dataKey="earned"
                  name="Earned"
                  stackId="a"
                  fill={earnedColor}
                  radius={[10, 10, 0, 0]}
                  maxBarSize={44}
                />
                <Bar
                  dataKey="remaining"
                  name="Remaining"
                  stackId="a"
                  fill={remainingColor}
                  radius={[0, 0, 10, 10]}
                  maxBarSize={44}
                />
                {showTrend ? (
                  <Line
                    type="monotone"
                    dataKey="score"
                    name="Trend"
                    stroke={trendColor}
                    strokeWidth={3}
                    dot={{ r: 4 }}
                    connectNulls={false}
                  />
                ) : null}
              </ComposedChart>
            </ResponsiveContainer>
          </Box>
        )}
      </Box>

      {hasMore ? (
        <Typography variant="caption" sx={{ display: "block", mt: 0.9, opacity: 0.75 }}>
          Showing first {maxBars} tasks for readability.
        </Typography>
      ) : null}
    </Box>
  );
}

/* =========================================================
   Comment UI (View mode looks strong, not “disabled/opaque”)
   ========================================================= */
function CommentPanel({
  value,
  existing,
  editMode,
  dirty,
  saving,
  errMsg,
  justSaved,
  onEdit,
  onChange,
  onSave,
  onCancel,
}) {
  const theme = useTheme();

  return (
    <Box
      sx={{
        borderRadius: 2.75,
        border: (t) => `1px solid ${t.palette.divider}`,
        bgcolor: "background.paper",
        p: { xs: 1.75, md: 2 },
      }}
    >
      <Stack spacing={1.25}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1}
          alignItems={{ xs: "flex-start", sm: "center" }}
          justifyContent="space-between"
        >
          <Box>
            <Typography sx={{ fontWeight: 950 }}>Term Comment</Typography>
            <Typography variant="caption" sx={{ opacity: 0.75 }}>
              {existing
                ? editMode
                  ? "Editing… save when done."
                  : "Saved. Click the edit icon to update."
                : "Write a term comment and save."}
            </Typography>
          </Box>

          <Stack direction="row" spacing={0.75} alignItems="center">
            {justSaved ? (
              <Chip
                icon={<CheckCircleIcon />}
                label="Saved"
                size="small"
                color="success"
                variant="outlined"
                sx={{ borderRadius: 999, fontWeight: 900 }}
              />
            ) : null}

            {errMsg ? (
              <Tooltip title={errMsg}>
                <Chip
                  icon={<ErrorOutlineIcon />}
                  label="Error"
                  size="small"
                  color="error"
                  variant="outlined"
                  sx={{ borderRadius: 999, fontWeight: 900 }}
                />
              </Tooltip>
            ) : null}

            {!editMode && existing ? (
              <Tooltip title="Edit comment">
                <IconButton
                  onClick={onEdit}
                  sx={{
                    borderRadius: 2,
                    border: (t) => `1px solid ${t.palette.divider}`,
                    bgcolor: "background.paper",
                    "&:hover": { bgcolor: "grey.50" },
                  }}
                >
                  <EditIcon />
                </IconButton>
              </Tooltip>
            ) : (
              <Tooltip title={dirty ? "Save changes" : "No changes"}>
                <span>
                  <IconButton
                    onClick={onSave}
                    disabled={saving || !dirty}
                    sx={{
                      borderRadius: 2,
                      border: (t) => `1px solid ${t.palette.divider}`,
                      bgcolor: dirty ? "warning.main" : "background.paper",
                      color: dirty ? "warning.contrastText" : "text.primary",
                      "&:hover": { bgcolor: dirty ? "warning.dark" : "grey.50" },
                    }}
                  >
                    <SaveIcon />
                  </IconButton>
                </span>
              </Tooltip>
            )}

            {saving ? <CircularProgress size={18} /> : null}
          </Stack>
        </Stack>

        {!editMode ? (
          <Box
            sx={{
              borderRadius: 2.25,
              border: (t) => `1px solid ${t.palette.divider}`,
              bgcolor: theme.palette.grey[50],
              p: 2,
              minHeight: 160,
            }}
          >
            {String(value || "").trim() ? (
              <Typography
                sx={{
                  fontSize: 14.5,
                  lineHeight: 1.6,
                  whiteSpace: "pre-wrap",
                  color: "text.primary",
                }}
              >
                {value}
              </Typography>
            ) : (
              <Typography sx={{ opacity: 0.75, fontSize: 14.5 }}>
                No comment yet.
              </Typography>
            )}
          </Box>
        ) : (
          <TextField
            value={value}
            onChange={(e) => onChange(e.target.value)}
            multiline
            minRows={7}
            fullWidth
            placeholder="Write a term comment…"
            sx={{
              "& .MuiOutlinedInput-root": {
                borderRadius: 2.25,
                bgcolor: "background.paper",
                transition: "box-shadow 140ms ease, border-color 140ms ease",
                "&:focus-within": {
                  boxShadow: "0 0 0 4px rgba(255,152,0,0.18)",
                },
              },
            }}
          />
        )}

        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="caption" sx={{ opacity: 0.75 }}>
            {editMode ? (dirty ? "Unsaved changes" : "No changes") : "View mode"}
          </Typography>

          {editMode ? (
            <Button
              size="small"
              variant="text"
              sx={{ textTransform: "none", fontWeight: 900 }}
              onClick={onCancel}
            >
              Cancel
            </Button>
          ) : null}
        </Stack>

        {errMsg ? (
          <Typography variant="caption" sx={{ color: "error.main" }}>
            {errMsg}
          </Typography>
        ) : null}
      </Stack>
    </Box>
  );
}

/* =========================
   Main View
   ========================= */

export function GradebookView({ selectedClassId, classDetail, loadingDetail, detailError }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));

  const selectedSection = classDetail?.section || null;
  const canLoad = !!selectedSection?.section_id;

  const [tab, setTab] = React.useState(0); // 0=Grades, 1=Term Comments
  const [termNumber, setTermNumber] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [payload, setPayload] = React.useState(null);

  // inline edit state (grades)
  const [draftByKey, setDraftByKey] = React.useState(() => new Map());
  const [savingByKey, setSavingByKey] = React.useState(() => new Map());
  const [saveErrorByKey, setSaveErrorByKey] = React.useState(() => new Map());

  // NEW: local grade map to avoid reloading the table on save
  const [gradeByStudentTaskLocal, setGradeByStudentTaskLocal] = React.useState(() => new Map());

  // NEW: autosave queue (every 3 minutes)
  const AUTO_SAVE_MS = 3 * 60 * 1000;
  const pendingSaveRef = React.useRef(new Map()); // k -> { studentId, taskId, valueStr }
  const [pendingCount, setPendingCount] = React.useState(0);

  // NEW: floating "Save now" UI state
  const [saveNowBusy, setSaveNowBusy] = React.useState(false);
  const [saveNowJustSavedAt, setSaveNowJustSavedAt] = React.useState(0);

  // term comments
  const [termCommentByStudent, setTermCommentByStudent] = React.useState(() => new Map());
  const [originalTermCommentByStudent, setOriginalTermCommentByStudent] = React.useState(() => new Map());
  const [commentEditModeByStudent, setCommentEditModeByStudent] = React.useState(() => new Map());
  const [commentSavingByStudent, setCommentSavingByStudent] = React.useState(() => new Map());
  const [commentErrorByStudent, setCommentErrorByStudent] = React.useState(() => new Map());
  const [commentJustSavedByStudent, setCommentJustSavedByStudent] = React.useState(() => new Map());
  const [commentsLoaded, setCommentsLoaded] = React.useState(false);

  // roster dropdown for tab 2
  const [selectedStudentId, setSelectedStudentId] = React.useState("");

  // pdf generation
  const [pdfBusy, setPdfBusy] = React.useState(false);
  const [pdfError, setPdfError] = React.useState("");

  const openTask = (tid) => {
    if (!tid) return;
    navigate(`/schooladmin/tasks/${encodeURIComponent(String(tid))}`, {
      state: { from: `${location.pathname}${location.search}` },
    });
  };

  const load = React.useCallback(async () => {
    if (!selectedSection?.section_id) return;

    const url = `${API_BASE}/teacher/grades/sections/${encodeURIComponent(
      String(selectedSection.section_id)
    )}/gradebook`;

    setLoading(true);
    setError("");

    try {
      const data = await fetchJsonAuthed(auth, url);
      setPayload(data);
    } catch (e) {
      setError(e?.message || "Failed to load gradebook");
      setPayload(null);
    } finally {
      setLoading(false);
    }
  }, [auth, selectedSection?.section_id]);

  React.useEffect(() => {
    if (!canLoad) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canLoad]);

  // Parse payload (students/tasks + initial grades)
  const normalizedFromPayload = React.useMemo(() => {
    const data = payload && payload.data ? payload.data : payload;

    const studentsRaw = data?.students || [];
    const tasksRaw = data?.tasks || [];
    const gradesRaw = data?.grades || [];

    const students = Array.isArray(studentsRaw)
      ? studentsRaw
          .map((s) => ({
            student_id: toStr(s.student_id ?? s.studentId ?? ""),
            full_name: toStr(s.full_name ?? ""),
            student_no: toStr(s.student_no ?? ""),
            year_level: s.year_level ?? null,
          }))
          .filter((s) => !!s.student_id)
      : [];

    const tasks = Array.isArray(tasksRaw)
      ? tasksRaw
          .map((t) => {
            const id = t.task_id ?? t.taskId ?? t.id;
            if (!id) return null;
            const dueAt = t.due_at ?? t.dueAt ?? null;
            return {
              task_id: toStr(id),
              title: toStr(t.title ?? t.name ?? ""),
              type: toStr(t.type ?? ""),
              due: dueAt ? toStr(dueAt).slice(0, 10) : "",
              weight: toNum(t.weight ?? 1) ?? 1,
              term_number: t.term_number === null || t.term_number === undefined ? null : Number(t.term_number),
            };
          })
          .filter(Boolean)
      : [];

    const gradeByStudentTask = new Map();
    if (Array.isArray(gradesRaw)) {
      for (const g of gradesRaw) {
        const taskId = g.task_id ?? g.taskId;
        const studentId = g.student_id ?? g.studentId;
        if (!taskId || !studentId) continue;
        const k = stableKey(studentId, taskId);
        gradeByStudentTask.set(k, {
          grade_id: toStr(g.grade_id ?? ""),
          student_id: toStr(studentId),
          task_id: toStr(taskId),
          score_raw: toNum(g.score_raw),
          feedback: g.feedback ?? null,
          graded_at: g.graded_at ?? null,
        });
      }
    }

    return { students, tasks, gradeByStudentTask };
  }, [payload]);

  // Keep local grade map in sync when we (re)load payload
  React.useEffect(() => {
    setGradeByStudentTaskLocal(new Map(normalizedFromPayload.gradeByStudentTask));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedFromPayload.gradeByStudentTask]);

  // This is the version the UI uses (local grades, no reload on save)
  const normalized = React.useMemo(() => {
    return {
      students: normalizedFromPayload.students,
      tasks: normalizedFromPayload.tasks,
      gradeByStudentTask: gradeByStudentTaskLocal,
    };
  }, [normalizedFromPayload.students, normalizedFromPayload.tasks, gradeByStudentTaskLocal]);

  // default selected student for tab 2
  React.useEffect(() => {
    if (!normalized.students.length) return;
    if (selectedStudentId) return;
    setSelectedStudentId(String(normalized.students[0].student_id));
  }, [normalized.students, selectedStudentId]);

  const termOptions = React.useMemo(() => {
    const set = new Set();
    for (const t of normalized.tasks) {
      if (t.term_number !== null && t.term_number !== undefined) set.add(Number(t.term_number));
    }
    return Array.from(set.values())
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
  }, [normalized.tasks]);

  React.useEffect(() => {
    if (!termOptions.length) return;
    if (termNumber) return;
    setTermNumber(String(termOptions[0]));
  }, [termOptions, termNumber]);

  const tasksInTerm = React.useMemo(() => {
    const tn = termNumber === "" ? null : Number(termNumber);
    const filtered = tn === null ? normalized.tasks : normalized.tasks.filter((t) => Number(t.term_number) === tn);

    return [...filtered].sort((a, b) => {
      const da = a.due ? new Date(a.due).getTime() : Number.POSITIVE_INFINITY;
      const db = b.due ? new Date(b.due).getTime() : Number.POSITIVE_INFINITY;
      if (da !== db) return da - db;
      return (a.title || "").localeCompare(b.title || "");
    });
  }, [normalized.tasks, termNumber]);

  const headerTitle =
    selectedSection?.subject_name
      ? `${selectedSection.subject_name} (${selectedSection.class_name})`
      : selectedSection?.class_name || "Class";

  const currentTermLabel = termNumber ? termLabelFromNumber(termNumber) : "Term";

  const getScore = React.useCallback(
    (studentId, taskId) => {
      const g = normalized.gradeByStudentTask.get(stableKey(studentId, taskId));
      return toNum(g?.score_raw);
    },
    [normalized.gradeByStudentTask]
  );

  const getDraft = React.useCallback(
    (studentId, taskId) => {
      const k = stableKey(studentId, taskId);
      if (draftByKey.has(k)) return draftByKey.get(k);
      const sc = getScore(studentId, taskId);
      return sc === null ? "" : String(sc);
    },
    [draftByKey, getScore]
  );

  const termPercentForStudent = React.useCallback(
    (studentId) =>
      computeTermPercent({
        studentId,
        tasksInTerm,
        gradeByStudentTask: normalized.gradeByStudentTask,
      }),
    [tasksInTerm, normalized.gradeByStudentTask]
  );

  // ====== ACADEMIC YEAR DERIVATION ======
  const derivedAcademicYear = React.useMemo(() => {
    const data = payload && payload.data ? payload.data : payload;

    const fromPayloadSection = data?.section?.academic_year;
    if (fromPayloadSection !== null && fromPayloadSection !== undefined && String(fromPayloadSection).trim() !== "") {
      return String(fromPayloadSection).trim();
    }

    const units = Array.isArray(data?.units) ? data.units : [];
    const fromUnits =
      units.find(
        (u) =>
          u?.academic_year !== null &&
          u?.academic_year !== undefined &&
          String(u.academic_year).trim() !== ""
      )?.academic_year ?? "";

    return fromUnits ? String(fromUnits).trim() : "";
  }, [payload]);

  // =========================================================
  // NEW: Queue-only entry + autosave every 3 minutes (no reload)
  // =========================================================
  const queueGradeAutosave = React.useCallback((studentId, taskId, valueStr) => {
    const k = stableKey(studentId, taskId);
    pendingSaveRef.current.set(k, {
      studentId: String(studentId),
      taskId: String(taskId),
      valueStr: String(valueStr ?? ""),
    });
    setPendingCount(pendingSaveRef.current.size);

    // clear prior cell error while user is editing
    setSaveErrorByKey((prev) => {
      const next = new Map(prev);
      next.delete(k);
      return next;
    });
  }, []);

  const saveInlineGradeImmediate = React.useCallback(
    async ({ studentId, taskId, valueStr }) => {
      const k = stableKey(studentId, taskId);
     // const raw = valueStr === "" ? null : clamp0to100(valueStr);

        const rawUnrounded = valueStr === "" ? null : clamp0to100(valueStr);
   // Prevent long JS float strings like 55.99999999999999 which can exceed varchar(10) on the backend.
  const raw =  rawUnrounded === null ? null : Math.round(Number(rawUnrounded) * 100) / 100;

      // Keep old behavior: don't send "empty" as null (prevents accidental clears)
      if (raw === null) return;

      setSavingByKey((prev) => new Map(prev).set(k, true));
      setSaveErrorByKey((prev) => new Map(prev).set(k, null));

      try {
        const url = `${API_BASE}/teacher/grades/tasks/${encodeURIComponent(
          String(taskId)
        )}/students/${encodeURIComponent(String(studentId))}`;

        await fetchJsonAuthed(auth, url, { method: "PUT", body: { score_raw: raw } });

        // DO NOT call load() here => prevents table refresh / focus loss / "one errors out"
        setGradeByStudentTaskLocal((prev) => {
          const next = new Map(prev);
          const existing = next.get(k) || {
            grade_id: "",
            student_id: String(studentId),
            task_id: String(taskId),
            score_raw: null,
            feedback: null,
            graded_at: null,
          };
          next.set(k, {
            ...existing,
            score_raw: raw,
            graded_at: existing.graded_at ?? new Date().toISOString(),
          });
          return next;
        });

        // clear draft so input shows saved value (but without reloading)
        setDraftByKey((prev) => {
          const next = new Map(prev);
          next.delete(k);
          return next;
        });
      } catch (e) {
        const msg = e?.message || "Failed to save grade";
        setSaveErrorByKey((prev) => new Map(prev).set(k, msg));
      } finally {
        setSavingByKey((prev) => new Map(prev).set(k, false));
      }
    },
    [auth]
  );

  const flushPendingAutosaves = React.useCallback(async () => {
    const entries = Array.from(pendingSaveRef.current.entries());
    if (entries.length === 0) return;

    // snapshot & clear queue first
    pendingSaveRef.current = new Map();
    setPendingCount(0);

    // save sequentially (stable, avoids backend spikes/races)
    for (const [, job] of entries) {
      await saveInlineGradeImmediate({
        studentId: job.studentId,
        taskId: job.taskId,
        valueStr: job.valueStr,
      });
    }
  }, [saveInlineGradeImmediate]);

  // Autosave every 3 minutes ONLY
  React.useEffect(() => {
    const id = setInterval(() => {
      flushPendingAutosaves();
    }, AUTO_SAVE_MS);
    return () => clearInterval(id);
  }, [AUTO_SAVE_MS, flushPendingAutosaves]);

  // Flush on leaving page / refresh
  React.useEffect(() => {
    const handler = () => {
      flushPendingAutosaves();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [flushPendingAutosaves]);

  // Flush when switching away from Grade Entry tab
  React.useEffect(() => {
    if (tab !== 0) flushPendingAutosaves();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // Flush when changing term (so term % is consistent)
  React.useEffect(() => {
    flushPendingAutosaves();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termNumber]);

  // Floating Save Now button handler
  const handleSaveNow = React.useCallback(async () => {
    if (saveNowBusy) return;
    if (pendingSaveRef.current.size === 0) return;

    setSaveNowBusy(true);
    try {
      await flushPendingAutosaves();
      setSaveNowJustSavedAt(Date.now());
    } finally {
      setSaveNowBusy(false);
    }
  }, [flushPendingAutosaves, saveNowBusy]);

  React.useEffect(() => {
    if (!saveNowJustSavedAt) return;
    const id = setTimeout(() => setSaveNowJustSavedAt(0), 2200);
    return () => clearTimeout(id);
  }, [saveNowJustSavedAt]);

  // =========================
  // Term comment backend I/O
  // =========================
  const loadTermComments = React.useCallback(async () => {
    if (!selectedSection?.section_id) return;
    if (!termNumber) return;

    const sectionId = String(selectedSection.section_id);
    const academicYear = derivedAcademicYear;

    const url =
      `${API_BASE}/teacher/grades/sections/${encodeURIComponent(sectionId)}` +
      `/terms/${encodeURIComponent(String(termNumber))}/comments` +
      (academicYear ? `?academic_year=${encodeURIComponent(academicYear)}` : "");

    try {
      const data = await fetchJsonAuthed(auth, url);
      const rows = data?.comments || data?.rows || data?.data || [];
      const next = new Map();
      for (const r of rows) {
        const sid = toStr(r.student_id ?? r.studentId ?? "");
        if (!sid) continue;
        next.set(sid, toStr(r.teacher_comment ?? r.comment ?? ""));
      }

      setTermCommentByStudent(next);
      setOriginalTermCommentByStudent(next);

      // if existing comment => start view mode; if empty => allow typing immediately
      setCommentEditModeByStudent(() => {
        const m = new Map();
        for (const s of normalized.students) {
          const sid = String(s.student_id);
          const existing = (next.get(sid) || "").trim();
          m.set(sid, existing.length === 0);
        }
        return m;
      });

      setCommentsLoaded(true);
    } catch (e) {
      setCommentsLoaded(true);
      // eslint-disable-next-line no-console
      console.error("Failed to load term comments:", e);
    }
  }, [auth, selectedSection?.section_id, termNumber, derivedAcademicYear, normalized.students]);

  React.useEffect(() => {
    if (!selectedSection?.section_id) return;
    if (!termNumber) return;
    if (tab !== 1) return;
    setCommentsLoaded(false);
    loadTermComments();
  }, [selectedSection?.section_id, termNumber, tab, loadTermComments]);

  const isCommentDirty = React.useCallback(
    (sid) => {
      const cur = (termCommentByStudent.get(sid) || "").replace(/\r\n/g, "\n");
      const orig = (originalTermCommentByStudent.get(sid) || "").replace(/\r\n/g, "\n");
      return cur !== orig;
    },
    [termCommentByStudent, originalTermCommentByStudent]
  );

  const saveTermComment = React.useCallback(
    async (studentId, { exitEditMode = true } = {}) => {
      if (!selectedSection?.section_id) return;
      if (!termNumber) return;

      const sid = String(studentId);
      const sectionId = String(selectedSection.section_id);
      const academicYear = derivedAcademicYear;

      const comment = termCommentByStudent.get(sid) || "";

      const url =
        `${API_BASE}/teacher/grades/sections/${encodeURIComponent(sectionId)}` +
        `/terms/${encodeURIComponent(String(termNumber))}` +
        `/students/${encodeURIComponent(sid)}/comment`;

      setCommentSavingByStudent((prev) => new Map(prev).set(sid, true));
      setCommentErrorByStudent((prev) => new Map(prev).set(sid, null));

      try {
        await fetchJsonAuthed(auth, url, {
          method: "PUT",
          body: {
            teacher_comment: comment,
            ...(academicYear ? { academic_year: academicYear } : {}),
          },
        });

        setOriginalTermCommentByStudent((prev) => new Map(prev).set(sid, comment));
        setCommentJustSavedByStudent((prev) => new Map(prev).set(sid, Date.now()));

        if (exitEditMode) {
          setCommentEditModeByStudent((prev) => new Map(prev).set(sid, false));
        }
      } catch (e) {
        setCommentErrorByStudent((prev) =>
          new Map(prev).set(sid, e?.message || "Failed to save comment")
        );
      } finally {
        setCommentSavingByStudent((prev) => new Map(prev).set(sid, false));
      }
    },
    [auth, selectedSection?.section_id, termNumber, termCommentByStudent, derivedAcademicYear]
  );

  // expire “saved” badge
  React.useEffect(() => {
    const t = setInterval(() => {
      setCommentJustSavedByStudent((prev) => {
        if (!prev || prev.size === 0) return prev;
        const next = new Map(prev);
        const now = Date.now();
        for (const [sid, ts] of next.entries()) {
          if (now - ts > 2200) next.delete(sid);
        }
        return next;
      });
    }, 450);
    return () => clearInterval(t);
  }, []);

  async function handleGenerateClassTermPdf() {
    if (!selectedSection?.section_id) return;
    setPdfError("");
    setPdfBusy(true);

    try {
      const sectionId = String(selectedSection.section_id);
      const q = derivedAcademicYear ? `?academic_year=${encodeURIComponent(derivedAcademicYear)}` : "";
      const url = `${API_BASE}/teacher/grades/sections/${encodeURIComponent(sectionId)}/reports/term-report.pdf${q}`;

      const blob = await fetchBlobAuthed(auth, url);
      const objUrl = URL.createObjectURL(blob);

      // open in new tab
      window.open(objUrl, "_blank", "noopener,noreferrer");

      // cleanup later
      setTimeout(() => URL.revokeObjectURL(objUrl), 60_000);
    } catch (e) {
      setPdfError(e?.message || "Failed to generate PDF");
    } finally {
      setPdfBusy(false);
    }
  }

  if (!selectedClassId || !selectedSection) {
    return (
      <Paper
        elevation={0}
        sx={{
          p: 3,
          borderRadius: 3,
          bgcolor: "background.paper",
          border: "1px solid rgba(226,232,240,0.9)",
          boxShadow: "0 10px 30px rgba(0,0,0,0.05)",
        }}
      >
        {loadingDetail ? (
          <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 3 }}>
            <CircularProgress size={22} />
            <Typography variant="body2">Loading class details…</Typography>
          </Stack>
        ) : detailError ? (
          <Typography color="error" variant="body2">
            {detailError}
          </Typography>
        ) : (
          <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }}>
            Select a class, then open <strong>Gradebook</strong>.
          </Typography>
        )}
      </Paper>
    );
  }

  const hasStudents = normalized.students.length > 0;
  const hasTasks = tasksInTerm.length > 0;

  const selectedStudent = hasStudents
    ? normalized.students.find((x) => String(x.student_id) === String(selectedStudentId)) || normalized.students[0]
    : null;

  const selectedSid = selectedStudent ? String(selectedStudent.student_id) : "";
  const selectedTermPct = selectedSid ? termPercentForStudent(selectedSid) : null;

  const existingComment = selectedSid
    ? (originalTermCommentByStudent.get(selectedSid) || "").trim().length > 0
    : false;

  const selectedEditMode = selectedSid ? !!commentEditModeByStudent.get(selectedSid) : false;
  const selectedDirty = selectedSid ? isCommentDirty(selectedSid) : false;
  const selectedSaving = selectedSid ? !!commentSavingByStudent.get(selectedSid) : false;
  const selectedErrMsg = selectedSid ? commentErrorByStudent.get(selectedSid) : null;
  const selectedJustSaved = selectedSid ? commentJustSavedByStudent.has(selectedSid) : false;

  return (
    <Paper
      elevation={0}
      sx={{
        p: { xs: 2, md: 3 },
        borderRadius: 3,
        bgcolor: "background.paper",
        border: "1px solid rgba(226,232,240,0.9)",
        boxShadow: "0 14px 38px rgba(0,0,0,0.06)",
        position: "relative",
      }}
    >
      {/* FLOATING SAVE NOW BUTTON (only on Grade Entry tab) */}
      {tab === 0 ? (
        <Box
          sx={{
            position: "fixed",
            right: { xs: 14, md: 22 },
            bottom: { xs: 14, md: 22 },
            zIndex: 1500,
            display: "flex",
            alignItems: "center",
            gap: 1,
            pointerEvents: "none",
          }}
        >
          {/* pending pill */}
          {pendingCount > 0 ? (
            <Chip
              label={`${pendingCount} pending`}
              color="warning"
              variant="filled"
              sx={{ borderRadius: 999, fontWeight: 950, boxShadow: "0 12px 28px rgba(0,0,0,0.14)" }}
            />
          ) : saveNowJustSavedAt ? (
            <Chip
              icon={<CheckCircleIcon />}
              label="Saved"
              color="success"
              variant="outlined"
              sx={{ borderRadius: 999, fontWeight: 950, bgcolor: "background.paper", boxShadow: "0 12px 28px rgba(0,0,0,0.14)" }}
            />
          ) : null}

          <Tooltip
            title={
              pendingCount > 0
                ? "Save all queued grades now"
                : saveNowJustSavedAt
                  ? "Saved"
                  : "No queued changes"
            }
          >
            <span style={{ pointerEvents: "auto" }}>
              <Button
                variant="contained"
                color={pendingCount > 0 ? "warning" : "inherit"}
                startIcon={
                  saveNowBusy ? (
                    <CircularProgress size={16} sx={{ color: "inherit" }} />
                  ) : saveNowJustSavedAt ? (
                    <CheckCircleIcon />
                  ) : (
                    <SaveIcon />
                  )
                }
                onClick={handleSaveNow}
                disabled={saveNowBusy || pendingCount === 0}
                sx={{
                  borderRadius: 999,
                  textTransform: "none",
                  fontWeight: 950,
                  px: 2,
                  boxShadow: "0 14px 34px rgba(0,0,0,0.18)",
                }}
              >
                {saveNowBusy ? "Saving…" : "Save now"}
              </Button>
            </span>
          </Tooltip>
        </Box>
      ) : null}

      {/* Header */}
      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={2}
        justifyContent="space-between"
        alignItems={{ xs: "flex-start", md: "center" }}
        sx={{ mb: 2.25 }}
      >
        <Stack direction="row" spacing={1.75} alignItems="center" sx={{ minWidth: 0 }}>
          <Box
            sx={{
              width: 46,
              height: 46,
              borderRadius: 2.25,
              bgcolor: "warning.main",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "warning.contrastText",
              boxShadow: "0 10px 26px rgba(0,0,0,0.12)",
            }}
          >
            <GradeIcon />
          </Box>

          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" sx={{ fontWeight: 950 }} noWrap>
              Gradebook • {headerTitle}
            </Typography>
            <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }} noWrap>
              {selectedSection.year_level ? `Year ${selectedSection.year_level}` : "Year level N/A"}
              {selectedSection.section_code ? ` • ${selectedSection.section_code}` : ""}
              {derivedAcademicYear ? ` • ${derivedAcademicYear}` : ""}
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" spacing={1.25} alignItems="center">
          <FormControl size="small" sx={{ minWidth: 240 }}>
            <InputLabel>Term</InputLabel>
            <Select value={termNumber} label="Term" onChange={(e) => setTermNumber(e.target.value)}>
              {termOptions.length === 0 ? (
                <MenuItem value="">
                  <em>No terms</em>
                </MenuItem>
              ) : null}
              {termOptions.map((t) => (
                <MenuItem key={t} value={String(t)}>
                  {termLabelFromNumber(t)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            sx={{ borderRadius: 999, textTransform: "none", px: 2, fontWeight: 900 }}
            onClick={async () => {
              // IMPORTANT: flush pending first so refresh doesn't "fight" your queued entries
              await flushPendingAutosaves();
              load();
            }}
            disabled={loading}
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      {/* Tabs */}
      <Box
        sx={{
          borderRadius: 2.75,
          border: (t) => `1px solid ${t.palette.divider}`,
          overflow: "hidden",
          mb: 2,
          bgcolor: "background.paper",
        }}
      >
        <Tabs
          value={tab}
          onChange={(_, v) => setTab(v)}
          variant="fullWidth"
          sx={{
            bgcolor: "grey.50",
            "& .MuiTab-root": { fontWeight: 950, textTransform: "none", py: 1.3 },
            "& .MuiTabs-indicator": { height: 3, borderRadius: 999 },
          }}
        >
          <Tab label={`Grade Entry (${tasksInTerm.length} tasks)`} />
          <Tab label="Term Comments" />
        </Tabs>

        <Box sx={{ p: 2, borderTop: (t) => `1px solid ${t.palette.divider}` }}>
          <Alert severity="info" sx={{ borderRadius: 2.25, "& .MuiAlert-icon": { alignItems: "center" } }}>
            Grades are queued while you type and auto-save every <b>3 minutes</b> (no page reload while entering).
            {pendingCount > 0 ? (
              <>
                {" "}
                <b>{pendingCount}</b> pending change{pendingCount === 1 ? "" : "s"}.
              </>
            ) : null}{" "}
            Each task contributes its <b>weight %</b> to the term total. (Current view: <b>{currentTermLabel}</b>)
          </Alert>
        </Box>
      </Box>

      {loading && (
        <Box sx={{ py: 5, display: "flex", alignItems: "center", justifyContent: "center", gap: 1 }}>
          <CircularProgress size={22} />
          <Typography variant="body2">Loading gradebook…</Typography>
        </Box>
      )}

      {!loading && error && (
        <Typography color="error" variant="body2" sx={{ mb: 1.5 }}>
          {error}
        </Typography>
      )}

      {!loading && !error && (!hasStudents || !hasTasks) && (
        <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }}>
          {!hasStudents ? "No students found for this section." : "No tasks found for this term."}
        </Typography>
      )}

      {/* TAB 1: Grade entry table */}
      {!loading && !error && hasStudents && hasTasks && tab === 0 && (
        <>
          <TableContainer
            sx={{
              border: (t) => `1px solid ${t.palette.divider}`,
              borderRadius: 2.75,
              overflowX: "auto",
              bgcolor: "background.paper",
            }}
          >
            <Table size="medium" sx={{ minWidth: isMobile ? 1280 : 1120 }}>
              <TableHead>
                <TableRow>
                  <TableCell
                    sx={{
                      fontWeight: 950,
                      fontSize: 13,
                      position: "sticky",
                      left: 0,
                      bgcolor: "#fff",
                      zIndex: 3,
                      minWidth: 300,
                      py: 2,
                      borderBottom: (t) => `1px solid ${t.palette.divider}`,
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center">
                      <SchoolIcon sx={{ fontSize: 18, opacity: 0.75 }} />
                      <span>Student</span>
                    </Stack>
                  </TableCell>

                  <TableCell
                    sx={{
                      fontWeight: 950,
                      fontSize: 13,
                      position: "sticky",
                      left: 300,
                      bgcolor: "#fff",
                      zIndex: 3,
                      minWidth: 180,
                      py: 2,
                      borderBottom: (t) => `1px solid ${t.palette.divider}`,
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center">
                      <NumbersIcon sx={{ fontSize: 18, opacity: 0.75 }} />
                      <span>Student No</span>
                    </Stack>
                  </TableCell>

                  <TableCell
                    sx={{
                      fontWeight: 950,
                      fontSize: 13,
                      minWidth: 120,
                      py: 2,
                      borderBottom: (t) => `1px solid ${t.palette.divider}`,
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center">
                      <PercentIcon sx={{ fontSize: 18, opacity: 0.75 }} />
                      <span>Term %</span>
                    </Stack>
                  </TableCell>

                  {tasksInTerm.map((t) => {
                    const title = t.title || "Untitled task";
                    return (
                      <TableCell
                        key={t.task_id}
                        sx={{
                          fontWeight: 950,
                          fontSize: 12,
                          minWidth: 260,
                          py: 2,
                          borderBottom: (th) => `1px solid ${th.palette.divider}`,
                        }}
                      >
                        <Stack spacing={0.75} sx={{ minWidth: 0 }}>
                          <Tooltip title={title} placement="top" arrow>
                            <Button
                              variant="text"
                              onClick={() => openTask(t.task_id)}
                              sx={{
                                p: 0,
                                minWidth: 0,
                                textTransform: "none",
                                justifyContent: "flex-start",
                                fontWeight: 950,
                                fontSize: 12.5,
                                lineHeight: 1.2,
                                "&:hover": { backgroundColor: "transparent", textDecoration: "underline" },
                              }}
                              endIcon={<LaunchIcon sx={{ fontSize: 15, opacity: 0.7 }} />}
                            >
                              <Box
                                component="span"
                                sx={{
                                  display: "-webkit-box",
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: "vertical",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "normal",
                                  textAlign: "left",
                                }}
                              >
                                {title}
                              </Box>
                            </Button>
                          </Tooltip>

                          <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" sx={{ rowGap: 0.75 }}>
                            {t.due ? (
                              <Chip
                                size="small"
                                variant="outlined"
                                sx={{ borderRadius: 999, fontSize: 11, height: 24 }}
                                label={`Due ${compactDue(t.due)}`}
                              />
                            ) : null}
                            {t.type ? (
                              <Chip
                                size="small"
                                variant="outlined"
                                sx={{ borderRadius: 999, fontSize: 11, height: 24 }}
                                label={String(t.type).toUpperCase()}
                              />
                            ) : null}
                            <Chip
                              size="small"
                              variant="outlined"
                              sx={{ borderRadius: 999, fontSize: 11, height: 24 }}
                              label={`w=${Math.round((toNum(t.weight) ?? 0) * 10) / 10}%`}
                            />
                          </Stack>
                        </Stack>
                      </TableCell>
                    );
                  })}
                </TableRow>
              </TableHead>

              <TableBody>
                {normalized.students.map((s) => {
                  const termPct = termPercentForStudent(s.student_id);

                  return (
                    <TableRow key={s.student_id} hover sx={{ "& td": { verticalAlign: "top", py: 1.75 } }}>
                      <TableCell
                        sx={{
                          position: "sticky",
                          left: 0,
                          bgcolor: "#fff",
                          zIndex: 2,
                          minWidth: 300,
                        }}
                      >
                        <Typography sx={{ fontWeight: 950, fontSize: 13.5 }} noWrap>
                          {s.full_name || (s.student_no ? `Student ${s.student_no}` : "Student")}
                        </Typography>
                        <Typography variant="caption" sx={{ display: "block", opacity: 0.75 }} noWrap>
                          {s.year_level ? `Year ${s.year_level}` : ""}
                        </Typography>
                      </TableCell>

                      <TableCell
                        sx={{
                          position: "sticky",
                          left: 300,
                          bgcolor: "#fff",
                          zIndex: 2,
                          minWidth: 180,
                          fontSize: 13.5,
                        }}
                      >
                        {s.student_no || "—"}
                      </TableCell>

                      <TableCell sx={{ fontSize: 13.5, fontWeight: 950 }}>{percentFmt(termPct)}</TableCell>

                      {tasksInTerm.map((t) => {
                        const k = stableKey(s.student_id, t.task_id);
                        const g = normalized.gradeByStudentTask.get(k) || null;

                        const savingCell = !!savingByKey.get(k);
                        const cellErr = saveErrorByKey.get(k);
                        const hasFeedback = !!g?.feedback;

                        const isQueued = pendingSaveRef.current.has(k);

                        return (
                          <TableCell
                            key={`${s.student_id}_${t.task_id}`}
                            sx={{
                              bgcolor: cellErr ? "rgba(211,47,47,0.06)" : "transparent",
                              minWidth: 260,
                            }}
                          >
                            <Stack spacing={0.9}>
                              <TextField
                                size="small"
                                value={getDraft(s.student_id, t.task_id)}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setDraftByKey((prev) => new Map(prev).set(k, v));
                                  // queue only (NO immediate save on blur/enter)
                                  queueGradeAutosave(s.student_id, t.task_id, v);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    // keep queued (prevents reload while moving)
                                    e.preventDefault();
                                    const v = getDraft(s.student_id, t.task_id);
                                    queueGradeAutosave(s.student_id, t.task_id, v);
                                  }
                                }}
                                onBlur={() => {
                                  // keep queued (NO immediate save on blur)
                                  const v = getDraft(s.student_id, t.task_id);
                                  queueGradeAutosave(s.student_id, t.task_id, v);
                                }}
                                type="number"
                                inputProps={{ min: 0, max: 100, step: "any" }}
                                placeholder="—"
                                sx={{
                                  "& .MuiInputBase-root": { fontSize: 14 },
                                  "& .MuiOutlinedInput-root": {
                                    borderRadius: 2,
                                    transition: "box-shadow 140ms ease, border-color 140ms ease",
                                    "&:focus-within": { boxShadow: "0 0 0 4px rgba(255,152,0,0.18)" },
                                  },
                                }}
                              />

                              <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                                <Typography variant="caption" sx={{ opacity: 0.7, fontSize: 12 }}>
                                  {g?.score_raw === null || g?.score_raw === undefined
                                    ? "—"
                                    : `${Math.round(Number(g.score_raw) * 10) / 10}%`}
                                </Typography>

                                <Stack direction="row" spacing={0.75} alignItems="center">
                                  {savingCell ? <CircularProgress size={14} /> : null}
                                  {isQueued && !savingCell ? (
                                    <Tooltip title="Queued for autosave">
                                      <Chip
                                        label="Queued"
                                        size="small"
                                        variant="outlined"
                                        sx={{ height: 22, borderRadius: 999, fontSize: 10, opacity: 0.9 }}
                                      />
                                    </Tooltip>
                                  ) : null}
                                  {hasFeedback ? (
                                    <Tooltip title="Has per-task feedback">
                                      <CommentIcon sx={{ fontSize: 16, opacity: 0.6 }} />
                                    </Tooltip>
                                  ) : null}
                                </Stack>
                              </Stack>

                              {cellErr ? (
                                <Typography variant="caption" sx={{ color: "error.main" }}>
                                  {cellErr}
                                </Typography>
                              ) : null}
                            </Stack>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>

          <Typography variant="caption" sx={{ display: "block", mt: 1.25, opacity: 0.75 }}>
            Tip: Use <b>Tab</b> to move across cells. Your edits are queued and auto-saved every <b>3 minutes</b>.
          </Typography>
        </>
      )}

      {/* TAB 2: Term Comments — single student view + roster dropdown + PDF button */}
      {!loading && !error && hasStudents && hasTasks && tab === 1 && (
        <Box sx={{ mt: 1 }}>
          {/* Top controls */}
          <Stack
            direction={{ xs: "column", md: "row" }}
            justifyContent="space-between"
            alignItems={{ xs: "stretch", md: "center" }}
            spacing={1.5}
            sx={{ mb: 1.5 }}
          >
            <Box>
              <Typography sx={{ fontWeight: 950, fontSize: 15 }}>Term Comments</Typography>
              <Typography variant="caption" sx={{ opacity: 0.75 }}>
                {currentTermLabel} • Select a student from the roster
              </Typography>
            </Box>

            <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ xs: "stretch", sm: "center" }}>
              <FormControl size="small" sx={{ minWidth: 320 }}>
                <InputLabel>Student</InputLabel>
                <Select
                  value={selectedStudentId}
                  label="Student"
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                >
                  {normalized.students.map((s) => (
                    <MenuItem key={s.student_id} value={String(s.student_id)}>
                      {s.full_name || (s.student_no ? `Student ${s.student_no}` : "Student")}
                      {s.student_no ? ` • ${s.student_no}` : ""}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <Button
                variant="contained"
                color="warning"
                startIcon={<PictureAsPdfIcon />}
                onClick={handleGenerateClassTermPdf}
                disabled={pdfBusy}
                sx={{ borderRadius: 999, textTransform: "none", px: 2, fontWeight: 950 }}
              >
                {pdfBusy ? "Generating…" : "Export Class Report PDF"}
              </Button>
            </Stack>
          </Stack>

          {pdfError ? (
            <Typography variant="caption" sx={{ color: "error.main", display: "block", mb: 1 }}>
              {pdfError}
            </Typography>
          ) : null}

          {!commentsLoaded ? (
            <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 1.5 }}>
              <CircularProgress size={18} />
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Loading term comments…
              </Typography>
            </Stack>
          ) : null}

          {/* Single student card */}
          {selectedStudent ? (
            <Paper
              elevation={0}
              sx={{
                borderRadius: 3,
                border: (t) => `1px solid ${t.palette.divider}`,
                bgcolor: "background.paper",
                overflow: "hidden",
              }}
            >
              <Box sx={{ px: { xs: 2, md: 2.5 }, py: 1.75 }}>
                <Stack
                  direction={{ xs: "column", md: "row" }}
                  spacing={1}
                  alignItems={{ xs: "flex-start", md: "center" }}
                  justifyContent="space-between"
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 950 }} noWrap>
                      {selectedStudent.full_name ||
                        (selectedStudent.student_no ? `Student ${selectedStudent.student_no}` : "Student")}
                    </Typography>
                    <Typography variant="caption" sx={{ opacity: 0.75 }}>
                      {selectedStudent.student_no ? `Student No: ${selectedStudent.student_no}` : "Student No: —"}
                      {selectedStudent.year_level ? ` • Year ${selectedStudent.year_level}` : ""}
                    </Typography>
                  </Box>

                  <Stack direction="row" spacing={1} alignItems="center">
                    <Chip
                      label={`Final Grade: ${percentFmt(selectedTermPct)}`}
                      color={selectedTermPct === null ? "default" : "warning"}
                      variant={selectedTermPct === null ? "outlined" : "filled"}
                      sx={{ borderRadius: 999, fontWeight: 950 }}
                    />
                  </Stack>
                </Stack>
              </Box>

              <Divider />

              <Box sx={{ p: { xs: 2, md: 2.5 } }}>
                <Stack spacing={2}>
                  <Box>
                    <Stack direction="row" alignItems="baseline" justifyContent="space-between" sx={{ mb: 1 }}>
                      <Typography sx={{ fontWeight: 950 }}>Performance</Typography>
                      <Typography variant="caption" sx={{ opacity: 0.75 }}>
                        Earned vs Remaining • Trend
                      </Typography>
                    </Stack>

                    {!commentsLoaded ? (
                      <Box
                        sx={{
                          borderRadius: 2.75,
                          border: (t) => `1px solid ${t.palette.divider}`,
                          bgcolor: "background.paper",
                          p: 2,
                        }}
                      >
                        <Skeleton height={22} width="35%" />
                        <Skeleton height={340} />
                      </Box>
                    ) : (
                      <PerformanceChartRecharts
                        tasks={tasksInTerm}
                        getScore={(task) => getScore(selectedSid, task.task_id)}
                        height={360}
                        maxBars={14}
                        showTrend
                      />
                    )}
                  </Box>

                  <CommentPanel
                    value={termCommentByStudent.get(selectedSid) || ""}
                    existing={existingComment}
                    editMode={selectedEditMode}
                    dirty={selectedDirty}
                    saving={selectedSaving}
                    errMsg={selectedErrMsg}
                    justSaved={selectedJustSaved}
                    onEdit={() => setCommentEditModeByStudent((prev) => new Map(prev).set(selectedSid, true))}
                    onChange={(v) => {
                      setTermCommentByStudent((prev) => new Map(prev).set(selectedSid, v));
                      if (!commentEditModeByStudent.get(selectedSid)) {
                        setCommentEditModeByStudent((prev) => new Map(prev).set(selectedSid, true));
                      }
                    }}
                    onSave={() => saveTermComment(selectedSid, { exitEditMode: true })}
                    onCancel={() => {
                      setTermCommentByStudent((prev) =>
                        new Map(prev).set(selectedSid, originalTermCommentByStudent.get(selectedSid) || "")
                      );
                      setCommentEditModeByStudent((prev) => new Map(prev).set(selectedSid, false));
                      setCommentErrorByStudent((prev) => new Map(prev).set(selectedSid, null));
                    }}
                  />
                </Stack>
              </Box>
            </Paper>
          ) : (
            <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }}>
              Select a student to view and edit the term comment.
            </Typography>
          )}
        </Box>
      )}
    </Paper>
  );
}

/* =========================
   Default export wrapper
   ========================= */
export default function SchoolAdminGradebookTermView() {
  const location = useLocation();
  const navigate = useNavigate();

  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const [mobileOpen, setMobileOpen] = useState(false);

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const fullName = appUser?.full_name || "School Admin";
  const school =
    appUser?.school ||
    appUser?.tenant_name ||
    appUser?.tenant_code ||
    "My School";
  const avatarUrl = appUser?.avatar_url || "";

  // Avatar upload (kept non-breaking; upload handler intentionally no-op on this page)
  const fileInputRef = useRef(null);
  const [uploadingAvatar] = useState(false);

  const handleAvatarClick = () => {
    if (fileInputRef.current) fileInputRef.current.click();
  };

  const handleAvatarSelected = () => {
    // Intentionally no-op for this page (matches other SchoolAdmin pages)
  };

  const handleLogout = () => {
    localStorage.removeItem("app_user");
    // keep behavior consistent with other pages
    navigate("/login", { replace: true });
  };

  const handleSidebarViewChange = (view) => {
    if (view === "dashboard") return navigate("/schooladmin/dashboard");
    if (view === "accounts") return navigate("/schooladmin/accounts");
    if (view === "classes") return navigate("/schooladmin/sections");
  };

  const state = location?.state || {};
  const selectedSection = state.selectedSection || null;
  const selectedClassId =
    state.selectedClassId || selectedSection?.class_id || null;

  // Shape expected by GradebookView
  const classDetail = selectedSection ? { section: selectedSection } : null;

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        bgcolor: (t) => t.palette.grey[50],
      }}
    >
      <SchoolAdminTopBar
        isMdUp={isMdUp}
        onOpenMobileNav={() => setMobileOpen(true)}
        fullName={fullName}
        school={school}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarSelected={handleAvatarSelected}
        onAvatarClick={handleAvatarClick}
        onLogout={handleLogout}
      />

      {/* Spacer for fixed AppBar so content isn't hidden under the top bar */}
      <Toolbar />

      <Box sx={{ display: "flex", flexGrow: 1, minHeight: 0 }}>
        <SchoolAdminSidebar
          activeView="classes"
          onViewChange={handleSidebarViewChange}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <Box sx={{ flexGrow: 1, minWidth: 0, overflow: "auto" }}>
          <Box sx={{ p: { xs: 2, md: 3 } }}>
            {!selectedSection ? (
              <Paper
                elevation={0}
                sx={{
                  p: 3,
                  borderRadius: 3,
                  bgcolor: "background.paper",
                  border: "1px solid rgba(226,232,240,0.9)",
                }}
              >
                <Stack spacing={1}>
                  <Typography variant="h6">No section selected</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Please return to Sections and open a section gradebook.
                  </Typography>
                  <Box>
                    <Button
                      variant="contained"
                      onClick={() => navigate("/schooladmin/sections")}
                    >
                      Back to Sections
                    </Button>
                  </Box>
                </Stack>
              </Paper>
            ) : (
              <GradebookView
                selectedClassId={selectedClassId}
                classDetail={classDetail}
                loadingDetail={false}
                detailError={""}
              />
            )}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
