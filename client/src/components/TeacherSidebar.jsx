// src/components/TeacherSidebar.jsx
import React from "react";
import { useLocation } from "react-router-dom";
import {
  Box,
  Paper,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
  Divider,
  Stack,
  CircularProgress,
  IconButton,
  Tooltip,
  useMediaQuery,
  useTheme,
} from "@mui/material";

import SpaceDashboardIcon from "@mui/icons-material/SpaceDashboard";
import ClassIcon from "@mui/icons-material/Class";
import EventNoteIcon from "@mui/icons-material/EventNote";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

/**
 * ✅ Fix: Side nav "active" state now works on EVERY page (including profile pages),
 * even if the parent forgets to pass / update `activeView`.
 *
 * How:
 * - Derive view from URL path as a fallback
 * - Maintain internalActiveView if parent doesn't control it
 * - Keep behavior compatible with your existing props/callbacks (no breaking changes)
 */

function inferViewFromPathname(pathname) {
  const p = String(pathname || "").toLowerCase();

  // Teacher routes (adjusted broadly so it still works if your route names vary)
  if (p.includes("/teacher/timetable") || p.includes("/timetable")) return "timetable";
  if (p.includes("/teacher/attendance") || p.includes("/attendance")) return "attendance";

  // If you have calendar/tasks routes that map to the Overview tile
  if (p.includes("/teacher/calendar") || p.includes("/calendar")) return "calendar";
  if (p.includes("/teacher/tasks") || p.includes("/tasks")) return "tasks";

  // Student profile / profile-like pages should still keep Overview highlighted
  // (since they live under the teacher dashboard shell)
  if (p.includes("/teacher/student") || p.includes("studentprofile") || p.includes("/profile"))
    return "dashboard";

  // Default
  return "dashboard";
}

function TeacherSidebar({
  activeView, // can be undefined on some pages (e.g., profile) -> we now handle that gracefully
  onViewChange,
  selectedClassId,
  selectedSection,
  classes,
  classesLoading,
  classesError,
  onSelectClass,
  mobileOpen,
  onCloseMobile,
}) {
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const location = useLocation();

  const [collapsed, setCollapsed] = React.useState(false);
  const [classesNavOpen, setClassesNavOpen] = React.useState(true);

  // Internal fallback so selection stays active even if parent doesn't control activeView
  const [internalActiveView, setInternalActiveView] = React.useState(() => {
    const inferred = inferViewFromPathname(location?.pathname);
    return activeView || inferred || "dashboard";
  });

  // Keep internal state synced if parent starts controlling activeView
  React.useEffect(() => {
    if (activeView) setInternalActiveView(activeView);
  }, [activeView]);

  // If parent doesn't pass activeView, keep highlight in sync with URL changes
  React.useEffect(() => {
    if (!activeView) {
      const inferred = inferViewFromPathname(location?.pathname);
      setInternalActiveView(inferred || "dashboard");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location?.pathname]);

  const drawerWidth = collapsed && isMdUp ? 80 : 260;

  const handleSelectNav = (view) => {
    // Update internal state immediately so highlight "sticks" on pages like profile
    setInternalActiveView(view);

    if (onViewChange) onViewChange(view);
    if (!isMdUp && onCloseMobile) onCloseMobile();
  };

  const handleSelectClassInternal = (sectionId) => {
    if (onSelectClass) onSelectClass(sectionId);
    if (!isMdUp && onCloseMobile) onCloseMobile();
  };

  const isOverviewSelected =
    internalActiveView === "dashboard" ||
    internalActiveView === "calendar" ||
    internalActiveView === "tasks";

  const content = (
    <Paper
      elevation={0}
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        borderRadius: isMdUp ? 0 : 0,
        borderRight: isMdUp ? "1px solid" : "none",
        borderColor: "divider",
        bgcolor: "background.paper",
      }}
    >
      {/* Header + collapse toggle (desktop) */}
      <Box
        sx={{
          p: collapsed ? 1.5 : 2,
          pb: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: collapsed ? "center" : "space-between",
          gap: 1,
        }}
      >
        {!collapsed && (
          <Typography
            variant="overline"
            sx={{
              letterSpacing: 1,
              fontSize: 11,
              color: "text.secondary",
            }}
          >
            Teacher Menu
          </Typography>
        )}

        {isMdUp && (
          <Tooltip
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            placement="right"
          >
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

      <Box sx={{ flexGrow: 1, px: collapsed ? 0.5 : 1.5, pb: 1.5 }}>
        <List dense sx={{ mt: 0.5 }}>
          {/* Overview / Home */}
          <Tooltip
            title={collapsed ? "Overview" : ""}
            placement="right"
            disableHoverListener={!collapsed}
          >
            <ListItemButton
              selected={isOverviewSelected}
              onClick={() => handleSelectNav("dashboard")}
              sx={{
                borderRadius: 2,
                mb: 0.5,
                px: collapsed ? 1.2 : 1.6,
              }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <SpaceDashboardIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Overview"
                  secondary="Calendar & tasks"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 600 }}
                  secondaryTypographyProps={{ fontSize: 11 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          {/* Timetable */}
          <Tooltip
            title={collapsed ? "My Timetable" : ""}
            placement="right"
            disableHoverListener={!collapsed}
          >
            <ListItemButton
              selected={internalActiveView === "timetable"}
              onClick={() => handleSelectNav("timetable")}
              sx={{
                borderRadius: 2,
                mb: 0.5,
                px: collapsed ? 1.2 : 1.6,
              }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <EventNoteIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="My Timetable"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 600 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          {/* Attendance shortcut */}
          <Tooltip
            title={
              collapsed
                ? selectedSection
                  ? `Attendance • ${selectedSection.class_name}`
                  : "Attendance"
                : ""
            }
            placement="right"
            disableHoverListener={!collapsed}
          >
            <ListItemButton
              selected={internalActiveView === "attendance"}
              disabled={!selectedClassId}
              onClick={() => handleSelectNav("attendance")}
              sx={{
                borderRadius: 2,
                mb: 0.5,
                px: collapsed ? 1.2 : 1.6,
              }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <CheckCircleOutlineIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Attendance"
                  secondary={selectedSection ? selectedSection.class_name : "Select a class"}
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 600 }}
                  secondaryTypographyProps={{ fontSize: 11 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          <Divider sx={{ my: 1.5 }} />

          {/* My Classes header */}
          <Tooltip
            title={collapsed ? "My Classes" : ""}
            placement="right"
            disableHoverListener={!collapsed}
          >
            <ListItemButton
              onClick={() => setClassesNavOpen((prev) => !prev)}
              sx={{
                borderRadius: 2,
                mb: 0.5,
                px: collapsed ? 1.2 : 1.6,
              }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <ClassIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <>
                  <ListItemText
                    primary="My Classes"
                    secondary={
                      classes && classes.length > 0 ? `${classes.length} assigned` : "No classes yet"
                    }
                    primaryTypographyProps={{ fontSize: 14, fontWeight: 600 }}
                    secondaryTypographyProps={{ fontSize: 11 }}
                  />
                  {classesNavOpen ? (
                    <ExpandLessIcon fontSize="small" />
                  ) : (
                    <ExpandMoreIcon fontSize="small" />
                  )}
                </>
              )}
            </ListItemButton>
          </Tooltip>

          {/* My Classes list (only when not collapsed) */}
          {!collapsed && classesNavOpen && (
            <Box sx={{ pl: 1 }}>
              {classesLoading && (
                <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 1 }}>
                  <CircularProgress size={18} />
                  <Typography variant="caption">Loading classes…</Typography>
                </Stack>
              )}

              {!classesLoading && classesError && (
                <Typography variant="caption" color="error" sx={{ display: "block", py: 1 }}>
                  {classesError}
                </Typography>
              )}

              {!classesLoading && !classesError && classes && classes.length > 0 && (
                <List dense disablePadding>
                  {classes.map((cls) => (
                    <ListItemButton
                      key={cls.section_id}
                      selected={selectedClassId === cls.section_id}
                      onClick={() => handleSelectClassInternal(cls.section_id)}
                      sx={{
                        borderRadius: 2,
                        mb: 0.25,
                        pl: 4,
                      }}
                    >
                      <ListItemText
                        primary={
                          cls.subject_name ? `${cls.subject_name} (${cls.class_name})` : cls.class_name
                        }
                        secondary={
                          <>
                            {cls.year_level ? `Year ${cls.year_level}` : "Year level N/A"}
                            {cls.section_code ? ` • ${cls.section_code}` : ""}
                          </>
                        }
                        primaryTypographyProps={{
                          fontSize: 13,
                          fontWeight: selectedClassId === cls.section_id ? 600 : 500,
                        }}
                        secondaryTypographyProps={{
                          fontSize: 11,
                          color: "text.secondary",
                        }}
                      />
                    </ListItemButton>
                  ))}
                </List>
              )}
            </Box>
          )}
        </List>
      </Box>
    </Paper>
  );

  if (isMdUp) {
    // Desktop: fixed sidebar that participates in flex layout
    return (
      <Box
        component="aside"
        sx={{
          width: drawerWidth,
          flexShrink: 0,
          transition: theme.transitions.create("width", {
            duration: theme.transitions.duration.shorter,
          }),
          bgcolor: "transparent",
        }}
      >
        {content}
      </Box>
    );
  }

  // Mobile: overlay panel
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
      {/* dimmed backdrop */}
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
      {/* slide-in panel */}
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

export default TeacherSidebar;
