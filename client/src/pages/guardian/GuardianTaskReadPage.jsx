// C:\Users\otunb\openacademy\client\src\pages\guardian\GuardianTaskReadPage.jsx
import React, { useEffect, useMemo, useState } from "react";
import { Box, Button, CircularProgress, Divider, Paper, Typography } from "@mui/material";
import { useLocation, useNavigate, useParams } from "react-router-dom";

const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

function useQuery() {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

function fmtDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function bytesToHuman(bytes) {
  const b = Number(bytes || 0);
  if (!b) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let v = b;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u += 1;
  }
  return `${v.toFixed(u === 0 ? 0 : 1)} ${units[u]}`;
}

export default function GuardianTaskReadPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const q = useQuery();

  const studentId = String(q.get("student_id") || "").trim();
  const guardianId = String(localStorage.getItem("guardian_id") || "").trim();

  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [task, setTask] = useState(null);
  const [submission, setSubmission] = useState(null);
  const [grade, setGrade] = useState(null);

  useEffect(() => {
    let mounted = true;

    async function load() {
      if (!guardianId) {
        setErr("Guardian session not found. Please login again.");
        setLoading(false);
        return;
      }
      if (!studentId) {
        setErr("student_id is missing in the URL.");
        setLoading(false);
        return;
      }
      if (!taskId) {
        setErr("taskId is missing in the URL.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setErr("");

      try {
        const url = `${API_BASE}/guardian/tasks/${taskId}?guardian_id=${encodeURIComponent(
          guardianId
        )}&student_id=${encodeURIComponent(studentId)}`;

        const resp = await fetch(url, { credentials: "include" });
        const data = await resp.json();

        if (!resp.ok) {
          throw new Error(data?.error || "Failed to load task");
        }

        if (!mounted) return;
        setTask(data.task || null);
        setSubmission(data.submission || null);
        setGrade(data.grade || null);
      } catch (e) {
        if (!mounted) return;
        setErr(e?.message || "Failed to load task");
      } finally {
        if (mounted) setLoading(false);
      }
    }

    load();
    return () => {
      mounted = false;
    };
  }, [guardianId, studentId, taskId]);

  if (loading) {
    return (
      <Box sx={{ height: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <CircularProgress />
      </Box>
    );
  }

  if (err) {
    return (
      <Box sx={{ minHeight: "100vh", p: 2.5, background: "linear-gradient(180deg,#f6f7fb 0%,#eef1f7 100%)" }}>
        <Paper sx={{ maxWidth: 900, mx: "auto", p: 2.5, borderRadius: 2 }}>
          <Typography sx={{ fontWeight: 900, mb: 1 }}>Task</Typography>
          <Typography sx={{ color: "error.main", mb: 2 }}>{err}</Typography>
          <Button variant="contained" sx={{ borderRadius: 999, textTransform: "none" }} onClick={() => navigate(-1)}>
            Back
          </Button>
        </Paper>
      </Box>
    );
  }

  return (
    <Box sx={{ minHeight: "100vh", p: 2.5, background: "linear-gradient(180deg,#f6f7fb 0%,#eef1f7 100%)" }}>
      <Box sx={{ maxWidth: 1000, mx: "auto" }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, mb: 2 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 950, fontSize: { xs: 22, sm: 26 } }} noWrap title={task?.title || ""}>
              {task?.title || "Task"}
            </Typography>
            <Typography sx={{ color: "text.secondary", fontSize: 13.5, mt: 0.5 }}>
              {task?.subject_name ? `${task.subject_name} • ` : ""}
              {task?.class_name ? `${task.class_name} • ` : ""}
              Due: {fmtDateTime(task?.due_at)}
            </Typography>
          </Box>

          <Button variant="outlined" sx={{ borderRadius: 999, textTransform: "none" }} onClick={() => navigate(-1)}>
            Back
          </Button>
        </Box>

        <Paper sx={{ p: 2.5, borderRadius: 2, mb: 2 }}>
          <Typography sx={{ fontWeight: 900, mb: 1 }}>Task details</Typography>
          <Typography sx={{ whiteSpace: "pre-wrap" }}>{task?.description || "No description provided."}</Typography>
        </Paper>

        <Paper sx={{ p: 2.5, borderRadius: 2, mb: 2 }}>
          <Typography sx={{ fontWeight: 900, mb: 1 }}>Submission</Typography>

          {!submission ? (
            <Typography sx={{ color: "text.secondary" }}>No submission uploaded yet.</Typography>
          ) : (
            <>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5, mb: 1.5 }}>
                <Box>
                  <Typography sx={{ fontSize: 12, color: "text.secondary", fontWeight: 800 }}>File</Typography>
                  <Typography sx={{ fontWeight: 900 }}>{submission.file_name || "—"}</Typography>
                  <Typography sx={{ fontSize: 12, color: "text.secondary" }}>{bytesToHuman(submission.file_size)}</Typography>
                </Box>

                <Box>
                  <Typography sx={{ fontSize: 12, color: "text.secondary", fontWeight: 800 }}>Submitted</Typography>
                  <Typography sx={{ fontWeight: 900 }}>{fmtDateTime(submission.created_at)}</Typography>
                </Box>
              </Box>

              <Divider sx={{ my: 1.5 }} />

              <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                {submission.view_url ? (
                  <Button
                    variant="outlined"
                    sx={{ borderRadius: 999, textTransform: "none" }}
                    onClick={() => window.open(submission.view_url, "_blank", "noopener,noreferrer")}
                  >
                    Open submission
                  </Button>
                ) : null}

                {submission.download_url ? (
                  <Button
                    variant="contained"
                    sx={{ borderRadius: 999, textTransform: "none" }}
                    onClick={() => window.open(submission.download_url, "_blank", "noopener,noreferrer")}
                  >
                    Download submission
                  </Button>
                ) : null}
              </Box>
            </>
          )}
        </Paper>

        <Paper sx={{ p: 2.5, borderRadius: 2 }}>
          <Typography sx={{ fontWeight: 900, mb: 1 }}>Feedback & grade</Typography>

          {!grade ? (
            <Typography sx={{ color: "text.secondary" }}>No grade posted yet.</Typography>
          ) : (
            <>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}>
                <Box>
                  <Typography sx={{ fontSize: 12, color: "text.secondary", fontWeight: 800 }}>Score</Typography>
                  <Typography sx={{ fontWeight: 950, fontSize: 18 }}>
                    {grade.score_scaled || grade.score_raw || "—"}
                  </Typography>
                </Box>

                <Box>
                  <Typography sx={{ fontSize: 12, color: "text.secondary", fontWeight: 800 }}>Graded at</Typography>
                  <Typography sx={{ fontWeight: 900 }}>{fmtDateTime(grade.graded_at)}</Typography>
                </Box>
              </Box>

              <Divider sx={{ my: 1.5 }} />

              <Typography sx={{ fontSize: 12, color: "text.secondary", fontWeight: 800 }}>Feedback</Typography>
              <Typography sx={{ mt: 0.5, whiteSpace: "pre-wrap" }}>
                {grade.feedback || "—"}
              </Typography>
            </>
          )}
        </Paper>
      </Box>
    </Box>
  );
}