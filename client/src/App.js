// C:\Users\otunb\openacademy\client\src\App.js
import React from "react";
import AppRouter from "./router/AppRouter";
import {
  ThemeProvider,
  CssBaseline,
  GlobalStyles,
  Backdrop,
  Box,
  Typography,
  useTheme,
} from "@mui/material";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";
import WifiOffRoundedIcon from "@mui/icons-material/WifiOffRounded";
import { theme } from "./theme";

/**
 * GLOBAL LOADER COOLDOWN
 * - Hard rule: overlay cannot OPEN more than once every 4 minutes
 * - Applies to:
 *    1) fetch-patched auto loader
 *    2) any manual loader.open()
 *    3) Suspense fallback (also gated)
 */
const LOADER_COOLDOWN_MS = 4 * 60 * 1000; // 4 minutes
let lastLoaderShownAt = 0;

function canShowLoaderNow() {
  const now = Date.now();
  return now - lastLoaderShownAt >= LOADER_COOLDOWN_MS;
}
function markLoaderShownNow() {
  lastLoaderShownAt = Date.now();
}

/**
 * GLOBAL LOADER STORE
 */
const subs = new Set();
let state = {
  open: false,
  text: "Loading...",
  mode: "loading", // "loading" | "stuck"
};

function notify(next) {
  state = next;
  subs.forEach((fn) => fn(state));
}

const loader = {
  getState: () => state,
  subscribe(fn) {
    subs.add(fn);
    fn(state);
    return () => subs.delete(fn);
  },
  set(next) {
    notify({ ...state, ...next });
  },

  // ✅ cooldown-protected open
  open(text = "Loading...") {
    // if already open, keep it open (do not re-trigger)
    if (state.open) return;

    // hard cooldown: do nothing if within 4 minutes since last open
    if (!canShowLoaderNow()) return;

    markLoaderShownNow();
    notify({ open: true, text, mode: "loading" });
  },

  // stuck only makes sense if it's already open
  stuck(text = "Still loading…") {
    if (!state.open) return;
    notify({ open: true, text, mode: "stuck" });
  },

  close() {
    notify({ ...state, open: false, mode: "loading" });
  },
};

// Optional: expose for debugging/manual use anywhere
if (typeof window !== "undefined") window.__appLoading = loader;

/**
 * Premium loader overlay with school building icon + ring rotating around it.
 */
function GlobalLoader({ open, text, mode }) {
  const t = useTheme();
  const isStuck = mode === "stuck";

  return (
    <Backdrop
      open={!!open}
      sx={{
        zIndex: (z) => z.zIndex.modal + 2000,
        color: t.palette.text.primary,
        background:
          "radial-gradient(1200px 800px at 18% 10%, rgba(124, 58, 237, 0.12), transparent 60%)," +
          "radial-gradient(900px 700px at 78% 32%, rgba(37, 99, 235, 0.12), transparent 55%)," +
          "rgba(248, 250, 252, 0.72)",
        backdropFilter: "blur(10px) saturate(140%)",
      }}
    >
      <Box
        sx={{
          width: "min(560px, calc(100vw - 48px))",
          borderRadius: 4,
          p: 2.75,
          border: "1px solid rgba(15, 23, 42, 0.10)",
          boxShadow: "0 18px 48px rgba(15, 23, 42, 0.14)",
          bgcolor: "rgba(255,255,255,0.88)",
          display: "flex",
          flexDirection: "column",
          gap: 1.35,
          alignItems: "center",
        }}
      >
        {/* Brand row */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Box
            sx={{
              width: 10,
              height: 10,
              borderRadius: 999,
              bgcolor: t.palette.primary.main,
              boxShadow: "0 0 0 6px rgba(37, 99, 235, 0.10)",
            }}
          />
          <Typography
            sx={{
              fontWeight: 850,
              letterSpacing: "-0.02em",
              color: t.palette.text.primary,
            }}
          >
            SkoolHarbor
          </Typography>
        </Box>

        {/* Icon + rotating ring around it */}
        <Box
          sx={{
            mt: 0.25,
            width: 84,
            height: 84,
            position: "relative",
            display: "grid",
            placeItems: "center",
            borderRadius: 999,
            border: "1px solid rgba(15, 23, 42, 0.10)",
            background:
              "linear-gradient(180deg, rgba(255,255,255,0.92), rgba(241,245,249,0.88))",
            overflow: "hidden",
          }}
        >
          {/* soft inner glow */}
          <Box
            sx={{
              position: "absolute",
              inset: 0,
              background:
                "radial-gradient(closest-side, rgba(37,99,235,0.12), transparent 65%)",
            }}
          />

          {/* rotating ring */}
          <Box
            sx={{
              position: "absolute",
              inset: 7,
              borderRadius: 999,
              border: "3px solid rgba(15, 23, 42, 0.10)",
              borderTopColor: t.palette.primary.main,
              borderRightColor: "rgba(124, 58, 237, 0.35)",
              animation: isStuck
                ? "oaPulse 1300ms ease-in-out infinite"
                : "oaSpin 900ms linear infinite",
              opacity: isStuck ? 0.95 : 1,
            }}
          />

          {/* School building icon (center) */}
          <Box
            sx={{
              width: 48,
              height: 48,
              borderRadius: 999,
              display: "grid",
              placeItems: "center",
              bgcolor: "rgba(255,255,255,0.88)",
              border: "1px solid rgba(15, 23, 42, 0.10)",
              boxShadow: "0 1px 2px rgba(15, 23, 42, 0.06)",
              position: "relative",
            }}
          >
            <SchoolRoundedIcon sx={{ fontSize: 28, color: t.palette.primary.main }} />
          </Box>

          {/* keyframes */}
          <style>
            {`
              @keyframes oaSpin {
                from { transform: rotate(0deg); }
                to { transform: rotate(360deg); }
              }
              @keyframes oaPulse {
                0% { transform: scale(1); }
                50% { transform: scale(1.035); }
                100% { transform: scale(1); }
              }
            `}
          </style>
        </Box>

        <Typography
          variant="body2"
          sx={{
            mt: 0.1,
            color: t.palette.text.secondary,
            fontWeight: 650,
            letterSpacing: "-0.005em",
            textAlign: "center",
            maxWidth: 520,
          }}
        >
          {text}
        </Typography>

        {isStuck && (
          <Box
            sx={{
              mt: 0.3,
              display: "flex",
              alignItems: "center",
              gap: 0.75,
              color: "rgba(71, 85, 105, 0.95)",
            }}
          >
            <WifiOffRoundedIcon sx={{ fontSize: 18, color: "rgba(71, 85, 105, 0.9)" }} />
            <Typography variant="caption" sx={{ fontWeight: 650, letterSpacing: "-0.005em" }}>
              Network seems slow — continuing automatically…
            </Typography>
          </Box>
        )}
      </Box>
    </Backdrop>
  );
}

/**
 * Suspense fallback that respects the same 4-minute cooldown.
 * If within cooldown window, renders nothing (no overlay).
 */
function CooldownSuspenseFallback() {
  if (!canShowLoaderNow()) return null;
  // Mark as shown so fetches right after won't also pop it again.
  markLoaderShownNow();
  return <GlobalLoader open text="Loading page…" mode="loading" />;
}

/**
 * Patch window.fetch once (AUTO global loader)
 * - The loader.open() call is already cooldown protected (4 minutes)
 */
function useGlobalFetchLoader() {
  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.fetch !== "function") return;

    const originalFetch = window.fetch;

    let pending = 0;
    const inflight = new Map(); // id -> { url, method, startedAt }
    let seq = 0;

    let showTimer = null;
    let hideTimer = null;

    let shownAt = 0;
    let lastRequestAt = 0;

    // UX tuning (still useful even with cooldown, for the one time it shows)
    const SHOW_DELAY_MS = 200;
    const MIN_VISIBLE_MS = 700;
    const QUIET_WINDOW_MS = 450;

    // Never-hang tuning
    const STUCK_MODE_MS = 6000;
    const MAX_BLOCK_MS = 12000;

    let stuckTimer = null;
    let maxBlockTimer = null;

    const IGNORE_URL_CONTAINS = [
      "/health",
      "/metrics",
      "/ping",
      "/notifications",
      "/analytics",
      "/log",
      "sockjs",
      "hot-update",
      "webpack",
      "react-refresh",
      "/__webpack",
      "chrome-extension://",
    ];

    const API_BASE = (process.env.REACT_APP_API_URL || "").trim();

    const shouldIgnore = (url, init) => {
      if (!url) return true;

      const headers = init?.headers;
      const skipHeader =
        (typeof headers?.get === "function" && headers.get("x-skip-global-loader") === "1") ||
        (headers && typeof headers === "object" && headers["x-skip-global-loader"] === "1");

      if (skipHeader) return true;

      const urlStr = String(url);

      if (API_BASE && !urlStr.startsWith(API_BASE)) return true;

      return IGNORE_URL_CONTAINS.some((s) => urlStr.includes(s));
    };

    const clearTimers = () => {
      if (showTimer) clearTimeout(showTimer);
      if (hideTimer) clearTimeout(hideTimer);
      if (stuckTimer) clearTimeout(stuckTimer);
      if (maxBlockTimer) clearTimeout(maxBlockTimer);
      showTimer = hideTimer = stuckTimer = maxBlockTimer = null;
    };

    const armNeverHangTimers = () => {
      if (stuckTimer || maxBlockTimer) return;

      stuckTimer = window.setTimeout(() => {
        if (loader.getState().open) loader.stuck("Still loading…");
      }, STUCK_MODE_MS);

      maxBlockTimer = window.setTimeout(() => {
        if (loader.getState().open) loader.close();
      }, MAX_BLOCK_MS);
    };

    const scheduleShow = (text) => {
      if (loader.getState().open) return;
      if (showTimer) return;

      showTimer = window.setTimeout(() => {
        showTimer = null;
        shownAt = Date.now();

        // ✅ loader.open is cooldown-protected (4 minutes)
        loader.open(text || "Loading...");
        if (loader.getState().open) armNeverHangTimers(); // only arm if it actually opened
      }, SHOW_DELAY_MS);
    };

    const scheduleHide = () => {
      if (pending > 0) return;

      const now = Date.now();
      const quietFor = now - lastRequestAt;
      const needQuiet = Math.max(0, QUIET_WINDOW_MS - quietFor);

      const visibleFor = now - shownAt;
      const needMinVisible = loader.getState().open ? Math.max(0, MIN_VISIBLE_MS - visibleFor) : 0;

      const wait = Math.max(needQuiet, needMinVisible);

      if (hideTimer) return;
      hideTimer = window.setTimeout(() => {
        hideTimer = null;
        if (pending === 0) {
          loader.close();
          clearTimers();
        }
      }, wait);
    };

    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input?.url;
      const method = (
        init?.method ||
        (typeof input !== "string" ? input?.method : "GET") ||
        "GET"
      ).toUpperCase();

      const ignore = shouldIgnore(url, init);
      let id = null;

      if (!ignore) {
        id = ++seq;
        pending += 1;
        lastRequestAt = Date.now();
        inflight.set(id, { url: String(url), method, startedAt: Date.now() });

        if (hideTimer) {
          clearTimeout(hideTimer);
          hideTimer = null;
        }

        scheduleShow(loader.getState().text || "Loading...");
      }

      try {
        return await originalFetch(input, init);
      } finally {
        if (!ignore && id != null) {
          inflight.delete(id);
          pending = Math.max(0, pending - 1);
          if (pending === 0) scheduleHide();
        }
      }
    };

    return () => {
      window.fetch = originalFetch;
      clearTimers();
    };
  }, []);
}

function AppShell() {
  const [loading, setLoading] = React.useState(loader.getState());

  useGlobalFetchLoader();
  React.useEffect(() => loader.subscribe(setLoading), []);

  return (
    <>
      <React.Suspense fallback={<CooldownSuspenseFallback />}>
        <AppRouter />
      </React.Suspense>

      <GlobalLoader open={loading.open} text={loading.text} mode={loading.mode} />
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <GlobalStyles
        styles={{
          body: {
            backgroundColor: theme.palette.background.default,
          },
        }}
      />
      <AppShell />
    </ThemeProvider>
  );
}
