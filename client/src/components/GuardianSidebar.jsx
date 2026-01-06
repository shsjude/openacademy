// client/src/components/GuardianSidebar.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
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
  Popover,
  TextField,
  InputAdornment,
  Badge,
} from "@mui/material";

import SpaceDashboardIcon from "@mui/icons-material/SpaceDashboard";
import ScheduleIcon from "@mui/icons-material/Schedule";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import MailIcon from "@mui/icons-material/Mail";
import PersonIcon from "@mui/icons-material/Person";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import SearchIcon from "@mui/icons-material/Search";
import Fade from "@mui/material/Fade";

const SIDEBAR_EXPANDED_W = 280;
const SIDEBAR_COLLAPSED_W = 86;

function safeTrim(v) {
  return (v || "").toString().trim();
}

function getSectionLabel(c) {
  const subject = safeTrim(c?.subject_name || c?.subject || "");
  const code = safeTrim(c?.code || c?.section_code || "");
  const teacher = safeTrim(c?.teacher_name || c?.teacher || "");
  const name = safeTrim(c?.name || c?.class_name || "");
  return (
    subject ||
    name ||
    code ||
    (teacher ? `Class • ${teacher}` : "Class") ||
    "Class"
  );
}

export default function GuardianSidebar({
  activeView = "overview", // "overview" | "timetable" | "myclass" | "messages"
  onViewChange,

  // ✅ Classes submenu (optional)
  classes = [],
  selectedSectionId = "",
  onSelectSection,

  mobileOpen = false,
  onCloseMobile,

  schoolName = "Your School",

  // height of fixed top bar
  topOffset = 64,

  // Desktop positioning + spacing
  desktopInset = 12,
  desktopGap = 12,

  // Collapse behavior
  collapsedByDefault = true,

  // optional: let parent adjust main content margin when collapsing
  onWidthChange,

  // optional: show unread count on Messages
  unreadMessages = 0,
}) {
  const theme = useTheme();
  const isMdUp = useMediaQuery(theme.breakpoints.up("md"));
  const navigate = useNavigate();
  const location = useLocation();

  const extractStudentIdFromPath = (pathname) => {
    // supports: /guardian/students/:id and /guardian/students/:id/profile
    const m = (pathname || "").match(/\/guardian\/students\/([^/?#]+)/i);
    return m ? decodeURIComponent(m[1]) : "";
  };

  // ✅ If parent didn't pass selectedSectionId (or we're on a deep route like Task Read),
  // try to infer the current section/class from query params.
  const effectiveSectionId = useMemo(() => {
    try {
      const qs = new URLSearchParams(location.search || "");
      return (
        safeTrim(selectedSectionId) ||
        safeTrim(qs.get("section_id")) ||
        safeTrim(qs.get("sectionId")) ||
        safeTrim(qs.get("class_section_id")) ||
        safeTrim(qs.get("classSectionId")) ||
        safeTrim(qs.get("section")) ||
        ""
      );
    } catch {
      return safeTrim(selectedSectionId) || "";
    }
  }, [selectedSectionId, location.search]);

  const selectedClass = useMemo(() => {
    if (!effectiveSectionId) return null;
    return (
      (classes || []).find(
        (c) => safeTrim(c?.section_id) === safeTrim(effectiveSectionId)
      ) || null
    );
  }, [classes, effectiveSectionId]);

  const selectedClassLabel = useMemo(() => {
    if (!selectedClass) return "";
    // Prefer a clean subject/name label, then fallback to getSectionLabel
    return (
      safeTrim(selectedClass?.subject_name) ||
      safeTrim(selectedClass?.name) ||
      getSectionLabel(selectedClass)
    );
  }, [selectedClass]);

  const [collapsed, setCollapsed] = useState(() => {
    try {
      const v = localStorage.getItem("guardianSidebarCollapsed");
      if (v === null) return !!collapsedByDefault;
      return v === "1";
    } catch {
      return !!collapsedByDefault;
    }
  });

  // Keep parent informed if needed
  useEffect(() => {
    try {
      localStorage.setItem("guardianSidebarCollapsed", collapsed ? "1" : "0");
    } catch {}
    if (typeof onWidthChange === "function") {
      onWidthChange(collapsed ? SIDEBAR_COLLAPSED_W : SIDEBAR_EXPANDED_W);
    }
  }, [collapsed, onWidthChange]);

  // ---------- Classes popover (click-to-open; no hover/proximity) ----------
  const classesAnchorRef = useRef(null);
  const [classesOpen, setClassesOpen] = useState(false);
  const [classSearch, setClassSearch] = useState("");

  const filteredClasses = useMemo(() => {
    const q = safeTrim(classSearch).toLowerCase();
    if (!q) return classes || [];
    return (classes || []).filter((c) => {
      const hay = `${getSectionLabel(c)} ${safeTrim(
        c?.section_id
      )} ${safeTrim(c?.teacher_name)}`.toLowerCase();
      return hay.includes(q);
    });
  }, [classes, classSearch]);

  const closeClassesPopover = () => {
    setClassesOpen(false);
    setClassSearch("");
  };
  const toggleClassesPopover = () => {
    setClassesOpen((v) => {
      const next = !v;
      if (!next) setClassSearch("");
      return next;
    });
  };

  // Close popover if route changes (keeps sidebar state sane across pages)
  useEffect(() => {
    setClassesOpen(false);
    setClassSearch("");
  }, [location.pathname, location.search]);

  const sidebarWidth = collapsed ? SIDEBAR_COLLAPSED_W : SIDEBAR_EXPANDED_W;

  // ✅ FIX: define getCommonQueryParams (was missing → ESLint no-undef)
  const getCommonQueryParams = () => {
    const qp = new URLSearchParams(location.search || "");

    // Ensure student_id is preserved even when navigating from deep routes
    const qsStudentId = safeTrim(qp.get("student_id"));
    const pathStudentId = safeTrim(extractStudentIdFromPath(location.pathname));
    const sid = qsStudentId || pathStudentId;

    if (sid) qp.set("student_id", sid);

    // Preserve section_id (prefer explicit query param; fallback to inferred)
    const sec =
      safeTrim(qp.get("section_id")) ||
      safeTrim(qp.get("sectionId")) ||
      safeTrim(qp.get("class_section_id")) ||
      safeTrim(qp.get("classSectionId")) ||
      safeTrim(effectiveSectionId) ||
      safeTrim(selectedSectionId);

    if (sec) {
      qp.set("section_id", sec);
      // normalize: if old aliases exist, keep them from conflicting
      qp.delete("sectionId");
      qp.delete("class_section_id");
      qp.delete("classSectionId");
    }

    return qp;
  };

  const go = (view) => {
    // If parent manages view, let it handle state updates.
    // ✅ IMPORTANT: In this app, "Messages" is rendered inside the dashboard view
    // (and other pages route back to /guardian/dashboard with view=messages).
    // Navigating to a standalone /guardian/messages route can hit an auth-guard / 404
    // and look like a "logout". So we never force /guardian/messages from the sidebar.
    if (typeof onViewChange === "function") {
      onViewChange(view);
      return;
    }

    const qp = getCommonQueryParams();

    // ✅ Profile route is standalone when we know student_id
    if (view === "profile") {
      const sid = safeTrim(qp.get("student_id"));
      qp.delete("view");
      if (sid) {
        navigate(
          `/guardian/students/${encodeURIComponent(sid)}/profile${
            qp.toString() ? `?${qp.toString()}` : ""
          }`
        );
        return;
      }
      // fallback to dashboard-driven profile view
      qp.set("view", "profile");
      navigate(`/guardian/dashboard?${qp.toString()}`);
      return;
    }

    // Dashboard-driven views (overview/timetable/myclass/messages)
    qp.set("view", view);

    if (view === "myclass") {
      const sec =
        safeTrim(qp.get("section_id")) ||
        safeTrim(selectedSectionId) ||
        safeTrim(effectiveSectionId);
      if (sec) qp.set("section_id", sec);
    }

    navigate(`/guardian/dashboard?${qp.toString()}`);
  };

  const handleClassesClick = () => {
    // Always switch to class workspace view first
    go("myclass");
    toggleClassesPopover();
  };

  const handleSelectClass = (sectionId) => {
    if (typeof onSelectSection === "function") onSelectSection(sectionId);
    go("myclass");
    closeClassesPopover();
  };

  const handleProfileClick = () => {
    const params = new URLSearchParams(location.search);
    const qsStudentId = params.get("student_id") || "";
    const pathStudentId = extractStudentIdFromPath(location.pathname);
    const sid = qsStudentId || pathStudentId;

    // If we are already on this student's profile page, do nothing.
    if (sid) {
      const onProfileRoute =
        location.pathname.startsWith(`/guardian/students/${sid}`) &&
        location.pathname.includes("/profile");
      if (onProfileRoute) return;

      // Always route to the SPA profile route (prevents full reload / auth reset)
      const qp = new URLSearchParams(location.search);
      qp.set("student_id", sid);
      navigate(`/guardian/students/${sid}/profile?${qp.toString()}`);
      return;
    }

    // Otherwise route to dashboard profile view; parent can redirect.
    go("profile");
  };

  const SidebarContent = (
    <Paper
      elevation={0}
      sx={{
        width: sidebarWidth,
        height: `calc(100vh - ${topOffset + desktopInset}px)`,
        position: isMdUp ? "fixed" : "relative",
        top: isMdUp ? topOffset + desktopInset : 0,
        left: isMdUp ? desktopInset : 0,
        borderRadius: 4,
        border: "1px solid rgba(15, 23, 42, 0.10)",
        background: "rgba(255,255,255,0.88)",
        backdropFilter: "blur(10px)",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        boxShadow: "0 12px 30px rgba(15, 23, 42, 0.08)",
      }}
    >
      {/* Header */}
      <Box
        sx={{
          px: collapsed ? 1.5 : 2,
          py: 1.5,
          display: "flex",
          alignItems: "center",
          gap: 1,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            sx={{
              fontWeight: 800,
              fontSize: 13,
              letterSpacing: 0.2,
              color: "rgba(15,23,42,0.85)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              opacity: collapsed ? 0 : 1,
              transition: "opacity 160ms ease",
            }}
          >
            Navigation
          </Typography>
          <Typography
            sx={{
              fontSize: 12,
              color: "rgba(100, 116, 139, 0.9)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              opacity: collapsed ? 0 : 1,
              transition: "opacity 160ms ease",
            }}
          >
            {schoolName}
          </Typography>
        </Box>

        <Tooltip title={collapsed ? "Expand" : "Collapse"}>
          <IconButton
            size="small"
            onClick={() => setCollapsed((v) => !v)}
            sx={{
              border: "1px solid rgba(15,23,42,0.08)",
              borderRadius: 2,
              background: "rgba(255,255,255,0.75)",
            }}
          >
            {collapsed ? <ChevronRightIcon /> : <ChevronLeftIcon />}
          </IconButton>
        </Tooltip>
      </Box>

      <Divider />

      {/* Menu list (scrollable) */}
      <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <Box sx={{ flex: 1, minHeight: 0, overflow: "auto", py: 0.5 }}>
          <List disablePadding sx={{ px: 0.5 }}>
            <ListItemButton
              selected={activeView === "overview"}
              onClick={() => go("overview")}
              sx={{
                borderRadius: 3,
                mb: 0.5,
                px: 1.25,
                py: 1,
              }}
            >
              <ListItemIcon sx={{ minWidth: 40 }}>
                <SpaceDashboardIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && <ListItemText primary="Overview" />}
            </ListItemButton>

            <ListItemButton
              selected={activeView === "timetable"}
              onClick={() => go("timetable")}
              sx={{
                borderRadius: 3,
                mb: 0.5,
                px: 1.25,
                py: 1,
              }}
            >
              <ListItemIcon sx={{ minWidth: 40 }}>
                <ScheduleIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && <ListItemText primary="Timetable" />}
            </ListItemButton>

            <ListItemButton
              ref={classesAnchorRef}
              selected={activeView === "myclass"}
              onClick={handleClassesClick}
              sx={{
                borderRadius: 3,
                mb: 0.5,
                px: 1.25,
                py: 1,
              }}
            >
              <ListItemIcon sx={{ minWidth: 40 }}>
                <MenuBookIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Classes"
                  secondary={
                    selectedClassLabel
                      ? selectedClassLabel
                      : effectiveSectionId
                      ? "Class"
                      : classes?.length
                      ? `${classes.length} available`
                      : "None yet"
                  }
                  secondaryTypographyProps={{
                    sx: {
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      color: "rgba(100,116,139,0.9)",
                    },
                  }}
                />
              )}
            </ListItemButton>

            <ListItemButton
              selected={activeView === "messages"}
              onClick={() => go("messages")}
              sx={{
                borderRadius: 3,
                mb: 0.5,
                px: 1.25,
                py: 1,
              }}
            >
              <ListItemIcon sx={{ minWidth: 40 }}>
                <Badge
                  color="primary"
                  badgeContent={unreadMessages || 0}
                  overlap="circular"
                  max={99}
                  sx={{ "& .MuiBadge-badge": { fontSize: 11, height: 18, minWidth: 18 } }}
                >
                  <MailIcon fontSize="small" />
                </Badge>
              </ListItemIcon>
              {!collapsed && <ListItemText primary="Messages" />}
            </ListItemButton>
          </List>
        </Box>

        <Divider />

        {/* Bottom actions pinned (never hidden by class list) */}
        <Box sx={{ p: 0.75 }}>
          <List disablePadding>
            <ListItemButton
              onClick={handleProfileClick}
              sx={{
                borderRadius: 3,
                px: 1.25,
                py: 1,
              }}
            >
              <ListItemIcon sx={{ minWidth: 40 }}>
                <PersonIcon fontSize="small" />
              </ListItemIcon>
              {!collapsed && (
                <ListItemText
                  primary="Profile"
                  secondary="Selected child"
                  secondaryTypographyProps={{
                    sx: { color: "rgba(100,116,139,0.9)" },
                  }}
                />
              )}
            </ListItemButton>
          </List>

          {!collapsed && (
            <Typography
              sx={{
                mt: 1,
                px: 1.25,
                fontSize: 12,
                color: "rgba(100,116,139,0.85)",
              }}
            >
              Tip: Use <b>Classes</b> to switch. Profile is always available.
            </Typography>
          )}
        </Box>
      </Box>

      {/* Classes Popover (does NOT push the menu down) */}
      <Popover
        open={classesOpen}
        anchorEl={classesAnchorRef.current}
        onClose={closeClassesPopover}
        TransitionComponent={Fade}
        transitionDuration={160}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        PaperProps={{
          sx: {
            width: 360,
            opacity: classesOpen ? 1 : 0,
            transform: classesOpen
              ? "translateX(6px) scale(1)"
              : "translateX(0px) scale(0.98)",
            transition: "transform 160ms ease, opacity 160ms ease",
            maxWidth: "92vw",
            borderRadius: 4,
            overflow: "hidden",
            border: "1px solid rgba(15, 23, 42, 0.10)",
            boxShadow: "0 20px 60px rgba(15, 23, 42, 0.18)",
          },
        }}
      >
        <Box sx={{ p: 2, borderBottom: "1px solid rgba(15,23,42,0.08)" }}>
          <Typography sx={{ fontWeight: 800, mb: 0.25 }}>Your classes</Typography>
          <Typography sx={{ fontSize: 12, color: "rgba(100,116,139,0.9)" }}>
            Select a class to open the workspace.
          </Typography>

          <TextField
            fullWidth
            size="small"
            value={classSearch}
            onChange={(e) => setClassSearch(e.target.value)}
            placeholder="Search classes…"
            sx={{ mt: 1.25 }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
        </Box>

        <Box sx={{ maxHeight: 420, overflow: "auto" }}>
          {filteredClasses.length === 0 ? (
            <Box sx={{ p: 2 }}>
              <Typography sx={{ fontWeight: 700 }}>No matches</Typography>
              <Typography sx={{ fontSize: 12, color: "rgba(100,116,139,0.9)" }}>
                Try another search term.
              </Typography>
            </Box>
          ) : (
            <List disablePadding>
              {filteredClasses.map((c) => {
                const isSelected =
                  safeTrim(c.section_id) === safeTrim(effectiveSectionId);
                const label = getSectionLabel(c);
                const teacher = safeTrim(c.teacher_name || "");
                const subtitle = teacher ? teacher : safeTrim(c.code || "");
                return (
                  <ListItemButton
                    key={c.section_id}
                    selected={isSelected}
                    onClick={() => handleSelectClass(c.section_id)}
                    sx={{
                      alignItems: "flex-start",
                      gap: 1,
                      py: 1.25,
                      px: 2,
                      borderLeft: isSelected ? "4px solid" : "4px solid transparent",
                      borderLeftColor: isSelected ? "primary.main" : "transparent",
                    }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography
                        sx={{
                          fontWeight: 800,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {label}
                      </Typography>
                      <Typography
                        sx={{
                          fontSize: 12,
                          color: "rgba(100,116,139,0.9)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {subtitle || " "}
                      </Typography>
                    </Box>
                  </ListItemButton>
                );
              })}
            </List>
          )}
        </Box>
      </Popover>
    </Paper>
  );

  // Desktop: fixed; Mobile: parent controls drawer or modal (this component just renders content)
  if (isMdUp) {
    return (
      <Box
        sx={{
          width: sidebarWidth,
          mr: desktopGap,
        }}
      >
        {SidebarContent}
      </Box>
    );
  }

  // If used inside MUI <Drawer>, parent will pass mobileOpen/onCloseMobile.
  // If parent renders directly on mobile, we still return the content.
  return (
    <Box
      sx={{
        width: sidebarWidth,
        display: mobileOpen ? "block" : "none",
      }}
      onClick={onCloseMobile}
    >
      {SidebarContent}
    </Box>
  );
}
