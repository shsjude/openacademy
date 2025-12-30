// C:\Users\otunb\openacademy\client\src\components\StudentSidebar.jsx
import React from "react";
import { useNavigate, useLocation } from "react-router-dom";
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
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import ClassIcon from "@mui/icons-material/Class";
import EventNoteIcon from "@mui/icons-material/EventNote";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

function StudentSidebar({
  activeView,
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

  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = React.useState(false);
  const [classesNavOpen, setClassesNavOpen] = React.useState(true);

  const drawerWidth = collapsed && isMdUp ? 80 : 260;

  const isOnStudentDashboard = React.useMemo(() => {
    const p = String(location?.pathname || "");
    // covers:
    // - /student/dashboard
    // - /student/dashboard/anything (if you ever add nested routes)
    return p === "/student/dashboard" || p.startsWith("/student/dashboard/");
  }, [location?.pathname]);

  const isOnStudentReports = React.useMemo(() => {
    const p = String(location?.pathname || "");
    // covers:
    // - /student/reports
    // - /student/reports/anything (if you ever add nested routes)
    return p === "/student/reports" || p.startsWith("/student/reports/");
  }, [location?.pathname]);

  const closeMobileIfNeeded = React.useCallback(() => {
    if (!isMdUp && typeof onCloseMobile === "function") onCloseMobile();
  }, [isMdUp, onCloseMobile]);

  const handleSelectNav = (view) => {
    // If you're not on dashboard, "Overview" should still go to dashboard route.
    // (Timetable in your student app appears to be a view inside dashboard, so we go there too.)
    if (!isOnStudentDashboard) {
      navigate("/student/dashboard", {
        state: { view, source: "sidebar-nav", from: location?.pathname || "" },
      });
      closeMobileIfNeeded();
      return;
    }

    if (typeof onViewChange === "function") onViewChange(view);
    closeMobileIfNeeded();
  };

  /**
   * ✅ IMPORTANT FIX:
   * When clicking a class from ANY page (task page, etc),
   * route to /student/dashboard AND pass openSectionId so StudentDashboard
   * auto-opens that class overview.
   */
  const handleSelectClassInternal = (sectionId) => {
    if (!sectionId) return;

    // If we are NOT currently on /student/dashboard, route there with state
    if (!isOnStudentDashboard) {
      navigate("/student/dashboard", {
        state: {
          openSectionId: sectionId,
          goToOverview: true,
          source: "sidebar-class",
          from: (location?.pathname || "") + (location?.search || ""),
        },
      });
      closeMobileIfNeeded();
      return;
    }

    // Already on dashboard: use the existing in-page behavior
    if (typeof onViewChange === "function") onViewChange("class");

    if (typeof onSelectClass === "function") {
      try {
        onSelectClass(sectionId, { goToOverview: true, source: "sidebar" });
      } catch (e) {
        // Backwards compatible: parent may accept only (sectionId)
        onSelectClass(sectionId);
      }
    }

    closeMobileIfNeeded();
  };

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
            Student Menu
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
          {/* Overview / Dashboard */}
          <Tooltip
            title={collapsed ? "Overview" : ""}
            placement="right"
            disableHoverListener={!collapsed}
          >
            <ListItemButton
              selected={activeView === "dashboard" && isOnStudentDashboard}
              onClick={() => handleSelectNav("dashboard")}
              sx={{ borderRadius: 2, mb: 0.5, px: collapsed ? 1.2 : 1.6 }}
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
              selected={activeView === "timetable" && isOnStudentDashboard}
              onClick={() => handleSelectNav("timetable")}
              sx={{ borderRadius: 2, mb: 0.5, px: collapsed ? 1.2 : 1.6 }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <EventNoteIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="My Timetable"
                  secondary="Weekly schedule"
                  primaryTypographyProps={{ fontSize: 14, fontWeight: 600 }}
                  secondaryTypographyProps={{ fontSize: 11 }}
                />
              )}
            </ListItemButton>
          </Tooltip>

          {/* Reports */}
          <Tooltip
            title={collapsed ? "Reports" : ""}
            placement="right"
            disableHoverListener={!collapsed}
          >
            <ListItemButton
              selected={isOnStudentReports}
              onClick={() => {
                navigate("/student/reports");
                closeMobileIfNeeded();
              }}
              sx={{ borderRadius: 2, mb: 0.5, px: collapsed ? 1.2 : 1.6 }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <DescriptionOutlinedIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Reports"
                  secondary="Term results PDFs"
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
              sx={{ borderRadius: 2, mb: 0.5, px: collapsed ? 1.2 : 1.6 }}
            >
              <ListItemIcon sx={{ minWidth: 32, mr: collapsed ? 0 : 1 }}>
                <ClassIcon fontSize="small" />
              </ListItemIcon>

              {!collapsed && (
                <>
                  <ListItemText
                    primary="My Classes"
                    secondary={
                      classes && classes.length > 0
                        ? `${classes.length} enrolled`
                        : "No classes yet"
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
                <Stack
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  sx={{ py: 1 }}
                >
                  <CircularProgress size={18} />
                  <Typography variant="caption">Loading classes…</Typography>
                </Stack>
              )}

              {!classesLoading && classesError && (
                <Typography
                  variant="caption"
                  color="error"
                  sx={{ display: "block", py: 1 }}
                >
                  {classesError}
                </Typography>
              )}

              {!classesLoading &&
                !classesError &&
                classes &&
                classes.length > 0 && (
                  <List dense disablePadding>
                    {classes.map((cls) => (
                      <ListItemButton
                        key={cls.section_id}
                        selected={
                          String(selectedClassId) === String(cls.section_id) ||
                          String(selectedSection) === String(cls.section_id)
                        }
                        onClick={() => handleSelectClassInternal(cls.section_id)}
                        sx={{ borderRadius: 2, mb: 0.25, pl: 4 }}
                      >
                        <ListItemText
                          primary={
                            cls.subject_name
                              ? `${cls.subject_name} (${cls.class_name})`
                              : cls.class_name || "Class"
                          }
                          secondary={
                            <>
                              {cls.year_level
                                ? `Year ${cls.year_level}`
                                : "Year level N/A"}
                              {cls.section_code ? ` • ${cls.section_code}` : ""}
                            </>
                          }
                          primaryTypographyProps={{
                            fontSize: 13,
                            fontWeight:
                              String(selectedClassId) ===
                                String(cls.section_id) ||
                              String(selectedSection) === String(cls.section_id)
                                ? 600
                                : 500,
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

              {!classesLoading &&
                !classesError &&
                (!classes || classes.length === 0) && (
                  <Typography
                    variant="caption"
                    sx={{
                      display: "block",
                      py: 1,
                      color: "text.secondary",
                    }}
                  >
                    No classes yet.
                  </Typography>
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

export default StudentSidebar;
