import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Box,
  Paper,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
  Divider,
  IconButton,
  Tooltip,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import SpaceDashboardIcon from "@mui/icons-material/SpaceDashboard";
import ScheduleIcon from "@mui/icons-material/Schedule";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import PersonIcon from "@mui/icons-material/Person";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

function GuardianSidebar({
  activeView = "overview", // "overview" | "timetable" | "myclass" | "messages"
  onViewChange,

  mobileOpen = false,
  onCloseMobile,

  schoolName = "Your School",

  // height of fixed top bar
  topOffset = 64,

  // optional: let parent adjust main content margin when collapsing
  onWidthChange,
}) {
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));

  const navigate = useNavigate();
  const location = useLocation();

  // Persist collapse on desktop so it feels like StudentSidebar
  const [collapsed, setCollapsed] = React.useState(() => {
    try {
      const v = localStorage.getItem("guardian_sidebar_collapsed");
      return v === "1";
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    try {
      localStorage.setItem("guardian_sidebar_collapsed", collapsed ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [collapsed]);

  const drawerWidth = collapsed && isMdUp ? 80 : 260;

  React.useEffect(() => {
    if (!isMdUp) return;
    if (typeof onWidthChange === "function") onWidthChange(drawerWidth);
  }, [drawerWidth, isMdUp, onWidthChange]);

  const isOnGuardianDashboard = React.useMemo(() => {
    const p = String(location?.pathname || "");
    // covers:
    // - /guardian/dashboard
    // - /guardian/dashboard/... (if you add nested routes later)
    return p === "/guardian/dashboard" || p.startsWith("/guardian/dashboard/");
  }, [location?.pathname]);

  const closeMobileIfNeeded = React.useCallback(() => {
    if (!isMdUp && typeof onCloseMobile === "function") onCloseMobile();
  }, [isMdUp, onCloseMobile]);

  const goDashboardView = (view) => {
    const v = String(view || "overview").toLowerCase();
    const qp = new URLSearchParams(location?.search || "");
    qp.set("view", v);
    const target = `/guardian/dashboard?${qp.toString()}`;

    if (!isOnGuardianDashboard) {
      navigate(target, { state: { view: v, source: "sidebar-nav", from: location?.pathname || "" } });
      closeMobileIfNeeded();
      return;
    }

    if (typeof onViewChange === "function") onViewChange(v);
    else navigate(target);

    closeMobileIfNeeded();
  };

  const itemSx = (isSelected) => ({
    borderRadius: 2,
    mb: 0.5,
    px: collapsed ? 1.2 : 1.6,
    py: 1,
    "& .MuiListItemIcon-root": { minWidth: 32, mr: collapsed ? 0 : 1 },
    ...(isSelected
      ? {
          bgcolor: "action.selected",
          "&:hover": { bgcolor: "action.selected" },
        }
      : {
          "&:hover": { bgcolor: "action.hover" },
        }),
  });

  const content = (
    <Paper
      elevation={0}
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        borderRadius: 0,
        border: "1px solid rgba(226,232,240,0.9)",
        bgcolor: "rgba(255,255,255,0.92)",
        backdropFilter: "blur(10px)",
        boxShadow: "0 12px 30px rgba(2,6,23,0.10)",
        borderTopRightRadius: 18,
        borderBottomRightRadius: 18,
        overflow: "hidden",
      }}
    >
      {/* Header + collapse toggle (desktop) */}
      <Box
        sx={{
          p: collapsed ? 1.25 : 2,
          pb: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: collapsed ? "center" : "space-between",
          gap: 1,
        }}
      >
        {!collapsed && (
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="overline"
              sx={{ letterSpacing: 1, fontSize: 11, color: "text.secondary" }}
              noWrap
              title={schoolName}
            >
              {schoolName}
            </Typography>
            <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>
              Guardian Menu
            </Typography>
          </Box>
        )}

        {isMdUp && (
          <Tooltip title={collapsed ? "Expand sidebar" : "Collapse sidebar"} placement="right">
            <IconButton
              size="small"
              onClick={() => setCollapsed((prev) => !prev)}
              sx={{
                width: 32,
                height: 32,
                borderRadius: 1.5,
                border: "1px solid",
                borderColor: "divider",
                bgcolor: collapsed ? "primary.main" : "background.paper",
                color: collapsed ? "primary.contrastText" : "text.secondary",
                boxShadow: collapsed ? 1 : 0,
                "&:hover": { bgcolor: collapsed ? "primary.dark" : "action.hover" },
              }}
            >
              {collapsed ? <ChevronRightIcon fontSize="small" /> : <ChevronLeftIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        )}
      </Box>

      <Box sx={{ flexGrow: 1, px: collapsed ? 0.5 : 1.5, pb: 1.5 }}>
        <List dense sx={{ mt: 0.25 }}>
          <Tooltip title={collapsed ? "Overview" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              selected={activeView === "overview" && isOnGuardianDashboard}
              onClick={() => goDashboardView("overview")}
              sx={itemSx(activeView === "overview" && isOnGuardianDashboard)}
            >
              <ListItemIcon>
                <SpaceDashboardIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Overview"
                  secondary="Calendar & summary"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 700 }}
                  secondaryTypographyProps={{ fontSize: 11 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          <Tooltip title={collapsed ? "Timetable" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              selected={activeView === "timetable" && isOnGuardianDashboard}
              onClick={() => goDashboardView("timetable")}
              sx={itemSx(activeView === "timetable" && isOnGuardianDashboard)}
            >
              <ListItemIcon>
                <ScheduleIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Timetable"
                  secondary="Weekly schedule"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 700 }}
                  secondaryTypographyProps={{ fontSize: 11 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          <Tooltip title={collapsed ? "My Class" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              selected={activeView === "myclass" && isOnGuardianDashboard}
              onClick={() => goDashboardView("myclass")}
              sx={itemSx(activeView === "myclass" && isOnGuardianDashboard)}
            >
              <ListItemIcon>
                <MenuBookIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="My Class"
                  secondary="Subjects & attendance"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 700 }}
                  secondaryTypographyProps={{ fontSize: 11 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          <Tooltip title={collapsed ? "Messages" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              selected={activeView === "messages" && isOnGuardianDashboard}
              onClick={() => goDashboardView("messages")}
              sx={itemSx(activeView === "messages" && isOnGuardianDashboard)}
            >
              <ListItemIcon>
                <MailOutlineIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Messages"
                  secondary="Inbox"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 700 }}
                  secondaryTypographyProps={{ fontSize: 11 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          <Divider sx={{ my: 1.5 }} />

          <Tooltip title={collapsed ? "Profile" : ""} placement="right" disableHoverListener={!collapsed}>
            <ListItemButton
              selected={String(location?.pathname || "").startsWith("/guardian/profile")}
              onClick={() => {
                navigate("/guardian/profile");
                closeMobileIfNeeded();
              }}
              sx={itemSx(String(location?.pathname || "").startsWith("/guardian/profile"))}
            >
              <ListItemIcon>
                <PersonIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Profile"
                  secondary="Account settings"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 700 }}
                  secondaryTypographyProps={{ fontSize: 11 }}
                />
              )}
            </ListItemButton>
          </Tooltip>
        </List>
      </Box>
    </Paper>
  );

  // ----- Desktop: fixed, inset, below topbar (not touching) -----
  if (isMdUp) {
    const inset = 12; // creates the visual gap from the page edge
    const gapFromTopbar = 12; // creates the visual gap from the topbar
    return (
      <Box
        component="aside"
        sx={{
          position: "fixed",
          left: `${inset}px`,
          top: `${topOffset + gapFromTopbar}px`,
          width: drawerWidth,
          height: `calc(100vh - ${topOffset + gapFromTopbar * 2}px)`,
          zIndex: (t) => t.zIndex.appBar - 1,
          transition: theme.transitions.create("width", { duration: theme.transitions.duration.shorter }),
        }}
      >
        {content}
      </Box>
    );
  }

  // ----- Mobile: overlay panel -----
  return (
    <Box
      sx={{
        position: "fixed",
        top: topOffset,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: (t) => t.zIndex.drawer,
        pointerEvents: mobileOpen ? "auto" : "none",
      }}
    >
      <Box
        onClick={onCloseMobile}
        sx={{
          position: "absolute",
          inset: 0,
          bgcolor: "rgba(15,23,42,0.45)",
          opacity: mobileOpen ? 1 : 0,
          transition: theme.transitions.create("opacity", { duration: theme.transitions.duration.shorter }),
        }}
      />
      <Box
        sx={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: 0,
          width: 260,
          transform: mobileOpen ? "translateX(0)" : "translateX(-100%)",
          transition: theme.transitions.create("transform", { duration: theme.transitions.duration.shorter }),
          boxShadow: 4,
        }}
      >
        {content}
      </Box>
    </Box>
  );
}

export default GuardianSidebar;
