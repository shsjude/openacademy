import { clearDemoSession } from "../../utils/demo";
// C:\Users\otunb\openacademy\client\src\pages\schooladmin\SectionOverview.jsx
import React, { useEffect, useMemo, useState, useRef } from "react";
import {
  useAuth } from "react-oidc-context";
import { useNavigate,
  useParams } from "react-router-dom";
import { useTheme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import SchoolAdminSidebar from "../../components/SchoolAdminSidebar";
import SchoolAdminTopBar from "../../components/SchoolAdminTopBar";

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
  Toolbar,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
  ButtonBase,
  InputAdornment,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import GroupIcon from "@mui/icons-material/Group";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import EditIcon from "@mui/icons-material/Edit";
import AssignmentIcon from "@mui/icons-material/Assignment";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import PsychologyIcon from "@mui/icons-material/Psychology";
import SchoolIcon from "@mui/icons-material/School";
import SearchIcon from "@mui/icons-material/Search";

const API_BASE = process.env.REACT_APP_API_URL || "";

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
        if (auth?.removeUser) await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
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
      ? `Unexpected HTML response from server (expected JSON). Endpoint: ${prettyEndpointHint(
          endpoint
        )}`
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
        if (auth?.removeUser) await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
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

  const fullName = appUser?.full_name || "School Admin";
  const school = appUser?.school || appUser?.tenant_name || appUser?.tenant_code || "My School";

  // Sidebar (mobile)
  const [mobileOpen, setMobileOpen] = useState(false);

const theme = useTheme();
const isMdUp = useMediaQuery(theme.breakpoints.up("md"));

  // --- Match SchoolAdminDashboard topbar UX (avatar upload + logout) ---
  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const handleLogout = async () => {
    const clientId = process.env.REACT_APP_COGNITO_CLIENT_ID;
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain = `https://${process.env.REACT_APP_COGNITO_DOMAIN}`;

    try {
      localStorage.removeItem("app_user");

      if (auth && typeof auth.removeUser === "function") {
        await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
      } else {
        const prefix = "oidc.user:";
        try {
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
      // eslint-disable-next-line no-console
      console.error("Avatar upload failed:", err);
      alert(err.message || "Failed to upload avatar");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  };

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

  // RIGHT PANEL: Other sections
  const [allSections, setAllSections] = useState([]);
  const [sectionsLoading, setSectionsLoading] = useState(false);
  const [sectionsSearch, setSectionsSearch] = useState("");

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

  // Load sections for right-side navigation (uses the same endpoint pattern as SectionManagement)
  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !token) return;

    let ignore = false;

    async function loadAllSections() {
      setSectionsLoading(true);
      try {
        const data = await apiGetJson({
          endpoint: `${API_BASE}/schooladmin/sections?page=1&limit=200&search=`,
          token,
          auth,
          navigate,
          onError: setError,
        });

        if (ignore) return;

        const items = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : [];
        setAllSections(items);
      } finally {
        if (!ignore) setSectionsLoading(false);
      }
    }

    loadAllSections();

    return () => {
      ignore = true;
    };
  }, [auth.isAuthenticated, auth.user, token, auth, navigate]);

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

  const handleBack = () => navigate("/schooladmin/sections");
  const handleSidebarViewChange = (view) => {
    if (view === "dashboard") return navigate("/schooladmin/dashboard");
    if (view === "accounts") return navigate("/schooladmin/accounts");
    if (view === "classes") return navigate("/schooladmin/sections");
  };
  const handleViewStudents = () => navigate(`/schooladmin/sections/${sectionId}/students`);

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

  const openTaskEdit = (taskId) => {
    if (!auth.isAuthenticated || !auth.user) {
      setError("You are not authenticated. Please login again.");
      navigate("/login", { replace: true });
      return;
    }

    navigate(
      `/schooladmin/tasks/${encodeURIComponent(taskId)}?sectionId=${encodeURIComponent(sectionId)}`
    );
  };

  const handleOpenOtherSection = (sec) => {
    if (!sec?.section_id) return;
    navigate(`/schooladmin/sections/${sec.section_id}/overview`);
  };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
      }}
    >
      {/* TOP BAR */}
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
{/* Spacer for fixed AppBar */}
<Toolbar />


      <Box sx={{ display: "flex", flexGrow: 1, minHeight: 0 }}>
        <SchoolAdminSidebar
          activeView="classes"
          onViewChange={handleSidebarViewChange}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />

        {/* MAIN CONTENT */}
        <Box component="main" sx={{ p: { xs: 3, md: 4 }, flexGrow: 1, minWidth: 0 }}>
          <Box sx={{ maxWidth: 1680, mx: "auto" }}>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 360px" },
                gap: 2.5,
                alignItems: "start",
              }}
            >
              {/* LEFT COLUMN */}
              <Box sx={{ minWidth: 0 }}>
                {/* Title row */}
                <Box
                  sx={{
                    mb: 3,
                    display: "flex",
                    flexDirection: { xs: "column", md: "row" },
                    justifyContent: "space-between",
                    alignItems: { xs: "flex-start", md: "center" },
                    gap: 2,
                  }}
                >
                  <Box>
                    <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 0.5 }}>
                      <Button
                        variant="outlined"
                        startIcon={<ArrowBackIcon />}
                        onClick={handleBack}
                        sx={{ borderRadius: 999, textTransform: "none" }}
                      >
                        Back
                      </Button>

                      <Chip
                        size="small"
                        variant="outlined"
                        label="Section Overview"
                        sx={{ borderRadius: 999, fontWeight: 800 }}
                      />
                    </Stack>

                    <Typography variant="h4" fontWeight="bold" sx={{ mb: 0.5, lineHeight: 1.2 }}>
                      {headerTitle}
                    </Typography>

                    <Typography variant="body2" sx={{ opacity: 0.75, maxWidth: 900 }}>
                      Units & Tasks overview for this section within <strong>{school}</strong>.
                    </Typography>
                  </Box>

                  <Box
                    sx={{
                      px: 2.5,
                      py: 1.5,
                      borderRadius: 2,
                      border: (theme) => `1px solid ${theme.palette.divider}`,
                      backgroundColor: "background.paper",
                      minWidth: { xs: "100%", md: 360 },
                    }}
                  >
                    <Typography
                      variant="caption"
                      sx={{ textTransform: "uppercase", letterSpacing: 0.8, opacity: 0.7 }}
                    >
                      Quick context
                    </Typography>

                    <Stack direction="row" spacing={1} sx={{ mt: 0.75, flexWrap: "wrap" }}>
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Units: ${counts.units || filteredUnits.length || 0}`}
                      />
                      <Chip size="small" variant="outlined" label={`Tasks: ${counts.tasks || 0}`} />
                    </Stack>

                    <Typography variant="caption" sx={{ opacity: 0.8, display: "block", mt: 0.75 }}>
                      Use the buttons below to view students or manage units/tasks.
                    </Typography>
                  </Box>
                </Box>

                {error && (
                  <Paper
                    elevation={0}
                    sx={{
                      mb: 2.5,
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
                      <Stack
                        direction={{ xs: "column", sm: "row" }}
                        spacing={1.25}
                        alignItems={{ xs: "flex-start", sm: "center" }}
                        justifyContent="space-between"
                      >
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

                        <Button
                          variant="contained"
                          startIcon={<GroupIcon />}
                          sx={{ borderRadius: 999, textTransform: "none" }}
                          onClick={handleViewStudents}
                        >
                          Students
                        </Button>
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
                      sx={{ minWidth: { xs: "100%", md: 360 } }}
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
                              <TableCell sx={{ fontWeight: 900 }}>Title</TableCell>
                              <TableCell sx={{ fontWeight: 900 }}>Start</TableCell>
                              <TableCell sx={{ fontWeight: 900 }}>End</TableCell>
                              <TableCell sx={{ fontWeight: 900 }}>Updated</TableCell>
                              <TableCell sx={{ fontWeight: 900 }} align="right">
                                Actions
                              </TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {pagedUnits.map((u) => (
                              <TableRow key={u.unit_id} hover>
                                <TableCell sx={{ pr: 1 }}>
                                  <ButtonBase
                                    onClick={() => openUnitEdit(u.unit_id)}
                                    sx={{
                                      display: "inline-flex",
                                      textAlign: "left",
                                      alignItems: "center",
                                      justifyContent: "flex-start",
                                      width: "100%",
                                      borderRadius: 1,
                                      py: 0.25,
                                    }}
                                  >
                                    <Typography
                                      variant="body2"
                                      sx={{
                                        fontWeight: 600,
                                        color: "primary.main",
                                        textDecoration: "underline",
                                        textDecorationColor: "rgba(25,118,210,0.35)",
                                        textUnderlineOffset: "3px",
                                      }}
                                    >
                                      {u.title || "-"}
                                    </Typography>
                                  </ButtonBase>
                                </TableCell>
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
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`${counts.tasks || 0} total`}
                        sx={{ borderRadius: 999 }}
                      />
                    </Stack>

                    <TextField
                      size="small"
                      label="Search tasks"
                      value={taskSearch}
                      onChange={(e) => {
                        setTaskSearch(e.target.value);
                        setTasksPage(1);
                      }}
                      sx={{ minWidth: { xs: "100%", md: 360 } }}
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
                              <TableCell sx={{ fontWeight: 900 }}>Title</TableCell>
                              <TableCell sx={{ fontWeight: 900 }}>Type</TableCell>
                              <TableCell sx={{ fontWeight: 900 }}>Weight</TableCell>
                              <TableCell sx={{ fontWeight: 900 }}>Due</TableCell>
                              <TableCell sx={{ fontWeight: 900 }} align="right">
                                Actions
                              </TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {tasks.map((t) => (
                              <TableRow key={t.task_id} hover>
                                <TableCell sx={{ pr: 1 }}>
                                  <ButtonBase
                                    onClick={() => openTaskEdit(t.task_id)}
                                    sx={{
                                      display: "inline-flex",
                                      textAlign: "left",
                                      alignItems: "center",
                                      justifyContent: "flex-start",
                                      width: "100%",
                                      borderRadius: 1,
                                      py: 0.25,
                                    }}
                                  >
                                    <Typography
                                      variant="body2"
                                      sx={{
                                        fontWeight: 600,
                                        color: "primary.main",
                                        textDecoration: "underline",
                                        textDecorationColor: "rgba(25,118,210,0.35)",
                                        textUnderlineOffset: "3px",
                                      }}
                                    >
                                      {t.title || "-"}
                                    </Typography>
                                  </ButtonBase>
                                </TableCell>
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

              {/* RIGHT COLUMN */}
              <Box sx={{ display: { xs: "none", lg: "block" } }}>
                <Paper
                  elevation={3}
                  sx={{
                    position: "sticky",
                    top: 16,
                    p: 2,
                    borderRadius: 3,
                    border: "1px solid rgba(226,232,240,0.9)",
                    bgcolor: "background.paper",
                  }}
                >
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
                    sx={{ mb: 1.25 }}
                    fullWidth
                  />

                  <Divider sx={{ mb: 1 }} />

                  {sectionsLoading ? (
                    <Box sx={{ py: 2.5, textAlign: "center" }}>
                      <CircularProgress size={24} />
                    </Box>
                  ) : filteredSectionsForNav.length === 0 ? (
                    <Typography variant="body2" sx={{ opacity: 0.75, py: 1 }}>
                      No sections found.
                    </Typography>
                  ) : (
                    <List
                      dense
                      disablePadding
                      subheader={
                        <ListSubheader disableSticky sx={{ bgcolor: "transparent", px: 0, lineHeight: 1.8 }}>
                          Click a section to open its overview
                        </ListSubheader>
                      }
                      sx={{
                        maxHeight: "calc(100vh - 220px)",
                        overflowY: "auto",
                        pr: 0.5,
                      }}
                    >
                      {filteredSectionsForNav.map((sec) => {
                        const active = String(sec.section_id) === String(sectionId);
                        const primary = sec.code || "—";
                        const secondaryParts = [];
                        if (sec.year_level) secondaryParts.push(sec.year_level);
                        if (sec.subject_code) secondaryParts.push(sec.subject_code);
                        if (sec.class_name) secondaryParts.push(sec.class_name);
                        const secondary = secondaryParts.join(" • ");

                        return (
                          <ListItemButton
                            key={sec.section_id}
                            onClick={() => handleOpenOtherSection(sec)}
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

                  <Divider sx={{ mt: 1.25, mb: 1.25 }} />

                  <Button
                    fullWidth
                    variant="outlined"
                    sx={{ borderRadius: 2, textTransform: "none" }}
                    onClick={() => navigate("/schooladmin/sections")}
                  >
                    Manage Sections
                  </Button>
                </Paper>
              </Box>
            </Box>
          </Box>
        </Box>
      </Box>

      {/* FOOTER */}
      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          borderTop: (theme) => `1px solid ${theme.palette.divider}`,
          backgroundColor: "background.paper",
        }}
      >
        <Typography variant="caption" sx={{ opacity: 0.7 }}>
          © 2025 South Pacific Software Solutions Nigeria Limited. All rights reserved.
        </Typography>
      </Box>
    </Box>
  );
}
