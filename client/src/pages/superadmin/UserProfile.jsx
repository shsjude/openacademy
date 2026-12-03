import { clearDemoSession } from "../../utils/demo";
// src/pages/superadmin/UserProfile.jsx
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
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SchoolIcon from "@mui/icons-material/School";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import LocalHospitalIcon from "@mui/icons-material/LocalHospital";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

// ---- Recharts imports for Attendance Pie Charts ----
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

const API_BASE = process.env.REACT_APP_API_URL || "";

// Colors for attendance statuses
const ATTENDANCE_COLORS = {
  Present: "#4caf50", // green
  Absent: "#f44336", // red
  Excused: "#ff9800", // orange
  Late: "#2196f3", // blue
};

// Timetable constants (match SectionManagement)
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
  return useMemo(() => new URLSearchParams(search), [search]);
}

// Helper to build attendance summary for pie chart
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

// Helper to format date/time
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

// --------------------------------------------------------------------

export default function UserProfile() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { userId } = useParams();
  const query = useQuery();
  const tenantId = query.get("tenantId");

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Block times (read-only, shared with timetable components)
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
  const fullName = appUser?.full_name || "Super Admin";
  const school = appUser?.school || "SuperAdminTenant";
  const avatarUrl = appUser?.avatar_url || "";

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !tenantId || !userId) return;

    async function loadProfile() {
      setLoading(true);
      setError("");

      try {
        const token = auth.user.id_token;
        const url = `${API_BASE}/superadmin/users/${userId}/profile?tenant_id=${tenantId}`;

        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || "Failed to load profile");
        }

        setProfile(data);
      } catch (err) {
        console.error("UserProfile load error:", err);
        setError(err.message || "Failed to load profile");
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, [auth.isAuthenticated, auth.user, tenantId, userId]);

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
    navigate("/superadmin/users");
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
        <AppBar position="static" color="primary" elevation={3}>
          <Toolbar>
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
                  Tenant: {school} • User Profile
                </Typography>
              </Box>
            </Stack>

            <Stack direction="row" spacing={2} alignItems="center">
              <Box sx={{ textAlign: "right" }}>
                <Typography variant="body2">{fullName}</Typography>
                <Typography variant="caption" sx={{ opacity: 0.8 }}>
                  Super Admin
                </Typography>
              </Box>
              <Chip
                size="small"
                icon={<WorkspacePremiumIcon fontSize="small" />}
                label="Super Admin"
                sx={{
                  bgcolor: "primary.light",
                  color: "primary.contrastText",
                }}
              />
              <Avatar
                src={avatarUrl || undefined}
                sx={{
                  width: 40,
                  height: 40,
                  ml: 1,
                  border: "2px solid rgba(255,255,255,0.85)",
                  boxShadow: 2,
                }}
              >
                {!avatarUrl && fullName ? fullName.charAt(0) : null}
              </Avatar>
            </Stack>

            <Button
              color="inherit"
              sx={{ ml: 2 }}
              onClick={() => navigate("/superadmin/dashboard")}
            >
              Dashboard
            </Button>

            <Button color="inherit" onClick={handleLogout}>
              Logout
            </Button>
          </Toolbar>
        </AppBar>

        <Box sx={{ p: 4 }}>
          <Alert severity="error">{error || "Failed to load profile"}</Alert>
          <Button
            sx={{ mt: 2 }}
            startIcon={<ArrowBackIcon />}
            onClick={handleBack}
          >
            Back to Users
          </Button>
        </Box>
      </>
    );
  }

  const { user, role } = profile;
  const roleUpper = (role || user.role || "").toUpperCase();

  const isStudent = roleUpper === "STUDENT";
  const isGuardian = roleUpper === "GUARDIAN";
  const isTeacher = roleUpper === "TEACHER";

  const headerSubtitle =
    roleUpper === "STUDENT"
      ? "Student Profile"
      : roleUpper === "GUARDIAN"
      ? "Guardian Profile"
      : roleUpper === "TEACHER"
      ? "Teacher Profile"
      : "User Profile";

  return (
    <>
      <AppBar position="static" color="primary" elevation={3}>
        <Toolbar>
          <IconButton
            edge="start"
            color="inherit"
            onClick={handleBack}
            sx={{ mr: 1 }}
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
                Tenant: {school} • {headerSubtitle}
              </Typography>
            </Box>
          </Stack>

          <Stack direction="row" spacing={2} alignItems="center">
            <Box sx={{ textAlign: "right" }}>
              <Typography variant="body2">{fullName}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.8 }}>
                Super Admin
              </Typography>
            </Box>
            <Chip
              size="small"
              icon={<WorkspacePremiumIcon fontSize="small" />}
              label="Super Admin"
              sx={{
                bgcolor: "primary.light",
                color: "primary.contrastText",
              }}
            />
            <Avatar
              src={avatarUrl || undefined}
              sx={{
                width: 40,
                height: 40,
                ml: 1,
                border: "2px solid rgba(255,255,255,0.85)",
                boxShadow: 2,
              }}
            >
              {!avatarUrl && fullName ? fullName.charAt(0) : null}
            </Avatar>
          </Stack>

          <Button
            color="inherit"
            sx={{ ml: 2 }}
            onClick={() => navigate("/superadmin/dashboard")}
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
          p: { xs: 3, md: 4 },
          minHeight: "calc(100vh - 64px - 56px)",
          backgroundColor: (theme) => theme.palette.grey[50],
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
                src={user.avatar_url || undefined}
                sx={{ width: 72, height: 72 }}
              >
                {!user.avatar_url && user.full_name
                  ? user.full_name.charAt(0)
                  : null}
              </Avatar>
              <Box>
                <Typography variant="h5" sx={{ mb: 0.5 }}>
                  {user.full_name || user.email}
                </Typography>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Chip
                    size="small"
                    label={roleUpper}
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
                    label={user.is_active ? "Active" : "Inactive"}
                    color={user.is_active ? "success" : "default"}
                    variant="outlined"
                  />
                </Stack>
                <Typography variant="body2" sx={{ mt: 0.5, opacity: 0.8 }}>
                  {user.email}
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.7 }}>
                  Joined:{" "}
                  {user.created_at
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
            tenantId={tenantId}
            blockTimes={blockTimes}
          />
        )}
        {isGuardian && (
          <GuardianProfileSection profile={profile} navigate={navigate} />
        )}
        {isTeacher && (
          <TeacherProfileSection
            profile={profile}
            tenantId={tenantId}
            userId={userId}
            blockTimes={blockTimes}
          />
        )}
        {!isStudent && !isGuardian && !isTeacher && (
          <Paper
            elevation={2}
            sx={{
              p: 3,
              borderRadius: 3,
            }}
          >
            <Typography variant="h6" sx={{ mb: 1 }}>
              User Details
            </Typography>
            <Divider sx={{ mb: 2 }} />
            <Typography variant="body2">
              Full Name: {user.full_name || "-"}
            </Typography>
            <Typography variant="body2">Email: {user.email || "-"}</Typography>
            <Typography variant="body2">
              Role: {(user.role || "").toUpperCase()}
            </Typography>
          </Paper>
        )}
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

function StudentProfileSection({ profile, navigate, tenantId, blockTimes }) {
  const auth = useAuth();

  const {
    student,
    guardians,
    enrollments,
    attendance,
    grades,
    health_profile,
    healthProfile: healthProfileAlt,
    incident_reports,
    health_incidents,
  } = profile;

  const { attendanceSafe, attendanceSummary, totalAttendance } =
    buildAttendanceSummary(attendance);

  const healthProfile = health_profile || healthProfileAlt || null;
  const incidentsSource = incident_reports || health_incidents;
  const healthIncidentsSafe = Array.isArray(incidentsSource)
    ? incidentsSource
    : [];

  const [timetableItems, setTimetableItems] = useState([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState("");
  const [timetableOpen, setTimetableOpen] = useState(false);

  useEffect(() => {
    if (
      !auth.isAuthenticated ||
      !auth.user ||
      !tenantId ||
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
          `${API_BASE}/superadmin/students/${student.student_id}/timetable?tenant_id=${tenantId}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load timetable");
        }
        setTimetableItems(data.items || []);
      } catch (err) {
        console.error("Student timetable load error:", err);
        setTimetableError(err.message || "Failed to load timetable");
      } finally {
        setTimetableLoading(false);
      }
    }

    loadTimetable();
  }, [auth.isAuthenticated, auth.user, tenantId, student]);

  const goToUserProfile = (userId, tenantIdParam) => {
    navigate(`/superadmin/users/${userId}/profile?tenantId=${tenantIdParam}`);
  };

  return (
    <Stack spacing={3}>
      {/* Timetable (collapsible, ManageBac-style) */}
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
                onClick={() => goToUserProfile(g.user_id, student.tenant_id)}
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
        {enrollments.length === 0 ? (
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
               
              </TableRow>
            </TableHead>
            <TableBody>
              {enrollments.map((e) => (
                <TableRow key={e.enrollment_id}>
                  <TableCell>{e.section_code}</TableCell>
                  <TableCell>{e.class_name}</TableCell>
                  <TableCell>{e.year_level || "-"}</TableCell>
                  <TableCell>{e.subject_name || "-"}</TableCell>
                  <TableCell>{e.teacher_name || "-"}</TableCell>
                 
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>

      <Stack direction={{ xs: "column", md: "row" }} spacing={3}>
        {/* ATTENDANCE - PIE CHART */}
        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Attendance by day(s)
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
                    <Tooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </Box>

              <Box sx={{ width: { xs: "100%", md: "40%" } }}>
                <Typography variant="subtitle1" sx={{ mb: 1 }}>
                  Summary
                </Typography>
                <Typography variant="body2" sx={{ mb: 1, opacity: 0.8 }}>
                  Total number of day(s): <strong>{totalAttendance}</strong>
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
                          bgcolor:
                            ATTENDANCE_COLORS[item.name] || "grey.500",
                        }}
                      />
                      <Typography variant="body2">
                        {item.name}:{" "}
                        <strong>
                          {item.value} (
                          {totalAttendance
                            ? Math.round(
                                (item.value / totalAttendance) * 100
                              )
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

        {/* Recent Grades stays as table */}
        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Recent Grades
          </Typography>
          <Divider sx={{ mb: 2 }} />
          {grades.length === 0 ? (
            <Typography variant="body2" sx={{ opacity: 0.8 }}>
              No grades recorded.
            </Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Task</TableCell>
                  <TableCell>Subject</TableCell>
                  <TableCell>Section</TableCell>
                  <TableCell>Score</TableCell>
                  <TableCell>Graded At</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {grades.slice(0, 10).map((g) => (
                  <TableRow key={g.grade_id}>
                    <TableCell>{g.task_title}</TableCell>
                    <TableCell>{g.subject_name || "-"}</TableCell>
                    <TableCell>{g.section_code}</TableCell>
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

      {/* HEALTH PROFILE */}
      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
          <LocalHospitalIcon fontSize="small" />
          <Typography variant="h6">Health Profile</Typography>
        </Stack>
        <Divider sx={{ mb: 2 }} />

        {!healthProfile ? (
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
              <Typography variant="body2">
                {healthProfile.notes || "-"}
              </Typography>
            </Box>
          </Box>
        )}
      </Paper>

      {/* HEALTH INCIDENTS */}
      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
          <LocalHospitalIcon fontSize="small" />
          <Typography variant="h6">Incident Reports</Typography>
        </Stack>
        <Divider sx={{ mb: 2 }} />

        {healthIncidentsSafe.length === 0 ? (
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
              {healthIncidentsSafe.map((h) => (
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
                          h.recorded_by_email
                            ? ` (${h.recorded_by_email})`
                            : ""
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

/* ---------- GUARDIAN PROFILE SECTION ---------- */

function GuardianProfileSection({ profile, navigate }) {
  const {
    guardian,
    students,
    enrollments,
    attendance,
    grades,
    health_incidents,
    incident_reports,
  } = profile;

  const { attendanceSafe, attendanceSummary, totalAttendance } =
    buildAttendanceSummary(attendance);

  const incidentsSource = incident_reports || health_incidents;
  const healthIncidentsSafe = Array.isArray(incidentsSource)
    ? incidentsSource
    : [];

  const goToUserProfile = (userId, tenantId) => {
    navigate(`/superadmin/users/${userId}/profile?tenantId=${tenantId}`);
  };

  return (
    <Stack spacing={3}>
      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Guardian Information
        </Typography>
        <Divider sx={{ mb: 2 }} />
        <Typography variant="body2">Phone: {guardian.phone || "-"}</Typography>
        <Typography variant="body2">
          Address: {guardian.address || "-"}
        </Typography>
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
                  onClick={() => goToUserProfile(s.user_id, s.tenant_id)}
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

      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Classes & Teachers (All Children)
        </Typography>
        <Divider sx={{ mb: 2 }} />
        {enrollments.length === 0 ? (
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            No active class enrollments.
          </Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Student</TableCell>
                <TableCell>Class</TableCell>
                <TableCell>Year Level</TableCell>
                <TableCell>Subject</TableCell>
                <TableCell>Section</TableCell>
                <TableCell>Teacher</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {enrollments.map((e) => (
                <TableRow key={e.enrollment_id}>
                  <TableCell>{e.student_full_name}</TableCell>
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
        {/* ATTENDANCE - PIE CHART (All Children) */}
        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Attendance (All Children)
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
                    <Tooltip />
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
                          bgcolor:
                            ATTENDANCE_COLORS[item.name] || "grey.500",
                        }}
                      />
                      <Typography variant="body2">
                        {item.name}:{" "}
                        <strong>
                          {item.value} (
                          {totalAttendance
                            ? Math.round(
                                (item.value / totalAttendance) * 100
                              )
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

        {/* Recent Grades (All Children) stays as table */}
        <Paper elevation={2} sx={{ p: 2.5, flex: 1, borderRadius: 3 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Recent Grades (All Children)
          </Typography>
          <Divider sx={{ mb: 2 }} />
          {grades.length === 0 ? (
            <Typography variant="body2" sx={{ opacity: 0.8 }}>
              No grades recorded.
            </Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Student</TableCell>
                  <TableCell>Subject</TableCell>
                  <TableCell>Task</TableCell>
                  <TableCell>Score</TableCell>
                  <TableCell>Graded At</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {grades.slice(0, 10).map((g) => (
                  <TableRow key={g.grade_id}>
                    <TableCell>{g.student_full_name}</TableCell>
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

      {/* HEALTH INCIDENTS (ALL CHILDREN) */}
      <Paper elevation={2} sx={{ p: 2.5, borderRadius: 3 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
          <LocalHospitalIcon fontSize="small" />
          <Typography variant="h6">Health Incidents (All Children)</Typography>
        </Stack>
        <Divider sx={{ mb: 2 }} />

        {healthIncidentsSafe.length === 0 ? (
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            No health incidents recorded.
          </Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Student</TableCell>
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
              {healthIncidentsSafe.map((h) => (
                <TableRow
                  key={
                    h.incident_id ||
                    `${h.incident_date}-${h.incident_type}-${h.student_full_name}`
                  }
                >
                  <TableCell>{h.student_full_name || "-"}</TableCell>
                  <TableCell>{formatDateOnly(h.incident_date)}</TableCell>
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

function TeacherProfileSection({ profile, tenantId, userId, blockTimes }) {
  const auth = useAuth();
  const { sections, stats } = profile;

  const [timetableItems, setTimetableItems] = useState([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState("");
  const [timetableOpen, setTimetableOpen] = useState(true);

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user || !tenantId || !userId) return;

    async function loadTimetable() {
      setTimetableLoading(true);
      setTimetableError("");
      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/superadmin/teachers/${userId}/timetable?tenant_id=${tenantId}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load timetable");
        }
        setTimetableItems(data.items || []);
      } catch (err) {
        console.error("Teacher timetable load error:", err);
        setTimetableError(err.message || "Failed to load timetable");
      } finally {
        setTimetableLoading(false);
      }
    }

    loadTimetable();
  }, [auth.isAuthenticated, auth.user, tenantId, userId]);

  return (
    <Stack spacing={3}>
      {/* Timetable (collapsible, ManageBac-style) */}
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
