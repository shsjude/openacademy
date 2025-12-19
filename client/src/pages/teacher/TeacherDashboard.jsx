// C:\Users\otunb\openacademy\client\src\pages\teacher\TeacherDashboard.jsx
import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import {
  Toolbar,
  Typography,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Divider,
  IconButton,
  Stack,
} from "@mui/material";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import CloseIcon from "@mui/icons-material/Close";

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

/* =========================
   TASK COLOR (derived)
   ========================= */
function taskColor(t) {
  const type = String(t?.type || "").toUpperCase();
  if (type === "SUMMATIVE") return "#f59e0b"; // amber
  if (type === "FORMATIVE") return "#60a5fa"; // blue
  return "#94a3b8"; // slate
}

function safeJsonParse(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

// ✅ single source of truth for task id across all screens
function getTaskId(taskLike) {
  if (!taskLike) return null;
  return (
    taskLike?._task_id ??
    taskLike?.task_id ??
    taskLike?.id ??
    taskLike?.taskId ??
    null
  );
}

function fmtDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtAudience(audienceType, yearLevels) {
  const a = String(audienceType || "").toUpperCase();
  const yl = Array.isArray(yearLevels) ? yearLevels.filter(Boolean) : [];
  if (a === "ALL_SCHOOL") return "All School";
  if (a === "YEAR_LEVELS") {
    if (yl.length) return `Year Levels: ${yl.join(", ")}`;
    return "Year Levels";
  }
  if (a === "STAFF_ONLY") return "Staff Only";
  if (a === "TEACHERS_ONLY") return "Teachers Only";
  if (a === "STUDENTS_ONLY") return "Students Only";
  return a || "—";
}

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
      } finally {
        setLoadingEvents(false);
      }
    };

    fetchEvents();
  }, [authHeaders, getMonthRange]);

  const eventsByDay = useMemo(() => {
    const map = {};
    events.forEach((evt) => {
      const d = new Date(evt.start_at);
      if (isNaN(d.getTime())) return;
      const key = formatKey(d.getFullYear(), d.getMonth(), d.getDate());
      if (!map[key]) map[key] = [];
      map[key].push(evt);
    });
    return map;
  }, [events]);

  // ===================== VIEW STATE =====================
  const [activeView, setActiveView] = useState(initialView || "dashboard");

  // ===================== CLASSES DATA =====================
  const [classes, setClasses] = useState([]);
  const [classesLoading, setClassesLoading] = useState(false);
  const [classesError, setClassesError] = useState("");
  const [classesLoaded, setClassesLoaded] = useState(false);

  const [selectedClassId, setSelectedClassId] = useState(() => {
    return localStorage.getItem(LS_SELECTED_CLASS_ID) || null;
  });

  const [classDetail, setClassDetail] = useState(null);
  const [classDetailLoading, setClassDetailLoading] = useState(false);
  const [classDetailError, setClassDetailError] = useState("");

  const fetchClasses = useCallback(async () => {
    if (!authHeaders) return;
    try {
      setClassesLoading(true);
      setClassesError("");
      const res = await fetch(`${API_BASE}/teacher/classes`, {
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load classes");
      setClasses(data.items || []);
      setClassesLoaded(true);
    } catch (err) {
      console.error("Failed to load teacher classes:", err);
      setClassesError(err.message || "Failed to load classes");
    } finally {
      setClassesLoading(false);
    }
  }, [authHeaders]);

  const fetchClassDetail = useCallback(
    async (sectionId) => {
      if (!authHeaders || !sectionId) return;
      try {
        setClassDetailLoading(true);
        setClassDetailError("");
        const res = await fetch(
          `${API_BASE}/teacher/classes/${encodeURIComponent(sectionId)}`,
          { headers: authHeaders }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load class detail");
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

  useEffect(() => {
    if (authHeaders && !classesLoaded) fetchClasses();
  }, [authHeaders, classesLoaded, fetchClasses]);

  useEffect(() => {
    if (selectedClassId)
      localStorage.setItem(LS_SELECTED_CLASS_ID, selectedClassId);
    else localStorage.removeItem(LS_SELECTED_CLASS_ID);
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

    // search
    searchStudents,
    studentSearchLoading,
    studentSearchError,
    studentSearchResults,
    setStudentSearchResults,
  } = useTeacherAttendance({ authHeaders, selectedClassId });

  // ===================== SEARCH UI STATE =====================
  const [headerSearch, setHeaderSearch] = useState("");

  // ✅ helper: go to student profile (NO DIALOG)
  const goStudentProfile = useCallback(
    (rowOrId) => {
      const sid =
        (typeof rowOrId === "string" && rowOrId) ||
        rowOrId?.student_id ||
        rowOrId?.id ||
        rowOrId?.studentId ||
        null;

      if (!sid) return;

      navigate(`/teacher/students/${encodeURIComponent(sid)}`, {
        state: {
          from: `${window.location.pathname}${window.location.search}`,
          selectedClassId: selectedClassId || null,
        },
      });
    },
    [navigate, selectedClassId]
  );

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
          `${API_BASE}/teacher/classes/${encodeURIComponent(sectionId)}/units`,
          { headers: authHeaders }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load units");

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

  // ===================== TASKS (REAL from DB) =====================
  const [tasks, setTasks] = useState([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState("");

  const fetchTasksForUnits = useCallback(
    async (unitList) => {
      if (!authHeaders) return;

      const list = Array.isArray(unitList) ? unitList : [];
      const unitIds = list
        .map((u) => u?.unit_id)
        .filter(Boolean)
        .map((x) => String(x));

      // no units => no tasks
      if (unitIds.length === 0) {
        console.log("[TASKS] No units found => clearing tasks");
        setTasks([]);
        setTasksError("");
        setTasksLoading(false);
        return;
      }

      const requestId = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
      const controller = new AbortController();

      console.groupCollapsed(
        `[TASKS][${requestId}] Fetching tasks for units (${unitIds.length})`
      );
      console.log("[TASKS] unitIds:", unitIds);
      console.log("[TASKS] API_BASE:", API_BASE);
      console.log("[TASKS] authHeaders present:", !!authHeaders?.Authorization);
      console.groupEnd();

      try {
        setTasksLoading(true);
        setTasksError("");

        const settled = await Promise.allSettled(
          unitIds.map(async (unitId) => {
            const url = `${API_BASE}/teacher/units/${encodeURIComponent(
              unitId
            )}/tasks`;

            console.log(`[TASKS][${requestId}] GET`, url);

            const res = await fetch(url, {
              headers: authHeaders,
              signal: controller.signal,
            });

            const text = await res.text();
            const data = safeJsonParse(text);

            // Always log server reply for debugging
            if (!res.ok) {
              console.error(
                `[TASKS][${requestId}] ❌ ${res.status} for unit ${unitId}`,
                {
                  url,
                  status: res.status,
                  statusText: res.statusText,
                  bodyPreview:
                    typeof text === "string"
                      ? text.slice(0, 500)
                      : "(no text)",
                  parsed: data,
                }
              );

              // throw so this unit becomes "rejected" in allSettled
              const msg =
                data?.error ||
                (typeof data?.raw === "string" ? data.raw : null) ||
                `Failed to load tasks for unit ${unitId} (${res.status})`;
              throw new Error(msg);
            }

            const unitTasks = Array.isArray(data?.tasks) ? data.tasks : [];

            console.log(
              `[TASKS][${requestId}] ✅ unit ${unitId} tasks:`,
              unitTasks.length
            );

            // normalize + attach color for UI
            return unitTasks.map((t) => ({
              ...t,
              color: taskColor(t),
            }));
          })
        );

        const failures = settled
          .filter((r) => r.status === "rejected")
          .map((r) => r.reason?.message || String(r.reason));

        const successes = settled
          .filter((r) => r.status === "fulfilled")
          .flatMap((r) => (Array.isArray(r.value) ? r.value : []));

        // de-dupe by task_id
        const seen = new Set();
        const deduped = [];
        for (const t of successes) {
          const key = getTaskId(t) ? String(getTaskId(t)) : JSON.stringify(t);
          if (seen.has(key)) continue;
          seen.add(key);
          deduped.push(t);
        }

        // sort soonest first (null due_at last)
        deduped.sort((a, b) => {
          const aMs = a?.due_at
            ? new Date(a.due_at).getTime()
            : Number.POSITIVE_INFINITY;
          const bMs = b?.due_at
            ? new Date(b.due_at).getTime()
            : Number.POSITIVE_INFINITY;
          return aMs - bMs;
        });

        console.groupCollapsed(`[TASKS][${requestId}] Summary`);
        console.log("success task rows:", deduped.length);
        console.log("failed unit calls:", failures.length);
        if (failures.length) console.log("failures:", failures);
        console.groupEnd();

        setTasks(deduped);

        // show a friendly error only if EVERYTHING failed
        if (failures.length && deduped.length === 0) {
          setTasksError(failures[0] || "Failed to load tasks");
        } else {
          setTasksError("");
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        console.error("[TASKS] Failed to load tasks (top-level):", err);
        setTasksError(err?.message || "Failed to load tasks");
        setTasks([]);
      } finally {
        setTasksLoading(false);
      }

      return () => controller.abort();
    },
    [authHeaders]
  );

  // whenever units change (for selected class), refresh tasks from DB
  useEffect(() => {
    if (!authHeaders) return;

    if (!selectedClassId) {
      setTasks([]);
      setTasksError("");
      setTasksLoading(false);
      return;
    }

    fetchTasksForUnits(units);
  }, [authHeaders, selectedClassId, units, fetchTasksForUnits]);

  const upcomingCount = tasks.length;

  /* =========================================================
     ✅ ADD TASK DUE DATES INTO CALENDAR EVENTS (NO BREAKING)
     - We keep server events exactly as-is.
     - We create "task events" for tasks that have due_at in this visible month.
     - We merge them into a single eventsByDay map that DashboardGrid already uses.
     ========================================================= */
  const taskEventsByDay = useMemo(() => {
    const map = {};
    const list = Array.isArray(tasks) ? tasks : [];

    for (const t of list) {
      const due = t?.due_at ? new Date(t.due_at) : null;
      if (!due || isNaN(due.getTime())) continue;

      // only show on the current visible month grid
      if (due.getFullYear() !== year || due.getMonth() !== month) continue;

      const key = formatKey(due.getFullYear(), due.getMonth(), due.getDate());
      if (!map[key]) map[key] = [];

      const taskId = getTaskId(t);

      map[key].push({
        // keep a predictable id field without assuming DashboardGrid's schema
        event_id: taskId ? `task_${taskId}` : `task_${key}_${map[key].length}`,
        kind: "TASK",
        title:
          t?.title ||
          t?.task_title ||
          t?.name ||
          t?.task_name ||
          "Task Due",
        start_at: t.due_at, // align with existing eventsByDay logic (uses start_at)
        color: t?.color || taskColor(t),
        // include original task so downstream UI can use it if needed
        task: t,
        // keep due_at too (harmless)
        due_at: t.due_at,
      });
    }

    return map;
  }, [tasks, year, month]);

  const calendarEventsByDay = useMemo(() => {
    // merge without mutating the original map
    const merged = { ...(eventsByDay || {}) };

    Object.entries(taskEventsByDay || {}).forEach(([key, taskEvts]) => {
      if (!merged[key]) merged[key] = [];
      // server events first, then tasks (so tasks don't hide announcements)
      merged[key] = [
        ...merged[key],
        ...(Array.isArray(taskEvts) ? taskEvts : []),
      ];
    });

    return merged;
  }, [eventsByDay, taskEventsByDay]);

  // ===================== SCHOOL EVENT DIALOG =====================
  const [openEventDialog, setOpenEventDialog] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState(null);

  const closeEventDialog = () => {
    setOpenEventDialog(false);
    setSelectedEvent(null);
  };

  // ===================== CALENDAR EVENT CLICK (TASK => VIEW, EVENT => DIALOG) =====================
  const handleCalendarEventClick = useCallback(
    (evt) => {
      if (!evt) return;

      const isTask = evt?.kind === "TASK" || !!evt?.task;

      // ✅ Task event -> open task view page (same UX as Upcoming Tasks "View")
      if (isTask) {
        const taskId = getTaskId(evt.task) || getTaskId(evt);
        if (taskId) {
          navigate(`/teacher/tasks/${encodeURIComponent(taskId)}`);
          return;
        }
      }

      // ✅ School event -> open full detail dialog (description is already in payload)
      setSelectedEvent(evt);
      setOpenEventDialog(true);
    },
    [navigate]
  );

  // ===================== TIMETABLE DATA =====================
  const [timetableSlots, setTimetableSlots] = useState([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState("");
  const [timetableLoaded, setTimetableLoaded] = useState(false);
  const [timetableAcademicYear, setTimetableAcademicYear] = useState(null);
  const [timetableTermNumber, setTimetableTermNumber] = useState(null);

  const fetchTimetable = useCallback(async () => {
    if (!authHeaders) return;
    try {
      setTimetableLoading(true);
      setTimetableError("");
      const res = await fetch(`${API_BASE}/teacher/timetable`, {
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load timetable");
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
  }, [authHeaders]);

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
      navigate("/teacher/classes");
      setActiveView("classes");
      setSelectedClassId(slot.section_id);
      const todayIso = new Date().toISOString().slice(0, 10);
      setAttendanceDate(todayIso);
    },
    [navigate, setAttendanceDate]
  );

  // ===================== VIEW CHANGE HANDLERS =====================
  const handleViewChange = (view) => {
    setActiveView(view);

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

    if (view === "classes" && !classesLoaded) fetchClasses();
  };

  const handleSelectClass = (sectionId) => {
    setSelectedClassId(sectionId);
    setActiveView("classes");
    navigate("/teacher/classes");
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

  // ===================== HEADER SEARCH HANDLERS =====================
  const handleHeaderSearchChange = (e) => {
    setHeaderSearch(e.target.value);
  };

  // ✅ NO DIALOG:
  // - Search
  // - if one match => open profile
  // - if many => go to /teacher/students/search?q=...
  const handleHeaderSearchSubmit = async (q) => {
    const term = (q || "").trim();
    setHeaderSearch(term);

    if (!term) {
      setStudentSearchResults([]);
      return;
    }

    // load results in memory first (fast UX)
    await searchStudents({ q: term, limit: 25 });

    // decide action based on results (after hook updates)
    queueMicrotask(() => {
      const results = Array.isArray(studentSearchResults)
        ? studentSearchResults
        : [];

      if (results.length === 1) {
        const s = results[0];
        const sid = s.student_id || s.id || s.studentId;
        if (sid) {
          goStudentProfile(sid);
          return;
        }
      }

      // many (or zero) => go to search page (no dialog)
      navigate(`/teacher/students/search?q=${encodeURIComponent(term)}`, {
        state: { seededResults: results },
      });
    });
  };

  // fallback if hook updates after submit: useEffect to auto-open if exactly 1
  useEffect(() => {
    const term = (headerSearch || "").trim();
    if (!term) return;
    if (!Array.isArray(studentSearchResults)) return;
    if (studentSearchLoading) return;
    if (studentSearchError) return;

    if (studentSearchResults.length === 1) {
      const s = studentSearchResults[0];
      const sid = s.student_id || s.id || s.studentId;
      if (sid) {
        goStudentProfile(sid);
      }
    }
  }, [
    headerSearch,
    studentSearchResults,
    studentSearchLoading,
    studentSearchError,
    goStudentProfile,
  ]);

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
      }}
    >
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
        searchValue={headerSearch}
        onSearchChange={handleHeaderSearchChange}
        onSearchSubmit={handleHeaderSearchSubmit}
      />

      <Toolbar />

      <Box sx={{ flexGrow: 1, display: "flex", alignItems: "stretch", pb: 3 }}>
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

        <Box
          sx={{
            flexGrow: 1,
            px: { xs: 2.5, md: 4 },
            pt: { xs: 2, md: 3 },
            pb: 4,
          }}
        >
          <Box sx={{ maxWidth: 1200, mx: "auto" }}>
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

                {/* Optional: show search loading/errors inline (no dialog) */}
                {studentSearchLoading && (
                  <Box
                    sx={{
                      mt: 1,
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                    }}
                  >
                    <CircularProgress size={16} />
                    <Typography
                      variant="caption"
                      sx={{ color: "text.secondary" }}
                    >
                      Searching students…
                    </Typography>
                  </Box>
                )}
                {!studentSearchLoading && studentSearchError && (
                  <Typography
                    variant="caption"
                    sx={{
                      color: "error.main",
                      display: "block",
                      mt: 1,
                    }}
                  >
                    {studentSearchError}
                  </Typography>
                )}

                {/* Tasks load state (no placeholders) */}
                {selectedClassId && tasksLoading && (
                  <Box
                    sx={{
                      mt: 1,
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                    }}
                  >
                    <CircularProgress size={16} />
                    <Typography
                      variant="caption"
                      sx={{ color: "text.secondary" }}
                    >
                      Loading tasks…
                    </Typography>
                  </Box>
                )}
                {selectedClassId && !tasksLoading && tasksError && (
                  <Typography
                    variant="caption"
                    sx={{
                      color: "error.main",
                      display: "block",
                      mt: 1,
                    }}
                  >
                    {tasksError}
                  </Typography>
                )}
              </Box>
            </Box>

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
                sx={{ borderRadius: 999, fontSize: 13, px: 1 }}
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
                disabled={!selectedClassId}
                onClick={() => {
                  // Full-page task creation (no dialog), pre-seeded with current class + units
                  navigate("/teacher/tasks/new", {
                    state: {
                      selectedClassId,
                      selectedSection,
                      classes,
                      classesLoading,
                      classesError,
                      units,
                    },
                  });
                }}
              >
                Create New Task
              </Button>
            </Box>

            {(activeView === "dashboard" || activeView === "calendar") && (
              <DashboardGrid
                today={today}
                year={year}
                month={month}
                calendarDays={calendarDays}
                eventsByDay={calendarEventsByDay} // ✅ includes task due dates as events
                loadingEvents={loadingEvents}
                tasks={tasks}
                upcomingCount={upcomingCount}
                onTaskView={(task) => {
                  const taskId = getTaskId(task);
                  if (!taskId) return;
                  navigate(`/teacher/tasks/${encodeURIComponent(taskId)}`);
                }}
                onEventClick={handleCalendarEventClick} // ✅ now handles TASK + SCHOOL EVENT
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
                onGoToUnits={() => handleViewChange("units")}
                authHeaders={authHeaders}
                onUnitsChanged={() =>
                  selectedClassId && fetchUnitsForClass(selectedClassId)
                }
                onStudentClick={(row) => goStudentProfile(row)}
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
                onGoToUnits={() => handleViewChange("units")}
                authHeaders={authHeaders}
                onUnitsChanged={() =>
                  selectedClassId && fetchUnitsForClass(selectedClassId)
                }
                onStudentClick={(row) => goStudentProfile(row)}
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
                onStudentClick={(row) => goStudentProfile(row)}
              />
            )}
          </Box>
        </Box>
      </Box>

      {/* ✅ SCHOOL EVENT DETAILS DIALOG (description already in API payload) */}
      <Dialog
        open={openEventDialog}
        onClose={closeEventDialog}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle sx={{ pr: 6 }}>
          <Typography sx={{ fontWeight: 800, fontSize: 16 }} noWrap>
            {selectedEvent?.title || "School Event"}
          </Typography>

          <IconButton
            onClick={closeEventDialog}
            aria-label="Close"
            sx={{ position: "absolute", right: 10, top: 10 }}
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers>
          <Stack spacing={1.25}>
            <Box>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                When
              </Typography>
              <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
                {fmtDateTime(selectedEvent?.start_at)}{" "}
                {selectedEvent?.end_at ? `→ ${fmtDateTime(selectedEvent?.end_at)}` : ""}
              </Typography>
            </Box>

            <Box>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Audience
              </Typography>
              <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
                {fmtAudience(selectedEvent?.audience_type, selectedEvent?.year_levels)}
              </Typography>
            </Box>

            {selectedEvent?.location ? (
              <Box>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  Location
                </Typography>
                <Typography sx={{ fontWeight: 600, fontSize: 14 }}>
                  {selectedEvent.location}
                </Typography>
              </Box>
            ) : null}

            <Divider />

            <Box>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Description
              </Typography>
              <Typography
                sx={{
                  mt: 0.75,
                  fontSize: 14,
                  whiteSpace: "pre-wrap",
                  lineHeight: 1.55,
                }}
              >
                {selectedEvent?.description?.trim?.()
                  ? selectedEvent.description
                  : "No description provided."}
              </Typography>
            </Box>
          </Stack>
        </DialogContent>

        <DialogActions sx={{ px: 2, py: 1.25 }}>
          <Button onClick={closeEventDialog} variant="contained" sx={{ borderRadius: 999 }}>
            Close
          </Button>
        </DialogActions>
      </Dialog>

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
