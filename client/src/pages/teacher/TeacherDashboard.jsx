import { clearDemoSession } from "../../utils/demo";
// C:\Users\otunb\openacademy\client\src\pages\teacher\TeacherDashboard.jsx
import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
} from "react";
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
  Paper,
} from "@mui/material";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import CloseIcon from "@mui/icons-material/Close";

import { useAuth } from "react-oidc-context";
import { useNavigate, useLocation } from "react-router-dom";

import TeacherMessagesView from "./TeacherMessagesView";

import {
  DashboardGrid,
  ClassesView,
  TimetableView,
  AttendanceView,
} from "./TeacherDashboardViews";

import TeacherTopBar from "../../components/TeacherTopBar";
import TeacherSidebar from "../../components/TeacherSidebar";
import { useTeacherAttendance } from "./useTeacherAttendance.jsx";
import { API_BASE } from "../../utils/api";

const BRAND_NAME = "SkoolHarbor";
//const API_BASE = process.env.REACT_APP_API_URL || "";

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
  const location = useLocation();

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

  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

useEffect(() => {
  let cancelled = false;
  const run = async () => {
    try {
      if (!authHeaders?.Authorization) return;
      const res = await fetch(`${API_BASE}/teacher/messages/unread-count`, {
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
        },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!cancelled) setUnreadMessagesCount(Number(data?.count || 0));
    } catch (e) {
      // ignore (do not break dashboard)
    }
  };
  run();
  return () => {
    cancelled = true;
  };
}, [authHeaders]);



  // LOGOUT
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

useEffect(() => {
  const path = location?.pathname || "";
  if (path.includes("/teacher/messages")) setActiveView("messages");
}, [location]);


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
        if (!res.ok)
          throw new Error(data.error || "Failed to load class detail");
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

  // ===================== UNITS DATA (SELECTED CLASS ONLY) =====================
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

  // ===================== TASKS (SELECTED CLASS ONLY - for Class Overview) =====================
  const [classTasks, setClassTasks] = useState([]);
  const [classTasksLoading, setClassTasksLoading] = useState(false);
  const [classTasksError, setClassTasksError] = useState("");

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
        console.log("[CLASS_TASKS] No units found => clearing classTasks");
        setClassTasks([]);
        setClassTasksError("");
        setClassTasksLoading(false);
        return;
      }

      const requestId = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
      const controller = new AbortController();

      console.groupCollapsed(
        `[CLASS_TASKS][${requestId}] Fetching tasks for units (${unitIds.length})`
      );
      console.log("[CLASS_TASKS] unitIds:", unitIds);
      console.log("[CLASS_TASKS] API_BASE:", API_BASE);
      console.log(
        "[CLASS_TASKS] authHeaders present:",
        !!authHeaders?.Authorization
      );
      console.groupEnd();

      try {
        setClassTasksLoading(true);
        setClassTasksError("");

        const settled = await Promise.allSettled(
          unitIds.map(async (unitId) => {
            const url = `${API_BASE}/teacher/units/${encodeURIComponent(
              unitId
            )}/tasks`;

            console.log(`[CLASS_TASKS][${requestId}] GET`, url);

            const res = await fetch(url, {
              headers: authHeaders,
              signal: controller.signal,
            });

            const text = await res.text();
            const data = safeJsonParse(text);

            if (!res.ok) {
              console.error(
                `[CLASS_TASKS][${requestId}] ❌ ${res.status} for unit ${unitId}`,
                {
                  url,
                  status: res.status,
                  statusText: res.statusText,
                  bodyPreview:
                    typeof text === "string" ? text.slice(0, 500) : "(no text)",
                  parsed: data,
                }
              );

              const msg =
                data?.error ||
                (typeof data?.raw === "string" ? data.raw : null) ||
                `Failed to load tasks for unit ${unitId} (${res.status})`;
              throw new Error(msg);
            }

            const unitTasks = Array.isArray(data?.tasks) ? data.tasks : [];

            console.log(
              `[CLASS_TASKS][${requestId}] ✅ unit ${unitId} tasks:`,
              unitTasks.length
            );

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

        console.groupCollapsed(`[CLASS_TASKS][${requestId}] Summary`);
        console.log("success task rows:", deduped.length);
        console.log("failed unit calls:", failures.length);
        if (failures.length) console.log("failures:", failures);
        console.groupEnd();

        setClassTasks(deduped);

        // show a friendly error only if EVERYTHING failed
        if (failures.length && deduped.length === 0) {
          setClassTasksError(failures[0] || "Failed to load tasks");
        } else {
          setClassTasksError("");
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        console.error("[CLASS_TASKS] Failed to load tasks (top-level):", err);
        setClassTasksError(err?.message || "Failed to load tasks");
        setClassTasks([]);
      } finally {
        setClassTasksLoading(false);
      }

      return () => controller.abort();
    },
    [authHeaders]
  );

  // whenever units change (for selected class), refresh tasks from DB
  useEffect(() => {
    if (!authHeaders) return;

    if (!selectedClassId) {
      setClassTasks([]);
      setClassTasksError("");
      setClassTasksLoading(false);
      return;
    }

    fetchTasksForUnits(units);
  }, [authHeaders, selectedClassId, units, fetchTasksForUnits]);

  // ===================== TASKS (ALL CLASSES - for DASHBOARD CALENDAR + UPCOMING/PAST) =====================
  const [dashboardTasks, setDashboardTasks] = useState([]);
  const [dashboardTasksLoading, setDashboardTasksLoading] = useState(false);
  const [dashboardTasksError, setDashboardTasksError] = useState("");

  // fetch units for a section WITHOUT touching selected-class units state
  const fetchUnitsRaw = useCallback(
    async (sectionId, signal) => {
      const url = `${API_BASE}/teacher/classes/${encodeURIComponent(
        sectionId
      )}/units`;
      const res = await fetch(url, { headers: authHeaders, signal });
      const text = await res.text();
      const data = safeJsonParse(text);

      if (!res.ok) {
        const msg =
          data?.error ||
          (typeof data?.raw === "string" ? data.raw : null) ||
          `Failed to load units (${res.status})`;
        throw new Error(msg);
      }

      return Array.isArray(data?.units) ? data.units : [];
    },
    [authHeaders]
  );

  const fetchTasksForUnitIdsRaw = useCallback(
    async (unitIds, signal, requestId = "DASH") => {
      const ids = Array.isArray(unitIds)
        ? unitIds.map(String).filter(Boolean)
        : [];

      if (ids.length === 0) return { tasks: [], failures: [] };

      const settled = await Promise.allSettled(
        ids.map(async (unitId) => {
          const url = `${API_BASE}/teacher/units/${encodeURIComponent(
            unitId
          )}/tasks`;

          const res = await fetch(url, { headers: authHeaders, signal });
          const text = await res.text();
          const data = safeJsonParse(text);

          if (!res.ok) {
            console.error(
              `[DASH_TASKS][${requestId}] ❌ ${res.status} for unit ${unitId}`,
              {
                url,
                status: res.status,
                statusText: res.statusText,
                bodyPreview:
                  typeof text === "string" ? text.slice(0, 500) : "(no text)",
                parsed: data,
              }
            );
            const msg =
              data?.error ||
              (typeof data?.raw === "string" ? data.raw : null) ||
              `Failed to load tasks for unit ${unitId} (${res.status})`;
            throw new Error(msg);
          }

          const unitTasks = Array.isArray(data?.tasks) ? data.tasks : [];
          return unitTasks.map((t) => ({ ...t, color: taskColor(t) }));
        })
      );

      const failures = settled
        .filter((r) => r.status === "rejected")
        .map((r) => r.reason?.message || String(r.reason));

      const successes = settled
        .filter((r) => r.status === "fulfilled")
        .flatMap((r) => (Array.isArray(r.value) ? r.value : []));

      return { tasks: successes, failures };
    },
    [authHeaders]
  );

  const fetchDashboardTasksForAllClasses = useCallback(async () => {
    if (!authHeaders) return;

    const classList = Array.isArray(classes) ? classes : [];
    const sectionIds = classList
      .map((c) => c?.section_id || c?.id || c?.sectionId)
      .filter(Boolean)
      .map(String);

    // no classes => empty dashboard tasks
    if (sectionIds.length === 0) {
      setDashboardTasks([]);
      setDashboardTasksError("");
      setDashboardTasksLoading(false);
      return;
    }

    const requestId = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const controller = new AbortController();

    console.groupCollapsed(
      `[DASH_TASKS][${requestId}] Fetching tasks for ALL classes (${sectionIds.length})`
    );
    console.log("[DASH_TASKS] sectionIds:", sectionIds);
    console.groupEnd();

    try {
      setDashboardTasksLoading(true);
      setDashboardTasksError("");

      // 1) Fetch all units for all classes (in parallel, settle)
      const unitsSettled = await Promise.allSettled(
        sectionIds.map(async (sid) => {
          const units = await fetchUnitsRaw(sid, controller.signal);
          return { sectionId: sid, units };
        })
      );

      const unitFailures = unitsSettled
        .filter((r) => r.status === "rejected")
        .map((r) => r.reason?.message || String(r.reason));

      const unitsByClass = unitsSettled
        .filter((r) => r.status === "fulfilled")
        .map((r) => r.value);

      // collect unitIds
      const unitIds = unitsByClass
        .flatMap((x) => (Array.isArray(x?.units) ? x.units : []))
        .map((u) => u?.unit_id)
        .filter(Boolean)
        .map(String);

      // de-dupe unitIds
      const unitIdSet = new Set(unitIds);
      const dedupUnitIds = Array.from(unitIdSet);

      console.groupCollapsed(`[DASH_TASKS][${requestId}] Units Summary`);
      console.log("classes units fetched:", unitsByClass.length);
      console.log("unitIds (deduped):", dedupUnitIds.length);
      if (unitFailures.length) console.log("unitFailures:", unitFailures);
      console.groupEnd();

      // 2) Fetch tasks for all unitIds (parallel, settle)
      const { tasks: rawTasks, failures: taskFailures } =
        await fetchTasksForUnitIdsRaw(
          dedupUnitIds,
          controller.signal,
          requestId
        );

      // 3) De-dupe tasks by task_id and sort
      const seen = new Set();
      const deduped = [];
      for (const t of rawTasks) {
        const key = getTaskId(t) ? String(getTaskId(t)) : JSON.stringify(t);
        if (seen.has(key)) continue;
        seen.add(key);
        deduped.push(t);
      }

      deduped.sort((a, b) => {
        const aMs = a?.due_at
          ? new Date(a.due_at).getTime()
          : Number.POSITIVE_INFINITY;
        const bMs = b?.due_at
          ? new Date(b.due_at).getTime()
          : Number.POSITIVE_INFINITY;
        return aMs - bMs;
      });

      console.groupCollapsed(`[DASH_TASKS][${requestId}] Final Summary`);
      console.log("dashboard tasks:", deduped.length);
      console.log("taskFailures:", taskFailures.length);
      console.groupEnd();

      setDashboardTasks(deduped);

      // Only show a friendly error if EVERYTHING failed
      if (
        deduped.length === 0 &&
        (unitFailures.length || taskFailures.length)
      ) {
        setDashboardTasksError(
          unitFailures[0] || taskFailures[0] || "Failed to load dashboard tasks"
        );
      } else {
        setDashboardTasksError("");
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      console.error("[DASH_TASKS] Failed to load dashboard tasks:", err);
      setDashboardTasksError(err?.message || "Failed to load dashboard tasks");
      setDashboardTasks([]);
    } finally {
      setDashboardTasksLoading(false);
    }

    return () => controller.abort();
  }, [authHeaders, classes, fetchUnitsRaw, fetchTasksForUnitIdsRaw]);

  // ✅ keep dashboard tasks always based on ALL classes, independent of selectedClassId
  useEffect(() => {
    if (!authHeaders) return;
    if (!classesLoaded) return;

    fetchDashboardTasksForAllClasses();
  }, [authHeaders, classesLoaded, classes, fetchDashboardTasksForAllClasses]);

  // count shown in top bar should reflect ALL classes on dashboard
  const upcomingCount = dashboardTasks.length;

  /* =========================================================
     ✅ ADD TASK DUE DATES INTO CALENDAR EVENTS (NO BREAKING)
     ========================================================= */
  const taskEventsByDay = useMemo(() => {
    const map = {};
    const list = Array.isArray(dashboardTasks) ? dashboardTasks : [];

    for (const t of list) {
      const due = t?.due_at ? new Date(t.due_at) : null;
      if (!due || isNaN(due.getTime())) continue;

      // only show on the current visible month grid
      if (due.getFullYear() !== year || due.getMonth() !== month) continue;

      const key = formatKey(due.getFullYear(), due.getMonth(), due.getDate());
      if (!map[key]) map[key] = [];

      const taskId = getTaskId(t);

      map[key].push({
        event_id: taskId ? `task_${taskId}` : `task_${key}_${map[key].length}`,
        kind: "TASK",
        title:
          t?.title || t?.task_title || t?.name || t?.task_name || "Task Due",
        start_at: t.due_at,
        color: t?.color || taskColor(t),
        task: t,
        due_at: t.due_at,
      });
    }

    return map;
  }, [dashboardTasks, year, month]);

  const calendarEventsByDay = useMemo(() => {
    const merged = { ...(eventsByDay || {}) };

    Object.entries(taskEventsByDay || {}).forEach(([key, taskEvts]) => {
      if (!merged[key]) merged[key] = [];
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

      if (isTask) {
        const taskId = getTaskId(evt.task) || getTaskId(evt);
        if (taskId) {
          navigate(`/teacher/tasks/${encodeURIComponent(taskId)}`);
          return;
        }
      }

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

  const handleHeaderSearchSubmit = async (q) => {
    const term = (q || "").trim();
    setHeaderSearch(term);

    if (!term) {
      setStudentSearchResults([]);
      return;
    }

    await searchStudents({ q: term, limit: 25 });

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

      navigate(`/teacher/students/search?q=${encodeURIComponent(term)}`, {
        state: { seededResults: results },
      });
    });
  };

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

  // 2025-feel button style (no behavior changes)
  const pillBtnSx = {
    borderRadius: 999,
    px: 2.4,
    height: 40,
    fontSize: 13,
    fontWeight: 700,
    letterSpacing: 0.2,
    textTransform: "none",
    "&.MuiButton-outlined": {
      backgroundColor: "rgba(255,255,255,0.75)",
      borderColor: "rgba(148,163,184,0.55)",
      "&:hover": {
        backgroundColor: "rgba(255,255,255,0.95)",
        borderColor: "rgba(59,130,246,0.45)",
      },
    },
    "&.MuiButton-contained": {
      boxShadow: "0 8px 20px rgba(2, 6, 23, 0.08)",
    },
  };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        background:
          "linear-gradient(180deg, rgba(241,245,249,1) 0%, rgba(248,250,252,1) 45%, rgba(241,245,249,1) 100%)",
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
                onMessagesClick={() => handleViewChange("messages")}
                unreadMessagesCount={unreadMessagesCount}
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
            minWidth: 0,
            // ✅ slightly roomier on big screens, still safe on mobile
            px: { xs: 2.25, md: 4, xl: 5.5 },
            pt: { xs: 2, md: 3 },
            pb: 4,
          }}
        >
          <Box
            sx={{
              // ✅ no tight clamp; allow wide layouts
              width: "100%",
              mx: "auto",
              maxWidth: { xs: "100%", lg: "100%", xl: 1720 },
            }}
          >
            {/* Header */}
            <Paper
              elevation={0}
              sx={{
                mb: 2.75,
                borderRadius: 4,
                overflow: "hidden",
                border: "1px solid rgba(226,232,240,0.9)",
                background:
                  "linear-gradient(180deg, rgba(255,255,255,0.92) 0%, rgba(248,250,252,0.92) 100%)",
              }}
            >
              <Box
                sx={{
                  px: { xs: 2.25, md: 3 },
                  py: { xs: 2, md: 2.25 },
                }}
              >
                <Stack
                  direction={{ xs: "column", md: "row" }}
                  alignItems={{ xs: "flex-start", md: "center" }}
                  justifyContent="space-between"
                  spacing={2}
                >
                  <Box>
                    <Typography
                      variant="h5"
                      sx={{
                        fontWeight: 900,
                        letterSpacing: -0.3,
                        mb: 0.35,
                        lineHeight: 1.15,
                      }}
                    >
                      Welcome back, {fullName}
                    </Typography>
                    <Typography
                      variant="body2"
                      sx={{
                        color: "text.secondary",
                        fontSize: 13.5,
                        lineHeight: 1.5,
                      }}
                    >
                      Today is{" "}
                      <Box component="span" sx={{ fontWeight: 800 }}>
                        {formattedToday}
                      </Box>
                      .
                    </Typography>

                    {/* Optional: show search loading/errors inline (no dialog) */}
                    {studentSearchLoading && (
                      <Box
                        sx={{
                          mt: 1.1,
                          display: "flex",
                          alignItems: "center",
                          gap: 1,
                        }}
                      >
                        <CircularProgress size={16} />
                        <Typography
                          variant="caption"
                          sx={{ color: "text.secondary", fontSize: 12.5 }}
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
                          mt: 1.1,
                          fontSize: 12.5,
                        }}
                      >
                        {studentSearchError}
                      </Typography>
                    )}

                    {/* ✅ Dashboard tasks load state (ALL classes) */}
                    {(activeView === "dashboard" ||
                      activeView === "calendar") &&
                      dashboardTasksLoading && (
                        <Box
                          sx={{
                            mt: 1.1,
                            display: "flex",
                            alignItems: "center",
                            gap: 1,
                          }}
                        >
                          <CircularProgress size={16} />
                          <Typography
                            variant="caption"
                            sx={{ color: "text.secondary", fontSize: 12.5 }}
                          >
                            Loading tasks across all classes…
                          </Typography>
                        </Box>
                      )}

                    {(activeView === "dashboard" ||
                      activeView === "calendar") &&
                      !dashboardTasksLoading &&
                      dashboardTasksError && (
                        <Typography
                          variant="caption"
                          sx={{
                            color: "error.main",
                            display: "block",
                            mt: 1.1,
                            fontSize: 12.5,
                          }}
                        >
                          {dashboardTasksError}
                        </Typography>
                      )}

                    {/* ✅ Selected class tasks load state (Class Overview only) */}
                    {activeView === "classes" &&
                      selectedClassId &&
                      classTasksLoading && (
                        <Box
                          sx={{
                            mt: 1.1,
                            display: "flex",
                            alignItems: "center",
                            gap: 1,
                          }}
                        >
                          <CircularProgress size={16} />
                          <Typography
                            variant="caption"
                            sx={{ color: "text.secondary", fontSize: 12.5 }}
                          >
                            Loading tasks…
                          </Typography>
                        </Box>
                      )}
                    {activeView === "classes" &&
                      selectedClassId &&
                      !classTasksLoading &&
                      classTasksError && (
                        <Typography
                          variant="caption"
                          sx={{
                            color: "error.main",
                            display: "block",
                            mt: 1.1,
                            fontSize: 12.5,
                          }}
                        >
                          {classTasksError}
                        </Typography>
                      )}
                  </Box>

                  {/* Quick action strip (keeps same behavior) */}
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: { xs: "flex-start", md: "flex-end" },
                      rowGap: 1,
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
                        height: 40,
                        backgroundColor: "rgba(255,255,255,0.75)",
                        borderColor: "rgba(148,163,184,0.55)",
                        "& .MuiChip-label": { fontWeight: 700 },
                      }}
                    />
                  </Stack>
                </Stack>

                <Divider sx={{ my: 2 }} />

                <Box
                  sx={{
                    display: "flex",
                    gap: 1.25,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <Button
                    variant={
                      activeView === "classes" ? "contained" : "outlined"
                    }
                    sx={pillBtnSx}
                    onClick={() => handleViewChange("classes")}
                    disabled={classesLoading || classes.length === 0}
                  >
                    My Classes
                  </Button>
                  <Button
                    variant={
                      activeView === "timetable" ? "contained" : "outlined"
                    }
                    sx={pillBtnSx}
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
                    sx={pillBtnSx}
                    onClick={() => handleViewChange("calendar")}
                  >
                    Calendar
                  </Button>
                  <Button
                    variant={
                      activeView === "attendance" ? "contained" : "outlined"
                    }
                    sx={pillBtnSx}
                    onClick={() => handleViewChange("attendance")}
                    disabled={!selectedClassId}
                  >
                    Attendance
                  </Button>
                  <Button
                    variant={activeView === "units" ? "contained" : "outlined"}
                    sx={pillBtnSx}
                    onClick={() => handleViewChange("units")}
                    disabled={!selectedClassId}
                  >
                    Units
                  </Button>
                  <Button
                    variant="contained"
                    color="success"
                    sx={{
                      ...pillBtnSx,
                      px: 2.7,
                      fontWeight: 900,
                      "&:hover": {
                        boxShadow: "0 10px 26px rgba(2, 6, 23, 0.14)",
                      },
                    }}
                    disabled={!selectedClassId}
                    onClick={() => {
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
              </Box>
            </Paper>

            {/* Main content */}
            {(activeView === "dashboard" || activeView === "calendar") && (
              <Paper
                elevation={0}
                sx={{
                  borderRadius: 4,
                  border: "1px solid rgba(226,232,240,0.95)",
                  backgroundColor: "rgba(255,255,255,0.9)",
                  overflow: "hidden",
                }}
              >
                <Box sx={{ p: { xs: 1.25, md: 2 } }}>
                  <DashboardGrid
                    today={today}
                    year={year}
                    month={month}
                    calendarDays={calendarDays}
                    eventsByDay={calendarEventsByDay} // ✅ includes task due dates across ALL classes
                    loadingEvents={loadingEvents}
                    tasks={dashboardTasks} // ✅ IMPORTANT: ALL classes tasks for the dashboard
                    upcomingCount={upcomingCount}
                    onTaskView={(task) => {
                      const taskId = getTaskId(task);
                      if (!taskId) return;
                      navigate(`/teacher/tasks/${encodeURIComponent(taskId)}`);
                    }}
                    onEventClick={handleCalendarEventClick}
                  />
                </Box>
              </Paper>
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
                tasks={classTasks} // ✅ keep class overview behaving exactly like before
                onGoToAttendance={() => handleViewChange("attendance")}
                onGoToUnits={() => handleViewChange("units")}
                authHeaders={authHeaders}
                onStartMessage={(sectionId) => navigate(`/teacher/messages?compose=1&sectionId=${sectionId}`)}
                onUnitsChanged={() =>
                  selectedClassId && fetchUnitsForClass(selectedClassId)
                }
                onStudentClick={(row) => goStudentProfile(row)}
              />
            )}

            {activeView === "messages" && (
              <TeacherMessagesView
                authHeaders={authHeaders}
                classes={classes}
                onUnreadCountChange={(n) => setUnreadMessagesCount(Number(n || 0))}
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
                tasks={classTasks} // ✅ selected class tasks
                onGoToAttendance={() => handleViewChange("attendance")}
                onGoToUnits={() => handleViewChange("units")}
                authHeaders={authHeaders}
                onStartMessage={(sectionId) => navigate(`/teacher/messages?compose=1&sectionId=${sectionId}`)}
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
          <Typography sx={{ fontWeight: 900, fontSize: 16 }} noWrap>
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
              <Typography sx={{ fontWeight: 700, fontSize: 14 }}>
                {fmtDateTime(selectedEvent?.start_at)}{" "}
                {selectedEvent?.end_at
                  ? `→ ${fmtDateTime(selectedEvent?.end_at)}`
                  : ""}
              </Typography>
            </Box>

            <Box>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Audience
              </Typography>
              <Typography sx={{ fontWeight: 700, fontSize: 14 }}>
                {fmtAudience(
                  selectedEvent?.audience_type,
                  selectedEvent?.year_levels
                )}
              </Typography>
            </Box>

            {selectedEvent?.location ? (
              <Box>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  Location
                </Typography>
                <Typography sx={{ fontWeight: 700, fontSize: 14 }}>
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
                  lineHeight: 1.6,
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
          <Button
            onClick={closeEventDialog}
            variant="contained"
            sx={{ borderRadius: 999, textTransform: "none", fontWeight: 800 }}
          >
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
          backgroundColor: "rgba(255,255,255,0.92)",
        }}
      >
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </Box>
  );
}
