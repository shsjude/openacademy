import { clearDemoSession } from "../../utils/demo";
// C:\Users\otunb\openacademy\client\src\pages\teacher\TeacherUnitPlanPage.jsx
import React from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import {
  Box,
  Paper,
  Stack,
  Typography,
  Button,
  TextField,
  Divider,
  Autocomplete,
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
  Checkbox,
  FormControlLabel,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Snackbar,
  Alert,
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

import TeacherTopBar from "../../components/TeacherTopBar";
import TeacherSidebar from "../../components/TeacherSidebar";
import { useTeacherUnits } from "./useTeacherUnits.jsx";
import { API_BASE } from "../../utils/api";

const BRAND_NAME = "SkoolHarbor";
const LS_SELECTED_CLASS_ID = "teacher_selected_class_id";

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

/* =========================================================
   ✅ BULLET LIST HELPERS (type/paste -> bullets show instantly)
   - UI shows: "• item"
   - Stored arrays stay clean: ["item"]
   ========================================================= */

// IMPORTANT: Avoid character-class ranges with \s etc (can break parsing in some builds).
// Use an alternation group instead of a [] character class.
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

function draftKey(sectionId, unitIdOrNew) {
  return `unit_plan_draft:${sectionId}:${unitIdOrNew}`;
}
function uiKey(sectionId, unitIdOrNew) {
  return `unit_plan_ui:${sectionId}:${unitIdOrNew}`;
}
function shareUiKey(sectionId, unitIdOrNew) {
  return `unit_plan_share_ui:${sectionId}:${unitIdOrNew}`;
}

function computeAcademicYearFromYear(startYear) {
  const y = Number(startYear);
  if (!Number.isFinite(y)) return "";
  return `${y}/${y + 1}`;
}

/* =========================================================
   ✅ SHARE UNIT (FRONTEND)
   - Create mode: teacher can pick target classes BEFORE saving.
   - Edit mode: teacher can pick target classes ANYTIME and share again.
   - Does NOT break existing save/update flow.
   ========================================================= */
function getSectionIdAny(x) {
  return x?.section_id ?? x?.sectionId ?? x?.id ?? null;
}
function getSubjectIdAny(x) {
  return (
    x?.subject_id ??
    x?.subjectId ??
    x?.class_subject_id ??
    x?.classSubjectId ??
    null
  );
}
function getYearLevelAny(x) {
  return x?.year_level ?? x?.yearLevel ?? null;
}
function getClassNameAny(x) {
  return (
    x?.class_name ??
    x?.className ??
    x?.name ??
    x?.section_name ??
    x?.sectionName ??
    "Class"
  );
}
function getSectionCodeAny(x) {
  return x?.section_code ?? x?.sectionCode ?? x?.code ?? "";
}
function getAcademicYearAny(x) {
  return x?.academic_year ?? x?.academicYear ?? "";
}
function formatShareCandidateLabel(c) {
  const className = getClassNameAny(c);
  const sectionCode = getSectionCodeAny(c);
  const ay = getAcademicYearAny(c);
  const yl = getYearLevelAny(c);

  const bits = [
    className || "Class",
    sectionCode ? `• ${sectionCode}` : "",
    ay ? `• ${ay}` : "",
    yl ? `• Year ${yl}` : "",
  ].filter(Boolean);

  return bits.join(" ").trim();
}

export default function TeacherUnitPlanPage({ mode }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { sectionId, unitId } = useParams();

  const isEdit = mode === "edit";
  const unitIdOrNew = isEdit ? String(unitId || "") : "new";

  // keep selection sticky for the dashboard when going back
  React.useEffect(() => {
    if (sectionId) localStorage.setItem(LS_SELECTED_CLASS_ID, sectionId);
  }, [sectionId]);

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "Teacher";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  const [avatarUrl, setAvatarUrl] = React.useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);
  const fileInputRef = React.useRef(null);

  const token = auth?.user?.id_token;
  const authHeaders = React.useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : null),
    [token]
  );

  // Sidebar (mobile)
  const [sidebarMobileOpen, setSidebarMobileOpen] = React.useState(false);

  // classes for sidebar list (blend with rest of site)
  const [classes, setClasses] = React.useState([]);
  const [classesLoading, setClassesLoading] = React.useState(false);
  const [classesError, setClassesError] = React.useState("");

  // class detail for this section
  const [classDetail, setClassDetail] = React.useState(null);
  const [classDetailLoading, setClassDetailLoading] = React.useState(false);
  const [classDetailError, setClassDetailError] = React.useState("");

  const selectedSection = classDetail?.section || null;

  const teacherUnits = useTeacherUnits({ authHeaders });
  const {
    fetchCatalogStandards,
    fetchCatalogStrands,
    fetchUnitDetail,
    createUnitPlan,
    updateUnitPlan,
    deleteUnitPlan,
  } = teacherUnits;

  // ============ Logout + Avatar (same behavior as dashboard) ============
  const handleLogout = async () => {
    const clientId = process.env.REACT_APP_COGNITO_CLIENT_ID;
    const logoutUri = `${window.location.origin}/login`;
    const cognitoDomain =
      `https://${process.env.REACT_APP_COGNITO_DOMAIN}`;

    try {
      localStorage.removeItem("app_user");

      if (auth && typeof auth.removeUser === "function") {
        await clearDemoSession(auth.user?.id_token).then(() => auth.removeUser());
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
          console.warn("Failed to clear OIDC storage", e);
        }
      }
    } catch (err) {
      console.error("Error during local logout:", err);
    } finally {
      window.location.href =
        `${cognitoDomain}/logout?client_id=${clientId}` +
        `&logout_uri=${encodeURIComponent(logoutUri)}`;
    }
  };

  const handleAvatarClick = () => {
    if (fileInputRef.current && !uploadingAvatar) fileInputRef.current.click();
  };

  const handleAvatarSelected = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      if (!file.type.startsWith("image/")) {
        alert("Please select an image file (JPG, PNG, or WEBP).");
        event.target.value = "";
        return;
      }

      if (file.size > 2 * 1024 * 1024) {
        alert("Please select an image smaller than 2MB.");
        event.target.value = "";
        return;
      }

      if (!auth?.user?.id_token) {
        alert("You are not authenticated.");
        event.target.value = "";
        return;
      }

      setUploadingAvatar(true);

      const formData = new FormData();
      formData.append("avatar", file);

      const res = await fetch(`${API_BASE}/auth/me/avatar`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.user.id_token}` },
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) throw new Error(data.error || "Failed to upload avatar");

      if (data.avatar_url) {
        setAvatarUrl(data.avatar_url);
        const updatedUser = { ...(appUser || {}), avatar_url: data.avatar_url };
        localStorage.setItem("app_user", JSON.stringify(updatedUser));
      }
    } catch (err) {
      console.error("Avatar upload failed:", err);
      alert(err.message || "Failed to upload avatar");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  };

  // ============ Fetch classes for sidebar ============
  React.useEffect(() => {
    if (!authHeaders) return;

    let alive = true;
    (async () => {
      try {
        setClassesLoading(true);
        setClassesError("");
        const res = await fetch(`${API_BASE}/teacher/classes`, {
          headers: authHeaders,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load classes");
        if (!alive) return;
        setClasses(data.items || []);
      } catch (e) {
        if (!alive) return;
        setClassesError(e.message || "Failed to load classes");
      } finally {
        if (!alive) return;
        setClassesLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [authHeaders]);

  // ============ Fetch class detail for this section ============
  React.useEffect(() => {
    if (!authHeaders || !sectionId) return;

    let alive = true;
    (async () => {
      try {
        setClassDetailLoading(true);
        setClassDetailError("");
        const res = await fetch(
          `${API_BASE}/teacher/classes/${encodeURIComponent(sectionId)}`,
          {
            headers: authHeaders,
          }
        );
        const data = await res.json();
        if (!res.ok)
          throw new Error(data.error || "Failed to load class detail");
        if (!alive) return;
        setClassDetail(data);
      } catch (e) {
        if (!alive) return;
        setClassDetailError(e.message || "Failed to load class detail");
      } finally {
        if (!alive) return;
        setClassDetailLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [authHeaders, sectionId]);

  // ============ Subject hints ============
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

    const yearLevelRaw =
      sec?.year_level ?? sec?.yearLevel ?? sec?.level ?? sec?.grade_level ?? null;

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

    const rawCode =
      sec?.subject_code ?? sec?.subjectCode ?? sec?.subject?.code ?? sec?.code ?? null;

    const parsedCode = rawName ? parseSubjectCodeFromName(rawName) : null;

    return {
      subjectId,
      subjectCode: parsedCode || rawCode || null,
      subjectName: rawName || (rawCode ? rawCode : null),
      yearLevel: yearLevelRaw,
      curriculumName,
    };
  }, []);

  const { subjectId, subjectCode, subjectName, curriculumName, yearLevel } =
    React.useMemo(
      () => deriveSubjectHints(selectedSection),
      [deriveSubjectHints, selectedSection]
    );

  const normalizedLevel = React.useMemo(
    () => normalizeYearLevel(yearLevel),
    [yearLevel]
  );

  // ============ Plan state + draft autosave ============
  const [loadingPlan, setLoadingPlan] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [savingError, setSavingError] = React.useState("");

  // ✅ FIX: separate "draft saved" time from "server saved" time
  // - draftSavedAt updates on autosave debounce
  // - lastSavedAt updates only after successful Save (server)
  const [draftSavedAt, setDraftSavedAt] = React.useState(null);
  const [lastSavedAt, setLastSavedAt] = React.useState(null);

  const [plan, setPlan] = React.useState(() => emptyPlan());

  // ✅ Academic year autofill (only if empty; never overwrites user/API/draft)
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

  // UI nav sections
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
      {
        id: "inquiry",
        label: "Inquiry",
        icon: <HelpOutlineIcon fontSize="small" />,
      },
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
      {
        id: "reflection",
        label: "Reflections",
        icon: <ChatIcon fontSize="small" />,
      },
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections.map((s) => s.id).join("|")]);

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

  // ============ SHARE UI STATE (restored + autosaved) ============
  const [shareEnabled, setShareEnabled] = React.useState(false);
  const [shareTargetSectionIds, setShareTargetSectionIds] = React.useState([]);
  const [shareCandidates, setShareCandidates] = React.useState([]);
  const [shareCandidatesLoading, setShareCandidatesLoading] =
    React.useState(false);
  const [shareCandidatesError, setShareCandidatesError] = React.useState("");
  const [shareInProgress, setShareInProgress] = React.useState(false);

  const [shareSnack, setShareSnack] = React.useState({
    open: false,
    severity: "success",
    message: "",
  });

  const [shareResult, setShareResult] = React.useState(null);
  const [shareResultOpen, setShareResultOpen] = React.useState(false);

  const shareSubjectId = React.useMemo(() => {
    const s =
      selectedSection?.class_subject_id ??
      selectedSection?.subject_id ??
      selectedSection?.subject?.subject_id ??
      subjectId ??
      null;
    return s ? String(s) : null;
  }, [selectedSection, subjectId]);

  const shareCandidatesCreate = React.useMemo(() => {
    if (!shareSubjectId) return [];
    const currentSectionId = String(sectionId || "");
    const out = (classes || [])
      .filter((c) => {
        const sid = getSectionIdAny(c);
        if (!sid) return false;
        if (currentSectionId && String(sid) === currentSectionId) return false;

        const subj = getSubjectIdAny(c);
        if (!subj) return false;
        return String(subj) === String(shareSubjectId);
      })
      .map((c) => ({
        ...c,
        section_id: getSectionIdAny(c),
        subject_id: getSubjectIdAny(c),
      }));
    return out;
  }, [classes, sectionId, shareSubjectId]);

  const shareOptions = isEdit ? shareCandidates : shareCandidatesCreate;

  const shareSelectedObjects = React.useMemo(() => {
    const map = new Map();
    (shareOptions || []).forEach((o) => {
      const sid = getSectionIdAny(o);
      if (sid) map.set(String(sid), o);
    });
    return (shareTargetSectionIds || [])
      .map((sid) => map.get(String(sid)) || null)
      .filter(Boolean);
  }, [shareOptions, shareTargetSectionIds]);

  const loadShareCandidatesFromApi = React.useCallback(async () => {
    if (!authHeaders) return;
    if (!isEdit) return;
    if (!unitIdOrNew) return;

    setShareCandidatesLoading(true);
    setShareCandidatesError("");
    try {
      const res = await fetch(
        `${API_BASE}/teacher/units/${encodeURIComponent(
          unitIdOrNew
        )}/share/candidates`,
        { headers: authHeaders }
      );
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to load share candidates");

      // ✅ BACKEND RETURNS `targets` (per your logs), not `candidates`
      const arr =
        (Array.isArray(data?.candidates) && data.candidates) ||
        (Array.isArray(data?.targets) && data.targets) ||
        (Array.isArray(data?.items) && data.items) ||
        [];

      setShareCandidates(arr);
    } catch (e) {
      console.error(
        "[TeacherUnitPlanPage] loadShareCandidatesFromApi failed:",
        e
      );
      setShareCandidates([]);
      setShareCandidatesError(e?.message || "Failed to load share candidates");
    } finally {
      setShareCandidatesLoading(false);
    }
  }, [authHeaders, isEdit, unitIdOrNew]);

  // Load share candidates when user enables share in edit mode (only then)
  React.useEffect(() => {
    if (!shareEnabled) return;
    if (!isEdit) return;
    if (!authHeaders) return;
    if (shareCandidatesLoading) return;
    // if already loaded once and no error, don't refetch
    if ((shareCandidates || []).length > 0 && !shareCandidatesError) return;
    loadShareCandidatesFromApi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareEnabled, isEdit, authHeaders]);

  const runShare = React.useCallback(
    async (sourceUnitId, targetSectionIds) => {
      if (!authHeaders) throw new Error("Not authenticated");
      if (!sourceUnitId) throw new Error("Missing unit id");
      const ids = Array.isArray(targetSectionIds)
        ? targetSectionIds.map((x) => String(x)).filter(Boolean)
        : [];
      if (!ids.length)
        throw new Error("Please select at least one class to share to.");

      setShareInProgress(true);
      try {
        const res = await fetch(
          `${API_BASE}/teacher/units/${encodeURIComponent(sourceUnitId)}/share`,
          {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({
              target_section_ids: ids,
              include_tasks: true,
              include_standards: true,
              copy_title_suffix: "", // keep same title (no "(Copy)")
              regenerate_pdf: false,
            }),
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to share unit");

        setShareResult(data);
        setShareResultOpen(true);

        const createdCount = Array.isArray(data?.created)
          ? data.created.length
          : Array.isArray(data?.results)
          ? data.results.length
          : ids.length;

        setShareSnack({
          open: true,
          severity: "success",
          message: `Shared to ${createdCount} class(es).`,
        });

        return data;
      } finally {
        setShareInProgress(false);
      }
    },
    [authHeaders]
  );

  // Load draft first (if exists)
  React.useEffect(() => {
    const dk = draftKey(sectionId, unitIdOrNew);
    const uk = uiKey(sectionId, unitIdOrNew);
    const sk = shareUiKey(sectionId, unitIdOrNew);

    try {
      const rawDraft = sessionStorage.getItem(dk);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft);
        if (parsed && typeof parsed === "object" && parsed.plan) {
          setPlan(parsed.plan);
          // ✅ support both old and new draft timestamps
          setLastSavedAt(parsed.lastSavedAt || null);
          setDraftSavedAt(parsed.draftSavedAt || parsed.updatedAt || null);
        }
      }

      const rawUI = sessionStorage.getItem(uk);
      if (rawUI) {
        const parsedUI = JSON.parse(rawUI);
        if (parsedUI?.activeSectionId)
          setActiveSectionId(parsedUI.activeSectionId);
      }

      const rawShare = sessionStorage.getItem(sk);
      if (rawShare) {
        const parsedS = JSON.parse(rawShare);
        if (typeof parsedS?.shareEnabled === "boolean")
          setShareEnabled(parsedS.shareEnabled);
        if (Array.isArray(parsedS?.shareTargetSectionIds))
          setShareTargetSectionIds(parsedS.shareTargetSectionIds);
      }
    } catch (_) {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionId, unitIdOrNew]);

  // If edit and no draft loaded (or draft missing title), load from API
  React.useEffect(() => {
    if (!authHeaders) return;
    if (!sectionId) return;

    let alive = true;

    (async () => {
      if (!isEdit) return;

      setLoadingPlan(true);
      try {
        const data = await fetchUnitDetail(unitIdOrNew);

        const u = data?.unit || {};
        const linked = Array.isArray(data?.standards) ? data.standards : [];

        const byStd = new Map();
        for (const row of linked) {
          const sc = row?.standard_code;
          if (!sc) continue;
          if (!byStd.has(sc)) byStd.set(sc, new Set());
          if (row?.strand_code) byStd.get(sc).add(row.strand_code);
        }

        const selections = Array.from(byStd.entries()).map(
          ([standard_code, set]) => ({
            standard_code,
            strand_codes: Array.from(set.values()),
          })
        );

        if (!alive) return;

        // If we already have a draft with a title, keep it.
        setPlan((prev) => {
          const hasDraftMeaningful = prev && (prev.title || "").trim().length > 0;
          if (hasDraftMeaningful) return prev;

          return {
            title: u.title || "",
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
            inquiry_questions: u.inquiry_questions || {
              factual: [],
              conceptual: [],
              debatable: [],
            },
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
        setSavingError(e?.message || "Failed to load unit plan");
      } finally {
        if (!alive) return;
        setLoadingPlan(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [authHeaders, sectionId, isEdit, unitIdOrNew, fetchUnitDetail]);

  // Autosave draft + UI state (debounced)
  React.useEffect(() => {
    const dk = draftKey(sectionId, unitIdOrNew);
    const uk = uiKey(sectionId, unitIdOrNew);
    const sk = shareUiKey(sectionId, unitIdOrNew);

    const t = setTimeout(() => {
      const now = Date.now();
      try {
        // ✅ FIX: update draftSavedAt every autosave so the chip reflects reality
        setDraftSavedAt(now);

        sessionStorage.setItem(
          dk,
          JSON.stringify({
            plan,
            lastSavedAt, // server-save timestamp (if any)
            draftSavedAt: now, // autosave timestamp
            updatedAt: now,
          })
        );
        sessionStorage.setItem(
          uk,
          JSON.stringify({
            activeSectionId,
            updatedAt: now,
          })
        );
        sessionStorage.setItem(
          sk,
          JSON.stringify({
            shareEnabled,
            shareTargetSectionIds,
            updatedAt: now,
          })
        );
      } catch (_) {
        // ignore
      }
    }, 350);

    return () => clearTimeout(t);
  }, [
    plan,
    activeSectionId,
    lastSavedAt,
    sectionId,
    unitIdOrNew,
    shareEnabled,
    shareTargetSectionIds,
  ]);

  // ============ Catalog standards + strands ============
  const [standardsLoading, setStandardsLoading] = React.useState(false);
  const [standards, setStandards] = React.useState([]);
  const [standardsQuery, setStandardsQuery] = React.useState("");
  const [standardsLastMeta, setStandardsLastMeta] = React.useState(null);

  const [strandsByStandard, setStrandsByStandard] = React.useState({});
  const [strandsLoadingCodes, setStrandsLoadingCodes] = React.useState({});

  const loadStandards = React.useCallback(
    async (qOverride) => {
      if (!authHeaders) return;

      const canFetch =
        !!subjectId ||
        !!subjectCode ||
        !!subjectName ||
        !!yearLevel ||
        !!curriculumName;

      if (!canFetch) {
        setStandards([]);
        setStandardsLastMeta(null);
        return;
      }

      const q = typeof qOverride === "string" ? qOverride : standardsQuery;

      setStandardsLoading(true);
      try {
        const data = await fetchCatalogStandards({
          school_subject_id: subjectId,
          subject_id: subjectId,
          subject_code: subjectCode || undefined,
          subject_name: subjectName || undefined,
          curriculum_name: curriculumName || undefined,
          level: normalizedLevel || yearLevel || undefined,
          year_level: yearLevel || undefined,
          q: q && q.trim().length ? q.trim() : undefined,
          include_strands: 1,
        });

        const items = Array.isArray(data?.items) ? data.items : [];
        setStandards(items);

        const seeded = {};
        for (const st of items) {
          const sc = st?.standard_code;
          if (!sc) continue;
          if (Array.isArray(st?.strands)) seeded[sc] = st.strands;
        }
        if (Object.keys(seeded).length)
          setStrandsByStandard((prev) => ({ ...prev, ...seeded }));

        setStandardsLastMeta({
          count: items.length,
          source: data?.source || "view",
          reason: data?.reason || null,
        });
      } catch (e) {
        console.error("[TeacherUnitPlanPage] Failed to load standards:", e);
        setStandards([]);
        setStandardsLastMeta(null);
      } finally {
        setStandardsLoading(false);
      }
    },
    [
      authHeaders,
      subjectId,
      subjectCode,
      subjectName,
      curriculumName,
      yearLevel,
      normalizedLevel,
      fetchCatalogStandards,
      standardsQuery,
    ]
  );

  const ensureStrandsLoaded = React.useCallback(
    async (standardCode) => {
      const sc = standardCode ? String(standardCode).trim() : "";
      if (!sc) return;

      if (Object.prototype.hasOwnProperty.call(strandsByStandard || {}, sc))
        return;

      setStrandsLoadingCodes((prev) => ({ ...prev, [sc]: true }));
      try {
        const data = await fetchCatalogStrands({ standard_code: sc });
        setStrandsByStandard((prev) => ({
          ...prev,
          [sc]: Array.isArray(data?.items) ? data.items : [],
        }));
      } catch (e) {
        console.error("Failed to load strands:", e);
        setStrandsByStandard((prev) => ({ ...prev, [sc]: [] }));
      } finally {
        setStrandsLoadingCodes((prev) => ({ ...prev, [sc]: false }));
      }
    },
    [strandsByStandard, fetchCatalogStrands]
  );

  // prime standards
  React.useEffect(() => {
    if (!authHeaders) return;
    loadStandards("");
  }, [authHeaders, loadStandards]);

  const selectedStandardCodes = React.useMemo(
    () => (plan.selections || []).map((s) => s.standard_code).filter(Boolean),
    [plan.selections]
  );

  const selectedStandardsObjects = React.useMemo(() => {
    const map = new Map((standards || []).map((s) => [s.standard_code, s]));
    return selectedStandardCodes.map((c) => map.get(c)).filter(Boolean);
  }, [standards, selectedStandardCodes]);

  const selectedStrandCodesFlat = React.useMemo(() => {
    return (plan.selections || [])
      .flatMap((s) => (Array.isArray(s?.strand_codes) ? s.strand_codes : []))
      .filter(Boolean);
  }, [plan.selections]);

  const allStrandOptions = React.useMemo(() => {
    const stdMap = new Map((standards || []).map((s) => [s.standard_code, s]));
    const out = [];

    for (const std of selectedStandardsObjects) {
      const sc = std?.standard_code;
      if (!sc) continue;
      const strandOptions = strandsByStandard[sc] || [];
      const stdObj = stdMap.get(sc) || std;

      for (const strand of strandOptions) {
        out.push({
          ...strand,
          standard_code: sc,
          standard_title: stdObj?.standard_title || "",
          standard_description: stdObj?.standard_description || "",
        });
      }
    }

    const seen = new Set();
    const uniq = [];
    for (const s of out) {
      const key = `${s?.standard_code || ""}|||${s?.strand_code || ""}`;
      if (!s?.strand_code) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      uniq.push(s);
    }
    return uniq;
  }, [selectedStandardsObjects, strandsByStandard, standards]);

  // ✅ FIXED: selectedStrandObjects must respect standard_code + strand_code (not strand_code alone)
  const selectedStrandObjects = React.useMemo(() => {
    const map = new Map(
      allStrandOptions.map((x) => [`${x.standard_code}|||${x.strand_code}`, x])
    );

    const out = [];
    for (const sel of plan.selections || []) {
      const sc = sel?.standard_code;
      if (!sc) continue;
      for (const strand_code of sel?.strand_codes || []) {
        const hit = map.get(`${sc}|||${strand_code}`);
        if (hit) out.push(hit);
      }
    }
    return out;
  }, [allStrandOptions, plan.selections]);

  const setSelectionsFromStandards = async (newStandards) => {
    const newCodes = (newStandards || [])
      .map((s) => s.standard_code)
      .filter(Boolean);

    setPlan((prev) => {
      const existingMap = new Map(
        (prev.selections || []).map((x) => [x.standard_code, x])
      );
      const nextSelections = newCodes.map(
        (sc) => existingMap.get(sc) || { standard_code: sc, strand_codes: [] }
      );
      return { ...prev, selections: nextSelections };
    });

    for (const s of newStandards || []) {
      // eslint-disable-next-line no-await-in-loop
      await ensureStrandsLoaded(s.standard_code);
    }
  };

  const setGlobalStrandsSelection = (newSelectedStrands) => {
    const byStandard = new Map();
    (newSelectedStrands || []).forEach((st) => {
      if (!st?.standard_code || !st?.strand_code) return;
      if (!byStandard.has(st.standard_code))
        byStandard.set(st.standard_code, []);
      byStandard.get(st.standard_code).push(st.strand_code);
    });

    setPlan((prev) => ({
      ...prev,
      selections: (prev.selections || []).map((sel) => ({
        ...sel,
        strand_codes: byStandard.get(sel.standard_code) || [],
      })),
    }));
  };

  // ✅ NEW: per-standard strand selection updater (teacher selects strands while selecting standards)
  const updateStandardStrands = React.useCallback((standardCode, newStrandObjects) => {
    const sc = String(standardCode || "").trim();
    if (!sc) return;

    const codes = (newStrandObjects || [])
      .map((x) => x?.strand_code)
      .filter(Boolean)
      .map((x) => String(x).trim());

    setPlan((prev) => ({
      ...prev,
      selections: (prev.selections || []).map((sel) =>
        String(sel.standard_code) === sc ? { ...sel, strand_codes: codes } : sel
      ),
    }));
  }, []);

  const ensureAllSelectedStandardsStrandsLoaded = React.useCallback(async () => {
    for (const sc of selectedStandardCodes) {
      // eslint-disable-next-line no-await-in-loop
      await ensureStrandsLoaded(sc);
    }
  }, [selectedStandardCodes, ensureStrandsLoaded]);

  // ============ Back behavior ============
  const returnTo = location.state?.returnTo || "/teacher/units";

  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(returnTo);
  };

  // Restore to exact section/anchor (hash wins)
  React.useEffect(() => {
    const hash = String(window.location.hash || "").replace("#", "");
    const target = hash && refs?.[hash]?.current ? hash : activeSectionId;

    const t = setTimeout(() => {
      const node = refs?.[target]?.current;
      if (node) node.scrollIntoView({ behavior: "auto", block: "start" });
    }, 50);

    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refs, selectedSection?.section_id]);

  // ============ Save / Delete ============
  const handleSave = async ({ closeAfter } = {}) => {
    if (!selectedSection?.section_id) return;

    if (!plan.title || plan.title.trim().length === 0) {
      setSavingError("Please enter a unit title.");
      return;
    }

    setSavingError("");
    setSaving(true);

    let createdUnitId = null;

    try {
      const payload = {
        ...plan,
        term_number: plan.term_number
          ? parseInt(String(plan.term_number), 10)
          : null,
        unit_objectives: Array.isArray(plan.unit_objectives)
          ? plan.unit_objectives
          : [],
        key_concepts: Array.isArray(plan.key_concepts) ? plan.key_concepts : [],
        related_concepts: Array.isArray(plan.related_concepts)
          ? plan.related_concepts
          : [],
        selections: (plan.selections || [])
          .map((s) => ({
            standard_code: s?.standard_code ? String(s.standard_code).trim() : null,
            strand_codes: Array.isArray(s?.strand_codes)
              ? s.strand_codes.map((x) => String(x).trim()).filter(Boolean)
              : [],
          }))
          .filter((s) => !!s.standard_code),
      };

      // ✅ 1) Save / Update
      if (isEdit) {
        await updateUnitPlan({ unitId: unitIdOrNew, payload });
      } else {
        const out = await createUnitPlan({
          sectionId: selectedSection.section_id,
          payload,
        });

        if (out?.unit_id) {
          createdUnitId = String(out.unit_id);

          // move to edit route immediately (non-breaking)
          navigate(
            `/teacher/units/${encodeURIComponent(
              selectedSection.section_id
            )}/${encodeURIComponent(out.unit_id)}`,
            { replace: true, state: location.state || null }
          );
        }
      }

      // ✅ 2) Share AFTER successful save (never blocks save)
      try {
        const shouldShare =
          shareEnabled &&
          Array.isArray(shareTargetSectionIds) &&
          shareTargetSectionIds.length > 0;

        if (shouldShare) {
          const sourceUnitId = isEdit ? unitIdOrNew : createdUnitId;

          if (!sourceUnitId) {
            throw new Error("Unit saved but could not share (missing new unit id).");
          }

          await runShare(sourceUnitId, shareTargetSectionIds);
        }
      } catch (shareErr) {
        console.error("Share unit failed:", shareErr);

        setShareSnack({
          open: true,
          severity: "error",
          message: shareErr?.message || "Unit saved, but sharing failed.",
        });
      }

      // ✅ 3) Draft bookkeeping
      const now = Date.now();
      setLastSavedAt(now);

      try {
        sessionStorage.removeItem(draftKey(sectionId, unitIdOrNew));
      } catch (_) {}

      // ✅ 4) Close after save if requested
      if (closeAfter) handleBack();
    } catch (e) {
      console.error("Save unit plan failed:", e);
      setSavingError(e?.message || "Failed to save unit plan");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!isEdit) return;
    if (!unitIdOrNew) return;

    const ok = window.confirm("Delete this unit plan? This cannot be undone.");
    if (!ok) return;

    setSaving(true);
    setSavingError("");
    try {
      await deleteUnitPlan(unitIdOrNew);

      try {
        sessionStorage.removeItem(draftKey(sectionId, unitIdOrNew));
        sessionStorage.removeItem(uiKey(sectionId, unitIdOrNew));
        sessionStorage.removeItem(shareUiKey(sectionId, unitIdOrNew));
      } catch (_) {}

      handleBack();
    } catch (e) {
      console.error("Delete unit plan failed:", e);
      setSavingError(e?.message || "Failed to delete unit plan");
    } finally {
      setSaving(false);
    }
  };

  const sectionLabel = selectedSection?.subject_name
    ? `${selectedSection.subject_name} (${selectedSection.class_name})`
    : selectedSection?.class_name || "Class";

  const headerSubtitle = selectedSection
    ? `${sectionLabel}${
        selectedSection.year_level ? ` • Year ${selectedSection.year_level}` : ""
      }`
    : "Unit Planning";

  const draftSavedLabel = draftSavedAt
    ? new Date(draftSavedAt).toLocaleString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (t) => t.palette.grey[50],
      }}
    >
      <TeacherTopBar
        brandName={BRAND_NAME}
        school={school}
        fullName={fullName}
        roleLabel="Teacher"
        upcomingCount={0}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarClick={handleAvatarClick}
        onAvatarSelected={handleAvatarSelected}
        onLogout={handleLogout}
        onCalendarClick={() => navigate("/teacher/dashboard")}
        sidebarMobileOpen={sidebarMobileOpen}
        onToggleSidebar={() => setSidebarMobileOpen((prev) => !prev)}
      />

      <Toolbar />

      <Box sx={{ flexGrow: 1, display: "flex", alignItems: "stretch", pb: 3 }}>
        <TeacherSidebar
          activeView="units"
          onViewChange={(view) => {
            switch (view) {
              case "classes":
                navigate("/teacher/classes");
                break;
              case "timetable":
                navigate("/teacher/timetable");
                break;
              case "attendance":
                navigate("/teacher/attendance");
                break;
              case "units":
                navigate("/teacher/units");
                break;
              case "calendar":
              case "dashboard":
              default:
                navigate("/teacher/dashboard");
                break;
            }
          }}
          selectedClassId={sectionId || null}
          selectedSection={selectedSection}
          classes={classes}
          classesLoading={classesLoading}
          classesError={classesError}
          onSelectClass={(sid) =>
            navigate(`/teacher/units/${encodeURIComponent(sid)}/new`)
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
            {/* Top header */}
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
                    <Typography
                      variant="h6"
                      sx={{ fontWeight: 800, lineHeight: 1.2 }}
                    >
                      {isEdit ? "Unit Plan" : "Create Unit Plan"}
                    </Typography>
                    <Typography
                      variant="body2"
                      sx={{ color: "text.secondary", fontSize: 13 }}
                    >
                      {headerSubtitle}
                    </Typography>
                  </Box>
                </Stack>

                <Stack
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  flexWrap="wrap"
                >
                  {draftSavedLabel ? (
                    <Chip
                      label={`Draft saved ${draftSavedLabel}`}
                      size="small"
                      variant="outlined"
                      sx={{ borderRadius: 999 }}
                    />
                  ) : (
                    <Chip
                      label="Draft auto-saves"
                      size="small"
                      variant="outlined"
                      sx={{ borderRadius: 999 }}
                    />
                  )}

                  {isEdit ? (
                    <Button
                      variant="outlined"
                      color="error"
                      startIcon={<DeleteIcon />}
                      sx={{ borderRadius: 999, textTransform: "none" }}
                      onClick={handleDelete}
                      disabled={saving}
                    >
                      Delete
                    </Button>
                  ) : null}

                  <Button
                    variant="outlined"
                    startIcon={<SaveIcon />}
                    sx={{ borderRadius: 999, textTransform: "none" }}
                    onClick={() => handleSave({ closeAfter: false })}
                    disabled={saving || shareInProgress}
                  >
                    {saving ? "Saving…" : shareInProgress ? "Sharing…" : "Save"}
                  </Button>

                  <Button
                    variant="contained"
                    startIcon={<SaveIcon />}
                    sx={{ borderRadius: 999, textTransform: "none" }}
                    onClick={() => handleSave({ closeAfter: true })}
                    disabled={saving || shareInProgress}
                  >
                    {saving
                      ? "Saving…"
                      : shareInProgress
                      ? "Sharing…"
                      : "Save & Close"}
                  </Button>
                </Stack>
              </Stack>

              <Divider sx={{ my: 1.75 }} />

              <Breadcrumbs aria-label="breadcrumb" sx={{ fontSize: 13 }}>
                <Link
                  underline="hover"
                  color="inherit"
                  onClick={() => navigate("/teacher/classes")}
                  sx={{ cursor: "pointer" }}
                >
                  Classes
                </Link>
                <Link
                  underline="hover"
                  color="inherit"
                  onClick={() => navigate("/teacher/units")}
                  sx={{ cursor: "pointer" }}
                >
                  Unit Planning
                </Link>
                <Typography color="text.primary" sx={{ fontSize: 13 }}>
                  {isEdit ? plan.title || "Unit" : "New"}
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
                    {classDetailLoading ? "Loading class…" : "Loading unit plan…"}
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

            {!classDetailLoading && !classDetailError && selectedSection && (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", md: "320px 1fr" },
                  gap: 2.5,
                  alignItems: "start",
                }}
              >
                {/* Left nav */}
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
                  <Stack
                    direction="row"
                    spacing={1.25}
                    alignItems="center"
                    sx={{ px: 1, py: 1 }}
                  >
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
                      <Typography sx={{ fontWeight: 800, fontSize: 13 }}>
                        Planner
                      </Typography>
                      <Typography sx={{ color: "text.secondary", fontSize: 12 }}>
                        {selectedSection.section_code
                          ? selectedSection.section_code
                          : "Section"}
                        {selectedSection.year_level
                          ? ` • Year ${selectedSection.year_level}`
                          : ""}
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
                            <Typography sx={{ fontWeight: 700, fontSize: 13 }}>
                              {s.label}
                            </Typography>
                          }
                        />
                      </ListItemButton>
                    ))}
                  </List>

                  <Divider sx={{ my: 1 }} />

                  <Stack
                    direction="row"
                    spacing={1}
                    alignItems="center"
                    sx={{ px: 1, pb: 0.75 }}
                  >
                    <Chip
                      size="small"
                      variant="outlined"
                      label={`${selectedStandardCodes.length} standards`}
                      sx={{ borderRadius: 999 }}
                    />
                    <Chip
                      size="small"
                      variant="outlined"
                      label={`${selectedStrandCodesFlat.length} strands`}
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
                    <Typography sx={{ fontWeight: 900, mb: 1 }}>
                      Unit Basics
                    </Typography>

                    {/* ✅ SHARE UNIT UI (only addition) */}
                    <Paper
                      elevation={0}
                      sx={{
                        p: 1.5,
                        borderRadius: 2.5,
                        border: "1px solid rgba(226,232,240,0.9)",
                        bgcolor: "rgba(248,250,252,0.9)",
                        mb: 2,
                      }}
                    >
                      <Stack spacing={1}>
                        <Stack
                          direction={{ xs: "column", md: "row" }}
                          spacing={1.25}
                          alignItems={{ xs: "flex-start", md: "center" }}
                          justifyContent="space-between"
                        >
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={shareEnabled}
                                onChange={(e) => {
                                  const on = e.target.checked === true;
                                  setShareEnabled(on);
                                  if (!on) {
                                    // keep selection in case they toggle back on (do not destroy)
                                    setShareCandidatesError("");
                                  } else {
                                    // in edit mode, load candidates on demand
                                    if (isEdit) loadShareCandidatesFromApi();
                                  }
                                }}
                              />
                            }
                            label={
                              <Stack spacing={0.25}>
                                <Typography sx={{ fontWeight: 800, fontSize: 13 }}>
                                  Share this unit to other classes
                                </Typography>
                                <Typography
                                  sx={{ color: "text.secondary", fontSize: 12 }}
                                >
                                  Only classes you teach in the same subject area.
                                </Typography>
                              </Stack>
                            }
                          />

                          {shareEnabled ? (
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Chip
                                size="small"
                                variant="outlined"
                                sx={{ borderRadius: 999 }}
                                label={`${shareTargetSectionIds.length} selected`}
                              />
                              {isEdit ? (
                                <Button
                                  variant="outlined"
                                  size="small"
                                  sx={{
                                    borderRadius: 999,
                                    textTransform: "none",
                                  }}
                                  onClick={() => loadShareCandidatesFromApi()}
                                  disabled={shareCandidatesLoading || !authHeaders}
                                >
                                  {shareCandidatesLoading ? "Loading…" : "Refresh list"}
                                </Button>
                              ) : null}
                            </Stack>
                          ) : null}
                        </Stack>

                        {shareEnabled ? (
                          <>
                            {shareCandidatesError ? (
                              <Alert severity="warning" sx={{ borderRadius: 2 }}>
                                {shareCandidatesError}
                              </Alert>
                            ) : null}

                            <Autocomplete
                              multiple
                              options={shareOptions || []}
                              value={shareSelectedObjects}
                              loading={shareCandidatesLoading}
                              disabled={shareInProgress || saving || shareCandidatesLoading}
                              isOptionEqualToValue={(opt, val) =>
                                String(getSectionIdAny(opt) || "") ===
                                String(getSectionIdAny(val) || "")
                              }
                              getOptionLabel={(opt) => formatShareCandidateLabel(opt)}
                              onChange={(_, newValue) => {
                                const ids = (newValue || [])
                                  .map((x) => getSectionIdAny(x))
                                  .filter(Boolean)
                                  .map((x) => String(x));
                                setShareTargetSectionIds(ids);
                              }}
                              renderInput={(params) => (
                                <TextField
                                  {...params}
                                  label="Select classes to share to"
                                  placeholder={
                                    shareCandidatesLoading
                                      ? "Loading…"
                                      : (shareOptions || []).length
                                      ? "Pick one or more classes"
                                      : "No eligible classes found"
                                  }
                                  helperText={
                                    (shareOptions || []).length
                                      ? "These classes will get a cloned unit + tasks when you click Save."
                                      : "No other classes in this subject area were found for you."
                                  }
                                />
                              )}
                            />
                          </>
                        ) : null}
                      </Stack>
                    </Paper>

                    <Stack spacing={2} direction={{ xs: "column", md: "row" }}>
                      <TextField
                        label="Unit Title"
                        value={plan.title}
                        onChange={(e) =>
                          setPlan((p) => ({ ...p, title: e.target.value }))
                        }
                        placeholder='Example: "Ecosystems & Energy Flow"'
                        helperText="What is this unit called? Keep it short and specific."
                        fullWidth
                      />

                      <TextField
                        label="Academic Year"
                        placeholder={selectedSection.academic_year || "e.g. 2025/2026"}
                        value={plan.academic_year}
                        onChange={(e) =>
                          setPlan((p) => ({ ...p, academic_year: e.target.value }))
                        }
                        helperText="Auto-filled. Example: 2025/2026"
                        fullWidth
                      />

                      <TextField
                        select
                        label="Term"
                        value={plan.term_number ?? ""}
                        onChange={(e) =>
                          setPlan((p) => ({ ...p, term_number: e.target.value }))
                        }
                        helperText="Select the term this unit is taught in (Term 1, Term 2, or Term 3)."
                        fullWidth
                      >
                        <MenuItem value="1">Term 1</MenuItem>
                        <MenuItem value="2">Term 2</MenuItem>
                        <MenuItem value="3">Term 3</MenuItem>
                      </TextField>
                    </Stack>

                    <Stack
                      spacing={2}
                      direction={{ xs: "column", md: "row" }}
                      sx={{ mt: 2 }}
                    >
                      <TextField
                        label="Start Date"
                        type="date"
                        value={plan.start_date}
                        onChange={(e) =>
                          setPlan((p) => ({ ...p, start_date: e.target.value }))
                        }
                        InputLabelProps={{ shrink: true }}
                        helperText="When does the unit start? Example: 2025-09-02"
                        fullWidth
                      />
                      <TextField
                        label="End Date"
                        type="date"
                        value={plan.end_date}
                        onChange={(e) =>
                          setPlan((p) => ({ ...p, end_date: e.target.value }))
                        }
                        InputLabelProps={{ shrink: true }}
                        helperText="When does the unit end? Example: 2025-10-11"
                        fullWidth
                      />
                    </Stack>

                    <TextField
                      label="Unit Overview"
                      value={plan.overview}
                      onChange={(e) =>
                        setPlan((p) => ({ ...p, overview: e.target.value }))
                      }
                      placeholder={
                        "Guiding questions:\n" +
                        "• What will students learn and why does it matter?\n" +
                        "• What are the big science skills/ideas?\n" +
                        "• How will students investigate and collect evidence?\n\n" +
                        "Example (Science):\n" +
                        "In this unit, students will investigate how living things depend on each other and on their environment. " +
                        "They will model food chains and food webs to explain how energy flows from the Sun to producers and consumers. " +
                        "Through simple investigations (observations, data tables, and short experiments), students will examine how changes—" +
                        "such as pollution, habitat loss, or invasive species—can disrupt an ecosystem. " +
                        "By the end of the unit, students will use evidence to propose ways humans can reduce negative impacts and support biodiversity."
                      }
                      helperText="Write 2–6 sentences describing the unit purpose, focus, and outcomes."
                      multiline
                      minRows={7}
                      fullWidth
                      sx={{ mt: 2 }}
                    />
                  </Paper>

                  {/* Standards */}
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
                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      sx={{ mb: 1 }}
                    >
                      <AutoStoriesIcon fontSize="small" />
                      <Typography sx={{ fontWeight: 900 }}>
                        Standards & Strands
                      </Typography>
                      <Chip
                        size="small"
                        variant="outlined"
                        label={
                          standardsLastMeta
                            ? `Loaded ${standardsLastMeta.count}${
                                standardsLastMeta.reason
                                  ? ` • ${standardsLastMeta.reason}`
                                  : ""
                              }`
                            : "Catalog"
                        }
                        sx={{ borderRadius: 999, ml: "auto" }}
                      />
                    </Stack>

                    <Typography
                      variant="body2"
                      sx={{ color: "text.secondary", fontSize: 13, mb: 1.5 }}
                    >
                      These come from the SUPERADMIN catalog (read-only). Your
                      selections are stored in your school tenant unit plan.
                    </Typography>

                    <Autocomplete
                      multiple
                      options={standards}
                      loading={standardsLoading}
                      isOptionEqualToValue={(opt, val) =>
                        opt?.standard_code === val?.standard_code
                      }
                      getOptionLabel={(opt) => {
                        if (!opt) return "";
                        const code = opt.standard_code || "";
                        const title = opt.standard_title || "";
                        const label = `${code}${code && title ? " — " : ""}${title}`.trim();
                        return label || String(opt.standard_code || "");
                      }}
                      value={selectedStandardsObjects}
                      onChange={(_, newValue) => setSelectionsFromStandards(newValue)}
                      onOpen={() => {
                        if (!standardsLoading && (!standards || standards.length === 0))
                          loadStandards("");
                      }}
                      inputValue={standardsQuery}
                      onInputChange={(_, value, reason) => {
                        setStandardsQuery(value || "");
                        if (reason === "input") loadStandards(value || "");
                      }}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          label="Select Standards"
                          placeholder={
                            standardsLoading
                              ? "Loading..."
                              : "Search standards (e.g. Ecosystems, Energy, Forces)"
                          }
                          helperText="Guiding question: Which standards does this unit directly teach?"
                        />
                      )}
                    />

                    {/* ✅ NEW: teacher selects strands per selected standard (without breaking existing global picker) */}
                    {selectedStandardsObjects.length > 0 ? (
                      <Box sx={{ mt: 2 }}>
                        <Typography
                          variant="body2"
                          sx={{ fontWeight: 800, mb: 1, fontSize: 13 }}
                        >
                          Pick strands for each selected standard
                        </Typography>

                        <Stack spacing={1.5}>
                          {selectedStandardsObjects.map((std) => {
                            const sc = std?.standard_code;
                            if (!sc) return null;

                            const loaded = Object.prototype.hasOwnProperty.call(
                              strandsByStandard || {},
                              sc
                            );

                            const strandOptionsRaw = strandsByStandard?.[sc] || [];

                            const strandOptions = strandOptionsRaw.map((s) => ({
                              ...s,
                              standard_code: sc,
                              standard_title: std?.standard_title || "",
                              standard_description: std?.standard_description || "",
                            }));

                            const selectedCodes =
                              (plan.selections || []).find(
                                (x) => String(x.standard_code) === String(sc)
                              )?.strand_codes || [];

                            const valueObjects = selectedCodes
                              .map((code) =>
                                strandOptions.find(
                                  (o) => String(o.strand_code) === String(code)
                                )
                              )
                              .filter(Boolean);

                            const loading = !!strandsLoadingCodes?.[sc];

                            return (
                              <Paper
                                key={sc}
                                elevation={0}
                                sx={{
                                  p: 1.25,
                                  borderRadius: 2.5,
                                  border: "1px solid rgba(226,232,240,0.9)",
                                  bgcolor: "rgba(248,250,252,0.75)",
                                }}
                              >
                                <Stack spacing={1}>
                                  <Stack
                                    direction={{ xs: "column", md: "row" }}
                                    spacing={1}
                                    alignItems={{ xs: "flex-start", md: "center" }}
                                    justifyContent="space-between"
                                  >
                                    <Box>
                                      <Typography sx={{ fontWeight: 900, fontSize: 13 }}>
                                        {std.standard_code}
                                        {std.standard_title ? ` — ${std.standard_title}` : ""}
                                      </Typography>
                                      {std.standard_description ? (
                                        <Typography
                                          sx={{
                                            color: "text.secondary",
                                            fontSize: 12,
                                            mt: 0.25,
                                          }}
                                        >
                                          {std.standard_description}
                                        </Typography>
                                      ) : null}
                                    </Box>

                                    <Button
                                      size="small"
                                      variant="outlined"
                                      sx={{ borderRadius: 999, textTransform: "none" }}
                                      onClick={() => ensureStrandsLoaded(sc)}
                                      disabled={loading}
                                    >
                                      {loading
                                        ? "Loading…"
                                        : loaded
                                        ? "Refresh strands"
                                        : "Load strands"}
                                    </Button>
                                  </Stack>

                                  <Autocomplete
                                    multiple
                                    options={strandOptions}
                                    value={valueObjects}
                                    loading={loading}
                                    disabled={selectedStandardsObjects.length === 0}
                                    isOptionEqualToValue={(opt, val) =>
                                      String(opt?.standard_code) === String(val?.standard_code) &&
                                      String(opt?.strand_code) === String(val?.strand_code)
                                    }
                                    getOptionLabel={(opt) => {
                                      if (!opt) return "";
                                      const code = opt?.strand_code ? `${opt.strand_code} — ` : "";
                                      return `${code}${opt.title || ""}`.trim();
                                    }}
                                    onOpen={() => ensureStrandsLoaded(sc)}
                                    onChange={(_, newValue) =>
                                      updateStandardStrands(sc, newValue)
                                    }
                                    renderInput={(params) => (
                                      <TextField
                                        {...params}
                                        label="Strands"
                                        placeholder={
                                          loading
                                            ? "Loading…"
                                            : loaded
                                            ? "Select strand(s)"
                                            : "Open to load strands"
                                        }
                                        helperText="These strands will be saved under this specific standard."
                                      />
                                    )}
                                  />
                                </Stack>
                              </Paper>
                            );
                          })}
                        </Stack>
                      </Box>
                    ) : null}

                    {/* Existing global picker (kept) */}
                    <Box sx={{ mt: 2 }}>
                      <Autocomplete
                        multiple
                        options={allStrandOptions}
                        value={selectedStrandObjects}
                        disabled={selectedStandardsObjects.length === 0}
                        loading={selectedStandardCodes.some(
                          (sc) => !!strandsLoadingCodes[sc]
                        )}
                        isOptionEqualToValue={(opt, val) =>
                          opt?.standard_code === val?.standard_code &&
                          opt?.strand_code === val?.strand_code
                        }
                        groupBy={(opt) => opt?.standard_code || "Strands"}
                        getOptionLabel={(opt) => {
                          if (!opt) return "";
                          const std = opt.standard_code ? `${opt.standard_code} • ` : "";
                          const strand = opt.strand_code ? `${opt.strand_code} — ` : "";
                          return `${std}${strand}${opt.title || ""}`.trim();
                        }}
                        onOpen={() => ensureAllSelectedStandardsStrandsLoaded()}
                        onChange={(_, newValue) => setGlobalStrandsSelection(newValue)}
                        renderInput={(params) => (
                          <TextField
                            {...params}
                            label="Select Strands / Topics"
                            placeholder={
                              selectedStandardsObjects.length === 0
                                ? "Select standards first"
                                : "Pick strands for selected standards"
                            }
                            helperText="Guiding question: Which specific topics/strands within those standards will you cover?"
                          />
                        )}
                      />
                    </Box>

                    <Typography
                      variant="caption"
                      sx={{ display: "block", mt: 1.25, color: "text.secondary" }}
                    >
                      Subject: {subjectName || "—"}{" "}
                      {subjectCode ? `(${subjectCode})` : ""}{" "}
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
                      <Typography sx={{ fontWeight: 900 }}>
                        Objectives & Concepts
                      </Typography>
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
                        placeholder={
                          "Guiding question: What should students be able to do by the end?\n\n" +
                          "Examples (Science):\n" +
                          "• Define and describe an ecosystem (biotic and abiotic factors)\n" +
                          "• Construct a food chain and food web to show energy flow\n" +
                          "• Explain the role of producers, consumers, and decomposers\n" +
                          "• Collect and record observational data using tables/graphs\n" +
                          "• Use evidence to explain how a change (pollution, drought, habitat loss) affects an ecosystem\n" +
                          "• Propose practical actions humans can take to protect biodiversity"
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
                          placeholder={"Examples:\n• Systems\n• Energy\n• Relationships"}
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
                          placeholder={
                            "Examples:\n• Interdependence\n• Cause and effect\n• Sustainability"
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
                        onChange={(e) =>
                          setPlan((p) => ({ ...p, global_context: e.target.value }))
                        }
                        placeholder="Example: Globalization and sustainability (how human choices affect ecosystems)"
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
                          setPlan((p) => ({
                            ...p,
                            statement_of_inquiry: e.target.value,
                          }))
                        }
                        placeholder={
                          "Guiding questions:\n" +
                          "• What is the big understanding students should take away?\n" +
                          "• What concept(s) and context does it connect?\n\n" +
                          "Example (Science):\n" +
                          "Ecosystems are systems of interactions where energy flows and changes in one part can affect the balance of the whole."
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
                          placeholder={
                            "Examples (Science):\n" +
                            "• What is an ecosystem?\n" +
                            "• What are biotic and abiotic factors?\n" +
                            "• What is a producer, consumer, and decomposer?\n" +
                            "• What is the difference between a food chain and a food web?\n" +
                            "• What does biodiversity mean?"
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
                          placeholder={
                            "Examples (Science):\n" +
                            "• How does energy move through an ecosystem?\n" +
                            "• Why are decomposers essential for ecosystems?\n" +
                            "• How can a change in one population affect others?\n" +
                            "• Why might ecosystems with higher biodiversity be more stable?\n" +
                            "• How does evidence help us explain ecological change?"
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
                        placeholder={
                          "Examples (Science):\n" +
                          "• Should humans intervene to control invasive species? Why or why not?\n" +
                          "• Is it ever acceptable to destroy a habitat for development?\n" +
                          "• Which action has the biggest impact on protecting biodiversity—laws, education, or technology?\n" +
                          "• Are ecosystem changes always negative, or can they be beneficial?\n" +
                          "• Should communities prioritize conservation over economic growth?"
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
                      <Typography sx={{ fontWeight: 900 }}>
                        Learning Experiences
                      </Typography>
                    </Stack>

                    <Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>
                      For now, this is a simple list. We can upgrade this to
                      lesson-by-lesson later.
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
                          learning_experiences: splitBulletLines(e.target.value).map(
                            (line) => ({
                              title: line,
                              description: "",
                            })
                          ),
                        }))
                      }
                      placeholder={
                        "Guiding question: What activities will students do to learn the skills?\n\n" +
                        "Examples:\n" +
                        "• Build food chains using organism cards\n" +
                        "• Create a classroom food web poster\n" +
                        "• Mini-investigation: How light affects plant growth (simple setup)\n" +
                        "• Field observation: Identify biotic/abiotic factors around the school\n" +
                        "• Data task: Graph population changes and infer causes"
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
                      <Typography sx={{ fontWeight: 900 }}>
                        Resources & Differentiation
                      </Typography>
                    </Stack>

                    <Stack spacing={2}>
                      <TextField
                        label="Resources (one per line)"
                        value={joinBulletLines(plan.resources || [])}
                        onChange={(e) =>
                          setPlan((p) => ({
                            ...p,
                            resources: splitBulletLines(e.target.value),
                          }))
                        }
                        placeholder={
                          "Guiding question: What materials will you use?\n\n" +
                          "Examples:\n" +
                          "• Textbook chapter: Ecosystems\n" +
                          "• Food web organism cards\n" +
                          "• Simple lab materials (cups, soil, seeds, light source)\n" +
                          "• Short documentary clip: Food webs & biodiversity"
                        }
                        helperText="One per line. Include books, links, manipulatives, apps, worksheets, etc."
                        multiline
                        minRows={5}
                        fullWidth
                      />
                      <TextField
                        label="Differentiation"
                        value={plan.differentiation}
                        onChange={(e) =>
                          setPlan((p) => ({
                            ...p,
                            differentiation: e.target.value,
                          }))
                        }
                        placeholder={
                          "Guiding questions:\n" +
                          "• How will you support learners who need help?\n" +
                          "• How will you extend advanced learners?\n\n" +
                          "Example:\nProvide word banks (producer/consumer/decomposer), sentence starters for explanations, visual diagrams, and challenge tasks like designing an ecosystem solution plan."
                        }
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
                      <Typography sx={{ fontWeight: 900 }}>
                        Planned Assessments
                      </Typography>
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
                          planned_assessments: splitBulletLines(e.target.value).map(
                            (line) => ({
                              title: line,
                              linked_standard_codes: [],
                              linked_strand_codes: [],
                            })
                          ),
                        }))
                      }
                      placeholder={
                        "Guiding question: How will students show evidence of learning?\n\n" +
                        "Examples:\n" +
                        "• Quiz: Ecosystem vocabulary and food chains\n" +
                        "• Performance task: Build and explain a food web\n" +
                        "• Lab report: Plant growth investigation (data + conclusion)\n" +
                        "• End-of-unit test\n" +
                        "• Short reflection: How humans can protect biodiversity"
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
                            reflections: {
                              ...(p.reflections || {}),
                              before: e.target.value,
                            },
                          }))
                        }
                        placeholder={
                          "Guiding questions:\n" +
                          "• What do students already know?\n" +
                          "• What misconceptions might appear?\n\n" +
                          "Example:\nStudents may think energy cycles (instead of flows). I will start with a simple model showing energy loss at each trophic level."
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
                            reflections: {
                              ...(p.reflections || {}),
                              during: e.target.value,
                            },
                          }))
                        }
                        placeholder={
                          "Guiding questions:\n" +
                          "• What is working well?\n" +
                          "• What needs reteaching?\n\n" +
                          "Example:\nFood web activity worked well; students struggled with decomposers—add a quick demo and more examples next lesson."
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
                            reflections: {
                              ...(p.reflections || {}),
                              after: e.target.value,
                            },
                          }))
                        }
                        placeholder={
                          "Guiding questions:\n" +
                          "• Did students meet the objectives?\n" +
                          "• What will you change next time?\n\n" +
                          "Example:\nMost students can build a food web, but evidence-based explanations were weak—next time add more CER (Claim-Evidence-Reasoning) practice."
                        }
                        helperText="Summarize outcomes and improvements for next time."
                        multiline
                        minRows={4}
                        fullWidth
                      />
                    </Stack>

                    <Divider sx={{ my: 2 }} />

                    <Typography variant="caption" sx={{ color: "text.secondary" }}>
                      Saving writes only to the current school tenant.
                      Standards/Strands are fetched read-only from SUPERADMIN tenant catalog.
                    </Typography>
                  </Paper>

                  <Box sx={{ height: 24 }} />
                </Stack>
              </Box>
            )}
          </Box>
        </Box>
      </Box>

      {/* Share results dialog */}
      <Dialog
        open={shareResultOpen}
        onClose={() => setShareResultOpen(false)}
        fullWidth
        maxWidth="md"
      >
        <DialogTitle sx={{ fontWeight: 900 }}>Unit shared</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.25}>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              We cloned this unit (and tasks) to the selected classes.
            </Typography>

            {Array.isArray(shareResult?.created) && shareResult.created.length ? (
              <Paper
                elevation={0}
                sx={{
                  p: 1.25,
                  borderRadius: 2.5,
                  border: "1px solid rgba(226,232,240,0.9)",
                  bgcolor: "rgba(248,250,252,0.9)",
                }}
              >
                <Stack spacing={1}>
                  {shareResult.created.map((row, idx) => (
                    <Stack
                      key={`${row?.unit_id || idx}`}
                      direction={{ xs: "column", md: "row" }}
                      spacing={1}
                      alignItems={{ xs: "flex-start", md: "center" }}
                      justifyContent="space-between"
                      sx={{
                        p: 1,
                        borderRadius: 2,
                        border: "1px solid rgba(226,232,240,0.9)",
                        bgcolor: "#fff",
                      }}
                    >
                      <Box>
                        <Typography sx={{ fontWeight: 800, fontSize: 13 }}>
                          {row?.target_class_name || "Class"}
                          {row?.target_section_code
                            ? ` • ${row.target_section_code}`
                            : ""}
                        </Typography>
                        <Typography sx={{ color: "text.secondary", fontSize: 12 }}>
                          Unit: {row?.title || "Untitled"} {"  "}•{"  "}
                          Standards: {row?.cloned_standards ?? 0} {"  "}•{"  "}
                          Tasks: {row?.cloned_tasks ?? 0}
                        </Typography>
                        {row?.pdfError ? (
                          <Typography
                            sx={{ color: "warning.main", fontSize: 12, mt: 0.25 }}
                          >
                            PDF: {row.pdfError}
                          </Typography>
                        ) : null}
                      </Box>

                      {row?.target_section_id && row?.unit_id ? (
                        <Button
                          variant="outlined"
                          size="small"
                          sx={{ borderRadius: 999, textTransform: "none" }}
                          onClick={() => {
                            setShareResultOpen(false);
                            navigate(
                              `/teacher/units/${encodeURIComponent(
                                row.target_section_id
                              )}/${encodeURIComponent(row.unit_id)}`
                            );
                          }}
                        >
                          Open unit
                        </Button>
                      ) : null}
                    </Stack>
                  ))}
                </Stack>
              </Paper>
            ) : (
              <Alert severity="info" sx={{ borderRadius: 2 }}>
                Share completed, but no detailed results were returned.
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setShareResultOpen(false)}
            variant="contained"
            sx={{ borderRadius: 999, textTransform: "none" }}
          >
            Done
          </Button>
        </DialogActions>
      </Dialog>

      {/* Share snackbar */}
      <Snackbar
        open={shareSnack.open}
        autoHideDuration={4500}
        onClose={() => setShareSnack((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          severity={shareSnack.severity}
          onClose={() => setShareSnack((s) => ({ ...s, open: false }))}
          sx={{ borderRadius: 2 }}
        >
          {shareSnack.message}
        </Alert>
      </Snackbar>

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
