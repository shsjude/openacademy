import { clearDemoSession } from "../../utils/demo";
// client/src/pages/teacher/GuardianStudentProfile.jsx
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import GuardianTopBar from "../../components/GuardianTopBar";
import GuardianSidebar from "../../components/GuardianSidebar";

import {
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
import ClassIcon from "@mui/icons-material/Class";
//import GradeIcon from "@mui/icons-material/Grade";
import EventAvailableIcon from "@mui/icons-material/EventAvailable";
import LocalHospitalIcon from "@mui/icons-material/LocalHospital";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
//import LogoutIcon from "@mui/icons-material/Logout";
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

const API_BASE = process.env.REACT_APP_API_URL || "";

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
        width: "100%",
        tableLayout: "fixed",
        borderCollapse: "separate",
        borderSpacing: 0,
        border: (theme) => `1px solid ${theme.palette.divider}`,
        borderRadius: 2,
        overflow: "hidden",
        backgroundColor: "background.paper",
        "& th, & td": { p: 0.75 },
      }}
    >
      <TableHead>
        <TableRow>
          <TableCell
            sx={{
              width: 92,
              backgroundColor: "grey.50",
              borderRight: (theme) => `1px solid ${theme.palette.divider}`,
              borderBottom: (theme) => `1px solid ${theme.palette.divider}`,
            }}
          >
            <Typography variant="caption" sx={{ fontWeight: 700, fontSize: 11 }}>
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
                sx={{ fontWeight: 700, display: "block", fontSize: 11 }}
              >
                {day.label}
              </Typography>
            </TableCell>
          ))}
        </TableRow>
      </TableHead>

      <TableBody sx={{ "& td": { fontSize: 12, py: 1, verticalAlign: "top" } }}>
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
                <Typography variant="body2" sx={{ fontWeight: 700, fontSize: 12 }}>
                  P{block}
                </Typography>
                {timeLabel && (
                  <Typography
                    variant="caption"
                    sx={{ display: "block", opacity: 0.7, fontSize: 10 }}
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

export default function GuardianStudentProfile() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { studentId } = useParams();
  const query = useQuery();

  const theme = useTheme();
  const isSmDown = useMediaQuery(theme.breakpoints.down("sm"));
  //const isMdDown = useMediaQuery(theme.breakpoints.down("md"));
  const isLgDown = useMediaQuery(theme.breakpoints.down("lg"));

  // ✅ Global Guardian chrome (TopBar + Sidebar)
  const topOffset = isSmDown ? 56 : 64;
  const contentTopPad = topOffset + 12;
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const desktopLeftPad = sidebarWidth + 24; // sidebar width + (desktopInset 12 + desktopGap 12)

  const selectedStudentId = query.get("student_id") || studentId || "";
  // Prefer the query-string student_id for guardian flows (matches GuardianDashboard deep-links)
  const effectiveStudentId = selectedStudentId || studentId;


  // ---------- PAGE STATE ----------
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // sidebar dashboard data (needed so Classes popover works on profile pages too)
  const [dashChildren, setDashChildren] = useState([]);
  const [, setDashLoading] = useState(false);
  const [, setDashError] = useState("");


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
  const fullNameCurrent = appUser?.full_name || "Guardian";
  const school =
    appUser?.school || appUser?.tenant_name || appUser?.tenant_code || "My School";
  const avatarUrlCurrent = appUser?.avatar_url || "";

  const authHeaders = useMemo(() => {
    if (!auth.isAuthenticated || !auth.user?.id_token) return null;
    return { Authorization: `Bearer ${auth.user.id_token}` };
  }, [auth.isAuthenticated, auth.user]);

  // Load guardian dashboard (children/classes) so sidebar Classes list is available on profile pages
  useEffect(() => {
    async function loadDash() {
      if (!authHeaders) return;
      setDashLoading(true);
      setDashError("");
      try {
        const data = await apiJson(`/guardian/dashboard`, { headers: authHeaders });
        const kids = Array.isArray(data?.children) ? data.children : [];
        setDashChildren(kids);
      } catch (e) {
        setDashError(e?.message || "Failed to load dashboard");
        setDashChildren([]);
      } finally {
        setDashLoading(false);
      }
    }
    loadDash();
  }, [authHeaders]);

  const sidebarStudent = useMemo(() => {
    const kids = Array.isArray(dashChildren) ? dashChildren : [];
    return kids.find((k) => String(k?.student_id) === String(effectiveStudentId)) || null;
  }, [dashChildren, effectiveStudentId]);

  const sidebarClasses = useMemo(() => {
    const c = sidebarStudent?.classes;
    return Array.isArray(c) ? c : [];
  }, [sidebarStudent]);

  const sidebarSelectedSectionId = useMemo(() => {
    const sid = String(query.get("section_id") || "").trim();
    if (sid) return sid;
    return sidebarClasses.length ? String(sidebarClasses[0]?.section_id || "") : "";
  }, [query, sidebarClasses]);

  const handleSelectSidebarClass = useCallback(
    (sectionId) => {
      const sec = String(sectionId || "").trim();
      if (!sec || !effectiveStudentId) return;
      const qp = new URLSearchParams();
      qp.set("view", "myclass");
      qp.set("student_id", effectiveStudentId);
      qp.set("section_id", sec);
      navigate(`/guardian/dashboard?${qp.toString()}`);
    },
    [navigate, effectiveStudentId]
  );


  // -------- LOGOUT ----------
  // -------- LOGOUT ----------
const handleLogout = async () => {
  const clientId = process.env.REACT_APP_COGNITO_CLIENT_ID;
  const logoutUri = `${window.location.origin}/login`;
  const cognitoDomain = `https://${process.env.REACT_APP_COGNITO_DOMAIN}`;

  try {
    localStorage.removeItem("app_user");
    if (auth && typeof auth.removeUser === "function") {
      await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
    } else {
      // Safety: clear any cached oidc user keys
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
  } catch (e) {
    console.error("Logout error:", e);
  } finally {
    window.location.href = `${cognitoDomain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(
      logoutUri
    )}`;
  }
};


  const handleBack = () => {
    const qp = new URLSearchParams();
    qp.set("view", "classes");
    if (selectedStudentId) qp.set("student_id", selectedStudentId);
    navigate(`/guardian/dashboard?${qp.toString()}`);
  };

  // -------- LOAD PROFILE (GUARDIAN ENDPOINT) ----------
  useEffect(() => {
    async function loadProfile() {
      if (!authHeaders || !effectiveStudentId) return;

      setLoading(true);
      setError("");

      try {
        const data = await apiJson(
          `/guardian/students/${encodeURIComponent(effectiveStudentId)}/profile`,
          { headers: authHeaders }
        );
        setProfile(data || null);
} catch (err) {
        console.error("GuardianStudentProfile loadProfile error:", err);
        setError(err?.message || "Failed to load student profile");
        setProfile(null);
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, [authHeaders, effectiveStudentId]);

  // -------- LOAD TIMETABLE (GUARDIAN ENDPOINT) ----------
useEffect(() => {
  async function loadTimetable() {
    if (!authHeaders || !effectiveStudentId) return;

    setTimetableLoading(true);
    setTimetableError("");

    try {
      // Guardian timetable endpoint (same one used in GuardianDashboard)
      const data = await apiJson(
        `/guardian/timetable?student_id=${encodeURIComponent(effectiveStudentId)}`,
        { headers: authHeaders }
      );
      setTimetableItems(Array.isArray(data?.items) ? data.items : []);
    } catch (err) {
      console.error("GuardianStudentProfile loadTimetable error:", err);
      setTimetableError(err?.message || "Failed to load student timetable");
      setTimetableItems([]);
    } finally {
      setTimetableLoading(false);
    }
  }

  loadTimetable();
}, [authHeaders, effectiveStudentId]);


  // -------- LOAD SCHOOLADMIN REPORT PDFs (GUARDIAN ENDPOINT) ----------
  useEffect(() => {
    async function loadAdminReports() {
      if (!authHeaders || !effectiveStudentId) return;

      setAdminReportsLoading(true);
      setAdminReportsError("");

      try {
        // These are the schooladmin-generated reports stored in the bucket
        let data = null;
// Prefer student-scoped endpoint (clearer + aligns with backend docs)
try {
  data = await apiJson(
    `/guardian/students/${encodeURIComponent(effectiveStudentId)}/admin-reports`,
    { headers: authHeaders }
  );
} catch (e) {
  // Fallback to grades-scoped endpoint (older)
  data = await apiJson(
    `/guardian/grades/students/${encodeURIComponent(effectiveStudentId)}/admin-reports`,
    { headers: authHeaders }
  );
}
setAdminReports(Array.isArray(data?.reports) ? data.reports : []);
} catch (err) {
        console.error("GuardianStudentProfile loadAdminReports error:", err);
        setAdminReportsError(err?.message || "Failed to load reports");
        setAdminReports([]);
      } finally {
        setAdminReportsLoading(false);
      }
    }

    loadAdminReports();
  }, [authHeaders, effectiveStudentId]);

  // ---------- HEALTH PROFILE (EDIT STATE) ----------
  const [healthProfile, setHealthProfile] = useState(null);
  const [healthEditing, setHealthEditing] = useState(false);
  const [healthSaving] = useState(false);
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

  // -------- LOAD INCIDENTS (GUARDIAN ENDPOINT) ----------
  useEffect(() => {
    if (!authHeaders || !effectiveStudentId) return;

    let cancelled = false;

    async function loadIncidents() {
      setIncidentsLoading(true);
      setIncidentsError("");

      try {
        const data = await apiJson(
          `/guardian/students/${encodeURIComponent(effectiveStudentId)}/incidents`,
          { headers: authHeaders }
        );
        if (!cancelled) {
          setIncidents(Array.isArray(data?.incidents) ? data.incidents : []);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("GuardianStudentProfile loadIncidents error:", err);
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
  }, [authHeaders, effectiveStudentId]);
  // ---------- HEALTH HANDLERS ----------

  const handleCancelHealthEdit = () => {
    setHealthEditing(false);
    setHealthError("");
  };

  const handleHealthFieldChange = (field, value) => {
    setHealthForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveHealthProfile = async () => {
    // Guardians are read-only: no edits from this page.
    console.warn("GuardianStudentProfile is read-only for guardians. Editing is disabled.");
    return;
  };

  // ---------- INCIDENT HANDLERS ----------
  const handleIncidentFieldChange = (field, value) => {
    setIncidentForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleCloseIncidentDialog = () => {
    if (incidentSaving) return;
    setIncidentDialogOpen(false);
    setEditingIncident(null);
  };

  const handleSaveIncident = async () => {
    if (!authHeaders || !effectiveStudentId) return;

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
      ? `/guardian/students/${encodeURIComponent(
          studentId
        )}/incidents/${encodeURIComponent(editingIncident.incident_id)}`
      : `/guardian/students/${encodeURIComponent(effectiveStudentId)}/incidents`;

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
      console.error("GuardianStudentProfile saveIncident error:", err);
      setIncidentsError(err?.message || "Failed to save incident");
    } finally {
      setIncidentSaving(false);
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
      <Box sx={{ minHeight: "100vh", bgcolor: (t) => t.palette.grey[50] }}>
        <GuardianTopBar
          school={school}
          fullName={fullNameCurrent}
          roleLabel="Guardian"
          avatarUrl={avatarUrlCurrent}
          onLogout={handleLogout}
          onToggleSidebar={() => setSidebarMobileOpen(true)}
        />
        <GuardianSidebar
          activeView={"overview"}
          onViewChange={(view) => {
            const qp = new URLSearchParams();
            qp.set("view", String(view || "overview"));
            if (effectiveStudentId) qp.set("student_id", effectiveStudentId);
            const sid = String(query.get("section_id") || "").trim();
            if (sid) qp.set("section_id", sid);
            navigate(`/guardian/dashboard?${qp.toString()}`);
          }}
          classes={sidebarClasses}
          selectedSectionId={sidebarSelectedSectionId}
          onSelectSection={handleSelectSidebarClass}
          unreadMessages={0}
          schoolName={school}
          mobileOpen={sidebarMobileOpen}
          onCloseMobile={() => setSidebarMobileOpen(false)}
          topOffset={topOffset}
          onWidthChange={setSidebarWidth}
        />

        <Box
          component="main"
          sx={{
            pt: `${contentTopPad}px`,
            px: { xs: 2, md: 3 },
            ml: { md: `${desktopLeftPad}px` },
          }}
        >
          <Box
            sx={{
              minHeight: "70vh",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <CircularProgress />
          </Box>
        </Box>
      </Box>
    );
  }

  if (error || !profile) {
    return (
      <Box sx={{ minHeight: "100vh", bgcolor: (t) => t.palette.grey[50] }}>
        <GuardianTopBar
          school={school}
          fullName={fullNameCurrent}
          roleLabel="Guardian"
          avatarUrl={avatarUrlCurrent}
          onLogout={handleLogout}
          onToggleSidebar={() => setSidebarMobileOpen(true)}
        />
        <GuardianSidebar
          schoolName={school}
          mobileOpen={sidebarMobileOpen}
          onCloseMobile={() => setSidebarMobileOpen(false)}
          topOffset={topOffset}
          onWidthChange={setSidebarWidth}
        />

        <Box
          component="main"
          sx={{
            pt: `${contentTopPad}px`,
            px: { xs: 2, md: 3 },
            ml: { md: `${desktopLeftPad}px` },
          }}
        >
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
   // grades: rawGrades = [],
  } = profile;

  const guardians = Array.isArray(rawGuardians) ? rawGuardians : [];
  const enrollments = Array.isArray(rawEnrollments) ? rawEnrollments : [];
  const attendance = Array.isArray(rawAttendance) ? rawAttendance : [];
  //const grades = Array.isArray(rawGrades) ? rawGrades : [];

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

    if (!isSmDown && !isLgDown) {
      return (
        <TableContainer sx={{ width: "100%", overflowX: "hidden" }}>
          <Table size="small" sx={{ width: "100%", tableLayout: "fixed" }}>
            <TableHead>
              <TableRow sx={{ "& th": { fontWeight: 800, fontSize: 12, py: 1 } }}>
                <TableCell sx={{ width: "12%" }}>Section</TableCell>
                <TableCell sx={{ width: "28%" }}>Class</TableCell>
                <TableCell sx={{ width: "10%" }}>Year</TableCell>
                <TableCell sx={{ width: "20%" }}>Subject</TableCell>
                <TableCell sx={{ width: "30%" }}>Teacher</TableCell>
              </TableRow>
            </TableHead>
            <TableBody sx={{ "& td": { fontSize: 12, py: 1, verticalAlign: "top" } }}>
              {enrollments.map((e, idx) => (
                <TableRow key={e.enrollment_id || `${e.section_id}-${idx}`}>
                  <TableCell>{e.section_code || "-"}</TableCell>
                  <TableCell>{e.class_name || "-"}</TableCell>
                  <TableCell>{e.year_level || e.class_year_level || "-"}</TableCell>
                  <TableCell>{e.subject_name || "Homeroom"}</TableCell>
                  <TableCell sx={{ fontSize: 12, whiteSpace: "normal", wordBreak: "break-word" }}>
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
                  label="Guardian"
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

 /**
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
                <TableCell sx={{ width: "20%" }}>Subject</TableCell>
                <TableCell>Section</TableCell>
                <TableCell>Score</TableCell>
                <TableCell>Scaled</TableCell>
                <TableCell sx={{ width: "30%" }}>Teacher</TableCell>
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
  **/

  // -------- SCHOOLADMIN REPORTS (PDF links) ----------
  const handleOpenAdminReportPdf = async (report) => {
    if (!authHeaders || !report?.report_id) return;

    setAdminReportsError("");
    try {
      const data = await apiJson(
        `/guardian/grades/admin-reports/${encodeURIComponent(report.report_id)}/signed-url`,
        { headers: authHeaders }
      );
      const url = data?.url;
      if (!url) throw new Error("Missing signed URL");
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      console.error("GuardianStudentProfile openAdminReportPdf error:", err);
      const msg = (err?.message || "").toLowerCase();
      if (msg.includes("reports not configured")) {
        setAdminReportsError(
          "Report PDF is not linked on the server yet (missing S3 key column). Ask backend to map your student_academic_reports PDF key (e.g., pdf_s3_key / s3_key / file_key) or extract it from data->>key."
        );
      } else {
        setAdminReportsError(err?.message || "Failed to open report PDF");
      }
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
        <TableContainer sx={{ width: "100%", overflowX: "hidden" }}>
          <Table size="small" sx={{ width: "100%", tableLayout: "fixed" }}>
            <TableHead>
              <TableRow>
                <TableCell>Academic Year</TableCell>
                <TableCell sx={{ width: "10%" }}>Term</TableCell>
                <TableCell sx={{ width: "16%" }}>Type</TableCell>
                <TableCell sx={{ width: "16%" }}>Overall Grade</TableCell>
                <TableCell sx={{ width: "26%" }}>Generated</TableCell>
                <TableCell align="right" sx={{ width: "16%" }}>PDF</TableCell>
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

    if (!isSmDown && !isLgDown) {
      return (
        <TableContainer sx={{ width: "100%", overflowX: "hidden" }}>
          <Table size="small" sx={{ width: "100%", tableLayout: "fixed" }}>
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell sx={{ width: "14%" }}>Title</TableCell>
                <TableCell sx={{ width: "10%" }}>Type</TableCell>
                <TableCell sx={{ width: "8%" }}>Severity</TableCell>
                <TableCell sx={{ width: "20%" }}>Description</TableCell>
                <TableCell sx={{ width: "18%" }}>Actions Taken</TableCell>
                <TableCell sx={{ width: "13%" }}>Reported By</TableCell>
                <TableCell sx={{ width: "8%" }}>Recorded At</TableCell>
</TableRow>
            </TableHead>
            <TableBody>
              {incidents.map((h) => (
                <TableRow key={h.incident_id}>
                  <TableCell sx={{ fontSize: 12 }}>{formatDateOnly(h.incident_date)}</TableCell>
                  <TableCell>{h.title || "-"}</TableCell>
                  <TableCell>{h.incident_type || "-"}</TableCell>
                  <TableCell>{h.severity || "-"}</TableCell>
                  <TableCell sx={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis" }}><Box sx={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{h.description || "-"}</Box></TableCell>
                  <TableCell sx={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis" }}><Box sx={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{h.actions_taken || "-"}</Box></TableCell>
                  <TableCell sx={{ fontSize: 12, overflow: "hidden" }}>
                    <Box sx={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                    {(() => {
                    const reportedName =
                      h.recorded_by_name ||
                      h.reported_by_name ||
                      h.reported_by ||
                      h.created_by_name ||
                      h.reporter_name ||
                      "";
                    const reportedEmail =
                      h.recorded_by_email ||
                      h.reported_by_email ||
                      h.created_by_email ||
                      h.reporter_email ||
                      "";
                    if (!reportedName && !reportedEmail) return "-";
                    return reportedEmail ? `${reportedName || "Staff"} (${reportedEmail})` : reportedName;
                  })()}
                    </Box>
                  </TableCell>
                  <TableCell sx={{ fontSize: 12 }}>{formatDateTime(h.created_at)}</TableCell>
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
                {(() => {
                    const reportedName =
                      h.recorded_by_name ||
                      h.reported_by_name ||
                      h.reported_by ||
                      h.created_by_name ||
                      h.reporter_name ||
                      "";
                    const reportedEmail =
                      h.recorded_by_email ||
                      h.reported_by_email ||
                      h.created_by_email ||
                      h.reporter_email ||
                      "";
                    if (!reportedName && !reportedEmail) return "-";
                    return reportedEmail ? `${reportedName || "Staff"} (${reportedEmail})` : reportedName;
                  })()}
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
    <Box sx={{ minHeight: "100vh", bgcolor: (t) => t.palette.grey[50] }}>
      <GuardianTopBar
        school={school}
        fullName={fullNameCurrent}
        roleLabel="Guardian"
        avatarUrl={avatarUrlCurrent}
        onLogout={handleLogout}
        onToggleSidebar={() => setSidebarMobileOpen(true)}
      />
      <GuardianSidebar
        schoolName={school}
        mobileOpen={sidebarMobileOpen}
        onCloseMobile={() => setSidebarMobileOpen(false)}
        topOffset={topOffset}
        onWidthChange={setSidebarWidth}
      />

      <Box
        component="main"
        sx={{
          pt: `${contentTopPad}px`,
          px: { xs: 2, md: 3 },
          ml: { md: `${desktopLeftPad}px` },
        }}
      >


      <Box sx={{ flexGrow: 1, p: { xs: 2, md: 4 } }}>
<Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
          <IconButton onClick={handleBack} size="small" aria-label="Back">
            <ArrowBackIcon />
          </IconButton>
          <Typography variant="h6" sx={{ fontWeight: 800 }}>
            Student Profile
          </Typography>
        </Stack>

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
                <Typography variant="body2" sx={{ fontWeight: 700, fontSize: 12 }}>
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
                ) : isLgDown ? (
                  <TimetableMobile items={timetableItems} blockTimes={blockTimes} />
                ) : (
                  <TimetableGrid items={timetableItems} blockTimes={blockTimes} />
                )}
              </AccordionDetails>
            </Accordion>
          </Paper>

          {/* GRADES */}
         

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
                <Box sx={{ width: "100%", height: { xs: 220, sm: 260, md: 260 } , minWidth: 0, minHeight: 220 }}>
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
                  <Chip size="small" label="Read-only" variant="outlined" />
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
                  <Chip size="small" label="Read-only" variant="outlined" />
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
    </Box>

  );
}
