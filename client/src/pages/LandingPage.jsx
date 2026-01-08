// client/src/pages/LandingPage.jsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppBar,
  Toolbar,
  Box,
  Typography,
  Button,
  Container,
  Stack,
  Paper,
  Card,
  CardContent,
  Divider,
  TextField,
  IconButton,
  Drawer,
  List,
  ListItemButton,
  ListItemText,
  Chip,
  Tooltip,
  useMediaQuery,
  useTheme,
  InputAdornment,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import { useNavigate } from "react-router-dom";
import { useAuth } from "react-oidc-context";

import MenuRoundedIcon from "@mui/icons-material/MenuRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";
import ShieldRoundedIcon from "@mui/icons-material/ShieldRounded";
import ChecklistRoundedIcon from "@mui/icons-material/ChecklistRounded";
import ForumRoundedIcon from "@mui/icons-material/ForumRounded";
import GroupsRoundedIcon from "@mui/icons-material/GroupsRounded";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import VerifiedRoundedIcon from "@mui/icons-material/VerifiedRounded";
import MarkEmailReadRoundedIcon from "@mui/icons-material/MarkEmailReadRounded";
import PhoneIphoneRoundedIcon from "@mui/icons-material/PhoneIphoneRounded";
import NotesRoundedIcon from "@mui/icons-material/NotesRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import VideocamRoundedIcon from "@mui/icons-material/VideocamRounded";
import SupportAgentRoundedIcon from "@mui/icons-material/SupportAgentRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";

import homepageReferenceImg from "../assets/landing/platform-homepage-reference.png";
import guardianDashboardImg from "../assets/landing/platform-guardian-dashboard.png";

const BRAND = "#2563eb";

/** Active section highlighting for floating nav. */
function useActiveSection(sectionIds, offset = 96) {
  const [active, setActive] = useState(sectionIds?.[0] || "home");

  useEffect(() => {
    const ids = sectionIds || [];
    const elements = ids.map((id) => document.getElementById(id)).filter(Boolean);
    if (!elements.length) return;

    const onScroll = () => {
      const y = window.scrollY + offset + 1;
      let current = ids[0];
      for (const el of elements) {
        if (el.offsetTop <= y) current = el.id;
      }
      setActive(current);
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [sectionIds, offset]);

  return active;
}

/** Subtle reveal-on-scroll (no libs). */
function useReveal(ids, rootMargin = "-10% 0px -15% 0px") {
  const [visible, setVisible] = useState(() => new Set(["nav-bar"]));
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    const targets = ids
      .map((id) => document.querySelector(`[data-reveal-id="${id}"]`))
      .filter(Boolean);

    if (!targets.length) return;

    const obs = new IntersectionObserver(
      (entries) => {
        let changed = false;
        const next = new Set(visibleRef.current);
        for (const e of entries) {
          if (e.isIntersecting) {
            const rid = e.target.getAttribute("data-reveal-id");
            if (rid && !next.has(rid)) {
              next.add(rid);
              changed = true;
            }
          }
        }
        if (changed) setVisible(next);
      },
      { rootMargin, threshold: 0.12 }
    );

    targets.forEach((t) => obs.observe(t));
    return () => obs.disconnect();
  }, [ids, rootMargin]);

  return visible;
}

export default function LandingPage() {
  const theme = useTheme();
  const isMdDown = useMediaQuery(theme.breakpoints.down("md"));
  const isSmDown = useMediaQuery(theme.breakpoints.down("sm"));

  const auth = useAuth();
  const navigate = useNavigate();

  const navItems = useMemo(
    () => [
      { id: "home", label: "Home" },
      { id: "overview", label: "Overview" },
      { id: "features", label: "Features" },
      { id: "demo", label: "Demo" },
    ],
    []
  );

  const TOPBAR_H = useMemo(() => ({ xs: 64, sm: 68, md: 74 }), []);
  const activeSection = useActiveSection(["home", "overview", "features", "demo"], isMdDown ? 112 : 118);

  const revealIds = useMemo(
    () => [
      "hero-left",
      "hero-right",
      "overview-left",
      "overview-right",
      "features-head",
      "features-row",
      "demo-head",
      "demo-left",
      "demo-right",
      "footer",
    ],
    []
  );
  const visible = useReveal(revealIds);

  const [mobileOpen, setMobileOpen] = useState(false);

  // Demo form
  const [demoForm, setDemoForm] = useState({ email: "", phone: "", message: "" });
  const [demoErrors, setDemoErrors] = useState({});
  const [demoStatus, setDemoStatus] = useState({ ok: false, msg: "" });

  const scrollTo = useCallback(
    (id) => {
      const el = document.getElementById(id);
      if (!el) return;

      const topbarPx = isSmDown ? 84 : isMdDown ? 92 : 104;
      const y = el.getBoundingClientRect().top + window.scrollY - topbarPx;
      window.scrollTo({ top: y, behavior: "smooth" });
    },
    [isMdDown, isSmDown]
  );

  const onNavClick = useCallback(
    (id) => {
      setMobileOpen(false);
      scrollTo(id);
    },
    [scrollTo]
  );

  const validateDemo = useCallback(() => {
    const errs = {};
    const email = String(demoForm.email || "").trim();
    const phone = String(demoForm.phone || "").trim();
    const msg = String(demoForm.message || "").trim();

    const emailOk = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!emailOk) errs.email = "Please enter a valid email.";
    if (!phone) errs.phone = "Please add a mobile number.";
    if (!msg) errs.message = "A short note helps us prepare.";

    setDemoErrors(errs);
    return Object.keys(errs).length === 0;
  }, [demoForm]);

  const submitDemo = useCallback(() => {
    setDemoStatus({ ok: false, msg: "" });
    if (!validateDemo()) return;

    // TODO: replace with your API call when ready.
    setDemoStatus({ ok: true, msg: "Thanks — we’ve received this. We’ll reach out." });
    setDemoForm({ email: "", phone: "", message: "" });
    setDemoErrors({});
  }, [validateDemo]);

  const containerSx = useMemo(
    () => ({
      maxWidth: "lg",
      px: { xs: 2, sm: 3 },
    }),
    []
  );

  const revealSx = useCallback(
    (id, delayMs = 0) => {
      const on = visible.has(id);
      return {
        opacity: on ? 1 : 0,
        transform: on ? "translateY(0px)" : "translateY(10px)",
        transition: `opacity 520ms ease ${delayMs}ms, transform 520ms ease ${delayMs}ms`,
      };
    },
    [visible]
  );

  const topBarSx = useMemo(
    () => ({
      position: "fixed",
      top: 0,
      left: 0,
      right: 0,
      zIndex: (t) => t.zIndex.drawer + 2,
      bgcolor: alpha("#ffffff", 0.88),
      backdropFilter: "blur(14px)",
      borderBottom: `1px solid ${alpha("#0f172a", 0.08)}`,
      boxShadow: `0 10px 30px ${alpha("#0f172a", 0.06)}`,
    }),
    []
  );

  const topBarInnerSx = useMemo(
    () => ({
      width: "100%",
      px: { xs: 2, sm: 3, md: 4 },
      minHeight: TOPBAR_H,
    }),
    [TOPBAR_H]
  );

  const navBtnSx = useCallback(
    (isActive) => ({
      fontWeight: 950,
      textTransform: "none",
      px: 1.15,
      py: 0.7,
      borderRadius: 999,
      color: isActive ? BRAND : alpha("#0f172a", 0.7),
      bgcolor: isActive ? alpha(BRAND, 0.1) : "transparent",
      "&:hover": { bgcolor: alpha(BRAND, isActive ? 0.12 : 0.08) },
      transition: "background-color 140ms ease, color 140ms ease",
      letterSpacing: -0.15,
      minWidth: 0,
    }),
    []
  );

  const heroSx = useMemo(
    () => ({
      position: "relative",
      pt: { xs: 6.25, sm: 7.5, md: 8.5 },
      pb: { xs: 6, sm: 6.5, md: 8.5 },
      overflow: "hidden",
      background: `radial-gradient(1100px 560px at 18% 14%, ${alpha(BRAND, 0.18)} 0%, transparent 56%),
        radial-gradient(900px 520px at 86% 30%, ${alpha(BRAND, 0.12)} 0%, transparent 55%),
        linear-gradient(180deg, ${alpha(BRAND, 0.055)} 0%, #ffffff 62%)`,
      borderBottom: `1px solid ${alpha("#0f172a", 0.06)}`,
      "&:before": {
        content: '""',
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        background:
          "linear-gradient(90deg, rgba(15,23,42,0.04) 1px, transparent 1px), linear-gradient(180deg, rgba(15,23,42,0.04) 1px, transparent 1px)",
        backgroundSize: "72px 72px",
        opacity: 0.1,
      },
    }),
    []
  );

  const sectionSx = useMemo(
    () => ({
      py: { xs: 6.5, sm: 7, md: 9 },
    }),
    []
  );

  const featureCards = useMemo(
    () => [
      {
        icon: <ChecklistRoundedIcon />,
        title: "Planning, tasks, and assessment in one place",
        body: "Set work, collect submissions, give feedback, and keep records without jumping between tools.",
      },
      {
        icon: <GroupsRoundedIcon />,
        title: "Guardians can follow what’s happening",
        body: "Homework, deadlines, and updates are easy to find—so families aren’t chasing information.",
      },
      {
        icon: <ShieldRoundedIcon />,
        title: "Records that stay consistent over time",
        body: "Academic history remains available and organised across terms and years.",
      },
      {
        icon: <BoltRoundedIcon />,
        title: "Start with the basics, add more when ready",
        body: "Adopt what you need now and expand gradually as school routines settle.",
      },
    ],
    []
  );

  /**
   * ✅ FIX (iOS/mobile): remove hard height/lineHeight tricks on the INPUT itself.
   * Those can cause weird character stacking / placeholder rendering on WebKit.
   * We keep a consistent control height by sizing the root and using padding.
   */
  const fieldSx = useMemo(() => {
    const CONTROL_H = 54;

    return {
      width: "100%",
      alignSelf: "flex-start",

      "& .MuiOutlinedInput-root": {
        borderRadius: 2.75,
        bgcolor: alpha("#0f172a", 0.015),
        transition: "box-shadow 140ms ease, border-color 140ms ease, background-color 140ms ease",
        "& fieldset": { borderColor: alpha("#0f172a", 0.12) },
        "&:hover fieldset": { borderColor: alpha(BRAND, 0.28) },
        "&.Mui-focused fieldset": { borderColor: alpha(BRAND, 0.6) },

        minHeight: CONTROL_H,
        alignItems: "center",
      },

      // IMPORTANT: do NOT force height/lineHeight on the actual <input> (WebKit freaks out sometimes).
      "& .MuiOutlinedInput-input": {
        padding: "14px 14px",
        fontWeight: 850,
        color: alpha("#0f172a", 0.84),
        fontSize: 16, // prevents iOS zoom + stable rendering
        lineHeight: 1.25,
        boxSizing: "border-box",
        minWidth: 0,
        // keep text normal (some iOS sims can inherit odd text settings)
        textAlign: "left",
        letterSpacing: 0,
        wordBreak: "normal",
        overflowWrap: "normal",
      },

      "& .MuiOutlinedInput-input::placeholder": {
        opacity: 0.65,
        color: alpha("#0f172a", 0.55),
      },

      "& .MuiInputAdornment-positionStart": { marginRight: 0.75 },
      "& .MuiInputAdornment-positionStart .MuiBox-root": {
        width: 32,
        height: 32,
        borderRadius: 10,
        display: "grid",
        placeItems: "center",
        bgcolor: alpha(BRAND, 0.08),
        border: `1px solid ${alpha(BRAND, 0.14)}`,
      },

      "& .MuiFormHelperText-root": {
        mx: 0,
        mt: 0.75,
        fontWeight: 850,
        minHeight: 18,
      },
    };
  }, []);

  const BrandMark = useMemo(
    () => (
      <Stack direction="row" alignItems="center" spacing={1.15} sx={{ userSelect: "none" }}>
        <Box
          sx={{
            width: { xs: 38, sm: 42 },
            height: { xs: 38, sm: 42 },
            borderRadius: "50%",
            bgcolor: BRAND,
            display: "grid",
            placeItems: "center",
            color: "#fff",
            boxShadow: `0 10px 26px ${alpha(BRAND, 0.30)}`,
            flex: "0 0 auto",
          }}
        >
          <SchoolRoundedIcon sx={{ fontSize: { xs: 20, sm: 22 } }} />
        </Box>

        <Typography
          sx={{
            fontWeight: 950,
            letterSpacing: -0.35,
            lineHeight: 1,
            color: alpha("#0f172a", 0.9),
            fontSize: { xs: 15.5, sm: 16.5 },
            whiteSpace: "nowrap",
          }}
        >
          SkoolHarbor
        </Typography>
      </Stack>
    ),
    []
  );

  // ✅ SIGN IN: use env REACT_APP_API_URL (no hardcoded link)
  const API_URL = process.env.REACT_APP_API_URL || "";

  const handleTopbarSignIn = useCallback(async () => {
    try {
      if (auth?.isAuthenticated) {
        const cached = localStorage.getItem("app_user");
        if (cached) {
          try {
            const parsed = JSON.parse(cached);
            const dash = parsed?.dashboard;
            if (dash) return navigate(dash, { replace: true });
          } catch {
            // ignore parse issues and fall back to resolve-user
          }
        }

        const token = auth.user?.id_token;
        if (token) {
          const res = await fetch(`${API_URL}/auth/resolve-user`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
          });

          const data = await res.json();

          if (res.ok && data?.dashboard) {
            localStorage.setItem("app_user", JSON.stringify(data));
            return navigate(data.dashboard, { replace: true });
          }

          return navigate("/callback", { replace: true });
        }

        return navigate("/callback", { replace: true });
      }

      await auth?.signinRedirect();
    } catch (err) {
      console.error("[LandingPage] Sign in failed:", err);
      navigate("/login", { replace: true });
    }
  }, [auth, navigate, API_URL]);

  const DrawerContent = (
    <Box sx={{ width: 320, maxWidth: "90vw", p: 2 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
        <Box onClick={() => onNavClick("home")} sx={{ cursor: "pointer" }}>
          {BrandMark}
        </Box>
        <IconButton onClick={() => setMobileOpen(false)} aria-label="Close navigation">
          <CloseRoundedIcon />
        </IconButton>
      </Stack>

      <Divider sx={{ my: 1.5 }} />

      <List sx={{ p: 0 }}>
        {navItems.map((s) => {
          const isActive = activeSection === s.id;
          return (
            <ListItemButton
              key={s.id}
              onClick={() => onNavClick(s.id)}
              sx={{
                borderRadius: 2,
                mb: 0.5,
                bgcolor: isActive ? alpha(BRAND, 0.1) : "transparent",
                "&:hover": { bgcolor: alpha(BRAND, 0.08) },
              }}
            >
              <ListItemText
                primary={s.label}
                primaryTypographyProps={{
                  sx: { fontWeight: 950, color: isActive ? BRAND : alpha("#0f172a", 0.85) },
                }}
              />
            </ListItemButton>
          );
        })}
      </List>

      <Box sx={{ mt: 2 }}>
        <Button
          fullWidth
          variant="outlined"
          onClick={() => {
            setMobileOpen(false);
            handleTopbarSignIn();
          }}
          sx={{
            textTransform: "none",
            fontWeight: 950,
            borderRadius: 2.5,
            py: 1.1,
            borderColor: alpha("#0f172a", 0.16),
            color: alpha("#0f172a", 0.82),
            "&:hover": { borderColor: alpha(BRAND, 0.35), bgcolor: alpha(BRAND, 0.06), color: BRAND },
            mb: 1,
          }}
          startIcon={<LockRoundedIcon />}
        >
          Sign in
        </Button>

        <Button
          fullWidth
          variant="contained"
          onClick={() => {
            setMobileOpen(false);
            scrollTo("demo");
          }}
          sx={{
            textTransform: "none",
            fontWeight: 950,
            borderRadius: 2.5,
            py: 1.15,
            bgcolor: BRAND,
            "&:hover": { bgcolor: alpha(BRAND, 0.92) },
          }}
          endIcon={<ArrowForwardRoundedIcon />}
        >
          Request a demo
        </Button>
      </Box>
    </Box>
  );

  return (
    <Box
      sx={{
        width: "100%",
        minHeight: "100vh",
        bgcolor: "#fff",
        color: "#0f172a",
        overflowX: "hidden",
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji","Segoe UI Emoji"',
        "& *": { boxSizing: "border-box" },

        // ✅ iOS: avoid zoom + keep WebKit sane (no !important + target MUI inputs only)
        "& .MuiInputBase-input": { fontSize: 16 },
        "& textarea.MuiInputBase-input": { fontSize: 16 },
      }}
    >
      {/* TOP BAR */}
      <AppBar elevation={0} sx={topBarSx}>
        <Toolbar disableGutters sx={topBarInnerSx}>
          <Box
            sx={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 1.5,
            }}
          >
            {/* Brand */}
            <Box onClick={() => onNavClick("home")} sx={{ cursor: "pointer", minWidth: { xs: "auto", md: 180 } }}>
              {BrandMark}
            </Box>

            {/* Desktop nav */}
            <Stack
              direction="row"
              alignItems="center"
              spacing={0.6}
              sx={{ display: { xs: "none", md: "flex" }, flex: 1, justifyContent: "center" }}
            >
              {navItems.map((item) => (
                <Button key={item.id} onClick={() => onNavClick(item.id)} sx={navBtnSx(activeSection === item.id)}>
                  {item.label}
                </Button>
              ))}
            </Stack>

            {/* Actions */}
            <Stack
              direction="row"
              alignItems="center"
              spacing={1}
              sx={{ minWidth: { xs: "auto", md: 240 }, justifyContent: "flex-end" }}
            >
              {/* SIGN IN desktop */}
              <Tooltip title="Sign in" arrow>
                <Button
                  variant="outlined"
                  onClick={handleTopbarSignIn}
                  sx={{
                    display: { xs: "none", sm: "inline-flex" },
                    textTransform: "none",
                    fontWeight: 950,
                    borderRadius: 999,
                    px: 1.6,
                    borderColor: alpha("#0f172a", 0.16),
                    color: alpha("#0f172a", 0.82),
                    "&:hover": { borderColor: alpha(BRAND, 0.35), bgcolor: alpha(BRAND, 0.06), color: BRAND },
                    whiteSpace: "nowrap",
                  }}
                  startIcon={<LockRoundedIcon />}
                >
                  Sign in
                </Button>
              </Tooltip>

              {/* SIGN IN mobile icon */}
              <IconButton
                onClick={handleTopbarSignIn}
                sx={{
                  display: { xs: "inline-flex", sm: "none" },
                  border: `1px solid ${alpha("#0f172a", 0.12)}`,
                  borderRadius: 999,
                  bgcolor: alpha("#ffffff", 0.6),
                  "&:hover": { bgcolor: alpha(BRAND, 0.06), borderColor: alpha(BRAND, 0.25) },
                }}
                aria-label="Sign in"
              >
                <LockRoundedIcon />
              </IconButton>

              <Tooltip title="Request a short walkthrough" arrow>
                <Button
                  variant="contained"
                  onClick={() => scrollTo("demo")}
                  sx={{
                    display: { xs: "none", sm: "inline-flex" },
                    textTransform: "none",
                    fontWeight: 950,
                    borderRadius: 999,
                    px: 1.9,
                    bgcolor: BRAND,
                    "&:hover": { bgcolor: alpha(BRAND, 0.92) },
                    boxShadow: `0 10px 26px ${alpha(BRAND, 0.18)}`,
                    whiteSpace: "nowrap",
                  }}
                  endIcon={<ArrowForwardRoundedIcon />}
                >
                  Request a demo
                </Button>
              </Tooltip>

              {/* Mobile demo pill */}
              <Button
                variant="contained"
                onClick={() => scrollTo("demo")}
                sx={{
                  display: { xs: "inline-flex", sm: "none" },
                  textTransform: "none",
                  fontWeight: 950,
                  borderRadius: 999,
                  px: 1.4,
                  minHeight: 40,
                  bgcolor: BRAND,
                  "&:hover": { bgcolor: alpha(BRAND, 0.92) },
                }}
              >
                Demo
              </Button>

              <IconButton
                sx={{ display: { xs: "inline-flex", md: "none" } }}
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
              >
                <MenuRoundedIcon />
              </IconButton>
            </Stack>
          </Box>
        </Toolbar>
      </AppBar>

      {/* spacer */}
      <Box sx={{ height: TOPBAR_H }} />

      <Drawer
        anchor="right"
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        PaperProps={{
          sx: {
            borderTopLeftRadius: 16,
            borderBottomLeftRadius: 16,
            width: 320,
            maxWidth: "90vw",
          },
        }}
      >
        {DrawerContent}
      </Drawer>

      {/* HERO */}
      <Box id="home" sx={heroSx}>
        <Container sx={containerSx}>
          <Box
            sx={{
              display: "flex !important",
              alignItems: { xs: "stretch", md: "center !important" },
              justifyContent: "space-between !important",
              gap: { xs: 3, sm: 4, md: 6 },
              flexWrap: { xs: "wrap", md: "nowrap !important" },
            }}
          >
            {/* Left */}
            <Box
              data-reveal-id="hero-left"
              sx={{
                ...revealSx("hero-left", 0),
                flex: { xs: "1 1 100%", md: "0 0 50% !important" },
                maxWidth: { md: "50% !important" },
                minWidth: 0,
              }}
            >
              <Stack spacing={{ xs: 1.8, sm: 2.2 }} sx={{ pr: { md: 1.5 } }}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                  <Chip
                    size="small"
                    icon={<VerifiedRoundedIcon />}
                    label="Built with educators"
                    variant="outlined"
                    sx={{
                      borderColor: alpha(BRAND, 0.25),
                      bgcolor: alpha(BRAND, 0.08),
                      fontWeight: 900,
                      "& .MuiChip-icon": { color: alpha(BRAND, 0.9) },
                    }}
                  />
                  <Chip
                    size="small"
                    label="Nigeria + Sub-Saharan Africa"
                    variant="outlined"
                    sx={{
                      borderColor: alpha("#0f172a", 0.14),
                      bgcolor: alpha("#0f172a", 0.03),
                      color: alpha("#0f172a", 0.78),
                      fontWeight: 900,
                    }}
                  />
                </Stack>

                <Typography
                  variant="h1"
                  sx={{
                    fontWeight: 950,
                    letterSpacing: { xs: -0.9, sm: -1.0, md: -1.35 },
                    lineHeight: 1.06,
                    fontSize: { xs: 32, sm: 40, md: 56 },
                    maxWidth: 640,
                  }}
                >
                  One place for{" "}
                  <Box component="span" sx={{ color: BRAND }}>
                    teaching, learning, and records
                  </Box>
                  .
                </Typography>

                <Typography
                  sx={{
                    fontSize: { xs: 15.25, sm: 15.75, md: 17.25 },
                    color: alpha("#0f172a", 0.72),
                    lineHeight: 1.78,
                    maxWidth: 600,
                  }}
                >
                  SkoolHarbor brings the everyday pieces together: classwork, submissions, feedback, communication, and
                  academic records. Our platform is designed to reflect the realities of your school.
                </Typography>

                {/* ✅ Mobile-friendly CTAs: full width on phone */}
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1.1} sx={{ pt: 0.25 }}>
                  <Button
                    fullWidth={isSmDown}
                    variant="contained"
                    onClick={() => scrollTo("demo")}
                    sx={{
                      textTransform: "none",
                      fontWeight: 950,
                      borderRadius: 2.75,
                      px: 2.25,
                      py: 1.2,
                      minHeight: 48,
                      bgcolor: BRAND,
                      "&:hover": { bgcolor: alpha(BRAND, 0.92) },
                      boxShadow: `0 14px 34px ${alpha(BRAND, 0.22)}`,
                    }}
                    endIcon={<ArrowForwardRoundedIcon />}
                  >
                    Request a demo
                  </Button>

                  <Button
                    fullWidth={isSmDown}
                    variant="outlined"
                    onClick={() => scrollTo("overview")}
                    sx={{
                      textTransform: "none",
                      fontWeight: 950,
                      borderRadius: 2.75,
                      px: 2.25,
                      py: 1.2,
                      minHeight: 48,
                      borderColor: alpha("#0f172a", 0.16),
                      color: alpha("#0f172a", 0.86),
                      "&:hover": { borderColor: alpha(BRAND, 0.35), bgcolor: alpha(BRAND, 0.06) },
                    }}
                  >
                    Learn more
                  </Button>
                </Stack>

                <Stack direction="row" spacing={{ xs: 1.25, sm: 2.5 }} sx={{ pt: 1 }} flexWrap="wrap">
                  {[
                    { icon: <ShieldRoundedIcon fontSize="small" />, text: "Clear permissions" },
                    { icon: <ChecklistRoundedIcon fontSize="small" />, text: "Simple routines" },
                    { icon: <ForumRoundedIcon fontSize="small" />, text: "Better visibility" },
                  ].map((item) => (
                    <Stack key={item.text} direction="row" spacing={0.9} alignItems="center">
                      <Box sx={{ color: BRAND, display: "grid", placeItems: "center" }}>{item.icon}</Box>
                      <Typography sx={{ fontWeight: 900, fontSize: 13.15, color: alpha("#0f172a", 0.72) }}>
                        {item.text}
                      </Typography>
                    </Stack>
                  ))}
                </Stack>
              </Stack>
            </Box>

            {/* Right image */}
            <Box
              data-reveal-id="hero-right"
              sx={{
                ...revealSx("hero-right", 120),
                flex: { xs: "1 1 100%", md: "0 0 50% !important" },
                maxWidth: { md: "50% !important" },
                minWidth: 0,
                display: "flex",
                justifyContent: { xs: "center", md: "flex-end" },
              }}
            >
              <Paper
                elevation={0}
                sx={{
                  width: "100% !important",
                  maxWidth: 680,
                  borderRadius: { xs: 4, sm: 5 },
                  border: `1px solid ${alpha("#0f172a", 0.10)}`,
                  overflow: "hidden",
                  bgcolor: "#fff",
                  boxShadow: `0 34px 80px ${alpha("#0f172a", 0.14)}`,
                  position: "relative",
                }}
              >
                <Box
                  sx={{
                    px: 2,
                    py: 1.25,
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    borderBottom: `1px solid ${alpha("#0f172a", 0.08)}`,
                    bgcolor: alpha(BRAND, 0.04),
                  }}
                >
                  <Box sx={{ display: "flex", gap: 0.7 }}>
                    {["#ef4444", "#f59e0b", "#22c55e"].map((c) => (
                      <Box key={c} sx={{ width: 10, height: 10, borderRadius: 999, bgcolor: c, opacity: 0.85 }} />
                    ))}
                  </Box>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 950, color: alpha("#0f172a", 0.72) }}>
                    SkoolHarbor platform preview
                  </Typography>
                </Box>

                <Box
                  sx={{
                    width: "100%",
                    aspectRatio: { xs: "16 / 11", sm: "16 / 10", md: "16 / 9" },
                    overflow: "hidden",
                    bgcolor: alpha("#0f172a", 0.02),
                  }}
                >
                  <Box
                    component="img"
                    src={homepageReferenceImg}
                    alt="SkoolHarbor platform preview"
                    loading="lazy"
                    sx={{
                      width: "100%",
                      height: "100%",
                      display: "block",
                      objectFit: "contain",
                      p: { xs: 1.1, sm: 1.5 },
                    }}
                  />
                </Box>
              </Paper>
            </Box>
          </Box>
        </Container>
      </Box>

      {/* OVERVIEW */}
      <Box id="overview" sx={sectionSx}>
        <Container sx={containerSx}>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: { xs: 3, md: 5 },
              flexWrap: { xs: "wrap", md: "nowrap" },
            }}
          >
            <Box
              data-reveal-id="overview-left"
              sx={{
                ...revealSx("overview-left", 0),
                flex: { xs: "1 1 100%", md: "0 0 48%" },
                minWidth: 0,
              }}
            >
              <Stack spacing={1.5}>
                <Typography
                  sx={{
                    color: BRAND,
                    fontWeight: 950,
                    letterSpacing: 0.8,
                    textTransform: "uppercase",
                    fontSize: 12,
                  }}
                >
                  Overview
                </Typography>

                <Typography
                  variant="h2"
                  sx={{
                    fontWeight: 950,
                    letterSpacing: -0.7,
                    lineHeight: 1.12,
                    fontSize: { xs: 28, md: 34 },
                    maxWidth: 560,
                  }}
                >
                  Built around school routines people actually follow.
                </Typography>

                <Typography sx={{ color: alpha("#0f172a", 0.74), lineHeight: 1.8, fontSize: 16, maxWidth: 580 }}>
                  SkoolHarbor connects students, guardians, teachers, and school leaders through shared access to
                  accurate academic information. The goal is simple: fewer loose ends, clearer expectations, and records
                  you can trust next term and next year.
                </Typography>

                <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ pt: 0.5 }}>
                  {["Clear records", "Practical setup", "Made for school life"].map((t) => (
                    <Chip
                      key={t}
                      label={t}
                      sx={{
                        bgcolor: alpha(BRAND, 0.08),
                        color: alpha("#0f172a", 0.82),
                        border: `1px solid ${alpha(BRAND, 0.18)}`,
                        fontWeight: 900,
                      }}
                    />
                  ))}
                </Stack>
              </Stack>
            </Box>

            <Box
              data-reveal-id="overview-right"
              sx={{
                ...revealSx("overview-right", 120),
                flex: { xs: "1 1 100%", md: "0 0 52%" },
                minWidth: 0,
                display: "flex",
                justifyContent: { xs: "center", md: "flex-end" },
              }}
            >
              <Card
                elevation={0}
                sx={{
                  width: "100%",
                  maxWidth: 680,
                  borderRadius: { xs: 4, sm: 5 },
                  border: `1px solid ${alpha("#0f172a", 0.10)}`,
                  overflow: "hidden",
                  boxShadow: `0 22px 60px ${alpha("#0f172a", 0.10)}`,
                  transition: "transform 180ms ease, box-shadow 180ms ease",
                  "&:hover": { transform: "translateY(-4px)", boxShadow: `0 28px 70px ${alpha("#0f172a", 0.12)}` },
                }}
              >
                <Box
                  sx={{
                    px: 2,
                    py: 1.25,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 1,
                    borderBottom: `1px solid ${alpha("#0f172a", 0.08)}`,
                    bgcolor: alpha("#0f172a", 0.02),
                  }}
                >
                  <Stack direction="row" alignItems="center" spacing={1}>
                    <Box
                      sx={{
                        width: 34,
                        height: 34,
                        borderRadius: 12,
                        bgcolor: alpha(BRAND, 0.12),
                        display: "grid",
                        placeItems: "center",
                        color: BRAND,
                        border: `1px solid ${alpha(BRAND, 0.18)}`,
                      }}
                    >
                      <GroupsRoundedIcon fontSize="small" />
                    </Box>
                    <Typography sx={{ fontWeight: 950, color: alpha("#0f172a", 0.78) }}>
                      Guardian dashboard preview
                    </Typography>
                  </Stack>
                  <Typography sx={{ fontSize: 12, color: alpha("#0f172a", 0.56), fontWeight: 900 }}>Preview</Typography>
                </Box>

                <Box sx={{ width: "100%", aspectRatio: { xs: "16 / 11", sm: "16 / 10" }, bgcolor: alpha("#0f172a", 0.02) }}>
                  <Box
                    component="img"
                    src={guardianDashboardImg}
                    alt="Guardian dashboard preview"
                    loading="lazy"
                    sx={{ width: "100%", height: "100%", display: "block", objectFit: "contain", p: { xs: 1.0, sm: 1.25 } }}
                  />
                </Box>

                <CardContent sx={{ p: { xs: 2, sm: 2.25 } }}>
                  <Typography sx={{ fontWeight: 950, mb: 0.75, letterSpacing: -0.2 }}>
                    Clearer updates for families
                  </Typography>
                  <Typography sx={{ color: alpha("#0f172a", 0.72), lineHeight: 1.7 }}>
                    Tasks, due dates, and teacher notes in one place—so parents don’t miss things or rely on forwarded
                    screenshots.
                  </Typography>
                </CardContent>
              </Card>
            </Box>
          </Box>
        </Container>
      </Box>

      {/* FEATURES */}
      <Box id="features" sx={{ ...sectionSx, bgcolor: alpha("#0f172a", 0.015) }}>
        <Container sx={containerSx}>
          <Box data-reveal-id="features-head" sx={revealSx("features-head", 0)}>
            <Stack spacing={2.25} sx={{ mb: { xs: 3.25, md: 4.5 } }}>
              <Typography
                sx={{ color: BRAND, fontWeight: 950, letterSpacing: 0.8, textTransform: "uppercase", fontSize: 12 }}
              >
                Features
              </Typography>

              <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "flex-end" }}>
                <Typography
                  variant="h2"
                  sx={{
                    fontWeight: 950,
                    letterSpacing: -0.7,
                    lineHeight: 1.12,
                    fontSize: { xs: 28, md: 34 },
                    flex: 1,
                  }}
                >
                  A platform that supports the day-to-day.
                </Typography>
                <Typography sx={{ color: alpha("#0f172a", 0.72), lineHeight: 1.75, maxWidth: 520, fontSize: 15.5 }}>
                  Fewer places to check, fewer things to re-type, and fewer “where is that file?” moments.
                </Typography>
              </Stack>
            </Stack>
          </Box>

          <Box
            data-reveal-id="features-row"
            sx={{
              ...revealSx("features-row", 120),
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "1.15fr 0.85fr" },
              gap: { xs: 2, md: 2.25 },
              alignItems: "stretch",
            }}
          >
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: { xs: 2, md: 2.25 } }}>
              {featureCards.map((f, i) => (
                <Card
                  key={i}
                  elevation={0}
                  sx={{
                    height: "100%",
                    borderRadius: { xs: 4, sm: 5 },
                    border: `1px solid ${alpha("#0f172a", 0.10)}`,
                    bgcolor: "#fff",
                    boxShadow: `0 12px 34px ${alpha("#0f172a", 0.06)}`,
                    transition: "transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease",
                    "&:hover": {
                      transform: "translateY(-4px)",
                      boxShadow: `0 18px 46px ${alpha("#0f172a", 0.10)}`,
                      borderColor: alpha(BRAND, 0.20),
                    },
                  }}
                >
                  <CardContent sx={{ p: { xs: 2.1, sm: 2.45 } }}>
                    <Stack direction="row" spacing={1.25} alignItems="flex-start">
                      <Box
                        sx={{
                          width: 46,
                          height: 46,
                          borderRadius: 16,
                          bgcolor: alpha(BRAND, 0.12),
                          display: "grid",
                          placeItems: "center",
                          color: BRAND,
                          border: `1px solid ${alpha(BRAND, 0.18)}`,
                          flex: "0 0 auto",
                          "& svg": { fontSize: 22 },
                        }}
                      >
                        {f.icon}
                      </Box>

                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 950, letterSpacing: -0.2, mb: 0.6, lineHeight: 1.2 }}>
                          {f.title}
                        </Typography>
                        <Typography sx={{ color: alpha("#0f172a", 0.72), lineHeight: 1.7 }}>{f.body}</Typography>
                      </Box>
                    </Stack>
                  </CardContent>
                </Card>
              ))}
            </Box>

            <Paper
              elevation={0}
              sx={{
                borderRadius: { xs: 4, sm: 5 },
                border: `1px solid ${alpha("#0f172a", 0.10)}`,
                bgcolor: "#fff",
                boxShadow: `0 14px 40px ${alpha("#0f172a", 0.06)}`,
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <Box
                sx={{
                  px: { xs: 2, md: 2.25 },
                  py: 1.6,
                  borderBottom: `1px solid ${alpha("#0f172a", 0.08)}`,
                  background: `linear-gradient(180deg, ${alpha(BRAND, 0.08)} 0%, rgba(255,255,255,1) 62%)`,
                }}
              >
                <Typography sx={{ fontWeight: 950, letterSpacing: -0.2 }}>What this helps with</Typography>
                <Typography sx={{ color: alpha("#0f172a", 0.68), mt: 0.4, lineHeight: 1.6 }}>
                  Keeping routines steady and records tidy, even when the year gets busy.
                </Typography>
              </Box>

              <Box sx={{ p: { xs: 2, md: 2.25 }, display: "grid", gap: 1.15 }}>
                {[
                  "Role-based access for teachers, students, and guardians",
                  "Less duplication across classwork and reporting",
                  "Fewer handovers between tools and spreadsheets",
                  "Year-to-year continuity for academic records",
                ].map((t) => (
                  <Stack
                    key={t}
                    direction="row"
                    spacing={1.1}
                    alignItems="flex-start"
                    sx={{
                      p: 1.1,
                      borderRadius: 4,
                      border: `1px solid ${alpha("#0f172a", 0.08)}`,
                      bgcolor: alpha("#0f172a", 0.012),
                    }}
                  >
                    <Box
                      sx={{
                        width: 28,
                        height: 28,
                        borderRadius: 10,
                        bgcolor: alpha(BRAND, 0.10),
                        border: `1px solid ${alpha(BRAND, 0.18)}`,
                        display: "grid",
                        placeItems: "center",
                        color: BRAND,
                        flex: "0 0 auto",
                        mt: "1px",
                      }}
                    >
                      <CheckCircleRoundedIcon sx={{ fontSize: 18 }} />
                    </Box>
                    <Typography sx={{ fontWeight: 900, color: alpha("#0f172a", 0.78), lineHeight: 1.55 }}>
                      {t}
                    </Typography>
                  </Stack>
                ))}
              </Box>

              <Box sx={{ px: { xs: 2, md: 2.25 }, pb: { xs: 2, md: 2.25 }, mt: "auto" }}>
                <Stack direction="row" spacing={1} flexWrap="wrap">
                  {["Clear routines", "Better visibility", "Cleaner records"].map((t) => (
                    <Chip
                      key={t}
                      label={t}
                      sx={{
                        bgcolor: alpha(BRAND, 0.08),
                        border: `1px solid ${alpha(BRAND, 0.18)}`,
                        fontWeight: 900,
                        color: alpha("#0f172a", 0.82),
                      }}
                    />
                  ))}
                </Stack>
              </Box>
            </Paper>
          </Box>
        </Container>
      </Box>

      {/* DEMO */}
      <Box id="demo" sx={sectionSx}>
        <Container sx={containerSx}>
          <Box data-reveal-id="demo-head" sx={revealSx("demo-head", 0)}>
            <Stack spacing={1.1} sx={{ mb: { xs: 2.25, md: 3 } }}>
              <Typography
                sx={{ color: BRAND, fontWeight: 950, letterSpacing: 0.8, textTransform: "uppercase", fontSize: 12 }}
              >
                Request a demo
              </Typography>
              <Typography
                variant="h2"
                sx={{ fontWeight: 950, letterSpacing: -0.7, lineHeight: 1.12, fontSize: { xs: 28, md: 34 } }}
              >
                Let’s walk through it together.
              </Typography>
              <Typography sx={{ color: alpha("#0f172a", 0.74), lineHeight: 1.75, maxWidth: 860 }}>
                Share your details and a short note. We’ll keep it practical and focused on your school’s routines.
              </Typography>
            </Stack>
          </Box>

          <Paper
            elevation={0}
            sx={{
              borderRadius: { xs: 4, sm: 5 },
              border: `1px solid ${alpha("#0f172a", 0.10)}`,
              overflow: "hidden",
              background: `linear-gradient(180deg, ${alpha(BRAND, 0.06)} 0%, #ffffff 62%)`,
              boxShadow: `0 22px 60px ${alpha("#0f172a", 0.10)}`,
            }}
          >
            <Box
              sx={{
                p: { xs: 2, sm: 3, md: 3.5 },
                display: "grid",
                gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
                gap: { xs: 2, md: 2.5 },
                alignItems: "stretch",
              }}
            >
              {/* LEFT */}
              <Box
                data-reveal-id="demo-left"
                sx={{
                  ...revealSx("demo-left", 0),
                  minWidth: 0,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "center",
                }}
              >
                <Stack spacing={1.5}>
                  <Typography sx={{ fontWeight: 950, letterSpacing: -0.2, fontSize: 16.5, color: alpha("#0f172a", 0.9) }}>
                    What to expect
                  </Typography>

                  <Stack spacing={1.05}>
                    {[
                      {
                        icon: <VideocamRoundedIcon sx={{ fontSize: 18 }} />,
                        title: "15–20 minute walkthrough",
                        sub: "We focus on the workflows you care about.",
                      },
                      {
                        icon: <SupportAgentRoundedIcon sx={{ fontSize: 18 }} />,
                        title: "Your use-case first",
                        sub: "Homework flow, submissions, feedback, parent visibility, records.",
                      },
                      {
                        icon: <ScheduleRoundedIcon sx={{ fontSize: 18 }} />,
                        title: "Next steps (if you want)",
                        sub: "We outline setup and what your school would need.",
                      },
                    ].map((x) => (
                      <Stack
                        key={x.title}
                        direction="row"
                        spacing={1.2}
                        alignItems="flex-start"
                        sx={{
                          p: 1.15,
                          borderRadius: 4,
                          bgcolor: "#fff",
                          border: `1px solid ${alpha("#0f172a", 0.08)}`,
                          boxShadow: `0 10px 24px ${alpha("#0f172a", 0.05)}`,
                        }}
                      >
                        <Box
                          sx={{
                            width: 34,
                            height: 34,
                            borderRadius: 12,
                            bgcolor: alpha(BRAND, 0.10),
                            border: `1px solid ${alpha(BRAND, 0.18)}`,
                            color: BRAND,
                            display: "grid",
                            placeItems: "center",
                            flex: "0 0 auto",
                            mt: "2px",
                          }}
                        >
                          {x.icon}
                        </Box>

                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontWeight: 950, color: alpha("#0f172a", 0.84), lineHeight: 1.25 }}>
                            {x.title}
                          </Typography>
                          <Typography sx={{ color: alpha("#0f172a", 0.68), lineHeight: 1.6, mt: 0.25 }}>
                            {x.sub}
                          </Typography>
                        </Box>
                      </Stack>
                    ))}
                  </Stack>

                  <Stack direction="row" spacing={1} alignItems="center" sx={{ pt: 0.25 }}>
                    <Box
                      sx={{
                        width: 30,
                        height: 30,
                        borderRadius: 10,
                        bgcolor: alpha(BRAND, 0.10),
                        border: `1px solid ${alpha(BRAND, 0.18)}`,
                        display: "grid",
                        placeItems: "center",
                        color: BRAND,
                      }}
                    >
                      <LockRoundedIcon sx={{ fontSize: 18 }} />
                    </Box>
                    <Typography sx={{ fontWeight: 900, color: alpha("#0f172a", 0.72) }}>
                      Your contact details stay private. No spam.
                    </Typography>
                  </Stack>
                </Stack>
              </Box>

              {/* RIGHT (FORM) */}
              <Box
                data-reveal-id="demo-right"
                sx={{
                  ...revealSx("demo-right", 120),
                  minWidth: 0,
                }}
              >
                <Paper
                  elevation={0}
                  sx={{
                    borderRadius: 4,
                    border: `1px solid ${alpha("#0f172a", 0.10)}`,
                    bgcolor: "#fff",
                    p: { xs: 2, sm: 2.25 },
                    height: "100%",
                  }}
                >
                  <Stack spacing={1.6}>
                    <Box
                      sx={{
                        display: "grid",
                        gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
                        gap: 1.35,
                        alignItems: "start",
                      }}
                    >
                      {/* Email */}
                      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
                        <Typography sx={{ fontWeight: 950, color: alpha("#0f172a", 0.78), mb: 0.6 }}>Email</Typography>
                        <TextField
                          variant="outlined"
                          fullWidth
                          placeholder="name@school.com"
                          value={demoForm.email}
                          onChange={(e) => setDemoForm((p) => ({ ...p, email: e.target.value }))}
                          error={Boolean(demoErrors.email)}
                          helperText={demoErrors.email || " "}
                          inputProps={{ "aria-label": "Email", inputMode: "email" }}
                          sx={fieldSx}
                          InputProps={{
                            startAdornment: (
                              <InputAdornment position="start">
                                <Box sx={{ color: alpha(BRAND, 0.95), display: "grid", placeItems: "center" }}>
                                  <MarkEmailReadRoundedIcon fontSize="small" />
                                </Box>
                              </InputAdornment>
                            ),
                          }}
                        />
                      </Box>

                      {/* Mobile */}
                      <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
                        <Typography sx={{ fontWeight: 950, color: alpha("#0f172a", 0.78), mb: 0.6 }}>
                          Mobile number
                        </Typography>
                        <TextField
                          variant="outlined"
                          fullWidth
                          placeholder="+234 ..."
                          value={demoForm.phone}
                          onChange={(e) => setDemoForm((p) => ({ ...p, phone: e.target.value }))}
                          error={Boolean(demoErrors.phone)}
                          helperText={demoErrors.phone || " "}
                          inputProps={{ "aria-label": "Mobile number", inputMode: "tel" }}
                          sx={fieldSx}
                          InputProps={{
                            startAdornment: (
                              <InputAdornment position="start">
                                <Box sx={{ color: alpha(BRAND, 0.95), display: "grid", placeItems: "center" }}>
                                  <PhoneIphoneRoundedIcon fontSize="small" />
                                </Box>
                              </InputAdornment>
                            ),
                          }}
                        />
                      </Box>

                      {/* Note */}
                      <Box sx={{ gridColumn: "1 / -1" }}>
                        <Typography sx={{ fontWeight: 950, color: alpha("#0f172a", 0.78), mb: 0.6 }}>
                          Short note
                        </Typography>
                        <TextField
                          variant="outlined"
                          fullWidth
                          multiline
                          minRows={isSmDown ? 5 : 6}
                          maxRows={10}
                          placeholder="What are you trying to improve? (homework flow, submissions, feedback, parent updates, records)"
                          value={demoForm.message}
                          onChange={(e) => setDemoForm((p) => ({ ...p, message: e.target.value }))}
                          error={Boolean(demoErrors.message)}
                          helperText={demoErrors.message || " "}
                          inputProps={{ "aria-label": "Short note" }}
                          sx={{
                            ...fieldSx,
                            "& .MuiOutlinedInput-root": {
                              borderRadius: 2.75,
                              bgcolor: alpha("#0f172a", 0.015),
                              "& fieldset": { borderColor: alpha("#0f172a", 0.12) },
                              "&:hover fieldset": { borderColor: alpha(BRAND, 0.28) },
                              "&.Mui-focused fieldset": { borderColor: alpha(BRAND, 0.6) },
                              minHeight: "unset",
                              alignItems: "flex-start",
                            },
                            "& .MuiOutlinedInput-input": {
                              padding: "14px 14px",
                              fontWeight: 800,
                              fontSize: 16,
                              lineHeight: 1.65,
                              textAlign: "left",
                              letterSpacing: 0,
                            },
                          }}
                          InputProps={{
                            startAdornment: (
                              <InputAdornment position="start" sx={{ alignSelf: "flex-start", mt: "12px" }}>
                                <Box sx={{ color: alpha(BRAND, 0.95), display: "grid", placeItems: "center" }}>
                                  <NotesRoundedIcon fontSize="small" />
                                </Box>
                              </InputAdornment>
                            ),
                          }}
                        />
                      </Box>
                    </Box>

                    {demoStatus.ok ? (
                      <Box
                        sx={{
                          display: "flex",
                          alignItems: "center",
                          gap: 1,
                          p: 1.1,
                          borderRadius: 3,
                          bgcolor: alpha("#22c55e", 0.10),
                          border: `1px solid ${alpha("#22c55e", 0.22)}`,
                        }}
                      >
                        <CheckCircleRoundedIcon fontSize="small" sx={{ color: "#22c55e" }} />
                        <Typography sx={{ fontWeight: 900, color: alpha("#0f172a", 0.78) }}>{demoStatus.msg}</Typography>
                      </Box>
                    ) : null}

                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      spacing={1.0}
                      justifyContent="flex-end"
                      sx={{ pt: 0.25 }}
                    >
                      <Button
                        fullWidth={isSmDown}
                        variant="outlined"
                        onClick={() => {
                          setDemoForm({ email: "", phone: "", message: "" });
                          setDemoErrors({});
                          setDemoStatus({ ok: false, msg: "" });
                        }}
                        sx={{
                          textTransform: "none",
                          fontWeight: 950,
                          borderRadius: 999,
                          px: 2,
                          py: 1.15,
                          minHeight: 46,
                          borderColor: alpha("#0f172a", 0.16),
                          color: alpha("#0f172a", 0.78),
                          "&:hover": { borderColor: alpha(BRAND, 0.35), bgcolor: alpha(BRAND, 0.06) },
                        }}
                      >
                        Clear
                      </Button>

                      <Button
                        fullWidth={isSmDown}
                        variant="contained"
                        onClick={submitDemo}
                        sx={{
                          textTransform: "none",
                          fontWeight: 950,
                          borderRadius: 999,
                          bgcolor: BRAND,
                          px: 2.25,
                          py: 1.15,
                          minHeight: 46,
                          "&:hover": { bgcolor: alpha(BRAND, 0.92) },
                          boxShadow: `0 12px 30px ${alpha(BRAND, 0.22)}`,
                        }}
                        endIcon={<ArrowForwardRoundedIcon />}
                      >
                        Submit
                      </Button>
                    </Stack>
                  </Stack>
                </Paper>
              </Box>
            </Box>
          </Paper>

          {/* Footer */}
          <Box data-reveal-id="footer" sx={{ ...revealSx("footer", 80), pt: { xs: 4.5, md: 6 } }}>
            <Divider />
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1.25}
              alignItems={{ sm: "center" }}
              justifyContent="space-between"
              sx={{ py: 2.1 }}
            >
              <Typography sx={{ color: alpha("#0f172a", 0.62), fontWeight: 900 }}>
                © {new Date().getFullYear()} SkoolHarbor. All rights reserved.
              </Typography>

              <Stack direction="row" spacing={0.8} alignItems="center" flexWrap="wrap">
                {navItems.map((item) => (
                  <Button
                    key={item.id}
                    onClick={() => onNavClick(item.id)}
                    sx={{
                      textTransform: "none",
                      fontWeight: 950,
                      borderRadius: 999,
                      color: alpha("#0f172a", 0.72),
                      "&:hover": { bgcolor: alpha(BRAND, 0.06), color: BRAND },
                    }}
                  >
                    {item.label}
                  </Button>
                ))}
              </Stack>
            </Stack>
          </Box>
        </Container>
      </Box>

      <Box sx={{ height: 10 }} />
    </Box>
  );
}
