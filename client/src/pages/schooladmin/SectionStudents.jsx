import { clearDemoSession } from "../../utils/demo";
// src/pages/schooladmin/SectionStudents.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  useAuth } from "react-oidc-context";
import { useNavigate,
  useParams } from "react-router-dom";

import {
  Toolbar,
  Box,
  Typography,
  Stack,
  Button,
  Paper,
  Alert,
  CircularProgress,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Pagination,
  Avatar,
  Chip,
  TableContainer,
  Checkbox,
  Backdrop,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import GroupAddIcon from "@mui/icons-material/GroupAdd";
import SchoolAdminSidebar from "../../components/SchoolAdminSidebar";
import SchoolAdminTopBar from "../../components/SchoolAdminTopBar";

const API_BASE = process.env.REACT_APP_API_URL || "";

// Map section.year_level (G7, G8...) → possible student.year_level values
const SECTION_TO_STUDENT_YEAR_MAP = {
  G1: ["Grade 1", "Year 1"],
  G2: ["Grade 2", "Year 2"],
  G3: ["Grade 3", "Year 3"],
  G4: ["Grade 4", "Year 4"],
  G5: ["Grade 5", "Year 5"],
  G6: ["Grade 6", "Year 6"],
  G7: ["Grade 7", "Year 7"],
  G8: ["Grade 8", "Year 8"],
  G9: ["Grade 9", "Year 9"],
  G10: ["Grade 10", "Year 10"],
  G11: ["Grade 11", "Year 11"],
  G12: ["Grade 12", "Year 12"],
};

export default function SectionStudents() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { sectionId } = useParams();

  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const handleSidebarViewChange = (view) => {
    if (view === "dashboard") navigate("/schooladmin/dashboard");
    else if (view === "accounts") navigate("/schooladmin/accounts");
    else if (view === "classes") navigate("/schooladmin/sections");
  };

  const [section, setSection] = useState(null);
  const [loadingSection, setLoadingSection] = useState(true);

  const [students, setStudents] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  // Add-student dialog
  const [addOpen, setAddOpen] = useState(false);
  const [candidateStudents, setCandidateStudents] = useState([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);

  // NEW: selected candidates + bulk enrolling
  const [selectedCandidateIds, setSelectedCandidateIds] = useState(() => new Set());
  const [bulkEnrolling, setBulkEnrolling] = useState(false);

  // NEW: candidate search (client-side filter)
  const [candidateSearch, setCandidateSearch] = useState("");

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const fullName = appUser?.full_name || "School Admin";
  const school =
    appUser?.school || appUser?.tenant_name || appUser?.tenant_code || "My School";
  const avatarUrl = appUser?.avatar_url || "";

// Avatar upload (kept non-breaking; upload handler intentionally no-op on this page)
const fileInputRef = useRef(null);
const [uploadingAvatar] = useState(false);

const handleAvatarClick = () => {
  if (fileInputRef.current) fileInputRef.current.click();
};

const handleAvatarSelected = () => {
  // Intentionally no-op for this page to avoid changing behavior.
};

  const enrolledIds = useMemo(
    () => new Set(students.map((s) => s.student_id)),
    [students]
  );

  const filteredCandidateStudents = useMemo(() => {
    const q = (candidateSearch || "").trim().toLowerCase();
    if (!q) return candidateStudents;

    return candidateStudents.filter((s) => {
      const fullNameVal = (s.full_name || "").toLowerCase();
      const emailVal = (s.email || "").toLowerCase();
      const studentNoVal = (s.student_no || "").toLowerCase();
      const yearLevelVal = (s.year_level || "").toLowerCase();
      return (
        fullNameVal.includes(q) ||
        emailVal.includes(q) ||
        studentNoVal.includes(q) ||
        yearLevelVal.includes(q)
      );
    });
  }, [candidateStudents, candidateSearch]);

  // -------- LOGOUT ----------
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


  // -------- LOAD SECTION DETAILS ----------
  useEffect(() => {
    async function loadSection() {
      if (!auth.isAuthenticated || !auth.user || !sectionId) {
        return;
      }
      setLoadingSection(true);
      setError("");
      try {
        const token = auth.user.id_token;
        const res = await fetch(`${API_BASE}/schooladmin/sections/${sectionId}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load section");
        setSection(data);
      } catch (err) {
        console.error("loadSection (schooladmin) error:", err);
        setError(err.message || "Failed to load section");
      } finally {
        setLoadingSection(false);
      }
    }

    loadSection();
  }, [auth.isAuthenticated, auth.user, sectionId]);

  // -------- LOAD SECTION STUDENTS ----------
  useEffect(() => {
    async function loadStudents() {
      if (!auth.isAuthenticated || !auth.user || !sectionId) {
        return;
      }
      setLoadingStudents(true);
      setError("");
      setInfo("");

      try {
        const token = auth.user.id_token;
        const res = await fetch(
          `${API_BASE}/schooladmin/sections/${sectionId}/students?page=${page}&limit=${limit}&search=${encodeURIComponent(
            search
          )}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        const data = await res.json();
        if (!res.ok)
          throw new Error(data.error || "Failed to load section students");

        setStudents(data.items || data || []);
        setTotalPages(data.totalPages || 1);
      } catch (err) {
        console.error("loadStudents (schooladmin) error:", err);
        setError(err.message || "Failed to load section students");
      } finally {
        setLoadingStudents(false);
      }
    }

    loadStudents();
  }, [auth.isAuthenticated, auth.user, sectionId, page, limit, search, reloadKey]);

  const handleSearchChange = (evt) => {
    setSearch(evt.target.value);
    setPage(1);
  };

  // ---------- LOAD CANDIDATES ----------
  const loadCandidateStudents = async () => {
    if (!auth.user || !section) return;

    const sectionYearCode = section.year_level || null;
    const possibleYearLevels =
      SECTION_TO_STUDENT_YEAR_MAP[sectionYearCode] ||
      (sectionYearCode ? [sectionYearCode] : []);

    setLoadingCandidates(true);
    setCandidateStudents([]);
    try {
      const token = auth.user.id_token;

      const yearLevelParam = possibleYearLevels[0] || null;

      const url = `${API_BASE}/schooladmin/students?page=1&limit=300${
        yearLevelParam ? `&year_level=${encodeURIComponent(yearLevelParam)}` : ""
      }`;

      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to load students for section");

      let items = data.items || data || [];

      if (possibleYearLevels.length > 0) {
        items = items.filter((s) => possibleYearLevels.includes(s.year_level));
      }

      setCandidateStudents(items);
    } catch (err) {
      console.error("loadCandidateStudents (schooladmin) error:", err);
      setError(err.message || "Failed to load students for this year level");
    } finally {
      setLoadingCandidates(false);
    }
  };

  const handleOpenAdd = () => {
    setAddOpen(true);
    setError("");
    setInfo("");
    setSelectedCandidateIds(new Set());
    setCandidateSearch("");
    loadCandidateStudents();
  };

  const handleCloseAdd = () => {
    // Prevent closing while enrolling (keeps UX consistent)
    if (bulkEnrolling) return;
    setAddOpen(false);
  };

  // NEW: bulk enroll selected
  const handleToggleCandidate = (studentId) => {
    setSelectedCandidateIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const handleEnrollSelected = async () => {
    if (!auth.user || !sectionId) return;
    if (bulkEnrolling) return;

    const ids = Array.from(selectedCandidateIds);
    if (ids.length === 0) return;

    setError("");
    setInfo("");
    setBulkEnrolling(true);

    try {
      const token = auth.user.id_token;

      for (const studentId of ids) {
        const res = await fetch(
          `${API_BASE}/schooladmin/sections/${sectionId}/students`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ student_id: studentId }),
          }
        );

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to enroll one or more students");
        }
      }

      setInfo("Selected students enrolled");
      setSelectedCandidateIds(new Set());
      setReloadKey((prev) => prev + 1);
      loadCandidateStudents();

      // NEW: auto-close dialog after successful enrollment
      setAddOpen(false);
    } catch (err) {
      console.error("handleEnrollSelected (schooladmin) error:", err);
      setError(err.message || "Failed to enroll selected students");
    } finally {
      setBulkEnrolling(false);
    }
  };

  const handleClickStudent = (student) => {
    navigate(
      `/schooladmin/students/${student.student_id}/profile?sectionId=${sectionId}`
    );
  };

  const sectionTitle = section
    ? `${section.code} • ${section.class_name || "Class"}`
    : "Section Students";

  const resolvedStudentYearLevel = (() => {
    if (!section) return "-";
    const sectionYearCode = section.year_level || "";
    const options = SECTION_TO_STUDENT_YEAR_MAP[sectionYearCode];
    if (options && options.length > 0) return options[0];
    return sectionYearCode || "-";
  })();

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
      }}
    >
      <SchoolAdminTopBar
  isMdUp={isMdUp}
  onOpenMobileNav={() => setSidebarOpen(true)}
  fullName={fullName}
  school={`${school} • Section Students`}
  avatarUrl={avatarUrl}
  uploadingAvatar={uploadingAvatar}
  fileInputRef={fileInputRef}
  onAvatarSelected={handleAvatarSelected}
  onAvatarClick={handleAvatarClick}
  onLogout={handleLogout}
/>
{/* Spacer for fixed AppBar */}
<Toolbar />


      <Box sx={{ flexGrow: 1, display: "flex" }}>
        <SchoolAdminSidebar
          activeView="classes"
          onViewChange={handleSidebarViewChange}
          mobileOpen={sidebarOpen}
          onCloseMobile={() => setSidebarOpen(false)}
        />

        <Box sx={{ flexGrow: 1, display: "flex", flexDirection: "column" }}>
          <Box sx={{ flexGrow: 1, p: { xs: 3, md: 4 } }}>
        <Paper
          elevation={3}
          sx={{
            mb: 3,
            p: { xs: 2.5, md: 3 },
            borderRadius: 3,
          }}
        >
          <Stack
            direction={{ xs: "column", md: "row" }}
            justifyContent="space-between"
            alignItems={{ xs: "flex-start", md: "center" }}
            spacing={2}
          >
            <Box>
              <Typography variant="h5" fontWeight="bold" sx={{ mb: 0.5 }}>
                {sectionTitle}
              </Typography>
              {section && (
                <Typography
                  variant="body2"
                  sx={{ opacity: 0.75, maxWidth: 640 }}
                >
                  Year level: <strong>{resolvedStudentYearLevel || "-"}</strong>{" "}
                  &bull; Subject:{" "}
                  <strong>{section.subject_name || "Homeroom"}</strong> &bull;
                  Teacher:{" "}
                  <strong>
                    {section.teacher_name
                      ? `${section.teacher_name} (${section.teacher_email})`
                      : "-"}
                  </strong>
                </Typography>
              )}
            </Box>

            <Stack direction="row" spacing={1}>
              <TextField
                size="small"
                label="Search students"
                value={search}
                onChange={handleSearchChange}
                placeholder="Name, email, student no..."
              />
              <Button
                variant="contained"
                startIcon={<GroupAddIcon />}
                onClick={handleOpenAdd}
                disabled={!sectionId || !section}
              >
                Add Student
              </Button>
            </Stack>
          </Stack>
        </Paper>

        {error && (
          <Alert
            severity="error"
            sx={{ mb: 2 }}
            onClose={() => setError("")}
          >
            {error}
          </Alert>
        )}

        {info && (
          <Alert
            severity="success"
            sx={{ mb: 2 }}
            onClose={() => setInfo("")}
          >
            {info}
          </Alert>
        )}

        <Paper
          elevation={2}
          sx={{
            p: 2,
            borderRadius: 3,
          }}
        >
          {loadingSection || loadingStudents ? (
            <Box sx={{ textAlign: "center", py: 4 }}>
              <CircularProgress />
            </Box>
          ) : students.length === 0 ? (
            <Box sx={{ py: 2 }}>
              <Typography variant="body1" sx={{ mb: 1 }}>
                No students currently enrolled in this section.
              </Typography>
              <Typography variant="body2" sx={{ opacity: 0.75 }}>
                Use &quot;Add Student&quot; to enroll students from this school
                into this section.
              </Typography>
            </Box>
          ) : (
            <>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Student</TableCell>
                      <TableCell>Student No</TableCell>
                      <TableCell>Year Level</TableCell>
                      <TableCell>Email</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {students.map((stu) => (
                      <TableRow
                        key={
                          stu.enrollment_id || `${stu.student_id}-${stu.section_id}`
                        }
                        hover
                        sx={{ cursor: "pointer" }}
                        onClick={() => handleClickStudent(stu)}
                      >
                        <TableCell>
                          <Stack direction="row" spacing={1} alignItems="center">
                            <Avatar
                              src={stu.avatar_url || undefined}
                              sx={{ width: 32, height: 32 }}
                            >
                              {!stu.avatar_url && stu.full_name
                                ? stu.full_name.charAt(0)
                                : null}
                            </Avatar>
                            <Box>
                              <Typography variant="body2">{stu.full_name}</Typography>
                              <Typography variant="caption" sx={{ opacity: 0.7 }}>
                                {stu.active ? "Active" : "Inactive"}
                              </Typography>
                            </Box>
                          </Stack>
                        </TableCell>
                        <TableCell>{stu.student_no || "-"}</TableCell>
                        <TableCell>{stu.year_level || "-"}</TableCell>
                        <TableCell>{stu.email}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>

              <Box
                sx={{
                  display: "flex",
                  justifyContent: "flex-end",
                  mt: 2,
                }}
              >
                <Pagination
                  count={totalPages}
                  page={page}
                  onChange={(_, value) => setPage(value)}
                  color="primary"
                />
              </Box>
            </>
          )}
        </Paper>
      </Box>

      {/* ADD STUDENT DIALOG */}
      <Dialog
        open={addOpen}
        onClose={handleCloseAdd}
        maxWidth="md"
        fullWidth
        disableEscapeKeyDown={bulkEnrolling}
      >
        <DialogTitle>Add Student to Section</DialogTitle>

        {/* SkoolHarbor-branded loading overlay while enrolling */}
        <Backdrop
          open={bulkEnrolling}
          sx={{
            position: "absolute",
            zIndex: (theme) => theme.zIndex.modal + 1,
            color: "inherit",
            backdropFilter: "blur(2px)",
            backgroundColor: "rgba(255,255,255,0.65)",
          }}
        >
          <Stack spacing={1.25} alignItems="center">
            <CircularProgress
              size={44}
              thickness={4}
              sx={{
                color: "primary.main", // uses SkoolHarbor theme primary
              }}
            />
            <Typography variant="body2" sx={{ color: "text.primary" }}>
              Enrolling students...
            </Typography>
          </Stack>
        </Backdrop>

        <DialogContent dividers>
          <Stack spacing={2}>
            <Typography variant="body2" sx={{ opacity: 0.7 }}>
              You are adding students into section{" "}
              <strong>{section?.code}</strong> (Year level{" "}
              <strong>{resolvedStudentYearLevel || "-"}</strong>) for{" "}
              <strong>{school}</strong>.
            </Typography>

            <TextField
              size="small"
              label="Search students"
              value={candidateSearch}
              onChange={(e) => setCandidateSearch(e.target.value)}
              placeholder="Search by name, email, student no..."
              disabled={loadingCandidates || bulkEnrolling}
            />

            {loadingCandidates ? (
              <Box
                sx={{
                  py: 3,
                  display: "flex",
                  justifyContent: "center",
                }}
              >
                <CircularProgress size={24} />
              </Box>
            ) : filteredCandidateStudents.length === 0 ? (
              <Typography
                variant="body2"
                sx={{ opacity: 0.7, fontStyle: "italic" }}
              >
                No students found.
              </Typography>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Student</TableCell>
                      <TableCell>Student No</TableCell>
                      <TableCell>Year Level</TableCell>
                      <TableCell align="right">Select</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filteredCandidateStudents.map((stu) => {
                      const alreadyEnrolled = enrolledIds.has(stu.student_id);
                      const isSelected = selectedCandidateIds.has(stu.student_id);
                      const disableSelect = alreadyEnrolled || bulkEnrolling;

                      return (
                        <TableRow key={stu.student_id} hover>
                          <TableCell>
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Avatar
                                src={stu.avatar_url || undefined}
                                sx={{ width: 28, height: 28 }}
                              >
                                {!stu.avatar_url && stu.full_name
                                  ? stu.full_name.charAt(0)
                                  : null}
                              </Avatar>
                              <Box>
                                <Typography variant="body2">{stu.full_name}</Typography>
                                <Typography variant="caption" sx={{ opacity: 0.7 }}>
                                  {stu.email}
                                </Typography>
                              </Box>
                            </Stack>
                          </TableCell>
                          <TableCell>{stu.student_no || "-"}</TableCell>
                          <TableCell>{stu.year_level || "-"}</TableCell>
                          <TableCell align="right">
                            {alreadyEnrolled ? (
                              <Chip
                                size="small"
                                label="Already in section"
                                color="default"
                                variant="outlined"
                              />
                            ) : (
                              <Checkbox
                                checked={isSelected}
                                disabled={disableSelect}
                                onChange={() => handleToggleCandidate(stu.student_id)}
                                inputProps={{ "aria-label": "Select student" }}
                              />
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            onClick={handleEnrollSelected}
            disabled={
              bulkEnrolling ||
              loadingCandidates ||
              selectedCandidateIds.size === 0 ||
              !sectionId
            }
          >
            {bulkEnrolling ? "Enrolling..." : "Enroll Selected"}
          </Button>
          <Button onClick={handleCloseAdd} disabled={bulkEnrolling}>
            Close
          </Button>
        </DialogActions>
      </Dialog>

      {/* FOOTER */}
      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          opacity: 0.7,
          borderTop: (theme) => `1px solid ${theme.palette.divider}`,
          backgroundColor: "background.paper",
        }}
      >
        <Typography variant="caption">
          © 2025 South Pacific Software Solutions Nigeria Limited. All rights
          reserved.
        </Typography>
      </Box>
        </Box>
      </Box>
    </Box>
  );
}
