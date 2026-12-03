import { clearDemoSession } from "../../utils/demo";
// src/pages/schooladmin/UserProfile.jsx
import React, { useEffect, useState, useMemo, useRef } from "react";
import {
  useAuth } from "react-oidc-context";
import {
  useNavigate,
  useParams,
  useLocation,
  useSearchParams,
  } from "react-router-dom";
import {
  Toolbar,
  useMediaQuery,
  Box,
  Typography,
  Stack,
  Button,
  Chip,
  Avatar,
  Paper,
  CircularProgress,
  Alert,
  Divider,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  IconButton,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import LocalHospitalIcon from "@mui/icons-material/LocalHospital";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import DescriptionIcon from "@mui/icons-material/Description";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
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
import SchoolAdminSidebar from "../../components/SchoolAdminSidebar";
import SchoolAdminTopBar from "../../components/SchoolAdminTopBar";

const API_BASE = process.env.REACT_APP_API_URL || "";

// Backend reports router is mounted at: /schooladmin/reports
const REPORTS_BASE = `${API_BASE}/schooladmin/reports`;

const ATTENDANCE_COLORS = {
  Present: "#4caf50",
  Absent: "#f44336",
  Excused: "#ff9800",
  Late: "#2196f3",
};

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

function formatDateTime(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

function formatDateOnly(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString();
}

/* ---------- TIMETABLE GRID ---------- */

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
                      borderRight: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                      borderBottom: (theme) =>
                        `1px solid ${theme.palette.divider}`,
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

/* ---------- MAIN PAGE ---------- */

export default function SchoolAdminUserProfile() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { userId } = useParams();

  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const [mobileOpen, setMobileOpen] = useState(false);
  const fileInputRef = useRef(null);
  const uploadingAvatar = false;

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  const appUser = useMemo(() => {
    try {
      if (typeof window === "undefined") return null;
      const stored = localStorage.getItem("app_user");
      return stored ? JSON.parse(stored) : null;
    } catch (e) {
      return null;
    }
  }, []);

  const fullName = appUser?.full_name || "School Admin";
  const school = appUser?.school || appUser?.tenant_name || "My School";
  const avatarUrl = appUser?.avatar_url || "";

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !userId) return;

    async function loadProfile() {
      setLoading(true);
      setError("");

      try {
        const token = auth.user.id_token;
        const url = `${API_BASE}/schooladmin/users/${userId}/profile`;

        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          throw new Error(data.error || "Failed to load profile");
        }

        setProfile(data);
      } catch (err) {
        console.error("SchoolAdminUserProfile load error:", err);
        setError(err.message || "Failed to load profile");
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, [auth.isAuthenticated, auth.user, userId]);

  const handleLogout = async () => {
    const clientId = process.env.REACT_APP_COGNITO_CLIENT_ID;
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain =
      `https://${process.env.REACT_APP_COGNITO_DOMAIN}`;

    try {
      localStorage.removeItem("app_user");
      if (auth && typeof auth.removeUser === "function") {
        await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
      } else {
        const prefix = "oidc.user:";
        Object.keys(sessionStorage).forEach((key) => {
          if (key.startsWith(prefix)) sessionStorage.removeItem(key);
        });
        Object.keys(localStorage).forEach((key) => {
          if (key.startsWith(prefix)) localStorage.removeItem(key);
        });
      }
    } catch (e) {
      console.warn("Error during logout", e);
    } finally {
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  const handleBack = () => {
    // Keep list state (role/page/search/year) if coming from UserManagement
    const from = searchParams.get("from") || "";
    if (from) {
      navigate(from);
      return;
    }

    const role = searchParams.get("role");
    const page = searchParams.get("page");
    const search = searchParams.get("search");
    const year = searchParams.get("year");

    const sp = new URLSearchParams();
    if (role) sp.set("role", role);
    if (page) sp.set("page", page);
    if (search) sp.set("search", search);
    if (year) sp.set("year", year);

    const qs = sp.toString();
    navigate(qs ? `/schooladmin/users?${qs}` : "/schooladmin/users");
  };

  const handleOpenMobileNav = () => setMobileOpen(true);
  const handleCloseMobileNav = () => setMobileOpen(false);
  const handleAvatarClick = () => {
    // Intentionally no-op here to avoid behavior changes.
  };
  const handleAvatarSelected = () => {
    // Intentionally no-op.
  };

  if (loading) {
    return (
      <Box
        sx={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: (theme) => theme.palette.grey[50],
        }}
      >
        <Stack spacing={2} alignItems="center">
          <CircularProgress />
          <Typography variant="body2" sx={{ opacity: 0.7 }}>
            Loading user profile...
          </Typography>
        </Stack>
      </Box>
    );
  }

  if (error || !profile) {
    return (
      <>
        <SchoolAdminTopBar
          isMdUp={isMdUp}
          onOpenMobileNav={handleOpenMobileNav}
          fullName={fullName}
          school={school}
          avatarUrl={avatarUrl}
          uploadingAvatar={uploadingAvatar}
          fileInputRef={fileInputRef}
          onAvatarSelected={handleAvatarSelected}
          onAvatarClick={handleAvatarClick}
          onLogout={handleLogout}
        />

        <Toolbar />

        <Box sx={{ p: 4 }}>
          <Alert severity="error">{error || "Failed to load profile"}</Alert>
          <Button
            sx={{ mt: 2 }}
            startIcon={<ArrowBackIcon />}
            onClick={handleBack}
          >
            Back to Users
          </Button>
          <Button sx={{ mt: 1.25 }} variant="outlined" onClick={() => navigate("/schooladmin/dashboard")}>
            Dashboard
          </Button>
        </Box>
      </>
    );
  }

  const { user, role } = profile;
  const roleUpper = (role || user?.role || "").toUpperCase();

  const isStudent = roleUpper === "STUDENT";
  const isGuardian = roleUpper === "GUARDIAN";
  const isTeacher = roleUpper === "TEACHER";


  return (
    <>
      <SchoolAdminTopBar
        isMdUp={isMdUp}
        onOpenMobileNav={handleOpenMobileNav}
        fullName={fullName}
        school={school}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarSelected={handleAvatarSelected}
        onAvatarClick={handleAvatarClick}
        onLogout={handleLogout}
      />

      <Toolbar />

      <Box
        sx={{
          display: "flex",
          minHeight: "calc(100vh - 64px)",
          backgroundColor: (theme) => theme.palette.grey[50],
        }}
      >
      <Box sx={{ position: "fixed", top: 64, left: 0, right: 0, zIndex: (t) => t.zIndex.drawer + 1, bgcolor: "background.paper", borderBottom: (t) => `1px solid ${t.palette.divider}` }}>
        <Box sx={{ px: { xs: 2, md: 3 }, py: 1.25, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap" }}>
          <Button startIcon={<ArrowBackIcon />} onClick={handleBack}>
            Back to Users
          </Button>
          <Button variant="outlined" onClick={() => navigate("/schooladmin/dashboard")}>
            Dashboard
          </Button>
        </Box>
      </Box>

      <Box sx={{ height: 56 }} />
        <SchoolAdminSidebar
          activeView="accounts"
          onViewChange={() => {}}
          mobileOpen={mobileOpen}
          onCloseMobile={handleCloseMobileNav}
        />

        <Box
          sx={{
            flexGrow: 1,
            p: { xs: 3, md: 4 },
          }}
        >
        {/* TOP CARD: core user info */}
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
                src={user?.avatar_url || undefined}
                sx={{ width: 72, height: 72 }}
              >
                {!user?.avatar_url && user?.full_name
                  ? user.full_name.charAt(0)
                  : null}
              </Avatar>
              <Box>
                <Typography variant="h5" sx={{ mb: 0.5 }}>
                  {user?.full_name || user?.email || "-"}
                </Typography>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Chip
                    size="small"
                    label={roleUpper || "-"}
                    color={
                      isStudent
                        ? "primary"
                        : isTeacher
                        ? "secondary"
                        : isGuardian
                        ? "success"
                        : "default"
                    }
                    variant="outlined"
                  />
                  <Chip
                    size="small"
                    label={user?.is_active ? "Active" : "Inactive"}
                    color={user?.is_active ? "success" : "default"}
                    variant="outlined"
                  />
                </Stack>
                <Typography variant="body2" sx={{ mt: 0.5, opacity: 0.8 }}>
                  {user?.email || "-"}
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.7 }}>
                  Joined:{" "}
                  {user?.created_at
                    ? new Date(user.created_at).toLocaleString()
                    : "-"}
                </Typography>
              </Box>
            </Stack>
          </Stack>
        </Paper>

        {/* ROLE-SPECIFIC SECTIONS */}
        {isStudent && (
          <StudentProfileSection
            profile={profile}
            navigate={navigate}
            blockTimes={blockTimes}
          />
        )}
        {isGuardian && (
          <GuardianProfileSection profile={profile} navigate={navigate} />
        )}
        {isTeacher && (
          <TeacherProfileSection
            profile={profile}
            userId={userId}
            blockTimes={blockTimes}
          />
        )}

        {!isStudent && !isGuardian && !isTeacher && (
          <Paper elevation={2} sx={{ p: 3, borderRadius: 3 }}>
            <Typography variant="h6" sx={{ mb: 1 }}>
              User Details
            </Typography>
            <Divider sx={{ mb: 2 }} />
            <Typography variant="body2">
              Full Name: {user?.full_name || "-"}
            </Typography>
            <Typography variant="body2">Email: {user?.email || "-"}</Typography>
            <Typography variant="body2">
              Role: {(user?.role || "").toUpperCase() || "-"}
            </Typography>
          </Paper>
        )}
        </Box>
      </Box>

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
    </>
  );
}

/* ---------- STUDENT PROFILE SECTION ---------- */

function StudentProfileSection({ profile, navigate, blockTimes }) {
  const auth = useAuth();
  const location = useLocation();

  const {
    student,
    guardians = [],
    enrollments = [],
    attendance = [],
    //grades = [],
    health_profile,
    healthProfile: healthProfileAlt,
    incident_reports = [],
    health_incidents = [],
  } = profile || {};

  const { attendanceSafe, attendanceSummary, totalAttendance } =
    buildAttendanceSummary(attendance);

  const rawHealthProfile = health_profile || healthProfileAlt || null;

  const incidentsSource = incident_reports || health_incidents;
  const healthIncidentsSafe = Array.isArray(incidentsSource)
    ? incidentsSource
    : [];

  // Health profile state (editable)
  const [healthProfile, setHealthProfile] = useState(rawHealthProfile);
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

  useEffect(() => {
    setHealthProfile(rawHealthProfile);
  }, [rawHealthProfile]);

  // ----- Enrollments / classes (for remove-from-class) -----
  const [enrollmentsState, setEnrollmentsState] = useState(enrollments || []);
  const [classError, setClassError] = useState("");
  const [classSaving, setClassSaving] = useState(false);

  useEffect(() => {
    setEnrollmentsState(enrollments || []);
  }, [enrollments]);

  // Incident reports state (editable)
  const [incidents, setIncidents] = useState(healthIncidentsSafe);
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

  const [timetableItems, setTimetableItems] = useState([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState("");
  const [timetableOpen, setTimetableOpen] = useState(false);

  // Academic reports (term & mid-term PDFs)
  const [academicReports, setAcademicReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState("");
  const [openingReportId, setOpeningReportId] = useState(null);

  // Load timetable
  useEffect(() => {
    if (
      !auth.isAuthenticated ||
      !auth.user ||
      !student ||
      !student.student_id
    )
      return;

    async function loadTimetable() {
      setTimetableLoading(true);
      setTimetableError("");
      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/schooladmin/students/${student.student_id}/timetable`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Failed to load timetable");
        setTimetableItems(data.items || []);
      } catch (err) {
        console.error("Student timetable load error:", err);
        setTimetableError(err.message || "Failed to load timetable");
      } finally {
        setTimetableLoading(false);
      }
    }

    loadTimetable();
  }, [auth.isAuthenticated, auth.user, student]);

  // Load academic reports (term & mid-term PDFs)
  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !student || !student.student_id) {
      return;
    }

    let cancelled = false;

    async function loadAcademicReports() {
      setReportsLoading(true);
      setReportsError("");

      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${REPORTS_BASE}/student/${student.student_id}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Failed to load reports");

        if (!cancelled) {
          const list = Array.isArray(data.reports) ? data.reports : [];
          setAcademicReports(list);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Academic reports load error:", err);
          setReportsError(err.message || "Failed to load reports");
          setAcademicReports([]);
        }
      } finally {
        if (!cancelled) setReportsLoading(false);
      }
    }

    loadAcademicReports();

    return () => {
      cancelled = true;
    };
  }, [auth.isAuthenticated, auth.user, student]);

  // Load incidents list from backend endpoint
  useEffect(() => {
    if (
      !auth.isAuthenticated ||
      !auth.user ||
      !student ||
      !student.student_id
    ) {
      return;
    }

    let cancelled = false;

    async function loadIncidents() {
      setIncidentsLoading(true);
      setIncidentsError("");
      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/schooladmin/students/${student.student_id}/incidents`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Failed to load incidents");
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
        if (!cancelled) setIncidentsLoading(false);
      }
    }

    loadIncidents();

    return () => {
      cancelled = true;
    };
  }, [auth.isAuthenticated, auth.user, student]);

  const goToUserProfile = (id) => {
    const from = `${location.pathname}${location.search}`;
    navigate(`/schooladmin/users/${id}/profile?from=${encodeURIComponent(from)}`);
  };

  const termKeyToLabel = (termKey) => {
    const raw = String(termKey || "").toUpperCase();
    const m = raw.match(/^TERM_(\d+)_(MIDTERM|TERM)$/);
    if (!m) return raw || "-";
    const termNo = m[1];
    const type = m[2] === "MIDTERM" ? "Mid-Term" : "Term";
    return `Term ${termNo} • ${type}`;
  };

  const handleOpenReportPdf = async (report) => {
    if (!auth.user || !report?.report_id) return;
    try {
      setOpeningReportId(report.report_id);
      const token = auth.user.id_token;

      const res = await fetch(`${REPORTS_BASE}/${report.report_id}/signed-url`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to open report");
      if (data?.url) {
        window.open(data.url, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      console.error("Open report PDF error:", err);
      setReportsError(err?.message || "Failed to open report");
    } finally {
      setOpeningReportId(null);
    }
  };

  // ------- Health profile handlers -------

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
    if (!student || !student.student_id || !auth.user) return;

    setHealthSaving(true);
    setHealthError("");

    try {
      const token = auth.user.id_token;
      const res = await fetch(
        `${API_BASE}/schooladmin/students/${student.student_id}/health-profile`,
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
      if (!res.ok) throw new Error(data.error || "Failed to save health profile");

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

  // ------- Incident handlers -------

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
    if (!student || !student.student_id || !auth.user) return;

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
      ? `${API_BASE}/schooladmin/students/${student.student_id}/incidents/${editingIncident.incident_id}`
      : `${API_BASE}/schooladmin/students/${student.student_id}/incidents`;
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
      if (!res.ok) throw new Error(data.error || "Failed to save incident");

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
            const da = a.incident_date ? new Date(a.incident_date).getTime() : 0;
            const db = b.incident_date ? new Date(b.incident_date).getTime() : 0;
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
    if (!student || !student.student_id || !auth.user) return;
    if (!window.confirm("Delete this incident?")) return;

    setIncidentsError("");

    try {
      const token = auth.user.id_token;
      const res = await fetch(
        `${API_BASE}/schooladmin/students/${student.student_id}/incidents/${incident.incident_id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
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

  // ------- Remove student from class / section -------

  const handleRemoveFromClass = async (enrollment) => {
    if (!student || !student.student_id || !auth.user) return;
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
        `${API_BASE}/schooladmin/sections/${enrollment.section_id}/students/${student.student_id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(data.error || "Failed to remove student from class");

      setEnrollmentsState((prev) =>
        prev.filter((e) => e.enrollment_id !== enrollment.enrollment_id)
      );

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

  if (!student) {
    return (
      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Student Information
        </Typography>
        <Divider sx={{ mb: 2 }} />
        <Typography variant="body2" sx={{ opacity: 0.8 }}>
          This user is marked as a student but does not yet have a student
          record.
        </Typography>
      </Paper>
    );
  }

  return (
    <Stack spacing={3}>
      {/* Timetable */}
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
            {timetableError && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {timetableError}
              </Alert>
            )}

            {timetableLoading ? (
              <Box sx={{ textAlign: "center", py: 2 }}>
                <CircularProgress size={24} />
              </Box>
            ) : timetableItems.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.8 }}>
                No timetable blocks assigned for this student.
              </Typography>
            ) : (
              <TimetableGrid items={timetableItems} blockTimes={blockTimes} />
            )}
          </AccordionDetails>
        </Accordion>
      </Paper>

      <Stack direction={{ xs: "column", md: "row" }} spacing={3}>
        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Student Information
          </Typography>
          <Divider sx={{ mb: 2 }} />
          <Typography variant="body2">
            Student No: {student.student_no || "-"}
          </Typography>
          <Typography variant="body2">
            Year Level: {student.year_level || "-"}
          </Typography>
          <Typography variant="body2">
            Status: {student.active ? "Active" : "Inactive"}
          </Typography>
        </Paper>

        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Guardians
          </Typography>
          <Divider sx={{ mb: 2 }} />
          {guardians.length === 0 ? (
            <Typography variant="body2" sx={{ opacity: 0.8 }}>
              No guardians linked.
            </Typography>
          ) : (
            guardians.map((g) => (
              <Box
                key={g.guardian_id}
                sx={{
                  mb: 1.5,
                  p: 1,
                  borderRadius: 2,
                  bgcolor: "grey.50",
                  cursor: "pointer",
                }}
                onClick={() => goToUserProfile(g.user_id)}
              >
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                  {g.full_name}
                </Typography>
                <Typography variant="caption">{g.email}</Typography>
                <Typography
                  variant="caption"
                  sx={{ display: "block", opacity: 0.8 }}
                >
                  Phone: {g.phone || "-"}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{ display: "block", opacity: 0.8 }}
                >
                  Address: {g.address || "-"}
                </Typography>
              </Box>
            ))
          )}
        </Paper>
      </Stack>

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Classes & Sections
        </Typography>
        <Divider sx={{ mb: 2 }} />

        {classError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {classError}
          </Alert>
        )}

        {enrollmentsState.length === 0 ? (
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            No sections enrolled.
          </Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Section</TableCell>
                <TableCell>Class</TableCell>
                <TableCell>Year Level</TableCell>
                <TableCell>Subject</TableCell>
                <TableCell>Teacher</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {enrollmentsState.map((e) => (
                <TableRow key={e.enrollment_id}>
                  <TableCell>{e.section_code}</TableCell>
                  <TableCell>{e.class_name}</TableCell>
                  <TableCell>{e.year_level || "-"}</TableCell>
                  <TableCell>{e.subject_name || "-"}</TableCell>
                  <TableCell>{e.teacher_name || "-"}</TableCell>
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
        )}
      </Paper>

      <Stack direction={{ xs: "column", md: "row" }} spacing={3}>
        {/* ATTENDANCE */}
        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Attendance
          </Typography>
          <Divider sx={{ mb: 2 }} />
          {attendanceSafe.length === 0 ? (
            <Typography variant="body2" sx={{ opacity: 0.8 }}>
              No attendance records.
            </Typography>
          ) : (
            <Box
              sx={{
                display: "flex",
                flexDirection: { xs: "column", md: "row" },
                alignItems: "center",
                justifyContent: "space-between",
                gap: 3,
              }}
            >
              <Box sx={{ width: { xs: "100%", md: "60%" }, height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={attendanceSummary}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      label
                    >
                      {attendanceSummary.map((entry) => (
                        <Cell
                          key={`cell-${entry.name}`}
                          fill={ATTENDANCE_COLORS[entry.name] || "#8884d8"}
                        />
                      ))}
                    </Pie>
                    <RechartsTooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </Box>

              <Box sx={{ width: { xs: "100%", md: "40%" } }}>
                <Typography variant="subtitle1" sx={{ mb: 1 }}>
                  Summary
                </Typography>
                <Typography variant="body2" sx={{ mb: 1, opacity: 0.8 }}>
                  Total records: <strong>{totalAttendance}</strong>
                </Typography>
                <Stack spacing={1}>
                  {attendanceSummary.map((item) => (
                    <Stack
                      key={item.name}
                      direction="row"
                      spacing={1.5}
                      alignItems="center"
                    >
                      <Box
                        sx={{
                          width: 12,
                          height: 12,
                          borderRadius: "50%",
                          bgcolor: ATTENDANCE_COLORS[item.name] || "grey.500",
                        }}
                      />
                      <Typography variant="body2">
                        {item.name}:{" "}
                        <strong>
                          {item.value} (
                          {totalAttendance
                            ? Math.round((item.value / totalAttendance) * 100)
                            : 0}
                          %)
                        </strong>
                      </Typography>
                    </Stack>
                  ))}
                </Stack>
              </Box>
            </Box>
          )}
        </Paper>

        {/* ACADEMIC REPORTS (PDFs) */}
        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
            <DescriptionIcon fontSize="small" />
            <Typography variant="h6">Academic Reports</Typography>
          </Stack>
          <Divider sx={{ mb: 2 }} />

          {reportsError && (
            <Alert severity="error" sx={{ mb: 2 }} onClose={() => setReportsError("")}> 
              {reportsError}
            </Alert>
          )}

          {reportsLoading ? (
            <Stack direction="row" spacing={1} alignItems="center">
              <CircularProgress size={20} />
              <Typography variant="body2">Loading reports...</Typography>
            </Stack>
          ) : academicReports.length === 0 ? (
            <Typography variant="body2" sx={{ opacity: 0.8 }}>
              No academic reports generated yet for this student.
            </Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Academic Year</TableCell>
                  <TableCell>Term</TableCell>
                  <TableCell>Generated</TableCell>
                  <TableCell align="right">PDF</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {academicReports.map((r) => (
                  <TableRow key={r.report_id}>
                    <TableCell>{r.academic_year || "-"}</TableCell>
                    <TableCell>{termKeyToLabel(r.term)}</TableCell>
                    <TableCell>{formatDateTime(r.generated_at)}</TableCell>
                    <TableCell align="right">
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<PictureAsPdfIcon />}
                        onClick={() => handleOpenReportPdf(r)}
                        disabled={openingReportId === r.report_id}
                      >
                        Open
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Paper>
      </Stack>

      {/* HEALTH PROFILE */}
      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          justifyContent="space-between"
          sx={{ mb: 1 }}
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <LocalHospitalIcon fontSize="small" />
            <Typography variant="h6">Health Profile</Typography>
          </Stack>
          <Button
            size="small"
            variant="contained"
            onClick={handleStartHealthEdit}
            disabled={healthSaving}
          >
            {healthProfile ? "Edit" : "Add"}
          </Button>
        </Stack>
        <Divider sx={{ mb: 2 }} />

        {healthError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {healthError}
          </Alert>
        )}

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
                onChange={(e) =>
                  handleHealthFieldChange("medications", e.target.value)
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
                  handleHealthFieldChange("blood_group", e.target.value)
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
                  onChange={(e) => handleHealthFieldChange("notes", e.target.value)}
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
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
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
              <Typography variant="body2">{healthProfile.notes || "-"}</Typography>
            </Box>
          </Box>
        )}
      </Paper>

      {/* INCIDENT REPORTS */}
      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          justifyContent="space-between"
          sx={{ mb: 1 }}
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <LocalHospitalIcon fontSize="small" />
            <Typography variant="h6">Incident Reports</Typography>
          </Stack>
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
        <Divider sx={{ mb: 2 }} />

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
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            No incidents recorded for this student.
          </Typography>
        ) : (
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
                  handleIncidentFieldChange("incident_date", e.target.value)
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
                onChange={(e) =>
                  handleIncidentFieldChange("location", e.target.value)
                }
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
          <DialogActions>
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
      </Paper>
    </Stack>
  );
}

/* ---------- GUARDIAN PROFILE SECTION ---------- */

function GuardianProfileSection({ profile, navigate }) {
  const auth = useAuth();
  const location = useLocation();

  const {
    guardian,
    students = [],
    enrollments = [],
    attendance = [],
    grades = [],
    health_incidents = [],
    incident_reports = [],
  } = profile || {};

  const [selectedStudentId, setSelectedStudentId] = useState(
    students[0]?.student_id || null
  );

  const [healthProfile, setHealthProfile] = useState(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState("");

  const hasMultipleStudents = students.length > 1;

  useEffect(() => {
    if (!selectedStudentId && students.length > 0) {
      setSelectedStudentId(students[0].student_id);
    }
  }, [students, selectedStudentId]);

  const selectedStudent =
    students.find((s) => s.student_id === selectedStudentId) || students[0];

  const filteredEnrollments =
    selectedStudent && students.length > 0
      ? enrollments.filter((e) => e.student_id === selectedStudent.student_id)
      : enrollments;

  const filteredAttendance =
    selectedStudent && students.length > 0
      ? attendance.filter((a) => a.student_id === selectedStudent.student_id)
      : attendance;

  const incidentsSource = incident_reports || health_incidents;
  const allIncidents = Array.isArray(incidentsSource) ? incidentsSource : [];

  const filteredIncidents =
    selectedStudent && students.length > 0
      ? allIncidents.filter((h) => h.student_id === selectedStudent.student_id)
      : allIncidents;

  const filteredGrades =
    selectedStudent && students.length > 0
      ? grades.filter((g) => g.student_id === selectedStudent.student_id)
      : grades;

  const { attendanceSafe, attendanceSummary, totalAttendance } = useMemo(
    () => buildAttendanceSummary(filteredAttendance),
    [filteredAttendance]
  );

  const goToUserProfile = (id) => {
    const from = `${location.pathname}${location.search}`;
    navigate(`/schooladmin/users/${id}/profile?from=${encodeURIComponent(from)}`);
  };

  useEffect(() => {
    if (!selectedStudentId || !auth.isAuthenticated || !auth.user) {
      setHealthProfile(null);
      setHealthError("");
      return;
    }

    let cancelled = false;

    async function loadHealthProfile() {
      setHealthLoading(true);
      setHealthError("");

      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/schooladmin/students/${selectedStudentId}/health-profile`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        const data = await res.json().catch(() => ({}));

        if (res.status === 404) {
          if (!cancelled) {
            setHealthProfile(null);
            setHealthError("");
          }
          return;
        }

        if (!res.ok) {
          throw new Error(data.error || "Failed to load health profile");
        }

        if (!cancelled) {
          setHealthProfile(data.health_profile || data);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Guardian health profile load error:", err);
          setHealthError(err.message || "Failed to load health profile");
        }
      } finally {
        if (!cancelled) setHealthLoading(false);
      }
    }

    loadHealthProfile();

    return () => {
      cancelled = true;
    };
  }, [selectedStudentId, auth.isAuthenticated, auth.user]);

  return (
    <Stack spacing={3}>
      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Guardian Information
        </Typography>
        <Divider sx={{ mb: 2 }} />
        {!guardian ? (
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            This user is marked as a guardian but does not yet have a guardian
            record.
          </Typography>
        ) : (
          <>
            <Typography variant="body2">Phone: {guardian.phone || "-"}</Typography>
            <Typography variant="body2">Address: {guardian.address || "-"}</Typography>
          </>
        )}
      </Paper>

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Children / Linked Students
        </Typography>
        <Divider sx={{ mb: 2 }} />
        {students.length === 0 ? (
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            No linked students.
          </Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Student</TableCell>
                <TableCell>Email</TableCell>
                <TableCell>Student No</TableCell>
                <TableCell>Year Level</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {students.map((s) => (
                <TableRow
                  key={s.student_id}
                  sx={{ cursor: "pointer" }}
                  hover
                  onClick={() => goToUserProfile(s.user_id)}
                >
                  <TableCell>{s.full_name}</TableCell>
                  <TableCell>{s.email}</TableCell>
                  <TableCell>{s.student_no || "-"}</TableCell>
                  <TableCell>{s.year_level || "-"}</TableCell>
                  <TableCell>{s.active ? "Active" : "Inactive"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>

      {students.length > 0 && (
        <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={2}
            alignItems={{ xs: "flex-start", md: "center" }}
            justifyContent="space-between"
          >
            <Box>
              <Typography variant="h6" sx={{ mb: 0.5 }}>
                Child Reports
              </Typography>
              <Typography variant="body2" sx={{ opacity: 0.8 }}>
                View attendance, grades, health and incidents for a specific
                child.
              </Typography>
            </Box>

            {hasMultipleStudents ? (
              <FormControl size="small" sx={{ minWidth: 220 }}>
                <InputLabel id="guardian-child-select-label">
                  Select Child
                </InputLabel>
                <Select
                  labelId="guardian-child-select-label"
                  value={selectedStudentId || ""}
                  label="Select Child"
                  onChange={(e) => setSelectedStudentId(e.target.value || null)}
                >
                  {students.map((s) => (
                    <MenuItem key={s.student_id} value={s.student_id}>
                      {s.full_name} {s.year_level ? ` • ${s.year_level}` : ""}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            ) : (
              <Typography variant="body2" sx={{ fontStyle: "italic" }}>
                Only one child linked: {students[0].full_name}
              </Typography>
            )}
          </Stack>
        </Paper>
      )}

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Classes & Teachers
          {selectedStudent ? ` – ${selectedStudent.full_name}` : ""}
        </Typography>
        <Divider sx={{ mb: 2 }} />
        {filteredEnrollments.length === 0 ? (
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            No active class enrollments for this child.
          </Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Class</TableCell>
                <TableCell>Year Level</TableCell>
                <TableCell>Subject</TableCell>
                <TableCell>Section</TableCell>
                <TableCell>Teacher</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredEnrollments.map((e) => (
                <TableRow key={e.enrollment_id}>
                  <TableCell>{e.class_name}</TableCell>
                  <TableCell>{e.year_level || "-"}</TableCell>
                  <TableCell>{e.subject_name || "-"}</TableCell>
                  <TableCell>{e.section_code}</TableCell>
                  <TableCell>{e.teacher_name || "-"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>

      <Stack direction={{ xs: "column", md: "row" }} spacing={3}>
        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Attendance
            {selectedStudent ? ` – ${selectedStudent.full_name}` : ""}
          </Typography>
          <Divider sx={{ mb: 2 }} />
          {attendanceSafe.length === 0 ? (
            <Typography variant="body2" sx={{ opacity: 0.8 }}>
              No attendance records for this child.
            </Typography>
          ) : (
            <Box
              sx={{
                display: "flex",
                flexDirection: { xs: "column", md: "row" },
                alignItems: "center",
                justifyContent: "space-between",
                gap: 3,
              }}
            >
              <Box sx={{ width: { xs: "100%", md: "60%" }, height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={attendanceSummary}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      label
                    >
                      {attendanceSummary.map((entry) => (
                        <Cell
                          key={`cell-${entry.name}`}
                          fill={ATTENDANCE_COLORS[entry.name] || "#8884d8"}
                        />
                      ))}
                    </Pie>
                    <RechartsTooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </Box>

              <Box sx={{ width: { xs: "100%", md: "40%" } }}>
                <Typography variant="subtitle1" sx={{ mb: 1 }}>
                  Summary
                </Typography>
                <Typography variant="body2" sx={{ mb: 1, opacity: 0.8 }}>
                  Total records: <strong>{totalAttendance}</strong>
                </Typography>
                <Stack spacing={1}>
                  {attendanceSummary.map((item) => (
                    <Stack
                      key={item.name}
                      direction="row"
                      spacing={1.5}
                      alignItems="center"
                    >
                      <Box
                        sx={{
                          width: 12,
                          height: 12,
                          borderRadius: "50%",
                          bgcolor: ATTENDANCE_COLORS[item.name] || "grey.500",
                        }}
                      />
                      <Typography variant="body2">
                        {item.name}:{" "}
                        <strong>
                          {item.value} (
                          {totalAttendance
                            ? Math.round((item.value / totalAttendance) * 100)
                            : 0}
                          %)
                        </strong>
                      </Typography>
                    </Stack>
                  ))}
                </Stack>
              </Box>
            </Box>
          )}
        </Paper>

        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Recent Grades
            {selectedStudent ? ` – ${selectedStudent.full_name}` : ""}
          </Typography>
          <Divider sx={{ mb: 2 }} />
          {filteredGrades.length === 0 ? (
            <Typography variant="body2" sx={{ opacity: 0.8 }}>
              No grades recorded for this child.
            </Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Subject</TableCell>
                  <TableCell>Task</TableCell>
                  <TableCell>Score</TableCell>
                  <TableCell>Graded At</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredGrades.slice(0, 10).map((g) => (
                  <TableRow key={g.grade_id}>
                    <TableCell>{g.subject_name || "-"}</TableCell>
                    <TableCell>{g.task_title}</TableCell>
                    <TableCell>
                      {g.score_raw != null ? g.score_raw : "-"}
                    </TableCell>
                    <TableCell>
                      {g.graded_at
                        ? new Date(g.graded_at).toLocaleString()
                        : "-"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Paper>
      </Stack>

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
          <LocalHospitalIcon fontSize="small" />
          <Typography variant="h6">
            Health Profile
            {selectedStudent ? ` – ${selectedStudent.full_name}` : ""}
          </Typography>
        </Stack>
        <Divider sx={{ mb: 2 }} />

        {healthError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {healthError}
          </Alert>
        )}

        {healthLoading ? (
          <Box sx={{ textAlign: "center", py: 2 }}>
            <CircularProgress size={24} />
          </Box>
        ) : !healthProfile ? (
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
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
      </Paper>

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
          <LocalHospitalIcon fontSize="small" />
          <Typography variant="h6">
            Incident Reports
            {selectedStudent ? ` – ${selectedStudent.full_name}` : ""}
          </Typography>
        </Stack>
        <Divider sx={{ mb: 2 }} />

        {filteredIncidents.length === 0 ? (
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            No incidents recorded for this student.
          </Typography>
        ) : (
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
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredIncidents.map((h) => (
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
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>
    </Stack>
  );
}

/* ---------- TEACHER PROFILE SECTION ---------- */

function TeacherProfileSection({ profile, userId, blockTimes }) {
  const auth = useAuth();
  const { sections = [], stats = {} } = profile || {};

  const [timetableItems, setTimetableItems] = useState([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState("");
  const [timetableOpen, setTimetableOpen] = useState(true);

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !userId) return;

    async function loadTimetable() {
      setTimetableLoading(true);
      setTimetableError("");
      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/schooladmin/teachers/${userId}/timetable`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Failed to load timetable");
        setTimetableItems(data.items || []);
      } catch (err) {
        console.error("Teacher timetable load error:", err);
        setTimetableError(err.message || "Failed to load timetable");
      } finally {
        setTimetableLoading(false);
      }
    }

    loadTimetable();
  }, [auth.isAuthenticated, auth.user, userId]);

  return (
    <Stack spacing={3}>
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
            {timetableError && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {timetableError}
              </Alert>
            )}

            {timetableLoading ? (
              <Box sx={{ textAlign: "center", py: 2 }}>
                <CircularProgress size={24} />
              </Box>
            ) : timetableItems.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.8 }}>
                No timetable blocks assigned for this teacher.
              </Typography>
            ) : (
              <TimetableGrid items={timetableItems} blockTimes={blockTimes} />
            )}
          </AccordionDetails>
        </Accordion>
      </Paper>

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Teaching Overview
        </Typography>
        <Divider sx={{ mb: 2 }} />
        <Typography variant="body2">
          Sections: {stats?.total_sections ?? sections.length}
        </Typography>
        <Typography variant="body2">
          Total Students (approx): {stats?.total_students ?? "-"}
        </Typography>
      </Paper>

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Classes & Sections
        </Typography>
        <Divider sx={{ mb: 2 }} />
        {sections.length === 0 ? (
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            No sections assigned.
          </Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Section Code</TableCell>
                <TableCell>Class</TableCell>
                <TableCell>Year Level</TableCell>
                <TableCell>Subject</TableCell>
                <TableCell>Students</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {sections.map((s) => (
                <TableRow key={s.section_id}>
                  <TableCell>{s.section_code}</TableCell>
                  <TableCell>{s.class_name}</TableCell>
                  <TableCell>{s.year_level || "-"}</TableCell>
                  <TableCell>{s.subject_name || "-"}</TableCell>
                  <TableCell>{s.student_count ?? 0}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>
    </Stack>
  );
}
