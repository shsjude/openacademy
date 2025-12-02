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
} from "@mui/material";

const API_BASE = "http://localhost:3001";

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

  // ---------- Logout (same as UserManagement) ----------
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

  // ---------- Render ----------
  if (auth.isLoading) {
    return (
      <Box sx={{ p: 4 }}>
        <Typography>Checking authentication...</Typography>
      </Box>
    );
  }

  return (
    <>
      {/* HEADER (same pattern as UserManagement) */}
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

      {/* EXISTING PAGE CONTENT (unchanged) */}
      <Box sx={{ p: 4 }}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ mb: 3 }}
        >
          <Box>
            <Typography variant="h4" fontWeight="bold">
              Manage Schools
            </Typography>
            <Typography sx={{ opacity: 0.7 }}>
              View all tenant schools, add new schools, or safely remove an
              existing school and all of its data.
            </Typography>
          </Box>

          <Stack direction="row" spacing={2}>
            <Button
              variant="outlined"
              onClick={() => navigate("/superadmin/dashboard")}
            >
              Back to Menu
            </Button>
            <Button variant="contained" onClick={handleOpenAdd}>
              Add New School
            </Button>
          </Stack>
        </Stack>

        {error && (
          <Box sx={{ mb: 2 }}>
            <Alert severity="error">{error}</Alert>
          </Box>
        )}

        <Paper elevation={3}>
          {loading ? (
            <Box
              sx={{
                p: 4,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <CircularProgress />
            </Box>
          ) : schools.length === 0 ? (
            <Box sx={{ p: 4 }}>
              <Typography>
                No schools found yet. Add one to get started.
              </Typography>
            </Box>
          ) : (
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>School Name</TableCell>
                  <TableCell>Code</TableCell>
                  <TableCell>Created</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {schools.map((school) => (
                  <TableRow
                    key={school.tenant_id}
                    hover
                    sx={{ cursor: "pointer" }}
                    onClick={() =>
                      navigate(
                        `/superadmin/users?tenantId=${school.tenant_id}`
                      )
                    }
                  >
                    <TableCell>{school.name}</TableCell>
                    <TableCell>{school.code}</TableCell>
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
                      <Button
                        variant="outlined"
                        color="error"
                        onClick={() => openDeleteDialog(school)}
                      >
                        Delete
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
              {saving ? "Saving..." : "Create"}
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
          <DialogTitle>Delete School</DialogTitle>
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

      {/* FOOTER (same text as UserManagement) */}
      <Box sx={{ py: 3, textAlign: "center", opacity: 0.6 }}>
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </>
  );
}
