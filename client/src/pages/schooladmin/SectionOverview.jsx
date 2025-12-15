// C:\Users\otunb\openacademy\client\src\pages\schooladmin\SectionOverview.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate, useParams } from "react-router-dom";

import {
  Box,
  Typography,
  Stack,
  Button,
  Paper,
  CircularProgress,
  Divider,
  TextField,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableContainer,
  Pagination,
  Chip,
  IconButton,
  Tooltip,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import GroupIcon from "@mui/icons-material/Group";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import EditIcon from "@mui/icons-material/Edit";
import AssignmentIcon from "@mui/icons-material/Assignment";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import PsychologyIcon from "@mui/icons-material/Psychology";

const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

function fmtDate(d) {
  if (!d) return "-";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString();
}

function joinUrl(base, path) {
  if (!base) return path;
  const b = String(base).replace(/\/+$/, "");
  const p = String(path).startsWith("/") ? path : `/${path}`;
  return `${b}${p}`;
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

function prettyEndpointHint(endpoint) {
  try {
    const u = new URL(endpoint);
    return `${u.origin}${u.pathname}`;
  } catch {
    return endpoint;
  }
}

async function apiGetJson({ endpoint, token, auth, navigate, onError }) {
  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
  });

  const { text, json, isHtml } = await readBodySafe(res);

  if (!res.ok) {
    const msgFromJson = json && (json.error || json.message);

    if (res.status === 404 && isHtml) {
      const msg = `404 Not Found (got HTML). You're probably calling the wrong server or wrong route.
Endpoint: ${prettyEndpointHint(endpoint)}
API base in client: ${API_BASE}
Fix: ensure REACT_APP_API_URL points to http://localhost:3001 AND your backend route/mount path matches.`;
      if (typeof onError === "function") onError(msg);
      // eslint-disable-next-line no-console
      console.error("[apiGetJson][404-html]", { endpoint, status: res.status, text });
      return null;
    }

    const msg =
      msgFromJson ||
      (isHtml
        ? `Server returned HTML (not JSON). Status ${res.status}. Endpoint: ${prettyEndpointHint(
            endpoint
          )}`
        : `Request failed (${res.status}). Endpoint: ${prettyEndpointHint(endpoint)}`);

    if (res.status === 401 || res.status === 403) {
      if (typeof onError === "function") onError("Session expired. Please login again.");

      try {
        if (auth?.removeUser) await auth.removeUser();
      } catch {}

      navigate("/login", { replace: true });
      return null;
    }

    if (typeof onError === "function") onError(msg);
    // eslint-disable-next-line no-console
    console.error("[apiGetJson] error:", {
      endpoint,
      status: res.status,
      msg,
      isHtml,
      text,
    });
    return null;
  }

  if (!json) {
    const msg = isHtml
      ? `Unexpected HTML response from server (expected JSON). Endpoint: ${prettyEndpointHint(endpoint)}`
      : `Empty/invalid JSON response from server. Endpoint: ${prettyEndpointHint(endpoint)}`;
    if (typeof onError === "function") onError(msg);
    // eslint-disable-next-line no-console
    console.error("[apiGetJson] invalid JSON:", { endpoint, isHtml, text });
    return null;
  }

  return json;
}

async function openPdfViaPresign({ apiBase, token, jsonEndpointPath, auth, navigate, onError }) {
  const endpoint = joinUrl(apiBase, jsonEndpointPath);
  const res = await fetch(`${endpoint}?json=1`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  const { json, isHtml, text } = await readBodySafe(res);

  if (!res.ok) {
    const msgFromJson = json && (json.error || json.message);

    if (res.status === 404 && isHtml) {
      const msg = `PDF endpoint not found (404, got HTML).
Endpoint: ${prettyEndpointHint(`${endpoint}?json=1`)}
API base in client: ${API_BASE}
Fix route/mount path on server or adjust client path.`;
      if (typeof onError === "function") onError(msg);
      // eslint-disable-next-line no-console
      console.error("[openPdfViaPresign][404-html]", { endpoint, status: res.status, text });
      return;
    }

    const msg =
      msgFromJson ||
      (isHtml
        ? `PDF endpoint returned HTML. Status ${res.status}.`
        : `PDF fetch failed (${res.status}).`);

    if (res.status === 401 || res.status === 403) {
      if (typeof onError === "function") onError("Session expired. Please login again.");
      try {
        if (auth?.removeUser) await auth.removeUser();
      } catch {}
      navigate("/login", { replace: true });
      return;
    }

    if (typeof onError === "function") onError(msg);
    // eslint-disable-next-line no-console
    console.error("[openPdfViaPresign] error:", { endpoint, status: res.status, isHtml, text });
    return;
  }

  if (!json?.url) {
    const msg = "PDF response missing 'url'.";
    if (typeof onError === "function") onError(msg);
    // eslint-disable-next-line no-console
    console.error("[openPdfViaPresign] missing url:", json);
    return;
  }

  window.open(json.url, "_blank", "noopener,noreferrer");
}

export default function SectionOverview() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { sectionId } = useParams();

  // eslint-disable-next-line no-console
  useEffect(() => console.log("[SectionOverview] API_BASE =", API_BASE), []);

  let appUser = null;
  try {
    const stored = localStorage.getItem("app_user");
    appUser = stored ? JSON.parse(stored) : null;
  } catch {
    appUser = null;
  }

  const school = appUser?.school || appUser?.tenant_name || appUser?.tenant_code || "My School";

  const [loading, setLoading] = useState(false);
  const [section, setSection] = useState(null);
  const [counts, setCounts] = useState({ units: 0, tasks: 0 });
  const [error, setError] = useState("");

  // Units
  const [unitSearch, setUnitSearch] = useState("");
  const [unitsPage, setUnitsPage] = useState(1);
  const [units, setUnits] = useState([]);
  const [unitsLoading, setUnitsLoading] = useState(false);

  // Tasks
  const [taskSearch, setTaskSearch] = useState("");
  const [tasksPage, setTasksPage] = useState(1);
  const [tasksTotalPages, setTasksTotalPages] = useState(1);
  const [tasks, setTasks] = useState([]);
  const [tasksLoading, setTasksLoading] = useState(false);

  const headerTitle = useMemo(() => {
    if (!section) return "Section Overview";
    const subj = section.subject_code ? `${section.subject_code}` : "Homeroom";
    return `${section.code} • ${subj} • ${section.year_level || ""}`;
  }, [section]);

  const token = auth?.user?.id_token;

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !token) return;

    async function loadOverview() {
      setLoading(true);
      setError("");

      try {
        const data = await apiGetJson({
          endpoint: `${API_BASE}/schooladmin/sections/${sectionId}/overview`,
          token,
          auth,
          navigate,
          onError: setError,
        });

        if (!data) return;

        setSection(data.section || null);
        setCounts(data.counts || { units: 0, tasks: 0 });
      } finally {
        setLoading(false);
      }
    }

    loadOverview();
  }, [auth, navigate, token, auth.isAuthenticated, auth.user, sectionId]);

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !token) return;

    async function loadUnits() {
      setUnitsLoading(true);
      setError("");

      try {
        const data = await apiGetJson({
          endpoint: `${API_BASE}/schooladmin/classes/${sectionId}/units`,
          token,
          auth,
          navigate,
          onError: setError,
        });

        if (!data) return;

        setUnits(Array.isArray(data?.units) ? data.units : []);
      } finally {
        setUnitsLoading(false);
      }
    }

    loadUnits();
  }, [auth, navigate, token, auth.isAuthenticated, auth.user, sectionId]);

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !token) return;

    async function loadTasks() {
      setTasksLoading(true);
      setError("");

      try {
        const endpoint = `${API_BASE}/schooladmin/sections/${sectionId}/tasks?page=${tasksPage}&limit=10&search=${encodeURIComponent(
          taskSearch
        )}`;

        const data = await apiGetJson({
          endpoint,
          token,
          auth,
          navigate,
          onError: setError,
        });

        if (!data) return;

        setTasks(data.items || []);
        setTasksTotalPages(data.totalPages || 1);
      } finally {
        setTasksLoading(false);
      }
    }

    loadTasks();
  }, [auth, navigate, token, auth.isAuthenticated, auth.user, sectionId, tasksPage, taskSearch]);

  const unitsPageSize = 10;

  const filteredUnits = useMemo(() => {
    const q = (unitSearch || "").trim().toLowerCase();
    if (!q) return units;
    return units.filter((u) => {
      const title = (u?.title || "").toLowerCase();
      const year = String(u?.academic_year || "").toLowerCase();
      const term = String(u?.term_number ?? "").toLowerCase();
      return title.includes(q) || year.includes(q) || term.includes(q);
    });
  }, [units, unitSearch]);

  const unitsTotalPages = useMemo(() => {
    const n = Math.ceil((filteredUnits.length || 0) / unitsPageSize);
    return Math.max(1, n);
  }, [filteredUnits.length]);

  const pagedUnits = useMemo(() => {
    const p = Math.min(Math.max(1, unitsPage), unitsTotalPages);
    const start = (p - 1) * unitsPageSize;
    return filteredUnits.slice(start, start + unitsPageSize);
  }, [filteredUnits, unitsPage, unitsTotalPages]);

  useEffect(() => {
    if (unitsPage > unitsTotalPages) setUnitsPage(1);
  }, [unitsPage, unitsTotalPages]);

  const handleBack = () => navigate("/schooladmin/sections");
  const handleViewStudents = () => navigate(`/schooladmin/sections/${sectionId}/students`);

  /**
   * ✅ EDIT IN SAME TAB (no window.open)
   * Backend expects /schooladmin/units/:unitId
   * We pass sectionId via querystring for Back navigation.
   */
  const openUnitEdit = (unitId) => {
    if (!auth.isAuthenticated || !auth.user) {
      setError("You are not authenticated. Please login again.");
      navigate("/login", { replace: true });
      return;
    }

    const path = `/schooladmin/units/${unitId}?sectionId=${encodeURIComponent(sectionId)}`;
    navigate(path);
  };

  const openUnitPdf = async (unitId) => {
    if (!token) {
      setError("Missing auth token. Please login again.");
      navigate("/login", { replace: true });
      return;
    }

    await openPdfViaPresign({
      apiBase: API_BASE,
      token,
      jsonEndpointPath: `/schooladmin/units/${unitId}/pdf`,
      auth,
      navigate,
      onError: setError,
    });
  };

  /**
   * ✅ TASK EDIT IN SAME TAB
   */
  const openTaskEdit = (taskId) => {
    if (!auth.isAuthenticated || !auth.user) {
      setError("You are not authenticated. Please login again.");
      navigate("/login", { replace: true });
      return;
    }
    navigate(`/teacher/tasks/${taskId}`);
  };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (t) => t.palette.grey[50],
      }}
    >
      <Box sx={{ flexGrow: 1, px: { xs: 2.5, md: 4 }, pt: { xs: 2, md: 3 }, pb: 4 }}>
        <Box sx={{ maxWidth: 1280, mx: "auto" }}>
          {/* Header (TeacherUnitPlanPage style) */}
          <Paper
            elevation={3}
            sx={{
              p: 2.25,
              borderRadius: 3,
              backgroundColor: "#ffffff",
              border: "1px solid rgba(226,232,240,0.9)",
              mb: 2.5,
            }}
          >
            <Stack
              direction={{ xs: "column", md: "row" }}
              spacing={2}
              justifyContent="space-between"
              alignItems={{ xs: "flex-start", md: "center" }}
            >
              <Stack direction="row" spacing={1.25} alignItems="center">
                <IconButton
                  onClick={handleBack}
                  size="small"
                  sx={{ border: (t) => `1px solid ${t.palette.divider}` }}
                >
                  <ArrowBackIcon fontSize="small" />
                </IconButton>

                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.2 }}>
                    {headerTitle}
                  </Typography>
                  <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }}>
                    School: {school} • Units & Tasks Overview
                  </Typography>
                </Box>
              </Stack>

              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Chip
                  size="small"
                  variant="outlined"
                  label={`Units: ${counts.units || filteredUnits.length || 0}`}
                  sx={{ borderRadius: 999 }}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  label={`Tasks: ${counts.tasks || 0}`}
                  sx={{ borderRadius: 999 }}
                />
                <Button
                  variant="contained"
                  startIcon={<GroupIcon />}
                  sx={{ borderRadius: 999, textTransform: "none" }}
                  onClick={handleViewStudents}
                >
                  Students
                </Button>
              </Stack>
            </Stack>

            <Divider sx={{ my: 1.75 }} />

            {error && (
              <Paper
                elevation={0}
                sx={{
                  mt: 0.5,
                  p: 1.25,
                  borderRadius: 2,
                  border: "1px solid rgba(239,68,68,0.35)",
                  bgcolor: "rgba(254,242,242,0.8)",
                }}
              >
                <Typography color="error" variant="body2">
                  {error}
                </Typography>
              </Paper>
            )}
          </Paper>

          {/* Overview card */}
          <Paper
            elevation={3}
            sx={{
              p: 2.25,
              borderRadius: 3,
              backgroundColor: "#ffffff",
              border: "1px solid rgba(226,232,240,0.9)",
              mb: 2.5,
            }}
          >
            {loading ? (
              <Stack direction="row" spacing={1} alignItems="center">
                <CircularProgress size={22} />
                <Typography variant="body2">Loading section…</Typography>
              </Stack>
            ) : !section ? (
              <Typography variant="body2" sx={{ opacity: 0.75 }}>
                Section not found.
              </Typography>
            ) : (
              <Stack spacing={1}>
                <Stack direction="row" spacing={1.25} alignItems="center">
                  <Box
                    sx={{
                      width: 36,
                      height: 36,
                      borderRadius: 2,
                      bgcolor: "secondary.light",
                      color: "secondary.contrastText",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <PsychologyIcon fontSize="small" />
                  </Box>
                  <Box>
                    <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.1 }}>
                      {section.code} — {section.class_name || "Class"}{" "}
                      {section.subject_name ? `(${section.subject_name})` : ""}
                    </Typography>
                    <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }}>
                      Teacher: {section.teacher_name || "-"} • Students: {section.student_count || 0}
                    </Typography>
                  </Box>
                </Stack>

                <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ pt: 0.5 }}>
                  <Chip size="small" variant="outlined" label={`Year: ${section.year_level || "-"}`} />
                  <Chip size="small" variant="outlined" label={`Subject: ${section.subject_code || "-"}`} />
                  <Chip size="small" variant="outlined" label={`Units: ${counts.units || 0}`} />
                  <Chip size="small" variant="outlined" label={`Tasks: ${counts.tasks || 0}`} />
                </Stack>
              </Stack>
            )}
          </Paper>

          {/* UNITS */}
          <Paper
            elevation={3}
            sx={{
              p: 2.25,
              borderRadius: 3,
              backgroundColor: "#ffffff",
              border: "1px solid rgba(226,232,240,0.9)",
              mb: 2.5,
            }}
          >
            <Stack
              direction={{ xs: "column", md: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "stretch", md: "center" }}
              spacing={2}
              sx={{ mb: 1.75 }}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <AutoStoriesIcon fontSize="small" />
                <Typography sx={{ fontWeight: 900 }}>Units</Typography>
                <Chip
                  size="small"
                  variant="outlined"
                  label={`${filteredUnits.length} total`}
                  sx={{ borderRadius: 999 }}
                />
              </Stack>

              <TextField
                size="small"
                label="Search units"
                value={unitSearch}
                onChange={(e) => {
                  setUnitSearch(e.target.value);
                  setUnitsPage(1);
                }}
                sx={{ minWidth: { xs: "100%", md: 320 } }}
              />
            </Stack>

            <Divider sx={{ mb: 2 }} />

            {unitsLoading ? (
              <Box sx={{ textAlign: "center", py: 3 }}>
                <CircularProgress />
              </Box>
            ) : pagedUnits.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.75 }}>
                No units found for this section.
              </Typography>
            ) : (
              <>
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Title</TableCell>
                        <TableCell>Start</TableCell>
                        <TableCell>End</TableCell>
                        <TableCell>Updated</TableCell>
                        <TableCell align="right">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {pagedUnits.map((u) => (
                        <TableRow key={u.unit_id} hover>
                          <TableCell>{u.title || "-"}</TableCell>
                          <TableCell>{fmtDate(u.start_date)}</TableCell>
                          <TableCell>{fmtDate(u.end_date)}</TableCell>
                          <TableCell>{fmtDate(u.updated_at || u.created_at)}</TableCell>
                          <TableCell align="right">
                            <Stack direction="row" spacing={1} justifyContent="flex-end">
                              <Tooltip title="Export PDF (server generated)">
                                <IconButton size="small" onClick={() => openUnitPdf(u.unit_id)}>
                                  <PictureAsPdfIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title="Edit (SchoolAdmin editor)">
                                <IconButton size="small" onClick={() => openUnitEdit(u.unit_id)}>
                                  <EditIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </Stack>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>

                <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 2 }}>
                  <Pagination
                    count={unitsTotalPages}
                    page={unitsPage}
                    onChange={(_, v) => setUnitsPage(v)}
                    color="primary"
                  />
                </Box>
              </>
            )}
          </Paper>

          {/* TASKS */}
          <Paper
            elevation={3}
            sx={{
              p: 2.25,
              borderRadius: 3,
              backgroundColor: "#ffffff",
              border: "1px solid rgba(226,232,240,0.9)",
            }}
          >
            <Stack
              direction={{ xs: "column", md: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "stretch", md: "center" }}
              spacing={2}
              sx={{ mb: 1.75 }}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <AssignmentIcon fontSize="small" />
                <Typography sx={{ fontWeight: 900 }}>Tasks</Typography>
                <Chip size="small" variant="outlined" label={`${counts.tasks || 0} total`} sx={{ borderRadius: 999 }} />
              </Stack>

              <TextField
                size="small"
                label="Search tasks"
                value={taskSearch}
                onChange={(e) => {
                  setTaskSearch(e.target.value);
                  setTasksPage(1);
                }}
                sx={{ minWidth: { xs: "100%", md: 320 } }}
              />
            </Stack>

            <Divider sx={{ mb: 2 }} />

            {tasksLoading ? (
              <Box sx={{ textAlign: "center", py: 3 }}>
                <CircularProgress />
              </Box>
            ) : tasks.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.75 }}>
                No tasks found for this section.
              </Typography>
            ) : (
              <>
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Title</TableCell>
                        <TableCell>Type</TableCell>
                        <TableCell>Weight</TableCell>
                        <TableCell>Due</TableCell>
                        <TableCell align="right">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {tasks.map((t) => (
                        <TableRow key={t.task_id} hover>
                          <TableCell>{t.title || "-"}</TableCell>
                          <TableCell>{t.type || "-"}</TableCell>
                          <TableCell>{t.weight ?? "-"}</TableCell>
                          <TableCell>{fmtDate(t.due_at)}</TableCell>
                          <TableCell align="right">
                            <Stack direction="row" spacing={1} justifyContent="flex-end">
                              <Tooltip title="Edit in Teacher editor">
                                <IconButton size="small" onClick={() => openTaskEdit(t.task_id)}>
                                  <EditIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </Stack>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>

                <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 2 }}>
                  <Pagination
                    count={tasksTotalPages}
                    page={tasksPage}
                    onChange={(_, v) => setTasksPage(v)}
                    color="primary"
                  />
                </Box>
              </>
            )}
          </Paper>
        </Box>
      </Box>

      {/* Footer (same vibe as teacher pages) */}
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
