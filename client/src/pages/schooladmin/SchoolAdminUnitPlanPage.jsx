// C:\Users\otunb\openacademy\client\src\pages\schooladmin\SchoolAdminUnitPlanPage.jsx
import React from "react";
import { useAuth } from "react-oidc-context";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  Box,
  Paper,
  Stack,
  Typography,
  Button,
  TextField,
  Divider,
  CircularProgress,
  Chip,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Breadcrumbs,
  Link,
  IconButton,
  MenuItem,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SaveIcon from "@mui/icons-material/Save";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import TuneIcon from "@mui/icons-material/Tune";
import TrackChangesIcon from "@mui/icons-material/TrackChanges";
import PsychologyIcon from "@mui/icons-material/Psychology";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import ExtensionIcon from "@mui/icons-material/Extension";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import ChatIcon from "@mui/icons-material/Chat";
import DeleteIcon from "@mui/icons-material/Delete";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";

import TeacherTopBar from "../../components/TeacherTopBar";
import TeacherSidebar from "../../components/TeacherSidebar";

const BRAND_NAME = "SkoolHarbor";
const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

/* =========================
   DEBUG HELPERS
   ========================= */
function nowIso() {
  try {
    return new Date().toISOString();
  } catch {
    return String(Date.now());
  }
}

function redactToken(tok) {
  if (!tok) return "";
  const s = String(tok);
  if (s.length <= 18) return `${s.slice(0, 3)}...${s.slice(-3)}`;
  return `${s.slice(0, 8)}...${s.slice(-8)}`;
}

function safeJsonParse(str) {
  try {
    return JSON.parse(str);
  } catch {
    return null;
  }
}

async function readBodySafe(res) {
  const text = await res.text();
  if (!text) return { text: "", json: null, isHtml: false };
  const trimmed = text.trim();
  const isHtml =
    trimmed.startsWith("<!DOCTYPE") ||
    trimmed.startsWith("<html") ||
    trimmed.startsWith("<head") ||
    trimmed.startsWith("<body") ||
    trimmed.startsWith("<div") ||
    trimmed.startsWith("<");
  const json = isHtml ? null : safeJsonParse(text);
  return { text, json, isHtml };
}

function prettyEndpointHint(endpoint) {
  try {
    const u = new URL(endpoint);
    return `${u.origin}${u.pathname}${u.search || ""}`;
  } catch {
    return endpoint;
  }
}

/* =========================
   ✅ BULLET LIST HELPERS (type/paste -> bullets show instantly)
   - UI shows: "• item"
   - Stored arrays stay clean: ["item"]
   ========================= */
const BULLET_PREFIX_RE =
  /^(?:\u2022|\u00B7|\u25CF|\u25E6|\u2219|\u25AA|\u25AB|\u2013|\u2014|\*|-)\s*/u;

function stripBulletPrefix(line) {
  const s = String(line || "").trim();
  if (!s) return "";
  return s.replace(BULLET_PREFIX_RE, "").trim();
}

function splitBulletLines(s) {
  return String(s || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((x) => stripBulletPrefix(x))
    .map((x) => x.trim())
    .filter(Boolean);
}

function joinBulletLines(arr) {
  if (!Array.isArray(arr)) return "";
  const items = arr
    .map((x) => stripBulletPrefix(x))
    .map((x) => String(x || "").trim())
    .filter(Boolean);

  if (items.length === 0) return "";
  return `• ${items.join("\n• ")}`;
}

function normalizeYearLevel(v) {
  const s = String(v || "").trim();
  if (!s) return null;

  let m = /^G\s*(\d+)$/i.exec(s);
  if (m) return m[1];

  m = /^Year\s*(\d+)$/i.exec(s);
  if (m) return m[1];

  m = /^Grade\s*(\d+)$/i.exec(s);
  if (m) return m[1];

  return s;
}

/**
 * ✅ FIX: do NOT split on internal hyphens inside subject codes like "NERDC-MATH" or "MATH-0580".
 * Only split on separators that have spaces around them: " - ", " – ", " — ", " : ".
 */
function parseSubjectCodeFromName(name) {
  if (!name) return null;
  const s = String(name).trim();
  if (!s) return null;

  const parts = s
    .split(/\s+[-–—:]\s+/)
    .map((x) => x.trim())
    .filter(Boolean);

  if (parts.length >= 2) return parts[parts.length - 1];
  return null;
}

function computeAcademicYearFromYear(startYear) {
  const y = Number(startYear);
  if (!Number.isFinite(y)) return "";
  return `${y}/${y + 1}`;
}

function emptyPlan() {
  return {
    title: "",
    academic_year: "",
    term_number: "",
    start_date: "",
    end_date: "",
    overview: "",
    unit_objectives: [],
    key_concepts: [],
    related_concepts: [],
    global_context: "",
    statement_of_inquiry: "",
    inquiry_questions: { factual: [], conceptual: [], debatable: [] },
    learning_experiences: [],
    resources: [],
    differentiation: "",
    planned_assessments: [],
    reflections: { before: "", during: "", after: "" },
    selections: [], // [{ standard_code, strand_codes: [] }]
  };
}

/* =========================
   PDF: fetch presigned S3 URL (teacher-saved PDF)
   ========================= */
async function openPdfViaPresign({
  token,
  auth,
  navigate,
  onError,
  unitId,
  debugLabel = "SchoolAdminUnitPlanPage",
}) {
  const endpoint = `${API_BASE}/schooladmin/units/${unitId}/pdf?json=1`;

  // eslint-disable-next-line no-console
  console.log(`[${debugLabel}][openPdfViaPresign] start`, {
    at: nowIso(),
    endpoint: prettyEndpointHint(endpoint),
    unitId,
    hasToken: !!token,
    tokenLen: token ? String(token).length : 0,
    tokenPreview: redactToken(token),
  });

  let res;
  try {
    res = await fetch(endpoint, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(`[${debugLabel}][openPdfViaPresign] fetch threw`, {
      at: nowIso(),
      endpoint: prettyEndpointHint(endpoint),
      message: e?.message,
      name: e?.name,
    });
    if (typeof onError === "function")
      onError(
        `PDF request failed to send.\n\nEndpoint: ${endpoint}\n\n${e?.message || e}`
      );
    return;
  }

  const { json, isHtml, text } = await readBodySafe(res);

  // eslint-disable-next-line no-console
  console.log(`[${debugLabel}][openPdfViaPresign] response`, {
    at: nowIso(),
    status: res.status,
    ok: res.ok,
    contentType: res.headers.get("content-type"),
    isHtml,
    hasJson: !!json,
    jsonKeys: json ? Object.keys(json) : [],
    textPreview: (text || "").slice(0, 220),
  });

  if (!res.ok) {
    const msgFromJson = json && (json.error || json.message);
    const msg =
      msgFromJson ||
      (isHtml
        ? `PDF endpoint returned HTML. Status ${res.status}.`
        : `PDF fetch failed (${res.status}).`);

    if (res.status === 401 || res.status === 403) {
      if (typeof onError === "function") onError("Session expired. Please login again.");
      try {
        if (auth?.removeUser) await auth.removeUser();
      } catch (_) {}
      navigate("/login", { replace: true });
      return;
    }

    if (typeof onError === "function")
      onError(`${msg}\n\nEndpoint: ${endpoint}\n\n${text || ""}`);
    return;
  }

  if (!json?.url) {
    // eslint-disable-next-line no-console
    console.error(`[${debugLabel}][openPdfViaPresign] missing url`, { json });
    if (typeof onError === "function") onError("PDF response missing 'url'.");
    return;
  }

  // eslint-disable-next-line no-console
  console.log(`[${debugLabel}][openPdfViaPresign] opening url`, {
    at: nowIso(),
    urlPreview: String(json.url).slice(0, 140),
  });

  window.open(json.url, "_blank", "noopener,noreferrer");
}

/* =========================
   API helpers (SchoolAdmin-first, Teacher fallback)
   ========================= */
async function apiJson(token, path, { method = "GET", body } = {}) {
  const endpoint = `${API_BASE}${path}`;
  const res = await fetch(endpoint, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const { json, text, isHtml } = await readBodySafe(res);
  if (!res.ok) {
    const msg =
      (json && (json.error || json.message)) ||
      (isHtml ? `Server returned HTML (${res.status})` : `Request failed (${res.status})`);
    const err = new Error(msg);
    err.status = res.status;
    err.payload = json || text;
    throw err;
  }
  return json;
}

async function tryApiJson(token, paths) {
  let lastErr = null;
  for (const p of paths) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await apiJson(token, p.path, p.opts || {});
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("Request failed");
}

/* =========================
   PAGE
   ========================= */
export default function SchoolAdminUnitPlanPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // IMPORTANT: mounted at /schooladmin/units/:unitId (NOT :sectionId/:unitId)
  const { unitId } = useParams();

  // sectionId comes from query string (?sectionId=...)
  const sectionIdFromQuery = React.useMemo(() => {
    const sp = new URLSearchParams(location.search || "");
    return sp.get("sectionId") || "";
  }, [location.search]);

  const token = auth?.user?.id_token;
  const authHeaders = React.useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : null),
    [token]
  );

  const debugLabel = "SchoolAdminUnitPlanPage";

  // App user snapshot (same pattern as teacher)
  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "School Admin";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  // Sidebar mobile
  const [sidebarMobileOpen, setSidebarMobileOpen] = React.useState(false);

  // Optional sidebar “classes” list: try schooladmin sections; fallback teacher classes
  const [classes, setClasses] = React.useState([]);
  const [classesLoading, setClassesLoading] = React.useState(false);
  const [classesError, setClassesError] = React.useState("");

  // Section detail (for subtitle + subject hints)
  const [classDetail, setClassDetail] = React.useState(null);
  const [classDetailLoading, setClassDetailLoading] = React.useState(false);
  const [classDetailError, setClassDetailError] = React.useState("");

  const selectedSection =
    classDetail?.section || classDetail?.item || classDetail?.class || null;

  // Unit plan
  const [loadingPlan, setLoadingPlan] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [savingError, setSavingError] = React.useState("");
  const [lastSavedAt, setLastSavedAt] = React.useState(null);

  const [plan, setPlan] = React.useState(() => emptyPlan());

  // ============ Sections (UI nav) ============
  const sections = React.useMemo(
    () => [
      { id: "basics", label: "Unit Basics", icon: <TuneIcon fontSize="small" /> },
      {
        id: "standards",
        label: "Standards & Strands",
        icon: <AutoStoriesIcon fontSize="small" />,
      },
      {
        id: "objectives",
        label: "Objectives & Concepts",
        icon: <TrackChangesIcon fontSize="small" />,
      },
      { id: "inquiry", label: "Inquiry", icon: <HelpOutlineIcon fontSize="small" /> },
      {
        id: "experiences",
        label: "Learning Experiences",
        icon: <ExtensionIcon fontSize="small" />,
      },
      {
        id: "resources",
        label: "Resources & Differentiation",
        icon: <MenuBookIcon fontSize="small" />,
      },
      {
        id: "assessments",
        label: "Planned Assessments",
        icon: <FactCheckIcon fontSize="small" />,
      },
      { id: "reflection", label: "Reflections", icon: <ChatIcon fontSize="small" /> },
    ],
    []
  );

  const [activeSectionId, setActiveSectionId] = React.useState("basics");

  const refs = React.useMemo(() => {
    const r = {};
    sections.forEach((s) => {
      r[s.id] = React.createRef();
    });
    return r;
  }, [sections]);

  const scrollToSection = (id) => {
    const ref = refs?.[id];
    if (ref?.current) {
      ref.current.scrollIntoView({ behavior: "smooth", block: "start" });
      setActiveSectionId(id);
      try {
        window.history.replaceState(null, "", `#${id}`);
      } catch (_) {}
    }
  };

  // Restore anchor
  React.useEffect(() => {
    const hash = String(window.location.hash || "").replace("#", "");
    const target = hash && refs?.[hash]?.current ? hash : activeSectionId;

    const t = setTimeout(() => {
      const node = refs?.[target]?.current;
      if (node) node.scrollIntoView({ behavior: "auto", block: "start" });
    }, 50);

    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refs]);

  // ============ Academic year autofill (only if empty) ============
  React.useEffect(() => {
    setPlan((prev) => {
      const existing = String(prev?.academic_year || "").trim();
      if (existing) return prev;

      const fromSection = String(selectedSection?.academic_year || "").trim();
      if (fromSection) return { ...prev, academic_year: fromSection };

      const nowYear = new Date().getFullYear();
      const computed = computeAcademicYearFromYear(nowYear);
      return computed ? { ...prev, academic_year: computed } : prev;
    });
  }, [selectedSection?.academic_year]);

  // ============ Fetch sections/classes for sidebar ============
  React.useEffect(() => {
    if (!authHeaders) return;

    let alive = true;
    (async () => {
      try {
        setClassesLoading(true);
        setClassesError("");

        // try schooladmin sections, fallback teacher classes
        const data = await tryApiJson(token, [
          { path: "/schooladmin/sections" },
          { path: "/teacher/classes" },
        ]);

        const items = Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : [];
        if (!alive) return;
        setClasses(items);
      } catch (e) {
        if (!alive) return;
        setClassesError(e?.message || "Failed to load sections/classes");
      } finally {
        if (!alive) return;
        setClassesLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [authHeaders, token]);

  // ============ Fetch section detail (for subtitle + hints) ============
  React.useEffect(() => {
    if (!authHeaders) return;
    if (!sectionIdFromQuery) {
      setClassDetail(null);
      return;
    }

    let alive = true;
    (async () => {
      try {
        setClassDetailLoading(true);
        setClassDetailError("");

        const data = await tryApiJson(token, [
          { path: `/schooladmin/sections/${encodeURIComponent(sectionIdFromQuery)}` },
          { path: `/teacher/classes/${encodeURIComponent(sectionIdFromQuery)}` },
        ]);

        if (!alive) return;
        setClassDetail(data);
      } catch (e) {
        if (!alive) return;
        setClassDetailError(e?.message || "Failed to load section detail");
      } finally {
        if (!alive) return;
        setClassDetailLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [authHeaders, token, sectionIdFromQuery]);

  // ============ Subject hints (same logic as teacher) ============
  const deriveSubjectHints = React.useCallback((sec) => {
    const subjectId =
      sec?.class_subject_id ??
      sec?.classSubjectId ??
      sec?.subject_id ??
      sec?.subjectId ??
      sec?.school_subject_id ??
      sec?.schoolSubjectId ??
      sec?.subject?.subject_id ??
      sec?.subject?.id ??
      sec?.subject?.subjectId ??
      null;

    const yearLevelRaw = sec?.year_level ?? sec?.yearLevel ?? sec?.level ?? sec?.grade_level ?? null;

    const curriculumName =
      sec?.curriculum_name ??
      sec?.curriculumName ??
      sec?.curriculum?.name ??
      sec?.curriculum?.curriculum_name ??
      null;

    const rawName =
      sec?.subject_name ??
      sec?.subjectName ??
      sec?.subject?.name ??
      sec?.class_name ??
      sec?.className ??
      sec?.section_name ??
      sec?.sectionName ??
      null;

    const rawCode = sec?.subject_code ?? sec?.subjectCode ?? sec?.subject?.code ?? sec?.code ?? null;

    const parsedCode = rawName ? parseSubjectCodeFromName(rawName) : null;

    return {
      subjectId,
      subjectCode: parsedCode || rawCode || null,
      subjectName: rawName || (rawCode ? rawCode : null),
      yearLevel: yearLevelRaw,
      curriculumName,
    };
  }, []);

  const { subjectId, subjectCode, subjectName, curriculumName, yearLevel } = React.useMemo(
    () => deriveSubjectHints(selectedSection),
    [deriveSubjectHints, selectedSection]
  );

  const normalizedLevel = React.useMemo(() => normalizeYearLevel(yearLevel), [yearLevel]);

  // (kept for future use / consistency)
  void subjectId;
  void normalizedLevel;

  // ============ Load unit detail (SchoolAdmin) ============
  React.useEffect(() => {
    if (!authHeaders) return;
    if (!unitId) return;

    let alive = true;
    (async () => {
      try {
        setLoadingPlan(true);
        setSavingError("");

        const data = await apiJson(token, `/schooladmin/units/${encodeURIComponent(unitId)}`);

        const u = data?.unit || {};
        const linked = Array.isArray(data?.standards) ? data.standards : [];

        // selections from linked rows
        const byStd = new Map();
        for (const row of linked) {
          const sc = row?.standard_code;
          if (!sc) continue;
          if (!byStd.has(sc)) byStd.set(sc, new Set());
          if (row?.strand_code) byStd.get(sc).add(row.strand_code);
        }

        const selections = Array.from(byStd.entries()).map(([standard_code, set]) => ({
          standard_code,
          strand_codes: Array.from(set.values()),
        }));

        if (!alive) return;

        setPlan((prev) => {
          // preserve any already-loaded plan title if user typed quickly
          const keepTitle =
            prev && String(prev.title || "").trim().length > 0 && String(u.title || "").trim().length === 0;

          return {
            title: keepTitle ? prev.title : u.title || "",
            academic_year: u.academic_year || "",
            term_number: u.term_number ?? "",
            start_date: u.start_date ? String(u.start_date).slice(0, 10) : "",
            end_date: u.end_date ? String(u.end_date).slice(0, 10) : "",
            overview: u.overview || "",
            unit_objectives: u.unit_objectives || [],
            key_concepts: u.key_concepts || [],
            related_concepts: u.related_concepts || [],
            global_context: u.global_context || "",
            statement_of_inquiry: u.statement_of_inquiry || "",
            inquiry_questions: u.inquiry_questions || { factual: [], conceptual: [], debatable: [] },
            learning_experiences: u.learning_experiences || [],
            resources: u.resources || [],
            differentiation: u.differentiation || "",
            planned_assessments: u.planned_assessments || [],
            reflections: u.reflections || { before: "", during: "", after: "" },
            selections,
          };
        });
      } catch (e) {
        if (!alive) return;
        if (e?.status === 401 || e?.status === 403) {
          setSavingError("Session expired. Please login again.");
          try {
            if (auth?.removeUser) await auth.removeUser();
          } catch (_) {}
          navigate("/login", { replace: true });
          return;
        }
        setSavingError(e?.message || "Failed to load unit plan");
      } finally {
        if (!alive) return;
        setLoadingPlan(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [authHeaders, token, unitId, auth, navigate]);

  // For sidebar chips (read-only from teacher selections)
  const selectedStandardCodes = React.useMemo(
    () => (plan.selections || []).map((s) => s.standard_code).filter(Boolean),
    [plan.selections]
  );

  const selectedStrandCodesFlat = React.useMemo(() => {
    return (plan.selections || [])
      .flatMap((s) => (Array.isArray(s?.strand_codes) ? s.strand_codes : []))
      .filter(Boolean);
  }, [plan.selections]);

  // ============ Back behavior (SchoolAdmin) ============
  const handleBack = () => {
    if (sectionIdFromQuery) {
      navigate(`/schooladmin/sections/${encodeURIComponent(sectionIdFromQuery)}/overview`);
      return;
    }
    navigate("/schooladmin/sections");
  };

  // ============ Save / Delete (SchoolAdmin) ============
  const handleSave = async ({ closeAfter } = {}) => {
    if (!token) {
      setSavingError("Missing auth token. Please login again.");
      navigate("/login", { replace: true });
      return;
    }

    if (!plan.title || plan.title.trim().length === 0) {
      setSavingError("Please enter a unit title.");
      return;
    }

    setSavingError("");
    setSaving(true);

    const payload = {
      ...plan,
      term_number: plan.term_number ? parseInt(String(plan.term_number), 10) : null,
      unit_objectives: Array.isArray(plan.unit_objectives) ? plan.unit_objectives : [],
      key_concepts: Array.isArray(plan.key_concepts) ? plan.key_concepts : [],
      related_concepts: Array.isArray(plan.related_concepts) ? plan.related_concepts : [],
      inquiry_questions: plan.inquiry_questions || { factual: [], conceptual: [], debatable: [] },
      learning_experiences: Array.isArray(plan.learning_experiences) ? plan.learning_experiences : [],
      resources: Array.isArray(plan.resources) ? plan.resources : [],
      planned_assessments: Array.isArray(plan.planned_assessments) ? plan.planned_assessments : [],
      reflections: plan.reflections || { before: "", during: "", after: "" },
      // IMPORTANT: keep selections intact (even though read-only UI)
      selections: (plan.selections || [])
        .map((s) => ({
          standard_code: s?.standard_code ? String(s.standard_code).trim() : null,
          strand_codes: Array.isArray(s?.strand_codes)
            ? s.strand_codes.map((x) => String(x).trim()).filter(Boolean)
            : [],
        }))
        .filter((s) => !!s.standard_code),
    };

    try {
      await apiJson(token, `/schooladmin/units/${encodeURIComponent(unitId)}`, {
        method: "PUT",
        body: payload,
      });

      const now = Date.now();
      setLastSavedAt(now);

      if (closeAfter) handleBack();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("Save unit plan failed:", e);
      if (e?.status === 401 || e?.status === 403) {
        setSavingError("Session expired. Please login again.");
        try {
          if (auth?.removeUser) await auth.removeUser();
        } catch (_) {}
        navigate("/login", { replace: true });
        return;
      }
      setSavingError(e?.message || "Failed to save unit plan");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const ok = window.confirm("Delete this unit plan? This cannot be undone.");
    if (!ok) return;

    setSaving(true);
    setSavingError("");
    try {
      await apiJson(token, `/schooladmin/units/${encodeURIComponent(unitId)}`, {
        method: "DELETE",
      });
      handleBack();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("Delete unit plan failed:", e);
      setSavingError(e?.message || "Failed to delete unit plan");
    } finally {
      setSaving(false);
    }
  };

  // ============ Export PDF (teacher-saved PDF from S3) ============
  const handleExportPdf = async () => {
    if (!token) {
      setSavingError("Missing auth token. Please login again.");
      navigate("/login", { replace: true });
      return;
    }
    if (!unitId) {
      setSavingError("Missing unitId in route.");
      return;
    }

    await openPdfViaPresign({
      token,
      auth,
      navigate,
      onError: setSavingError,
      unitId,
      debugLabel,
    });
  };

  // ============ Header / subtitle ============
  const sectionLabel = selectedSection?.subject_name
    ? `${selectedSection.subject_name} (${selectedSection.class_name || "Class"})`
    : selectedSection?.class_name || selectedSection?.section_name || "Class";

  const headerSubtitle = selectedSection
    ? `${sectionLabel}${selectedSection.year_level ? ` • Year ${selectedSection.year_level}` : ""}`
    : "Unit Planning";

  const lastSavedLabel = lastSavedAt
    ? new Date(lastSavedAt).toLocaleString(undefined, { hour: "2-digit", minute: "2-digit" })
    : null;

  // For sidebar chips
  const plannerChips = React.useMemo(
    () => [`${selectedStandardCodes.length} standards`, `${selectedStrandCodesFlat.length} strands`],
    [selectedStandardCodes.length, selectedStrandCodesFlat.length]
  );

  // ============ TeacherTopBar logout (re-used) ============
  const handleLogout = async () => {
    const clientId = "20ona6d57d8e8u12bluk4thfhl";
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain = "https://af-south-1iz8novkik.auth.af-south-1.amazoncognito.com";

    try {
      localStorage.removeItem("app_user");

      if (auth && typeof auth.removeUser === "function") {
        await auth.removeUser();
      } else {
        try {
          const prefix = "oidc.user:";
          Object.keys(sessionStorage).forEach((key) => {
            if (key.startsWith(prefix)) sessionStorage.removeItem(key);
          });
          Object.keys(localStorage).forEach((key) => {
            if (key.startsWith(prefix)) localStorage.removeItem(key);
          });
        } catch (e) {
          // eslint-disable-next-line no-console
          console.warn("Failed to clear OIDC storage", e);
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("Error during local logout:", err);
    } finally {
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (t) => t.palette.grey[50],
      }}
    >
      {/* Re-use TeacherTopBar to match design exactly */}
      <TeacherTopBar
        brandName={BRAND_NAME}
        school={school}
        fullName={fullName}
        roleLabel="School Admin"
        upcomingCount={0}
        avatarUrl={appUser?.avatar_url || ""}
        uploadingAvatar={false}
        fileInputRef={{ current: null }}
        onAvatarClick={() => {}}
        onAvatarSelected={() => {}}
        onLogout={handleLogout}
        onCalendarClick={() => navigate("/schooladmin/dashboard")}
        sidebarMobileOpen={sidebarMobileOpen}
        onToggleSidebar={() => setSidebarMobileOpen((prev) => !prev)}
      />

      <Toolbar />

      <Box sx={{ flexGrow: 1, display: "flex", alignItems: "stretch", pb: 3 }}>
        {/* Re-use TeacherSidebar to keep the exact layout; wire to SchoolAdmin routes */}
        <TeacherSidebar
          activeView="units"
          onViewChange={(view) => {
            switch (view) {
              case "classes":
                navigate("/schooladmin/sections");
                break;
              case "timetable":
                navigate("/schooladmin/timetable");
                break;
              case "attendance":
                navigate("/schooladmin/attendance");
                break;
              case "units":
                navigate("/schooladmin/units");
                break;
              case "calendar":
              case "dashboard":
              default:
                navigate("/schooladmin/dashboard");
                break;
            }
          }}
          selectedClassId={sectionIdFromQuery || null}
          selectedSection={selectedSection}
          classes={classes}
          classesLoading={classesLoading}
          classesError={classesError}
          onSelectClass={(sid) =>
            navigate(`/schooladmin/sections/${encodeURIComponent(sid)}/overview`)
          }
          mobileOpen={sidebarMobileOpen}
          onCloseMobile={() => setSidebarMobileOpen(false)}
        />

        <Box
          sx={{
            flexGrow: 1,
            px: { xs: 2.5, md: 4 },
            pt: { xs: 2, md: 3 },
            pb: 4,
          }}
        >
          <Box sx={{ maxWidth: 1280, mx: "auto" }}>
            {/* Top header (same card style) */}
            <Paper
              elevation={3}
              sx={{
                p: 2.25,
                borderRadius: 3,
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226,232,240,0.9)",
                mb: 2.5,
              }}
            >
              <Stack
                direction={{ xs: "column", md: "row" }}
                spacing={2}
                justifyContent="space-between"
                alignItems={{ xs: "flex-start", md: "center" }}
              >
                <Stack direction="row" spacing={1.25} alignItems="center">
                  <IconButton
                    onClick={handleBack}
                    size="small"
                    sx={{ border: (t) => `1px solid ${t.palette.divider}` }}
                  >
                    <ArrowBackIcon fontSize="small" />
                  </IconButton>

                  <Box>
                    <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.2 }}>
                      Unit Plan
                    </Typography>
                    <Typography variant="body2" sx={{ color: "text.secondary", fontSize: 13 }}>
                      {headerSubtitle}
                    </Typography>
                  </Box>
                </Stack>

                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                  {lastSavedLabel ? (
                    <Chip
                      label={`Saved ${lastSavedLabel}`}
                      size="small"
                      variant="outlined"
                      sx={{ borderRadius: 999 }}
                    />
                  ) : (
                    <Chip label="Ready" size="small" variant="outlined" sx={{ borderRadius: 999 }} />
                  )}

                  <Button
                    variant="outlined"
                    startIcon={<PictureAsPdfIcon />}
                    sx={{ borderRadius: 999, textTransform: "none" }}
                    onClick={handleExportPdf}
                    disabled={saving || loadingPlan}
                  >
                    Export PDF
                  </Button>

                  <Button
                    variant="outlined"
                    color="error"
                    startIcon={<DeleteIcon />}
                    sx={{ borderRadius: 999, textTransform: "none" }}
                    onClick={handleDelete}
                    disabled={saving || loadingPlan}
                  >
                    Delete
                  </Button>

                  <Button
                    variant="outlined"
                    startIcon={<SaveIcon />}
                    sx={{ borderRadius: 999, textTransform: "none" }}
                    onClick={() => handleSave({ closeAfter: false })}
                    disabled={saving || loadingPlan}
                  >
                    {saving ? "Saving…" : "Save"}
                  </Button>

                  <Button
                    variant="contained"
                    startIcon={<SaveIcon />}
                    sx={{ borderRadius: 999, textTransform: "none" }}
                    onClick={() => handleSave({ closeAfter: true })}
                    disabled={saving || loadingPlan}
                  >
                    {saving ? "Saving…" : "Save & Close"}
                  </Button>
                </Stack>
              </Stack>

              <Divider sx={{ my: 1.75 }} />

              <Breadcrumbs aria-label="breadcrumb" sx={{ fontSize: 13 }}>
                <Link
                  underline="hover"
                  color="inherit"
                  onClick={() => navigate("/schooladmin/sections")}
                  sx={{ cursor: "pointer" }}
                >
                  Sections
                </Link>
                <Link
                  underline="hover"
                  color="inherit"
                  onClick={() => navigate("/schooladmin/units")}
                  sx={{ cursor: "pointer" }}
                >
                  Unit Planning
                </Link>
                <Typography color="text.primary" sx={{ fontSize: 13 }}>
                  {plan.title || "Unit"}
                </Typography>
              </Breadcrumbs>

              {savingError ? (
                <Paper
                  elevation={0}
                  sx={{
                    mt: 2,
                    p: 1.25,
                    borderRadius: 2,
                    border: "1px solid rgba(239,68,68,0.35)",
                    bgcolor: "rgba(254,242,242,0.8)",
                  }}
                >
                  <Typography color="error" variant="body2">
                    {savingError}
                  </Typography>
                </Paper>
              ) : null}
            </Paper>

            {(classDetailLoading || loadingPlan) && (
              <Paper
                elevation={3}
                sx={{
                  p: 3,
                  borderRadius: 3,
                  backgroundColor: "#ffffff",
                  border: "1px solid rgba(226,232,240,0.9)",
                }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <CircularProgress size={22} />
                  <Typography variant="body2">
                    {classDetailLoading ? "Loading section…" : "Loading unit plan…"}
                  </Typography>
                </Stack>
              </Paper>
            )}

            {!classDetailLoading && classDetailError && (
              <Paper
                elevation={3}
                sx={{
                  p: 3,
                  borderRadius: 3,
                  backgroundColor: "#ffffff",
                  border: "1px solid rgba(226,232,240,0.9)",
                }}
              >
                <Typography color="error" variant="body2">
                  {classDetailError}
                </Typography>
              </Paper>
            )}

            {!loadingPlan && (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", md: "320px 1fr" },
                  gap: 2.5,
                  alignItems: "start",
                }}
              >
                {/* Left nav (Planner) */}
                <Paper
                  elevation={3}
                  sx={{
                    p: 1.25,
                    borderRadius: 3,
                    backgroundColor: "#ffffff",
                    border: "1px solid rgba(226,232,240,0.9)",
                    position: { md: "sticky" },
                    top: { md: 96 },
                  }}
                >
                  <Stack direction="row" spacing={1.25} alignItems="center" sx={{ px: 1, py: 1 }}>
                    <Box
                      sx={{
                        width: 36,
                        height: 36,
                        borderRadius: 2,
                        bgcolor: "secondary.light",
                        color: "secondary.contrastText",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <PsychologyIcon fontSize="small" />
                    </Box>
                    <Box>
                      <Typography sx={{ fontWeight: 800, fontSize: 13 }}>Planner</Typography>
                      <Typography sx={{ color: "text.secondary", fontSize: 12 }}>
                        {selectedSection?.section_code ? selectedSection.section_code : "Section"}
                        {selectedSection?.year_level ? ` • Year ${selectedSection.year_level}` : ""}
                      </Typography>
                    </Box>
                  </Stack>

                  <Divider sx={{ my: 1 }} />

                  <List dense disablePadding>
                    {sections.map((s) => (
                      <ListItemButton
                        key={s.id}
                        selected={activeSectionId === s.id}
                        onClick={() => scrollToSection(s.id)}
                        sx={{ borderRadius: 2, mx: 0.5, my: 0.25 }}
                      >
                        <ListItemIcon sx={{ minWidth: 34 }}>{s.icon}</ListItemIcon>
                        <ListItemText
                          primary={
                            <Typography sx={{ fontWeight: 700, fontSize: 13 }}>{s.label}</Typography>
                          }
                        />
                      </ListItemButton>
                    ))}
                  </List>

                  <Divider sx={{ my: 1 }} />

                  <Stack direction="row" spacing={1} alignItems="center" sx={{ px: 1, pb: 0.75 }}>
                    <Chip
                      size="small"
                      variant="outlined"
                      label={plannerChips[0]}
                      sx={{ borderRadius: 999 }}
                    />
                    <Chip
                      size="small"
                      variant="outlined"
                      label={plannerChips[1]}
                      sx={{ borderRadius: 999 }}
                    />
                  </Stack>
                </Paper>

                {/* Main content */}
                <Stack spacing={2.5}>
                  {/* Basics */}
                  <Paper
                    ref={refs.basics}
                    elevation={3}
                    sx={{
                      p: 2.25,
                      borderRadius: 3,
                      backgroundColor: "#ffffff",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Typography sx={{ fontWeight: 900, mb: 1 }}>Unit Basics</Typography>

                    <Stack spacing={2} direction={{ xs: "column", md: "row" }}>
                      <TextField
                        label="Unit Title"
                        value={plan.title}
                        onChange={(e) => setPlan((p) => ({ ...p, title: e.target.value }))}
                        placeholder='Example: "Ecosystems & Energy Flow"'
                        helperText="What is this unit called? Keep it short and specific."
                        fullWidth
                      />

                      <TextField
                        label="Academic Year"
                        placeholder={selectedSection?.academic_year || "e.g. 2025/2026"}
                        value={plan.academic_year}
                        onChange={(e) => setPlan((p) => ({ ...p, academic_year: e.target.value }))}
                        helperText="Example: 2025/2026"
                        fullWidth
                      />

                      <TextField
                        select
                        label="Term"
                        value={plan.term_number ?? ""}
                        onChange={(e) => setPlan((p) => ({ ...p, term_number: e.target.value }))}
                        helperText="Select the term this unit is taught in (Term 1, Term 2, or Term 3)."
                        fullWidth
                      >
                        <MenuItem value="1">Term 1</MenuItem>
                        <MenuItem value="2">Term 2</MenuItem>
                        <MenuItem value="3">Term 3</MenuItem>
                      </TextField>
                    </Stack>

                    <Stack spacing={2} direction={{ xs: "column", md: "row" }} sx={{ mt: 2 }}>
                      <TextField
                        label="Start Date"
                        type="date"
                        value={plan.start_date}
                        onChange={(e) => setPlan((p) => ({ ...p, start_date: e.target.value }))}
                        InputLabelProps={{ shrink: true }}
                        helperText="When does the unit start? Example: 2025-09-02"
                        fullWidth
                      />
                      <TextField
                        label="End Date"
                        type="date"
                        value={plan.end_date}
                        onChange={(e) => setPlan((p) => ({ ...p, end_date: e.target.value }))}
                        InputLabelProps={{ shrink: true }}
                        helperText="When does the unit end? Example: 2025-10-11"
                        fullWidth
                      />
                    </Stack>

                    <TextField
                      label="Unit Overview"
                      value={plan.overview}
                      onChange={(e) => setPlan((p) => ({ ...p, overview: e.target.value }))}
                      helperText="Write 2–6 sentences describing the unit purpose, focus, and outcomes."
                      multiline
                      minRows={7}
                      fullWidth
                      sx={{ mt: 2 }}
                    />
                  </Paper>

                  {/* Standards (READ-ONLY for School Admin) */}
                  <Paper
                    ref={refs.standards}
                    elevation={3}
                    sx={{
                      p: 2.25,
                      borderRadius: 3,
                      backgroundColor: "#ffffff",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <AutoStoriesIcon fontSize="small" />
                      <Typography sx={{ fontWeight: 900 }}>Standards & Strands</Typography>

                      <Chip
                        size="small"
                        variant="outlined"
                        label="Read-only (Teacher-selected)"
                        sx={{ borderRadius: 999, ml: "auto" }}
                      />
                    </Stack>

                    <Typography
                      variant="body2"
                      sx={{ color: "text.secondary", fontSize: 13, mb: 1.5 }}
                    >
                      The teacher selects standards and strands in Teacher Workspace. School Admin can
                      view them here.
                    </Typography>

                    {/* If none selected */}
                    {!plan?.selections || plan.selections.length === 0 ? (
                      <Paper
                        elevation={0}
                        sx={{
                          p: 1.5,
                          borderRadius: 2,
                          border: "1px dashed rgba(148,163,184,0.8)",
                          bgcolor: "rgba(248,250,252,0.8)",
                        }}
                      >
                        <Typography variant="body2" sx={{ color: "text.secondary" }}>
                          No standards/strands have been selected for this unit yet.
                        </Typography>
                      </Paper>
                    ) : (
                      <Stack spacing={1.25}>
                        {/* Summary chips */}
                        <Stack direction="row" spacing={1} flexWrap="wrap">
                          <Chip
                            size="small"
                            variant="outlined"
                            label={`${(plan.selections || []).length} standards`}
                            sx={{ borderRadius: 999 }}
                          />
                          <Chip
                            size="small"
                            variant="outlined"
                            label={`${(plan.selections || []).reduce(
                              (acc, s) =>
                                acc +
                                (Array.isArray(s?.strand_codes) ? s.strand_codes.length : 0),
                              0
                            )} strands`}
                            sx={{ borderRadius: 999 }}
                          />
                        </Stack>

                        {/* Grouped display */}
                        {(plan.selections || [])
                          .filter((s) => s?.standard_code)
                          .map((sel) => {
                            const sc = String(sel.standard_code).trim();
                            const strandCodes = Array.isArray(sel?.strand_codes)
                              ? sel.strand_codes.filter(Boolean)
                              : [];

                            return (
                              <Paper
                                key={sc}
                                elevation={0}
                                sx={{
                                  p: 1.5,
                                  borderRadius: 2,
                                  border: "1px solid rgba(226,232,240,0.9)",
                                  bgcolor: "rgba(248,250,252,0.7)",
                                }}
                              >
                                <Stack spacing={1}>
                                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                                    <Chip
                                      size="small"
                                      label={sc}
                                      sx={{ borderRadius: 999, fontWeight: 800 }}
                                    />
                                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                      Standard
                                    </Typography>
                                  </Stack>

                                  <Box>
                                    <Typography
                                      variant="caption"
                                      sx={{
                                        color: "text.secondary",
                                        display: "block",
                                        mb: 0.75,
                                      }}
                                    >
                                      Strands / Topics
                                    </Typography>

                                    {strandCodes.length === 0 ? (
                                      <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                        None selected.
                                      </Typography>
                                    ) : (
                                      <Stack direction="row" spacing={1} flexWrap="wrap">
                                        {strandCodes.map((code) => (
                                          <Chip
                                            key={`${sc}|||${code}`}
                                            size="small"
                                            variant="outlined"
                                            label={code}
                                            sx={{ borderRadius: 999 }}
                                          />
                                        ))}
                                      </Stack>
                                    )}
                                  </Box>
                                </Stack>
                              </Paper>
                            );
                          })}
                      </Stack>
                    )}

                    <Typography
                      variant="caption"
                      sx={{ display: "block", mt: 1.25, color: "text.secondary" }}
                    >
                      Subject: {subjectName || "—"} {subjectCode ? `(${subjectCode})` : ""}{" "}
                      {curriculumName ? `• ${curriculumName}` : ""}
                    </Typography>
                  </Paper>

                  {/* Objectives */}
                  <Paper
                    ref={refs.objectives}
                    elevation={3}
                    sx={{
                      p: 2.25,
                      borderRadius: 3,
                      backgroundColor: "#ffffff",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <TrackChangesIcon fontSize="small" />
                      <Typography sx={{ fontWeight: 900 }}>Objectives & Concepts</Typography>
                    </Stack>

                    <Stack spacing={2}>
                      <TextField
                        label="Unit Objectives (one per line)"
                        value={joinBulletLines(plan.unit_objectives)}
                        onChange={(e) =>
                          setPlan((p) => ({
                            ...p,
                            unit_objectives: splitBulletLines(e.target.value),
                          }))
                        }
                        helperText="One objective per line. Use action verbs (describe, explain, model, investigate, analyze)."
                        multiline
                        minRows={7}
                        fullWidth
                      />

                      <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                        <TextField
                          label="Key Concepts (one per line)"
                          value={joinBulletLines(plan.key_concepts)}
                          onChange={(e) =>
                            setPlan((p) => ({
                              ...p,
                              key_concepts: splitBulletLines(e.target.value),
                            }))
                          }
                          helperText="Big ideas students will revisit across the unit."
                          multiline
                          minRows={4}
                          fullWidth
                        />
                        <TextField
                          label="Related Concepts (one per line)"
                          value={joinBulletLines(plan.related_concepts)}
                          onChange={(e) =>
                            setPlan((p) => ({
                              ...p,
                              related_concepts: splitBulletLines(e.target.value),
                            }))
                          }
                          helperText="Supporting ideas that connect to the key concepts."
                          multiline
                          minRows={4}
                          fullWidth
                        />
                      </Stack>

                      <TextField
                        label="Global Context"
                        value={plan.global_context}
                        onChange={(e) => setPlan((p) => ({ ...p, global_context: e.target.value }))}
                        helperText="Guiding question: How does this unit connect to real life or the wider world?"
                        fullWidth
                      />
                    </Stack>
                  </Paper>

                  {/* Inquiry */}
                  <Paper
                    ref={refs.inquiry}
                    elevation={3}
                    sx={{
                      p: 2.25,
                      borderRadius: 3,
                      backgroundColor: "#ffffff",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <HelpOutlineIcon fontSize="small" />
                      <Typography sx={{ fontWeight: 900 }}>Inquiry</Typography>
                    </Stack>

                    <Stack spacing={2}>
                      <TextField
                        label="Statement of Inquiry"
                        value={plan.statement_of_inquiry}
                        onChange={(e) =>
                          setPlan((p) => ({ ...p, statement_of_inquiry: e.target.value }))
                        }
                        helperText="One clear sentence that links concepts + context."
                        multiline
                        minRows={3}
                        fullWidth
                      />

                      <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                        <TextField
                          label="Factual Questions (one per line)"
                          value={joinBulletLines(plan.inquiry_questions?.factual || [])}
                          onChange={(e) =>
                            setPlan((p) => ({
                              ...p,
                              inquiry_questions: {
                                ...(p.inquiry_questions || {}),
                                factual: splitBulletLines(e.target.value),
                              },
                            }))
                          }
                          helperText="Recall/definition questions. One per line."
                          multiline
                          minRows={6}
                          fullWidth
                        />

                        <TextField
                          label="Conceptual Questions (one per line)"
                          value={joinBulletLines(plan.inquiry_questions?.conceptual || [])}
                          onChange={(e) =>
                            setPlan((p) => ({
                              ...p,
                              inquiry_questions: {
                                ...(p.inquiry_questions || {}),
                                conceptual: splitBulletLines(e.target.value),
                              },
                            }))
                          }
                          helperText="Explain relationships and reasoning. One per line."
                          multiline
                          minRows={6}
                          fullWidth
                        />
                      </Stack>

                      <TextField
                        label="Debatable Questions (one per line)"
                        value={joinBulletLines(plan.inquiry_questions?.debatable || [])}
                        onChange={(e) =>
                          setPlan((p) => ({
                            ...p,
                            inquiry_questions: {
                              ...(p.inquiry_questions || {}),
                              debatable: splitBulletLines(e.target.value),
                            },
                          }))
                        }
                        helperText="Questions with more than one reasonable viewpoint. One per line."
                        multiline
                        minRows={6}
                        fullWidth
                      />
                    </Stack>
                  </Paper>

                  {/* Experiences */}
                  <Paper
                    ref={refs.experiences}
                    elevation={3}
                    sx={{
                      p: 2.25,
                      borderRadius: 3,
                      backgroundColor: "#ffffff",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <ExtensionIcon fontSize="small" />
                      <Typography sx={{ fontWeight: 900 }}>Learning Experiences</Typography>
                    </Stack>

                    <Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>
                      For now, this is a simple list. We can upgrade this to lesson-by-lesson later.
                    </Typography>

                    <TextField
                      label="Learning experiences (one per line)"
                      value={joinBulletLines(
                        (plan.learning_experiences || []).map((x) =>
                          typeof x === "string" ? x : x?.title || x?.description || ""
                        )
                      )}
                      onChange={(e) =>
                        setPlan((p) => ({
                          ...p,
                          learning_experiences: splitBulletLines(e.target.value).map((line) => ({
                            title: line,
                            description: "",
                          })),
                        }))
                      }
                      helperText="One per line. Write activities, routines, labs, projects, discussions, practice, etc."
                      multiline
                      minRows={7}
                      fullWidth
                    />
                  </Paper>

                  {/* Resources */}
                  <Paper
                    ref={refs.resources}
                    elevation={3}
                    sx={{
                      p: 2.25,
                      borderRadius: 3,
                      backgroundColor: "#ffffff",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <MenuBookIcon fontSize="small" />
                      <Typography sx={{ fontWeight: 900 }}>Resources & Differentiation</Typography>
                    </Stack>

                    <Stack spacing={2}>
                      <TextField
                        label="Resources (one per line)"
                        value={joinBulletLines(plan.resources || [])}
                        onChange={(e) =>
                          setPlan((p) => ({ ...p, resources: splitBulletLines(e.target.value) }))
                        }
                        helperText="One per line. Include books, links, manipulatives, apps, worksheets, etc."
                        multiline
                        minRows={5}
                        fullWidth
                      />
                      <TextField
                        label="Differentiation"
                        value={plan.differentiation}
                        onChange={(e) => setPlan((p) => ({ ...p, differentiation: e.target.value }))}
                        helperText="Describe how you will support, scaffold, and extend learning."
                        multiline
                        minRows={5}
                        fullWidth
                      />
                    </Stack>
                  </Paper>

                  {/* Assessments */}
                  <Paper
                    ref={refs.assessments}
                    elevation={3}
                    sx={{
                      p: 2.25,
                      borderRadius: 3,
                      backgroundColor: "#ffffff",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <FactCheckIcon fontSize="small" />
                      <Typography sx={{ fontWeight: 900 }}>Planned Assessments</Typography>
                    </Stack>

                    <Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>
                      Placeholder for now. Later this will connect to Tasks + Gradebook.
                    </Typography>

                    <TextField
                      label="Planned assessments (one per line)"
                      value={joinBulletLines(
                        (plan.planned_assessments || []).map((x) =>
                          typeof x === "string" ? x : x?.title || x?.description || ""
                        )
                      )}
                      onChange={(e) =>
                        setPlan((p) => ({
                          ...p,
                          planned_assessments: splitBulletLines(e.target.value).map((line) => ({
                            title: line,
                            linked_standard_codes: [],
                            linked_strand_codes: [],
                          })),
                        }))
                      }
                      helperText="One per line. Include formative + summative assessments."
                      multiline
                      minRows={6}
                      fullWidth
                    />
                  </Paper>

                  {/* Reflection */}
                  <Paper
                    ref={refs.reflection}
                    elevation={3}
                    sx={{
                      p: 2.25,
                      borderRadius: 3,
                      backgroundColor: "#ffffff",
                      border: "1px solid rgba(226,232,240,0.9)",
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <ChatIcon fontSize="small" />
                      <Typography sx={{ fontWeight: 900 }}>Reflections</Typography>
                    </Stack>

                    <Stack spacing={2}>
                      <TextField
                        label="Before teaching"
                        value={plan.reflections?.before || ""}
                        onChange={(e) =>
                          setPlan((p) => ({
                            ...p,
                            reflections: { ...(p.reflections || {}), before: e.target.value },
                          }))
                        }
                        helperText="Plan ahead: readiness, misconceptions, and preparation."
                        multiline
                        minRows={4}
                        fullWidth
                      />
                      <TextField
                        label="During teaching"
                        value={plan.reflections?.during || ""}
                        onChange={(e) =>
                          setPlan((p) => ({
                            ...p,
                            reflections: { ...(p.reflections || {}), during: e.target.value },
                          }))
                        }
                        helperText="Write quick notes while teaching (what to adjust)."
                        multiline
                        minRows={4}
                        fullWidth
                      />
                      <TextField
                        label="After teaching"
                        value={plan.reflections?.after || ""}
                        onChange={(e) =>
                          setPlan((p) => ({
                            ...p,
                            reflections: { ...(p.reflections || {}), after: e.target.value },
                          }))
                        }
                        helperText="Summarize outcomes and improvements for next time."
                        multiline
                        minRows={4}
                        fullWidth
                      />
                    </Stack>

                    <Divider sx={{ my: 2 }} />

                    <Typography variant="caption" sx={{ color: "text.secondary" }}>
                      Saving writes only to the current school tenant. Standards/Strands are teacher-selected
                      and shown here read-only.
                    </Typography>
                  </Paper>

                  <Box sx={{ height: 24 }} />
                </Stack>
              </Box>
            )}
          </Box>
        </Box>
      </Box>

      <Box
        sx={{
          py: 2.5,
          textAlign: "center",
          fontSize: "0.85rem",
          color: "rgba(100, 116, 139, 0.9)",
          borderTop: (theme) => `1px solid ${theme.palette.divider}`,
          backgroundColor: "background.paper",
        }}
      >
        © 2025 South Pacific Software Solutions Nigeria Limited.
      </Box>
    </Box>
  );
}
