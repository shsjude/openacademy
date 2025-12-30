// client/src/pages/teacher/TeacherStudentProfile.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import {
  AppBar,
  Toolbar,
  Box,
  Typography,
  Stack,
  Button,
  Paper,
  Alert,
  CircularProgress,
  Avatar,
  Chip,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableContainer,
  Divider,
  IconButton,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  useMediaQuery,
  useTheme,
  Card,
  CardContent,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SchoolIcon from "@mui/icons-material/School";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import ClassIcon from "@mui/icons-material/Class";
import GradeIcon from "@mui/icons-material/Grade";
import EventAvailableIcon from "@mui/icons-material/EventAvailable";
import LocalHospitalIcon from "@mui/icons-material/LocalHospital";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import LogoutIcon from "@mui/icons-material/Logout";
import DescriptionIcon from "@mui/icons-material/Description";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";

import {
  PieChart,
  Pie,
  Cell,
  Tooltip as RechartsTooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

// Colors for attendance statuses
const ATTENDANCE_COLORS = {
  Present: "#4caf50",
  Absent: "#f44336",
  Excused: "#ff9800",
  Late: "#2196f3",
};

// Timetable constants (ManageBac-style)
const DAYS_OF_WEEK = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
];

const BLOCK_NUMBERS = Array.from({ length: 8 }, (_, i) => i + 1);

const DEFAULT_BLOCK_TIMES = {
  1: "08:00 - 08:45",
  2: "08:45 - 09:30",
  3: "09:30 - 10:15",
  4: "10:30 - 11:15",
  5: "11:15 - 12:00",
  6: "12:30 - 13:15",
  7: "13:15 - 14:00",
  8: "14:00 - 14:45",
};

function useQuery() {
  const { search } = useLocation();
  return new URLSearchParams(search);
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

async function apiJson(path, { method = "GET", headers = {}, body } = {}) {
  const res = await fetch(`${API_BASE}${path}`, { method, headers, body });
  const data = await readJsonSafe(res);
  if (!res.ok) {
    const msg =
      data?.error ||
      data?.message ||
      (typeof data?.raw === "string" ? data.raw : null) ||
      `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// ---------- Timetable Grid (desktop/table) ----------
function TimetableGrid({ items, blockTimes }) {
  const timetableByDayBlock = useMemo(() => {
    const map = {};
    (items || []).forEach((item) => {
      const day = item.day_of_week;
      const block = item.block_number;
      if (!day || !block) return;
      if (!map[day]) map[day] = {};
      if (!map[day][block]) map[day][block] = [];
      map[day][block].push(item);
    });
    return map;
  }, [items]);

  return (
    <Table
      size="small"
      sx={{
        tableLayout: "fixed",
        borderCollapse: "separate",
        borderSpacing: 0,
        border: (theme) => `1px solid ${theme.palette.divider}`,
        borderRadius: 2,
        overflow: "hidden",
        backgroundColor: "background.paper",
      }}
    >
      <TableHead>
        <TableRow>
          <TableCell
            sx={{
              width: 130,
              backgroundColor: "grey.50",
              borderRight: (theme) => `1px solid ${theme.palette.divider}`,
              borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
            }}
          >
            <Typography variant="caption" sx={{ fontWeight: 600 }}>
              Period
            </Typography>
          </TableCell>
          {DAYS_OF_WEEK.map((day) => (
            <TableCell
              key={day.value}
              align="center"
              sx={{
                backgroundColor: "grey.50",
                borderRight: (theme) => `1px solid ${theme.palette.divider}`,
                borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
                "&:last-of-type": { borderRight: "none" },
              }}
            >
              <Typography
                variant="caption"
                sx={{ fontWeight: 600, display: "block" }}
              >
                {day.label}
              </Typography>
            </TableCell>
          ))}
        </TableRow>
      </TableHead>

      <TableBody>
        {BLOCK_NUMBERS.map((block) => {
          const timeLabel = blockTimes?.[block] || "";
          return (
            <TableRow key={block} hover={false}>
              <TableCell
                sx={{
                  verticalAlign: "top",
                  backgroundColor: "grey.50",
                  borderRight: (theme) => `1px solid ${theme.palette.divider}`,
                  borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
                }}
              >
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                  P{block}
                </Typography>
                {timeLabel && (
                  <Typography
                    variant="caption"
                    sx={{ display: "block", opacity: 0.7 }}
                  >
                    {timeLabel}
                  </Typography>
                )}
              </TableCell>

              {DAYS_OF_WEEK.map((day) => {
                const cellItems =
                  (timetableByDayBlock[day.value] || {})[block] || [];
                return (
                  <TableCell
                    key={day.value}
                    sx={{
                      p: 0.75,
                      verticalAlign: "top",
                      borderRight: (theme) => `1px solid ${theme.palette.divider}`,
                      borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
                      "&:last-of-type": { borderRight: "none" },
                    }}
                  >
                    {cellItems.length === 0 ? (
                      <Box sx={{ minHeight: 72 }} />
                    ) : (
                      cellItems.map((item, idx) => (
                        <Box
                          key={`${day.value}-${block}-${idx}`}
                          sx={{
                            mb: 0.75,
                            p: 1,
                            borderRadius: 1.5,
                            bgcolor: "background.paper",
                            border: (theme) =>
                              `1px solid ${theme.palette.grey[300]}`,
                            boxShadow: 1,
                            fontSize: 12,
                          }}
                        >
                          <Typography
                            variant="body2"
                            sx={{ fontWeight: 500, fontSize: 13 }}
                            noWrap
                          >
                            {item.subject_name ||
                              item.class_name ||
                              item.section_code}
                          </Typography>
                          <Typography
                            variant="caption"
                            sx={{ display: "block", opacity: 0.8 }}
                            noWrap
                          >
                            {item.section_code}
                            {item.class_name ? ` • ${item.class_name}` : ""}
                          </Typography>
                          {item.year_level && (
                            <Typography
                              variant="caption"
                              sx={{ display: "block", opacity: 0.7 }}
                              noWrap
                            >
                              {item.year_level}
                            </Typography>
                          )}
                        </Box>
                      ))
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

// ---------- Timetable Mobile (cards/list) ----------
function TimetableMobile({ items, blockTimes }) {
  const normalized = useMemo(() => {
    const safe = Array.isArray(items) ? items : [];
    // stable sort: day asc then block asc
    return safe
      .slice()
      .sort((a, b) => {
        const da = a.day_of_week || 0;
        const db = b.day_of_week || 0;
        if (da !== db) return da - db;
        const ba = a.block_number || 0;
        const bb = b.block_number || 0;
        if (ba !== bb) return ba - bb;
        return 0;
      });
  }, [items]);

  const groups = useMemo(() => {
    const map = new Map();
    normalized.forEach((it) => {
      const day = it.day_of_week || 0;
      const block = it.block_number || 0;
      const key = `${day}-${block}`;
      if (!map.has(key)) map.set(key, { day, block, items: [] });
      map.get(key).items.push(it);
    });
    return Array.from(map.values());
  }, [normalized]);

  const dayLabel = (dayValue) =>
    DAYS_OF_WEEK.find((d) => d.value === dayValue)?.label || `Day ${dayValue}`;

  if (!groups.length) {
    return (
      <Typography variant="body2" sx={{ opacity: 0.7 }}>
        No timetable blocks assigned for this student.
      </Typography>
    );
  }

  return (
    <Stack spacing={1.25}>
      {groups.map((g) => {
        const timeLabel = blockTimes?.[g.block] || "";
        return (
          <Card
            key={`${g.day}-${g.block}`}
            variant="outlined"
            sx={{ borderRadius: 2, overflow: "hidden" }}
          >
            <Box
              sx={{
                px: 1.5,
                py: 1,
                bgcolor: "grey.50",
                borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 1,
              }}
            >
              <Box>
                <Typography
                  variant="body2"
                  sx={{ fontWeight: 700, lineHeight: 1.2 }}
                >
                  {dayLabel(g.day)} • P{g.block}
                </Typography>
                {timeLabel ? (
                  <Typography variant="caption" sx={{ opacity: 0.75 }}>
                    {timeLabel}
                  </Typography>
                ) : null}
              </Box>
              <Chip
                size="small"
                label={`${g.items.length} ${
                  g.items.length === 1 ? "class" : "classes"
                }`}
                variant="outlined"
              />
            </Box>

            <CardContent sx={{ p: 1.5 }}>
              <Stack spacing={1}>
                {g.items.map((it, idx) => (
                  <Box
                    key={`${g.day}-${g.block}-${idx}`}
                    sx={{
                      p: 1.25,
                      borderRadius: 2,
                      bgcolor: "background.paper",
                      border: (theme) => `1px solid ${theme.palette.divider}`,
                      boxShadow: 0,
                    }}
                  >
                    <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                      {it.subject_name || it.class_name || it.section_code}
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{ display: "block", opacity: 0.8 }}
                      noWrap
                    >
                      {it.section_code}
                      {it.class_name ? ` • ${it.class_name}` : ""}
                    </Typography>
                    {it.year_level ? (
                      <Typography
                        variant="caption"
                        sx={{ display: "block", opacity: 0.7 }}
                        noWrap
                      >
                        {it.year_level}
                      </Typography>
                    ) : null}
                  </Box>
                ))}
              </Stack>
            </CardContent>
          </Card>
        );
      })}
    </Stack>
  );
}

// ---------- Shared attendance summary helper ----------
function buildAttendanceSummary(attendance) {
  const attendanceSafe = Array.isArray(attendance) ? attendance : [];
  const counts = { PRESENT: 0, ABSENT: 0, EXCUSED: 0, LATE: 0 };

  attendanceSafe.forEach((a) => {
    const key = (a.status || "").toUpperCase();
    if (counts[key] !== undefined) counts[key] += 1;
  });

  const attendanceSummary = [
    { name: "Present", value: counts.PRESENT },
    { name: "Absent", value: counts.ABSENT },
    { name: "Excused", value: counts.EXCUSED },
    { name: "Late", value: counts.LATE },
  ].filter((d) => d.value > 0);

  const totalAttendance = attendanceSafe.length;
  return { attendanceSafe, attendanceSummary, totalAttendance };
}

export default function TeacherStudentProfile() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { studentId } = useParams();
  const query = useQuery();

  const theme = useTheme();
  const isSmDown = useMediaQuery(theme.breakpoints.down("sm"));
  const isMdDown = useMediaQuery(theme.breakpoints.down("md"));

  const fromSectionId = query.get("sectionId") || "";

  // ---------- PAGE STATE ----------
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // timetable state
  const [timetableItems, setTimetableItems] = useState([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState("");
  const [timetableOpen, setTimetableOpen] = useState(true);

  // Schooladmin-generated term reports (PDFs in S3)
  const [adminReports, setAdminReports] = useState([]);
  const [adminReportsLoading, setAdminReportsLoading] = useState(false);
  const [adminReportsError, setAdminReportsError] = useState("");

  // Block times (same logic as schooladmin)
  const [blockTimes] = useState(() => {
    try {
      if (typeof window === "undefined") return DEFAULT_BLOCK_TIMES;
      const saved = localStorage.getItem("section_block_times");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          return { ...DEFAULT_BLOCK_TIMES, ...parsed };
        }
      }
    } catch (e) {
      console.warn("Failed to load block times from localStorage", e);
    }
    return DEFAULT_BLOCK_TIMES;
  });

  // ---------- CURRENT USER HEADER ----------
  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const fullNameCurrent = appUser?.full_name || "Teacher";
  const school =
    appUser?.school || appUser?.tenant_name || appUser?.tenant_code || "My School";
  const avatarUrlCurrent = appUser?.avatar_url || "";

  const authHeaders = useMemo(() => {
    if (!auth.isAuthenticated || !auth.user?.id_token) return null;
    return { Authorization: `Bearer ${auth.user.id_token}` };
  }, [auth.isAuthenticated, auth.user]);

  // -------- LOGOUT ----------
  const handleLogout = async () => {
    try {
      localStorage.removeItem("app_user");
      if (auth && typeof auth.removeUser === "function") {
        await auth.removeUser();
      }
    } catch (e) {
      console.error("Logout error:", e);
    } finally {
      navigate("/login");
    }
  };

  const handleBack = () => {
    if (fromSectionId) {
      navigate(`/teacher/sections/${fromSectionId}/students`);
    } else {
      navigate(-1);
    }
  };

  // -------- LOAD PROFILE (TEACHER ENDPOINT) ----------
  useEffect(() => {
    async function loadProfile() {
      if (!authHeaders || !studentId) return;

      setLoading(true);
      setError("");

      try {
        const data = await apiJson(
          `/teacher/students/${encodeURIComponent(studentId)}/profile`,
          { headers: authHeaders }
        );
        setProfile(data);
      } catch (err) {
        console.error("TeacherStudentProfile loadProfile error:", err);
        setError(err?.message || "Failed to load student profile");
        setProfile(null);
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, [authHeaders, studentId]);

  // -------- LOAD TIMETABLE (TEACHER ENDPOINT) ----------
  useEffect(() => {
    async function loadTimetable() {
      if (!authHeaders || !studentId) return;

      setTimetableLoading(true);
      setTimetableError("");

      try {
        const data = await apiJson(
          `/teacher/students/${encodeURIComponent(studentId)}/timetable`,
          { headers: authHeaders }
        );
        setTimetableItems(Array.isArray(data?.items) ? data.items : []);
      } catch (err) {
        console.error("TeacherStudentProfile loadTimetable error:", err);
        setTimetableError(err?.message || "Failed to load student timetable");
        setTimetableItems([]);
      } finally {
        setTimetableLoading(false);
      }
    }

    loadTimetable();
  }, [authHeaders, studentId]);

  // -------- LOAD SCHOOLADMIN REPORT PDFs (TEACHER ENDPOINT) ----------
  useEffect(() => {
    async function loadAdminReports() {
      if (!authHeaders || !studentId) return;

      setAdminReportsLoading(true);
      setAdminReportsError("");

      try {
        // These are the schooladmin-generated reports stored in the bucket
        const data = await apiJson(
          `/teacher/grades/students/${encodeURIComponent(studentId)}/admin-reports`,
          { headers: authHeaders }
        );
        setAdminReports(Array.isArray(data?.reports) ? data.reports : []);
      } catch (err) {
        console.error("TeacherStudentProfile loadAdminReports error:", err);
        setAdminReportsError(err?.message || "Failed to load reports");
        setAdminReports([]);
      } finally {
        setAdminReportsLoading(false);
      }
    }

    loadAdminReports();
  }, [authHeaders, studentId]);

  // ---------- HEALTH PROFILE (EDIT STATE) ----------
  const [healthProfile, setHealthProfile] = useState(null);
  const [healthEditing, setHealthEditing] = useState(false);
  const [healthSaving, setHealthSaving] = useState(false);
  const [healthError, setHealthError] = useState("");
  const [healthForm, setHealthForm] = useState({
    medical_conditions: "",
    medications: "",
    allergies: "",
    blood_group: "",
    genotype: "",
    notes: "",
  });

  // ---------- INCIDENTS (EDIT STATE) ----------
  const [incidents, setIncidents] = useState([]);
  const [incidentsLoading, setIncidentsLoading] = useState(false);
  const [incidentsError, setIncidentsError] = useState("");
  const [incidentDialogOpen, setIncidentDialogOpen] = useState(false);
  const [incidentSaving, setIncidentSaving] = useState(false);
  const [editingIncident, setEditingIncident] = useState(null);

  const emptyIncident = {
    incident_date: "",
    incident_type: "",
    severity: "",
    title: "",
    description: "",
    actions_taken: "",
    follow_up: "",
    location: "",
  };
  const [incidentForm, setIncidentForm] = useState(emptyIncident);

  // Sync derived edit states when profile loads
  useEffect(() => {
    if (!profile) return;

    const { health_profile, incident_reports = [], health_incidents = [] } =
      profile;

    setHealthProfile(health_profile || null);

    const incidentsSource = incident_reports || health_incidents;
    setIncidents(Array.isArray(incidentsSource) ? incidentsSource : []);
  }, [profile]);

  // -------- LOAD INCIDENTS (TEACHER ENDPOINT) ----------
  useEffect(() => {
    if (!authHeaders || !studentId) return;

    let cancelled = false;

    async function loadIncidents() {
      setIncidentsLoading(true);
      setIncidentsError("");

      try {
        const data = await apiJson(
          `/teacher/students/${encodeURIComponent(studentId)}/incidents`,
          { headers: authHeaders }
        );
        if (!cancelled) {
          setIncidents(Array.isArray(data?.incidents) ? data.incidents : []);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("TeacherStudentProfile loadIncidents error:", err);
          setIncidentsError(err?.message || "Failed to load incidents");
        }
      } finally {
        if (!cancelled) setIncidentsLoading(false);
      }
    }

    loadIncidents();

    return () => {
      cancelled = true;
    };
  }, [authHeaders, studentId]);

  // ---------- HEALTH HANDLERS ----------
  const handleStartHealthEdit = () => {
    setHealthError("");
    const base = healthProfile || {};
    setHealthForm({
      medical_conditions: base.medical_conditions || "",
      medications: base.medications || "",
      allergies: base.allergies || "",
      blood_group: base.blood_group || "",
      genotype: base.genotype || "",
      notes: base.notes || "",
    });
    setHealthEditing(true);
  };

  const handleCancelHealthEdit = () => {
    setHealthEditing(false);
    setHealthError("");
  };

  const handleHealthFieldChange = (field, value) => {
    setHealthForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveHealthProfile = async () => {
    if (!authHeaders || !studentId) return;

    setHealthSaving(true);
    setHealthError("");

    try {
      const data = await apiJson(
        `/teacher/students/${encodeURIComponent(studentId)}/health-profile`,
        {
          method: "PUT",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify(healthForm),
        }
      );

      const updated = data?.health_profile || data;
      setHealthProfile(updated);
      setHealthEditing(false);
    } catch (err) {
      console.error("TeacherStudentProfile saveHealthProfile error:", err);
      setHealthError(err?.message || "Failed to save health profile");
    } finally {
      setHealthSaving(false);
    }
  };

  // ---------- INCIDENT HANDLERS ----------
  const handleIncidentFieldChange = (field, value) => {
    setIncidentForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleAddIncidentClick = () => {
    setIncidentsError("");
    setEditingIncident(null);
    setIncidentForm({
      ...emptyIncident,
      incident_date: new Date().toISOString().slice(0, 10),
      severity: "LOW",
    });
    setIncidentDialogOpen(true);
  };

  const handleEditIncidentClick = (incident) => {
    setIncidentsError("");
    setEditingIncident(incident);
    setIncidentForm({
      incident_date: incident.incident_date
        ? new Date(incident.incident_date).toISOString().slice(0, 10)
        : "",
      incident_type: incident.incident_type || "",
      severity: incident.severity || "",
      title: incident.title || "",
      description: incident.description || "",
      actions_taken: incident.actions_taken || "",
      follow_up: incident.follow_up || "",
      location: incident.location || "",
    });
    setIncidentDialogOpen(true);
  };

  const handleCloseIncidentDialog = () => {
    if (incidentSaving) return;
    setIncidentDialogOpen(false);
    setEditingIncident(null);
  };

  const handleSaveIncident = async () => {
    if (!authHeaders || !studentId) return;

    if (
      !incidentForm.incident_date ||
      !incidentForm.incident_type ||
      !incidentForm.title
    ) {
      setIncidentsError("Incident date, type and title are required");
      return;
    }

    setIncidentSaving(true);
    setIncidentsError("");

    const isEdit = !!editingIncident;
    const url = isEdit
      ? `/teacher/students/${encodeURIComponent(
          studentId
        )}/incidents/${encodeURIComponent(editingIncident.incident_id)}`
      : `/teacher/students/${encodeURIComponent(studentId)}/incidents`;

    const method = isEdit ? "PUT" : "POST";

    try {
      const data = await apiJson(url, {
        method,
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify(incidentForm),
      });

      const updated = data?.incident || data;

      setIncidents((prev) => {
        let next;
        if (isEdit) {
          next = prev.map((it) =>
            it.incident_id === updated.incident_id ? { ...it, ...updated } : it
          );
        } else {
          next = [updated, ...prev];
        }
        return next
          .slice()
          .sort((a, b) => {
            const da = a.incident_date ? new Date(a.incident_date).getTime() : 0;
            const db = b.incident_date ? new Date(b.incident_date).getTime() : 0;
            return db - da;
          });
      });

      setIncidentDialogOpen(false);
      setEditingIncident(null);
    } catch (err) {
      console.error("TeacherStudentProfile saveIncident error:", err);
      setIncidentsError(err?.message || "Failed to save incident");
    } finally {
      setIncidentSaving(false);
    }
  };

  const handleDeleteIncident = async (incident) => {
    if (!authHeaders || !studentId) return;
    if (!incident?.incident_id) return;
    if (!window.confirm("Delete this incident?")) return;

    setIncidentsError("");

    try {
      await apiJson(
        `/teacher/students/${encodeURIComponent(
          studentId
        )}/incidents/${encodeURIComponent(incident.incident_id)}`,
        { method: "DELETE", headers: authHeaders }
      );

      setIncidents((prev) =>
        prev.filter((it) => it.incident_id !== incident.incident_id)
      );
    } catch (err) {
      console.error("TeacherStudentProfile deleteIncident error:", err);
      setIncidentsError(err?.message || "Failed to delete incident");
    }
  };

  // ---------- UTIL FORMATTERS ----------
  const formatDateTime = (value) => {
    if (!value) return "-";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleString();
  };

  const formatDateOnly = (value) => {
    if (!value) return "-";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleDateString();
  };

  // ---------- LOADING / ERROR UI ----------
  if (loading) {
    return (
      <Box
        sx={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          backgroundColor: (theme) => theme.palette.grey[50],
        }}
      >
        <AppBar position="static" color="primary" elevation={3}>
          <Toolbar sx={{ gap: 1 }}>
            <IconButton
              edge="start"
              color="inherit"
              onClick={() => navigate(-1)}
              sx={{ mr: 0.5 }}
            >
              <ArrowBackIcon />
            </IconButton>

            <Stack
              direction="row"
              spacing={1.25}
              alignItems="center"
              sx={{ flexGrow: 1, minWidth: 0 }}
            >
              <Avatar
                sx={{
                  width: 34,
                  height: 34,
                  bgcolor: "common.white",
                  color: "primary.main",
                }}
              >
                <SchoolIcon fontSize="small" />
              </Avatar>
              <Box sx={{ minWidth: 0 }}>
                <Typography
                  variant={isSmDown ? "subtitle1" : "h6"}
                  sx={{ lineHeight: 1.2 }}
                  noWrap
                >
                  SkoolHarbor
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.85 }} noWrap>
                  School: {school} • Student Profile
                </Typography>
              </Box>
            </Stack>

            <Stack
              direction="row"
              spacing={1.25}
              alignItems="center"
              sx={{ minWidth: 0 }}
            >
              <Box
                sx={{
                  textAlign: "right",
                  display: { xs: "none", sm: "block" },
                }}
              >
                <Typography variant="body2">{fullNameCurrent}</Typography>
                <Typography variant="caption" sx={{ opacity: 0.8 }}>
                  Teacher
                </Typography>
              </Box>

              <Chip
                size="small"
                icon={<WorkspacePremiumIcon fontSize="small" />}
                label="Teacher"
                sx={{
                  bgcolor: "primary.light",
                  color: "primary.contrastText",
                  display: { xs: "none", md: "inline-flex" },
                }}
              />

              <Avatar
                src={avatarUrlCurrent || undefined}
                sx={{
                  width: 38,
                  height: 38,
                  ml: 0.5,
                  border: "2px solid rgba(255,255,255,0.85)",
                  boxShadow: 2,
                }}
              >
                {!avatarUrlCurrent && fullNameCurrent
                  ? fullNameCurrent.charAt(0)
                  : null}
              </Avatar>

              <Button
                color="inherit"
                startIcon={!isSmDown ? <LogoutIcon /> : null}
                onClick={handleLogout}
                sx={{
                  ml: 0.25,
                  textTransform: "none",
                  borderRadius: 999,
                  px: isSmDown ? 1 : 2,
                  minWidth: isSmDown ? 0 : undefined,
                }}
              >
                {isSmDown ? <LogoutIcon fontSize="small" /> : "Logout"}
              </Button>
            </Stack>
          </Toolbar>
        </AppBar>

        <Box
          sx={{
            flexGrow: 1,
            p: { xs: 2, md: 4 },
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <CircularProgress />
        </Box>
      </Box>
    );
  }

  if (error || !profile) {
    return (
      <Box
        sx={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          backgroundColor: (theme) => theme.palette.grey[50],
        }}
      >
        <AppBar position="static" color="primary" elevation={3}>
          <Toolbar sx={{ gap: 1 }}>
            <IconButton
              edge="start"
              color="inherit"
              onClick={handleBack}
              sx={{ mr: 0.5 }}
            >
              <ArrowBackIcon />
            </IconButton>

            <Stack
              direction="row"
              spacing={1.25}
              alignItems="center"
              sx={{ flexGrow: 1, minWidth: 0 }}
            >
              <Avatar
                sx={{
                  width: 34,
                  height: 34,
                  bgcolor: "common.white",
                  color: "primary.main",
                }}
              >
                <SchoolIcon fontSize="small" />
              </Avatar>
              <Box sx={{ minWidth: 0 }}>
                <Typography
                  variant={isSmDown ? "subtitle1" : "h6"}
                  sx={{ lineHeight: 1.2 }}
                  noWrap
                >
                  SkoolHarbor
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.85 }} noWrap>
                  School: {school} • Student Profile
                </Typography>
              </Box>
            </Stack>

            <Stack direction="row" spacing={1.25} alignItems="center">
              <Avatar
                src={avatarUrlCurrent || undefined}
                sx={{
                  width: 38,
                  height: 38,
                  border: "2px solid rgba(255,255,255,0.85)",
                  boxShadow: 2,
                }}
              >
                {!avatarUrlCurrent && fullNameCurrent
                  ? fullNameCurrent.charAt(0)
                  : null}
              </Avatar>

              <Button
                color="inherit"
                startIcon={!isSmDown ? <LogoutIcon /> : null}
                onClick={handleLogout}
                sx={{
                  ml: 0.25,
                  textTransform: "none",
                  borderRadius: 999,
                  px: isSmDown ? 1 : 2,
                  minWidth: isSmDown ? 0 : undefined,
                }}
              >
                {isSmDown ? <LogoutIcon fontSize="small" /> : "Logout"}
              </Button>
            </Stack>
          </Toolbar>
        </AppBar>

        <Box sx={{ flexGrow: 1, p: { xs: 2, md: 4 } }}>
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>
            {error || "Unable to load student profile"}
          </Alert>
        </Box>
      </Box>
    );
  }

  // Backend fields (+ safe fallbacks)
  const {
    student,
    guardians: rawGuardians = [],
    enrollments: rawEnrollments = [],
    attendance: rawAttendance = [],
    grades: rawGrades = [],
  } = profile;

  const guardians = Array.isArray(rawGuardians) ? rawGuardians : [];
  const enrollments = Array.isArray(rawEnrollments) ? rawEnrollments : [];
  const attendance = Array.isArray(rawAttendance) ? rawAttendance : [];
  const grades = Array.isArray(rawGrades) ? rawGrades : [];

  const studentName = student?.full_name || "Student";
  const studentAvatar = student?.avatar_url || null;
  const studentEmail = student?.email || "";
  const studentNo = student?.student_no || "-";
  const studentYear = student?.year_level || "-";
  const studentActive = student?.active === undefined ? true : !!student?.active;

  const { attendanceSummary, totalAttendance } =
    buildAttendanceSummary(attendance);

  // mobile table helper renderers (no logic changes: only presentation)
  const MobileKeyValue = ({ label, value }) => (
    <Stack direction="row" spacing={1} sx={{ py: 0.5 }}>
      <Typography variant="caption" sx={{ opacity: 0.75, minWidth: 110 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 600, flex: 1 }}>
        {value}
      </Typography>
    </Stack>
  );

  const renderEnrollments = () => {
    if (enrollments.length === 0) {
      return (
        <Typography variant="body2" sx={{ opacity: 0.7 }}>
          Student is not enrolled in any sections you can view.
        </Typography>
      );
    }

    if (!isSmDown) {
      return (
        <TableContainer sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ minWidth: 720 }}>
            <TableHead>
              <TableRow>
                <TableCell>Section</TableCell>
                <TableCell>Class</TableCell>
                <TableCell>Year</TableCell>
                <TableCell>Subject</TableCell>
                <TableCell>Teacher</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {enrollments.map((e, idx) => (
                <TableRow key={e.enrollment_id || `${e.section_id}-${idx}`}>
                  <TableCell>{e.section_code || "-"}</TableCell>
                  <TableCell>{e.class_name || "-"}</TableCell>
                  <TableCell>{e.year_level || e.class_year_level || "-"}</TableCell>
                  <TableCell>{e.subject_name || "Homeroom"}</TableCell>
                  <TableCell>
                    {e.teacher_name
                      ? `${e.teacher_name}${
                          e.teacher_email ? ` (${e.teacher_email})` : ""
                        }`
                      : "-"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      );
    }

    // mobile: cards
    return (
      <Stack spacing={1.25}>
        {enrollments.map((e, idx) => (
          <Card
            key={e.enrollment_id || `${e.section_id}-${idx}`}
            variant="outlined"
            sx={{ borderRadius: 2 }}
          >
            <CardContent sx={{ p: 1.5 }}>
              <Stack spacing={0.5}>
                <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>
                  {e.subject_name || "Homeroom"}
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.75 }} noWrap>
                  {e.section_code || "-"}
                  {e.class_name ? ` • ${e.class_name}` : ""}
                </Typography>

                <Divider sx={{ my: 1 }} />

                <MobileKeyValue
                  label="Year"
                  value={e.year_level || e.class_year_level || "-"}
                />
                <MobileKeyValue
                  label="Teacher"
                  value={
                    e.teacher_name
                      ? `${e.teacher_name}${
                          e.teacher_email ? ` (${e.teacher_email})` : ""
                        }`
                      : "-"
                  }
                />
              </Stack>
            </CardContent>
          </Card>
        ))}
      </Stack>
    );
  };

  const renderGrades = () => {
    if (grades.length === 0) {
      return (
        <Typography variant="body2" sx={{ opacity: 0.7 }}>
          No grades recorded yet for this student.
        </Typography>
      );
    }

    if (!isSmDown) {
      return (
        <TableContainer sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ minWidth: 980 }}>
            <TableHead>
              <TableRow>
                <TableCell>Task</TableCell>
                <TableCell>Subject</TableCell>
                <TableCell>Section</TableCell>
                <TableCell>Score</TableCell>
                <TableCell>Scaled</TableCell>
                <TableCell>Teacher</TableCell>
                <TableCell>Graded At</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {grades.map((g, idx) => (
                <TableRow key={g.grade_id || `${g.task_title}-${idx}`}>
                  <TableCell>{g.task_title || "-"}</TableCell>
                  <TableCell>{g.subject_name || "-"}</TableCell>
                  <TableCell>{g.section_code || "-"}</TableCell>
                  <TableCell>
                    {g.score_raw !== null && g.score_raw !== undefined
                      ? g.score_raw
                      : "-"}
                  </TableCell>
                  <TableCell>{g.score_scaled || "-"}</TableCell>
                  <TableCell>
                    {g.teacher_name
                      ? `${g.teacher_name}${
                          g.teacher_email ? ` (${g.teacher_email})` : ""
                        }`
                      : "-"}
                  </TableCell>
                  <TableCell>{formatDateTime(g.graded_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      );
    }

    // mobile: cards
    return (
      <Stack spacing={1.25}>
        {grades.map((g, idx) => (
          <Card
            key={g.grade_id || `${g.task_title}-${idx}`}
            variant="outlined"
            sx={{ borderRadius: 2 }}
          >
            <CardContent sx={{ p: 1.5 }}>
              <Typography
                variant="body2"
                sx={{ fontWeight: 800 }}
                gutterBottom
                noWrap
              >
                {g.task_title || "Task"}
              </Typography>

              <Typography
                variant="caption"
                sx={{ opacity: 0.75, display: "block" }}
                noWrap
              >
                {g.subject_name || "-"}
                {g.section_code ? ` • ${g.section_code}` : ""}
              </Typography>

              <Divider sx={{ my: 1 }} />

              <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
                <Chip
                  size="small"
                  label={`Score: ${
                    g.score_raw !== null && g.score_raw !== undefined
                      ? g.score_raw
                      : "-"
                  }`}
                  variant="outlined"
                />
                <Chip
                  size="small"
                  label={`Scaled: ${g.score_scaled || "-"}`}
                  variant="outlined"
                />
              </Stack>

              <Box sx={{ mt: 1 }}>
                <Typography
                  variant="caption"
                  sx={{ opacity: 0.75, display: "block" }}
                >
                  Teacher
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {g.teacher_name
                    ? `${g.teacher_name}${
                        g.teacher_email ? ` (${g.teacher_email})` : ""
                      }`
                    : "-"}
                </Typography>

                <Typography
                  variant="caption"
                  sx={{ opacity: 0.75, display: "block", mt: 0.75 }}
                >
                  Graded At
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {formatDateTime(g.graded_at)}
                </Typography>
              </Box>
            </CardContent>
          </Card>
        ))}
      </Stack>
    );
  };

  // -------- SCHOOLADMIN REPORTS (PDF links) ----------
  const handleOpenAdminReportPdf = async (report) => {
    if (!authHeaders || !report?.report_id) return;

    setAdminReportsError("");
    try {
      const data = await apiJson(
        `/teacher/grades/admin-reports/${encodeURIComponent(report.report_id)}/signed-url`,
        { headers: authHeaders }
      );
      const url = data?.url;
      if (!url) throw new Error("Missing signed URL");
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      console.error("TeacherStudentProfile openAdminReportPdf error:", err);
      setAdminReportsError(err?.message || "Failed to open report PDF");
    }
  };

  const renderAdminReports = () => {
    if (adminReportsLoading) {
      return (
        <Box sx={{ textAlign: "center", py: 2 }}>
          <CircularProgress size={24} />
        </Box>
      );
    }

    if (adminReports.length === 0) {
      return (
        <Typography variant="body2" sx={{ opacity: 0.7 }}>
          No schooladmin-generated reports found for this student.
        </Typography>
      );
    }

    if (!isSmDown) {
      return (
        <TableContainer sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ minWidth: 920 }}>
            <TableHead>
              <TableRow>
                <TableCell>Academic Year</TableCell>
                <TableCell>Term</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>Overall Grade</TableCell>
                <TableCell>Generated</TableCell>
                <TableCell align="right">PDF</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {adminReports.map((r) => (
                <TableRow key={r.report_id}>
                  <TableCell>{r.academic_year || "-"}</TableCell>
                  <TableCell>{r.term ?? "-"}</TableCell>
                  <TableCell>{r.report_type || "TERM"}</TableCell>
                  <TableCell>{r.overall_grade || "-"}</TableCell>
                  <TableCell>{formatDateTime(r.generated_at)}</TableCell>
                  <TableCell align="right">
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<PictureAsPdfIcon fontSize="small" />}
                      onClick={() => handleOpenAdminReportPdf(r)}
                    >
                      View PDF
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      );
    }

    // mobile: cards
    return (
      <Stack spacing={1.25}>
        {adminReports.map((r) => (
          <Card key={r.report_id} variant="outlined" sx={{ borderRadius: 2 }}>
            <CardContent sx={{ p: 1.5 }}>
              <Stack direction="row" spacing={1} alignItems="flex-start" justifyContent="space-between">
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>
                    AY {r.academic_year || "-"} • Term {r.term ?? "-"}
                  </Typography>
                  <Typography variant="caption" sx={{ opacity: 0.75 }} noWrap>
                    {r.report_type || "TERM"} • Grade: {r.overall_grade || "-"}
                  </Typography>
                  <Typography variant="caption" sx={{ opacity: 0.7, display: "block", mt: 0.5 }} noWrap>
                    Generated: {formatDateTime(r.generated_at)}
                  </Typography>
                </Box>

                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<PictureAsPdfIcon fontSize="small" />}
                  onClick={() => handleOpenAdminReportPdf(r)}
                  sx={{ flexShrink: 0 }}
                >
                  PDF
                </Button>
              </Stack>
            </CardContent>
          </Card>
        ))}
      </Stack>
    );
  };

  const renderIncidents = () => {
    if (incidentsLoading) {
      return (
        <Box sx={{ textAlign: "center", py: 2 }}>
          <CircularProgress size={24} />
        </Box>
      );
    }

    if (incidents.length === 0) {
      return (
        <Typography variant="body2" sx={{ opacity: 0.7 }}>
          No incidents recorded for this student.
        </Typography>
      );
    }

    if (!isSmDown) {
      return (
        <TableContainer sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ minWidth: 1100 }}>
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell>Title</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>Severity</TableCell>
                <TableCell>Description</TableCell>
                <TableCell>Actions Taken</TableCell>
                <TableCell>Reported By</TableCell>
                <TableCell>Recorded At</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {incidents.map((h) => (
                <TableRow key={h.incident_id}>
                  <TableCell>{formatDateOnly(h.incident_date)}</TableCell>
                  <TableCell>{h.title || "-"}</TableCell>
                  <TableCell>{h.incident_type || "-"}</TableCell>
                  <TableCell>{h.severity || "-"}</TableCell>
                  <TableCell>{h.description || "-"}</TableCell>
                  <TableCell>{h.actions_taken || "-"}</TableCell>
                  <TableCell>
                    {h.recorded_by_name
                      ? `${h.recorded_by_name}${
                          h.recorded_by_email ? ` (${h.recorded_by_email})` : ""
                        }`
                      : "-"}
                  </TableCell>
                  <TableCell>{formatDateTime(h.created_at)}</TableCell>
                  <TableCell align="right">
                    <IconButton size="small" onClick={() => handleEditIncidentClick(h)}>
                      <EditIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      color="error"
                      sx={{ ml: 0.5 }}
                      onClick={() => handleDeleteIncident(h)}
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      );
    }

    // mobile: cards
    return (
      <Stack spacing={1.25}>
        {incidents.map((h) => (
          <Card key={h.incident_id} variant="outlined" sx={{ borderRadius: 2 }}>
            <CardContent sx={{ p: 1.5 }}>
              <Stack
                direction="row"
                alignItems="flex-start"
                justifyContent="space-between"
                spacing={1}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>
                    {h.title || "Incident"}
                  </Typography>
                  <Typography variant="caption" sx={{ opacity: 0.75 }} noWrap>
                    {formatDateOnly(h.incident_date)} • {h.incident_type || "-"} •{" "}
                    {h.severity || "-"}
                  </Typography>
                </Box>

                <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
                  <IconButton size="small" onClick={() => handleEditIncidentClick(h)}>
                    <EditIcon fontSize="small" />
                  </IconButton>
                  <IconButton size="small" color="error" onClick={() => handleDeleteIncident(h)}>
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Stack>
              </Stack>

              <Divider sx={{ my: 1 }} />

              <Typography variant="caption" sx={{ opacity: 0.75 }}>
                Description
              </Typography>
              <Typography variant="body2" sx={{ mb: 1 }}>
                {h.description || "-"}
              </Typography>

              <Typography variant="caption" sx={{ opacity: 0.75 }}>
                Actions Taken
              </Typography>
              <Typography variant="body2" sx={{ mb: 1 }}>
                {h.actions_taken || "-"}
              </Typography>

              <Typography variant="caption" sx={{ opacity: 0.75 }}>
                Reported By
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {h.recorded_by_name
                  ? `${h.recorded_by_name}${
                      h.recorded_by_email ? ` (${h.recorded_by_email})` : ""
                    }`
                  : "-"}
              </Typography>

              <Typography
                variant="caption"
                sx={{ opacity: 0.75, display: "block", mt: 0.75 }}
              >
                Recorded At
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {formatDateTime(h.created_at)}
              </Typography>
            </CardContent>
          </Card>
        ))}
      </Stack>
    );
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
      <AppBar position="static" color="primary" elevation={3}>
        <Toolbar
          sx={{
            gap: 1,
            alignItems: "center",
          }}
        >
          <IconButton edge="start" color="inherit" onClick={handleBack} sx={{ mr: 0.5 }}>
            <ArrowBackIcon />
          </IconButton>

          <Stack
            direction="row"
            spacing={1.25}
            alignItems="center"
            sx={{ flexGrow: 1, minWidth: 0 }}
          >
            <Avatar
              sx={{
                width: 34,
                height: 34,
                bgcolor: "common.white",
                color: "primary.main",
              }}
            >
              <SchoolIcon fontSize="small" />
            </Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant={isSmDown ? "subtitle1" : "h6"}
                sx={{ lineHeight: 1.2 }}
                noWrap
              >
                SkoolHarbor
              </Typography>
              <Typography variant="caption" sx={{ opacity: 0.85 }} noWrap>
                School: {school} • Student Profile
              </Typography>
            </Box>
          </Stack>

          <Stack direction="row" spacing={1.25} alignItems="center" sx={{ minWidth: 0 }}>
            <Box sx={{ textAlign: "right", display: { xs: "none", sm: "block" } }}>
              <Typography variant="body2">{fullNameCurrent}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.8 }}>
                Teacher
              </Typography>
            </Box>

            <Chip
              size="small"
              icon={<WorkspacePremiumIcon fontSize="small" />}
              label="Teacher"
              sx={{
                bgcolor: "primary.light",
                color: "primary.contrastText",
                display: { xs: "none", md: "inline-flex" },
              }}
            />

            <Avatar
              src={avatarUrlCurrent || undefined}
              sx={{
                width: 38,
                height: 38,
                ml: 0.5,
                border: "2px solid rgba(255,255,255,0.85)",
                boxShadow: 2,
              }}
            >
              {!avatarUrlCurrent && fullNameCurrent ? fullNameCurrent.charAt(0) : null}
            </Avatar>

            <Button
              color="inherit"
              startIcon={!isSmDown ? <LogoutIcon /> : null}
              onClick={handleLogout}
              sx={{
                ml: 0.25,
                textTransform: "none",
                borderRadius: 999,
                border: { xs: "none", sm: "1px solid rgba(255,255,255,0.6)" },
                px: isSmDown ? 1 : 2,
                minWidth: isSmDown ? 0 : undefined,
                fontSize: 13,
              }}
            >
              {isSmDown ? <LogoutIcon fontSize="small" /> : "Logout"}
            </Button>
          </Stack>
        </Toolbar>
      </AppBar>

      <Box sx={{ flexGrow: 1, p: { xs: 2, md: 4 } }}>
        {/* HEADER CARD */}
        <Paper
          elevation={3}
          sx={{
            mb: 3,
            p: { xs: 2, md: 3 },
            borderRadius: 3,
          }}
        >
          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={{ xs: 2, md: 3 }}
            alignItems={{ xs: "stretch", md: "center" }}
            justifyContent="space-between"
          >
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={2}
              alignItems={{ xs: "flex-start", sm: "center" }}
            >
              <Avatar
                src={studentAvatar || undefined}
                sx={{ width: { xs: 56, sm: 64 }, height: { xs: 56, sm: 64 } }}
              >
                {!studentAvatar && studentName ? studentName.charAt(0) : null}
              </Avatar>
              <Box sx={{ minWidth: 0 }}>
                <Typography
                  variant={isSmDown ? "h6" : "h5"}
                  fontWeight="bold"
                  sx={{ lineHeight: 1.15 }}
                >
                  {studentName}
                </Typography>
                <Typography variant="body2" sx={{ opacity: 0.8 }} noWrap={!isSmDown}>
                  {studentEmail}
                </Typography>

                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    mt: 1,
                    flexWrap: "wrap",
                    gap: 1,
                  }}
                >
                  <Chip size="small" label={`Student No: ${studentNo}`} variant="outlined" />
                  <Chip size="small" label={`Year: ${studentYear}`} variant="outlined" />
                  <Chip
                    size="small"
                    label={studentActive ? "Active" : "Inactive"}
                    color={studentActive ? "success" : "default"}
                    variant={studentActive ? "filled" : "outlined"}
                  />
                </Stack>
              </Box>
            </Stack>
          </Stack>
        </Paper>

        <Stack spacing={3}>
          {/* GUARDIANS */}
          <Paper elevation={2} sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 3 }}>
            <Typography variant="h6" sx={{ mb: 1 }}>
              Guardians
            </Typography>
            <Divider sx={{ mb: 2 }} />
            {guardians.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.7 }}>
                No guardians linked to this student yet.
              </Typography>
            ) : (
              <Stack spacing={1.5}>
                {guardians.map((g) => (
                  <Stack
                    key={g.guardian_id || `${g.email}-${g.full_name}`}
                    direction="row"
                    spacing={1.5}
                    alignItems="center"
                    sx={{ minWidth: 0 }}
                  >
                    <Avatar src={g.avatar_url || undefined} sx={{ width: 32, height: 32 }}>
                      {!g.avatar_url && g.full_name ? g.full_name.charAt(0) : null}
                    </Avatar>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                        {g.full_name}
                      </Typography>
                      <Typography variant="caption" sx={{ opacity: 0.7, display: "block" }} noWrap>
                        {g.email}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{
                          opacity: 0.7,
                          display: "block",
                          whiteSpace: "normal",
                          wordBreak: "break-word",
                        }}
                      >
                        {g.phone || "-"} • {g.address || "-"}
                      </Typography>
                    </Box>
                  </Stack>
                ))}
              </Stack>
            )}
          </Paper>

          {/* SECTIONS / CLASSES */}
          <Paper elevation={2} sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 3 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
              <ClassIcon fontSize="small" />
              <Typography variant="h6">Sections &amp; Classes</Typography>
            </Stack>
            <Divider sx={{ mb: 2 }} />
            {renderEnrollments()}
          </Paper>

          {/* TIMETABLE */}
          <Paper elevation={2} sx={{ p: 0, borderRadius: 3, overflow: "hidden" }}>
            <Accordion
              disableGutters
              expanded={timetableOpen}
              onChange={(_, expanded) => setTimetableOpen(expanded)}
            >
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{
                  px: { xs: 2, md: 2.5 },
                  py: 1.5,
                  cursor: "pointer",
                  "& .MuiAccordionSummary-content": {
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 2,
                  },
                }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <CalendarMonthIcon fontSize="small" />
                  <Typography variant="h6">Timetable</Typography>
                </Stack>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                  {timetableOpen ? "Hide" : "Show"}
                </Typography>
              </AccordionSummary>
              <Divider />
              <AccordionDetails sx={{ p: { xs: 2, md: 2.5 } }}>
                {timetableLoading ? (
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <CircularProgress size={20} />
                    <Typography variant="body2">Loading timetable...</Typography>
                  </Stack>
                ) : timetableError ? (
                  <Alert severity="error" sx={{ mb: 1 }} onClose={() => setTimetableError("")}>
                    {timetableError}
                  </Alert>
                ) : timetableItems.length === 0 ? (
                  <Typography variant="body2" sx={{ opacity: 0.7 }}>
                    No timetable blocks assigned for this student.
                  </Typography>
                ) : isMdDown ? (
                  <TimetableMobile items={timetableItems} blockTimes={blockTimes} />
                ) : (
                  <Box sx={{ overflowX: "auto" }}>
                    <Box sx={{ minWidth: 980 }}>
                      <TimetableGrid items={timetableItems} blockTimes={blockTimes} />
                    </Box>
                  </Box>
                )}
              </AccordionDetails>
            </Accordion>
          </Paper>

          {/* GRADES */}
          <Paper elevation={2} sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 3 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
              <GradeIcon fontSize="small" />
              <Typography variant="h6">Grades &amp; Tasks</Typography>
            </Stack>
            <Divider sx={{ mb: 2 }} />
            {renderGrades()}
          </Paper>

          {/* SCHOOLADMIN REPORT PDFs */}
          <Paper elevation={2} sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 3 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
              <DescriptionIcon fontSize="small" />
              <Typography variant="h6">Reports (PDF)</Typography>
            </Stack>
            <Divider sx={{ mb: 2 }} />

            {adminReportsError ? (
              <Alert
                severity="error"
                sx={{ mb: 2 }}
                onClose={() => setAdminReportsError("")}
              >
                {adminReportsError}
              </Alert>
            ) : null}

            {renderAdminReports()}
          </Paper>

          {/* ATTENDANCE */}
          <Paper elevation={2} sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 3 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
              <EventAvailableIcon fontSize="small" />
              <Typography variant="h6">Attendance</Typography>
            </Stack>
            <Divider sx={{ mb: 2 }} />

            {totalAttendance === 0 || attendanceSummary.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.7 }}>
                No attendance records yet for this student.
              </Typography>
            ) : (
              <Box
                sx={{
                  display: "flex",
                  flexDirection: { xs: "column", md: "row" },
                  alignItems: "stretch",
                  justifyContent: "space-between",
                  gap: { xs: 2, md: 3 },
                }}
              >
                <Box sx={{ width: "100%", height: { xs: 220, sm: 260, md: 260 } }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={attendanceSummary}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={isSmDown ? 75 : 90}
                        label={false}
                      >
                        {attendanceSummary.map((entry) => (
                          <Cell
                            key={`cell-${entry.name}`}
                            fill={ATTENDANCE_COLORS[entry.name] || "#8884d8"}
                          />
                        ))}
                      </Pie>
                      <RechartsTooltip
                        formatter={(value, name) => [
                          `${value ?? 0} (${
                            totalAttendance
                              ? Math.round((value / totalAttendance) * 100)
                              : 0
                          }%)`,
                          name,
                        ]}
                      />
                      <Legend verticalAlign="bottom" height={24} />
                    </PieChart>
                  </ResponsiveContainer>
                </Box>

                <Box
                  sx={{
                    width: "100%",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                  }}
                >
                  <Typography variant="subtitle1" sx={{ mb: 1 }}>
                    Summary
                  </Typography>
                  <Typography variant="body2" sx={{ mb: 1, opacity: 0.8 }}>
                    Total records: <strong>{totalAttendance}</strong>
                  </Typography>

                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Status</TableCell>
                        <TableCell align="right">Count</TableCell>
                        <TableCell align="right">Percentage</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {attendanceSummary.map((item) => {
                        const percent = totalAttendance
                          ? Math.round((item.value / totalAttendance) * 100)
                          : 0;
                        return (
                          <TableRow key={item.name}>
                            <TableCell>
                              <Stack direction="row" spacing={1} alignItems="center">
                                <Box
                                  sx={{
                                    width: 10,
                                    height: 10,
                                    borderRadius: "50%",
                                    bgcolor: ATTENDANCE_COLORS[item.name] || "grey.500",
                                  }}
                                />
                                <Typography variant="body2">{item.name}</Typography>
                              </Stack>
                            </TableCell>
                            <TableCell align="right">{item.value}</TableCell>
                            <TableCell align="right">{percent}%</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </Box>
              </Box>
            )}
          </Paper>

          {/* HEALTH PROFILE */}
          <Paper elevation={2} sx={{ p: 0, borderRadius: 3, overflow: "hidden" }}>
            <Accordion defaultExpanded disableGutters>
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{ px: { xs: 2, md: 2.5 }, py: 1.5 }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <LocalHospitalIcon fontSize="small" />
                  <Typography variant="h6">Health Profile</Typography>
                </Stack>
              </AccordionSummary>
              <Divider />
              <AccordionDetails sx={{ p: { xs: 2, md: 2.5 } }}>
                {healthError && (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    {healthError}
                  </Alert>
                )}

                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  alignItems={{ xs: "stretch", sm: "center" }}
                  justifyContent="space-between"
                  spacing={1}
                  sx={{ mb: 2 }}
                >
                  <Typography variant="subtitle1">
                    Health information for this student
                  </Typography>
                  <Button
                    size="small"
                    variant="contained"
                    onClick={handleStartHealthEdit}
                    disabled={healthSaving}
                    sx={{ alignSelf: { xs: "flex-start", sm: "auto" } }}
                  >
                    {healthProfile ? "Edit" : "Add"}
                  </Button>
                </Stack>

                {healthEditing ? (
                  <Box component="form" noValidate autoComplete="off">
                    <Box
                      sx={{
                        display: "grid",
                        gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
                        gap: 2,
                      }}
                    >
                      <TextField
                        label="Medical Conditions"
                        value={healthForm.medical_conditions}
                        onChange={(e) =>
                          handleHealthFieldChange("medical_conditions", e.target.value)
                        }
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                      />
                      <TextField
                        label="Medications"
                        value={healthForm.medications}
                        onChange={(e) => handleHealthFieldChange("medications", e.target.value)}
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                      />
                      <TextField
                        label="Allergies"
                        value={healthForm.allergies}
                        onChange={(e) => handleHealthFieldChange("allergies", e.target.value)}
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                      />
                      <TextField
                        label="Blood Group"
                        value={healthForm.blood_group}
                        onChange={(e) => handleHealthFieldChange("blood_group", e.target.value)}
                        fullWidth
                        size="small"
                      />
                      <TextField
                        label="Genotype"
                        value={healthForm.genotype}
                        onChange={(e) => handleHealthFieldChange("genotype", e.target.value)}
                        fullWidth
                        size="small"
                      />
                      <Box sx={{ gridColumn: { xs: "span 1", md: "span 2" } }}>
                        <TextField
                          label="Notes"
                          value={healthForm.notes}
                          onChange={(e) => handleHealthFieldChange("notes", e.target.value)}
                          fullWidth
                          size="small"
                          multiline
                          minRows={3}
                        />
                      </Box>
                    </Box>

                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      spacing={1.5}
                      justifyContent="flex-end"
                      sx={{ mt: 2 }}
                    >
                      <Button onClick={handleCancelHealthEdit} disabled={healthSaving}>
                        Cancel
                      </Button>
                      <Button
                        variant="contained"
                        onClick={handleSaveHealthProfile}
                        disabled={healthSaving}
                      >
                        {healthSaving ? "Saving..." : "Save"}
                      </Button>
                    </Stack>
                  </Box>
                ) : !healthProfile ? (
                  <Typography variant="body2" sx={{ opacity: 0.7 }}>
                    No health profile on file for this student.
                  </Typography>
                ) : (
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
                      gap: 2,
                    }}
                  >
                    <Box>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Medical Conditions
                      </Typography>
                      <Typography variant="body2">
                        {healthProfile.medical_conditions || "-"}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Medications
                      </Typography>
                      <Typography variant="body2">
                        {healthProfile.medications || "-"}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Allergies
                      </Typography>
                      <Typography variant="body2">{healthProfile.allergies || "-"}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Blood Group
                      </Typography>
                      <Typography variant="body2">{healthProfile.blood_group || "-"}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Genotype
                      </Typography>
                      <Typography variant="body2">{healthProfile.genotype || "-"}</Typography>
                    </Box>
                    <Box sx={{ gridColumn: { xs: "span 1", md: "span 2" } }}>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Notes
                      </Typography>
                      <Typography variant="body2">{healthProfile.notes || "-"}</Typography>
                    </Box>
                  </Box>
                )}
              </AccordionDetails>
            </Accordion>
          </Paper>

          {/* INCIDENT REPORTS */}
          <Paper elevation={2} sx={{ p: 0, borderRadius: 3, overflow: "hidden" }}>
            <Accordion defaultExpanded disableGutters>
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{ px: { xs: 2, md: 2.5 }, py: 1.5 }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <LocalHospitalIcon fontSize="small" />
                  <Typography variant="h6">Incident Reports</Typography>
                </Stack>
              </AccordionSummary>
              <Divider />
              <AccordionDetails sx={{ p: { xs: 2, md: 2.5 } }}>
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  alignItems={{ xs: "stretch", sm: "center" }}
                  justifyContent="space-between"
                  spacing={1}
                  sx={{ mb: 2 }}
                >
                  <Typography variant="subtitle1">
                    Health / behaviour incidents for this student
                  </Typography>
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={<AddCircleOutlineIcon fontSize="small" />}
                    onClick={handleAddIncidentClick}
                    disabled={incidentsLoading}
                    sx={{ alignSelf: { xs: "flex-start", sm: "auto" } }}
                  >
                    Add Incident
                  </Button>
                </Stack>

                {incidentsError && (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    {incidentsError}
                  </Alert>
                )}

                {renderIncidents()}

                <Dialog
                  open={incidentDialogOpen}
                  onClose={handleCloseIncidentDialog}
                  fullWidth
                  maxWidth="sm"
                >
                  <DialogTitle>
                    {editingIncident ? "Edit Incident" : "Add Incident"}
                  </DialogTitle>
                  <DialogContent dividers>
                    <Stack spacing={2} sx={{ mt: 1 }}>
                      <TextField
                        label="Incident Date"
                        type="date"
                        InputLabelProps={{ shrink: true }}
                        value={incidentForm.incident_date}
                        onChange={(e) =>
                          handleIncidentFieldChange("incident_date", e.target.value)
                        }
                        fullWidth
                        size="small"
                      />
                      <TextField
                        label="Title"
                        value={incidentForm.title}
                        onChange={(e) => handleIncidentFieldChange("title", e.target.value)}
                        fullWidth
                        size="small"
                      />
                      <TextField
                        label="Type"
                        value={incidentForm.incident_type}
                        onChange={(e) =>
                          handleIncidentFieldChange("incident_type", e.target.value)
                        }
                        fullWidth
                        size="small"
                      />

                      <FormControl fullWidth size="small">
                        <InputLabel id="incident-severity-label">Severity</InputLabel>
                        <Select
                          labelId="incident-severity-label"
                          label="Severity"
                          value={incidentForm.severity}
                          onChange={(e) =>
                            handleIncidentFieldChange("severity", e.target.value)
                          }
                        >
                          <MenuItem value="LOW">Low</MenuItem>
                          <MenuItem value="MEDIUM">Medium</MenuItem>
                          <MenuItem value="HIGH">High</MenuItem>
                        </Select>
                      </FormControl>

                      <TextField
                        label="Location"
                        value={incidentForm.location}
                        onChange={(e) => handleIncidentFieldChange("location", e.target.value)}
                        fullWidth
                        size="small"
                      />
                      <TextField
                        label="Description"
                        value={incidentForm.description}
                        onChange={(e) =>
                          handleIncidentFieldChange("description", e.target.value)
                        }
                        fullWidth
                        size="small"
                        multiline
                        minRows={3}
                      />
                      <TextField
                        label="Actions Taken"
                        value={incidentForm.actions_taken}
                        onChange={(e) =>
                          handleIncidentFieldChange("actions_taken", e.target.value)
                        }
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                      />
                      <TextField
                        label="Follow Up"
                        value={incidentForm.follow_up}
                        onChange={(e) =>
                          handleIncidentFieldChange("follow_up", e.target.value)
                        }
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                      />
                    </Stack>
                  </DialogContent>
                  <DialogActions
                    sx={{
                      flexDirection: { xs: "column", sm: "row" },
                      alignItems: { xs: "stretch", sm: "center" },
                      gap: 1,
                      px: 2,
                      py: 1.5,
                    }}
                  >
                    <Button onClick={handleCloseIncidentDialog} disabled={incidentSaving}>
                      Cancel
                    </Button>
                    <Button
                      onClick={handleSaveIncident}
                      variant="contained"
                      disabled={incidentSaving}
                    >
                      {incidentSaving ? "Saving..." : "Save"}
                    </Button>
                  </DialogActions>
                </Dialog>
              </AccordionDetails>
            </Accordion>
          </Paper>
        </Stack>
      </Box>

      {/* FOOTER */}
      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          opacity: 0.7,
          borderTop: (theme) => `1px solid ${theme.palette.divider}`,
          backgroundColor: "background.paper",
          px: 2,
        }}
      >
        <Typography variant="caption">
          © 2025 South Pacific Software Solutions Nigeria Limited. All rights reserved.
        </Typography>
      </Box>
    </Box>
  );
}
