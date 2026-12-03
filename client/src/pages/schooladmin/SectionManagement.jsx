import { clearDemoSession } from "../../utils/demo";
// src/pages/schooladmin/SectionManagement.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  useAuth } from "react-oidc-context";
import { useNavigate } from "react-router-dom";
import { useTheme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import GradingIcon from "@mui/icons-material/Grading";
import SchoolAdminSidebar from "../../components/SchoolAdminSidebar";
import SchoolAdminTopBar from "../../components/SchoolAdminTopBar";

import {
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
const DAYS_OF_WEEK = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
];

const BLOCK_NUMBERS = Array.from({ length: 8 }, (_, i) => i + 1);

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

// Helper: does a block exist in the array?
function hasBlock(blocks, day, block) {
  return blocks.some((b) => b.day_of_week === day && b.block_number === block);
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

  const handleViewGradebook = (section) => {
    navigate(`/schooladmin/sections/${encodeURIComponent(String(section.section_id))}/gradebook`, {
      state: { selectedSection: section, selectedClassId: section.class_id || section.classId || null },
    });
  };

  // Sidebar (mobile)
  const [mobileOpen, setMobileOpen] = useState(false);

const theme = useTheme();
const isMdUp = useMediaQuery(theme.breakpoints.up("md"));

// Avatar upload (kept non-breaking; upload handler intentionally no-op on this page)
const fileInputRef = useRef(null);
const [uploadingAvatar] = useState(false);

const handleAvatarClick = () => {
  if (fileInputRef.current) fileInputRef.current.click();
};

const handleAvatarSelected = () => {
  // Intentionally no-op for this page to avoid changing behavior.
};

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const fullName = appUser?.full_name || "School Admin";
  const school =
    appUser?.school ||
    appUser?.tenant_name ||
    appUser?.tenant_code ||
    "My School";
  const avatarUrl = appUser?.avatar_url || "";

  const [sections, setSections] = useState([]);
  const [loadingSections, setLoadingSections] = useState(false);

  const [teachers, setTeachers] = useState([]);
  const [loadingTeachers, setLoadingTeachers] = useState(false);

  // Global subject list
  const [globalSubjects, setGlobalSubjects] = useState([]);
  const [loadingSubjects, setLoadingSubjects] = useState(false);

  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");

  // ✅ NEW: Filter by year level (All by default)
  const [yearLevelFilter, setYearLevelFilter] = useState("");

  const [addOpen, setAddOpen] = useState(false);
  const [savingSection, setSavingSection] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newTeacherId, setNewTeacherId] = useState("");
  const [newYearLevel, setNewYearLevel] = useState("");
  const [newSubjectId, setNewSubjectId] = useState("");
  const [newTimetableBlocks, setNewTimetableBlocks] = useState([]);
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
  const [teacherTimetableLoading, setTeacherTimetableLoading] = useState(false);
  const [teacherTimetable, setTeacherTimetable] = useState([]);
  const [teacherTimetableTarget, setTeacherTimetableTarget] = useState(null);

  // Global block time configuration
  const [blockTimes, setBlockTimes] = useState(() => {
    try {
      if (typeof window === "undefined") return DEFAULT_BLOCK_TIMES;
      const saved = localStorage.getItem("schooladmin_section_block_times");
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
      localStorage.setItem(
        "schooladmin_section_block_times",
        JSON.stringify(blockTimes)
      );
    } catch (e) {
      console.warn("Failed to save block times to localStorage", e);
    }
  }, [blockTimes]);

  // used to force reload after add/delete
  const [reloadKey, setReloadKey] = useState(0);

  // Group subjects by curriculum
  const groupedSubjects = useMemo(() => {
    const byCurriculum = {};
    globalSubjects.forEach((subj) => {
      const key = subj.curriculum_name || "Other";
      if (!byCurriculum[key]) byCurriculum[key] = [];
      byCurriculum[key].push(subj);
    });
    return byCurriculum;
  }, [globalSubjects]);

  // Teacher timetable grid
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

  // ✅ NEW: Apply year-level filter locally as a safety net
  const filteredSections = useMemo(() => {
    if (!yearLevelFilter) return sections;
    const target = String(yearLevelFilter).trim().toUpperCase();
    return (sections || []).filter((sec) => {
      const yl = (sec?.year_level ?? "").toString().trim().toUpperCase();
      return yl === target;
    });
  }, [sections, yearLevelFilter]);

  // ✅ FIX: must be inside component (needs navigate)
  const handleOpenOverview = (section) => {
    if (!section?.section_id) return;
    navigate(`/schooladmin/sections/${section.section_id}/overview`);
  };

  // -------- LOAD TEACHERS ----------
  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user) return;

    async function loadTeachers() {
      setLoadingTeachers(true);
      setError("");

      try {
        const token = auth.user.id_token;

        const res = await fetch(
          `${API_BASE}/schooladmin/users?role=TEACHER&page=1&limit=200&search=`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load teachers");

        setTeachers(data.items || data || []);
      } catch (err) {
        console.error("loadTeachers (schooladmin) error:", err);
        setError(err.message || "Failed to load teachers");
      } finally {
        setLoadingTeachers(false);
      }
    }

    loadTeachers();
  }, [auth.isAuthenticated, auth.user]);

  // -------- LOAD GLOBAL SUBJECTS ----------
  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user) return;

    async function loadSubjects() {
      setLoadingSubjects(true);

      try {
        const token = auth.user.id_token;

        const res = await fetch(`${API_BASE}/schooladmin/global-subjects`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load subjects");

        setGlobalSubjects(data || []);
      } catch (err) {
        console.error("loadSubjects (schooladmin) error:", err);
        setError((prev) => prev || err.message || "Failed to load subjects");
      } finally {
        setLoadingSubjects(false);
      }
    }

    loadSubjects();
  }, [auth.isAuthenticated, auth.user]);

  // -------- LOAD SECTIONS ----------
  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user) return;

    async function loadSections() {
      setLoadingSections(true);
      setError("");
      setInfo("");

      try {
        const token = auth.user.id_token;

        // ✅ NEW: include year_level filter in API query (backend can use it)
        const yearParam = yearLevelFilter
          ? `&year_level=${encodeURIComponent(yearLevelFilter)}`
          : "";

        const res = await fetch(
          `${API_BASE}/schooladmin/sections?page=${page}&limit=${limit}&search=${encodeURIComponent(
            search
          )}${yearParam}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load sections");

        setSections(data.items || data || []);
        setTotalPages(data.totalPages || 1);
      } catch (err) {
        console.error("loadSections (schooladmin) error:", err);
        setError(err.message || "Failed to load sections");
      } finally {
        setLoadingSections(false);
      }
    }

    loadSections();
  }, [
    auth.isAuthenticated,
    auth.user,
    page,
    limit,
    search,
    reloadKey,
    yearLevelFilter, // ✅ NEW dependency
  ]);

  const handleBack = () => {
    navigate("/schooladmin/dashboard");
  };

  const handleSidebarViewChange = (view) => {
    if (view === "dashboard") return navigate("/schooladmin/dashboard");
    if (view === "accounts") return navigate("/schooladmin/accounts");
    if (view === "classes") return navigate("/schooladmin/sections");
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
    if (!auth.user) return;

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
        code: trimmedCode,
        teacher_user_id: newTeacherId,
        year_level: newYearLevel,
        subject_id: newSubjectId || null,
      };

      if (newTimetableBlocks.length > 0) {
        payload.timetable_blocks = newTimetableBlocks;
      }

      const res = await fetch(`${API_BASE}/schooladmin/sections`, {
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

      setPage(1);
      setSearch("");
      setReloadKey((prev) => prev + 1);
    } catch (err) {
      console.error("handleCreateSection (schooladmin) error:", err);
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
        `${API_BASE}/schooladmin/sections/${deleteTarget.section_id}`,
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

      setReloadKey((prev) => prev + 1);
    } catch (err) {
      console.error("handleDeleteSection (schooladmin) error:", err);
      setError(err.message || "Failed to delete section");
    } finally {
      setDeleting(false);
    }
  };

  const handleSearchChange = (evt) => {
    setSearch(evt.target.value);
    setPage(1);
  };

  // ✅ NEW: Year level filter handler
  const handleYearFilterChange = (evt) => {
    setYearLevelFilter(evt.target.value);
    setPage(1);
  };

  // -------- TIMETABLE EDIT FOR EXISTING SECTION --------
  const handleOpenTimetableDialog = async (section) => {
    if (!auth.user) return;

    setTimetableTarget(section);
    setTimetableBlocks([]);
    setLoadingTimetable(true);
    setTimetableDialogOpen(true);
    setError("");
    setInfo("");

    try {
      const token = auth.user.id_token;
      const res = await fetch(
        `${API_BASE}/schooladmin/sections/${section.section_id}/timetable`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load timetable");

      let blocks = [];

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
      console.error("handleOpenTimetableDialog (schooladmin) error:", err);
      setError(err.message || "Failed to load timetable");
    } finally {
      setLoadingTimetable(false);
    }
  };

  const handleToggleTimetableBlock = (day, block) => {
    setTimetableBlocks((prev) => toggleBlock(prev, day, block));
  };

  const handleSaveTimetable = async () => {
    if (!timetableTarget || !auth.user) return;

    try {
      setSavingTimetable(true);
      const token = auth.user.id_token;

      const blocksByDay = timetableBlocks.reduce((acc, b) => {
        const dayKey = String(b.day_of_week);
        if (!acc[dayKey]) acc[dayKey] = [];
        if (!acc[dayKey].includes(b.block_number)) {
          acc[dayKey].push(b.block_number);
        }
        return acc;
      }, {});

      const payload = {
        timetable_blocks: timetableBlocks,
        blocksByDay,
      };

      const res = await fetch(
        `${API_BASE}/schooladmin/sections/${timetableTarget.section_id}/timetable`,
        {
          method: "PUT",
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
      console.error("handleSaveTimetable (schooladmin) error:", err);
      setError(err.message || "Failed to update timetable");
    } finally {
      setSavingTimetable(false);
    }
  };

  // -------- TEACHER TIMETABLE (CLICK TEACHER NAME) --------
  const handleOpenTeacherTimetable = async (section) => {
    if (!auth.user || !section.teacher_user_id) return;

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
        `${API_BASE}/schooladmin/teachers/${section.teacher_user_id}/timetable`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load timetable");

      setTeacherTimetable(data.items || data || []);
      if (data.teacher) {
        setTeacherTimetableTarget(data.teacher);
      }
    } catch (err) {
      console.error("handleOpenTeacherTimetable (schooladmin) error:", err);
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
    navigate(`/schooladmin/sections/${section.section_id}/students`);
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
      <SchoolAdminTopBar
  isMdUp={isMdUp}
  onOpenMobileNav={() => setMobileOpen(true)}
  fullName={fullName}
  school={school}
  avatarUrl={avatarUrl}
  uploadingAvatar={uploadingAvatar}
  fileInputRef={fileInputRef}
  onAvatarSelected={handleAvatarSelected}
  onAvatarClick={handleAvatarClick}
  onLogout={handleLogout}
/>
{/* Spacer for fixed AppBar */}
<Toolbar />


      <Box sx={{ display: "flex", flexGrow: 1, minHeight: 0 }}>
        <SchoolAdminSidebar
          activeView="classes"
          onViewChange={handleSidebarViewChange}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <Box component="main" sx={{ flexGrow: 1, p: { xs: 3, md: 4 }, minWidth: 0 }}>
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
                Create and manage class groups and subject blocks for{" "}
                <strong>{school}</strong>. Sections connect teachers, students,
                subjects, and year levels. You can also define timetable blocks
                so teachers see their weekly schedule instantly.
              </Typography>
            </Box>

            <Tooltip title="Back to School Admin Dashboard">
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
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>
            {error}
          </Alert>
        )}

        {info && (
          <Alert severity="success" sx={{ mb: 2 }} onClose={() => setInfo("")}>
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
            <Box sx={{ minWidth: 260 }}>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                School
              </Typography>
              <Typography variant="body2">
                <strong>{school}</strong>
              </Typography>
            </Box>

            <TextField
              size="small"
              label="Search sections"
              value={search}
              onChange={handleSearchChange}
              placeholder="Code, class, subject, teacher..."
              sx={{ flexGrow: 1 }}
            />

            {/* ✅ NEW: Year Level filter */}
            <FormControl size="small" sx={{ minWidth: 180 }}>
              <InputLabel id="filter-year-level-label">Year Level</InputLabel>
              <Select
                labelId="filter-year-level-label"
                label="Year Level"
                value={yearLevelFilter}
                onChange={handleYearFilterChange}
              >
                <MenuItem value="">
                  <em>All year levels</em>
                </MenuItem>
                {YEAR_LEVELS.map((lvl) => (
                  <MenuItem key={lvl.value} value={lvl.value}>
                    {lvl.label} ({lvl.value})
                  </MenuItem>
                ))}
              </Select>
              <FormHelperText>Filter the list by grade.</FormHelperText>
            </FormControl>

            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={handleOpenAdd}
            >
              Add Section
            </Button>
          </Stack>
        </Paper>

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
          ) : filteredSections.length === 0 ? (
            <Box sx={{ py: 2 }}>
              <Typography variant="body1" sx={{ mb: 1 }}>
                No sections yet for {school}.
              </Typography>
              <Typography variant="body2" sx={{ opacity: 0.75 }}>
                Use &quot;Add Section&quot; to create homerooms (e.g. G6A, G6B)
                and subject blocks (e.g. G6-MATH-A) linked to a teacher and year
                level. You can optionally assign timetable blocks so teachers
                see these in their schedule.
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
                    {filteredSections.map((sec) => (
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
                              onClick={() => handleOpenTeacherTimetable(sec)}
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
                            {/* ✅ FIX: Overview action belongs per-row (sec is defined here) */}
                            <Tooltip title="Units & Tasks overview">
                              <IconButton
                                size="small"
                                color="primary"
                                onClick={() => handleOpenOverview(sec)}
                              >
                                <AutoStoriesIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>

                            <Tooltip title="Edit timetable blocks">
                              <IconButton
                                size="small"
                                color="secondary"
                                onClick={() => handleOpenTimetableDialog(sec)}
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

                            <Tooltip title="Gradebook">
                              <IconButton
                                size="small"
                                color="primary"
                                onClick={() => handleViewGradebook(sec)}
                              >
                                <GradingIcon fontSize="small" />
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
        </Box>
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
              School: {school}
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
                  if (!selected)
                    return "Homeroom (no subject, just class group)";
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
                <Button size="small" onClick={() => setNewTimetableBlocks([])}>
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

              <Box sx={{ maxHeight: 260, overflowY: "auto", pr: 1 }}>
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

              <Stack direction="row" justifyContent="flex-end" sx={{ mb: 1 }}>
                <Button
                  size="small"
                  onClick={() => setTimetableBlocks([])}
                  disabled={savingTimetable}
                >
                  Clear all
                </Button>
              </Stack>

              <Box sx={{ maxHeight: 320, overflowY: "auto", pr: 1 }}>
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

      {/* TEACHER TIMETABLE DIALOG */}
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
                            : (theme) => `1px solid ${theme.palette.divider}`,
                      }}
                    >
                      <Typography variant="caption" sx={{ fontWeight: 600 }}>
                        {day.label}
                      </Typography>
                    </Box>
                  ))}
                </Box>

                {/* Rows per block */}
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
                            if (lesson.section_code)
                              line2Parts.push(lesson.section_code);
                            if (lesson.class_name)
                              line2Parts.push(lesson.class_name);
                            const line2 = line2Parts.join(" • ");

                            const line3Parts = [];
                            if (lesson.year_level)
                              line3Parts.push(lesson.year_level);
                            if (lesson.subject_code)
                              line3Parts.push(lesson.subject_code);
                            const line3 = line3Parts.join(" • ");

                            return (
                              <Paper
                                key={`${lesson.section_id || idx}`}
                                elevation={0}
                                sx={{
                                  p: 1,
                                  mb: 0.75,
                                  borderRadius: 1.5,
                                  bgcolor: (theme) => theme.palette.grey[100],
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
                                  <Typography variant="caption" display="block">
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
