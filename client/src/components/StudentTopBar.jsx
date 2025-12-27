// C:\Users\otunb\openacademy\client\src\components\StudentTopBar.jsx
import React, { useMemo, useState, useEffect, useCallback } from "react";
import {
  AppBar,
  Toolbar,
  Typography,
  Box,
  IconButton,
  TextField,
  InputAdornment,
  Button,
  Avatar,
  Chip,
  Badge,
  Stack,
  CircularProgress,
  useMediaQuery,
  useTheme,
  Drawer,
  Divider,
} from "@mui/material";

import MenuIcon from "@mui/icons-material/Menu";
import SearchIcon from "@mui/icons-material/Search";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import NotificationsIcon from "@mui/icons-material/Notifications";
import LogoutIcon from "@mui/icons-material/Logout";
import SchoolIcon from "@mui/icons-material/School";
import CloseIcon from "@mui/icons-material/Close";

function StudentTopBar({
  brandName,
  school,
  fullName,
  roleLabel = "Student",
  upcomingCount = 0,

  avatarUrl,
  uploadingAvatar,
  fileInputRef,
  onAvatarClick,
  onAvatarSelected,

  onLogout,
  onCalendarClick,

  // existing behavior (keep compatible)
  onSearchChange,

  // optional controlled search
  searchValue,
  onSearchSubmit,

  sidebarMobileOpen, // (kept for compatibility)
  onToggleSidebar,
}) {
  const theme = useTheme();
  //const isSmUp = useMediaQuery(theme.breakpoints.up("sm"));
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));

  const [localSearch, setLocalSearch] = useState("");
  const isControlled = useMemo(() => typeof searchValue === "string", [searchValue]);
  const value = isControlled ? searchValue : localSearch;

  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  useEffect(() => {
    // kept for parity / future needs
  }, [isControlled]);

  const setSearchValue = useCallback(
    (v, evtForOnSearchChange) => {
      if (!isControlled) setLocalSearch(v);
      if (typeof onSearchChange === "function" && evtForOnSearchChange) {
        onSearchChange(evtForOnSearchChange);
      }
    },
    [isControlled, onSearchChange]
  );

  const submitSearch = useCallback(() => {
    const v = (value || "").trim();
    if (typeof onSearchSubmit === "function") onSearchSubmit(v);
  }, [onSearchSubmit, value]);

  const handleMobileSearchClose = useCallback(() => {
    setMobileSearchOpen(false);
  }, []);

  const handleMobileSearchOpen = useCallback(() => {
    setMobileSearchOpen(true);
    // focus happens via autoFocus on the field
  }, []);

  return (
    <>
      <AppBar
        position="fixed"
        elevation={3}
        color="primary"
        sx={{
          zIndex: (t) => t.zIndex.drawer + 1,
          background: "linear-gradient(90deg, rgba(30,64,175,0.98), rgba(37,99,235,0.98))",
        }}
      >
        <Toolbar
          sx={{
            display: "flex",
            gap: { xs: 1, sm: 2 },
            px: { xs: 1, sm: 2 },
            minHeight: { xs: 56, sm: 64 },
          }}
        >
          {/* Left: hamburger (mobile) */}
          {!isMdUp && (
            <IconButton
              color="inherit"
              edge="start"
              onClick={onToggleSidebar}
              sx={{ mr: 0.5 }}
              aria-label="Open menu"
            >
              <MenuIcon />
            </IconButton>
          )}

          {/* Brand block (shrink-safe) */}
          <Stack
            direction="row"
            alignItems="center"
            spacing={{ xs: 1, sm: 1.5 }}
            sx={{
              flexGrow: 1,
              minWidth: 0,
              overflow: "hidden",
            }}
          >
            <Avatar
              sx={{
                width: { xs: 34, sm: 36 },
                height: { xs: 34, sm: 36 },
                bgcolor: "common.white",
                color: "primary.main",
                boxShadow: 2,
                flex: "0 0 auto",
              }}
            >
              <SchoolIcon fontSize="small" />
            </Avatar>

            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="h6"
                noWrap
                sx={{
                  fontWeight: 700,
                  letterSpacing: 0.2,
                  lineHeight: 1.1,
                  fontSize: { xs: 15.5, sm: 18 },
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                title={brandName}
              >
                {brandName}
              </Typography>

              <Typography
                variant="caption"
                noWrap
                sx={{
                  opacity: 0.85,
                  display: "block",
                  fontSize: { xs: 11.5, sm: 12.25 },
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                title={`${school} • Student Portal`}
              >
                {school} • Student Portal
              </Typography>
            </Box>
          </Stack>

          {/* Search (desktop/tablet inline) */}
          <Box
            sx={{
              flexShrink: 0,
              mx: { xs: 0, md: 2 },
              display: { xs: "none", sm: "block" },
            }}
          >
            <TextField
              variant="outlined"
              placeholder="Search tasks..."
              size="small"
              value={value}
              onChange={(e) => {
                const v = e.target.value;
                setSearchValue(v, e);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitSearch();
              }}
              sx={{
                width: { sm: 220, md: 300 },
                background: "#ffffff",
                borderRadius: 999,
                "& .MuiOutlinedInput-root": {
                  height: 38,
                  borderRadius: 999,
                  transition: (t) =>
                    t.transitions.create("box-shadow", { duration: t.transitions.duration.shorter }),
                  "&:hover": {
                    boxShadow: "0 0 0 1px rgba(59,130,246,0.4)",
                  },
                  "&.Mui-focused": {
                    boxShadow: "0 0 0 2px rgba(59,130,246,0.6)",
                  },
                },
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              }}
            />
          </Box>

          {/* Mobile Search button */}
          <IconButton
            color="inherit"
            onClick={handleMobileSearchOpen}
            aria-label="Search"
            sx={{ display: { xs: "flex", sm: "none" } }}
          >
            <SearchIcon />
          </IconButton>

          {/* Calendar (hidden on xs like before) */}
          <IconButton
            color="inherit"
            sx={{ display: { xs: "none", sm: "flex" } }}
            onClick={onCalendarClick}
            aria-label="Open calendar"
          >
            <CalendarMonthIcon />
          </IconButton>

          {/* Notifications */}
          <IconButton color="inherit" aria-label="Notifications">
            <Badge color="error" variant="dot" overlap="circular" invisible={upcomingCount === 0}>
              <NotificationsIcon />
            </Badge>
          </IconButton>

          {/* Right side: user + avatar + logout */}
          <Stack
            direction="row"
            spacing={{ xs: 0.75, sm: 1.5 }}
            alignItems="center"
            sx={{ flexShrink: 0 }}
          >
            {/* Name + Role (hide on xs) */}
            <Box
              sx={{
                textAlign: "right",
                display: { xs: "none", sm: "block" },
                maxWidth: 180,
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap title={fullName}>
                {fullName}
              </Typography>
              <Typography variant="caption" sx={{ opacity: 0.9 }} noWrap>
                {roleLabel}
              </Typography>
            </Box>

            {/* Role chip (hide on xs) */}
            <Chip
              label={roleLabel}
              size="small"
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

            {/* Avatar */}
            <Box sx={{ position: "relative" }}>
              <Avatar
                src={avatarUrl || undefined}
                sx={{
                  width: { xs: 34, sm: 36 },
                  height: { xs: 34, sm: 36 },
                  border: "2px solid rgba(255,255,255,0.85)",
                  boxShadow: 2,
                  cursor: uploadingAvatar ? "default" : "pointer",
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
                  <CircularProgress size={20} color="inherit" />
                </Box>
              )}
            </Box>

            {/* Logout: icon-only on xs, full button on sm+ */}
            <Box sx={{ display: { xs: "none", sm: "block" } }}>
              <Button
                color="inherit"
                startIcon={<LogoutIcon />}
                onClick={onLogout}
                sx={{
                  textTransform: "none",
                  borderRadius: 999,
                  px: 2,
                  ml: { xs: 0.5, sm: 1.5 },
                  border: "1px solid rgba(255,255,255,0.6)",
                  fontSize: 13,
                  whiteSpace: "nowrap",
                }}
              >
                Logout
              </Button>
            </Box>

            <IconButton
              color="inherit"
              onClick={onLogout}
              aria-label="Logout"
              sx={{
                display: { xs: "flex", sm: "none" },
                border: "1px solid rgba(255,255,255,0.35)",
                borderRadius: 2,
              }}
            >
              <LogoutIcon fontSize="small" />
            </IconButton>
          </Stack>
        </Toolbar>
      </AppBar>

      {/* Mobile Search Drawer */}
      <Drawer
        anchor="top"
        open={mobileSearchOpen}
        onClose={handleMobileSearchClose}
        PaperProps={{
          sx: {
            pt: 1,
            pb: 1.25,
            px: 1.25,
            borderBottomLeftRadius: 18,
            borderBottomRightRadius: 18,
            background:
              "linear-gradient(180deg, rgba(30,64,175,0.98), rgba(37,99,235,0.98))",
            color: "#fff",
          },
        }}
      >
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
          <Typography sx={{ fontWeight: 900, letterSpacing: "-0.01em" }}>
            Search
          </Typography>
          <Box sx={{ flex: 1 }} />
          <IconButton onClick={handleMobileSearchClose} sx={{ color: "#fff" }} aria-label="Close search">
            <CloseIcon />
          </IconButton>
        </Stack>

        <TextField
          autoFocus
          fullWidth
          variant="outlined"
          placeholder="Search tasks..."
          size="small"
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            setSearchValue(v, e);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              submitSearch();
              handleMobileSearchClose();
            }
          }}
          sx={{
            background: "#fff",
            borderRadius: 999,
            "& .MuiOutlinedInput-root": {
              height: 42,
              borderRadius: 999,
              "& fieldset": { borderColor: "rgba(255,255,255,0.35)" },
              "&:hover fieldset": { borderColor: "rgba(255,255,255,0.65)" },
              "&.Mui-focused fieldset": { borderColor: "rgba(255,255,255,0.85)" },
            },
          }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" />
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end">
                <Button
                  variant="contained"
                  onClick={() => {
                    submitSearch();
                    handleMobileSearchClose();
                  }}
                  sx={{
                    textTransform: "none",
                    borderRadius: 999,
                    fontWeight: 900,
                    px: 1.6,
                    minWidth: 80,
                    boxShadow: "none",
                  }}
                >
                  Go
                </Button>
              </InputAdornment>
            ),
          }}
        />

        <Divider sx={{ mt: 1.25, opacity: 0.25, borderColor: "rgba(255,255,255,0.35)" }} />

        <Typography variant="caption" sx={{ opacity: 0.85, mt: 0.9, display: "block" }}>
          Tip: press Enter to search.
        </Typography>
      </Drawer>
    </>
  );
}

export default StudentTopBar;
