import { clearDemoSession } from "../../utils/demo";
// src/pages/schooladmin/UserManagement.jsx
import React, { useEffect, useState, useRef } from "react";
import {
  useAuth } from "react-oidc-context";
import { useNavigate,
  useLocation,
  useSearchParams } from "react-router-dom";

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
  Chip,
  Pagination,
  Tooltip,
  TableContainer,
  Divider,
  FormHelperText,
  Collapse,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import UploadFileIcon from "@mui/icons-material/UploadFile";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import DeleteIcon from "@mui/icons-material/Delete";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import BlockIcon from "@mui/icons-material/Block";
import AddIcon from "@mui/icons-material/Add";
import RefreshIcon from "@mui/icons-material/Refresh";
import SchoolIcon from "@mui/icons-material/School";
import EditIcon from "@mui/icons-material/Edit";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import SchoolAdminSidebar from "../../components/SchoolAdminSidebar";
import SchoolAdminTopBar from "../../components/SchoolAdminTopBar";

const API_BASE = process.env.REACT_APP_API_URL || "";

// Year levels for dropdown
const YEAR_LEVEL_OPTIONS = [
  { value: "Creche/Playgroup", label: "Creche / Playgroup (Ages 0–2)" },
  { value: "Pre-Nursery", label: "Pre-Nursery (Ages 2–3)" },
  { value: "Nursery 1", label: "Nursery 1 (Ages 3–4)" },
  { value: "Nursery 2", label: "Nursery 2 (Ages 4–5)" },
  { value: "Kindergarten", label: "Kindergarten / Reception (Ages 4–6)" },
  { value: "Grade 1", label: "Grade 1" },
  { value: "Grade 2", label: "Grade 2" },
  { value: "Grade 3", label: "Grade 3" },
  { value: "Grade 4", label: "Grade 4" },
  { value: "Grade 5", label: "Grade 5" },
  { value: "Grade 6", label: "Grade 6" },
  { value: "Grade 7", label: "Grade 7" },
  { value: "Grade 8", label: "Grade 8" },
  { value: "Grade 9", label: "Grade 9" },
  { value: "Grade 10", label: "Grade 10" },
  { value: "Grade 11", label: "Grade 11" },
  { value: "Grade 12", label: "Grade 12" },
];

// Normalize year level so "Year 7" and "Grade 7" are treated the same
const normalizeYearLevel = (value) => {
  if (!value) return "";
  const raw = String(value).trim();

  // If it's already one of the configured options, keep as is
  const directMatch = YEAR_LEVEL_OPTIONS.find(
    (opt) => opt.value.toLowerCase() === raw.toLowerCase()
  );
  if (directMatch) return directMatch.value;

  // Handle simple cases like "Year 7", "year 8", "Grade 9", etc.
  const match = raw.match(/^(year|grade)\s+(\d{1,2})$/i);
  if (match) {
    const num = parseInt(match[2], 10);
    if (!Number.isNaN(num)) return `Grade ${num}`;
  }

  // Fallback – return as-is
  return raw;
};

// Basic validators
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phoneRegex = /^\+?[0-9\s\-()]{7,20}$/;

export default function SchoolAdminUserManagement() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const fullName = appUser?.full_name || "School Admin";
  const school = appUser?.school || appUser?.tenant_name || "My School";
  const avatarUrl = appUser?.avatar_url || "";
  const tenantId = appUser?.tenant_id || null;

  // Sidebar mobile
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeView, setActiveView] = useState("accounts");
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));

  // TopBar avatar input (not used on this page, but required by the shared component)
  const fileInputRef = useRef(null);
  const handleAvatarSelected = (e) => {
    if (e?.target) e.target.value = "";
  };
  const handleAvatarClick = () => {
    // no-op for this page
  };


  useEffect(() => {
    const path = location.pathname || "";
    if (path.startsWith("/schooladmin/dashboard")) setActiveView("dashboard");
    else if (path.startsWith("/schooladmin/sections")) setActiveView("classes");
    else setActiveView("accounts"); // user management page
  }, [location.pathname]);

  // Role selection (for listing/filtering & add user)
  const [role, setRole] = useState(() => {
    const r = (searchParams.get("role") || "TEACHER").toUpperCase();
    return r;
  }); // TEACHER | STUDENT | GUARDIAN | ADMIN | SCHOOLADMIN | ALL

  // Separate role just for BULK UPLOAD
  const [uploadRole, setUploadRole] = useState("TEACHER");

  const [users, setUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadSummary, setUploadSummary] = useState(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const [addOpen, setAddOpen] = useState(false);

  // Collapsible bulk upload panel
  const [showUploadPanel, setShowUploadPanel] = useState(false);

  // TEACHER / ADMIN / SCHOOLADMIN fields
  const [newEmail, setNewEmail] = useState("");
  const [newFirst, setNewFirst] = useState("");
  const [newLast, setNewLast] = useState("");

  // STUDENT + GUARDIAN fields
  const [studentEmail, setStudentEmail] = useState("");
  const [studentFirst, setStudentFirst] = useState("");
  const [studentLast, setStudentLast] = useState("");
  const [studentNo, setStudentNo] = useState("");
  const [studentYearLevel, setStudentYearLevel] = useState("");

  const [guardianEmail, setGuardianEmail] = useState("");
  const [guardianFirst, setGuardianFirst] = useState("");
  const [guardianLast, setGuardianLast] = useState("");
  const [guardianPhone, setGuardianPhone] = useState("");
  const [guardianAddress, setGuardianAddress] = useState("");

  const [savingNewUser, setSavingNewUser] = useState(false);

  const [page, setPage] = useState(() => {
    const v = parseInt(searchParams.get("page") || "1", 10);
    return Number.isNaN(v) || v < 1 ? 1 : v;
  });
  const [limit] = useState(10);
  const [search, setSearch] = useState(() => searchParams.get("search") || "");
  const [totalPages, setTotalPages] = useState(1);

  // Year-level filter for student listing
  const [studentYearFilter, setStudentYearFilter] = useState(
    () => searchParams.get("year") || ""
  );

  // EDIT
  const [editOpen, setEditOpen] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [editEmail, setEditEmail] = useState("");
  const [editFirst, setEditFirst] = useState("");
  const [editLast, setEditLast] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Form errors
  const [addErrors, setAddErrors] = useState({});
  const [editErrors, setEditErrors] = useState({});

  // Modal for full student/guardian Excel template
  const [studentTemplateOpen, setStudentTemplateOpen] = useState(false);

  // LISTING / ADD-USER role flags (based on `role`)
  const isSimpleUserRole =
    role === "TEACHER" || role === "ADMIN" || role === "SCHOOLADMIN";
  const isStudentGuardianRole = role === "STUDENT" || role === "GUARDIAN";
  const isAllRole = role === "ALL";
  const isStudentRole = role === "STUDENT";

  const roleListTitle =
    role === "TEACHER"
      ? "Teachers"
      : role === "STUDENT"
      ? "Students"
      : role === "GUARDIAN"
      ? "Guardians"
      : role === "ADMIN"
      ? "Admins"
      : role === "SCHOOLADMIN"
      ? "School Admins"
      : "All Users";

  const simpleRoleLabel =
    role === "TEACHER"
      ? "Teacher"
      : role === "ADMIN"
      ? "Admin"
      : role === "SCHOOLADMIN"
      ? "School Admin"
      : "User";

  const canAddUser = !!tenantId && !isAllRole;

  // BULK UPLOAD role flags (based on `uploadRole`)
  const isUploadSimpleUserRole =
    uploadRole === "TEACHER" ||
    uploadRole === "ADMIN" ||
    uploadRole === "SCHOOLADMIN";
  const isUploadStudentGuardianRole =
    uploadRole === "STUDENT" || uploadRole === "GUARDIAN";
  const isUploadAllRole = uploadRole === "ALL";

  const getUploadSimpleRolePluralForText = () => {
    if (uploadRole === "TEACHER") return "teachers";
    if (uploadRole === "ADMIN") return "admins";
    if (uploadRole === "SCHOOLADMIN") return "school admins";
    return "users";
  };

  const bulkUploadDescription = isUploadAllRole
    ? "Select a specific role above to enable bulk upload."
    : isUploadSimpleUserRole
    ? `Upload a .xlsx list of ${getUploadSimpleRolePluralForText()} for ${school}.`
    : `Upload a .xlsx file with student and guardian details in each row for ${school}.`;

  const canUpload =
    !!file && !uploading && !isUploadAllRole && !!tenantId && !!uploadRole;

  // ---------- URL <-> STATE SYNC (so list state survives navigation) ----------
  useEffect(() => {
    const spRole = (searchParams.get("role") || "TEACHER").toUpperCase();
    const spPageRaw = parseInt(searchParams.get("page") || "1", 10);
    const spPage = Number.isNaN(spPageRaw) || spPageRaw < 1 ? 1 : spPageRaw;
    const spSearch = searchParams.get("search") || "";
    const spYear = searchParams.get("year") || "";

    setRole((prev) => (prev === spRole ? prev : spRole));
    setPage((prev) => (prev === spPage ? prev : spPage));
    setSearch((prev) => (prev === spSearch ? prev : spSearch));
    setStudentYearFilter((prev) => (prev === spYear ? prev : spYear));
  }, [searchParams]);

  useEffect(() => {
    const next = new URLSearchParams();

    next.set("role", role || "TEACHER");

    if (page && page !== 1) next.set("page", String(page));

    const trimmed = (search || "").trim();
    if (trimmed) next.set("search", trimmed);

    if (role === "STUDENT" && studentYearFilter) {
      next.set("year", studentYearFilter);
    }

    setSearchParams(next, { replace: true });
  }, [role, page, search, studentYearFilter, setSearchParams]);

  // -------- LOAD USERS (scoped to this school only) ----------
  useEffect(() => {
    if (!tenantId) return;
    if (!auth.isAuthenticated || !auth.user) return;

    async function loadUsers() {
      setLoadingUsers(true);
      setError("");

      try {
        const token = auth.user.id_token;
        const url = new URL(`${API_BASE}/schooladmin/users`);

        if (role && !isAllRole) {
          url.searchParams.set("role", role);
        } else if (isAllRole) {
          url.searchParams.set("role", "ALL");
        }

        // When filtering students by year level, pull a larger page and filter client-side
        const effectiveLimit =
          role === "STUDENT" && studentYearFilter ? 1000 : limit;

        url.searchParams.set("page", String(page));
        url.searchParams.set("limit", String(effectiveLimit));
        url.searchParams.set("search", search || "");

        if (tenantId) {
          url.searchParams.set("tenant_id", tenantId);
        }

        const res = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${token}` },
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed loading users");

        let items = data.items || [];

        if (role === "STUDENT") {
          items = items.map((u) => ({
            ...u,
            normalizedYearLevel: normalizeYearLevel(u.year_level),
          }));
        }

        setUsers(items);
        setTotalPages(data.totalPages || 1);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error("loadUsers error:", err);
        setError(err.message);
      } finally {
        setLoadingUsers(false);
      }
    }

    loadUsers();
  }, [
    tenantId,
    role,
    page,
    search,
    limit,
    auth.isAuthenticated,
    auth.user,
    isAllRole,
    studentYearFilter,
  ]);

  const resetAddDialogState = () => {
    setNewEmail("");
    setNewFirst("");
    setNewLast("");

    setStudentEmail("");
    setStudentFirst("");
    setStudentLast("");
    setStudentNo("");
    setStudentYearLevel("");

    setGuardianEmail("");
    setGuardianFirst("");
    setGuardianLast("");
    setGuardianPhone("");
    setGuardianAddress("");

    setAddErrors({});
  };

  // -------- CREATE USER ----------
  const handleCreateUser = async () => {
    if (!tenantId) return;
    if (!auth?.user) return;
    if (isAllRole) return;

    setError("");
    setInfo("");
    setAddErrors({});

    const errors = {};

    if (isSimpleUserRole) {
      const trimmedEmail = newEmail.trim();

      if (!trimmedEmail) {
        errors.newEmail = "Email is required";
      } else if (!emailRegex.test(trimmedEmail)) {
        errors.newEmail = "Please enter a valid email address";
      }

      if (Object.keys(errors).length > 0) {
        setAddErrors(errors);
        setError("Please correct the highlighted fields.");
        return;
      }

      try {
        setSavingNewUser(true);
        const token = auth.user.id_token;

        const res = await fetch(`${API_BASE}/schooladmin/users/create`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            tenant_id: tenantId,
            role,
            email: trimmedEmail,
            first_name: newFirst,
            last_name: newLast,
          }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to create user");

        setInfo(`${simpleRoleLabel} created successfully`);
        setAddOpen(false);
        resetAddDialogState();
        setPage(1);
        setSearch("");
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error("handleCreateUser error:", err);
        setError(err.message || "Failed to create user");
      } finally {
        setSavingNewUser(false);
      }

      return;
    }

    // STUDENT / GUARDIAN flow
    const sEmail = studentEmail.trim();
    const gEmail = guardianEmail.trim();
    const gPhone = guardianPhone.trim();

    if (!sEmail) {
      errors.studentEmail = "Student email is required";
    } else if (!emailRegex.test(sEmail)) {
      errors.studentEmail = "Please enter a valid student email";
    }

    if (!gEmail) {
      errors.guardianEmail = "Guardian email is required";
    } else if (!emailRegex.test(gEmail)) {
      errors.guardianEmail = "Please enter a valid guardian email";
    }

    if (!studentYearLevel) {
      errors.studentYearLevel = "Please select a year level";
    }

    if (gPhone && !phoneRegex.test(gPhone)) {
      errors.guardianPhone =
        "Phone should contain digits only and may include +, spaces, - or ().";
    }

    if (Object.keys(errors).length > 0) {
      setAddErrors(errors);
      setError("Please correct the highlighted fields.");
      return;
    }

    try {
      setSavingNewUser(true);
      const token = auth.user.id_token;

      const payload = {
        tenant_id: tenantId,
        student: {
          email: sEmail,
          first_name: studentFirst,
          last_name: studentLast,
          student_no: studentNo,
          year_level: studentYearLevel,
        },
        guardian: {
          email: gEmail,
          first_name: guardianFirst,
          last_name: guardianLast,
          phone: gPhone,
          address: guardianAddress,
        },
      };

      const res = await fetch(
        `${API_BASE}/schooladmin/students-guardians/create`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create records");

      setInfo("Student and guardian created/linked successfully");
      setAddOpen(false);
      resetAddDialogState();
      setPage(1);
      setSearch("");
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("handleCreateUser error:", err);
      setError(err.message || "Failed to create user");
    } finally {
      setSavingNewUser(false);
    }
  };

  // -------- XLSX UPLOAD ----------
  const handleFileChange = (e) => {
    if (!e.target.files?.[0]) return;
    setFile(e.target.files[0]);
    setUploadSummary(null);
  };

  const handleUpload = async () => {
    if (!file || !uploadRole || uploadRole === "ALL") return;
    if (!auth?.user) return;
    if (!tenantId) return;

    try {
      setUploading(true);
      setError("");
      setInfo("");

      const token = auth.user.id_token;
      const formData = new FormData();

      formData.append("tenant_id", tenantId);
      formData.append("role", uploadRole);
      formData.append("file", file);

      const res = await fetch(`${API_BASE}/schooladmin/users/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");

      setUploadSummary(data.summary);
      setInfo("Upload completed!");
      setPage(1);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("upload error:", err);
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  // -------- TOGGLE ACTIVE ----------
  const toggleActive = async (user) => {
    try {
      if (!auth?.user) throw new Error("Not authenticated");
      const token = auth.user.id_token;

      const res = await fetch(
        `${API_BASE}/schooladmin/users/${user.user_id}/active`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ is_active: !user.is_active }),
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed updating user");

      setUsers((prev) =>
        prev.map((u) => (u.user_id === data.user_id ? data : u))
      );
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("toggleActive error:", err);
      setError(err.message || "Failed to toggle active flag");
    }
  };

  // -------- DELETE USER ----------
  const openDeleteDialog = (user) => {
    setDeleteTarget(user);
    setConfirmText("");
    setDeleteOpen(true);
  };

  const handleDeleteUser = async () => {
    if (!deleteTarget) return;
    if (confirmText.toLowerCase() !== "delete") return;
    if (!auth?.user) return;

    try {
      setDeleting(true);
      setError("");
      setInfo("");

      const token = auth.user.id_token;

      const res = await fetch(
        `${API_BASE}/schooladmin/users/${deleteTarget.user_id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete user");

      setUsers((prev) =>
        prev.filter((u) => u.user_id !== deleteTarget.user_id)
      );

      setInfo("User deleted");
      setDeleteOpen(false);
      setDeleteTarget(null);
      setConfirmText("");
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("deleteUser error:", err);
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  // -------- EDIT USER ----------
  const openEditDialog = (user) => {
    setEditUser(user);
    setEditEmail(user.email || "");
    setEditFirst(user.first_name || "");
    setEditLast(user.last_name || "");
    setEditPhone(user.guardian_phone || "");
    setEditErrors({});
    setEditOpen(true);
  };

  const handleSaveEditUser = async () => {
    if (!editUser || !auth?.user) return;

    setError("");
    setInfo("");
    setEditErrors({});

    const errors = {};
    const trimmedEmail = editEmail.trim();
    const trimmedPhone = editPhone.trim();

    if (!trimmedEmail) {
      errors.editEmail = "Email is required";
    } else if (!emailRegex.test(trimmedEmail)) {
      errors.editEmail = "Please enter a valid email address";
    }

    if (
      (editUser.role || "").toUpperCase() === "GUARDIAN" &&
      trimmedPhone &&
      !phoneRegex.test(trimmedPhone)
    ) {
      errors.editPhone =
        "Phone should contain digits only and may include +, spaces, - or ().";
    }

    if (Object.keys(errors).length > 0) {
      setEditErrors(errors);
      setError("Please correct the highlighted fields.");
      return;
    }

    try {
      setSavingEdit(true);

      const token = auth.user.id_token;

      const payload = {
        email: trimmedEmail,
        first_name: editFirst.trim(),
        last_name: editLast.trim(),
      };

      const combinedFullName = `${editFirst} ${editLast}`.trim();
      if (combinedFullName) {
        payload.full_name = combinedFullName;
      }

      const res = await fetch(
        `${API_BASE}/schooladmin/users/${editUser.user_id}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update user");

      setUsers((prev) =>
        prev.map((u) => (u.user_id === data.user_id ? data : u))
      );

      setInfo("User updated successfully");
      setEditOpen(false);
      setEditUser(null);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("edit user error:", err);
      setError(err.message || "Failed to update user");
    } finally {
      setSavingEdit(false);
    }
  };

  // -------- OPEN PROFILE ----------
  const handleOpenProfile = (user) => {
    const roleParam = (user.role || "").toUpperCase();
    const from = `${location.pathname}${location.search}`;
    navigate(
      `/schooladmin/users/${user.user_id}/profile?role=${encodeURIComponent(
        roleParam
      )}&from=${encodeURIComponent(from)}`
    );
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
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("Error during local logout:", err);
    } finally {
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  // -------- CLIENT-SIDE YEAR-LEVEL FILTER (Grade vs Year) ----------
  const studentYearFilteredUsers =
    isStudentRole && studentYearFilter
      ? users.filter(
          (u) =>
            normalizeYearLevel(u.year_level || u.normalizedYearLevel) ===
            normalizeYearLevel(studentYearFilter)
        )
      : users;

  const displayedUsers = studentYearFilteredUsers;

  if (auth.isLoading) {
    return (
      <Box
        sx={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: (theme) => theme.palette.grey[50],
        }}
      >
        <Stack spacing={2} alignItems="center">
          <CircularProgress />
          <Typography variant="body2" sx={{ opacity: 0.7 }}>
            Loading permissions...
          </Typography>
        </Stack>
      </Box>
    );
  }

  return (
    <Box sx={{ display: "flex", minHeight: "100vh" }}>
      {/* ✅ Import and use the existing sidebar component */}
      <SchoolAdminSidebar
        activeView={activeView}
        onViewChange={setActiveView}
        selectedClassId={null}
        selectedSection={null}
        classes={[]}
        classesLoading={false}
        classesError={null}
        onSelectClass={null}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      {/* MAIN */}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {/* HEADER */}
        <SchoolAdminTopBar
          isMdUp={isMdUp}
          onOpenMobileNav={() => setMobileOpen(true)}
          fullName={fullName}
          school={school}
          avatarUrl={avatarUrl}
          uploadingAvatar={false}
          fileInputRef={fileInputRef}
          onAvatarSelected={handleAvatarSelected}
          onAvatarClick={handleAvatarClick}
          onLogout={handleLogout}
        />

        {/* Spacer for fixed AppBar */}
        <Toolbar />

        {/* Keep the existing Dashboard shortcut (same behavior as before) */}
        <Box
          sx={{
            px: { xs: 3, md: 4 },
            pt: 1.5,
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <Button
            variant="text"
            sx={{ display: { xs: "none", md: "inline-flex" } }}
            onClick={() => navigate("/schooladmin/dashboard")}
          >
            Dashboard
          </Button>
        </Box>
{/* PAGE BODY */}
        <Box
          sx={{
            p: { xs: 3, md: 4 },
            minHeight: "calc(100vh - 64px - 56px)",
            backgroundColor: (theme) => theme.palette.grey[50],
          }}
        >
          {/* TOP TITLE CARD */}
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
                  Onboard &amp; Manage Users
                </Typography>
                <Typography variant="body2" sx={{ opacity: 0.75, maxWidth: 620 }}>
                  Manage teachers, students, guardians and admins for{" "}
                  <strong>{school}</strong>.
                </Typography>
              </Box>
            </Stack>
          </Paper>

          {error && (
            <Box sx={{ mb: 2 }}>
              <Alert
                severity="error"
                onClose={() => setError("")}
                variant="filled"
              >
                {error}
              </Alert>
            </Box>
          )}
          {info && (
            <Box sx={{ mb: 2 }}>
              <Alert
                severity="success"
                onClose={() => setInfo("")}
                variant="filled"
              >
                {info}
              </Alert>
            </Box>
          )}

          {/* BULK UPLOAD PANEL (ABOVE SEARCH) */}
          <Paper
            sx={{
              p: { xs: 2.5, md: 3 },
              mb: 3,
              borderRadius: 3,
            }}
            elevation={3}
          >
            <Stack
              direction={{ xs: "column", md: "row" }}
              spacing={2}
              alignItems={{ xs: "flex-start", md: "center" }}
              justifyContent="space-between"
            >
              <Box>
                <Typography variant="h6" sx={{ mb: 0.5 }}>
                  Bulk Onboard via Excel
                </Typography>
                <Typography variant="body2" sx={{ opacity: 0.75 }}>
                  Use a spreadsheet to securely onboard multiple users at once for{" "}
                  <strong>{school}</strong>.
                </Typography>
              </Box>

              <Stack direction="row" spacing={1.5} alignItems="center">
                <FormControl sx={{ minWidth: 220 }} size="small">
                  <InputLabel>Upload Role</InputLabel>
                  <Select
                    value={uploadRole}
                    label="Upload Role"
                    onChange={(e) => {
                      setUploadRole(e.target.value);
                      setUploadSummary(null);
                    }}
                  >
                    <MenuItem value="TEACHER">Teachers</MenuItem>
                    <MenuItem value="STUDENT">Students</MenuItem>
                    <MenuItem value="GUARDIAN">Guardians</MenuItem>
                    <MenuItem value="SCHOOLADMIN">School Admins</MenuItem>
                  </Select>
                </FormControl>

                <Tooltip
                  title={
                    showUploadPanel
                      ? "Hide bulk upload options"
                      : "Show bulk upload options"
                  }
                >
                  <IconButton
                    onClick={() => setShowUploadPanel((prev) => !prev)}
                    sx={{
                      transform: showUploadPanel
                        ? "rotate(180deg)"
                        : "rotate(0deg)",
                      transition: "transform 0.2s ease",
                    }}
                  >
                    <ExpandMoreIcon />
                  </IconButton>
                </Tooltip>
              </Stack>
            </Stack>

            <Collapse in={showUploadPanel} timeout="auto" unmountOnExit>
              <Divider sx={{ my: 2 }} />

              <Typography variant="body2" sx={{ opacity: 0.7, mb: 2 }}>
                {bulkUploadDescription}
              </Typography>

              {/* Excel template info */}
              <Box
                sx={{
                  mb: 2,
                  p: 1.5,
                  borderRadius: 2,
                  bgcolor: (theme) => theme.palette.grey[50],
                  border: (theme) => `1px dashed ${theme.palette.grey[300]}`,
                }}
              >
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                  Excel template – required columns &amp; example
                </Typography>

                {isUploadAllRole && (
                  <Typography variant="body2" sx={{ opacity: 0.8 }}>
                    Select a specific role above to see the expected Excel columns
                    and sample data for bulk upload.
                  </Typography>
                )}

                {isUploadSimpleUserRole && !isUploadAllRole && (
                  <>
                    <Typography variant="body2" sx={{ mb: 1, opacity: 0.8 }}>
                      Each row represents one user. The first row must be the
                      header with these columns:
                    </Typography>

                    <Box sx={{ width: "100%", overflowX: "auto", mb: 1 }}>
                      <Table size="small" sx={{ minWidth: 480 }}>
                        <TableHead>
                          <TableRow>
                            <TableCell>email</TableCell>
                            <TableCell>first_name</TableCell>
                            <TableCell>last_name</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          <TableRow>
                            <TableCell>jane.doe@example.com</TableCell>
                            <TableCell>Jane</TableCell>
                            <TableCell>Doe</TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </Box>

                    <Typography
                      variant="caption"
                      sx={{ display: "block", mt: 0.5, opacity: 0.7 }}
                    >
                      <strong>email</strong> is required and must be unique within
                      the school. Names are optional but recommended.
                    </Typography>
                  </>
                )}

                {isUploadStudentGuardianRole && !isUploadAllRole && (
                  <>
                    <Typography variant="body2" sx={{ mb: 1, opacity: 0.8 }}>
                      Each row represents a linked student and guardian. Preview
                      of the key columns:
                    </Typography>

                    <Table size="small" sx={{ mb: 1 }}>
                      <TableHead>
                        <TableRow>
                          <TableCell>student_email</TableCell>
                          <TableCell>student_year_level</TableCell>
                          <TableCell>guardian_email</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        <TableRow>
                          <TableCell>pupil.ade@example.com</TableCell>
                          <TableCell>Grade 4</TableCell>
                          <TableCell>parent.ade@example.com</TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>

                    <Typography
                      variant="caption"
                      sx={{ display: "block", mb: 1, opacity: 0.75 }}
                    >
                      The full template has 10 columns, including names, student
                      number, guardian phone and address.
                    </Typography>

                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => setStudentTemplateOpen(true)}
                    >
                      View full Excel template
                    </Button>

                    <Typography
                      variant="caption"
                      sx={{ display: "block", mt: 1, opacity: 0.7 }}
                    >
                      Required: <strong>student_email</strong>,{" "}
                      <strong>guardian_email</strong> and{" "}
                      <strong>student_year_level</strong>. Year level must match a
                      configured level (e.g. "Grade 4", "Nursery 1"). Phone should
                      be a valid number, e.g. <code>+2348012345678</code>.
                    </Typography>
                  </>
                )}
              </Box>

              {/* File picker + upload */}
              <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
                <Button
                  variant="outlined"
                  component="label"
                  startIcon={<UploadFileIcon />}
                  disabled={isUploadAllRole}
                >
                  Choose File
                  <input
                    type="file"
                    hidden
                    accept=".xlsx,.xls"
                    onChange={handleFileChange}
                  />
                </Button>
                <Typography variant="body2" sx={{ opacity: 0.8 }}>
                  {file ? file.name : "No file selected"}
                </Typography>
              </Stack>

              <Button
                variant="contained"
                startIcon={<CloudUploadIcon />}
                disabled={!canUpload}
                onClick={handleUpload}
              >
                {uploading ? "Uploading..." : "Upload & Import"}
              </Button>

              {uploadSummary && (
                <Box sx={{ mt: 3 }}>
                  <Divider sx={{ mb: 2 }} />
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Import Summary
                  </Typography>
                  <Typography variant="body2">
                    Total rows: {uploadSummary.totalRows}
                  </Typography>
                  {uploadSummary.inserted !== undefined && (
                    <Typography variant="body2">
                      Inserted: {uploadSummary.inserted}
                    </Typography>
                  )}
                  {uploadSummary.skippedExisting !== undefined && (
                    <Typography variant="body2">
                      Existing: {uploadSummary.skippedExisting}
                    </Typography>
                  )}
                  {uploadSummary.skippedMissingEmail !== undefined && (
                    <Typography variant="body2">
                      Missing email: {uploadSummary.skippedMissingEmail}
                    </Typography>
                  )}
                  {uploadSummary.studentGuardianPairsInserted !== undefined && (
                    <Typography variant="body2">
                      Student/guardian pairs inserted:{" "}
                      {uploadSummary.studentGuardianPairsInserted}
                    </Typography>
                  )}
                  {uploadSummary.skippedMissingPair !== undefined && (
                    <Typography variant="body2">
                      Rows skipped (missing student/guardian):{" "}
                      {uploadSummary.skippedMissingPair}
                    </Typography>
                  )}
                </Box>
              )}
            </Collapse>
          </Paper>

          {/* FILTER BAR (SEARCH / LIST ROLE) */}
          <Paper
            sx={{
              p: { xs: 2, md: 2.5 },
              mb: 3,
              borderRadius: 3,
            }}
            elevation={2}
          >
            <Stack
              direction={{ xs: "column", md: "row" }}
              spacing={2}
              alignItems={{ xs: "stretch", md: "center" }}
            >
              <Chip
                icon={<SchoolIcon />}
                label={school}
                color="primary"
                variant="outlined"
              />

              <FormControl sx={{ minWidth: 200 }} size="small">
                <InputLabel>Role</InputLabel>
                <Select
                  value={role}
                  label="Role"
                  onChange={(e) => {
                    const newRole = e.target.value;
                    setRole(newRole);
                    setPage(1);
                    setUploadSummary(null);
                    if (newRole !== "STUDENT") setStudentYearFilter("");
                  }}
                >
                  <MenuItem value="TEACHER">Teachers</MenuItem>
                  <MenuItem value="STUDENT">Students</MenuItem>
                  <MenuItem value="GUARDIAN">Guardians</MenuItem>
                  <MenuItem value="SCHOOLADMIN">School Admins</MenuItem>
                  <MenuItem value="ALL">All Roles</MenuItem>
                </Select>
              </FormControl>

              {/* Year-level filter only when listing students */}
              {isStudentRole && (
                <FormControl sx={{ minWidth: 220 }} size="small">
                  <InputLabel>Year Level</InputLabel>
                  <Select
                    value={studentYearFilter}
                    label="Year Level"
                    onChange={(e) => {
                      setStudentYearFilter(e.target.value);
                      setPage(1);
                    }}
                  >
                    <MenuItem value="">
                      <em>All Year Levels</em>
                    </MenuItem>
                    {YEAR_LEVEL_OPTIONS.map((opt) => (
                      <MenuItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}

              <TextField
                size="small"
                label="Search name or email"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                sx={{ minWidth: 250, flexGrow: 1 }}
              />

              {tenantId && (
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  disabled={!canAddUser}
                  onClick={() => {
                    resetAddDialogState();
                    setAddOpen(true);
                  }}
                >
                  Add User
                </Button>
              )}
            </Stack>
          </Paper>

          {/* USERS TABLE */}
          <Paper
            sx={{
              p: { xs: 2.5, md: 3 },
              borderRadius: 3,
            }}
            elevation={3}
          >
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              sx={{ mb: 2 }}
            >
              <Typography variant="h6">{roleListTitle}</Typography>
              <Tooltip title="Reload user list">
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<RefreshIcon />}
                  onClick={() => setPage(1)}
                >
                  Refresh
                </Button>
              </Tooltip>
            </Stack>

            {loadingUsers ? (
              <Box
                sx={{
                  p: 3,
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <CircularProgress />
              </Box>
            ) : displayedUsers.length === 0 ? (
              <Typography variant="body2" sx={{ opacity: 0.8 }}>
                No users found for this filter.
              </Typography>
            ) : (
              <>
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Full Name</TableCell>
                        <TableCell>Email</TableCell>
                        <TableCell>Role</TableCell>
                        {isStudentRole && <TableCell>Year Level</TableCell>}
                        <TableCell>Active</TableCell>
                        <TableCell>Created</TableCell>
                        <TableCell align="right">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {displayedUsers.map((user) => (
                        <TableRow
                          key={user.user_id}
                          hover
                          sx={{ cursor: "pointer" }}
                          onClick={() => handleOpenProfile(user)}
                        >
                          <TableCell>{user.full_name}</TableCell>
                          <TableCell>{user.email}</TableCell>
                          <TableCell>{user.role}</TableCell>
                          {isStudentRole && (
                            <TableCell>
                              {user.normalizedYearLevel || user.year_level || "-"}
                            </TableCell>
                          )}
                          <TableCell>
                            <Chip
                              icon={
                                user.is_active ? (
                                  <CheckCircleIcon />
                                ) : (
                                  <BlockIcon />
                                )
                              }
                              label={user.is_active ? "Active" : "Inactive"}
                              size="small"
                              color={user.is_active ? "success" : "default"}
                              variant="outlined"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleActive(user);
                              }}
                              sx={{ cursor: "pointer" }}
                            />
                          </TableCell>
                          <TableCell>
                            {user.created_at
                              ? new Date(user.created_at).toLocaleString()
                              : "-"}
                          </TableCell>
                          <TableCell align="right">
                            <Tooltip title="Edit user">
                              <IconButton
                                size="small"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditDialog(user);
                                }}
                              >
                                <EditIcon />
                              </IconButton>
                            </Tooltip>

                            <Tooltip
                              title={
                                user.is_active
                                  ? "Deactivate user"
                                  : "Activate user"
                              }
                            >
                              <IconButton
                                size="small"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleActive(user);
                                }}
                                aria-label={
                                  user.is_active
                                    ? "Deactivate user"
                                    : "Activate user"
                                }
                              >
                                {user.is_active ? <BlockIcon /> : <CheckCircleIcon />}
                              </IconButton>
                            </Tooltip>

                            <Tooltip title="Delete user">
                              <IconButton
                                size="small"
                                color="error"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openDeleteDialog(user);
                                }}
                              >
                                <DeleteIcon />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>

                {/* When filtering students by year level, show all matches and hide pagination */}
                {(!isStudentRole || !studentYearFilter) && (
                  <Stack direction="row" justifyContent="center" sx={{ mt: 3 }}>
                    <Pagination
                      count={totalPages}
                      page={page}
                      onChange={(_, v) => setPage(v)}
                      color="primary"
                    />
                  </Stack>
                )}
              </>
            )}
          </Paper>
        </Box>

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

        {/* ADD USER DIALOG */}
        <Dialog
          open={addOpen}
          onClose={() => {
            setAddOpen(false);
          }}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>
            {isSimpleUserRole
              ? `Add New ${simpleRoleLabel}`
              : "Add Student & Guardian (linked)"}
          </DialogTitle>
          <DialogContent dividers>
            {isSimpleUserRole && (
              <>
                <TextField
                  fullWidth
                  label="Email"
                  sx={{ mb: 2 }}
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  error={!!addErrors.newEmail}
                  helperText={addErrors.newEmail || ""}
                />
                <TextField
                  fullWidth
                  label="First Name"
                  sx={{ mb: 2 }}
                  value={newFirst}
                  onChange={(e) => setNewFirst(e.target.value)}
                />
                <TextField
                  fullWidth
                  label="Last Name"
                  sx={{ mb: 2 }}
                  value={newLast}
                  onChange={(e) => setNewLast(e.target.value)}
                />
              </>
            )}

            {isStudentGuardianRole && (
              <>
                <Typography variant="subtitle1" sx={{ mb: 1 }}>
                  Student Information
                </Typography>
                <TextField
                  fullWidth
                  label="Student Email"
                  sx={{ mb: 2 }}
                  value={studentEmail}
                  onChange={(e) => setStudentEmail(e.target.value)}
                  error={!!addErrors.studentEmail}
                  helperText={addErrors.studentEmail || ""}
                />
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={2}
                  sx={{ mb: 2 }}
                >
                  <TextField
                    fullWidth
                    label="Student First Name"
                    value={studentFirst}
                    onChange={(e) => setStudentFirst(e.target.value)}
                  />
                  <TextField
                    fullWidth
                    label="Student Last Name"
                    value={studentLast}
                    onChange={(e) => setStudentLast(e.target.value)}
                  />
                </Stack>
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={2}
                  sx={{ mb: 3 }}
                >
                  <TextField
                    fullWidth
                    label="Student Number"
                    value={studentNo}
                    onChange={(e) => setStudentNo(e.target.value)}
                  />
                  <FormControl
                    fullWidth
                    error={!!addErrors.studentYearLevel}
                    size="small"
                  >
                    <InputLabel>Year Level</InputLabel>
                    <Select
                      label="Year Level"
                      value={studentYearLevel}
                      onChange={(e) => setStudentYearLevel(e.target.value)}
                    >
                      {YEAR_LEVEL_OPTIONS.map((opt) => (
                        <MenuItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </MenuItem>
                      ))}
                    </Select>
                    <FormHelperText>
                      {addErrors.studentYearLevel ||
                        "Select the student's current class/year."}
                    </FormHelperText>
                  </FormControl>
                </Stack>

                <Typography variant="subtitle1" sx={{ mb: 1 }}>
                  Guardian Information
                </Typography>
                <TextField
                  fullWidth
                  label="Guardian Email"
                  sx={{ mb: 2 }}
                  value={guardianEmail}
                  onChange={(e) => setGuardianEmail(e.target.value)}
                  error={!!addErrors.guardianEmail}
                  helperText={addErrors.guardianEmail || ""}
                />
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={2}
                  sx={{ mb: 2 }}
                >
                  <TextField
                    fullWidth
                    label="Guardian First Name"
                    value={guardianFirst}
                    onChange={(e) => setGuardianFirst(e.target.value)}
                  />
                  <TextField
                    fullWidth
                    label="Guardian Last Name"
                    value={guardianLast}
                    onChange={(e) => setGuardianLast(e.target.value)}
                  />
                </Stack>
                <TextField
                  fullWidth
                  label="Guardian Phone"
                  sx={{ mb: 2 }}
                  value={guardianPhone}
                  onChange={(e) => setGuardianPhone(e.target.value)}
                  error={!!addErrors.guardianPhone}
                  helperText={
                    addErrors.guardianPhone ||
                    "Include country code if applicable. e.g. +2348012345678"
                  }
                />
                <TextField
                  fullWidth
                  label="Guardian Address"
                  sx={{ mb: 2 }}
                  multiline
                  minRows={2}
                  value={guardianAddress}
                  onChange={(e) => setGuardianAddress(e.target.value)}
                />
                <Typography sx={{ fontSize: 12, opacity: 0.7 }}>
                  Student and guardian will be created if they do not exist, and
                  automatically linked. Guardians can be linked to multiple
                  students.
                </Typography>
              </>
            )}
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => {
                setAddOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={handleCreateUser}
              disabled={savingNewUser}
            >
              {savingNewUser ? "Saving..." : "Save"}
            </Button>
          </DialogActions>
        </Dialog>

        {/* EDIT USER DIALOG */}
        <Dialog
          open={editOpen}
          onClose={() => setEditOpen(false)}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>Edit User</DialogTitle>
          <DialogContent dividers>
            <TextField
              fullWidth
              label="Email"
              sx={{ mb: 2 }}
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              error={!!editErrors.editEmail}
              helperText={editErrors.editEmail || ""}
            />
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={2}
              sx={{ mb: 2 }}
            >
              <TextField
                fullWidth
                label="First Name"
                value={editFirst}
                onChange={(e) => setEditFirst(e.target.value)}
              />
              <TextField
                fullWidth
                label="Last Name"
                value={editLast}
                onChange={(e) => setEditLast(e.target.value)}
              />
            </Stack>

            {editUser && (editUser.role || "").toUpperCase() === "GUARDIAN" && (
              <TextField
                fullWidth
                label="Guardian Phone"
                sx={{ mb: 2 }}
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                error={!!editErrors.editPhone}
                helperText={
                  editErrors.editPhone || "(Phone is stored on the guardian profile)"
                }
              />
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button
              variant="contained"
              onClick={handleSaveEditUser}
              disabled={savingEdit}
            >
              {savingEdit ? "Saving..." : "Save"}
            </Button>
          </DialogActions>
        </Dialog>

        {/* DELETE USER DIALOG */}
        <Dialog
          open={deleteOpen}
          onClose={() => setDeleteOpen(false)}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>Delete User</DialogTitle>
          <DialogContent dividers>
            <Typography sx={{ mb: 2 }}>
              Delete <strong>{deleteTarget?.full_name}</strong> ({deleteTarget?.email})?
            </Typography>
            <Typography sx={{ mb: 2 }}>
              Type <strong>delete</strong> to confirm:
            </Typography>
            <TextField
              fullWidth
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteOpen(false)}>Cancel</Button>
            <Button
              color="error"
              variant="contained"
              disabled={confirmText.toLowerCase() !== "delete" || deleting}
              onClick={handleDeleteUser}
            >
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          </DialogActions>
        </Dialog>

        {/* FULL STUDENT/GUARDIAN TEMPLATE DIALOG */}
        <Dialog
          open={studentTemplateOpen}
          onClose={() => setStudentTemplateOpen(false)}
          maxWidth="lg"
          fullWidth
        >
          <DialogTitle>Full Excel template – Students &amp; Guardians</DialogTitle>
          <DialogContent dividers>
            <Typography variant="body2" sx={{ mb: 1.5 }}>
              Each row in the Excel file represents one student and one guardian
              (a linked pair). The first row must be a header row with these
              column names (any order is fine):
            </Typography>

            <Box sx={{ width: "100%", overflowX: "auto", mt: 1 }}>
              <Table size="small" sx={{ minWidth: 1000 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>student_email</TableCell>
                    <TableCell>student_first_name</TableCell>
                    <TableCell>student_last_name</TableCell>
                    <TableCell>student_no</TableCell>
                    <TableCell>student_year_level</TableCell>
                    <TableCell>guardian_email</TableCell>
                    <TableCell>guardian_first_name</TableCell>
                    <TableCell>guardian_last_name</TableCell>
                    <TableCell>guardian_phone</TableCell>
                    <TableCell>guardian_address</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  <TableRow>
                    <TableCell>pupil.ade@example.com</TableCell>
                    <TableCell>Adeola</TableCell>
                    <TableCell>Olawale</TableCell>
                    <TableCell>STU-0001</TableCell>
                    <TableCell>Grade 4</TableCell>
                    <TableCell>parent.ade@example.com</TableCell>
                    <TableCell>Mrs Adeola</TableCell>
                    <TableCell>Olawale</TableCell>
                    <TableCell>+2348012345678</TableCell>
                    <TableCell>12 Example Street, Ikeja, Lagos</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </Box>

            <Typography
              variant="caption"
              sx={{ display: "block", mt: 1.5, opacity: 0.8 }}
            >
              Required: <strong>student_email</strong>,{" "}
              <strong>guardian_email</strong> and{" "}
              <strong>student_year_level</strong>. Year level must match a level
              configured in the app (e.g. "Grade 4", "Nursery 1"). Guardian phone
              should be a valid number like <code>+2348012345678</code>.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setStudentTemplateOpen(false)}>Close</Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Box>
  );
}
