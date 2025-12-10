// src/pages/schooladmin/SchoolAdminDashboard.jsx
import React from "react";
import {
  AppBar,
  Toolbar,
  Box,
  Typography,
  Grid,
  Card,
  CardContent,
  Button,
  Avatar,
  Chip,
  Stack,
  CardActionArea,
  CircularProgress,
} from "@mui/material";

import SchoolIcon from "@mui/icons-material/School";
import GroupIcon from "@mui/icons-material/Group";
import AddIcon from "@mui/icons-material/Add";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import EventIcon from "@mui/icons-material/Event"; // 👈 NEW
import { useNavigate } from "react-router-dom";
import { useAuth } from "react-oidc-context";

export default function SchoolAdminDashboard() {
  const auth = useAuth();
  const navigate = useNavigate();

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "School Admin";
  const school = appUser?.school || appUser?.tenant_name || "My School";

  const [avatarUrl, setAvatarUrl] = React.useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const fileInputRef = React.useRef(null);

  const handleLogout = async () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl"; // same as your superadmin logout
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain =
      "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

    try {
      localStorage.removeItem("app_user");

      if (auth && typeof auth.removeUser === "function") {
        await auth.removeUser();
      } else {
        const prefix = "oidc.user:";
        try {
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
    if (fileInputRef.current && !uploadingAvatar) {
      fileInputRef.current.click();
    }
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

      if (!auth?.user?.id_token) {
        alert("You are not authenticated.");
        event.target.value = "";
        return;
      }

      setUploadingAvatar(true);

      const formData = new FormData();
      formData.append("avatar", file);

      const res = await fetch("http://localhost:3001/auth/me/avatar", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${auth.user.id_token}`,
        },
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

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
      }}
    >
      {/* TOP BAR */}
      <AppBar position="static" color="primary" elevation={3}>
        <Toolbar>
          {/* LEFT: BRAND */}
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
                School: {school}
              </Typography>
            </Box>
          </Stack>

          {/* RIGHT: USER INFO + AVATAR */}
          <Stack
            direction="row"
            spacing={2}
            alignItems="center"
            sx={{ mr: { xs: 0, md: 1 } }}
          >
            <Box sx={{ textAlign: "right" }}>
              <Typography variant="body2">Welcome, {fullName}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.8 }}>
                School Admin
              </Typography>
            </Box>
            <Chip
              size="small"
              icon={<WorkspacePremiumIcon fontSize="small" />}
              label="School Admin"
              sx={{
                bgcolor: "primary.light",
                color: "primary.contrastText",
              }}
            />

            {/* Hidden file input */}
            <input
              type="file"
              accept="image/*"
              ref={fileInputRef}
              onChange={handleAvatarSelected}
              style={{ display: "none" }}
            />

            {/* Avatar clickable for upload */}
            <Box sx={{ position: "relative" }}>
              <Avatar
                src={avatarUrl || undefined}
                sx={{
                  width: 40,
                  height: 40,
                  cursor: uploadingAvatar ? "default" : "pointer",
                  border: "2px solid rgba(255,255,255,0.85)",
                  boxShadow: 2,
                }}
                onClick={handleAvatarClick}
              >
                {!avatarUrl && fullName ? fullName.charAt(0) : null}
              </Avatar>
              {uploadingAvatar && (
                <Box
                  sx={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    bgcolor: "rgba(0,0,0,0.35)",
                    borderRadius: "50%",
                  }}
                >
                  <CircularProgress size={22} color="inherit" />
                </Box>
              )}
            </Box>
          </Stack>

          <Button color="inherit" onClick={handleLogout} sx={{ ml: 2 }}>
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      {/* MAIN CONTENT */}
      <Box
        sx={{
          p: { xs: 3, md: 4 },
          flexGrow: 1,
        }}
      >
        <Box
          sx={{
            mb: 4,
            display: "flex",
            flexDirection: { xs: "column", md: "row" },
            justifyContent: "space-between",
            alignItems: { xs: "flex-start", md: "center" },
            gap: 2,
          }}
        >
          <Box>
            <Typography
              variant="h4"
              fontWeight="bold"
              sx={{ mb: 0.5, lineHeight: 1.2 }}
            >
              School Admin Dashboard
            </Typography>
            <Typography variant="body2" sx={{ opacity: 0.75, maxWidth: 520 }}>
              Manage users and sections for your school. You only see and
              control data for <strong>{school}</strong>.
            </Typography>
          </Box>

          <Box
            sx={{
              px: 2.5,
              py: 1.5,
              borderRadius: 2,
              border: (theme) => `1px solid ${theme.palette.divider}`,
              backgroundColor: "background.paper",
              minWidth: { xs: "100%", md: 260 },
            }}
          >
            <Typography
              variant="caption"
              sx={{
                textTransform: "uppercase",
                letterSpacing: 0.8,
                opacity: 0.7,
              }}
            >
              Quick context
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              Signed in as <strong>{fullName}</strong> on{" "}
              <strong>{school}</strong>.
            </Typography>
            <Typography variant="caption" sx={{ opacity: 0.8 }}>
              Use the cards below to manage accounts and sections for this
              school.
            </Typography>
          </Box>
        </Box>

        <Grid container spacing={3}>
          {/* Manage Accounts */}
          <Grid item xs={12} md={6}>
            <Card
              elevation={3}
              sx={{
                borderRadius: 3,
                height: "100%",
                "&:hover": {
                  boxShadow: 6,
                  transform: "translateY(-2px)",
                  transition: "all 0.18s ease-out",
                },
              }}
              onClick={() => navigate("/schooladmin/users")}
            >
              <CardActionArea sx={{ height: "100%", p: 1.5 }}>
                <CardContent>
                  <Stack direction="row" spacing={2} alignItems="flex-start">
                    <Avatar
                      sx={{
                        bgcolor: (theme) =>
                          theme.palette.primary.light + "33",
                        color: "primary.main",
                      }}
                    >
                      <GroupIcon />
                    </Avatar>
                    <Box>
                      <Typography variant="h6" sx={{ mb: 0.5 }}>
                        Manage Accounts
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{ opacity: 0.75, mb: 1 }}
                      >
                        Add and update teachers, students, guardians, and other
                        users in your school.
                      </Typography>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        You can only see and edit users for this school&apos;s
                        tenant.
                      </Typography>
                    </Box>
                  </Stack>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>

          {/* Manage Sections */}
          <Grid item xs={12} md={6}>
            <Card
              elevation={3}
              sx={{
                borderRadius: 3,
                height: "100%",
                "&:hover": {
                  boxShadow: 6,
                  transform: "translateY(-2px)",
                  transition: "all 0.18s ease-out",
                },
              }}
              onClick={() => navigate("/schooladmin/sections")}
            >
              <CardActionArea sx={{ height: "100%", p: 1.5 }}>
                <CardContent>
                  <Stack direction="row" spacing={2} alignItems="flex-start">
                    <Avatar
                      sx={{
                        bgcolor: (theme) =>
                          theme.palette.primary.light + "33",
                        color: "primary.main",
                      }}
                    >
                      <AddIcon />
                    </Avatar>
                    <Box>
                      <Typography variant="h6" sx={{ mb: 0.5 }}>
                        Manage Sections
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{ opacity: 0.75, mb: 1 }}
                      >
                        Assign teachers to classes, set up sections, and keep
                        your timetable clean.
                      </Typography>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Section data is always scoped to this school&apos;s
                        tenant.
                      </Typography>
                    </Box>
                  </Stack>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>

          {/* Manage Calendar – NEW CARD */}
          <Grid item xs={12} md={6}>
            <Card
              elevation={3}
              sx={{
                borderRadius: 3,
                height: "100%",
                "&:hover": {
                  boxShadow: 6,
                  transform: "translateY(-2px)",
                  transition: "all 0.18s ease-out",
                },
              }}
              onClick={() => navigate("/schooladmin/calendar")}
            >
              <CardActionArea sx={{ height: "100%", p: 1.5 }}>
                <CardContent>
                  <Stack direction="row" spacing={2} alignItems="flex-start">
                    <Avatar
                      sx={{
                        bgcolor: (theme) =>
                          theme.palette.primary.light + "33",
                        color: "primary.main",
                      }}
                    >
                      <EventIcon />
                    </Avatar>
                    <Box>
                      <Typography variant="h6" sx={{ mb: 0.5 }}>
                        Manage Calendar
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{ opacity: 0.75, mb: 1 }}
                      >
                        Create school events and announcements and target all
                        families or specific year levels.
                      </Typography>
                      <Typography variant="caption" sx={{ opacity: 0.7 }}>
                        Events will later appear on teacher, student, and
                        guardian calendars.
                      </Typography>
                    </Box>
                  </Stack>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>
        </Grid>
      </Box>

      {/* FOOTER */}
      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          borderTop: (theme) => `1px solid ${theme.palette.divider}`,
          backgroundColor: "background.paper",
        }}
      >
        <Typography variant="caption" sx={{ opacity: 0.7 }}>
          © 2025 South Pacific Software Solutions Nigeria Limited. All rights
          reserved.
        </Typography>
      </Box>
    </Box>
  );
}
