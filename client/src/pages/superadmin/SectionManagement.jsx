import { clearDemoSession } from "../../utils/demo";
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
  Avatar,
  Chip,
  Tooltip,
  TableContainer,
  Divider,
  FormHelperText,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import GroupIcon from "@mui/icons-material/Group";
import SchoolIcon from "@mui/icons-material/School";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";

const API_BASE = process.env.REACT_APP_API_URL || "";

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

// Timetable constants
// Only Monday–Friday as school days
const DAYS_OF_WEEK = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
];

const BLOCK_NUMBERS = Array.from({ length: 8 }, (_, i) => i + 1); // Block 1–8

// Default times for each block (can be edited in UI)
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

function useQuery() {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

// Helper: does a block exist in the array?
function hasBlock(blocks, day, block) {
  return blocks.some(
    (b) => b.day_of_week === day && b.block_number === block
  );
}

// Helper: toggle block in an array
function toggleBlock(blocks, day, block) {
  if (hasBlock(blocks, day, block)) {
    return blocks.filter(
      (b) => !(b.day_of_week === day && b.block_number === block)
    );
  }
  return [...blocks, { day_of_week: day, block_number: block }];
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
  const [newTimetableBlocks, setNewTimetableBlocks] = useState([]); // [{day_of_week,block_number}]
  const [addErrors, setAddErrors] = useState({});

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Timetable edit dialog for existing sections
  const [timetableDialogOpen, setTimetableDialogOpen] = useState(false);
  const [timetableTarget, setTimetableTarget] = useState(null);
  const [timetableBlocks, setTimetableBlocks] = useState([]);
  const [loadingTimetable, setLoadingTimetable] = useState(false);
  const [savingTimetable, setSavingTimetable] = useState(false);

  // Teacher timetable dialog
  const [teacherTimetableOpen, setTeacherTimetableOpen] = useState(false);
  const [teacherTimetableLoading, setTeacherTimetableLoading] =
    useState(false);
  const [teacherTimetable, setTeacherTimetable] = useState([]);
  const [teacherTimetableTarget, setTeacherTimetableTarget] = useState(null);

  // Global block time configuration (for display)
  const [blockTimes, setBlockTimes] = useState(() => {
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
      console.warn("Failed to load block times from localStorage", e);
    }
    return DEFAULT_BLOCK_TIMES;
  });

  useEffect(() => {
    try {
      if (typeof window === "undefined") return;
      localStorage.setItem("section_block_times", JSON.stringify(blockTimes));
    } catch (e) {
      console.warn("Failed to save block times to localStorage", e);
    }
  }, [blockTimes]);

  // used to force reload of sections after add/delete even when page stays 1
  const [reloadKey, setReloadKey] = useState(0);

  const selectedTenantObj = tenants.find(
    (t) => t.tenant_id === selectedTenant
  );

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const fullName = appUser?.full_name || "Super Admin";
  const school = appUser?.school || "SuperAdminTenant";
  const avatarUrl = appUser?.avatar_url || "";

  // Group global subjects by curriculum for the dropdown
  const groupedSubjects = useMemo(() => {
    const byCurriculum = {};
    globalSubjects.forEach((subj) => {
      const key = subj.curriculum_name || "Other";
      if (!byCurriculum[key]) byCurriculum[key] = [];
      byCurriculum[key].push(subj);
    });
    return byCurriculum;
  }, [globalSubjects]);

  // Teacher timetable in grid form: block -> day_of_week -> [lessons]
  const teacherTimetableGrid = useMemo(() => {
    const grid = {};
    teacherTimetable.forEach((item) => {
      const block = item.block_number;
      const day = item.day_of_week;
      if (!block || !day) return;
      if (!grid[block]) grid[block] = {};
      if (!grid[block][day]) grid[block][day] = [];
      grid[block][day].push(item);
    });
    return grid;
  }, [teacherTimetable]);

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

    // push tenant in URL for deep linking
    navigate(`/superadmin/sections?tenantId=${evt.target.value}`);
  };

  const handleBack = () => {
    navigate("/superadmin/dashboard");
  };

  const resetAddDialogState = () => {
    setNewCode("");
    setNewTeacherId("");
    setNewYearLevel("");
    setNewSubjectId("");
    setNewTimetableBlocks([]);
    setAddErrors({});
  };

  const handleOpenAdd = () => {
    setError("");
    setInfo("");
    resetAddDialogState();
    setAddOpen(true);
  };

  const handleSubjectChange = (event) => {
    const value = event.target.value;
    setNewSubjectId(String(value));
  };

  const handleToggleNewTimetableBlock = (day, block) => {
    setNewTimetableBlocks((prev) => toggleBlock(prev, day, block));
  };

  const handleBlockTimeChange = (block, value) => {
    setBlockTimes((prev) => ({
      ...prev,
      [block]: value,
    }));
  };

  const handleCreateSection = async () => {
    if (!auth.user || !selectedTenant) return;

    setError("");
    setInfo("");
    setAddErrors({});

    const trimmedCode = newCode.trim();
    const errors = {};

    if (!trimmedCode) {
      errors.newCode = "Section code is required (e.g. G6A, G6B, G6-MATH-A)";
    }
    if (!newYearLevel) {
      errors.newYearLevel = "Year level is required.";
    }
    if (!newTeacherId) {
      errors.newTeacherId = "Please select a teacher.";
    }

    if (Object.keys(errors).length > 0) {
      setAddErrors(errors);
      setError("Please correct the highlighted fields.");
      return;
    }

    try {
      setSavingSection(true);

      const token = auth.user.id_token;

      const payload = {
        tenant_id: selectedTenant,
        code: trimmedCode,
        teacher_user_id: newTeacherId,
        year_level: newYearLevel,
        subject_id: newSubjectId || null, // "" = Homeroom
      };

      if (newTimetableBlocks.length > 0) {
        payload.timetable_blocks = newTimetableBlocks;
      }

      const res = await fetch(`${API_BASE}/superadmin/sections`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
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

  // -------- TIMETABLE EDIT FOR EXISTING SECTION --------

  const handleOpenTimetableDialog = async (section) => {
    if (!auth.user || !selectedTenant) return;

    setTimetableTarget(section);
    setTimetableBlocks([]);
    setLoadingTimetable(true);
    setTimetableDialogOpen(true);
    setError("");
    setInfo("");

    try {
      const token = auth.user.id_token;
      const res = await fetch(
        `${API_BASE}/superadmin/sections/${section.section_id}/timetable?tenant_id=${selectedTenant}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load timetable");

      let blocks = [];

      // Support both shapes:
      // 1) { timetable_blocks: [{day_of_week, block_number}, ...] }
      // 2) { blocksByDay: { "1": [1,2], "2": [3] } }
      if (Array.isArray(data.timetable_blocks)) {
        blocks = data.timetable_blocks.map((b) => ({
          day_of_week: b.day_of_week,
          block_number: b.block_number,
        }));
      } else if (data.blocksByDay && typeof data.blocksByDay === "object") {
        Object.entries(data.blocksByDay).forEach(([dayKey, arr]) => {
          const day = parseInt(dayKey, 10);
          if (!Number.isInteger(day)) return;
          if (!Array.isArray(arr)) return;
          arr.forEach((blockNum) => {
            const block = parseInt(blockNum, 10);
            if (!Number.isInteger(block)) return;
            blocks.push({ day_of_week: day, block_number: block });
          });
        });
      }

      setTimetableBlocks(blocks);
    } catch (err) {
      console.error("handleOpenTimetableDialog error:", err);
      setError(err.message || "Failed to load timetable");
    } finally {
      setLoadingTimetable(false);
    }
  };

  const handleToggleTimetableBlock = (day, block) => {
    setTimetableBlocks((prev) => toggleBlock(prev, day, block));
  };

  const handleSaveTimetable = async () => {
    if (!timetableTarget || !auth.user || !selectedTenant) return;

    try {
      setSavingTimetable(true);
      const token = auth.user.id_token;

      // Build blocksByDay map for backends that expect it,
      // but also send timetable_blocks for backends using that shape.
      const blocksByDay = timetableBlocks.reduce((acc, b) => {
        const dayKey = String(b.day_of_week);
        if (!acc[dayKey]) acc[dayKey] = [];
        if (!acc[dayKey].includes(b.block_number)) {
          acc[dayKey].push(b.block_number);
        }
        return acc;
      }, {});

      const payload = {
        tenant_id: selectedTenant,
        timetable_blocks: timetableBlocks,
        blocksByDay,
      };

      const res = await fetch(
        `${API_BASE}/superadmin/sections/${timetableTarget.section_id}/timetable`,
        {
          method: "PUT", // MUST be PUT to match backend route
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update timetable");

      setInfo("Timetable updated successfully");
      setTimetableDialogOpen(false);
      setTimetableTarget(null);
    } catch (err) {
      console.error("handleSaveTimetable error:", err);
      setError(err.message || "Failed to update timetable");
    } finally {
      setSavingTimetable(false);
    }
  };

  // -------- TEACHER TIMETABLE (CLICK TEACHER NAME) --------

  const handleOpenTeacherTimetable = async (section) => {
    if (!auth.user || !selectedTenant || !section.teacher_user_id) return;

    setTeacherTimetableTarget({
      user_id: section.teacher_user_id,
      full_name: section.teacher_name,
      email: section.teacher_email,
    });
    setTeacherTimetable([]);
    setTeacherTimetableOpen(true);
    setTeacherTimetableLoading(true);
    setError("");
    setInfo("");

    try {
      const token = auth.user.id_token;
      const res = await fetch(
        `${API_BASE}/superadmin/teachers/${section.teacher_user_id}/timetable?tenant_id=${selectedTenant}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load timetable");

      setTeacherTimetable(data.items || []);
      // If backend also returns teacher object, prefer that
      if (data.teacher) {
        setTeacherTimetableTarget(data.teacher);
      }
    } catch (err) {
      console.error("handleOpenTeacherTimetable error:", err);
      setError(err.message || "Failed to load teacher timetable");
    } finally {
      setTeacherTimetableLoading(false);
    }
  };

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

  const handleViewStudents = (section) => {
    if (!selectedTenant) return;
    navigate(
      `/superadmin/sections/${section.section_id}/students?tenantId=${selectedTenant}`
    );
  };

  // -------- RENDER --------
  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
      }}
    >
      <AppBar position="static" color="primary" elevation={3}>
        <Toolbar>
          <IconButton
            edge="start"
            color="inherit"
            onClick={handleBack}
            sx={{ mr: 2 }}
          >
            <ArrowBackIcon />
          </IconButton>

          <Stack
            direction="row"
            spacing={1.5}
            alignItems="center"
            sx={{ flexGrow: 1 }}
          >
            <Avatar
              sx={{
                width: 36,
                height: 36,
                bgcolor: "common.white",
                color: "primary.main",
              }}
            >
              <SchoolIcon />
            </Avatar>
            <Box>
              <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
                SkoolHarbor
              </Typography>
              <Typography variant="caption" sx={{ opacity: 0.85 }}>
                Tenant: {school} • Section Management
              </Typography>
            </Box>
          </Stack>

          <Stack direction="row" spacing={2} alignItems="center">
            <Box sx={{ textAlign: "right" }}>
              <Typography variant="body2">{fullName}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.8 }}>
                Super Admin
              </Typography>
            </Box>
            <Chip
              size="small"
              icon={<WorkspacePremiumIcon fontSize="small" />}
              label="Super Admin"
              sx={{
                bgcolor: "primary.light",
                color: "primary.contrastText",
              }}
            />
            <Avatar
              src={avatarUrl || undefined}
              sx={{
                width: 40,
                height: 40,
                ml: 1,
                border: "2px solid rgba(255,255,255,0.85)",
                boxShadow: 2,
              }}
            >
              {!avatarUrl && fullName ? fullName.charAt(0) : null}
            </Avatar>
          </Stack>

          <Button
            color="inherit"
            sx={{ ml: 2 }}
            onClick={() => navigate("/superadmin/dashboard")}
          >
            Dashboard
          </Button>

          <Button color="inherit" onClick={handleLogout}>
            Logout
          </Button>
        </Toolbar>
      </AppBar>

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
                Sections (Homerooms &amp; Subject Blocks)
              </Typography>
              <Typography variant="body2" sx={{ opacity: 0.75, maxWidth: 640 }}>
                Create and manage class groups and subject blocks for each
                school. Sections connect teachers, students, subjects, and year
                levels. You can also define timetable blocks so teachers see
                their weekly schedule instantly.
              </Typography>
            </Box>

            <Tooltip title="Return to Super Admin Dashboard">
              <Button
                variant="outlined"
                startIcon={<ArrowBackIcon />}
                onClick={handleBack}
              >
                Back to Dashboard
              </Button>
            </Tooltip>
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
            p: { xs: 2, md: 2.5 },
            mb: 3,
            borderRadius: 3,
          }}
        >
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
              <Stack spacing={2} alignItems="center">
                <CircularProgress />
                <Typography variant="body2" sx={{ opacity: 0.7 }}>
                  Loading schools...
                </Typography>
              </Stack>
            ) : (
              <Typography variant="body1">
                Select a school to view its sections.
              </Typography>
            )}
          </Box>
        )}

        {selectedTenant && (
          <Paper
            elevation={2}
            sx={{
              p: 2,
              borderRadius: 3,
            }}
          >
            {loadingSections ? (
              <Box sx={{ textAlign: "center", py: 4 }}>
                <CircularProgress />
              </Box>
            ) : sections.length === 0 ? (
              <Box sx={{ py: 2 }}>
                <Typography variant="body1" sx={{ mb: 1 }}>
                  No sections yet for {tenantLabel}.
                </Typography>
                <Typography variant="body2" sx={{ opacity: 0.75 }}>
                  Use &quot;Add Section&quot; to create homerooms (e.g. G6A,
                  G6B) and subject blocks (e.g. G6-MATH-A) linked to a teacher
                  and year level. You can optionally assign timetable blocks so
                  teachers see these in their schedule.
                </Typography>
              </Box>
            ) : (
              <>
                <TableContainer>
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
                        <TableRow key={sec.section_id} hover>
                          <TableCell>{sec.code}</TableCell>
                          <TableCell>{sec.class_name || "-"}</TableCell>
                          <TableCell>{sec.subject_name || "-"}</TableCell>
                          <TableCell>{sec.year_level || "-"}</TableCell>
                          <TableCell>
                            {sec.teacher_name ? (
                              <Button
                                variant="text"
                                size="small"
                                color="primary"
                                onClick={() =>
                                  handleOpenTeacherTimetable(sec)
                                }
                                sx={{ textTransform: "none", p: 0 }}
                              >
                                {sec.teacher_name} ({sec.teacher_email})
                              </Button>
                            ) : (
                              "-"
                            )}
                          </TableCell>
                          <TableCell align="right">
                            {sec.student_count || 0}
                          </TableCell>
                          <TableCell align="right">
                            <Stack
                              direction="row"
                              spacing={1}
                              justifyContent="flex-end"
                            >
                              <Tooltip title="Edit timetable blocks">
                                <IconButton
                                  size="small"
                                  color="secondary"
                                  onClick={() =>
                                    handleOpenTimetableDialog(sec)
                                  }
                                >
                                  <CalendarMonthIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>

                              <Tooltip title="View students">
                                <IconButton
                                  size="small"
                                  color="primary"
                                  onClick={() => handleViewStudents(sec)}
                                >
                                  <GroupIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>

                              <Tooltip title="Delete section">
                                <IconButton
                                  size="small"
                                  color="error"
                                  onClick={() => handleConfirmDelete(sec)}
                                >
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </Stack>
                          </TableCell>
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
        )}
      </Box>

      {/* ADD SECTION DIALOG */}
      <Dialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>Create Section</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5} sx={{ mt: 1 }}>
            <Typography variant="body2" sx={{ opacity: 0.7 }}>
              School: {tenantLabel}
            </Typography>

            <TextField
              label="Section Code"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="e.g. G6A, G6B, G6-MATH-A"
              fullWidth
              error={!!addErrors.newCode}
              helperText={
                addErrors.newCode || "Short, readable code for the section."
              }
            />

            <FormControl
              fullWidth
              error={!!addErrors.newYearLevel}
              size="small"
            >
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
              <FormHelperText>
                {addErrors.newYearLevel || "Select the grade for this section."}
              </FormHelperText>
            </FormControl>

            {/* SUBJECT SELECT */}
            <FormControl fullWidth disabled={loadingSubjects} size="small">
              <InputLabel id="subject-select-label">
                Subject (optional)
              </InputLabel>
              <Select
                labelId="subject-select-label"
                label="Subject (optional)"
                value={newSubjectId}
                onChange={handleSubjectChange}
                renderValue={(selected) => {
                  if (!selected) {
                    return "Homeroom (no subject, just class group)";
                  }
                  const subj = globalSubjects.find(
                    (s) => String(s.subject_id) === String(selected)
                  );
                  return subj ? `${subj.code} — ${subj.name}` : selected;
                }}
              >
                <MenuItem value="">
                  <em>Homeroom (no subject, just class group)</em>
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
              <FormHelperText>
                Leave as homeroom or choose a specific subject.
              </FormHelperText>
            </FormControl>

            <FormControl
              fullWidth
              error={!!addErrors.newTeacherId}
              size="small"
            >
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
              <FormHelperText>
                {addErrors.newTeacherId ||
                  "Assign a homeroom or subject teacher."}
              </FormHelperText>
            </FormControl>

            <Divider sx={{ mt: 1 }} />

            {/* TIMETABLE BUILDER (OPTIONAL) */}
            <Box>
              <Stack
                direction="row"
                alignItems="center"
                justifyContent="space-between"
                sx={{ mb: 1 }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <CalendarMonthIcon fontSize="small" />
                  <Typography variant="subtitle1">
                    Timetable (optional)
                  </Typography>
                </Stack>
                <Button
                  size="small"
                  onClick={() => setNewTimetableBlocks([])}
                >
                  Clear timetable
                </Button>
              </Stack>

              <Typography variant="body2" sx={{ opacity: 0.7, mb: 1 }}>
                Select the blocks when this section meets. For example, every
                Monday Block 1 &amp; Block 5. Teachers will see these blocks in
                their timetable.
              </Typography>

              {/* BLOCK TIME CONFIGURATION */}
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                  Block times (for display only)
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.7, mb: 0.5 }}>
                  Configure the start/end time for each block. These times apply
                  to all sections in this school and are not stored per section.
                </Typography>
                <Stack
                  direction="row"
                  spacing={1}
                  flexWrap="wrap"
                  sx={{ mt: 1 }}
                >
                  {BLOCK_NUMBERS.map((block) => (
                    <TextField
                      key={block}
                      size="small"
                      label={`B${block}`}
                      value={blockTimes[block] || ""}
                      onChange={(e) =>
                        handleBlockTimeChange(block, e.target.value)
                      }
                      sx={{ minWidth: 140, mr: 1, mb: 1 }}
                    />
                  ))}
                </Stack>
              </Box>

              <Box
                sx={{
                  maxHeight: 260,
                  overflowY: "auto",
                  pr: 1,
                }}
              >
                <Stack spacing={1.5}>
                  {DAYS_OF_WEEK.map((day) => (
                    <Box key={day.value}>
                      <Typography
                        variant="caption"
                        sx={{
                          fontWeight: 600,
                          mb: 0.5,
                          color: "text.primary",
                        }}
                      >
                        {day.label}
                      </Typography>
                      <Stack direction="row" spacing={1} flexWrap="wrap">
                        {BLOCK_NUMBERS.map((block) => {
                          const selected = hasBlock(
                            newTimetableBlocks,
                            day.value,
                            block
                          );
                          const timeLabel = blockTimes[block] || "";
                          const chip = (
                            <Chip
                              key={block}
                              label={`B${block}`}
                              size="small"
                              clickable
                              color={selected ? "primary" : "default"}
                              variant={selected ? "filled" : "outlined"}
                              onClick={() =>
                                handleToggleNewTimetableBlock(day.value, block)
                              }
                              sx={{ mb: 0.5 }}
                            />
                          );
                          return timeLabel ? (
                            <Tooltip
                              key={block}
                              title={timeLabel}
                              arrow
                              placement="top"
                            >
                              {chip}
                            </Tooltip>
                          ) : (
                            chip
                          );
                        })}
                      </Stack>
                    </Box>
                  ))}
                </Stack>
              </Box>
            </Box>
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
          <Typography variant="body2" sx={{ mb: 2 }}>
            Are you sure you want to delete section{" "}
            <strong>{deleteTarget?.code}</strong>? This will fail if the section
            is still referenced by enrollments, attendance, tasks, or units.
          </Typography>
          <Divider />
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

      {/* EDIT SECTION TIMETABLE DIALOG */}
      <Dialog
        open={timetableDialogOpen}
        onClose={() => setTimetableDialogOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>
          Timetable for {timetableTarget?.code || "Section"}
        </DialogTitle>
        <DialogContent dividers>
          {loadingTimetable ? (
            <Box sx={{ textAlign: "center", py: 3 }}>
              <CircularProgress />
            </Box>
          ) : (
            <Stack spacing={2}>
              <Typography variant="body2" sx={{ opacity: 0.7 }}>
                Select the blocks when this section meets during the week. This
                can be changed at any time without affecting enrollments.
              </Typography>

              {/* BLOCK TIME CONFIGURATION */}
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                  Block times (for display only)
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.7, mb: 0.5 }}>
                  These times are shared across all sections and help teachers
                  see exact lesson times in their timetable.
                </Typography>
                <Stack
                  direction="row"
                  spacing={1}
                  flexWrap="wrap"
                  sx={{ mt: 1 }}
                >
                  {BLOCK_NUMBERS.map((block) => (
                    <TextField
                      key={block}
                      size="small"
                      label={`B${block}`}
                      value={blockTimes[block] || ""}
                      onChange={(e) =>
                        handleBlockTimeChange(block, e.target.value)
                      }
                      sx={{ minWidth: 140, mr: 1, mb: 1 }}
                    />
                  ))}
                </Stack>
              </Box>

              <Stack
                direction="row"
                justifyContent="flex-end"
                sx={{ mb: 1 }}
              >
                <Button
                  size="small"
                  onClick={() => setTimetableBlocks([])}
                  disabled={savingTimetable}
                >
                  Clear all
                </Button>
              </Stack>

              <Box
                sx={{
                  maxHeight: 320,
                  overflowY: "auto",
                  pr: 1,
                }}
              >
                <Stack spacing={1.5}>
                  {DAYS_OF_WEEK.map((day) => (
                    <Box key={day.value}>
                      <Typography
                        variant="caption"
                        sx={{
                          fontWeight: 600,
                          mb: 0.5,
                          color: "text.primary",
                        }}
                      >
                        {day.label}
                      </Typography>
                      <Stack direction="row" spacing={1} flexWrap="wrap">
                        {BLOCK_NUMBERS.map((block) => {
                          const selected = hasBlock(
                            timetableBlocks,
                            day.value,
                            block
                          );
                          const timeLabel = blockTimes[block] || "";
                          const chip = (
                            <Chip
                              key={block}
                              label={`B${block}`}
                              size="small"
                              clickable
                              color={selected ? "primary" : "default"}
                              variant={selected ? "filled" : "outlined"}
                              onClick={() =>
                                handleToggleTimetableBlock(day.value, block)
                              }
                              sx={{ mb: 0.5 }}
                            />
                          );
                          return timeLabel ? (
                            <Tooltip
                              key={block}
                              title={timeLabel}
                              arrow
                              placement="top"
                            >
                              {chip}
                            </Tooltip>
                          ) : (
                            chip
                          );
                        })}
                      </Stack>
                    </Box>
                  ))}
                </Stack>
              </Box>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setTimetableDialogOpen(false)}
            disabled={savingTimetable}
          >
            Close
          </Button>
          <Button
            variant="contained"
            onClick={handleSaveTimetable}
            disabled={savingTimetable || loadingTimetable}
          >
            {savingTimetable ? "Saving..." : "Save timetable"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* TEACHER TIMETABLE DIALOG - MANAGEBAC STYLE GRID */}
      <Dialog
        open={teacherTimetableOpen}
        onClose={() => setTeacherTimetableOpen(false)}
        maxWidth="lg"
        fullWidth
      >
        <DialogTitle>
          {teacherTimetableTarget
            ? `Timetables for ${teacherTimetableTarget.full_name || ""} ${
                teacherTimetableTarget.email
                  ? `(${teacherTimetableTarget.email})`
                  : ""
              }`
            : "Teacher Timetables"}
        </DialogTitle>
        <DialogContent dividers>
          {teacherTimetableLoading ? (
            <Box sx={{ textAlign: "center", py: 3 }}>
              <CircularProgress />
            </Box>
          ) : teacherTimetable.length === 0 ? (
            <Typography variant="body2" sx={{ opacity: 0.7 }}>
              No timetable blocks have been assigned to this teacher yet.
            </Typography>
          ) : (
            <Box>
              {/* Header bar similar feel to ManageBac */}
              <Box
                sx={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  mb: 2,
                }}
              >
                <Typography variant="subtitle1" fontWeight={600}>
                  Weekly View (Monday – Friday)
                </Typography>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Button size="small" variant="outlined">
                    Today
                  </Button>
                  <Button size="small" disabled>
                    Week
                  </Button>
                </Stack>
              </Box>

              {/* Grid container */}
              <Box
                sx={{
                  borderRadius: 2,
                  border: (theme) => `1px solid ${theme.palette.divider}`,
                  overflow: "hidden",
                  bgcolor: "background.paper",
                }}
              >
                {/* Column headers */}
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: `140px repeat(${DAYS_OF_WEEK.length}, 1fr)`,
                    bgcolor: (theme) => theme.palette.grey[100],
                    borderBottom: (theme) =>
                      `1px solid ${theme.palette.divider}`,
                  }}
                >
                  <Box
                    sx={{
                      p: 1,
                      borderRight: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                    }}
                  >
                    <Typography
                      variant="caption"
                      sx={{ fontWeight: 600, color: "text.secondary" }}
                    >
                      Period
                    </Typography>
                  </Box>
                  {DAYS_OF_WEEK.map((day, index) => (
                    <Box
                      key={day.value}
                      sx={{
                        p: 1,
                        borderRight:
                          index === DAYS_OF_WEEK.length - 1
                            ? "none"
                            : (theme) =>
                                `1px solid ${theme.palette.divider}`,
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{ fontWeight: 600 }}
                      >
                        {day.label}
                      </Typography>
                    </Box>
                  ))}
                </Box>

                {/* Rows per block/period */}
                {BLOCK_NUMBERS.map((blockIndex) => (
                  <Box
                    key={blockIndex}
                    sx={{
                      display: "grid",
                      gridTemplateColumns: `140px repeat(${DAYS_OF_WEEK.length}, 1fr)`,
                      borderBottom: (theme) =>
                        `1px solid ${theme.palette.divider}`,
                    }}
                  >
                    {/* Period column */}
                    <Box
                      sx={{
                        p: 1,
                        borderRight: (theme) =>
                          `1px solid ${theme.palette.divider}`,
                        bgcolor: (theme) => theme.palette.grey[50],
                      }}
                    >
                      <Typography
                        variant="body2"
                        sx={{ fontWeight: 600, mb: 0.25 }}
                      >
                        {`Period ${blockIndex}`}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{ color: "text.secondary" }}
                      >
                        {blockTimes[blockIndex] || ""}
                      </Typography>
                    </Box>

                    {/* Day cells */}
                    {DAYS_OF_WEEK.map((day, index) => {
                      const lessons =
                        teacherTimetableGrid[blockIndex]?.[day.value] || [];
                      return (
                        <Box
                          key={day.value}
                          sx={{
                            p: 0.75,
                            minHeight: 80,
                            borderRight:
                              index === DAYS_OF_WEEK.length - 1
                                ? "none"
                                : (theme) =>
                                    `1px solid ${theme.palette.divider}`,
                          }}
                        >
                          {lessons.map((lesson, idx) => {
                            const subjectLabel =
                              lesson.subject_name ||
                              lesson.class_name ||
                              lesson.section_code;

                            const line2Parts = [];
                            if (lesson.section_code) {
                              line2Parts.push(lesson.section_code);
                            }
                            if (lesson.class_name) {
                              line2Parts.push(lesson.class_name);
                            }
                            const line2 = line2Parts.join(" • ");

                            const line3Parts = [];
                            if (lesson.year_level) {
                              line3Parts.push(lesson.year_level);
                            }
                            if (lesson.subject_code) {
                              line3Parts.push(lesson.subject_code);
                            }
                            const line3 = line3Parts.join(" • ");

                            return (
                              <Paper
                                key={`${lesson.section_id || idx}`}
                                elevation={0}
                                sx={{
                                  p: 1,
                                  mb: 0.75,
                                  borderRadius: 1.5,
                                  bgcolor: (theme) =>
                                    theme.palette.grey[100],
                                  border: (theme) =>
                                    `1px solid ${theme.palette.grey[300]}`,
                                  display: "flex",
                                  flexDirection: "column",
                                  justifyContent: "center",
                                  height: "100%",
                                }}
                              >
                                <Typography
                                  variant="body2"
                                  sx={{ fontWeight: 600, mb: 0.25 }}
                                >
                                  {subjectLabel}
                                </Typography>
                                {line2 && (
                                  <Typography
                                    variant="caption"
                                    display="block"
                                  >
                                    {line2}
                                  </Typography>
                                )}
                                {line3 && (
                                  <Typography
                                    variant="caption"
                                    display="block"
                                    sx={{ color: "text.secondary" }}
                                  >
                                    {line3}
                                  </Typography>
                                )}
                              </Paper>
                            );
                          })}
                        </Box>
                      );
                    })}
                  </Box>
                ))}
              </Box>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTeacherTimetableOpen(false)}>Close</Button>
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
  );
}
