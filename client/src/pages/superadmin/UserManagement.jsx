import { clearDemoSession } from "../../utils/demo";
// src/pages/superadmin/UserManagement.jsx
import React, { useEffect, useState } from "react";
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
  Chip,
  Pagination,
  Avatar,
  Tooltip,
  TableContainer,
  Divider,
  FormHelperText,
} from "@mui/material";

import UploadFileIcon from "@mui/icons-material/UploadFile";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import DeleteIcon from "@mui/icons-material/Delete";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import BlockIcon from "@mui/icons-material/Block";
import GroupIcon from "@mui/icons-material/Group";
import AddIcon from "@mui/icons-material/Add";
import RefreshIcon from "@mui/icons-material/Refresh";
import SchoolIcon from "@mui/icons-material/School";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import EditIcon from "@mui/icons-material/Edit";

// API base from env
const API_BASE = process.env.REACT_APP_API_URL || "";

// Year levels for dropdown
const YEAR_LEVEL_OPTIONS = [
  { value: "Creche/Playgroup", label: "Creche / Playgroup (Ages 0–2)" },
  { value: "Pre-Nursery", label: "Pre-Nursery (Ages 2–3)" },
  { value: "Nursery 1", label: "Nursery 1 (Ages 3–4)" },
  { value: "Nursery 2", label: "Nursery 2 (Ages 4–5)" },
  {
    value: "Kindergarten",
    label: "Kindergarten / Reception (Ages 4–6)",
  },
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

// Basic validators
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phoneRegex = /^\+?[0-9\s\-()]{7,20}$/;

function useQuery() {
  const { search } = useLocation();
  return React.useMemo(() => new URLSearchParams(search), [search]);
}

export default function UserManagement() {
  const auth = useAuth();
  const navigate = useNavigate();
  const query = useQuery();

  const [tenants, setTenants] = useState([]);
  const [selectedTenant, setSelectedTenant] = useState("");
  const [role, setRole] = useState("TEACHER"); // TEACHER | STUDENT | GUARDIAN | ADMIN | SCHOOLADMIN | ALL

  const [users, setUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingTenants, setLoadingTenants] = useState(true);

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

  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [search, setSearch] = useState("");
  const [totalPages, setTotalPages] = useState(1);

  // --- EDIT USER STATE ---
  const [editOpen, setEditOpen] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [editEmail, setEditEmail] = useState("");
  const [editFirst, setEditFirst] = useState("");
  const [editLast, setEditLast] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Form error state
  const [addErrors, setAddErrors] = useState({});
  const [editErrors, setEditErrors] = useState({});

  const selectedTenantObj = tenants.find((t) => t.tenant_id === selectedTenant);

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;
  const fullName = appUser?.full_name || "Super Admin";
  const school = appUser?.school || "SuperAdminTenant";
  const avatarUrl = appUser?.avatar_url || "";

  // Role helpers
  const isSimpleUserRole =
    role === "TEACHER" || role === "ADMIN" || role === "SCHOOLADMIN";
  const isStudentGuardianRole = role === "STUDENT" || role === "GUARDIAN";
  const isAllRole = role === "ALL";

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

  const simpleRoleLabelPlural =
    role === "TEACHER"
      ? "teachers"
      : role === "ADMIN"
      ? "admins"
      : role === "SCHOOLADMIN"
      ? "school admins"
      : "users";

  const canAddUser = !!selectedTenant && !isAllRole;
  const canUpload = !!file && !uploading && !isAllRole;

  // -------- LOAD TENANTS ----------
  useEffect(() => {
    async function loadTenants() {
      if (!auth.isAuthenticated || !auth.user) return;

      setLoadingTenants(true);
      try {
        const token = auth.user.id_token;

        const res = await fetch(`${API_BASE}/superadmin/tenants`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const data = await res.json();
        setTenants(data);

        const fromQuery = query.get("tenantId");
        if (fromQuery && data.some((t) => t.tenant_id === fromQuery)) {
          setSelectedTenant(fromQuery);
        }
      } catch (err) {
        console.error("loadTenants error:", err);
        setError("Failed to load schools");
      } finally {
        setLoadingTenants(false);
      }
    }

    loadTenants();
  }, [auth.isAuthenticated, auth.user, query]);

  // -------- LOAD USERS ----------
  useEffect(() => {
    if (!selectedTenant) return;

    async function loadUsers() {
      if (!auth.isAuthenticated || !auth.user) return;

      setLoadingUsers(true);
      setError("");

      try {
        const token = auth.user.id_token;

        const url = new URL(`${API_BASE}/superadmin/users`);
        url.searchParams.set("tenant_id", selectedTenant);
        if (role && !isAllRole) {
          url.searchParams.set("role", role);
        } else if (isAllRole) {
          url.searchParams.set("role", "ALL");
        }
        url.searchParams.set("page", String(page));
        url.searchParams.set("limit", String(limit));
        url.searchParams.set("search", search || "");

        const res = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${token}` },
        });

        const data = await res.json();

        if (!res.ok) throw new Error(data.error || "Failed loading users");

        setUsers(data.items || []);
        setTotalPages(data.totalPages || 1);
      } catch (err) {
        console.error("loadUsers error:", err);
        setError(err.message);
      } finally {
        setLoadingUsers(false);
      }
    }

    loadUsers();
  }, [
    selectedTenant,
    role,
    page,
    search,
    limit,
    auth.isAuthenticated,
    auth.user,
    isAllRole,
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
    if (!selectedTenant) return;
    if (!auth?.user) return;
    if (isAllRole) return;

    setError("");
    setInfo("");
    setAddErrors({});

    const errors = {};

    // Simple user flow: TEACHER / ADMIN / SCHOOLADMIN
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

        const res = await fetch(`${API_BASE}/superadmin/users/create`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            tenant_id: selectedTenant,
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
        tenant_id: selectedTenant,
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
        `${API_BASE}/superadmin/students-guardians/create`,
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
    if (!file || !selectedTenant || !role || isAllRole) return;
    if (!auth?.user) return;

    try {
      setUploading(true);
      setError("");
      setInfo("");

      const token = auth.user.id_token;
      const formData = new FormData();

      formData.append("tenant_id", selectedTenant);
      formData.append("role", role);
      formData.append("file", file);

      const res = await fetch(`${API_BASE}/superadmin/users/upload`, {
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
        `${API_BASE}/superadmin/users/${user.user_id}/active`,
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
        `${API_BASE}/superadmin/users/${deleteTarget.user_id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to delete user");
      }

      setUsers((prev) =>
        prev.filter((u) => u.user_id !== deleteTarget.user_id)
      );

      setInfo("User deleted");
      setDeleteOpen(false);
      setDeleteTarget(null);
      setConfirmText("");
    } catch (err) {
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

      // Phone for guardians is stored on guardians table, not via this endpoint.

      const res = await fetch(
        `${API_BASE}/superadmin/users/${editUser.user_id}`,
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
      console.error("edit user error:", err);
      setError(err.message || "Failed to update user");
    } finally {
      setSavingEdit(false);
    }
  };

  // -------- OPEN PROFILE (ROW CLICK) ----------
  const handleOpenProfile = (user) => {
    if (!selectedTenant) return;

    const roleParam = (user.role || "").toUpperCase();
    navigate(
      `/superadmin/users/${user.user_id}/profile?tenantId=${encodeURIComponent(
        selectedTenant
      )}&role=${encodeURIComponent(roleParam)}`
    );
  };

  // -------- LOGOUT ----------
  const handleLogout = async () => {
    const clientId = process.env.REACT_APP_COGNITO_CLIENT_ID;
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain =
      `https://${process.env.REACT_APP_COGNITO_DOMAIN}`;

    try {
      // Remove your app-specific user
      localStorage.removeItem("app_user");

      // Clear OIDC user stored by react-oidc-context / oidc-client
      if (auth && typeof auth.removeUser === "function") {
        await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
      } else {
        // Fallback: aggressively clear OIDC storage keys without touching other data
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
      // Always hit Cognito logout to destroy the IdP session cookie
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  if (auth.isLoading || loadingTenants) {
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
            Loading schools and permissions...
          </Typography>
        </Stack>
      </Box>
    );
  }

  return (
    <>
      {/* HEADER */}
      <AppBar position="static" color="primary" elevation={3}>
        <Toolbar>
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
                Tenant: {school} • User Management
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

      {/* PAGE BODY */}
      <Box
        sx={{
          p: { xs: 3, md: 4 },
          minHeight: "calc(100vh - 64px - 56px)",
          backgroundColor: (theme) => theme.palette.grey[50],
        }}
      >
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
                Select a school and role to onboard teachers, students,
                guardians, admins, or manage active accounts across the LMS.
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

        {/* FILTER BAR */}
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
            <FormControl sx={{ minWidth: 220 }} size="small">
              <InputLabel>School</InputLabel>
              <Select
                value={selectedTenant}
                label="School"
                onChange={(e) => {
                  setSelectedTenant(e.target.value);
                  setPage(1);
                  setUploadSummary(null);
                  setFile(null);
                }}
              >
                {tenants.map((t) => (
                  <MenuItem key={t.tenant_id} value={t.tenant_id}>
                    {t.name} ({t.code})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl sx={{ minWidth: 200 }} size="small">
              <InputLabel>Role</InputLabel>
              <Select
                value={role}
                label="Role"
                onChange={(e) => {
                  setRole(e.target.value);
                  setPage(1);
                  setUploadSummary(null);
                }}
              >
                <MenuItem value="TEACHER">Teachers</MenuItem>
                <MenuItem value="STUDENT">Students</MenuItem>
                <MenuItem value="GUARDIAN">Guardians</MenuItem>
                <MenuItem value="SCHOOLADMIN">School Admins</MenuItem>
                <MenuItem value="ADMIN">Admins</MenuItem>
                <MenuItem value="ALL">All Roles</MenuItem>
              </Select>
            </FormControl>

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

            {selectedTenantObj && (
              <Chip
                icon={<GroupIcon />}
                label={selectedTenantObj.name}
                color="primary"
                variant="outlined"
              />
            )}

            {selectedTenant && (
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

        <Stack
          direction={{ xs: "column", md: "row" }}
          spacing={3}
          alignItems="stretch"
        >
          {/* LEFT: BULK UPLOAD */}
          <Paper
            sx={{
              p: { xs: 2.5, md: 3 },
              flex: 1,
              borderRadius: 3,
            }}
            elevation={3}
          >
            <Typography variant="h6" sx={{ mb: 1 }}>
              Bulk Onboard via Excel
            </Typography>
            <Typography variant="body2" sx={{ opacity: 0.7, mb: 2 }}>
              {isAllRole
                ? "Select a specific role (e.g. Teachers, Students) to enable bulk upload."
                : isSimpleUserRole
                ? `Upload a .xlsx list of ${simpleRoleLabelPlural} for ${
                    selectedTenantObj?.name || "the selected school"
                  }.`
                : `Upload a .xlsx file with student and guardian details in each row for ${
                    selectedTenantObj?.name || "the selected school"
                  }.`}
            </Typography>

            <Stack
              direction="row"
              spacing={2}
              alignItems="center"
              sx={{ mb: 2 }}
            >
              <Button
                variant="outlined"
                component="label"
                startIcon={<UploadFileIcon />}
                disabled={isAllRole}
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
          </Paper>

          {/* RIGHT: USERS TABLE */}
          <Paper
            sx={{
              p: { xs: 2.5, md: 3 },
              flex: 2,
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
            ) : users.length === 0 ? (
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
                        <TableCell>Active</TableCell>
                        <TableCell>Created</TableCell>
                        <TableCell align="right">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {users.map((user) => (
                        <TableRow
                          key={user.user_id}
                          hover
                          sx={{ cursor: "pointer" }}
                          onClick={() => handleOpenProfile(user)}
                        >
                          <TableCell>{user.full_name}</TableCell>
                          <TableCell>{user.email}</TableCell>
                          <TableCell>{user.role}</TableCell>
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
                                {user.is_active ? (
                                  <BlockIcon />
                                ) : (
                                  <CheckCircleIcon />
                                )}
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

                <Stack direction="row" justifyContent="center" sx={{ mt: 3 }}>
                  <Pagination
                    count={totalPages}
                    page={page}
                    onChange={(_, v) => setPage(v)}
                    color="primary"
                  />
                </Stack>
              </>
            )}
          </Paper>
        </Stack>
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
                Note: Student and guardian will be created if they do not exist,
                and automatically linked. Guardians can be linked to multiple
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
                editErrors.editPhone ||
                "(Phone is stored on the guardian profile)"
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
            Delete <strong>{deleteTarget?.full_name}</strong> (
            {deleteTarget?.email})?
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
    </>
  );
}
