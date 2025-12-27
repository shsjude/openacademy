// C:\Users\otunb\openacademy\client\src\pages\student\StudentDashboard.jsx
import React from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate, useLocation } from "react-router-dom";

import {
  Box,
  Paper,
  Stack,
  Typography,
  CircularProgress,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Chip,
  Toolbar,
  Divider,
} from "@mui/material";

import StudentSidebar from "../../components/StudentSidebar";
import StudentTopBar from "../../components/StudentTopBar";

import {
  StudentCalendarCard,
  StudentTasksCard,
  StudentTimetableCard,
  StudentTimetableView,
  StudentStatsRow,
  StudentClassWorkspace,
} from "./StudentDashboardViews";

const BRAND_NAME = "SkoolHarbor";
const API_BASE =
  (typeof process !== "undefined" &&
    process.env &&
    (process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL)) ||
  "http://localhost:3001";

/* =========================
   HELPERS
   ========================= */
function pad2(n) {
  return String(n).padStart(2, "0");
}
function monthStringFromDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
function isoDateOnly(v) {
  if (!v) return "";
  const s = String(v);
  return s.length >= 10 ? s.slice(0, 10) : s;
}
function taskColorFromType(type) {
  const t = String(type || "")
    .toUpperCase()
    .trim();
  if (t === "SUMMATIVE") return "#7c3aed";
  if (t === "FORMATIVE") return "#2563eb";
  return "#94a3b8";
}
function safeDateMs(x) {
  if (!x) return Number.POSITIVE_INFINITY;
  const ms = new Date(x).getTime();
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}
function buildCalendarDays(year, monthIndex0) {
  const firstDay = new Date(year, monthIndex0, 1);
  const lastDay = new Date(year, monthIndex0 + 1, 0);

  const days = [];
  const offset = firstDay.getDay(); // Sun=0
  for (let i = 0; i < offset; i++) days.push(null);
  for (let d = 1; d <= lastDay.getDate(); d++) days.push(d);

  return { firstDay, lastDay, days };
}
function getBearerToken(auth) {
  const u = auth?.user || null;
  return (
    (u && typeof u.id_token === "string" && u.id_token) ||
    (u && typeof u.access_token === "string" && u.access_token) ||
    ""
  );
}

/**
 * Attempts to extract a URL from a JSON response in many possible shapes.
 */
function extractPdfUrlFromJson(data) {
  if (!data) return "";
  if (typeof data === "string") return data;

  const direct =
    data.url ||
    data.pdf_url ||
    data.signed_url ||
    data.download_url ||
    data.view_url ||
    data.presigned_url ||
    data.href ||
    "";

  if (direct) return String(direct);

  const nested =
    data.pdf?.url ||
    data.pdf?.signed_url ||
    data.pdf?.pdf_url ||
    data.latest_pdf?.url ||
    data.latest_pdf?.signed_url ||
    data.latestPdf?.url ||
    data.latestPdf?.signed_url ||
    "";

  return nested ? String(nested) : "";
}

/**
 * Fetches either:
 * - JSON that contains a signed URL
 * - OR raw application/pdf bytes (we create a blob URL)
 */
async function fetchPdfSmart(url, headers) {
  const res = await fetch(url, { headers, cache: "no-store" });

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const cd = res.headers.get("content-disposition") || "";

  let filename = "";
  try {
    const m =
      cd.match(/filename\*=UTF-8''([^;]+)$/i) ||
      cd.match(/filename="?([^"]+)"?/i);
    if (m && m[1]) filename = decodeURIComponent(m[1]);
  } catch (_) {}

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return { ok: false, status: res.status, error: text || res.statusText };
  }

  if (contentType.includes("application/pdf")) {
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    return {
      ok: true,
      kind: "blob",
      url: blobUrl,
      filename: filename || "unit-plan.pdf",
      meta: { contentType },
    };
  }

  const text = await res.text().catch(() => "");
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  const extracted = extractPdfUrlFromJson(data) || "";

  if (extracted) {
    return {
      ok: true,
      kind: "url",
      url: extracted,
      filename: filename || data?.filename || data?.name || "unit-plan.pdf",
      meta: data || null,
    };
  }

  return {
    ok: true,
    kind: "unknown",
    url: "",
    filename: filename || "unit-plan.pdf",
    meta: data || { raw: text },
  };
}

/**
 * From /student/classes/:sectionId/unit-plan response,
 * pick the "best" unit that has a PDF url (prefer most recently modified).
 */
function pickBestPdfFromSectionUnitPlan(data) {
  const units = Array.isArray(data?.units) ? data.units : [];
  const withPdf = units
    .map((u) => {
      const url = u?.pdf?.url ? String(u.pdf.url) : "";
      if (!url) return null;

      const lastModified =
        u?.pdf?.last_modified || u?.pdf?.lastModified || null;
      const size = u?.pdf?.size ?? null;

      return {
        unit_id: u?.unit_id ? String(u.unit_id) : "",
        title: String(u?.title || "Unit Plan"),
        url,
        key: u?.pdf?.key || null,
        last_modified: lastModified,
        size,
        content_type:
          u?.pdf?.content_type || u?.pdf?.contentType || "application/pdf",
      };
    })
    .filter(Boolean);

  if (!withPdf.length) return null;

  withPdf.sort((a, b) => {
    const am = a?.last_modified ? new Date(a.last_modified).getTime() : 0;
    const bm = b?.last_modified ? new Date(b.last_modified).getTime() : 0;
    return bm - am;
  });

  return withPdf[0] || null;
}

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

/* =========================
   EVENT DISPLAY HELPERS
   ========================= */
function getEventTitle(evt) {
  return (
    String(
      evt?.title ||
        evt?.name ||
        evt?.event_title ||
        evt?.summary ||
        evt?.subject ||
        "School event"
    ).trim() || "School event"
  );
}

function getEventDescription(evt) {
  const d =
    evt?.description ??
    evt?.details ??
    evt?.body ??
    evt?.notes ??
    evt?.message ??
    evt?.content ??
    "";
  if (d == null) return "";
  return String(d);
}

function getEventAudienceLabel(evt) {
  const a =
    evt?.audience_type || evt?.audience || evt?.visibility || evt?.scope || "";
  const s = String(a || "").trim();
  if (!s) return "School";
  return s.replace(/_/g, " ");
}

// ✅ better "When" line: Wed, Dec 17, 2025, 12:56 AM → Wed, Dec 17, 2025, 06:56 AM
function getEventWhenLine(evt) {
  const start =
    evt?.start_date ||
    evt?.startDate ||
    evt?.starts_at ||
    evt?.start_at ||
    evt?.start ||
    evt?.date ||
    evt?.event_date ||
    "";

  const end =
    evt?.end_date ||
    evt?.endDate ||
    evt?.ends_at ||
    evt?.end_at ||
    evt?.end ||
    "";

  const s = start ? new Date(start) : null;
  const e = end ? new Date(end) : null;

  const validS = s && Number.isFinite(s.getTime());
  const validE = e && Number.isFinite(e.getTime());

  if (!validS && !validE) return "—";

  const fmtDateTime = (d) =>
    d.toLocaleString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });

  const fmtTime = (d) =>
    d.toLocaleString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });

  // If both exist and same day, show full start, and only time for end
  if (validS && validE) {
    const sameDay =
      s.getFullYear() === e.getFullYear() &&
      s.getMonth() === e.getMonth() &&
      s.getDate() === e.getDate();

    if (sameDay) {
      return `${fmtDateTime(s)} \u2192 ${fmtTime(e)}`;
    }
    return `${fmtDateTime(s)} \u2192 ${fmtDateTime(e)}`;
  }

  if (validS) return fmtDateTime(s);
  return fmtDateTime(e);
}

export default function StudentDashboard() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const token = getBearerToken(auth);

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "Student";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  // ✅ AVATAR (same pattern as TeacherDashboard)
  const [avatarUrl, setAvatarUrl] = React.useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const fileInputRef = React.useRef(null);

  const handleAvatarClick = React.useCallback(() => {
    if (fileInputRef.current && !uploadingAvatar) {
      fileInputRef.current.click();
    }
  }, [uploadingAvatar]);

  const handleAvatarSelected = React.useCallback(
    async (event) => {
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

        const bearer =
          (auth?.user &&
            typeof auth.user.id_token === "string" &&
            auth.user.id_token) ||
          (auth?.user &&
            typeof auth.user.access_token === "string" &&
            auth.user.access_token) ||
          "";

        if (!bearer) {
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
            Authorization: `Bearer ${bearer}`,
          },
          body: formData,
        });

        const data = await res.json().catch(() => ({}));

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
        console.error("[StudentDashboard] Avatar upload failed:", err);
        alert(err?.message || "Failed to upload avatar");
      } finally {
        setUploadingAvatar(false);
        event.target.value = "";
      }
    },
    [auth, appUser]
  );

  const [month, setMonth] = React.useState(() =>
    monthStringFromDate(new Date())
  );

  // sidebar state
  const [mobileOpen, setMobileOpen] = React.useState(false);

  // views
  const [activeView, setActiveView] = React.useState("dashboard"); // dashboard | class | timetable
  const [selectedClassId, setSelectedClassId] = React.useState(null);
  const [selectedSection, setSelectedSection] = React.useState(null);

  /**
   * ✅ Forces the class workspace to "go home" (overview) every time a class is picked
   * by remounting StudentClassWorkspace via a changing key.
   */
  const [classWorkspaceNonce, setClassWorkspaceNonce] = React.useState(0);

  // Block times
  const [blockTimes] = React.useState(() => {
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
      console.warn(
        "[StudentDashboard] Failed to load block times from localStorage",
        e
      );
    }
    return DEFAULT_BLOCK_TIMES;
  });

  // derived calendar
  const [year, monthIndex0] = React.useMemo(() => {
    const [y, m] = String(month || "").split("-");
    const yy = parseInt(y, 10);
    const mm = parseInt(m, 10);
    return [
      Number.isFinite(yy) ? yy : new Date().getFullYear(),
      Number.isFinite(mm)
        ? Math.max(1, Math.min(12, mm)) - 1
        : new Date().getMonth(),
    ];
  }, [month]);

  const { days: calendarDays } = React.useMemo(
    () => buildCalendarDays(year, monthIndex0),
    [year, monthIndex0]
  );

  const authHeaders = React.useMemo(() => {
    if (!token) return null;
    return { Authorization: `Bearer ${token}` };
  }, [token]);

  // dashboard payload
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [meta, setMeta] = React.useState({
    month: "",
    academic_year: "",
    term_number: null,
  });
  const [eventsByDay, setEventsByDay] = React.useState({});
  const [tasks, setTasks] = React.useState([]);
  const [timetableItems, setTimetableItems] = React.useState([]);

  // sidebar classes payload
  const [classes, setClasses] = React.useState([]);
  const [classesLoading, setClassesLoading] = React.useState(false);
  const [classesError, setClassesError] = React.useState("");

  // class workspace (unit plan + resources)
  const [classWorkspaceLoading, setClassWorkspaceLoading] =
    React.useState(false);
  const [classWorkspaceError, setClassWorkspaceError] = React.useState("");
  const [classUnitPlan, setClassUnitPlan] = React.useState(null);
  const [classUnitPlanPdf, setClassUnitPlanPdf] = React.useState(null);
  const [classResources, setClassResources] = React.useState([]);

  // keep track of blob URLs so we can revoke them
  const lastBlobUrlRef = React.useRef("");

  // fallback dialog (task) — keep but remove debug JSON
  const [taskDialogOpen, setTaskDialogOpen] = React.useState(false);
  const [taskDialogTask, setTaskDialogTask] = React.useState(null);

  const closeTaskDialog = () => {
    setTaskDialogOpen(false);
    setTaskDialogTask(null);
  };

  // ✅ school event dialog
  const [eventDialogOpen, setEventDialogOpen] = React.useState(false);
  const [eventDialogEvent, setEventDialogEvent] = React.useState(null);

  const closeEventDialog = React.useCallback(() => {
    setEventDialogOpen(false);
    setEventDialogEvent(null);
  }, []);

  // ✅ normalize tasks payload
  const normalizedTasks = React.useMemo(() => {
    const list = Array.isArray(tasks) ? tasks : [];
    const normalized = list
      .map((t) => {
        const id = String(t?.task_id ?? t?.id ?? t?._task_id ?? "");
        const title =
          String(t?.title || t?._title || "").trim() || "Untitled task";
        const type = String(t?.type || t?._type || "")
          .toUpperCase()
          .trim();
        const dueRaw = t?.due_at ?? t?._due ?? "";
        const due = isoDateOnly(dueRaw);
        const color = t?.color || t?._color || taskColorFromType(type);
        return {
          ...t,
          _task_id: id,
          _title: title,
          _type: type,
          _due: due,
          _color: color,
        };
      })
      .filter((t) => t._task_id);

    console.log("[StudentDashboard] normalizedTasks", {
      rawCount: list.length,
      normalizedCount: normalized.length,
      sample: normalized.slice(0, 3),
    });

    return normalized;
  }, [tasks]);

  const dueDaySet = React.useMemo(() => {
    const s = new Set();
    normalizedTasks.forEach((t) => {
      if (t?._due) s.add(t._due);
    });
    console.log("[StudentDashboard] dueDaySet", {
      size: s.size,
      sample: Array.from(s).slice(0, 10),
    });
    return s;
  }, [normalizedTasks]);

  // ✅ Split month tasks into Upcoming vs Past (date-only)
  const todayISO = React.useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }, []);

  const upcomingTasks = React.useMemo(() => {
    const list = [...normalizedTasks];
    list.sort((a, b) => safeDateMs(a._due) - safeDateMs(b._due));
    // upcoming = due today or in future, OR missing due
    const upcoming = list.filter((t) => {
      const due = t?._due || "";
      if (!due) return true;
      return due >= todayISO;
    });
    return upcoming.slice(0, 10);
  }, [normalizedTasks, todayISO]);

  const pastTasks = React.useMemo(() => {
    const list = [...normalizedTasks];
    // past = due strictly before today
    const past = list.filter((t) => {
      const due = t?._due || "";
      if (!due) return false;
      return due < todayISO;
    });
    past.sort((a, b) => safeDateMs(b._due) - safeDateMs(a._due)); // most recent past first
    return past.slice(0, 10);
  }, [normalizedTasks, todayISO]);

  const formattedMonthTitle = React.useMemo(() => {
    const d = new Date(year, monthIndex0, 1);
    return d.toLocaleString(undefined, { month: "long", year: "numeric" });
  }, [year, monthIndex0]);

  const debugEventsSnapshot = React.useCallback((eby) => {
    const keys = Object.keys(eby || {});
    const sampleKey = keys[0] || null;
    const sample = sampleKey ? eby[sampleKey] : null;
    console.log("[StudentDashboard] events_by_day snapshot", {
      keysCount: keys.length,
      sampleKey,
      sampleValueType: Array.isArray(sample) ? "array" : typeof sample,
      sampleValue: Array.isArray(sample) ? sample.slice(0, 4) : sample,
    });
  }, []);

  // ✅ fetch timetable from /student/timetable
  const fetchStudentTimetable = React.useCallback(async () => {
    if (!authHeaders) {
      console.warn(
        "[StudentDashboard] fetchStudentTimetable aborted: no authHeaders"
      );
      return;
    }

    const url = `${API_BASE}/student/timetable?ts=${Date.now()}`;
    console.log("[StudentDashboard] fetching student timetable", { url });

    try {
      const res = await fetch(url, { headers: authHeaders, cache: "no-store" });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { raw: text };
      }

      console.log("[StudentDashboard] timetable response", {
        ok: res.ok,
        status: res.status,
        hasItems: Array.isArray(data?.items),
        itemsCount: Array.isArray(data?.items) ? data.items.length : null,
        sample: Array.isArray(data?.items) ? data.items.slice(0, 3) : null,
      });

      if (!res.ok) {
        console.warn("[StudentDashboard] timetable not ok", {
          status: res.status,
          error:
            data?.error ||
            (typeof data?.raw === "string" ? data.raw : res.statusText),
        });
        setTimetableItems([]);
        return;
      }

      const items = Array.isArray(data?.items) ? data.items : [];
      setTimetableItems(items);
    } catch (e) {
      console.warn("[StudentDashboard] fetchStudentTimetable error", e);
      setTimetableItems([]);
    }
  }, [authHeaders]);

  const fetchDashboard = React.useCallback(async () => {
    if (!authHeaders) {
      console.warn("[StudentDashboard] fetchDashboard aborted: no authHeaders");
      return;
    }

    const url = `${API_BASE}/student/dashboard?month=${encodeURIComponent(
      month
    )}&ts=${Date.now()}`;
    console.log("[StudentDashboard] fetching dashboard", {
      url,
      month,
      API_BASE,
    });

    try {
      setLoading(true);
      setError("");

      const res = await fetch(url, { headers: authHeaders, cache: "no-store" });
      const text = await res.text();

      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { raw: text };
      }

      console.log("[StudentDashboard] dashboard response", {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText,
        hasMeta: !!data?.meta,
        tasksCount: Array.isArray(data?.tasks) ? data.tasks.length : null,
        timetableCount: Array.isArray(data?.timetable?.items)
          ? data.timetable.items.length
          : null,
        eventsByDayKeys: data?.events_by_day
          ? Object.keys(data.events_by_day).length
          : null,
        sampleMeta: data?.meta || null,
      });

      if (!res.ok) {
        throw new Error(
          data?.error ||
            (typeof data?.raw === "string" ? data.raw : "Failed to load")
        );
      }

      const nextMeta = data?.meta || {
        month: "",
        academic_year: "",
        term_number: null,
      };
      const nextEventsByDay = data?.events_by_day || {};
      const nextTasks = Array.isArray(data?.tasks) ? data.tasks : [];

      const dashboardTimetable = Array.isArray(data?.timetable?.items)
        ? data.timetable.items
        : null;

      setMeta(nextMeta);
      setEventsByDay(nextEventsByDay);
      setTasks(nextTasks);

      if (dashboardTimetable) {
        console.log(
          "[StudentDashboard] dashboard included timetable.items, applying (temp)",
          {
            count: dashboardTimetable.length,
          }
        );
        setTimetableItems(dashboardTimetable);
      }

      debugEventsSnapshot(nextEventsByDay);

      if (nextTasks.length && Object.keys(nextEventsByDay).length === 0) {
        console.warn(
          "[StudentDashboard] WARNING: tasks exist but events_by_day is empty",
          {
            tasksSample: nextTasks.slice(0, 5),
          }
        );
      }
    } catch (e) {
      console.error("[StudentDashboard] load error:", e);
      setError(e?.message || "Failed to load student dashboard");
      setMeta({ month: "", academic_year: "", term_number: null });
      setEventsByDay({});
      setTasks([]);
    } finally {
      setLoading(false);
    }
  }, [authHeaders, month, debugEventsSnapshot]);

  // load student classes for sidebar
  const fetchStudentClasses = React.useCallback(async () => {
    if (!authHeaders) return;

    const candidates = [
      `${API_BASE}/student/classes?ts=${Date.now()}`,
      `${API_BASE}/student/my-classes?ts=${Date.now()}`,
      `${API_BASE}/student/sections?ts=${Date.now()}`,
    ];

    setClassesLoading(true);
    setClassesError("");

    for (const url of candidates) {
      try {
        console.log("[StudentDashboard] trying classes endpoint", { url });
        const res = await fetch(url, {
          headers: authHeaders,
          cache: "no-store",
        });
        const text = await res.text();

        let data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = null;
        }

        if (!res.ok) {
          console.warn("[StudentDashboard] classes endpoint not ok", {
            url,
            status: res.status,
            body: (data && data.error) || (text || "").slice(0, 160),
          });
          continue;
        }

        const list =
          (Array.isArray(data) && data) ||
          (Array.isArray(data?.classes) && data.classes) ||
          (Array.isArray(data?.sections) && data.sections) ||
          (Array.isArray(data?.items) && data.items) ||
          [];

        console.log("[StudentDashboard] classes loaded", {
          url,
          count: list.length,
          sample: list.slice(0, 3),
        });
        setClasses(list);
        setClassesLoading(false);
        return;
      } catch (e) {
        console.warn("[StudentDashboard] classes fetch failed", {
          url,
          error: e?.message,
        });
      }
    }

    console.warn(
      "[StudentDashboard] no working student classes endpoint found; sidebar will show none."
    );
    setClasses([]);
    setClassesLoading(false);
  }, [authHeaders]);

  const fetchClassWorkspace = React.useCallback(
    async (sectionId) => {
      if (!authHeaders || !sectionId) return;

      if (lastBlobUrlRef.current) {
        try {
          URL.revokeObjectURL(lastBlobUrlRef.current);
        } catch (_) {}
        lastBlobUrlRef.current = "";
      }

      setClassWorkspaceLoading(true);
      setClassWorkspaceError("");
      setClassUnitPlan(null);
      setClassUnitPlanPdf(null);
      setClassResources([]);

      let pdfAlreadyFound = false;

      const unitPlanCandidates = [
        `${API_BASE}/student/classes/${encodeURIComponent(
          sectionId
        )}/unit-plan?ts=${Date.now()}`,
        `${API_BASE}/student/sections/${encodeURIComponent(
          sectionId
        )}/unit-plan?ts=${Date.now()}`,
      ];

      const resourcesCandidates = [
        `${API_BASE}/student/classes/${encodeURIComponent(
          sectionId
        )}/resources?ts=${Date.now()}`,
        `${API_BASE}/student/sections/${encodeURIComponent(
          sectionId
        )}/resources?ts=${Date.now()}`,
      ];

      try {
        let unitPlanData = null;

        for (const url of unitPlanCandidates) {
          try {
            console.log(
              "[StudentDashboard] trying section unit-plan JSON endpoint",
              { url }
            );
            const res = await fetch(url, {
              headers: authHeaders,
              cache: "no-store",
            });
            const text = await res.text();

            let data = null;
            try {
              data = text ? JSON.parse(text) : null;
            } catch {
              data = null;
            }

            if (!res.ok) {
              console.warn("[StudentDashboard] section unit-plan not ok", {
                url,
                status: res.status,
                body: (data && data.error) || (text || "").slice(0, 220),
              });
              continue;
            }

            if (data) {
              unitPlanData = data;
              setClassUnitPlan(data);
              console.log("[StudentDashboard] section unit-plan loaded", {
                url,
                section_id: data?.section_id || sectionId,
                unitsCount: Array.isArray(data?.units) ? data.units.length : 0,
              });
              break;
            }
          } catch (e) {
            console.warn("[StudentDashboard] section unit-plan fetch failed", {
              url,
              error: e?.message,
            });
          }
        }

        if (unitPlanData) {
          const best = pickBestPdfFromSectionUnitPlan(unitPlanData);

          if (best?.url) {
            console.log(
              "[StudentDashboard] picked best unit-plan pdf from section JSON",
              best
            );

            pdfAlreadyFound = true;

            setClassUnitPlanPdf({
              url: best.url,
              filename: "unit-plan.pdf",
              source: "section-unit-plan-json",
              kind: "url",
              title: best.title || "Unit Plan PDF",
              updated_at: best.last_modified || null,
              meta: {
                unit_id: best.unit_id,
                key: best.key,
                size: best.size,
                content_type: best.content_type,
              },
            });
          } else {
            console.log(
              "[StudentDashboard] section unit-plan JSON has no units[].pdf.url (will try unit fallback)"
            );
          }
        }

        if (!pdfAlreadyFound) {
          const units = Array.isArray(unitPlanData?.units)
            ? unitPlanData.units
            : [];
          const firstUnitWithId = units.find((u) => u?.unit_id) || null;
          const unitId = firstUnitWithId?.unit_id
            ? String(firstUnitWithId.unit_id)
            : "";

          if (unitId) {
            const url = `${API_BASE}/student/units/${encodeURIComponent(
              unitId
            )}/unit-plan/pdf?ts=${Date.now()}`;

            console.log(
              "[StudentDashboard] trying unit pdf fallback endpoint",
              { unitId, url }
            );

            const out = await fetchPdfSmart(url, authHeaders);

            console.log("[StudentDashboard] unit pdf fallback result", {
              ok: out.ok,
              kind: out.kind,
              hasUrl: !!out.url,
              filename: out.filename,
              status: out.status,
            });

            if (out.ok && out.url) {
              if (out.kind === "blob") lastBlobUrlRef.current = out.url;

              setClassUnitPlanPdf({
                url: out.url,
                filename: out.filename || "unit-plan.pdf",
                source: url,
                kind: out.kind,
                title:
                  (firstUnitWithId?.title && String(firstUnitWithId.title)) ||
                  "Unit Plan PDF",
                updated_at:
                  out.meta?.pdf?.last_modified ||
                  out.meta?.pdf?.lastModified ||
                  out.meta?.pdf?.updated_at ||
                  out.meta?.updated_at ||
                  null,
                meta: out.meta || null,
              });
            }
          }
        }

        for (const url of resourcesCandidates) {
          try {
            console.log("[StudentDashboard] trying resources endpoint", {
              url,
            });
            const res = await fetch(url, {
              headers: authHeaders,
              cache: "no-store",
            });
            const text = await res.text();

            let data = null;
            try {
              data = text ? JSON.parse(text) : null;
            } catch {
              data = null;
            }

            if (!res.ok) {
              console.warn("[StudentDashboard] resources endpoint not ok", {
                url,
                status: res.status,
                body: (data && data.error) || (text || "").slice(0, 160),
              });
              continue;
            }

            const list =
              (Array.isArray(data) && data) ||
              (Array.isArray(data?.resources) && data.resources) ||
              [];

            console.log("[StudentDashboard] resources loaded", {
              url,
              count: list.length,
              sample: list.slice(0, 3),
            });
            setClassResources(list);
            break;
          } catch (e) {
            console.warn("[StudentDashboard] resources fetch failed", {
              url,
              error: e?.message,
            });
          }
        }
      } catch (e) {
        console.error("[StudentDashboard] fetchClassWorkspace error", e);
        setClassWorkspaceError(e?.message || "Failed to load class workspace");
      } finally {
        setClassWorkspaceLoading(false);
      }
    },
    [authHeaders]
  );

  React.useEffect(() => {
    if (authHeaders) fetchDashboard();
  }, [authHeaders, fetchDashboard]);

  React.useEffect(() => {
    if (authHeaders) fetchStudentTimetable();
  }, [authHeaders, fetchStudentTimetable]);

  React.useEffect(() => {
    if (authHeaders) fetchStudentClasses();
  }, [authHeaders, fetchStudentClasses]);

  React.useEffect(() => {
    if (authHeaders && selectedSection) {
      fetchClassWorkspace(selectedSection);
    }
  }, [authHeaders, selectedSection, fetchClassWorkspace]);

  React.useEffect(() => {
    return () => {
      if (lastBlobUrlRef.current) {
        try {
          URL.revokeObjectURL(lastBlobUrlRef.current);
        } catch (_) {}
        lastBlobUrlRef.current = "";
      }
    };
  }, []);

  /**
   * ✅ If StudentSidebar navigates here from another page (or passes opts),
   * automatically open the class and force the class overview home.
   *
   * We support BOTH shapes:
   * - location.state.openSectionId
   * - location.state.sectionId
   */
  React.useEffect(() => {
    const st = location?.state || null;
    const openId =
      st?.openSectionId || st?.sectionId || st?.selectedSectionId || null;

    if (openId) {
      console.log("[StudentDashboard] navigation state open class detected", {
        openId,
        state: st,
      });

      setSelectedClassId(openId);
      setSelectedSection(openId);
      setActiveView("class");
      setClassWorkspaceNonce((n) => n + 1);

      // Clear state so refresh/back doesn't re-trigger it
      try {
        navigate(location.pathname + (location.search || ""), {
          replace: true,
          state: {},
        });
      } catch (_) {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location?.state]);

  // ✅ CLICK HANDLING (go to task page)
  const openTask = React.useCallback(
    (taskLike, source = "unknown") => {
      if (!taskLike) return;

      const taskId =
        taskLike?.task_id ||
        taskLike?._task_id ||
        taskLike?.id ||
        taskLike?.task?.task_id ||
        null;

      console.log("[StudentDashboard] openTask()", {
        source,
        taskId,
        taskLike,
      });

      if (taskId) {
        navigate(`/student/tasks/${encodeURIComponent(taskId)}`, {
          state: {
            from: `/student/dashboard?month=${encodeURIComponent(month)}`,
          },
        });
        return;
      }

      setTaskDialogTask(taskLike);
      setTaskDialogOpen(true);
    },
    [navigate, month]
  );

  // ✅ open school event (dialog) — no debug
  const openSchoolEvent = React.useCallback(
    (evtLike, source = "calendar-event") => {
      if (!evtLike) return;

      const evt = evtLike?.event ? evtLike.event : evtLike;

      console.log("[StudentDashboard] openSchoolEvent()", {
        source,
        title: getEventTitle(evt),
      });

      setEventDialogEvent(evt);
      setEventDialogOpen(true);
    },
    []
  );

  const schoolEventsCount = React.useMemo(() => {
    const keys = Object.keys(eventsByDay || {});
    let c = 0;
    keys.forEach((k) => {
      const arr = eventsByDay?.[k];
      if (!Array.isArray(arr)) return;
      arr.forEach((evt) => {
        const isTask = evt?.kind === "TASK" || !!evt?.task || !!evt?.task_id;
        if (!isTask) c += 1;
      });
    });
    return c;
  }, [eventsByDay]);

  const selectedClassObj = React.useMemo(() => {
    const sid = selectedSection || selectedClassId;
    if (!sid) return null;
    const list = Array.isArray(classes) ? classes : [];
    return list.find((c) => String(c?.section_id) === String(sid)) || null;
  }, [classes, selectedSection, selectedClassId]);

  const classTasks = React.useMemo(() => {
    const sid = selectedSection || selectedClassId;
    if (!sid) return [];
    const list = Array.isArray(normalizedTasks) ? normalizedTasks : [];
    const filtered = list.filter(
      (t) => String(t?.section_id || "") === String(sid)
    );
    filtered.sort((a, b) => safeDateMs(a?._due) - safeDateMs(b?._due));
    return filtered.slice(0, 60);
  }, [normalizedTasks, selectedSection, selectedClassId]);

  const classUnits = React.useMemo(() => {
    const map = new Map();
    for (const t of classTasks) {
      const unitId = t?.unit_id ? String(t.unit_id) : "";
      const unitTitle = String(t?.unit_title || "").trim();
      if (!unitId && !unitTitle) continue;
      const key = unitId || unitTitle;
      if (!map.has(key)) {
        map.set(key, { unit_id: unitId || null, title: unitTitle || "Unit" });
      }
    }
    return Array.from(map.values());
  }, [classTasks]);

const handleLogout = React.useCallback(async () => {
  // keep these consistent with your working logout
  const clientId = "20ona6d57d8e8u12bluk4thfhl";
  const logoutUri = `${window.location.origin}/login`;
  const cognitoDomain =
    "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

  try {
    console.log("[StudentDashboard] logout clicked");

    // app-specific
    localStorage.removeItem("app_user");

    // OIDC: remove from oidc-client if available; otherwise clear storage keys
    if (auth && typeof auth.removeUser === "function") {
      await auth.removeUser();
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
        console.warn("[StudentDashboard] Failed to clear OIDC storage", e);
      }
    }
  } catch (e) {
    console.warn("[StudentDashboard] logout error", e);
  } finally {
    // IMPORTANT: full Cognito logout to kill hosted-ui session
    window.location.href =
      `${cognitoDomain}/logout?client_id=${clientId}` +
      `&logout_uri=${encodeURIComponent(logoutUri)}`;
  }
}, [auth]);

  const goBackToDashboard = React.useCallback(() => {
    console.log("[StudentDashboard] goBackToDashboard");
    setActiveView("dashboard");
    setSelectedClassId(null);
    setSelectedSection(null);
    setClassUnitPlan(null);
    setClassUnitPlanPdf(null);
    setClassResources([]);
    setClassWorkspaceError("");

    if (lastBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(lastBlobUrlRef.current);
      } catch (_) {}
      lastBlobUrlRef.current = "";
    }
  }, []);

  const refreshAll = React.useCallback(() => {
    console.log("[StudentDashboard] refreshAll()");
    fetchDashboard();
    fetchStudentTimetable();
    fetchStudentClasses();
  }, [fetchDashboard, fetchStudentTimetable, fetchStudentClasses]);

  // ✅ open class workspace from timetable click
  const openClassFromTimetable = React.useCallback(
    (sectionId, source = "timetable") => {
      if (!sectionId) {
        console.warn(
          "[StudentDashboard] openClassFromTimetable aborted: missing sectionId",
          { source, sectionId }
        );
        return;
      }
      console.log("[StudentDashboard] openClassFromTimetable()", {
        source,
        sectionId,
      });

      setSelectedClassId(sectionId);
      setSelectedSection(sectionId);
      setActiveView("class");

      // ✅ Force class workspace to "Overview home"
      setClassWorkspaceNonce((n) => n + 1);
    },
    []
  );

  const eventTitle = getEventTitle(eventDialogEvent);
  const eventDesc = getEventDescription(eventDialogEvent);
  const eventWhenLine = getEventWhenLine(eventDialogEvent);
  const eventAudience = getEventAudienceLabel(eventDialogEvent);
  const eventLocation =
    eventDialogEvent?.location ||
    eventDialogEvent?.venue ||
    eventDialogEvent?.where ||
    "";

  return (
    <Box
      sx={{
        minHeight: "100vh",
        width: "100%",
        bgcolor: (t) => t.palette.grey[50],
        overflowX: "hidden", // ✅ prevent horizontal scroll on mobile
        "& .MuiTypography-root": { letterSpacing: "-0.01em" },
      }}
    >
      <StudentTopBar
        brandName={BRAND_NAME}
        school={school}
        fullName={fullName}
        roleLabel="Student"
        upcomingCount={upcomingTasks.length}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarClick={handleAvatarClick}
        onAvatarSelected={handleAvatarSelected}
        onLogout={handleLogout}
        onCalendarClick={() => {
          console.log("[StudentDashboard] calendar clicked");
          setActiveView("dashboard");
        }}
        onToggleSidebar={() => setMobileOpen((p) => !p)}
        sidebarMobileOpen={mobileOpen}
      />

      {/* TopBar spacer */}
      <Toolbar />

      <Box
        sx={{
          display: "flex",
          width: "100%",
          minHeight: "calc(100vh - 64px)",
        }}
      >
        <StudentSidebar
          activeView={activeView}
          onViewChange={(v) => {
            console.log("[StudentDashboard] sidebar view change", { v });
            setActiveView(v);
          }}
          selectedClassId={selectedClassId}
          selectedSection={selectedSection}
          classes={classes}
          classesLoading={classesLoading}
          classesError={classesError}
          onSelectClass={(sectionId, opts) => {
            console.log("[StudentDashboard] sidebar class select", {
              sectionId,
              opts,
            });

            // Always open class view
            setSelectedClassId(sectionId);
            setSelectedSection(sectionId);
            setActiveView("class");

            // ✅ Always force "Overview home" when selecting from sidebar
            setClassWorkspaceNonce((n) => n + 1);
          }}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <Box
          sx={{
            flex: 1,
            minWidth: 0, // ✅ important: allow content to shrink on mobile
            px: { xs: 1.25, sm: 2, md: 4 }, // ✅ smaller padding on mobile
            pt: { xs: 1.5, sm: 2, md: 3 },
            pb: { xs: 2.5, md: 4 },
          }}
        >
          <Box sx={{ maxWidth: 1320, mx: "auto", width: "100%" }}>
            {activeView === "class" && (selectedSection || selectedClassId) ? (
              <StudentClassWorkspace
                key={`class-workspace-${
                  selectedSection || selectedClassId
                }-${classWorkspaceNonce}`}
                sectionId={selectedSection || selectedClassId}
                classObj={selectedClassObj}
                tasks={classTasks}
                units={classUnits}
                unitPlan={classUnitPlan}
                unitPlanPdf={classUnitPlanPdf}
                resources={classResources}
                loading={classWorkspaceLoading}
                error={classWorkspaceError}
                onBack={goBackToDashboard}
                onOpenTask={openTask}
                onRefresh={() => {
                  const sid = selectedSection || selectedClassId;
                  if (sid) fetchClassWorkspace(sid);
                }}
              />
            ) : activeView === "timetable" ? (
              <StudentTimetableView
                timetableItems={timetableItems}
                blockTimes={blockTimes}
                onBack={() => {
                  console.log("[StudentDashboard] timetable back -> dashboard");
                  setActiveView("dashboard");
                }}
                onOpenClass={(sectionId, meta) => {
                  console.log("[StudentDashboard] timetable block clicked", {
                    sectionId,
                    meta,
                  });
                  openClassFromTimetable(
                    sectionId,
                    meta?.source || "timetable-block"
                  );
                }}
              />
            ) : (
              <>
                <Stack
                  direction={{ xs: "column", md: "row" }}
                  spacing={2}
                  alignItems={{ xs: "flex-start", md: "center" }}
                  justifyContent="space-between"
                  sx={{ mb: 2.75 }}
                >
                  <Box sx={{ minWidth: 0, width: "100%" }}>
                    <Typography
                      variant="h4"
                      sx={{
                        fontWeight: 950,
                        lineHeight: 1.1,
                        mb: 0.6,
                        letterSpacing: "-0.03em",
                        fontSize: { xs: 28, sm: 34, md: 36 }, // ✅ scale down on phones
                      }}
                    >
                      Welcome, {fullName}
                    </Typography>

                    <Typography
                      variant="body2"
                      sx={{ color: "text.secondary", fontSize: 13.5 }}
                    >
                      {meta?.academic_year
                        ? `Academic Year: ${meta.academic_year}`
                        : "Academic Year"}
                      {meta?.term_number ? ` • Term ${meta.term_number}` : ""}
                      {school ? ` • ${school}` : ""}
                    </Typography>
                  </Box>

                  <StudentStatsRow
                    schoolEventsCount={schoolEventsCount}
                    tasksCount={normalizedTasks.length}
                    timetableCount={timetableItems.length}
                  />
                </Stack>

                <Paper
                  elevation={0}
                  sx={{
                    p: { xs: 1.25, sm: 1.75 }, // ✅ smaller on mobile
                    borderRadius: 3,
                    mb: 2.5,
                    border: "1px solid rgba(226,232,240,0.95)",
                    background: "linear-gradient(180deg,#ffffff, #fafbff)",
                  }}
                >
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1.25}
                    alignItems={{ xs: "stretch", sm: "center" }}
                    sx={{ flexWrap: "wrap" }}
                  >
                    {/* ✅ Month row becomes full width on phones */}
                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      spacing={1}
                      alignItems={{ xs: "stretch", sm: "center" }}
                      sx={{ minWidth: 0 }}
                    >
                      <Typography
                        variant="body2"
                        sx={{ fontWeight: 900, fontSize: 13 }}
                      >
                        Month
                      </Typography>

                      <Box
                        component="input"
                        type="month"
                        value={month}
                        onChange={(e) => {
                          console.log("[StudentDashboard] month change", {
                            from: month,
                            to: e.target.value,
                          });
                          setMonth(e.target.value);
                        }}
                        style={{
                          padding: "10px 12px",
                          borderRadius: 12,
                          border: "1px solid rgba(203,213,225,0.95)",
                          background: "white",
                          fontSize: 14,
                          fontWeight: 650,
                          outline: "none",
                          minWidth: 0, // ✅ remove hard minWidth (prevents overflow)
                          width: "100%", // ✅ full width on mobile
                          maxWidth: 240, // ✅ keeps it tidy on larger screens
                        }}
                      />
                    </Stack>

                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      sx={{ flexWrap: "wrap" }}
                    >
                      <Button
                        size="small"
                        variant="outlined"
                        sx={{
                          borderRadius: 999,
                          textTransform: "none",
                          fontWeight: 900,
                          px: 1.75,
                        }}
                        onClick={refreshAll}
                        disabled={!authHeaders || loading}
                      >
                        Refresh
                      </Button>

                      {!authHeaders && (
                        <Chip
                          size="small"
                          color="warning"
                          label="No token yet"
                          variant="outlined"
                          sx={{ borderRadius: 999 }}
                        />
                      )}
                    </Stack>

                    <Box sx={{ flex: 1, display: { xs: "none", sm: "block" } }} />

                    <Typography
                      variant="caption"
                      sx={{
                        color: "text.secondary",
                        display: { xs: "block", sm: "block" },
                        mt: { xs: 0.25, sm: 0 },
                      }}
                    >
                      Tip: Click tasks or school events in the calendar to open
                      details.
                    </Typography>
                  </Stack>
                </Paper>

                {loading && (
                  <Paper
                    elevation={0}
                    sx={{
                      p: 3,
                      borderRadius: 3,
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center">
                      <CircularProgress size={22} />
                      <Typography variant="body2" sx={{ fontWeight: 800 }}>
                        Loading your dashboard…
                      </Typography>
                    </Stack>
                  </Paper>
                )}

                {!loading && error && (
                  <Paper
                    elevation={0}
                    sx={{
                      p: 3,
                      borderRadius: 3,
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Typography
                      color="error"
                      variant="body2"
                      sx={{ fontWeight: 800 }}
                    >
                      {error}
                    </Typography>
                  </Paper>
                )}

                {!loading && !error && (
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" },
                      gap: { xs: 2, md: 3 }, // ✅ slightly smaller gap on mobile
                      alignItems: "start",
                      minWidth: 0,
                    }}
                  >
                    <StudentCalendarCard
                      title={formattedMonthTitle}
                      year={year}
                      monthIndex0={monthIndex0}
                      calendarDays={calendarDays}
                      eventsByDay={eventsByDay}
                      dueDaySet={dueDaySet}
                      pad2={pad2}
                      openTask={openTask}
                      openSchoolEvent={openSchoolEvent}
                    />

                    <Stack spacing={{ xs: 2, md: 3 }}>
                      <StudentTasksCard
                        tasks={upcomingTasks}
                        onOpenTask={openTask}
                      />

                      {/* ✅ Past Tasks (deadline passed) */}
                      <Paper
                        elevation={0}
                        sx={{
                          p: { xs: 2, sm: 2.75 },
                          borderRadius: 3,
                          backgroundColor: "#fff",
                          border: "1px solid rgba(226,232,240,0.92)",
                          boxShadow: "0 18px 50px rgba(15,23,42,0.06)",
                        }}
                      >
                        <Stack
                          direction="row"
                          justifyContent="space-between"
                          alignItems="center"
                          sx={{ mb: 1.25, gap: 1 }}
                        >
                          <Typography
                            variant="h6"
                            sx={{
                              fontWeight: 950,
                              letterSpacing: "-0.02em",
                              fontSize: { xs: 16.5, sm: 18, md: 20 },
                              minWidth: 0,
                            }}
                            noWrap
                          >
                            Past Tasks (overdue)
                          </Typography>

                          <Chip
                            size="small"
                            label={`${pastTasks.length} item${
                              pastTasks.length === 1 ? "" : "s"
                            }`}
                            variant="outlined"
                            sx={{
                              borderRadius: 999,
                              fontSize: 11,
                              fontWeight: 900,
                              borderColor: "rgba(239,68,68,0.45)",
                              flex: "0 0 auto",
                            }}
                          />
                        </Stack>

                        <Divider sx={{ mb: 1.75 }} />

                        {pastTasks.length === 0 ? (
                          <Typography
                            variant="body2"
                            sx={{ color: "text.secondary", fontSize: 13.5 }}
                          >
                            No overdue tasks found.
                          </Typography>
                        ) : (
                          <Stack spacing={1.15}>
                            {pastTasks.map((t) => (
                              <Paper
                                key={t._task_id}
                                elevation={0}
                                sx={{
                                  p: 1.6,
                                  borderRadius: 2.5,
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  gap: 1,
                                  borderLeft: `5px solid rgba(239,68,68,0.9)`,
                                  background:
                                    "linear-gradient(135deg,#ffffff,#fff7f7)",
                                  boxShadow: "0 10px 25px rgba(15,23,42,0.06)",
                                  minWidth: 0,
                                }}
                              >
                                <Box sx={{ minWidth: 0 }}>
                                  <Typography
                                    sx={{ fontWeight: 950, fontSize: 14.25 }}
                                    noWrap
                                  >
                                    {t._title}
                                  </Typography>
                                  <Typography
                                    sx={{
                                      fontSize: 12.5,
                                      color: "text.secondary",
                                    }}
                                    noWrap
                                  >
                                    {t._type ? `${t._type} • ` : ""}Due:{" "}
                                    {t._due || "—"}
                                  </Typography>
                                </Box>

                                <Button
                                  size="small"
                                  variant="text"
                                  onClick={() => openTask(t, "past-tasks-list")}
                                  sx={{
                                    textTransform: "none",
                                    fontSize: 12.5,
                                    fontWeight: 950,
                                    borderRadius: 999,
                                    flex: "0 0 auto",
                                  }}
                                >
                                  View
                                </Button>
                              </Paper>
                            ))}
                          </Stack>
                        )}
                      </Paper>

                      <StudentTimetableCard
                        timetableItems={timetableItems}
                        onOpenTimetable={() => {
                          console.log(
                            "[StudentDashboard] open timetable from dashboard card"
                          );
                          setActiveView("timetable");
                        }}
                      />
                    </Stack>
                  </Box>
                )}
              </>
            )}
          </Box>

          <Box
            sx={{
              py: 2.75,
              textAlign: "center",
              fontSize: "0.85rem",
              color: "rgba(100, 116, 139, 0.9)",
              borderTop: (theme) => `1px solid ${theme.palette.divider}`,
              mt: 4,
              backgroundColor: "transparent",
              px: { xs: 1, sm: 0 },
            }}
          >
            © 2025 South Pacific Software Solutions Nigeria Limited.
          </Box>
        </Box>
      </Box>

      {/* task dialog (kept as a fallback) — debug removed */}
      <Dialog
        open={taskDialogOpen}
        onClose={closeTaskDialog}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 950 }}>
          {taskDialogTask?.title || taskDialogTask?._title || "Task"}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1}>
            <Chip
              size="small"
              label={(taskDialogTask?.type || taskDialogTask?._type || "TASK")
                .toString()
                .toUpperCase()}
              sx={{
                borderRadius: 999,
                width: "fit-content",
                color: "#fff",
                bgcolor:
                  taskDialogTask?.color ||
                  taskColorFromType(taskDialogTask?.type),
                fontWeight: 900,
              }}
            />
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Due:{" "}
              <strong>
                {isoDateOnly(taskDialogTask?.due_at || taskDialogTask?._due) ||
                  "—"}
              </strong>
            </Typography>

            {taskDialogTask?.subject_name || taskDialogTask?.section_code ? (
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                {taskDialogTask?.subject_name
                  ? `Subject: ${taskDialogTask.subject_name}`
                  : ""}
                {taskDialogTask?.section_code
                  ? ` • Section: ${taskDialogTask.section_code}`
                  : ""}
              </Typography>
            ) : null}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={closeTaskDialog}
            sx={{ textTransform: "none", fontWeight: 900 }}
          >
            Close
          </Button>
        </DialogActions>
      </Dialog>

      {/* ✅ school event details dialog — formatted like your example, debug removed */}
      <Dialog
        open={eventDialogOpen}
        onClose={closeEventDialog}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 950, pb: 1 }}>{eventTitle}</DialogTitle>

        <DialogContent dividers sx={{ pt: 2 }}>
          <Stack spacing={2}>
            <Box>
              <Typography
                variant="overline"
                sx={{
                  color: "text.secondary",
                  fontWeight: 900,
                  letterSpacing: "0.08em",
                }}
              >
                When
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 800, mt: 0.25 }}>
                {eventWhenLine}
              </Typography>
            </Box>

            <Box>
              <Typography
                variant="overline"
                sx={{
                  color: "text.secondary",
                  fontWeight: 900,
                  letterSpacing: "0.08em",
                }}
              >
                Audience
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 800, mt: 0.25 }}>
                {eventAudience || "School"}
              </Typography>
              {eventLocation ? (
                <Typography
                  variant="body2"
                  sx={{ color: "text.secondary", mt: 0.5 }}
                >
                  Location: <strong>{String(eventLocation)}</strong>
                </Typography>
              ) : null}
            </Box>

            <Divider />

            <Box>
              <Typography
                variant="overline"
                sx={{
                  color: "text.secondary",
                  fontWeight: 900,
                  letterSpacing: "0.08em",
                }}
              >
                Description
              </Typography>

              {!eventDesc ? (
                <Typography
                  variant="body2"
                  sx={{ color: "text.secondary", fontWeight: 700, mt: 0.25 }}
                >
                  No description provided.
                </Typography>
              ) : (
                <Typography
                  variant="body2"
                  sx={{
                    whiteSpace: "pre-wrap",
                    lineHeight: 1.7,
                    fontSize: 14.25,
                    mt: 0.25,
                  }}
                >
                  {eventDesc}
                </Typography>
              )}
            </Box>
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button
            onClick={closeEventDialog}
            sx={{ textTransform: "none", fontWeight: 900 }}
          >
            Close
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
