// src/components/SchoolAdminTopBar.jsx
import React from "react";
import {
  AppBar,
  Toolbar,
  Box,
  Typography,
  Button,
  Avatar,
  Chip,
  Stack,
  CircularProgress,
  IconButton,
} from "@mui/material";

import MenuIcon from "@mui/icons-material/Menu";
import SchoolIcon from "@mui/icons-material/School";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";

/**
 * Reusable School Admin top bar (matches existing dashboard header exactly).
 *
 * NOTE: This component is intentionally "dumb" (render-only) so it won't
 * change behavior. Pass the same state/handlers you already use.
 */
export default function SchoolAdminTopBar({
  isMdUp,
  onOpenMobileNav,
  fullName,
  school,
  avatarUrl,
  uploadingAvatar,
  fileInputRef,
  onAvatarSelected,
  onAvatarClick,
  onLogout,
}) {
  return (
    <AppBar position="fixed" color="primary" elevation={3} sx={{ zIndex: (t) => t.zIndex.drawer + 1 }}>
      <Toolbar>
        {!isMdUp && (
          <IconButton
            color="inherit"
            edge="start"
            onClick={onOpenMobileNav}
            sx={{ mr: 1 }}
            aria-label="Open navigation"
          >
            <MenuIcon />
          </IconButton>
        )}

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

        <Stack
          direction="row"
          spacing={2}
          alignItems="center"
          sx={{ mr: { xs: 0, md: 1 } }}
        >
          <Box
            sx={{ textAlign: "right", display: { xs: "none", sm: "block" } }}
          >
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
              display: { xs: "none", sm: "inline-flex" },
            }}
          />

          <input
            type="file"
            accept="image/*"
            ref={fileInputRef}
            onChange={onAvatarSelected}
            style={{ display: "none" }}
          />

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
              onClick={onAvatarClick}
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

        <Button color="inherit" onClick={onLogout} sx={{ ml: 2 }}>
          Logout
        </Button>
      </Toolbar>
    </AppBar>
  );
}
