// src/pages/teacher/TeacherDashboard.jsx
import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
} from "react";
import { Toolbar, Typography, Box, Button, Chip } from "@mui/material";

import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";

import { useAuth } from "react-oidc-context";
import { useNavigate } from "react-router-dom";

import {
  DashboardGrid,
  ClassesView,
  TimetableView,
  AttendanceView,
} from "./TeacherDashboardViews";

import TeacherTopBar from "../../components/TeacherTopBar";
import TeacherSidebar from "../../components/TeacherSidebar";
import { useTeacherAttendance } from "./useTeacherAttendance.jsx";

const BRAND_NAME = "SkoolHarbor";
const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

// helper to build date key for the month grid AND tasks
const formatKey = (y, monthIndex, d) => `${y}-${monthIndex + 1}-${d}`;

// localStorage keys for sticky state
const LS_SELECTED_CLASS_ID = "teacher_selected_class_id";

export default function TeacherDashboard({ initialView = "dashboard" }) {
  const auth = useAuth();
  const navigate = useNavigate();

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "Teacher";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  // avatar is state here so it can update after upload
  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const token = auth?.user?.id_token;

  const authHeaders = useMemo(
    () =>
      token
        ? {
            Authorization: `Bearer ${token}`,
          }
        : null,
    [token]
  );

  // LOGOUT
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

  const handleAvatarClick = () => {
    if (fileInputRef.current && !uploadingAvatar) {
      fileInputRef.current.click();
    }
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

      if (!res.ok) {
        throw new Error(data.error || "Failed to upload avatar");
      }

      if (data.avatar_url) {
        setAvatarUrl(data.avatar_url);

        const updatedUser = {
          ...(appUser || {}),
          avatar_url: data.avatar_url,
        };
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

  // ===================== CALENDAR RANGE =====================
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth(); // 0-based

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const calendarDays = [];
  const startDayOffset = firstDay.getDay();

  for (let i = 0; i < startDayOffset; i++) calendarDays.push(null);
  for (let d = 1; d <= lastDay.getDate(); d++) calendarDays.push(d);

  // ===================== SCHOOL ADMIN EVENTS FOR THIS MONTH =====================
  const [events, setEvents] = useState([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  const getMonthRange = useCallback(() => {
    const start = new Date(year, month, 1, 0, 0, 0, 0);
    const end = new Date(year, month + 1, 0, 23, 59, 59, 999);
    return { start, end };
  }, [year, month]);

  useEffect(() => {
    if (!authHeaders) return;

    const fetchEvents = async () => {
      try {
        setLoadingEvents(true);
        const { start, end } = getMonthRange();
        const from = start.toISOString();
        const to = end.toISOString();

        const res = await fetch(
          `${API_BASE}/teacher/calendar/events?from=${encodeURIComponent(
            from
          )}&to=${encodeURIComponent(to)}`,
          {
            headers: authHeaders,
          }
        );

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load calendar events");
        }

        setEvents(data.items || []);
      } catch (err) {
        console.error("Failed to load teacher calendar events:", err);
        // non-fatal: calendar just shows empty if this fails
      } finally {
        setLoadingEvents(false);
      }
    };

    fetchEvents();
  }, [authHeaders, getMonthRange]);

  // map events onto the same key format used by the grid (year-monthIndex+1-day)
  const eventsByDay = useMemo(() => {
    const map = {};
    events.forEach((evt) => {
      const d = new Date(evt.start_at);
      if (isNaN(d.getTime())) return;
      const key = formatKey(
        d.getFullYear(),
        d.getMonth(), // 0-based
        d.getDate()
      );
      if (!map[key]) map[key] = [];
      map[key].push(evt);
    });
    return map;
  }, [events]);

  // ===================== UPCOMING TASKS (dummy) =====================
  const tasks = [
    { title: "Quiz 1", date: formatKey(year, month, 8), color: "#90caf9" },
    { title: "Case Study", date: formatKey(year, month, 9), color: "#a5d6a7" },
    {
      title: "Lab Report 2",
      date: formatKey(year, month, 10),
      color: "#ef9a9a",
    },
    {
      title: "Midterm Assignment",
      date: formatKey(year, month, 11),
      color: "#ffe082",
    },
    {
      title: "Tournament",
      date: formatKey(year, month, 14),
      color: "#80cbc4",
    },
  ];
  const upcomingCount = tasks.length;

  // ===================== VIEW STATE (Dashboard / Classes / Timetable / Calendar / Attendance / Units) =====================
  const [activeView, setActiveView] = useState(initialView || "dashboard");

  // ===================== CLASSES DATA =====================
  const [classes, setClasses] = useState([]);
  const [classesLoading, setClassesLoading] = useState(false);
  const [classesError, setClassesError] = useState("");
  const [classesLoaded, setClassesLoaded] = useState(false);

  // selected class is now hydrated from localStorage
  const [selectedClassId, setSelectedClassId] = useState(() => {
    return localStorage.getItem(LS_SELECTED_CLASS_ID) || null;
  });

  const [classDetail, setClassDetail] = useState(null);
  const [classDetailLoading, setClassDetailLoading] = useState(false);
  const [classDetailError, setClassDetailError] = useState("");

  const fetchClasses = useCallback(
    async () => {
      if (!authHeaders) return;
      try {
        setClassesLoading(true);
        setClassesError("");
        const res = await fetch(`${API_BASE}/teacher/classes`, {
          headers: authHeaders,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load classes");
        }
        setClasses(data.items || []);
        setClassesLoaded(true);
      } catch (err) {
        console.error("Failed to load teacher classes:", err);
        setClassesError(err.message || "Failed to load classes");
      } finally {
        setClassesLoading(false);
      }
    },
    [authHeaders]
  );

  const fetchClassDetail = useCallback(
    async (sectionId) => {
      if (!authHeaders || !sectionId) return;
      try {
        setClassDetailLoading(true);
        setClassDetailError("");
        const res = await fetch(
          `${API_BASE}/teacher/classes/${encodeURIComponent(sectionId)}`,
          {
            headers: authHeaders,
          }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load class detail");
        }
        setClassDetail(data);
      } catch (err) {
        console.error("Failed to load teacher class detail:", err);
        setClassDetailError(err.message || "Failed to load class detail");
      } finally {
        setClassDetailLoading(false);
      }
    },
    [authHeaders]
  );

  // load classes once when authenticated
  useEffect(() => {
    if (authHeaders && !classesLoaded) {
      fetchClasses();
    }
  }, [authHeaders, classesLoaded, fetchClasses]);

  // persist selected class in localStorage
  useEffect(() => {
    if (selectedClassId) {
      localStorage.setItem(LS_SELECTED_CLASS_ID, selectedClassId);
    } else {
      localStorage.removeItem(LS_SELECTED_CLASS_ID);
    }
  }, [selectedClassId]);

  // ===================== ATTENDANCE (hook) =====================
  const {
    attendanceDate,
    setAttendanceDate,
    attendanceRows,
    attendanceLoading,
    attendanceError,
    fetchAttendance,
    handleChangeAttendanceDate,
    handleSaveAttendance,
  } = useTeacherAttendance({ authHeaders, selectedClassId });

  // ===================== UNITS DATA =====================
  const [units, setUnits] = useState([]);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsError, setUnitsError] = useState("");

  const fetchUnitsForClass = useCallback(
    async (sectionId) => {
      if (!authHeaders || !sectionId) return;
      try {
        setUnitsLoading(true);
        setUnitsError("");

        const res = await fetch(
          `${API_BASE}/teacher/classes/${encodeURIComponent(
            sectionId
          )}/units`,
          {
            headers: authHeaders,
          }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load units");
        }

        // units already ordered by most recent term/year in backend
        setUnits(data.units || []);
      } catch (err) {
        console.error("Failed to load units:", err);
        setUnitsError(err.message || "Failed to load units");
        setUnits([]);
      } finally {
        setUnitsLoading(false);
      }
    },
    [authHeaders]
  );

  // ===================== TIMETABLE DATA =====================
  const [timetableSlots, setTimetableSlots] = useState([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState("");
  const [timetableLoaded, setTimetableLoaded] = useState(false);
  const [timetableAcademicYear, setTimetableAcademicYear] = useState(null);
  const [timetableTermNumber, setTimetableTermNumber] = useState(null);

  const fetchTimetable = useCallback(
    async () => {
      if (!authHeaders) return;
      try {
        setTimetableLoading(true);
        setTimetableError("");
        const res = await fetch(`${API_BASE}/teacher/timetable`, {
          headers: authHeaders,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load timetable");
        }
        setTimetableSlots(data.items || []);
        setTimetableAcademicYear(data.academic_year || null);
        setTimetableTermNumber(
          data.term_number === undefined ? null : data.term_number
        );
        setTimetableLoaded(true);
      } catch (err) {
        console.error("Failed to load teacher timetable:", err);
        setTimetableError(err.message || "Failed to load timetable");
      } finally {
        setTimetableLoading(false);
      }
    },
    [authHeaders]
  );

  // auto-load timetable whenever view is timetable and not loaded yet
  useEffect(() => {
    if (authHeaders && activeView === "timetable" && !timetableLoaded) {
      fetchTimetable();
    }
  }, [authHeaders, activeView, timetableLoaded, fetchTimetable]);

  // ===================== HYDRATE CLASS DATA ON RELOAD =====================
  useEffect(() => {
    if (!authHeaders || !selectedClassId) return;

    fetchClassDetail(selectedClassId);
    fetchAttendance(selectedClassId, attendanceDate);
    fetchUnitsForClass(selectedClassId);
  }, [
    authHeaders,
    selectedClassId,
    attendanceDate,
    fetchClassDetail,
    fetchAttendance,
    fetchUnitsForClass,
  ]);

  // ===================== TIMETABLE SLOT CLICK HANDLER =====================
  const handleTimetableSlotClick = useCallback(
    (slot) => {
      if (!slot || !slot.section_id) return;
      // navigate to the classes route so reload keeps you there
      navigate("/teacher/classes");
      setActiveView("classes");
      setSelectedClassId(slot.section_id);
      const todayIso = new Date().toISOString().slice(0, 10);
      setAttendanceDate(todayIso);
      // data loads are handled by the hydration useEffect above
    },
    [navigate, setAttendanceDate]
  );

  // ===================== VIEW CHANGE HANDLERS =====================
  const handleViewChange = (view) => {
    setActiveView(view);

    // update URL so reload stays on the same logical page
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
      case "calendar":
      case "dashboard":
      default:
        navigate("/teacher/dashboard");
        break;
    }

    if (view === "classes" && !classesLoaded) {
      fetchClasses();
    }
    // timetable is auto-fetched via useEffect when activeView === "timetable"
  };

  const handleSelectClass = (sectionId) => {
    setSelectedClassId(sectionId);
    setActiveView("classes");
    navigate("/teacher/classes");
    // data loads are handled by the hydration useEffect
  };

  // ===================== SIDEBAR (MOBILE) =====================
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);

  const formattedToday = today.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const selectedSection = classDetail?.section || null;

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
      }}
    >
      {/* ===================== TOP APP BAR (separate component) ===================== */}
      <TeacherTopBar
        brandName={BRAND_NAME}
        school={school}
        fullName={fullName}
        roleLabel="Teacher"
        upcomingCount={upcomingCount}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarClick={handleAvatarClick}
        onAvatarSelected={handleAvatarSelected}
        onLogout={handleLogout}
        onCalendarClick={() => handleViewChange("calendar")}
        sidebarMobileOpen={sidebarMobileOpen}
        onToggleSidebar={() => setSidebarMobileOpen((prev) => !prev)}
      />

      {/* Reserve space for fixed AppBar */}
      <Toolbar />

      {/* ===================== BODY: SIDE NAV + MAIN CONTENT ===================== */}
      <Box
        sx={{
          flexGrow: 1,
          display: "flex",
          alignItems: "stretch",
          pb: 3,
        }}
      >
        {/* ---------- SIDE NAVIGATION (component) ---------- */}
        <TeacherSidebar
          activeView={activeView}
          onViewChange={handleViewChange}
          selectedClassId={selectedClassId}
          selectedSection={selectedSection}
          classes={classes}
          classesLoading={classesLoading}
          classesError={classesError}
          onSelectClass={handleSelectClass}
          mobileOpen={sidebarMobileOpen}
          onCloseMobile={() => setSidebarMobileOpen(false)}
        />

        {/* ---------- MAIN CONTENT ---------- */}
        <Box
          sx={{
            flexGrow: 1,
            px: { xs: 2.5, md: 4 },
            pt: { xs: 2, md: 3 },
            pb: 4,
          }}
        >
          <Box sx={{ maxWidth: 1200, mx: "auto" }}>
            {/* QUICK CONTEXT HEADER */}
            <Box
              sx={{
                mb: 3,
                display: "flex",
                flexDirection: { xs: "column", md: "row" },
                justifyContent: "space-between",
                alignItems: { xs: "flex-start", md: "center" },
                gap: 2.5,
              }}
            >
              <Box>
                <Typography variant="h5" sx={{ fontWeight: 600, mb: 0.25 }}>
                  Welcome back, {fullName}
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ color: "text.secondary", fontSize: 13 }}
                >
                  Today is <strong>{formattedToday}</strong>.
                </Typography>
              </Box>
            </Box>

            {/* QUICK ACTION BUTTONS */}
            <Box
              sx={{
                display: "flex",
                gap: 1.5,
                mb: 4,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <Chip
                label="Today"
                icon={<CalendarMonthIcon />}
                variant="outlined"
                sx={{
                  borderRadius: 999,
                  fontSize: 13,
                  px: 1,
                }}
              />

              <Button
                variant={activeView === "classes" ? "contained" : "outlined"}
                sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
                onClick={() => handleViewChange("classes")}
                disabled={classesLoading || classes.length === 0}
              >
                My Classes
              </Button>
              <Button
                variant={activeView === "timetable" ? "contained" : "outlined"}
                sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
                onClick={() => handleViewChange("timetable")}
              >
                Timetable
              </Button>
              <Button
                variant={
                  activeView === "calendar" || activeView === "dashboard"
                    ? "contained"
                    : "outlined"
                }
                sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
                onClick={() => handleViewChange("calendar")}
              >
                Calendar
              </Button>
              <Button
                variant={activeView === "attendance" ? "contained" : "outlined"}
                sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
                onClick={() => handleViewChange("attendance")}
                disabled={!selectedClassId}
              >
                Attendance
              </Button>
              <Button
                variant={activeView === "units" ? "contained" : "outlined"}
                sx={{ borderRadius: 999, px: 2.5, fontSize: 13 }}
                onClick={() => handleViewChange("units")}
                disabled={!selectedClassId}
              >
                Units
              </Button>
              <Button
                variant="contained"
                color="success"
                sx={{ borderRadius: 999, px: 2.8, fontSize: 13 }}
              >
                Create New Task
              </Button>
            </Box>

            {/* VIEW-SPECIFIC CONTENT */}
            {(activeView === "dashboard" || activeView === "calendar") && (
              <DashboardGrid
                today={today}
                year={year}
                month={month}
                calendarDays={calendarDays}
                eventsByDay={eventsByDay}
                loadingEvents={loadingEvents}
                tasks={tasks}
                upcomingCount={upcomingCount}
              />
            )}

            {activeView === "classes" && (
              <ClassesView
                initialActiveTab="overview"
                selectedClassId={selectedClassId}
                classDetail={classDetail}
                loadingDetail={classDetailLoading}
                detailError={classDetailError}
                attendanceDate={attendanceDate}
                onChangeAttendanceDate={handleChangeAttendanceDate}
                attendance={attendanceRows}
                attendanceLoading={attendanceLoading}
                attendanceError={attendanceError}
                onSaveAttendance={handleSaveAttendance}
                units={units}
                unitsLoading={unitsLoading}
                unitsError={unitsError}
                tasks={tasks}
                onGoToAttendance={() => handleViewChange("attendance")}
              />
            )}

            {activeView === "units" && (
              <ClassesView
                initialActiveTab="units"
                selectedClassId={selectedClassId}
                classDetail={classDetail}
                loadingDetail={classDetailLoading}
                detailError={classDetailError}
                attendanceDate={attendanceDate}
                onChangeAttendanceDate={handleChangeAttendanceDate}
                attendance={attendanceRows}
                attendanceLoading={attendanceLoading}
                attendanceError={attendanceError}
                onSaveAttendance={handleSaveAttendance}
                units={units}
                unitsLoading={unitsLoading}
                unitsError={unitsError}
                tasks={tasks}
                onGoToAttendance={() => handleViewChange("attendance")}
              />
            )}

            {activeView === "timetable" && (
              <TimetableView
                loading={timetableLoading}
                error={timetableError}
                slots={timetableSlots}
                academicYear={timetableAcademicYear}
                termNumber={timetableTermNumber}
                onRefresh={fetchTimetable}
                onSlotClick={handleTimetableSlotClick}
              />
            )}

            {activeView === "attendance" && (
              <AttendanceView
                selectedClassId={selectedClassId}
                classDetail={classDetail}
                loadingDetail={classDetailLoading}
                detailError={classDetailError}
                attendanceDate={attendanceDate}
                onChangeAttendanceDate={handleChangeAttendanceDate}
                attendance={attendanceRows}
                attendanceLoading={attendanceLoading}
                attendanceError={attendanceError}
                onSaveAttendance={handleSaveAttendance}
              />
            )}
          </Box>
        </Box>
      </Box>

      {/* ===================== FOOTER ===================== */}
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
