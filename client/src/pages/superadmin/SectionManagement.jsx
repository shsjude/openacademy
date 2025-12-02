// src/pages/superadmin/SectionManagement.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import { useLocation, useNavigate } from "react-router-dom";

import {
  AppBar,
  Toolbar,
  Box,
  Typography,
  Stack,
  Button,
  Paper,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Alert,
  CircularProgress,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Pagination,
  ListSubheader,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";

const API_BASE = "http://localhost:3001";

// Grade 1–12 list
const YEAR_LEVELS = [
  { value: "G1", label: "Grade 1" },
  { value: "G2", label: "Grade 2" },
  { value: "G3", label: "Grade 3" },
  { value: "G4", label: "Grade 4" },
  { value: "G5", label: "Grade 5" },
  { value: "G6", label: "Grade 6" },
  { value: "G7", label: "Grade 7" },
  { value: "G8", label: "Grade 8" },
  { value: "G9", label: "Grade 9" },
  { value: "G10", label: "Grade 10" },
  { value: "G11", label: "Grade 11" },
  { value: "G12", label: "Grade 12" },
];

function useQuery() {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export default function SectionManagement() {
  const auth = useAuth();
  const navigate = useNavigate();
  const query = useQuery();

  const [tenants, setTenants] = useState([]);
  const [selectedTenant, setSelectedTenant] = useState("");
  const [loadingTenants, setLoadingTenants] = useState(true);

  const [sections, setSections] = useState([]);
  const [loadingSections, setLoadingSections] = useState(false);

  const [teachers, setTeachers] = useState([]);
  const [loadingTeachers, setLoadingTeachers] = useState(false);

  // Global subject list (Homeroom + IGCSE + IB + NERDC + A-Level)
  const [globalSubjects, setGlobalSubjects] = useState([]);
  const [loadingSubjects, setLoadingSubjects] = useState(false);

  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");

  const [addOpen, setAddOpen] = useState(false);
  const [savingSection, setSavingSection] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newTeacherId, setNewTeacherId] = useState("");
  const [newYearLevel, setNewYearLevel] = useState("");
  const [newSubjectId, setNewSubjectId] = useState(""); // "" = Homeroom

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // used to force reload of sections after add/delete even when page stays 1
  const [reloadKey, setReloadKey] = useState(0);

  const selectedTenantObj = tenants.find(
    (t) => t.tenant_id === selectedTenant
  );

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const fullName = appUser?.full_name || "Super Admin";

  // Group global subjects by curriculum for the dropdown
  const groupedSubjects = useMemo(() => {
    const byCurriculum = {};
    globalSubjects.forEach((subj) => {
      const key = subj.curriculum_name || "Other";
      if (!byCurriculum[key]) byCurriculum[key] = [];
      byCurriculum[key].push(subj);
    });
    console.log("groupedSubjects:", byCurriculum);
    return byCurriculum;
  }, [globalSubjects]);

  // -------- LOAD TENANTS ----------
  useEffect(() => {
    async function loadTenants() {
      if (!auth.isAuthenticated || !auth.user) return;
      setLoadingTenants(true);
      setError("");

      try {
        const token = auth.user.id_token;

        const res = await fetch(`${API_BASE}/superadmin/tenants`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load tenants");

        setTenants(data);

        const fromQuery = query.get("tenantId");
        if (fromQuery && data.some((t) => t.tenant_id === fromQuery)) {
          setSelectedTenant(fromQuery);
        }
      } catch (err) {
        console.error("loadTenants error:", err);
        setError(err.message || "Failed to load schools");
      } finally {
        setLoadingTenants(false);
      }
    }

    loadTenants();
  }, [auth.isAuthenticated, auth.user, query]);

  // -------- LOAD TEACHERS ----------
  useEffect(() => {
    if (!selectedTenant || !auth.isAuthenticated || !auth.user) return;

    async function loadTeachers() {
      setLoadingTeachers(true);
      setError("");

      try {
        const token = auth.user.id_token;

        const res = await fetch(
          `${API_BASE}/superadmin/users?tenant_id=${selectedTenant}&role=TEACHER&page=1&limit=200&search=`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load teachers");

        setTeachers(data.items || []);
      } catch (err) {
        console.error("loadTeachers error:", err);
        setError(err.message || "Failed to load teachers");
      } finally {
        setLoadingTeachers(false);
      }
    }

    loadTeachers();
  }, [selectedTenant, auth.isAuthenticated, auth.user]);

  // -------- LOAD GLOBAL SUBJECTS ----------
  useEffect(() => {
    async function loadSubjects() {
      if (!auth.isAuthenticated || !auth.user) return;

      setLoadingSubjects(true);

      try {
        const token = auth.user.id_token;

        const res = await fetch(`${API_BASE}/superadmin/global-subjects`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load subjects");

        console.log("Loaded subjects:", data);
        setGlobalSubjects(data || []);
      } catch (err) {
        console.error("loadSubjects error:", err);
        setError((prev) => prev || err.message || "Failed to load subjects");
      } finally {
        setLoadingSubjects(false);
      }
    }

    loadSubjects();
  }, [auth.isAuthenticated, auth.user]);

  // -------- LOAD SECTIONS ----------
  useEffect(() => {
    if (!selectedTenant || !auth.isAuthenticated || !auth.user) return;

    async function loadSections() {
      setLoadingSections(true);
      setError("");
      setInfo("");

      try {
        const token = auth.user.id_token;

        const res = await fetch(
          `${API_BASE}/superadmin/sections?tenant_id=${selectedTenant}&page=${page}&limit=${limit}&search=${encodeURIComponent(
            search
          )}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load sections");

        setSections(data.items || []);
        setTotalPages(data.totalPages || 1);
      } catch (err) {
        console.error("loadSections error:", err);
        setError(err.message || "Failed to load sections");
      } finally {
        setLoadingSections(false);
      }
    }

    loadSections();
  }, [
    selectedTenant,
    page,
    limit,
    search,
    auth.isAuthenticated,
    auth.user,
    reloadKey, // <--- force reload on add/delete
  ]);

  const handleTenantChange = (evt) => {
    setSelectedTenant(evt.target.value);
    setPage(1);
    setSearch("");
    setSections([]);
  };

  const handleBack = () => {
    navigate("/superadmin/dashboard");
  };

  const resetAddDialogState = () => {
    setNewCode("");
    setNewTeacherId("");
    setNewYearLevel("");
    setNewSubjectId("");
  };

  const handleOpenAdd = () => {
    setError("");
    setInfo("");
    resetAddDialogState();
    setAddOpen(true);
  };

  const handleSubjectChange = (event) => {
    const value = event.target.value;
    console.log("handleSubjectChange raw value:", value, "type:", typeof value);
    // store everything as string so it matches MenuItem values
    setNewSubjectId(String(value));
  };

  useEffect(() => {
    console.log("newSubjectId state updated:", newSubjectId);
  }, [newSubjectId]);

  const handleCreateSection = async () => {
    if (!auth.user || !selectedTenant) return;

    if (!newCode.trim()) {
      setError("Section code is required (e.g. G6A, G6B, G6-MATH-A)");
      return;
    }
    if (!newYearLevel) {
      setError("Year level is required (Grade 1–12)");
      return;
    }
    if (!newTeacherId) {
      setError("Please select a teacher");
      return;
    }

    try {
      setSavingSection(true);
      setError("");
      setInfo("");

      const token = auth.user.id_token;

      console.log("Posting section payload:", {
        tenant_id: selectedTenant,
        code: newCode,
        teacher_user_id: newTeacherId,
        year_level: newYearLevel,
        // send the UUID/string directly, not Number(...)
        subject_id: newSubjectId || null,
      });

      const res = await fetch(`${API_BASE}/superadmin/sections`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tenant_id: selectedTenant,
          code: newCode,
          teacher_user_id: newTeacherId,
          year_level: newYearLevel,
          // "" = Homeroom (no subject)
          subject_id: newSubjectId || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create section");

      setInfo("Section created successfully");
      setAddOpen(false);
      resetAddDialogState();

      // reset listing to first page and force reload
      setPage(1);
      setSearch("");
      setReloadKey((prev) => prev + 1);
    } catch (err) {
      console.error("handleCreateSection error:", err);
      setError(err.message || "Failed to create section");
    } finally {
      setSavingSection(false);
    }
  };

  const handleConfirmDelete = (section) => {
    setDeleteTarget(section);
    setDeleteOpen(true);
    setError("");
    setInfo("");
  };

  const handleDeleteSection = async () => {
    if (!deleteTarget || !auth.user) return;

    try {
      setDeleting(true);
      setError("");
      setInfo("");

      const token = auth.user.id_token;

      const res = await fetch(
        `${API_BASE}/superadmin/sections/${deleteTarget.section_id}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete section");

      setInfo(data.message || "Section deleted");
      setDeleteOpen(false);
      setDeleteTarget(null);

      // force reload of current page
      setReloadKey((prev) => prev + 1);
    } catch (err) {
      console.error("handleDeleteSection error:", err);
      setError(err.message || "Failed to delete section");
    } finally {
      setDeleting(false);
    }
  };

  const handleSearchChange = (evt) => {
    setSearch(evt.target.value);
    setPage(1);
  };

  const tenantLabel = selectedTenantObj
    ? `${selectedTenantObj.name} (${selectedTenantObj.code})`
    : "Select a school";

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <AppBar position="static" color="primary">
        <Toolbar>
          <IconButton
            edge="start"
            color="inherit"
            onClick={handleBack}
            sx={{ mr: 2 }}
          >
            <ArrowBackIcon />
          </IconButton>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            SchoolConnect • Super Admin — Manage Sections
          </Typography>
          <Typography variant="body1" sx={{ mr: 3 }}>
            {fullName}
          </Typography>
        </Toolbar>
      </AppBar>

      <Box sx={{ flexGrow: 1, p: 3 }}>
        <Stack direction="row" justifyContent="space-between" sx={{ mb: 2 }}>
          <Typography variant="h4" fontWeight="bold">
            Sections (Homerooms &amp; Subject Blocks)
          </Typography>
        </Stack>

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

        <Paper sx={{ p: 2, mb: 3 }}>
          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={2}
            alignItems={{ xs: "stretch", md: "center" }}
          >
            <FormControl sx={{ minWidth: 260 }} size="small">
              <InputLabel id="tenant-select-label">School</InputLabel>
              <Select
                labelId="tenant-select-label"
                label="School"
                value={selectedTenant}
                onChange={handleTenantChange}
                disabled={loadingTenants}
              >
                {tenants.map((t) => (
                  <MenuItem key={t.tenant_id} value={t.tenant_id}>
                    {t.name} ({t.code})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <TextField
              size="small"
              label="Search sections"
              value={search}
              onChange={handleSearchChange}
              placeholder="Code, class, subject, teacher..."
              sx={{ flexGrow: 1 }}
            />

            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={handleOpenAdd}
              disabled={!selectedTenant}
            >
              Add Section
            </Button>
          </Stack>
        </Paper>

        {(!selectedTenant || loadingTenants) && (
          <Box sx={{ textAlign: "center", mt: 4 }}>
            {loadingTenants ? (
              <CircularProgress />
            ) : (
              <Typography variant="body1">
                Select a school to view its sections.
              </Typography>
            )}
          </Box>
        )}

        {selectedTenant && (
          <Paper sx={{ p: 2 }}>
            {loadingSections ? (
              <Box sx={{ textAlign: "center", py: 4 }}>
                <CircularProgress />
              </Box>
            ) : sections.length === 0 ? (
              <Typography variant="body1">
                No sections yet for {tenantLabel}. Use &quot;Add Section&quot;
                to create homerooms (e.g. G6A, G6B) and subject blocks (e.g.
                G6-MATH-A).
              </Typography>
            ) : (
              <>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Code</TableCell>
                      <TableCell>Class</TableCell>
                      <TableCell>Subject</TableCell>
                      <TableCell>Year Level</TableCell>
                      <TableCell>Teacher</TableCell>
                      <TableCell align="right">Students</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {sections.map((sec) => (
                      <TableRow key={sec.section_id}>
                        <TableCell>{sec.code}</TableCell>
                        <TableCell>{sec.class_name || "-"}</TableCell>
                        <TableCell>{sec.subject_name || "-"}</TableCell>
                        <TableCell>{sec.year_level || "-"}</TableCell>
                        <TableCell>
                          {sec.teacher_name
                            ? `${sec.teacher_name} (${sec.teacher_email})`
                            : "-"}
                        </TableCell>
                        <TableCell align="right">
                          {sec.student_count || 0}
                        </TableCell>
                        <TableCell align="right">
                          <IconButton
                            size="small"
                            color="error"
                            onClick={() => handleConfirmDelete(sec)}
                          >
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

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
        )}
      </Box>

      {/* ADD SECTION DIALOG */}
      <Dialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Create Section</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Typography variant="body2" sx={{ opacity: 0.7 }}>
              School: {tenantLabel}
            </Typography>

            <TextField
              label="Section Code"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="e.g. G6A, G6B, G6-MATH-A"
              fullWidth
            />

            <FormControl fullWidth>
              <InputLabel id="year-level-select-label">Year Level</InputLabel>
              <Select
                labelId="year-level-select-label"
                label="Year Level"
                value={newYearLevel}
                onChange={(e) => setNewYearLevel(e.target.value)}
              >
                {YEAR_LEVELS.map((lvl) => (
                  <MenuItem key={lvl.value} value={lvl.value}>
                    {lvl.label} ({lvl.value})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl fullWidth disabled={loadingSubjects}>
              <InputLabel id="subject-select-label">
                Homeroom or Subject
              </InputLabel>
              <Select
                labelId="subject-select-label"
                label="Homeroom or Subject"
                value={newSubjectId}
                onChange={handleSubjectChange}
                displayEmpty
              >
                <MenuItem value="">
                  Homeroom (no subject, just class group)
                </MenuItem>

                {Object.entries(groupedSubjects).flatMap(
                  ([curriculumName, subs]) => [
                    <ListSubheader key={`header-${curriculumName}`}>
                      {curriculumName}
                    </ListSubheader>,
                    ...subs.map((subj) => (
                      <MenuItem
                        key={subj.subject_id}
                        value={String(subj.subject_id)}
                      >
                        {subj.code} — {subj.name}
                      </MenuItem>
                    )),
                  ]
                )}
              </Select>
            </FormControl>

            <FormControl fullWidth>
              <InputLabel id="teacher-select-label">Teacher</InputLabel>
              <Select
                labelId="teacher-select-label"
                label="Teacher"
                value={newTeacherId}
                onChange={(e) => setNewTeacherId(e.target.value)}
                disabled={loadingTeachers}
              >
                {teachers.map((t) => (
                  <MenuItem key={t.user_id} value={t.user_id}>
                    {t.full_name} ({t.email})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleCreateSection}
            disabled={savingSection}
          >
            {savingSection ? "Saving..." : "Create"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* DELETE SECTION DIALOG */}
      <Dialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Delete Section</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2">
            Are you sure you want to delete section{" "}
            <strong>{deleteTarget?.code}</strong>? This will fail if the
            section is still referenced by enrollments, attendance, tasks, or
            units.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleDeleteSection}
            disabled={deleting}
          >
            {deleting ? "Deleting..." : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* FOOTER */}
      <Box sx={{ py: 3, textAlign: "center", opacity: 0.6 }}>
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </Box>
  );
}
