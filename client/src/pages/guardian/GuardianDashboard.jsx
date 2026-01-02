// C:\Users\otunb\openacademy\client\src\pages\guardian\GuardianDashboard.jsx
import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  Box,
  Button,
  CircularProgress,
  Paper,
  Typography,
  useMediaQuery,
  useTheme,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  Divider,
  Stack,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
} from "@mui/material";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "react-oidc-context";

import CloseIcon from "@mui/icons-material/Close";

import GuardianTopBar from "../../components/GuardianTopBar";
import GuardianSidebar from "../../components/GuardianSidebar";

const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

const TOPBAR_HEIGHT_SM = 64;
const TOPBAR_HEIGHT_XS = 56;

function fmtDateTime(isoOrDateKey) {
  if (!isoOrDateKey) return "—";
  // dateKey like YYYY-MM-DD
  if (typeof isoOrDateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDateKey)) {
    const d = new Date(isoOrDateKey + "T00:00:00");
    return isNaN(d.getTime())
      ? isoOrDateKey
      : d.toLocaleDateString(undefined, { weekday: "short", year: "numeric", month: "short", day: "numeric" });
  }
  const d = new Date(isoOrDateKey);
  if (isNaN(d.getTime())) return String(isoOrDateKey);
  return d.toLocaleString(undefined, {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function pickDescription(obj) {
  if (!obj) return "";
  return obj.description || obj.details || obj.body || obj.note || obj.notes || obj.message || obj.content || "";
}

function useQuery() {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search || ""), [search]);
}

export default function GuardianDashboard() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const query = useQuery();

  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const topOffset = useMemo(() => (isMdUp ? TOPBAR_HEIGHT_SM : TOPBAR_HEIGHT_XS), [isMdUp]);

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const guardianName = appUser?.full_name || "Guardian";
  const school = appUser?.school || "Your School";
  const guardianId = appUser?.guardian_id;

  // Avatar (state so it updates after upload)
  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  // Sidebar (mobile)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Sidebar width (desktop) - updated by GuardianSidebar collapse
  const [sidebarWidth, setSidebarWidth] = useState(260);

  // View
  const initialView = useMemo(() => {
    const v = String(query.get("view") || "overview").toLowerCase();
    if (["overview", "timetable", "myclass", "messages"].includes(v)) return v;
    return "overview";
  }, [query]);
  const [currentView, setCurrentView] = useState(initialView);

  // Keep state in sync with URL query changes (back/forward, direct links)
  useEffect(() => {
    setCurrentView(initialView);
  }, [initialView]);

  const setView = useCallback(
    (view) => {
      const v = String(view || "overview").toLowerCase();
      const qp = new URLSearchParams(location.search || "");
      qp.set("view", v);
      navigate(`/guardian/dashboard?${qp.toString()}`, { replace: false });
      setCurrentView(v);
      setMobileSidebarOpen(false);
    },
    [location.search, navigate]
  );

  // Data
  const [loading, setLoading] = useState(true);
  const [guardian, setGuardian] = useState(null);
  const [children, setChildren] = useState([]);
  const [unreadMessages] = useState(0);

  // Calendar + timetable
  const [calendarCursor, setCalendarCursor] = useState(() => new Date());
  const [calendarData, setCalendarData] = useState({ month: "", days: {} });
  const [calendarLoading, setCalendarLoading] = useState(false);

  // Calendar item dialog (click event/task to view details)
  const [openCalendarItemDialog, setOpenCalendarItemDialog] = useState(false);
  const [selectedCalendarItem, setSelectedCalendarItem] = useState(null);

  const closeCalendarItemDialog = useCallback(() => {
    setOpenCalendarItemDialog(false);
    setSelectedCalendarItem(null);
  }, []);

  const [timetableItems, setTimetableItems] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [timetableLoading, setTimetableLoading] = useState(false);

  // Default selected child (first) and keep selection if still valid
  useEffect(() => {
    const first = children?.[0]?.student_id || "";
    if (!first) {
      setSelectedStudentId("");
      return;
    }
    const exists = children?.some((c) => c.student_id === selectedStudentId);
    if (!selectedStudentId || !exists) setSelectedStudentId(first);
  }, [children, selectedStudentId]);

  // ---------- Logout ----------
  const handleLogout = async () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl";
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain = "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

    try {
      localStorage.removeItem("app_user");
      if (auth && typeof auth.removeUser === "function") {
        await auth.removeUser();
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
          console.warn("Failed to clear OIDC storage", e);
        }
      }
    } catch (err) {
      console.error("Error during local logout:", err);
    } finally {
      window.location.href = `${cognitoDomain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  // ---------- Avatar upload ----------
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
        headers: {
          Authorization: `Bearer ${auth.user.id_token}`,
        },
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
      console.error("Avatar upload failed:", err);
      alert(err.message || "Failed to upload avatar");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  };

  // ---------- Fetch dashboard ----------
  useEffect(() => {
    if (!guardianId) {
      setLoading(false);
      return;
    }

    async function loadData() {
      try {
        const base = process.env.REACT_APP_API_URL || API_BASE;
        const res = await fetch(`${base}/guardian/dashboard?guardian_id=${guardianId}`);
        const data = await res.json();
        if (res.ok) {
          setGuardian(data.guardian);
          setChildren(data.children || []);
        }
      } catch (err) {
        console.error("Guardian dashboard error:", err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [guardianId]);

  // ---------- Fetch calendar (always for overview) ----------
  useEffect(() => {
    if (!guardianId) return;

    const y = calendarCursor.getFullYear();
    const m = calendarCursor.getMonth() + 1;
    const pad2 = (n) => String(n).padStart(2, "0");
    const monthStr = `${y}-${pad2(m)}`;

    async function loadCalendar() {
      setCalendarLoading(true);
      try {
        const base = process.env.REACT_APP_API_URL || API_BASE;
        const url = `${base}/guardian/calendar?guardian_id=${guardianId}&month=${monthStr}`;
        const res = await fetch(url);
        const data = await res.json();
        if (res.ok) setCalendarData(data || { month: monthStr, days: {} });
      } catch (err) {
        console.error("[GuardianDashboard] calendar fetch error:", err);
      } finally {
        setCalendarLoading(false);
      }
    }

    loadCalendar();
  }, [guardianId, calendarCursor]);

  // ---------- Fetch timetable (only when needed) ----------
  useEffect(() => {
    if (!guardianId) return;
    if (currentView !== "timetable") return;

    const studentId = selectedStudentId || children?.[0]?.student_id;
    if (!studentId) {
      setTimetableItems([]);
      return;
    }

    async function loadTimetable() {
      setTimetableLoading(true);
      try {
        const base = process.env.REACT_APP_API_URL || API_BASE;
        const url = `${base}/guardian/timetable?guardian_id=${guardianId}&student_id=${studentId}`;
        const res = await fetch(url);
        const data = await res.json();
        if (res.ok) setTimetableItems(Array.isArray(data?.items) ? data.items : []);
        else setTimetableItems([]);
      } catch (err) {
        console.error("[GuardianDashboard] timetable fetch error:", err);
        setTimetableItems([]);
      } finally {
        setTimetableLoading(false);
      }
    }

    loadTimetable();
  }, [guardianId, currentView, children, selectedStudentId]);

  const firstChild = useMemo(() => {
    const selected = children?.find((c) => c.student_id === selectedStudentId);
    return (
      selected ||
      children?.[0] || {
        full_name: "No child assigned",
        class_name: "—",
        teacher_name: "—",
        teachers: [],
        subjects: [],
        attendance: { present: 0, absent: 0, late: 0 },
      }
    );
  }, [children, selectedStudentId]);

  // Layout sizing
  const DESKTOP_SIDENAV_INSET = 12;
  const DESKTOP_SIDENAV_GAP = 12;
  const contentLeftPad = useMemo(
    () => (isMdUp ? `${sidebarWidth + DESKTOP_SIDENAV_INSET + DESKTOP_SIDENAV_GAP}px` : "0px"),
    [isMdUp, sidebarWidth]
  );

  // ---------- Calendar helpers ----------
  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();
  const monthLabel = calendarCursor.toLocaleString("default", { month: "long" });

  const calendarDays = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    const days = [];
    const startOffset = firstDay.getDay();

    for (let i = 0; i < startOffset; i++) days.push(null);
    for (let d = 1; d <= lastDay.getDate(); d++) days.push(d);

    return days;
  }, [year, month]);

  const pad2 = (n) => String(n).padStart(2, "0");
  const formatKey = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;

  // ---------- Render helpers ----------
  const Card = ({ title, subtitle, children: cardChildren }) => (
    <Paper
      elevation={0}
      sx={{
        p: { xs: 2, sm: 2.5 },
        borderRadius: 3,
        backgroundColor: "#ffffff",
        border: "1px solid rgba(226,232,240,0.9)",
        overflow: "hidden",
      }}
    >
      {title ? (
        <Box sx={{ mb: subtitle ? 0.75 : 1.25 }}>
          <Typography variant="h6" sx={{ fontWeight: 800, fontSize: { xs: 16, sm: 18 } }}>
            {title}
          </Typography>
          {subtitle ? <Typography sx={{ color: "text.secondary", fontSize: 13, mt: 0.25 }}>{subtitle}</Typography> : null}
        </Box>
      ) : null}
      {cardChildren}
    </Paper>
  );

  const handleCalendarItemClick = useCallback((item, meta = {}) => {
    if (!item) return;
    setSelectedCalendarItem({ ...item, ...meta });
    setOpenCalendarItemDialog(true);
  }, []);

  const renderCalendar = () => {
    const cellMinHeight = { xs: 78, sm: 90, md: 96 };

    return (
      <Card title="Overview" subtitle="Calendar and key items for this month">
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, mb: 1.5 }}>
          <Button
            variant="outlined"
            size="small"
            onClick={() => setCalendarCursor((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
            sx={{ borderRadius: 999, px: 1.75, textTransform: "none" }}
          >
            Prev
          </Button>

          <Typography sx={{ fontWeight: 800, textAlign: "center", fontSize: { xs: 14.5, sm: 16 } }}>
            {monthLabel} {year}
          </Typography>

          <Button
            variant="outlined"
            size="small"
            onClick={() => setCalendarCursor((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
            sx={{ borderRadius: 999, px: 1.75, textTransform: "none" }}
          >
            Next
          </Button>
        </Box>

        {calendarLoading ? (
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", py: 1 }}>
            <CircularProgress size={22} />
          </Box>
        ) : null}

        <Box
          sx={{
            border: "1px solid rgba(226,232,240,0.95)",
            borderRadius: 2,
            overflow: "hidden",
            display: "grid",
            gridTemplateColumns: "repeat(7, 1fr)",
            userSelect: "none",
          }}
        >
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <Box
              key={d}
              sx={{
                textAlign: "center",
                py: 1,
                fontWeight: 800,
                background: "#f8fafc",
                borderRight: "1px solid rgba(226,232,240,0.95)",
                borderBottom: "1px solid rgba(226,232,240,0.95)",
                fontSize: 12,
              }}
            >
              {d}
            </Box>
          ))}

          {calendarDays.map((day, i) => {
            const dateKey = day ? formatKey(year, month, day) : "";
            const bucket = dateKey ? calendarData?.days?.[dateKey] : null;
            const dayEvents = bucket?.events || [];
            const dayTasks = bucket?.tasks || [];
            const count = dayEvents.length + dayTasks.length;

            return (
              <Box
                key={i}
                sx={{
                  p: 1,
                  minHeight: cellMinHeight,
                  background: day ? "#fff" : "#f8fafc",
                  borderRight: "1px solid rgba(226,232,240,0.95)",
                  borderBottom: "1px solid rgba(226,232,240,0.95)",
                  overflow: "hidden",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 1 }}>
                  <Typography sx={{ fontSize: 12, fontWeight: 900 }}>{day || ""}</Typography>
                  {!!day && count > 0 ? (
                    <Typography sx={{ fontSize: 11, color: "text.secondary", fontWeight: 700 }}>{count}</Typography>
                  ) : null}
                </Box>

                {/* School events */}
                {dayEvents.slice(0, 2).map((ev, idx) => (
                  <Box
                    onClick={() => handleCalendarItemClick(ev, { __kind: "EVENT", __dateKey: dateKey })}
                    role="button"
                    tabIndex={0}
                    key={`e-${idx}`}
                    title={ev?.title || "School event"}
                    sx={{
                      mt: 0.5,
                      cursor: "pointer",
                      "&:hover": { filter: "brightness(0.98)" },
                      px: 1,
                      py: 0.35,
                      borderRadius: 999,
                      background: "#dbeafe",
                      color: "#1e3a8a",
                      fontSize: 11,
                      fontWeight: 700,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {ev?.title || "School event"}
                  </Box>
                ))}

                {/* Child tasks */}
                {dayTasks.slice(0, 2).map((t, idx) => (
                  <Box
                    onClick={() => handleCalendarItemClick(t, { __kind: "TASK", __dateKey: dateKey })}
                    role="button"
                    tabIndex={0}
                    key={`t-${idx}`}
                    title={t?.title || "Task"}
                    sx={{
                      mt: 0.5,
                      cursor: "pointer",
                      "&:hover": { filter: "brightness(0.98)" },
                      px: 1,
                      py: 0.35,
                      borderRadius: 999,
                      background: "#dcfce7",
                      color: "#14532d",
                      fontSize: 11,
                      fontWeight: 700,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {t?.title || "Task"}
                  </Box>
                ))}

                {count > 4 ? (
                  <Typography sx={{ mt: 0.5, fontSize: 11.5, color: "text.secondary", fontWeight: 700 }}>+ more</Typography>
                ) : null}
              </Box>
            );
          })}
        </Box>
      </Card>
    );
  };

  const renderTimetable = () => {
    const byDay = timetableItems.reduce((acc, it) => {
      const key = Number(it.weekday) || 0;
      if (!acc[key]) acc[key] = [];
      acc[key].push(it);
      return acc;
    }, {});

    const weekdayLabel = (w) => ({ 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri" }[w] || "");
    const sortByTime = (a, b) => (a.start_time || "").localeCompare(b.start_time || "");

    return (
      <Card title="Timetable" subtitle="Weekly class schedule">
        {(children || []).length > 1 ? (
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 2 }}>
            <Typography sx={{ fontWeight: 800, fontSize: 13, color: "text.secondary" }}>Select child</Typography>
            <FormControl size="small" sx={{ minWidth: 220 }}>
              <InputLabel id="guardian-child-select">Child</InputLabel>
              <Select
                labelId="guardian-child-select"
                label="Child"
                value={selectedStudentId || children?.[0]?.student_id || ""}
                onChange={(e) => setSelectedStudentId(String(e.target.value))}
                sx={{ borderRadius: 2 }}
              >
                {(children || []).map((c) => (
                  <MenuItem key={c.student_id} value={c.student_id}>
                    {c.full_name || "Child"}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>
        ) : null}

        {timetableLoading ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 2 }}>
            <CircularProgress />
          </Box>
        ) : timetableItems.length === 0 ? (
          <Typography sx={{ color: "text.secondary" }}>No timetable found for this term.</Typography>
        ) : (
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 2 }}>
            {[1, 2, 3, 4, 5].map((w) => (
              <Paper
                key={w}
                elevation={0}
                sx={{
                  p: 1.5,
                  borderRadius: 2,
                  border: "1px solid rgba(226,232,240,0.95)",
                  background: "#f8fafc",
                }}
              >
                <Typography sx={{ fontWeight: 900, mb: 1 }}>{weekdayLabel(w)}</Typography>

                {(byDay[w] || []).sort(sortByTime).map((it, idx) => (
                  <Box
                    key={`${w}-${idx}`}
                    sx={{
                      display: "flex",
                      gap: 1.25,
                      alignItems: "flex-start",
                      py: 0.9,
                      borderTop: idx === 0 ? "none" : "1px solid rgba(226,232,240,0.95)",
                    }}
                  >
                    <Box sx={{ minWidth: 96 }}>
                      <Typography sx={{ fontSize: 12, fontWeight: 900 }}>
                        {it.start_time}–{it.end_time}
                      </Typography>
                      <Typography sx={{ fontSize: 11, color: "text.secondary", fontWeight: 700 }}>
                        {it.period_name}
                      </Typography>
                    </Box>

                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: 13, fontWeight: 900 }} noWrap title={it.subject_name || it.class_name}>
                        {it.subject_name || it.class_name}
                      </Typography>
                      <Typography sx={{ fontSize: 11, color: "text.secondary" }} noWrap title={it.teacher_name || ""}>
                        {it.teacher_name || ""}{it.room ? ` • ${it.room}` : ""}
                      </Typography>
                    </Box>
                  </Box>
                ))}

                {(byDay[w] || []).length === 0 ? (
                  <Typography sx={{ fontSize: 12, color: "text.secondary" }}>No classes</Typography>
                ) : null}
              </Paper>
            ))}
          </Box>
        )}
      </Card>
    );
  };

  const renderMyClass = () => (
    <Card
      title="My Class"
      subtitle={`Everything about ${firstChild.full_name}${
        firstChild.class_name && firstChild.class_name !== "—" ? ` • ${firstChild.class_name}` : ""
      }`}
    >
      <Paper
        elevation={0}
        sx={{
          p: 2,
          borderRadius: 2,
          border: "1px solid rgba(226,232,240,0.95)",
          background: "#f8fafc",
          mb: 2,
        }}
      >
        <Typography sx={{ fontWeight: 900, mb: 0.5 }}>Homeroom</Typography>
        <Typography sx={{ color: "text.secondary", fontWeight: 700, fontSize: 13 }}>
          {firstChild.teachers?.[0] || firstChild.teacher_name || "—"}
        </Typography>

        <Box sx={{ mt: 1.5, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" }, gap: 1 }}>
          <Box>
            <Typography sx={{ fontSize: 11.5, color: "text.secondary", fontWeight: 800 }}>Present</Typography>
            <Typography sx={{ fontWeight: 900, fontSize: 18 }}>{firstChild.attendance?.present ?? 0}</Typography>
          </Box>
          <Box>
            <Typography sx={{ fontSize: 11.5, color: "text.secondary", fontWeight: 800 }}>Absent</Typography>
            <Typography sx={{ fontWeight: 900, fontSize: 18 }}>{firstChild.attendance?.absent ?? 0}</Typography>
          </Box>
          <Box>
            <Typography sx={{ fontSize: 11.5, color: "text.secondary", fontWeight: 800 }}>Late</Typography>
            <Typography sx={{ fontWeight: 900, fontSize: 18 }}>{firstChild.attendance?.late ?? 0}</Typography>
          </Box>
        </Box>
      </Paper>

      <Typography variant="subtitle1" sx={{ fontWeight: 900, mb: 1 }}>
        Subjects
      </Typography>

      {(firstChild.subjects || []).length === 0 ? (
        <Typography sx={{ color: "text.secondary" }}>No subjects assigned.</Typography>
      ) : (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)" }, gap: 1 }}>
          {(firstChild.subjects || []).map((subj, idx) => (
            <Paper
              key={idx}
              elevation={0}
              sx={{
                p: 1.25,
                borderRadius: 2,
                background: "#ffffff",
                border: "1px solid rgba(226,232,240,0.95)",
              }}
            >
              <Typography sx={{ fontWeight: 900, fontSize: 13 }} noWrap title={subj}>
                {subj}
              </Typography>
            </Paper>
          ))}
        </Box>
      )}

      <Box sx={{ mt: 2.25 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 900, mb: 0.75 }}>
          Class tasks
        </Typography>
        <Typography sx={{ color: "text.secondary" }}>
          Tasks view coming next (hook this to your tasks endpoint when ready).
        </Typography>
      </Box>
    </Card>
  );

  const renderRightPanel = () => (
    <Card
      title="Student details"
      subtitle={`${firstChild.full_name}${
        firstChild.class_name && firstChild.class_name !== "—" ? ` • ${firstChild.class_name}` : ""
      }`}
    >
      <Typography sx={{ fontWeight: 900, mb: 0.75 }}>Quick summary</Typography>
      <Typography sx={{ color: "text.secondary", mb: 1.75 }}>
        {guardian?.full_name ? `Welcome, ${guardian.full_name}. ` : "Welcome. "}
        Here is an overview of <strong>{firstChild.full_name}</strong>
        {firstChild.class_name && firstChild.class_name !== "—" ? (
          <>
            {" "}
            in <strong>{firstChild.class_name}</strong>.
          </>
        ) : (
          "."
        )}
      </Typography>

      <Paper
        elevation={0}
        sx={{
          p: 2,
          borderRadius: 2,
          border: "1px solid rgba(226,232,240,0.95)",
          background: "#f8fafc",
        }}
      >
        <Typography sx={{ fontWeight: 900, mb: 0.75 }}>Attendance</Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1 }}>
          <Box>
            <Typography sx={{ fontSize: 11.5, color: "text.secondary", fontWeight: 800 }}>Present</Typography>
            <Typography sx={{ fontWeight: 900, fontSize: 18 }}>{firstChild.attendance?.present ?? 0}</Typography>
          </Box>
          <Box>
            <Typography sx={{ fontSize: 11.5, color: "text.secondary", fontWeight: 800 }}>Absent</Typography>
            <Typography sx={{ fontWeight: 900, fontSize: 18 }}>{firstChild.attendance?.absent ?? 0}</Typography>
          </Box>
          <Box>
            <Typography sx={{ fontSize: 11.5, color: "text.secondary", fontWeight: 800 }}>Late</Typography>
            <Typography sx={{ fontWeight: 900, fontSize: 18 }}>{firstChild.attendance?.late ?? 0}</Typography>
          </Box>
        </Box>
      </Paper>
    </Card>
  );

  const renderMessages = () => (
    <Card title="Messages" subtitle="Inbox">
      <Typography sx={{ color: "text.secondary" }}>Messages page coming next.</Typography>
    </Card>
  );

  // ---------- Loading ----------
  if (loading) {
    return (
      <Box sx={{ height: "100vh", display: "flex", justifyContent: "center", alignItems: "center" }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box sx={{ minHeight: "100vh", background: "linear-gradient(180deg,#f6f7fb 0%,#eef1f7 100%)" }}>
      {/* Top bar (fixed) */}
      <GuardianTopBar
        brandName="SkoolHarbor"
        school={school}
        fullName={guardianName}
        roleLabel="Guardian"
        upcomingCount={0}
        unreadMessages={unreadMessages}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarClick={handleAvatarClick}
        onAvatarSelected={handleAvatarSelected}
        onLogout={handleLogout}
        homePath="/guardian/dashboard?view=overview"
        messagesPath="/guardian/dashboard?view=messages"
        onHomeClick={() => setView("overview")}
        onMessagesClick={() => setView("messages")}
        onToggleSidebar={() => setMobileSidebarOpen((v) => !v)}
      />

      {/* Sidebar */}
      <GuardianSidebar
        activeView={currentView}
        onViewChange={setView}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        schoolName={school}
        topOffset={topOffset}
        onWidthChange={(w) => setSidebarWidth(w)}
      />

      {/* Main */}
      <Box
        component="main"
        sx={{
          pt: `${topOffset + 16}px`,
          pb: 4,
          px: { xs: 1.25, sm: 2.5, md: 3.5 },
          ml: { xs: 0, md: contentLeftPad },
          transition: theme.transitions.create(["margin-left"], { duration: theme.transitions.duration.shorter }),
        }}
      >
        <Box sx={{ maxWidth: 1200, mx: "auto" }}>
          {/* Page header */}
          {currentView !== "messages" ? (
            <Box sx={{ mb: 2.25 }}>
              <Typography sx={{ fontWeight: 950, fontSize: { xs: 22, sm: 26 } }}>Guardian Dashboard</Typography>
              <Typography sx={{ color: "text.secondary", fontSize: 13.5, mt: 0.5 }}>
                Use the side menu to switch between Overview, Timetable, and My Class.
              </Typography>
            </Box>
          ) : null}

          {/* Quick switch */}
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mb: 2.5 }}>
            <Button
              variant={currentView === "overview" ? "contained" : "outlined"}
              onClick={() => setView("overview")}
              sx={{ borderRadius: 999, textTransform: "none", px: 2.25 }}
            >
              Overview
            </Button>
            <Button
              variant={currentView === "timetable" ? "contained" : "outlined"}
              onClick={() => setView("timetable")}
              sx={{ borderRadius: 999, textTransform: "none", px: 2.25 }}
            >
              Timetable
            </Button>
            <Button
              variant={currentView === "myclass" ? "contained" : "outlined"}
              onClick={() => setView("myclass")}
              sx={{ borderRadius: 999, textTransform: "none", px: 2.25 }}
            >
              My Class
            </Button>
            <Button
              variant={currentView === "messages" ? "contained" : "outlined"}
              onClick={() => setView("messages")}
              sx={{ borderRadius: 999, textTransform: "none", px: 2.25 }}
            >
              Messages
            </Button>
          </Box>

          {/* Views */}
          {currentView === "messages" ? (
            renderMessages()
          ) : currentView === "timetable" ? (
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" }, gap: 3 }}>
              {renderTimetable()}
              {renderRightPanel()}
            </Box>
          ) : currentView === "myclass" ? (
            renderMyClass()
          ) : (
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" }, gap: 3 }}>
              {renderCalendar()}
              {renderRightPanel()}
            </Box>
          )}

          {/* Footer */}
          <Box
            sx={{
              mt: 5,
              py: 2,
              textAlign: "center",
              color: "rgba(100, 116, 139, 0.9)",
              fontSize: 13,
            }}
          >
            © 2025 South Pacific Software Solutions Nigeria Limited.
          </Box>
        </Box>
      </Box>

      {/* Calendar item details dialog */}
      <Dialog open={openCalendarItemDialog} onClose={closeCalendarItemDialog} fullWidth maxWidth="sm">
        <DialogTitle
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            pr: 1,
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 900, fontSize: 16 }} noWrap title={selectedCalendarItem?.title || ""}>
              {selectedCalendarItem?.title || selectedCalendarItem?.name || "Details"}
            </Typography>
            <Typography sx={{ color: "text.secondary", fontSize: 12.5, mt: 0.25 }}>
              {(selectedCalendarItem?.__kind || "").toString().toUpperCase() || "ITEM"} •{" "}
              {fmtDateTime(
                selectedCalendarItem?.start_time ||
                  selectedCalendarItem?.start ||
                  selectedCalendarItem?.date ||
                  selectedCalendarItem?.__dateKey
              )}
            </Typography>
          </Box>

          <IconButton onClick={closeCalendarItemDialog} size="small" aria-label="Close">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <Divider />

        <DialogContent sx={{ pt: 2 }}>
          <Stack spacing={1.25}>
            <Box>
              <Typography sx={{ fontSize: 12, color: "text.secondary", fontWeight: 800 }}>Description</Typography>
              <Typography sx={{ mt: 0.5, whiteSpace: "pre-wrap" }}>
                {pickDescription(selectedCalendarItem) || "No description provided."}
              </Typography>
            </Box>

            {selectedCalendarItem?.location || selectedCalendarItem?.venue || selectedCalendarItem?.room ? (
              <Box>
                <Typography sx={{ fontSize: 12, color: "text.secondary", fontWeight: 800 }}>Location</Typography>
                <Typography sx={{ mt: 0.5 }}>
                  {selectedCalendarItem?.location || selectedCalendarItem?.venue || selectedCalendarItem?.room}
                </Typography>
              </Box>
            ) : null}
          </Stack>
        </DialogContent>

        <DialogActions sx={{ px: 3, pb: 2, gap: 1 }}>
          {selectedCalendarItem?.__kind === "TASK" && selectedCalendarItem?.task_id ? (
            <Button
              variant="outlined"
              sx={{ borderRadius: 999, textTransform: "none" }}
              onClick={() => {
                const sid = selectedCalendarItem?.student_id || selectedStudentId || children?.[0]?.student_id || "";
                navigate(`/guardian/tasks/${selectedCalendarItem.task_id}?student_id=${sid}`);
                closeCalendarItemDialog();
              }}
            >
              Open task
            </Button>
          ) : null}

          <Button onClick={closeCalendarItemDialog} variant="contained" sx={{ borderRadius: 999, textTransform: "none" }}>
            Close
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
