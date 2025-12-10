// src/pages/teacher/useTeacherAttendance.jsx
import  { useState, useEffect, useCallback } from "react";

const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";
const LS_ATTENDANCE_DATE = "teacher_attendance_date";

export function useTeacherAttendance({ authHeaders, selectedClassId }) {
  const [attendanceDate, setAttendanceDate] = useState(() => {
    const saved = localStorage.getItem(LS_ATTENDANCE_DATE);
    return saved || new Date().toISOString().slice(0, 10);
  });
  const [attendanceRows, setAttendanceRows] = useState([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceError, setAttendanceError] = useState("");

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
          }
        );
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || "Failed to load attendance");
        }

        // Always sync the date from backend (normalized YYYY-MM-DD)
        setAttendanceDate(data.date || date);

        // If backend says it's not a class day, just show the message inline.
        if (data.is_class_day === false) {
          const msg =
            data.message ||
            "No class scheduled for this date; you can only take attendance on days when this class appears on the timetable.";
          setAttendanceRows([]);
          setAttendanceError(msg);
          return;
        }

        setAttendanceRows(data.students || []);
        setAttendanceError("");
      } catch (err) {
        console.error("Failed to load attendance:", err);
        setAttendanceError(err.message || "Failed to load attendance");
        setAttendanceRows([]);
      } finally {
        setAttendanceLoading(false);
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

        const data = await res.json();
        if (!res.ok) {
          // E.g. "No class scheduled for this date..."
          throw new Error(data.error || "Failed to save attendance");
        }

        // Refresh rows after save so UI reflects latest DB state
        await fetchAttendance(selectedClassId, attendanceDate);
      } catch (err) {
        console.error("Failed to save attendance:", err);
        setAttendanceError(
          err.message ||
            "Failed to save attendance. If this date is not on the timetable, attendance cannot be taken."
        );
      } finally {
        setAttendanceLoading(false);
      }
    },
    [authHeaders, selectedClassId, attendanceDate, fetchAttendance]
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
  };
}
