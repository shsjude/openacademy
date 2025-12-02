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
} from "@mui/material";

import UploadFileIcon from "@mui/icons-material/UploadFile";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import DeleteIcon from "@mui/icons-material/Delete";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import BlockIcon from "@mui/icons-material/Block";
import GroupIcon from "@mui/icons-material/Group";
import AddIcon from "@mui/icons-material/Add";

const API_BASE = "http://localhost:3001";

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
  const [role, setRole] = useState("TEACHER");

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

  // TEACHER fields (existing)
  const [newEmail, setNewEmail] = useState("");
  const [newFirst, setNewFirst] = useState("");
  const [newLast, setNewLast] = useState("");

  // STUDENT + GUARDIAN fields (new)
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

  const selectedTenantObj = tenants.find((t) => t.tenant_id === selectedTenant);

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
    if (!selectedTenant || !role) return;

    async function loadUsers() {
      if (!auth.isAuthenticated || !auth.user) return;

      setLoadingUsers(true);
      setError("");

      try {
        const token = auth.user.id_token;

        const res = await fetch(
          `${API_BASE}/superadmin/users?tenant_id=${selectedTenant}&role=${role}&page=${page}&limit=${limit}&search=${search}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        const data = await res.json();

        if (!res.ok) throw new Error(data.error || "Failed loading users");

        setUsers(data.items);
        setTotalPages(data.totalPages);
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
  };

  // -------- CREATE USER ----------
  const handleCreateUser = async () => {
    if (!selectedTenant) return;
    if (!auth?.user) return;

    try {
      setSavingNewUser(true);
      setError("");
      setInfo("");

      const token = auth.user.id_token;

      // TEACHER flow: keep as-is
      if (role === "TEACHER") {
        if (!newEmail.trim()) {
          setError("Email is required");
          return;
        }

        const res = await fetch(`${API_BASE}/superadmin/users/create`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            tenant_id: selectedTenant,
            role,
            email: newEmail,
            first_name: newFirst,
            last_name: newLast,
          }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to create user");

        setInfo("User created successfully");
        setAddOpen(false);
        resetAddDialogState();
        setPage(1);
        setSearch("");
        return;
      }

      // STUDENT / GUARDIAN flow: must include both student + guardian
      if (!studentEmail.trim() || !guardianEmail.trim()) {
        setError("Student email and guardian email are required");
        return;
      }

      const payload = {
        tenant_id: selectedTenant,
        student: {
          email: studentEmail,
          first_name: studentFirst,
          last_name: studentLast,
          student_no: studentNo,
          year_level: studentYearLevel,
        },
        guardian: {
          email: guardianEmail,
          first_name: guardianFirst,
          last_name: guardianLast,
          phone: guardianPhone,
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
    if (!file || !selectedTenant || !role) return;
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
        prev.map((u) => (u.user_id === user.user_id ? data : u))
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

  // -------- LOGOUT ----------
  const handleLogout = () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl";
    const logoutUri = "http://localhost:3000/login";
    const cognitoDomain =
      "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

    localStorage.removeItem("app_user");

    window.location.href = `${cognitoDomain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(
      logoutUri
    )}`;
  };

  if (auth.isLoading || loadingTenants) {
    return (
      <Box sx={{ p: 4 }}>
        <Typography>Loading...</Typography>
      </Box>
    );
  }

  return (
    <>
      <AppBar position="static" color="primary">
        <Toolbar>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            SchoolConnect • Super Admin
          </Typography>

          <Button
            color="inherit"
            onClick={() => navigate("/superadmin/dashboard")}
          >
            Dashboard
          </Button>

          <Button color="inherit" onClick={handleLogout}>
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      <Box sx={{ p: 4 }}>
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          sx={{ mb: 3 }}
        >
          <Box>
            <Typography variant="h4" fontWeight="bold">
              Onboard & Manage Users
            </Typography>
            <Typography sx={{ opacity: 0.7 }}>
              Select a school and role, onboard users, or manage accounts.
            </Typography>
          </Box>
        </Stack>

        {error && (
          <Box sx={{ mb: 2 }}>
            <Alert severity="error">{error}</Alert>
          </Box>
        )}
        {info && (
          <Box sx={{ mb: 2 }}>
            <Alert severity="success">{info}</Alert>
          </Box>
        )}

        <Paper sx={{ p: 3, mb: 3 }} elevation={3}>
          <Stack
            direction={{ xs: "column", md: "row" }}
            spacing={2}
            alignItems="center"
          >
            <FormControl sx={{ minWidth: 220 }}>
              <InputLabel>School</InputLabel>
              <Select
                value={selectedTenant}
                label="School"
                onChange={(e) => {
                  setSelectedTenant(e.target.value);
                  setPage(1);
                }}
              >
                {tenants.map((t) => (
                  <MenuItem key={t.tenant_id} value={t.tenant_id}>
                    {t.name} ({t.code})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl sx={{ minWidth: 180 }}>
              <InputLabel>Role</InputLabel>
              <Select
                value={role}
                label="Role"
                onChange={(e) => {
                  setRole(e.target.value);
                  setPage(1);
                }}
              >
                <MenuItem value="TEACHER">Teachers</MenuItem>
                <MenuItem value="STUDENT">Students</MenuItem>
                <MenuItem value="GUARDIAN">Guardians</MenuItem>
              </Select>
            </FormControl>

            <TextField
              label="Search name or email"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              sx={{ minWidth: 250 }}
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

        <Stack direction={{ xs: "column", md: "row" }} spacing={3}>
          {/* LEFT: BULK UPLOAD */}
          <Paper sx={{ p: 3, flex: 1 }} elevation={3}>
            <Typography variant="h6" sx={{ mb: 1 }}>
              Bulk Onboard via Excel
            </Typography>
            <Typography sx={{ opacity: 0.7, mb: 2 }}>
              {role === "TEACHER"
                ? `Upload .xlsx list of teachers for ${
                    selectedTenantObj?.name || "the selected school"
                  }.`
                : `Upload .xlsx file with STUDENT + GUARDIAN details per row for ${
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
              >
                Choose File
                <input
                  type="file"
                  hidden
                  accept=".xlsx,.xls"
                  onChange={handleFileChange}
                />
              </Button>
              <Typography>{file ? file.name : "No file selected"}</Typography>
            </Stack>

            <Button
              variant="contained"
              startIcon={<CloudUploadIcon />}
              disabled={!file || uploading}
              onClick={handleUpload}
            >
              {uploading ? "Uploading..." : "Upload & Import"}
            </Button>

            {uploadSummary && (
              <Box sx={{ mt: 2 }}>
                <Typography variant="subtitle2">Import Summary</Typography>
                <Typography>Total rows: {uploadSummary.totalRows}</Typography>
                {uploadSummary.inserted !== undefined && (
                  <Typography>Inserted: {uploadSummary.inserted}</Typography>
                )}
                {uploadSummary.skippedExisting !== undefined && (
                  <Typography>
                    Existing: {uploadSummary.skippedExisting}
                  </Typography>
                )}
                {uploadSummary.skippedMissingEmail !== undefined && (
                  <Typography>
                    Missing email: {uploadSummary.skippedMissingEmail}
                  </Typography>
                )}
                {uploadSummary.studentGuardianPairsInserted !== undefined && (
                  <Typography>
                    Student/guardian pairs inserted:{" "}
                    {uploadSummary.studentGuardianPairsInserted}
                  </Typography>
                )}
                {uploadSummary.skippedMissingPair !== undefined && (
                  <Typography>
                    Rows skipped (missing student/guardian):{" "}
                    {uploadSummary.skippedMissingPair}
                  </Typography>
                )}
              </Box>
            )}
          </Paper>

          {/* RIGHT: USERS TABLE */}
          <Paper sx={{ p: 3, flex: 2 }} elevation={3}>
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              sx={{ mb: 2 }}
            >
              <Typography variant="h6">Users</Typography>
              <Button variant="outlined" onClick={() => setPage(1)}>
                Refresh
              </Button>
            </Stack>

            {loadingUsers ? (
              <Box sx={{ p: 3, display: "flex", justifyContent: "center" }}>
                <CircularProgress />
              </Box>
            ) : users.length === 0 ? (
              <Typography>No users found.</Typography>
            ) : (
              <>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Full Name</TableCell>
                      <TableCell>Email</TableCell>
                      <TableCell>Active</TableCell>
                      <TableCell>Created</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {users.map((user) => (
                      <TableRow key={user.user_id} hover>
                        <TableCell>{user.full_name}</TableCell>
                        <TableCell>{user.email}</TableCell>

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
                            onClick={() => toggleActive(user)}
                            sx={{ cursor: "pointer" }}
                          />
                        </TableCell>

                        <TableCell>
                          {user.created_at
                            ? new Date(user.created_at).toLocaleString()
                            : "-"}
                        </TableCell>

                        <TableCell align="right">
                          <IconButton
                            size="small"
                            onClick={() => toggleActive(user)}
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

                          <IconButton
                            size="small"
                            color="error"
                            onClick={() => openDeleteDialog(user)}
                          >
                            <DeleteIcon />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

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

      <Box sx={{ py: 3, textAlign: "center", opacity: 0.6 }}>
        © 2025 South Pacific Software Solutions Nigeria Limited.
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
          {role === "TEACHER"
            ? "Add New Teacher"
            : "Add Student & Guardian (linked)"}
        </DialogTitle>
        <DialogContent dividers>
          {role === "TEACHER" && (
            <>
              <TextField
                fullWidth
                label="Email"
                sx={{ mb: 2 }}
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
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

          {role !== "TEACHER" && (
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
                <TextField
                  fullWidth
                  label="Year Level"
                  value={studentYearLevel}
                  onChange={(e) => setStudentYearLevel(e.target.value)}
                />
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
