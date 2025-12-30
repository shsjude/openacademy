import React from "react";
import { useAuth } from "react-oidc-context";
import {
  Box,
  Paper,
  Typography,
  List,
  ListItem,
  ListItemText,
  Divider,
  Button,
  CircularProgress,
  Alert,
  Stack,
  IconButton,
  Tooltip,
} from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";

import StudentTopBar from "../../components/StudentTopBar";
import StudentSidebar from "../../components/StudentSidebar";

/**
 * Keep this identical to StudentDashboard so deployments that rely on envs keep working.
 */
const API_BASE =
  (typeof process !== "undefined" &&
    process &&
    process.env &&
    (process.env.REACT_APP_API_BASE ||
      process.env.REACT_APP_API_URL ||
      process.env.REACT_APP_API_BASE_URL ||
      process.env.REACT_APP_API_URL_BASE)) ||
  "http://localhost:3001";

function safeJsonParse(s, fallback = null) {
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

function normalizeNameParts(fullName) {
  const raw = String(fullName || "").trim();
  if (!raw) return { first: "", last: "" };
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts[parts.length - 1] };
}

function toReportTermToken(termLabel) {
  const t = String(termLabel || "").toLowerCase();
  if (!t) return "Report";

  // Detect report type
  let typeToken = "Report";
  if (t.includes("mid")) typeToken = "Midterm";

  // Detect term number ("Term 1", "Term 2", "Term 3", etc.)
  const m = t.match(/term\s*(\d+)/i);
  const termToken = m && m[1] ? `Term${m[1]}` : "";

  // If we have both, return combined like: Midterm_Term1
  // If only one exists, return that one.
  const parts = [];
  if (typeToken) parts.push(typeToken);
  if (termToken) parts.push(termToken);

  return parts.filter(Boolean).join("_") || "Report";
}

function buildDisplayName({ fullName, termLabel, academicYear }) {
  const { first, last } = normalizeNameParts(fullName);
  const safeFirst = String(first || "").replace(/\s+/g, "_");
  const safeLast = String(last || "").replace(/\s+/g, "_");
  const termToken = toReportTermToken(termLabel);
  const yearToken = String(academicYear || "").trim();

  // Example: Bello_Emeka_Midterm_Term1_2025/2026
  // If last name is missing, just use the first name.
  const nameToken = safeLast ? `${safeLast}_${safeFirst}` : safeFirst;
  return `${nameToken}_${termToken}_${yearToken}`.replace(/_+$/g, "");
}

function getBearerToken(auth) {
  const u = auth?.user || null;
  return (
    (u && typeof u.id_token === "string" && u.id_token) ||
    (u && typeof u.access_token === "string" && u.access_token) ||
    ""
  );
}

export default function StudentReportsPage() {
  const oidc = useAuth();
  const token = getBearerToken(oidc);

  // Use app_user only for profile display (name/school). Token comes from OIDC.
  const [appUser, setAppUser] = React.useState(() =>
    safeJsonParse(localStorage.getItem("app_user"), null)
  );

  const userObj =
    appUser?.user && typeof appUser.user === "object" ? appUser.user : appUser;

  const fullName =
    userObj?.full_name || userObj?.fullName || userObj?.name || "";

  const schoolName =
    userObj?.tenant_name ||
    userObj?.school_name ||
    userObj?.schoolName ||
    "";

  const roleLabel = "Student";

  // Sidebar expects classes list; we fetch it so we don't break existing UX.
  const [myClasses, setMyClasses] = React.useState([]);
  const [classesLoading, setClassesLoading] = React.useState(false);

  const [reports, setReports] = React.useState([]);
  const [loading, setLoading] = React.useState(false);
  const [err, setErr] = React.useState("");

  const [mobileOpen, setMobileOpen] = React.useState(false);

  const authHeaders = React.useMemo(() => {
    if (!token) return null;
    return { Authorization: `Bearer ${token}` };
  }, [token]);

  const loadClasses = React.useCallback(async () => {
    setClassesLoading(true);
    try {
      if (!authHeaders) {
        setMyClasses([]);
        return;
      }

      const res = await fetch(`${API_BASE}/student/classes`, {
        headers: { ...authHeaders },
        cache: "no-store",
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || data?.message || "Failed to load classes");
      }
      const list = Array.isArray(data?.classes)
        ? data.classes
        : Array.isArray(data)
        ? data
        : [];
      setMyClasses(list);
    } catch (_) {
      // Silent: classes are helpful for the sidebar but shouldn't block reports
      setMyClasses([]);
    } finally {
      setClassesLoading(false);
    }
  }, [authHeaders]);

  const loadReports = React.useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      if (!authHeaders) {
        setReports([]);
        setErr("You are not authenticated. Please log in again.");
        return;
      }

      const res = await fetch(`${API_BASE}/student/reports`, {
        headers: { ...authHeaders },
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || data?.message || "Failed to load reports");
      }

      const list = Array.isArray(data?.reports)
        ? data.reports
        : Array.isArray(data)
        ? data
        : [];

      // Most recent at the top.
      const sorted = [...list].sort((a, b) => {
        const da = new Date(
          a.generated_at || a.generatedAt || a.created_at || a.createdAt || 0
        ).getTime();
        const db = new Date(
          b.generated_at || b.generatedAt || b.created_at || b.createdAt || 0
        ).getTime();
        return db - da;
      });

      setReports(sorted);
    } catch (e) {
      setErr(e?.message || "Something went wrong");
      setReports([]);
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  React.useEffect(() => {
    // keep in sync if user changes (logout/login)
    setAppUser(safeJsonParse(localStorage.getItem("app_user"), null));
  }, []);

  React.useEffect(() => {
    if (!authHeaders) return;
    loadClasses();
    loadReports();
  }, [authHeaders, loadClasses, loadReports]);

  const handleLogout = React.useCallback(async () => {
    try {
      localStorage.removeItem("app_user");
    } catch {}

    try {
      if (oidc && typeof oidc.removeUser === "function") {
        await oidc.removeUser();
      }
    } catch (_) {}

    window.location.href = "/login";
  }, [oidc]);

  const openReport = React.useCallback(
    async (reportId) => {
      try {
        if (!authHeaders) {
          setErr("You are not authenticated. Please log in again.");
          return;
        }

        // IMPORTANT:
        // - Do NOT pass download=1 for "Open", otherwise backend will force Content-Disposition: attachment
        const res = await fetch(
          `${API_BASE}/student/reports/${encodeURIComponent(
            reportId
          )}/signed-url`,
          {
            headers: { ...authHeaders },
            cache: "no-store",
          }
        );

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            data?.error || data?.message || "Failed to get report link"
          );
        }

        const url =
          data?.url ||
          data?.signed_url ||
          data?.signedUrl ||
          data?.data?.url ||
          "";

        if (!url) throw new Error("No report URL returned");

        window.open(url, "_blank", "noopener,noreferrer");
      } catch (e) {
        setErr(e?.message || "Could not open report");
      }
    },
    [authHeaders]
  );

  const downloadReport = React.useCallback(
    async (reportId) => {
      try {
        if (!authHeaders) {
          setErr("You are not authenticated. Please log in again.");
          return;
        }

        const res = await fetch(
          `${API_BASE}/student/reports/${encodeURIComponent(
            reportId
          )}/signed-url?download=1`,
          {
            headers: { ...authHeaders },
            cache: "no-store",
          }
        );

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            data?.error || data?.message || "Failed to get report link"
          );
        }

        const url = data?.url || data?.signed_url || data?.signedUrl || "";
        if (!url) throw new Error("No report URL returned");

        // open in a new tab still triggers download because Content-Disposition=attachment
        window.open(url, "_blank", "noopener,noreferrer");
      } catch (e) {
        setErr(e?.message || "Could not download report");
      }
    },
    [authHeaders]
  );

  const content = (
    <Box sx={{ p: { xs: 2, md: 3 } }}>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ mb: 1.5 }}
      >
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 800 }}>
            Reports
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Your academic report PDFs (most recent first)
          </Typography>
        </Box>

        <Tooltip title="Refresh">
          <span>
            <IconButton
              onClick={loadReports}
              disabled={loading || !authHeaders}
              aria-label="Refresh reports"
            >
              <RefreshIcon />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>

      {err ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {err}
        </Alert>
      ) : null}

      <Paper
        elevation={0}
        sx={{
          borderRadius: 3,
          border: "1px solid",
          borderColor: "divider",
          overflow: "hidden",
        }}
      >
        <Box sx={{ px: 2, py: 1.5, bgcolor: "background.paper" }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            Available Reports
          </Typography>
        </Box>
        <Divider />

        {loading ? (
          <Box
            sx={{
              py: 5,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <CircularProgress />
          </Box>
        ) : reports.length === 0 ? (
          <Box sx={{ p: 2 }}>
            <Typography variant="body2" color="text.secondary">
              No reports found yet.
            </Typography>
          </Box>
        ) : (
          <List disablePadding>
            {reports.map((r, idx) => {
              const reportId = r.report_id || r.reportId || r.id;
              const termLabel = r.term_label || r.termLabel || r.term || "";
              const academicYear =
                r.academic_year || r.academicYear || "";
              const generatedAt =
                r.generated_at ||
                r.generatedAt ||
                r.created_at ||
                r.createdAt ||
                null;

              const displayName = buildDisplayName({
                fullName,
                termLabel,
                academicYear,
              });

              return (
                <React.Fragment key={reportId || idx}>
                  <ListItem
                    secondaryAction={
                      <Stack direction="row" spacing={1} alignItems="center">
                        <Button
                          variant="contained"
                          size="small"
                          onClick={() => openReport(reportId)}
                          disabled={!reportId || !authHeaders}
                        >
                          Open
                        </Button>
                        <Button
                          variant="outlined"
                          size="small"
                          onClick={() => downloadReport(reportId)}
                          disabled={!reportId || !authHeaders}
                        >
                          Download
                        </Button>
                      </Stack>
                    }
                    sx={{ py: 1.25, px: 2 }}
                  >
                    <ListItemText
                      primary={
                        <Typography sx={{ fontWeight: 700, fontSize: 14 }}>
                          {displayName}
                        </Typography>
                      }
                      secondary={
                        <Typography variant="caption" color="text.secondary">
                          {generatedAt
                            ? `Generated: ${new Date(
                                generatedAt
                              ).toLocaleString()}`
                            : ""}
                        </Typography>
                      }
                    />
                  </ListItem>
                  {idx < reports.length - 1 ? <Divider /> : null}
                </React.Fragment>
              );
            })}
          </List>
        )}
      </Paper>

      {classesLoading ? (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: "block", mt: 1 }}
        >
          Loading your classes…
        </Typography>
      ) : null}
    </Box>
  );

  return (
    <Box
      sx={{
        display: "flex",
        minHeight: "100vh",
        bgcolor: "background.default",
      }}
    >
      <StudentTopBar
        onMenuClick={() => setMobileOpen(true)}
        onLogout={handleLogout}
        fullName={fullName}
        roleLabel={roleLabel}
        schoolName={schoolName}
      />

      <StudentSidebar
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        activeView="reports"
        onViewChange={() => {}}
        myClasses={myClasses}
        selectedClassId={null}
        onSelectClass={() => {}}
      />

      <Box
        component="main"
        sx={{ flexGrow: 1, width: { md: "calc(100% - 260px)" } }}
      >
        {/* top bar spacer */}
        <Box sx={{ height: { xs: 56, sm: 64 } }} />
        {content}
      </Box>
    </Box>
  );
}
