//C:\Users\otunb\openacademy\client\src\pages\teacher\useTeacherAttendance.jsx
import { useState, useEffect, useCallback, useRef } from "react";

const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";
const LS_ATTENDANCE_DATE = "teacher_attendance_date";

async function readJsonSafe(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

// ✅ LOCAL YYYY-MM-DD (no UTC rollover)
function pad2(n) {
  return String(n).padStart(2, "0");
}
function todayLocalYYYYMMDD() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function useTeacherAttendance({ authHeaders, selectedClassId }) {
  const [attendanceDate, setAttendanceDate] = useState(() => {
    const saved = localStorage.getItem(LS_ATTENDANCE_DATE);
    return saved || todayLocalYYYYMMDD(); // ✅ was toISOString().slice(0,10)
  });
  const [attendanceRows, setAttendanceRows] = useState([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceError, setAttendanceError] = useState("");

  // NEW: student search + profile state (optional for UI)
  const [studentSearchLoading, setStudentSearchLoading] = useState(false);
  const [studentSearchError, setStudentSearchError] = useState("");
  const [studentSearchResults, setStudentSearchResults] = useState([]);

  const [studentProfileLoading, setStudentProfileLoading] = useState(false);
  const [studentProfileError, setStudentProfileError] = useState("");
  const [studentProfile, setStudentProfile] = useState(null);

  // ✅ Prevent stale attendance requests from overwriting state
  const attendanceAbortRef = useRef(null);
  const attendanceReqSeqRef = useRef(0);

  // persist attendance date
  useEffect(() => {
    if (attendanceDate) {
      localStorage.setItem(LS_ATTENDANCE_DATE, attendanceDate);
    }
  }, [attendanceDate]);

  /**
   * Load attendance for a section + date.
   * Backend is the source of truth for whether it's a class day.
   */
  const fetchAttendance = useCallback(
    async (sectionId, date) => {
      if (!authHeaders || !sectionId) return;

      // ✅ bump sequence + cancel previous
      attendanceReqSeqRef.current += 1;
      const mySeq = attendanceReqSeqRef.current;

      if (attendanceAbortRef.current) {
        try {
          attendanceAbortRef.current.abort();
        } catch {}
      }
      const controller = new AbortController();
      attendanceAbortRef.current = controller;

      try {
        setAttendanceLoading(true);
        setAttendanceError("");

        const params = new URLSearchParams();
        if (date) params.set("date", date);

        const res = await fetch(
          `${API_BASE}/teacher/classes/${encodeURIComponent(
            sectionId
          )}/attendance?${params.toString()}`,
          {
            headers: authHeaders,
            signal: controller.signal,
            cache: "no-store", // ✅ avoids odd 304/cached behavior in some setups
          }
        );

        const data = await readJsonSafe(res);

        if (!res.ok) {
          throw new Error(data?.error || "Failed to load attendance");
        }

        // ✅ ignore stale responses
        if (mySeq !== attendanceReqSeqRef.current) return;

        // Always sync the date from backend (normalized YYYY-MM-DD)
        // but only for the latest request
        setAttendanceDate(data?.date || date);

        // If backend says it's not a class day, just show the message inline.
        if (data?.is_class_day === false) {
          const msg =
            data?.message ||
            "No class scheduled for this date; you can only take attendance on days when this class appears on the timetable.";
          setAttendanceRows([]);
          setAttendanceError(msg);
          return;
        }

        setAttendanceRows(Array.isArray(data?.students) ? data.students : []);
        setAttendanceError("");
      } catch (err) {
        // ✅ ignore abort errors (user clicked another date)
        if (err?.name === "AbortError") return;

        console.error("Failed to load attendance:", err);

        // ✅ ignore stale responses/errors
        if (mySeq !== attendanceReqSeqRef.current) return;

        setAttendanceError(err?.message || "Failed to load attendance");
        setAttendanceRows([]);
      } finally {
        // ✅ only clear loading for latest request
        if (mySeq === attendanceReqSeqRef.current) {
          setAttendanceLoading(false);
        }
      }
    },
    [authHeaders]
  );

  /**
   * When user picks a new date in the UI.
   * We let the backend validate if it is a timetable day.
   */
  const handleChangeAttendanceDate = useCallback(
    (newDate) => {
      if (!newDate) return;
      setAttendanceDate(newDate);
      setAttendanceError("");

      if (selectedClassId) {
        fetchAttendance(selectedClassId, newDate);
      }
    },
    [selectedClassId, fetchAttendance]
  );

  /**
   * Save attendance for the current date.
   * Any error from backend is shown inline via attendanceError (no alerts).
   */
  const handleSaveAttendance = useCallback(
    async (records) => {
      if (!authHeaders || !selectedClassId) return;

      try {
        setAttendanceLoading(true);
        setAttendanceError("");

        const res = await fetch(
          `${API_BASE}/teacher/classes/${encodeURIComponent(
            selectedClassId
          )}/attendance`,
          {
            method: "POST",
            headers: {
              ...authHeaders,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              date: attendanceDate,
              records,
            }),
          }
        );

        const data = await readJsonSafe(res);
        if (!res.ok) {
          throw new Error(data?.error || "Failed to save attendance");
        }

        // Refresh rows after save so UI reflects latest DB state
        await fetchAttendance(selectedClassId, attendanceDate);
      } catch (err) {
        console.error("Failed to save attendance:", err);
        setAttendanceError(
          err?.message ||
            "Failed to save attendance. If this date is not on the timetable, attendance cannot be taken."
        );
      } finally {
        setAttendanceLoading(false);
      }
    },
    [authHeaders, selectedClassId, attendanceDate, fetchAttendance]
  );

  /**
   * NEW: Student Search (for TeacherTopBar search box)
   * - q: text typed by teacher
   * - limit: optional
   */
  const searchStudents = useCallback(
    async ({ q, limit = 25 } = {}) => {
      if (!authHeaders) return [];
      const term = (q || "").trim();
      if (!term) {
        setStudentSearchResults([]);
        setStudentSearchError("");
        return [];
      }

      try {
        setStudentSearchLoading(true);
        setStudentSearchError("");

        const params = new URLSearchParams();
        params.set("q", term);
        params.set("limit", String(limit));

        const res = await fetch(
          `${API_BASE}/teacher/students/search?${params.toString()}`,
          { headers: authHeaders }
        );

        const data = await readJsonSafe(res);
        if (!res.ok) throw new Error(data?.error || "Student search failed");

        const rows = Array.isArray(data?.students) ? data.students : [];
        setStudentSearchResults(rows);
        return rows;
      } catch (err) {
        console.error("Student search failed:", err);
        setStudentSearchError(err?.message || "Student search failed");
        setStudentSearchResults([]);
        return [];
      } finally {
        setStudentSearchLoading(false);
      }
    },
    [authHeaders]
  );

  /**
   * NEW: Fetch student profile (for click from Attendance OR from Search result click)
   */
  const fetchStudentProfile = useCallback(
    async (studentId) => {
      if (!authHeaders || !studentId) return null;

      try {
        setStudentProfileLoading(true);
        setStudentProfileError("");
        setStudentProfile(null);

        const res = await fetch(
          `${API_BASE}/teacher/students/${encodeURIComponent(studentId)}`,
          { headers: authHeaders }
        );

        const data = await readJsonSafe(res);
        if (!res.ok) throw new Error(data?.error || "Failed to load student");

        setStudentProfile(data);
        return data;
      } catch (err) {
        console.error("Failed to load student profile:", err);
        setStudentProfileError(err?.message || "Failed to load student");
        setStudentProfile(null);
        return null;
      } finally {
        setStudentProfileLoading(false);
      }
    },
    [authHeaders]
  );

  /**
   * NEW: Helper to use from Attendance table row click.
   */
  const openStudentFromAttendance = useCallback(
    async (rowOrStudentId) => {
      const studentId =
        typeof rowOrStudentId === "string"
          ? rowOrStudentId
          : rowOrStudentId?.student_id;

      if (!studentId) return null;
      return fetchStudentProfile(studentId);
    },
    [fetchStudentProfile]
  );

  return {
    attendanceDate,
    setAttendanceDate,
    attendanceRows,
    attendanceLoading,
    attendanceError,
    setAttendanceError,
    fetchAttendance,
    handleChangeAttendanceDate,
    handleSaveAttendance,

    // Student search/profile
    searchStudents,
    studentSearchLoading,
    studentSearchError,
    studentSearchResults,
    setStudentSearchResults,

    fetchStudentProfile,
    studentProfileLoading,
    studentProfileError,
    studentProfile,

    openStudentFromAttendance,
  };
}
