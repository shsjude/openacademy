import { clearDemoSession } from "../../utils/demo";
// C:\Users\otunb\openacademy\client\src\pages\teacher\TeacherStudentSearchPage.jsx
import React from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "react-oidc-context";

import {
  Box,
  Paper,
  Typography,
  List,
  ListItemButton,
  ListItemText,
  Divider,
  CircularProgress,
  Button,
  Chip,
  Toolbar,
  Breadcrumbs,
  Link,
  Stack,
  TextField,
  InputAdornment,
  IconButton,
  Avatar,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import SchoolIcon from "@mui/icons-material/School";

import TeacherTopBar from "../../components/TeacherTopBar";
import TeacherSidebar from "../../components/TeacherSidebar";
import { API_BASE } from "../../utils/api";

const BRAND_NAME = "SkoolHarbor";

async function readJsonSafe(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export default function TeacherStudentSearchPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sp, setSp] = useSearchParams();

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "Teacher";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  // Keep dashboard shell consistent
  const [avatarUrl, setAvatarUrl] = React.useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const fileInputRef = React.useRef(null);

  const token = auth?.user?.id_token;

  // ✅ Use this everywhere (fixes lint + standardizes auth)
  const authHeaders = React.useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : null),
    [token]
  );

  // --- sidebar (mobile) ---
  const [sidebarMobileOpen, setSidebarMobileOpen] = React.useState(false);

  // query
  const q = (sp.get("q") || "").trim();

  // seeded results from dashboard quick-search
  const seeded = location.state?.seededResults;
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [results, setResults] = React.useState(Array.isArray(seeded) ? seeded : []);

  // local search input
  const [localQ, setLocalQ] = React.useState(q);

  React.useEffect(() => {
    setLocalQ(q);
  }, [q]);

  React.useEffect(() => {
    let mounted = true;

    const run = async () => {
      if (!q) {
        if (mounted) {
          setResults([]);
          setError("");
        }
        return;
      }

      if (!authHeaders) {
        if (mounted) setError("Unauthorized (missing token). Please login again.");
        return;
      }

      try {
        setLoading(true);
        setError("");

        const res = await fetch(
          `${API_BASE}/teacher/students/search?q=${encodeURIComponent(q)}&limit=25`,
          { headers: authHeaders }
        );

        const data = await readJsonSafe(res);
        if (!res.ok) throw new Error(data?.error || "Failed to search students");

        const items = data?.items || data?.results || data?.students || [];
        if (mounted) setResults(Array.isArray(items) ? items : []);
      } catch (e) {
        if (mounted) setError(e?.message || "Search failed");
      } finally {
        if (mounted) setLoading(false);
      }
    };

    run();
    return () => {
      mounted = false;
    };
  }, [q, authHeaders]);

  const openProfile = (s) => {
    const sid = s?.student_id || s?.id || s?.studentId;
    if (!sid) return;

    navigate(`/teacher/students/${encodeURIComponent(sid)}`, {
      state: {
        from: `${location.pathname}${location.search}`,
      },
    });
  };

  const handleBack = () => {
    const from = location.state?.from;
    if (from) {
      navigate(from);
      return;
    }
    navigate("/teacher/dashboard");
  };

  const handleLocalSubmit = (e) => {
    e.preventDefault();
    const term = (localQ || "").trim();
    if (!term) {
      setSp({});
      return;
    }
    setSp({ q: term });
  };

  const clearSearch = () => {
    setLocalQ("");
    setSp({});
  };

  // LOGOUT (same as dashboard)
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
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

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

      if (!authHeaders) {
        alert("You are not authenticated.");
        event.target.value = "";
        return;
      }

      setUploadingAvatar(true);

      const formData = new FormData();
      formData.append("avatar", file);

      const res = await fetch(`${API_BASE}/auth/me/avatar`, {
        method: "POST",
        headers: authHeaders, // ✅ consistent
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

  const activeView = "students";
  const noop = () => {};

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
        upcomingCount={0}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarClick={handleAvatarClick}
        onAvatarSelected={handleAvatarSelected}
        onLogout={handleLogout}
        onCalendarClick={() => navigate("/teacher/dashboard")}
        sidebarMobileOpen={sidebarMobileOpen}
        onToggleSidebar={() => setSidebarMobileOpen((prev) => !prev)}
        searchValue={localQ}
        onSearchChange={(e) => setLocalQ(e.target.value)}
        onSearchSubmit={() => {
          const term = (localQ || "").trim();
          if (!term) return;
          setSp({ q: term });
        }}
      />

      <Toolbar />

      <Box sx={{ flexGrow: 1, display: "flex", alignItems: "stretch", pb: 3 }}>
        <TeacherSidebar
          activeView={activeView}
          onViewChange={(view) => {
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
          }}
          selectedClassId={null}
          selectedSection={null}
          classes={[]}
          classesLoading={false}
          classesError={""}
          onSelectClass={noop}
          mobileOpen={sidebarMobileOpen}
          onCloseMobile={() => setSidebarMobileOpen(false)}
        />

        <Box sx={{ flexGrow: 1, px: { xs: 2.5, md: 4 }, pt: { xs: 2, md: 3 }, pb: 4 }}>
          <Box sx={{ maxWidth: 1200, mx: "auto" }}>
            <Box sx={{ mb: 2.5 }}>
              <Breadcrumbs sx={{ mb: 1 }} aria-label="breadcrumb">
                <Link
                  underline="hover"
                  color="inherit"
                  sx={{ cursor: "pointer" }}
                  onClick={() => navigate("/teacher/dashboard")}
                >
                  Dashboard
                </Link>
                <Typography color="text.primary">Student Search</Typography>
              </Breadcrumbs>

              <Stack
                direction={{ xs: "column", md: "row" }}
                spacing={1.5}
                alignItems={{ xs: "stretch", md: "center" }}
                justifyContent="space-between"
              >
                <Box>
                  <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.25 }}>
                    Student Search
                  </Typography>
                  <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }}>
                    Search and open a student profile.
                  </Typography>
                </Box>

                <Stack direction="row" spacing={1} alignItems="center" justifyContent="flex-end">
                  <Button
                    variant="outlined"
                    startIcon={<ArrowBackIcon />}
                    sx={{ borderRadius: 999, textTransform: "none" }}
                    onClick={handleBack}
                  >
                    Back
                  </Button>
                </Stack>
              </Stack>
            </Box>

            <Paper
              elevation={3}
              sx={{
                p: 2,
                borderRadius: 3,
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226,232,240,0.9)",
                mb: 2,
              }}
            >
              <Box
                component="form"
                onSubmit={handleLocalSubmit}
                sx={{
                  display: "flex",
                  gap: 1,
                  alignItems: "center",
                  flexWrap: "wrap",
                }}
              >
                <TextField
                  value={localQ}
                  onChange={(e) => setLocalQ(e.target.value)}
                  placeholder="Search by name or student number…"
                  size="small"
                  fullWidth
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" />
                      </InputAdornment>
                    ),
                    endAdornment: localQ ? (
                      <InputAdornment position="end">
                        <IconButton size="small" onClick={clearSearch} aria-label="clear search">
                          <ClearIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ) : null,
                  }}
                  sx={{ minWidth: { xs: "100%", md: 520 } }}
                />

                <Button
                  type="submit"
                  variant="contained"
                  sx={{ borderRadius: 999, textTransform: "none" }}
                  disabled={!localQ.trim()}
                >
                  Search
                </Button>

                {q ? (
                  <Chip
                    icon={<SchoolIcon />}
                    label={`Showing results for: ${q}`}
                    variant="outlined"
                    sx={{ borderRadius: 999, ml: { xs: 0, md: "auto" } }}
                  />
                ) : (
                  <Chip
                    label="Enter a search term"
                    variant="outlined"
                    sx={{ borderRadius: 999, ml: { xs: 0, md: "auto" } }}
                  />
                )}
              </Box>
            </Paper>

            <Paper
              elevation={3}
              sx={{
                p: 0,
                borderRadius: 3,
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226,232,240,0.9)",
                overflow: "hidden",
              }}
            >
              <Box sx={{ px: 2, py: 1.75, borderBottom: "1px solid rgba(226,232,240,0.9)" }}>
                <Typography sx={{ fontWeight: 800 }}>
                  Results{" "}
                  {q ? (
                    <Typography component="span" sx={{ color: "text.secondary", fontWeight: 600 }}>
                      ({results.length})
                    </Typography>
                  ) : null}
                </Typography>
              </Box>

              {loading ? (
                <Box sx={{ py: 3, px: 2, display: "flex", alignItems: "center", gap: 1 }}>
                  <CircularProgress size={20} />
                  <Typography variant="body2">Searching…</Typography>
                </Box>
              ) : error ? (
                <Box sx={{ py: 2.5, px: 2 }}>
                  <Typography color="error" variant="body2" sx={{ fontWeight: 600 }}>
                    {error}
                  </Typography>
                </Box>
              ) : !q ? (
                <Box sx={{ py: 3, px: 2 }}>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    Start by typing a student name or student number.
                  </Typography>
                </Box>
              ) : results.length === 0 ? (
                <Box sx={{ py: 3, px: 2 }}>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    No students found.
                  </Typography>
                </Box>
              ) : (
                <List disablePadding>
                  {results.map((s, idx) => {
                    const sid = s.student_id || s.id || s.studentId || `${idx}`;
                    const primary = s.full_name || s.name || "Student";
                    const secondary = [
                      s.student_no ? `Student No: ${s.student_no}` : null,
                      s.year_level ? `Year ${s.year_level}` : null,
                    ]
                      .filter(Boolean)
                      .join(" • ");

                    const initials = (primary || "")
                      .split(" ")
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((p) => p[0].toUpperCase())
                      .join("");

                    return (
                      <React.Fragment key={sid}>
                        <ListItemButton
                          onClick={() => openProfile(s)}
                          sx={{
                            py: 1.25,
                            px: 2,
                            alignItems: "center",
                            gap: 1.5,
                          }}
                        >
                          <Avatar
                            sx={{
                              width: 34,
                              height: 34,
                              fontSize: 13,
                              fontWeight: 800,
                              bgcolor: "rgba(59, 130, 246, 0.12)",
                              color: "rgb(37, 99, 235)",
                            }}
                          >
                            {initials || "S"}
                          </Avatar>

                          <ListItemText
                            primary={<Typography sx={{ fontWeight: 800 }}>{primary}</Typography>}
                            secondary={
                              <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }}>
                                {secondary || "—"}
                              </Typography>
                            }
                          />

                          <Chip size="small" label="Open" variant="outlined" sx={{ borderRadius: 999 }} />
                        </ListItemButton>

                        {idx !== results.length - 1 ? <Divider /> : null}
                      </React.Fragment>
                    );
                  })}
                </List>
              )}

              <Box
                sx={{
                  px: 2,
                  py: 2,
                  borderTop: "1px solid rgba(226,232,240,0.9)",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 1,
                  flexWrap: "wrap",
                }}
              >
                <Button
                  variant="outlined"
                  sx={{ borderRadius: 999, textTransform: "none" }}
                  startIcon={<ArrowBackIcon />}
                  onClick={handleBack}
                >
                  Back
                </Button>

                <Button
                  variant="contained"
                  sx={{ borderRadius: 999, textTransform: "none" }}
                  onClick={() => navigate("/teacher/dashboard")}
                >
                  Go to Dashboard
                </Button>
              </Box>
            </Paper>
          </Box>
        </Box>
      </Box>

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
