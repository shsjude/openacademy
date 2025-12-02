// src/pages/superadmin/SuperAdminDashboard.jsx
import React from "react";
import {
  Box,
  Typography,
  Grid,
  Card,
  CardContent,
  AppBar,
  Toolbar,
  Button,
} from "@mui/material";

import SchoolIcon from "@mui/icons-material/School";
import GroupIcon from "@mui/icons-material/Group";
import AddIcon from "@mui/icons-material/Add";
import { useNavigate } from "react-router-dom";

export default function SuperAdminDashboard() {
  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "Super Admin";
  const school = appUser?.school || "SuperAdminTenant";

  const navigate = useNavigate();

  const handleLogout = () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl";
    const logoutUri = "http://localhost:3000/login";
    const cognitoDomain =
      "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

    localStorage.removeItem("app_user");

    window.location.href =
      `${cognitoDomain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(
        logoutUri
      )}`;
  };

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
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            SchoolConnect • {school}
          </Typography>
          <Typography variant="body1" sx={{ mr: 3 }}>
            Welcome, {fullName}
          </Typography>
          <Button color="inherit" onClick={handleLogout}>
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      <Box sx={{ padding: 4, flexGrow: 1 }}>
        <Typography variant="h4" fontWeight="bold" sx={{ mb: 3 }}>
          Super Admin Dashboard
        </Typography>

        <Grid container spacing={3}>
          {/* Manage Schools */}
          <Grid item xs={12} md={4}>
            <Card
              elevation={3}
              sx={{ cursor: "pointer", padding: 2 }}
              onClick={() => navigate("/superadmin/schools")}
            >
              <CardContent>
                <SchoolIcon sx={{ fontSize: 55, color: "#1976d2" }} />
                <Typography variant="h6" sx={{ mt: 1 }}>
                  Manage Schools
                </Typography>
                <Typography sx={{ opacity: 0.6 }}>
                  Add, remove, or update tenant schools
                </Typography>
              </CardContent>
            </Card>
          </Grid>

          {/* Onboard Users */}
          <Grid item xs={12} md={4}>
            <Card
              elevation={3}
              sx={{ cursor: "pointer", padding: 2 }}
              onClick={() => navigate("/superadmin/users")}
            >
              <CardContent>
                <GroupIcon sx={{ fontSize: 55, color: "#1976d2" }} />
                <Typography variant="h6" sx={{ mt: 1 }}>
                  Onboard Users
                </Typography>
                <Typography sx={{ opacity: 0.6 }}>
                  Upload students, teachers, and guardians
                </Typography>
              </CardContent>
            </Card>
          </Grid>

          {/* Create Sections */}
          <Grid item xs={12} md={4}>
            <Card
              elevation={3}
              sx={{ cursor: "pointer", padding: 2 }}
              onClick={() => navigate("/superadmin/sections")}
            >
              <CardContent>
                <AddIcon sx={{ fontSize: 55, color: "#1976d2" }} />
                <Typography variant="h6" sx={{ mt: 1 }}>
                  Create Sections
                </Typography>
                <Typography sx={{ opacity: 0.6 }}>
                  Assign subjects, classes, and teachers
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      </Box>

      {/* FOOTER */}
      <Box sx={{ py: 3, textAlign: "center", opacity: 0.6 }}>
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </Box>
  );
}
