// src/components/SchoolAdminSidebar.jsx
import React from "react";
import {
  Box,
  Paper,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
  IconButton,
  Tooltip,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import SpaceDashboardIcon from "@mui/icons-material/SpaceDashboard";
import GroupIcon from "@mui/icons-material/Group";
import ClassIcon from "@mui/icons-material/Class";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import AssessmentIcon from "@mui/icons-material/Assessment";

import { useNavigate, useLocation } from "react-router-dom";

function SchoolAdminSidebar({
  activeView,
  onViewChange,
  selectedClassId, // (kept for compatibility with other pages)
  selectedSection, // (kept for compatibility with other pages)
  classes, // (kept for compatibility with other pages)
  classesLoading, // (kept for compatibility with other pages)
  classesError, // (kept for compatibility with other pages)
  onSelectClass, // (kept for compatibility with other pages)
  mobileOpen,
  onCloseMobile,
  bottomSlot,
}) {
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const [collapsed, setCollapsed] = React.useState(false);

  const navigate = useNavigate();
  const location = useLocation();

  const drawerWidth = collapsed && isMdUp ? 80 : 260;

  const ROUTES = React.useMemo(
    () => ({
      dashboard: "/schooladmin/dashboard",
      accounts: "/schooladmin/users?role=TEACHER", // ✅ REAL accounts link
      sections: "/schooladmin/sections",
          reports: "/schooladmin/reports",
}),
    []
  );

  const canonicalizePath = React.useCallback((pathname) => {
    if (!pathname) return pathname;
    return pathname.replace(/(\/dashboard)+/g, "/dashboard");
  }, []);

  React.useEffect(() => {
    const current = location.pathname || "";
    const fixed = canonicalizePath(current);
    if (fixed !== current) {
      navigate(fixed + (location.search || ""), { replace: true });
    }
  }, [location.pathname, location.search, canonicalizePath, navigate]);

  const handleSelectNav = (view) => {
    if (!isMdUp && onCloseMobile) onCloseMobile();
    if (onViewChange) onViewChange(view);

    const target =
  view === "dashboard"
    ? ROUTES.dashboard
    : view === "accounts"
    ? ROUTES.accounts
    : view === "reports"
    ? ROUTES.reports
    : ROUTES.sections;
;

    // ✅ Always absolute, never relative
    navigate(target, { replace: true });
  };

  const content = (
    <Paper
      elevation={0}
      sx={{
        height: "auto",
          maxHeight: "100%",
        display: "flex",
        flexDirection: "column",
        borderRadius: 0,
        borderRight: isMdUp ? "1px solid" : "none",
        borderColor: "divider",
        bgcolor: "background.paper",
        overflow: "hidden", // keeps internal scrolling clean
      }}
    >
      <Box
        sx={{
          p: collapsed ? 1.5 : 2,
          pb: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: collapsed ? "center" : "space-between",
          gap: 1,
          flexShrink: 0,
        }}
      >
        {!collapsed && (
          <Typography
            variant="overline"
            sx={{ letterSpacing: 1, fontSize: 11, color: "text.secondary" }}
          >
            School Admin Menu
          </Typography>
        )}

        {isMdUp && (
          <Tooltip
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            placement="right"
          >
            <IconButton
              size="small"
              onClick={() => setCollapsed((p) => !p)}
              sx={{
                width: 32,
                height: 32,
                borderRadius: 1.5,
                border: "1px solid",
                borderColor: "divider",
                bgcolor: collapsed ? "primary.main" : "background.paper",
                color: collapsed ? "primary.contrastText" : "text.secondary",
                boxShadow: collapsed ? 1 : 0,
                "&:hover": {
                  bgcolor: collapsed ? "primary.dark" : "action.hover",
                },
              }}
            >
              {collapsed ? (
                <ChevronRightIcon fontSize="small" />
              ) : (
                <ChevronLeftIcon fontSize="small" />
              )}
            </IconButton>
          </Tooltip>
        )}
      </Box>

      {/* Scrollable nav area (so sidebar stays usable even if viewport is short) */}
      <Box
        sx={{
          flexGrow: 1,
          px: collapsed ? 0.5 : 1.5,
          pb: 1.5,
          overflowY: "auto",
        }}
      >
        <List dense sx={{ mt: 0.5 }}>
          <Tooltip
            title={collapsed ? "Dashboard" : ""}
            placement="right"
            disableHoverListener={!collapsed}
          >
            <ListItemButton
              selected={activeView === "dashboard"}
              onClick={() => handleSelectNav("dashboard")}
              sx={{ borderRadius: 2, mb: 0.5, px: collapsed ? 1.2 : 1.6 }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <SpaceDashboardIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Dashboard"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 600 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          <Tooltip
            title={collapsed ? "Accounts" : ""}
            placement="right"
            disableHoverListener={!collapsed}
          >
            <ListItemButton
              selected={activeView === "accounts"}
              onClick={() => handleSelectNav("accounts")}
              sx={{ borderRadius: 2, mb: 0.5, px: collapsed ? 1.2 : 1.6 }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <GroupIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Accounts"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 600 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          <Tooltip
            title={collapsed ? "Sections" : ""}
            placement="right"
            disableHoverListener={!collapsed}
          >
            <ListItemButton
              selected={activeView === "classes"}
              onClick={() => handleSelectNav("classes")}
              sx={{ borderRadius: 2, mb: 0.5, px: collapsed ? 1.2 : 1.6 }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <ClassIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Sections"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 600 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

<Tooltip
  title={collapsed ? "Reports" : ""}
  placement="right"
  disableHoverListener={!collapsed}
>
  <ListItemButton
    selected={activeView === "reports"}
    onClick={() => handleSelectNav("reports")}
    sx={{ borderRadius: 2, mb: 0.5, px: collapsed ? 1.2 : 1.6 }}
  >
    <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
      <AssessmentIcon fontSize="small" />
    </ListItemIcon>
    {!collapsed && (
      <ListItemText
        primary="Reports"
        primaryTypographyProps={{ fontSize: 14, fontWeight: 600 }}
      />
    )}
  </ListItemButton>
</Tooltip>

        </List>
      </Box>

      {/* Optional bottom slot (TaskCreate page uses this to place "Other Sections" inside the sidebar) */}
      {bottomSlot ? (
        <Box
          sx={{
            borderTop: "1px solid",
            borderColor: "divider",
            flexShrink: 0,
          }}
        >
          {bottomSlot}
        </Box>
      ) : null}
    </Paper>
  );

  // ✅ DESKTOP:
  // Keep sidebar floating (fixed under AppBar) AND reserve space in the layout
  // so page content never renders underneath it.
  if (isMdUp) {
    return (
      <Box
        component="aside"
        sx={{
          width: drawerWidth, // ✅ reserves space in the layout
          flexShrink: 0,
          bgcolor: "transparent",
          transition: theme.transitions.create("width", {
            duration: theme.transitions.duration.shorter,
          }),
          // ✅ keep the whole left column "floating" under the header while scrolling
          position: "sticky",
          top: 64,
          alignSelf: "flex-start",
          // ✅ IMPORTANT: do NOT take the full viewport height so "Other Sections" below can show.
          // Sidebar itself can still scroll internally if it grows too tall.
          maxHeight: "calc(100vh - 64px)",
          zIndex: (t) => Math.max(t.zIndex.appBar - 1, 10),
        }}
      >
        {content}
      </Box>
    );
  }

  // ✅ MOBILE: overlay drawer
  return (
    <Box
      sx={{
        position: "fixed",
        top: 64,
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
          transition: theme.transitions.create("opacity", {
            duration: theme.transitions.duration.shorter,
          }),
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
          transition: theme.transitions.create("transform", {
            duration: theme.transitions.duration.shorter,
          }),
          boxShadow: 4,
        }}
      >
        {content}
      </Box>
    </Box>
  );
}

export default SchoolAdminSidebar;
