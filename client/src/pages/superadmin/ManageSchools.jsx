import { clearDemoSession } from "../../utils/demo";
// src/pages/superadmin/ManageSchools.jsx
import React, { useEffect, useState } from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate } from "react-router-dom";
import {
  AppBar,
  Toolbar,
  Box,
  Typography,
  Button,
  Paper,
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
  Stack,
  CircularProgress,
  Alert,
  Avatar,
  Chip,
  Divider,
  IconButton,
  Tooltip,
  TableContainer,
} from "@mui/material";

import SchoolIcon from "@mui/icons-material/School";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";

const API_BASE = process.env.REACT_APP_API_URL || "";

export default function ManageSchools() {
  const auth = useAuth();
  const navigate = useNavigate();

  const [schools, setSchools] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCode, setNewCode] = useState("");
  const [saving, setSaving] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  // ---------- Load schools ----------
  useEffect(() => {
    async function load() {
      if (!auth.isAuthenticated || !auth.user) return;

      setLoading(true);
      setError("");

      try {
        const token = auth.user.id_token;

        const res = await fetch(`${API_BASE}/superadmin/tenants`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || "Failed to load schools");
        }

        const data = await res.json();
        setSchools(data);
      } catch (err) {
        console.error("Load schools error:", err);
        setError(err.message || "Failed to load schools");
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [auth.isAuthenticated, auth.user]);

  // ---------- Add school ----------
  const handleOpenAdd = () => {
    setNewName("");
    setNewCode("");
    setAddOpen(true);
  };

  const handleCreateSchool = async () => {
    if (!newName.trim() || !newCode.trim()) return;

    try {
      setSaving(true);
      setError("");

      const token = auth.user.id_token;

      const res = await fetch(`${API_BASE}/superadmin/tenants`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: newName.trim(),
          code: newCode.trim().toUpperCase(),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to create school");
      }

      setSchools((prev) => [data, ...prev]);
      setAddOpen(false);
    } catch (err) {
      console.error("Create school error:", err);
      setError(err.message || "Failed to create school");
    } finally {
      setSaving(false);
    }
  };

  // ---------- Delete school ----------
  const openDeleteDialog = (school) => {
    setDeleteTarget(school);
    setConfirmText("");
    setDeleteOpen(true);
  };

  const handleDeleteSchool = async () => {
    if (!deleteTarget) return;
    if (confirmText.toLowerCase() !== "delete") return;

    try {
      setDeleting(true);
      setError("");

      const token = auth.user.id_token;

      const res = await fetch(
        `${API_BASE}/superadmin/tenants/${deleteTarget.tenant_id}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "Failed to delete school");
      }

      setSchools((prev) =>
        prev.filter((s) => s.tenant_id !== deleteTarget.tenant_id)
      );
      setDeleteOpen(false);
    } catch (err) {
      console.error("Delete school error:", err);
      setError(err.message || "Failed to delete school");
    } finally {
      setDeleting(false);
    }
  };

  // ---------- Logout (same behavior as before) ----------
   // 🔧 FIXED LOGOUT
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

  // ---------- Render ----------
  if (auth.isLoading) {
    return (
      <Box
        sx={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Stack spacing={2} alignItems="center">
          <CircularProgress />
          <Typography variant="body2" sx={{ opacity: 0.7 }}>
            Checking authentication...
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
                Super Admin • Manage Schools
              </Typography>
            </Box>
          </Stack>

          <Chip
            size="small"
            icon={<WorkspacePremiumIcon fontSize="small" />}
            label="Super Admin"
            sx={{
              mr: 2,
              bgcolor: "primary.light",
              color: "primary.contrastText",
            }}
          />

          <Tooltip title="Back to Super Admin Dashboard">
            <IconButton
              color="inherit"
              onClick={() => navigate("/superadmin/dashboard")}
              sx={{ mr: 1 }}
            >
              <ArrowBackIcon />
            </IconButton>
          </Tooltip>

          <Button color="inherit" onClick={handleLogout}>
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      {/* PAGE CONTENT */}
      <Box
        sx={{
          p: { xs: 3, md: 4 },
          backgroundColor: (theme) => theme.palette.grey[50],
          minHeight: "calc(100vh - 64px - 56px)", // header + footer heights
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
            alignItems={{ xs: "flex-start", md: "center" }}
            justifyContent="space-between"
            spacing={2}
          >
            <Box>
              <Typography variant="h5" fontWeight="bold" sx={{ mb: 0.5 }}>
                Manage Schools
              </Typography>
              <Typography variant="body2" sx={{ opacity: 0.75, maxWidth: 640 }}>
                View all tenant schools, add new schools, or safely remove an
                existing school and all of its data across the LMS.
              </Typography>
            </Box>

            <Stack direction="row" spacing={1.5}>
              <Button
                variant="outlined"
                startIcon={<ArrowBackIcon />}
                onClick={() => navigate("/superadmin/dashboard")}
              >
                Back to Dashboard
              </Button>
              <Button
                variant="contained"
                startIcon={<AddCircleOutlineIcon />}
                onClick={handleOpenAdd}
              >
                Add New School
              </Button>
            </Stack>
          </Stack>
        </Paper>

        {error && (
          <Box sx={{ mb: 2 }}>
            <Alert severity="error" variant="filled">
              {error}
            </Alert>
          </Box>
        )}

        <Paper elevation={2} sx={{ borderRadius: 3 }}>
          {loading ? (
            <Box
              sx={{
                p: 4,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Stack spacing={2} alignItems="center">
                <CircularProgress />
                <Typography variant="body2" sx={{ opacity: 0.7 }}>
                  Loading schools...
                </Typography>
              </Stack>
            </Box>
          ) : schools.length === 0 ? (
            <Box sx={{ p: 4, textAlign: "center" }}>
              <Typography variant="body1" sx={{ mb: 1 }}>
                No schools found yet.
              </Typography>
              <Typography variant="body2" sx={{ opacity: 0.7, mb: 2 }}>
                Start by adding your first tenant school. This will create a
                dedicated space for users, sections, classes, and records.
              </Typography>
              <Button
                variant="contained"
                startIcon={<AddCircleOutlineIcon />}
                onClick={handleOpenAdd}
              >
                Add First School
              </Button>
            </Box>
          ) : (
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 600 }}>School Name</TableCell>
                    <TableCell sx={{ fontWeight: 600 }}>Code</TableCell>
                    <TableCell sx={{ fontWeight: 600 }}>Created</TableCell>
                    <TableCell
                      align="right"
                      sx={{ fontWeight: 600, width: 140 }}
                    >
                      Actions
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {schools.map((school) => (
                    <TableRow
                      key={school.tenant_id}
                      hover
                      sx={{
                        cursor: "pointer",
                        "&:hover": {
                          backgroundColor: (theme) =>
                            theme.palette.action.hover,
                        },
                      }}
                      onClick={() =>
                        navigate(
                          `/superadmin/users?tenantId=${school.tenant_id}`
                        )
                      }
                    >
                      <TableCell>
                        <Stack direction="row" spacing={1.5} alignItems="center">
                          <Avatar
                            sx={{
                              width: 32,
                              height: 32,
                              bgcolor: (theme) =>
                                theme.palette.primary.light + "33",
                              color: "primary.main",
                              fontSize: 16,
                            }}
                          >
                            {school.name?.[0]?.toUpperCase() || "S"}
                          </Avatar>
                          <Box>
                            <Typography variant="body2" fontWeight={500}>
                              {school.name}
                            </Typography>
                            <Typography
                              variant="caption"
                              sx={{ opacity: 0.7 }}
                            >
                              Tenant ID: {school.tenant_id}
                            </Typography>
                          </Box>
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={school.code}
                          size="small"
                          sx={{ fontWeight: 600 }}
                        />
                      </TableCell>
                      <TableCell>
                        {school.created_at
                          ? new Date(school.created_at).toLocaleString()
                          : "-"}
                      </TableCell>
                      <TableCell
                        align="right"
                        onClick={(e) => {
                          // prevent row click when pressing delete
                          e.stopPropagation();
                        }}
                      >
                        <Tooltip title="Delete school and all related data">
                          <Button
                            variant="outlined"
                            color="error"
                            startIcon={<DeleteOutlineIcon />}
                            onClick={() => openDeleteDialog(school)}
                          >
                            Delete
                          </Button>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paper>

        {/* Add School Dialog */}
        <Dialog
          open={addOpen}
          onClose={() => setAddOpen(false)}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>Add New School</DialogTitle>
          <DialogContent dividers>
            <Typography variant="body2" sx={{ mb: 2, opacity: 0.75 }}>
              Create a new tenant school. Each school gets its own secure space
              for users, sections, classes, and records.
            </Typography>
            <Stack spacing={2} sx={{ mt: 1 }}>
              <TextField
                label="School Name"
                fullWidth
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <TextField
                label="School Code"
                fullWidth
                value={newCode}
                helperText="Short code like ISON, TASI, etc."
                onChange={(e) => setNewCode(e.target.value)}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAddOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateSchool}
              variant="contained"
              disabled={saving || !newName.trim() || !newCode.trim()}
            >
              {saving ? "Saving..." : "Create School"}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Delete School Dialog */}
        <Dialog
          open={deleteOpen}
          onClose={() => (deleting ? null : setDeleteOpen(false))}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <WarningAmberIcon color="warning" />
              <Typography variant="h6">Delete School</Typography>
            </Stack>
          </DialogTitle>
          <DialogContent dividers>
            <Typography sx={{ mb: 2 }}>
              You are about to permanently delete{" "}
              <strong>{deleteTarget?.name}</strong> ({deleteTarget?.code}).
            </Typography>
            <Typography sx={{ mb: 2 }}>
              This will remove <strong>all</strong> data for this school:
              students, guardians, users, sections, classes, subjects, units,
              tasks, grades, submissions, attendance, and files.
            </Typography>
            <Divider sx={{ my: 1.5 }} />
            <Typography sx={{ mb: 1 }}>
              Type <strong>delete</strong> to confirm:
            </Typography>
            <TextField
              fullWidth
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="delete"
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteOpen(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button
              variant="contained"
              color="error"
              onClick={handleDeleteSchool}
              disabled={deleting || confirmText.toLowerCase() !== "delete"}
            >
              {deleting ? "Deleting..." : "Delete School"}
            </Button>
          </DialogActions>
        </Dialog>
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
    </>
  );
}
