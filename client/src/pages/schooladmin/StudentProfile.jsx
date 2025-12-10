// src/pages/schooladmin/StudentProfile.jsx
import React, { useEffect, useState, useMemo } from "react";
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

// ---------- Timetable Grid (ManageBac-style weekly layout) ----------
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
                "&:last-of-type": {
                  borderRight: "none",
                },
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
                      borderRight: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                      borderBottom: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                      "&:last-of-type": {
                        borderRight: "none",
                      },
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

// ---------- Shared attendance summary helper (same as UserProfile) ----------
function buildAttendanceSummary(attendance) {
  const attendanceSafe = Array.isArray(attendance) ? attendance : [];
  const counts = { PRESENT: 0, ABSENT: 0, EXCUSED: 0, LATE: 0 };

  attendanceSafe.forEach((a) => {
    const key = (a.status || "").toUpperCase();
    if (counts[key] !== undefined) {
      counts[key] += 1;
    }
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

export default function StudentProfile() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { studentId } = useParams();
  const query = useQuery();

  const fromSectionId = query.get("sectionId") || "";

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // attendance (for pie chart) – prefer user-profile route
  const [attendanceFromUserProfile, setAttendanceFromUserProfile] =
    useState(null);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceError, setAttendanceError] = useState("");

  // timetable state
  const [timetableItems, setTimetableItems] = useState([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState("");
  const [timetableOpen, setTimetableOpen] = useState(true);

  // Block times (same logic as other pages)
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

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const fullNameCurrent = appUser?.full_name || "School Admin";
  const school =
    appUser?.school || appUser?.tenant_name || appUser?.tenant_code || "My School";
  const avatarUrlCurrent = appUser?.avatar_url || "";

  // ---------- EDIT STATE: HEALTH PROFILE ----------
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

  // ---------- EDIT STATE: CLASS ENROLLMENTS ----------
  const [enrollmentsState, setEnrollmentsState] = useState([]);
  const [classError, setClassError] = useState("");
  const [classSaving, setClassSaving] = useState(false);

  // ---------- EDIT STATE: INCIDENTS ----------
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

  // -------- LOGOUT ----------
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
            if (key.startsWith(prefix)) {
              sessionStorage.removeItem(key);
            }
          });
          Object.keys(localStorage).forEach((key) => {
            if (key.startsWith(prefix)) {
              localStorage.removeItem(key);
            }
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

  const handleBack = () => {
    if (fromSectionId) {
      navigate(`/schooladmin/sections/${fromSectionId}/students`);
    } else {
      navigate("/schooladmin/sections");
    }
  };

  // -------- LOAD PROFILE ----------
  useEffect(() => {
    async function loadProfile() {
      if (!auth.isAuthenticated || !auth.user || !studentId) {
        return;
      }
      setLoading(true);
      setError("");

      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/schooladmin/students/${studentId}/profile`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load student profile");
        }

        console.log("[SchoolAdmin StudentProfile] payload:", data);
        setProfile(data);
      } catch (err) {
        console.error("loadProfile (schooladmin) error:", err);
        setError(err.message || "Failed to load student profile");
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, [auth.isAuthenticated, auth.user, studentId]);

  // -------- LOAD ATTENDANCE FROM USER PROFILE (for pie chart) ----------
  useEffect(() => {
    if (
      !auth.isAuthenticated ||
      !auth.user ||
      !profile ||
      !profile.student ||
      !profile.student.user_id
    ) {
      return;
    }

    let cancelled = false;

    async function loadAttendanceFromUserProfile() {
      setAttendanceLoading(true);
      setAttendanceError("");

      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/schooladmin/users/${profile.student.user_id}/profile`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          throw new Error(
            data.error || "Failed to load attendance from user profile"
          );
        }

        if (!cancelled) {
          const fromUser = Array.isArray(data.attendance)
            ? data.attendance
            : [];
          setAttendanceFromUserProfile(fromUser);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("loadAttendanceFromUserProfile error:", err);
          setAttendanceError(err.message || "Failed to load attendance data");
          setAttendanceFromUserProfile(null);
        }
      } finally {
        if (!cancelled) {
          setAttendanceLoading(false);
        }
      }
    }

    loadAttendanceFromUserProfile();

    return () => {
      cancelled = true;
    };
  }, [auth.isAuthenticated, auth.user, profile]);

  // Sync derived edit states from profile when it loads
  useEffect(() => {
    if (!profile) return;

    const {
      enrollments: rawEnrollments = [],
      health_profile,
      incident_reports = [],
      health_incidents = [],
    } = profile;

    setEnrollmentsState(Array.isArray(rawEnrollments) ? rawEnrollments : []);
    setHealthProfile(health_profile || null);

    const incidentsSource = incident_reports || health_incidents;
    setIncidents(Array.isArray(incidentsSource) ? incidentsSource : []);
  }, [profile]);

  // -------- LOAD TIMETABLE ----------
  useEffect(() => {
    async function loadTimetable() {
      if (!auth.isAuthenticated || !auth.user || !studentId) {
        return;
      }

      setTimetableLoading(true);
      setTimetableError("");

      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/schooladmin/students/${studentId}/timetable`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load student timetable");
        }

        console.log("[SchoolAdmin StudentProfile] timetable payload:", data);
        setTimetableItems(Array.isArray(data.items) ? data.items : []);
      } catch (err) {
        console.error("loadTimetable (schooladmin) error:", err);
        setTimetableError(err.message || "Failed to load student timetable");
        setTimetableItems([]);
      } finally {
        setTimetableLoading(false);
      }
    }

    loadTimetable();
  }, [auth.isAuthenticated, auth.user, studentId]);

  // -------- LOAD INCIDENTS (new endpoint) ----------
  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !studentId) {
      return;
    }

    let cancelled = false;

    async function loadIncidents() {
      setIncidentsLoading(true);
      setIncidentsError("");

      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/schooladmin/students/${studentId}/incidents`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "Failed to load incidents");
        }
        if (!cancelled) {
          const list = Array.isArray(data.incidents) ? data.incidents : [];
          setIncidents(list);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Student incidents load error:", err);
          setIncidentsError(err.message || "Failed to load incidents");
        }
      } finally {
        if (!cancelled) {
          setIncidentsLoading(false);
        }
      }
    }

    loadIncidents();

    return () => {
      cancelled = true;
    };
  }, [auth.isAuthenticated, auth.user, studentId]);

  // ---------- HEALTH PROFILE HANDLERS ----------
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
    if (!studentId || !auth.user) return;

    setHealthSaving(true);
    setHealthError("");

    try {
      const token = auth.user.id_token;
      const res = await fetch(
        `${API_BASE}/schooladmin/students/${studentId}/health-profile`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(healthForm),
        }
      );

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "Failed to save health profile");
      }

      const updated = data.health_profile || data;
      setHealthProfile(updated);
      setHealthEditing(false);
    } catch (err) {
      console.error("Save health profile error:", err);
      setHealthError(err.message || "Failed to save health profile");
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
    if (!studentId || !auth.user) return;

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

    const token = auth.user.id_token;
    const isEdit = !!editingIncident;
    const url = isEdit
      ? `${API_BASE}/schooladmin/students/${studentId}/incidents/${editingIncident.incident_id}`
      : `${API_BASE}/schooladmin/students/${studentId}/incidents`;
    const method = isEdit ? "PUT" : "POST";

    try {
      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(incidentForm),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to save incident");
      }

      const updated = data.incident || data;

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
            const da = a.incident_date
              ? new Date(a.incident_date).getTime()
              : 0;
            const db = b.incident_date
              ? new Date(b.incident_date).getTime()
              : 0;
            return db - da;
          });
      });

      setIncidentDialogOpen(false);
      setEditingIncident(null);
    } catch (err) {
      console.error("Save incident error:", err);
      setIncidentsError(err.message || "Failed to save incident");
    } finally {
      setIncidentSaving(false);
    }
  };

  const handleDeleteIncident = async (incident) => {
    if (!studentId || !auth.user) return;
    if (!window.confirm("Delete this incident?")) return;

    setIncidentsError("");

    try {
      const token = auth.user.id_token;
      const res = await fetch(
        `${API_BASE}/schooladmin/students/${studentId}/incidents/${incident.incident_id}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!res.ok && res.status !== 404) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete incident");
      }

      setIncidents((prev) =>
        prev.filter((it) => it.incident_id !== incident.incident_id)
      );
    } catch (err) {
      console.error("Delete incident error:", err);
      setIncidentsError(err.message || "Failed to delete incident");
    }
  };

  // ---------- REMOVE FROM CLASS / SECTION ----------
  const handleRemoveFromClass = async (enrollment) => {
    if (!studentId || !auth.user) return;
    if (!enrollment || !enrollment.section_id) return;

    const confirmed = window.confirm(
      `Remove this student from section ${enrollment.section_code || ""}?`
    );
    if (!confirmed) return;

    setClassError("");
    setClassSaving(true);

    try {
      const token = auth.user.id_token;
      const res = await fetch(
        `${API_BASE}/schooladmin/sections/${enrollment.section_id}/students/${studentId}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "Failed to remove student from class");
      }

      // Remove from local enrollments list
      setEnrollmentsState((prev) =>
        prev.filter((e) => e.enrollment_id !== enrollment.enrollment_id)
      );

      // Also remove related timetable blocks from local timetable
      setTimetableItems((prev) =>
        prev.filter((item) => item.section_id !== enrollment.section_id)
      );
    } catch (err) {
      console.error("Remove from class error:", err);
      setClassError(err.message || "Failed to remove student from class");
    } finally {
      setClassSaving(false);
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
          <Toolbar>
            <IconButton
              edge="start"
              color="inherit"
              onClick={handleBack}
              sx={{ mr: 2 }}
            >
              <ArrowBackIcon />
            </IconButton>

            <Stack
              direction="row"
              spacing={1.5}
              alignItems="center"
              sx={{ flexGrow: 1 }}
            >
              <Avatar
                sx={{
                  width: 36,
                  height: 36,
                  bgcolor: "common.white",
                  color: "primary.main",
                }}
              >
                <SchoolIcon />
              </Avatar>
              <Box>
                <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
                  SkoolHarbor
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.85 }}>
                  School: {school} • Student Profile
                </Typography>
              </Box>
            </Stack>

            <Stack direction="row" spacing={2} alignItems="center">
              <Box sx={{ textAlign: "right" }}>
                <Typography variant="body2">{fullNameCurrent}</Typography>
                <Typography variant="caption" sx={{ opacity: 0.8 }}>
                  School Admin
                </Typography>
              </Box>
              <Chip
                size="small"
                icon={<WorkspacePremiumIcon fontSize="small" />}
                label="School Admin"
                sx={{
                  bgcolor: "primary.light",
                  color: "primary.contrastText",
                }}
              />
              <Avatar
                src={avatarUrlCurrent || undefined}
                sx={{
                  width: 40,
                  height: 40,
                  ml: 1,
                  border: "2px solid rgba(255,255,255,0.85)",
                  boxShadow: 2,
                }}
              >
                {!avatarUrlCurrent && fullNameCurrent
                  ? fullNameCurrent.charAt(0)
                  : null}
              </Avatar>
            </Stack>

            <Button
              color="inherit"
              sx={{ ml: 2 }}
              onClick={() => navigate("/schooladmin/dashboard")}
            >
              Dashboard
            </Button>

            <Button color="inherit" onClick={handleLogout}>
              Logout
            </Button>
          </Toolbar>
        </AppBar>

        <Box
          sx={{
            flexGrow: 1,
            p: { xs: 3, md: 4 },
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
          <Toolbar>
            <IconButton
              edge="start"
              color="inherit"
              onClick={handleBack}
              sx={{ mr: 2 }}
            >
              <ArrowBackIcon />
            </IconButton>

            <Stack
              direction="row"
              spacing={1.5}
              alignItems="center"
              sx={{ flexGrow: 1 }}
            >
              <Avatar
                sx={{
                  width: 36,
                  height: 36,
                  bgcolor: "common.white",
                  color: "primary.main",
                }}
              >
                <SchoolIcon />
              </Avatar>
              <Box>
                <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
                  SkoolHarbor
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.85 }}>
                  School: {school} • Student Profile
                </Typography>
              </Box>
            </Stack>

            <Stack direction="row" spacing={2} alignItems="center">
              <Box sx={{ textAlign: "right" }}>
                <Typography variant="body2">{fullNameCurrent}</Typography>
                <Typography variant="caption" sx={{ opacity: 0.8 }}>
                  School Admin
                </Typography>
              </Box>
              <Chip
                size="small"
                icon={<WorkspacePremiumIcon fontSize="small" />}
                label="School Admin"
                sx={{
                  bgcolor: "primary.light",
                  color: "primary.contrastText",
                }}
              />
              <Avatar
                src={avatarUrlCurrent || undefined}
                sx={{
                  width: 40,
                  height: 40,
                  ml: 1,
                  border: "2px solid rgba(255,255,255,0.85)",
                  boxShadow: 2,
                }}
              >
                {!avatarUrlCurrent && fullNameCurrent
                  ? fullNameCurrent.charAt(0)
                  : null}
              </Avatar>
            </Stack>

            <Button
              color="inherit"
              sx={{ ml: 2 }}
              onClick={() => navigate("/schooladmin/dashboard")}
            >
              Dashboard
            </Button>

            <Button color="inherit" onClick={handleLogout}>
              Logout
            </Button>
          </Toolbar>
        </AppBar>

        <Box sx={{ flexGrow: 1, p: { xs: 3, md: 4 } }}>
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

  const guardians = rawGuardians;
  const enrollments = enrollmentsState.length ? enrollmentsState : rawEnrollments;
  const attendance = rawAttendance;
  const grades = rawGrades;

  const studentName = student?.full_name || "Student";
  const studentAvatar = student?.avatar_url || null;
  const studentEmail = student?.email || "";
  const studentNo = student?.student_no || "-";
  const studentYear = student?.year_level || "-";
  const studentActive = !!student?.active;

  // Attendance summary — prefer data from user profile route if available
  const attendanceSource =
    Array.isArray(attendanceFromUserProfile) &&
    attendanceFromUserProfile.length > 0
      ? attendanceFromUserProfile
      : attendance;

  const { attendanceSummary, totalAttendance } =
    buildAttendanceSummary(attendanceSource);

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
        <Toolbar>
          <IconButton
            edge="start"
            color="inherit"
            onClick={handleBack}
            sx={{ mr: 2 }}
          >
            <ArrowBackIcon />
          </IconButton>

          <Stack
            direction="row"
            spacing={1.5}
            alignItems="center"
            sx={{ flexGrow: 1 }}
          >
            <Avatar
              sx={{
                width: 36,
                height: 36,
                bgcolor: "common.white",
                color: "primary.main",
              }}
            >
              <SchoolIcon />
            </Avatar>
            <Box>
              <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
                SkoolHarbor
              </Typography>
              <Typography variant="caption" sx={{ opacity: 0.85 }}>
                School: {school} • Student Profile
              </Typography>
            </Box>
          </Stack>

          <Stack direction="row" spacing={2} alignItems="center">
            <Box sx={{ textAlign: "right" }}>
              <Typography variant="body2">{fullNameCurrent}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.8 }}>
                School Admin
              </Typography>
            </Box>
            <Chip
              size="small"
              icon={<WorkspacePremiumIcon fontSize="small" />}
              label="School Admin"
              sx={{
                bgcolor: "primary.light",
                color: "primary.contrastText",
              }}
            />
            <Avatar
              src={avatarUrlCurrent || undefined}
              sx={{
                width: 40,
                height: 40,
                ml: 1,
                border: "2px solid rgba(255,255,255,0.85)",
                boxShadow: 2,
              }}
            >
              {!avatarUrlCurrent && fullNameCurrent
                ? fullNameCurrent.charAt(0)
                : null}
            </Avatar>
          </Stack>

          <Button
            color="inherit"
            sx={{ ml: 2 }}
            onClick={() => navigate("/schooladmin/dashboard")}
          >
            Dashboard
          </Button>

          <Button color="inherit" onClick={handleLogout}>
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      <Box sx={{ flexGrow: 1, p: { xs: 3, md: 4 } }}>
        {/* HEADER CARD */}
        <Paper
          elevation={3}
          sx={{
            mb: 3,
            p: { xs: 2.5, md: 3 },
            borderRadius: 3,
          }}
        >
          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={3}
            alignItems={{ xs: "flex-start", md: "center" }}
            justifyContent="space-between"
          >
            <Stack direction="row" spacing={2} alignItems="center">
              <Avatar
                src={studentAvatar || undefined}
                sx={{ width: 64, height: 64 }}
              >
                {!studentAvatar && studentName ? studentName.charAt(0) : null}
              </Avatar>
              <Box>
                <Typography variant="h5" fontWeight="bold">
                  {studentName}
                </Typography>
                <Typography variant="body2" sx={{ opacity: 0.8 }}>
                  {studentEmail}
                </Typography>
                <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                  <Chip
                    size="small"
                    label={`Student No: ${studentNo}`}
                    variant="outlined"
                  />
                  <Chip
                    size="small"
                    label={`Year: ${studentYear}`}
                    variant="outlined"
                  />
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
          <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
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
                    key={g.guardian_id}
                    direction="row"
                    spacing={1.5}
                    alignItems="center"
                  >
                    <Avatar
                      src={g.avatar_url || undefined}
                      sx={{ width: 32, height: 32 }}
                    >
                      {!g.avatar_url && g.full_name
                        ? g.full_name.charAt(0)
                        : null}
                    </Avatar>
                    <Box>
                      <Typography variant="body2">{g.full_name}</Typography>
                      <Typography
                        variant="caption"
                        sx={{ opacity: 0.7, display: "block" }}
                      >
                        {g.email}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{ opacity: 0.7, display: "block" }}
                      >
                        {g.phone || "-"} • {g.address || "-"}
                      </Typography>
                    </Box>
                  </Stack>
                ))}
              </Stack>
            )}
          </Paper>

          {/* SECTIONS / CLASSES WITH REMOVE ACTION */}
          <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{ mb: 1 }}
            >
              <ClassIcon fontSize="small" />
              <Typography variant="h6">Sections &amp; Classes</Typography>
            </Stack>
            <Divider sx={{ mb: 2 }} />

            {classError && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {classError}
              </Alert>
            )}

            {enrollments.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.7 }}>
                Student is not enrolled in any sections.
              </Typography>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Section</TableCell>
                      <TableCell>Class</TableCell>
                      <TableCell>Year</TableCell>
                      <TableCell>Subject</TableCell>
                      <TableCell>Teacher</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {enrollments.map((e) => (
                      <TableRow key={e.enrollment_id}>
                        <TableCell>{e.section_code}</TableCell>
                        <TableCell>{e.class_name}</TableCell>
                        <TableCell>{e.year_level || "-"}</TableCell>
                        <TableCell>{e.subject_name || "Homeroom"}</TableCell>
                        <TableCell>
                          {e.teacher_name
                            ? `${e.teacher_name} (${e.teacher_email})`
                            : "-"}
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            size="small"
                            color="error"
                            variant="outlined"
                            onClick={() => handleRemoveFromClass(e)}
                            disabled={classSaving}
                          >
                            Remove
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Paper>

          {/* TIMETABLE (COLLAPSIBLE, WEEK GRID) */}
          <Paper elevation={2} sx={{ p: 0, borderRadius: 3 }}>
            <Accordion
              disableGutters
              expanded={timetableOpen}
              onChange={(_, expanded) => setTimetableOpen(expanded)}
            >
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{
                  px: 2.5,
                  py: 1.5,
                  cursor: "pointer",
                  "& .MuiAccordionSummary-content": {
                    alignItems: "center",
                    justifyContent: "space-between",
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
              <AccordionDetails sx={{ p: 2.5 }}>
                {timetableLoading ? (
                  <Stack
                    direction="row"
                    spacing={1}
                    alignItems="center"
                    sx={{ mb: 1 }}
                  >
                    <CircularProgress size={20} />
                    <Typography variant="body2">
                      Loading timetable...
                    </Typography>
                  </Stack>
                ) : timetableError ? (
                  <Alert
                    severity="error"
                    sx={{ mb: 1 }}
                    onClose={() => setTimetableError("")}
                  >
                    {timetableError}
                  </Alert>
                ) : timetableItems.length === 0 ? (
                  <Typography variant="body2" sx={{ opacity: 0.7 }}>
                    No timetable blocks assigned for this student.
                  </Typography>
                ) : (
                  <TimetableGrid items={timetableItems} blockTimes={blockTimes} />
                )}
              </AccordionDetails>
            </Accordion>
          </Paper>

          {/* GRADES */}
          <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{ mb: 1 }}
            >
              <GradeIcon fontSize="small" />
              <Typography variant="h6">Grades &amp; Tasks</Typography>
            </Stack>
            <Divider sx={{ mb: 2 }} />
            {grades.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.7 }}>
                No grades recorded yet for this student.
              </Typography>
            ) : (
              <TableContainer>
                <Table size="small">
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
                    {grades.map((g) => (
                      <TableRow key={g.grade_id}>
                        <TableCell>{g.task_title}</TableCell>
                        <TableCell>{g.subject_name || "-"}</TableCell>
                        <TableCell>{g.section_code}</TableCell>
                        <TableCell>
                          {g.score_raw !== null && g.score_raw !== undefined
                            ? g.score_raw
                            : "-"}
                        </TableCell>
                        <TableCell>{g.score_scaled || "-"}</TableCell>
                        <TableCell>
                          {g.teacher_name
                            ? `${g.teacher_name} (${g.teacher_email})`
                            : "-"}
                        </TableCell>
                        <TableCell>{formatDateTime(g.graded_at)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Paper>

          {/* ATTENDANCE - PIE CHART + SUMMARY */}
          <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{ mb: 1 }}
            >
              <EventAvailableIcon fontSize="small" />
              <Typography variant="h6">Attendance</Typography>
            </Stack>
            <Divider sx={{ mb: 2 }} />

            {attendanceError && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {attendanceError}
              </Alert>
            )}

            {attendanceLoading ? (
              <Stack direction="row" spacing={1} alignItems="center">
                <CircularProgress size={20} />
                <Typography variant="body2">
                  Loading attendance...
                </Typography>
              </Stack>
            ) : totalAttendance === 0 || attendanceSummary.length === 0 ? (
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
                  gap: 3,
                }}
              >
                {/* Pie Chart */}
                <Box
                  sx={{
                    width: { xs: "100%", md: "45%" },
                    height: 260,
                  }}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={attendanceSummary}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={90}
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
                          `${
                            value ?? 0
                          } (${
                            totalAttendance
                              ? Math.round(
                                  (value / totalAttendance) * 100
                                )
                              : 0
                          }%)`,
                          name,
                        ]}
                      />
                      <Legend verticalAlign="bottom" height={24} />
                    </PieChart>
                  </ResponsiveContainer>
                </Box>

                {/* Summary / Legend with counts */}
                <Box
                  sx={{
                    width: { xs: "100%", md: "50%" },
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
                              <Stack
                                direction="row"
                                spacing={1}
                                alignItems="center"
                              >
                                <Box
                                  sx={{
                                    width: 10,
                                    height: 10,
                                    borderRadius: "50%",
                                    bgcolor:
                                      ATTENDANCE_COLORS[item.name] ||
                                      "grey.500",
                                  }}
                                />
                                <Typography variant="body2">
                                  {item.name}
                                </Typography>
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

          {/* HEALTH PROFILE (EDITABLE, COLLAPSIBLE) */}
          <Paper elevation={2} sx={{ p: 0, borderRadius: 3 }}>
            <Accordion defaultExpanded disableGutters>
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{ px: 2.5, py: 1.5 }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <LocalHospitalIcon fontSize="small" />
                  <Typography variant="h6">Health Profile</Typography>
                </Stack>
              </AccordionSummary>
              <Divider />
              <AccordionDetails sx={{ p: 2.5 }}>
                {healthError && (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    {healthError}
                  </Alert>
                )}

                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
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
                          handleHealthFieldChange(
                            "medical_conditions",
                            e.target.value
                          )
                        }
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                      />
                      <TextField
                        label="Medications"
                        value={healthForm.medications}
                        onChange={(e) =>
                          handleHealthFieldChange(
                            "medications",
                            e.target.value
                          )
                        }
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                      />
                      <TextField
                        label="Allergies"
                        value={healthForm.allergies}
                        onChange={(e) =>
                          handleHealthFieldChange("allergies", e.target.value)
                        }
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                      />
                      <TextField
                        label="Blood Group"
                        value={healthForm.blood_group}
                        onChange={(e) =>
                          handleHealthFieldChange(
                            "blood_group",
                            e.target.value
                          )
                        }
                        fullWidth
                        size="small"
                      />
                      <TextField
                        label="Genotype"
                        value={healthForm.genotype}
                        onChange={(e) =>
                          handleHealthFieldChange("genotype", e.target.value)
                        }
                        fullWidth
                        size="small"
                      />
                      <Box sx={{ gridColumn: { xs: "span 1", md: "span 2" } }}>
                        <TextField
                          label="Notes"
                          value={healthForm.notes}
                          onChange={(e) =>
                            handleHealthFieldChange("notes", e.target.value)
                          }
                          fullWidth
                          size="small"
                          multiline
                          minRows={3}
                        />
                      </Box>
                    </Box>
                    <Stack
                      direction="row"
                      spacing={2}
                      justifyContent="flex-end"
                      sx={{ mt: 2 }}
                    >
                      <Button
                        onClick={handleCancelHealthEdit}
                        disabled={healthSaving}
                      >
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
                      <Typography variant="body2">
                        {healthProfile.allergies || "-"}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Blood Group
                      </Typography>
                      <Typography variant="body2">
                        {healthProfile.blood_group || "-"}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Genotype
                      </Typography>
                      <Typography variant="body2">
                        {healthProfile.genotype || "-"}
                      </Typography>
                    </Box>
                    <Box sx={{ gridColumn: { xs: "span 1", md: "span 2" } }}>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Notes
                      </Typography>
                      <Typography variant="body2">
                        {healthProfile.notes || "-"}
                      </Typography>
                    </Box>
                  </Box>
                )}
              </AccordionDetails>
            </Accordion>
          </Paper>

          {/* INCIDENT REPORTS (EDITABLE, COLLAPSIBLE) */}
          <Paper elevation={2} sx={{ p: 0, borderRadius: 3 }}>
            <Accordion defaultExpanded disableGutters>
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{ px: 2.5, py: 1.5 }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <LocalHospitalIcon fontSize="small" />
                  <Typography variant="h6">Incident Reports</Typography>
                </Stack>
              </AccordionSummary>
              <Divider />
              <AccordionDetails sx={{ p: 2.5 }}>
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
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
                  >
                    Add Incident
                  </Button>
                </Stack>

                {incidentsError && (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    {incidentsError}
                  </Alert>
                )}

                {incidentsLoading ? (
                  <Box sx={{ textAlign: "center", py: 2 }}>
                    <CircularProgress size={24} />
                  </Box>
                ) : incidents.length === 0 ? (
                  <Typography variant="body2" sx={{ opacity: 0.7 }}>
                    No incidents recorded for this student.
                  </Typography>
                ) : (
                  <TableContainer>
                    <Table size="small">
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
                            <TableCell>
                              {formatDateOnly(h.incident_date)}
                            </TableCell>
                            <TableCell>{h.title || "-"}</TableCell>
                            <TableCell>{h.incident_type || "-"}</TableCell>
                            <TableCell>{h.severity || "-"}</TableCell>
                            <TableCell>{h.description || "-"}</TableCell>
                            <TableCell>{h.actions_taken || "-"}</TableCell>
                            <TableCell>
                              {h.recorded_by_name
                                ? `${h.recorded_by_name}${
                                    h.recorded_by_email
                                      ? ` (${h.recorded_by_email})`
                                      : ""
                                  }`
                                : "-"}
                            </TableCell>
                            <TableCell>{formatDateTime(h.created_at)}</TableCell>
                            <TableCell align="right">
                              <IconButton
                                size="small"
                                onClick={() => handleEditIncidentClick(h)}
                              >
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
                )}

                {/* Incident dialog */}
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
                          handleIncidentFieldChange(
                            "incident_date",
                            e.target.value
                          )
                        }
                        fullWidth
                        size="small"
                      />
                      <TextField
                        label="Title"
                        value={incidentForm.title}
                        onChange={(e) =>
                          handleIncidentFieldChange("title", e.target.value)
                        }
                        fullWidth
                        size="small"
                      />
                      <TextField
                        label="Type"
                        value={incidentForm.incident_type}
                        onChange={(e) =>
                          handleIncidentFieldChange(
                            "incident_type",
                            e.target.value
                          )
                        }
                        fullWidth
                        size="small"
                      />

                      <FormControl fullWidth size="small">
                        <InputLabel id="incident-severity-label">
                          Severity
                        </InputLabel>
                        <Select
                          labelId="incident-severity-label"
                          label="Severity"
                          value={incidentForm.severity}
                          onChange={(e) =>
                            handleIncidentFieldChange(
                              "severity",
                              e.target.value
                            )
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
                        onChange={(e) =>
                          handleIncidentFieldChange(
                            "location",
                            e.target.value
                          )
                        }
                        fullWidth
                        size="small"
                      />
                      <TextField
                        label="Description"
                        value={incidentForm.description}
                        onChange={(e) =>
                          handleIncidentFieldChange(
                            "description",
                            e.target.value
                          )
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
                          handleIncidentFieldChange(
                            "actions_taken",
                            e.target.value
                          )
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
                          handleIncidentFieldChange(
                            "follow_up",
                            e.target.value
                          )
                        }
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                      />
                    </Stack>
                  </DialogContent>
                  <DialogActions>
                    <Button
                      onClick={handleCloseIncidentDialog}
                      disabled={incidentSaving}
                    >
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
        }}
      >
        <Typography variant="caption">
          © 2025 South Pacific Software Solutions Nigeria Limited. All rights
          reserved.
        </Typography>
      </Box>
    </Box>
  );
}
