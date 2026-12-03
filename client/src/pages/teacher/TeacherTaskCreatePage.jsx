import { clearDemoSession } from "../../utils/demo";
// C:\Users\otunb\openacademy\client\src\pages\teacher\TeacherTaskCreatePage.jsx
import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useAuth } from "react-oidc-context";
import { useLocation, useNavigate } from "react-router-dom";

import {
  Box,
  Paper,
  Stack,
  Typography,
  Toolbar,
  Button,
  Chip,
  Divider,
  TextField,
  MenuItem,
  CircularProgress,
  Alert,
  Checkbox,
  FormControlLabel,
  FormHelperText,
} from "@mui/material";

import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AddTaskIcon from "@mui/icons-material/AddTask";
import AutoStoriesIcon from "@mui/icons-material/AutoStories";
import FactCheckIcon from "@mui/icons-material/FactCheck";

import TeacherTopBar from "../../components/TeacherTopBar";
import TeacherSidebar from "../../components/TeacherSidebar";
import RichTextEditorLite from "../../components/RichTextEditorLite";
import { apiGet, apiPost } from "./useTeacherTasksApi";
import { API_BASE } from "../../utils/api";

const BRAND_NAME = "SkoolHarbor";

// If user entered "YYYY-MM-DDTHH:mm", we keep it as-is; backend parses Date(v)
function fromLocalDatetimeInputValue(v) {
  if (!v) return null;
  return v;
}

function safeText(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return String(v);
}

function groupStandards(standardsRows = []) {
  // rows come from GET /teacher/units/:unitId => { unit, standards }
  // expected row shape (your backend): { standard_code, standard_title, strand_code, strand_title, ... }
  const map = new Map();
  for (const r of Array.isArray(standardsRows) ? standardsRows : []) {
    const sc = safeText(r?.standard_code || "").trim() || "UNKNOWN";
    if (!map.has(sc)) {
      map.set(sc, {
        standard_code: sc,
        standard_title: safeText(r?.standard_title || "").trim(),
        standard_description: safeText(r?.standard_description || "").trim(),
        strands: [],
      });
    }
    if (r?.strand_code) {
      map.get(sc).strands.push({
        strand_code: safeText(r?.strand_code || "").trim(),
        strand_title: safeText(r?.strand_title || "").trim(),
      });
    }
  }
  return Array.from(map.values());
}

// --- helpers: numeric parsing (prevents NaN) ---
function parsePositiveNumber(value, fallback = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return n;
}
function isPositiveNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0;
}

export default function TeacherTaskCreatePage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const stored = localStorage.getItem("app_user");
  const appUser = stored ? JSON.parse(stored) : null;

  const fullName = appUser?.full_name || "Teacher";
  const school = appUser?.school || appUser?.tenant_name || "Your School";

  // topbar avatar
  const [avatarUrl, setAvatarUrl] = useState(appUser?.avatar_url || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const token = auth?.user?.id_token;

  const authHeaders = useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : null),
    [token]
  );

  // navigation state (coming from Units page inside a class)
  const navState = location?.state || {};
  const initialSectionId =
    navState?.selectedClassId ||
    navState?.selectedSection?.section_id ||
    navState?.section_id ||
    null;

  const initialUnitId = navState?.unitId || navState?.unit_id || null;

  // sidebar data (optional passed; keep your existing UX)
  const [classes, setClasses] = useState(
    Array.isArray(navState?.classes) ? navState.classes : []
  );
  const [classesLoading, setClassesLoading] = useState(
    !!navState?.classesLoading
  );
  const [classesError, setClassesError] = useState(navState?.classesError || "");

  const [selectedClassId, setSelectedClassId] = useState(initialSectionId);
  const selectedSection = navState?.selectedSection || null;

  // units for this class (section)
  const [units, setUnits] = useState(
    Array.isArray(navState?.units) ? navState.units : []
  );
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsError, setUnitsError] = useState("");

  // ✅ Unit standards/strands display (read-only)
  const [attachedStandardsRows, setAttachedStandardsRows] = useState([]);
  const [attachedStdLoading, setAttachedStdLoading] = useState(false);
  const [attachedStdError, setAttachedStdError] = useState("");

  // form fields
  const [unitId, setUnitId] = useState(initialUnitId ? String(initialUnitId) : "");
  const [title, setTitle] = useState("");
  const [type, setType] = useState("FORMATIVE");
  const [dueAt, setDueAt] = useState("");

  // NOTE: keep as string for TextField, but validate before submit
  const [weight, setWeight] = useState("1");

  // ✅ HTML string from editor
  const [description, setDescription] = useState("");
  const [allowDropboxSubmission, setAllowDropboxSubmission] = useState(false);

  // submit state
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [pageOk, setPageOk] = useState("");

  // ---------------- topbar logout (same pattern) ----------------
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

  // ---------------- load classes for sidebar if not passed ----------------
  const fetchClasses = useCallback(async () => {
    if (!authHeaders) return;
    try {
      setClassesLoading(true);
      setClassesError("");
      const data = await apiGet("/teacher/classes", authHeaders);
      setClasses(Array.isArray(data?.items) ? data.items : []);
    } catch (e) {
      setClassesError(e.message || "Failed to load classes");
      setClasses([]);
    } finally {
      setClassesLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    if (!authHeaders) return;
    if (Array.isArray(navState?.classes) && navState.classes.length) return;
    fetchClasses();
  }, [authHeaders, navState?.classes, fetchClasses]);

  // ---------------- load units for this class/section ----------------
  const fetchUnitsForClass = useCallback(
    async (sectionId) => {
      if (!authHeaders || !sectionId) return;
      try {
        setUnitsLoading(true);
        setUnitsError("");
        const data = await apiGet(
          `/teacher/classes/${encodeURIComponent(sectionId)}/units`,
          authHeaders
        );
        const list = Array.isArray(data?.units) ? data.units : [];
        setUnits(list);
      } catch (e) {
        setUnitsError(e.message || "Failed to load units");
        setUnits([]);
      } finally {
        setUnitsLoading(false);
      }
    },
    [authHeaders]
  );

  useEffect(() => {
    if (!authHeaders) return;

    if (!selectedClassId) {
      setPageError(
        "Missing class context. Please go back to Units and open Create Task from inside a class."
      );
      return;
    }

    if (Array.isArray(navState?.units) && navState.units.length) return;

    fetchUnitsForClass(selectedClassId);
  }, [authHeaders, selectedClassId, navState?.units, fetchUnitsForClass]);

  // default unit
  useEffect(() => {
    if (unitId) return;
    if (initialUnitId) {
      setUnitId(String(initialUnitId));
      return;
    }
    if (Array.isArray(units) && units.length > 0) {
      setUnitId(String(units[0]?.unit_id || ""));
    }
  }, [units, unitId, initialUnitId]);

  // ✅ Load the unit (and its attached standards) using the existing endpoint:
  // GET /teacher/units/:unitId  => { unit, standards }
  const fetchUnitForStandardsDisplay = useCallback(
    async (uId) => {
      if (!authHeaders || !uId) return;

      setAttachedStdLoading(true);
      setAttachedStdError("");
      setAttachedStandardsRows([]);

      try {
        const data = await apiGet(`/teacher/units/${encodeURIComponent(uId)}`, authHeaders);

        const rows = Array.isArray(data?.standards) ? data.standards : [];
        setAttachedStandardsRows(rows);

        if (!rows.length) {
          setAttachedStdError(
            "No standards/strands are attached to this Unit yet. Add them in Unit Planning (Edit Unit)."
          );
        }
      } catch (e) {
        setAttachedStdError(e?.message || "Failed to load Unit standards/strands.");
        setAttachedStandardsRows([]);
      } finally {
        setAttachedStdLoading(false);
      }
    },
    [authHeaders]
  );

  useEffect(() => {
    setAttachedStandardsRows([]);
    setAttachedStdError("");
    if (unitId) fetchUnitForStandardsDisplay(unitId);
  }, [unitId, fetchUnitForStandardsDisplay]);

  const grouped = useMemo(
    () => groupStandards(attachedStandardsRows),
    [attachedStandardsRows]
  );

  // ---------------- submit ----------------
  const handleSave = async () => {
    setPageError("");
    setPageOk("");

    if (!authHeaders) {
      setPageError("You are not authenticated.");
      return;
    }

    const uId = String(unitId || "").trim();
    if (!uId) {
      setPageError("Please select a Unit.");
      return;
    }

    const t = String(title || "").trim();
    if (!t) {
      setPageError("Title is required.");
      return;
    }

    const wNum = parsePositiveNumber(weight, 1);
    if (!Number.isFinite(wNum) || wNum <= 0) {
      setPageError("Weight must be a positive number.");
      return;
    }

    // Normalize "empty" HTML
    const html = String(description || "").trim();
    const textOnly = html
      .replace(/<\/?[^>]+(>|$)/g, "")
      .replace(/\u00A0/g, " ")
      .trim();
    const normalizedDesc = textOnly.length ? html : "";

    const payload = {
      title: t,
      type: String(type || "FORMATIVE").toUpperCase().trim(),
      weight: wNum,
      due_at: fromLocalDatetimeInputValue(dueAt) || null,
      description: normalizedDesc || null,
      allow_dropbox_submission: !!allowDropboxSubmission,
      // standards/strands are read-only here (attached to Unit)
    };

    try {
      setSaving(true);

      const created = await apiPost(
        `/teacher/units/${encodeURIComponent(uId)}/tasks`,
        authHeaders,
        payload
      );

      setPageOk("Task created successfully.");

      navigate("/teacher/units", {
        replace: true,
        state: {
          selectedClassId: selectedClassId || null,
          taskCreated: true,
          createdTask: created,
        },
      });
    } catch (e) {
      setPageError(e.message || "Failed to create task");
    } finally {
      setSaving(false);
    }
  };

  const pageTitle = "Create New Task";
  const activeView = "units";

  const weightHasError = useMemo(() => {
    if (weight === "" || weight === null || weight === undefined) return true;
    return !isPositiveNumber(weight);
  }, [weight]);

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: (theme) => theme.palette.grey[50],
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
        sidebarMobileOpen={false}
        onToggleSidebar={() => {}}
        searchValue=""
        onSearchChange={() => {}}
        onSearchSubmit={() => {}}
      />

      <Toolbar />

      <Box sx={{ flexGrow: 1, display: "flex", alignItems: "stretch", pb: 3 }}>
        <TeacherSidebar
          activeView={activeView}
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
          selectedClassId={selectedClassId}
          selectedSection={selectedSection}
          classes={classes}
          classesLoading={classesLoading}
          classesError={classesError}
          onSelectClass={(sectionId) => {
            // If teacher changes class here, units should reload and unit selection should reset.
            setSelectedClassId(sectionId);
            setUnits([]);
            setUnitId("");
            setAttachedStandardsRows([]);
            setAttachedStdError("");
            setUnitsError("");
            if (sectionId) fetchUnitsForClass(sectionId);
          }}
          mobileOpen={false}
          onCloseMobile={() => {}}
        />

        <Box
          sx={{
            flexGrow: 1,
            px: { xs: 2.5, md: 4 },
            pt: { xs: 2, md: 3 },
            pb: 4,
          }}
        >
          <Box sx={{ maxWidth: 1100, mx: "auto" }}>
            <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 2 }}>
              <Button
                startIcon={<ArrowBackIcon />}
                onClick={() => navigate(-1)}
                variant="outlined"
                sx={{ borderRadius: 999 }}
              >
                Back
              </Button>

              <Chip
                icon={<AddTaskIcon />}
                label={pageTitle}
                variant="outlined"
                sx={{ borderRadius: 999, fontWeight: 700 }}
              />
            </Stack>

            <Paper
              elevation={3}
              sx={{
                p: { xs: 2, md: 2.5 },
                borderRadius: 3,
                backgroundColor: "#ffffff",
                border: "1px solid rgba(226,232,240,0.9)",
              }}
            >
              <Stack spacing={2.25}>
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 900, mb: 0.5 }}>
                    Task Details
                  </Typography>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    You are creating this task inside a class. The task will be locked to this class section automatically.
                  </Typography>
                </Box>

                <Divider />

                {(pageError || pageOk) && (
                  <Stack spacing={1}>
                    {pageError && <Alert severity="error">{pageError}</Alert>}
                    {pageOk && <Alert severity="success">{pageOk}</Alert>}
                  </Stack>
                )}

                {/* Unit (no Class dropdown here; class context comes from sidebar/route state) */}
                <TextField
                  select
                  label="Unit"
                  value={unitId || ""}
                  onChange={(e) => setUnitId(e.target.value || "")}
                  fullWidth
                  disabled={!selectedClassId || unitsLoading}
                  helperText={
                    unitsError
                      ? unitsError
                      : !selectedClassId
                      ? "Missing class context"
                      : unitsLoading
                      ? "Loading units…"
                      : "Select the unit this task belongs to"
                  }
                >
                  {(units || []).map((u) => (
                    <MenuItem key={u.unit_id} value={u.unit_id}>
                      {u.title || u.unit_title || u.name || "Unit"}
                      {u.term_number ? ` • Term ${u.term_number}` : ""}
                    </MenuItem>
                  ))}
                </TextField>

                {/* Title */}
                <TextField
                  label="Title *"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Quiz: Photosynthesis Basics"
                  fullWidth
                  inputProps={{ maxLength: 200 }}
                />

                {/* Type, Due, Weight */}
                <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems="stretch">
                  <TextField
                    select
                    label="Type *"
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                    fullWidth
                    helperText="FORMATIVE or SUMMATIVE"
                  >
                    <MenuItem value="FORMATIVE">FORMATIVE</MenuItem>
                    <MenuItem value="SUMMATIVE">SUMMATIVE</MenuItem>
                  </TextField>

                  <TextField
                    label="Due Date & Time"
                    type="datetime-local"
                    value={dueAt}
                    onChange={(e) => setDueAt(e.target.value)}
                    fullWidth
                    InputLabelProps={{ shrink: true }}
                    helperText="Optional"
                  />

                  <TextField
                    label="Weight"
                    type="number"
                    value={String(weight)}
                    onChange={(e) => setWeight(e.target.value)}
                    fullWidth
                    error={weightHasError}
                    inputProps={{ min: 0.01, step: 0.25 }}
                    helperText={weightHasError ? "Must be a positive number" : "out of 100%"}
                  />
                </Stack>

                {/* ✅ Standards & Strands (READ-ONLY display) */}
                <Paper
                  elevation={0}
                  sx={{
                    p: 2,
                    borderRadius: 3,
                    backgroundColor: "rgba(248,250,252,0.8)",
                    border: "1px solid rgba(226,232,240,0.9)",
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <AutoStoriesIcon fontSize="small" />
                    <Typography sx={{ fontWeight: 900 }}>Standards & Strands</Typography>

                    {attachedStdLoading && (
                      <Chip
                        size="small"
                        label="Loading…"
                        variant="outlined"
                        sx={{ borderRadius: 999, ml: "auto" }}
                      />
                    )}

                    <Chip
                      size="small"
                      label="Read-only"
                      variant="outlined"
                      sx={{ borderRadius: 999, ml: attachedStdLoading ? 1 : "auto" }}
                    />
                  </Stack>

                  <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.25 }}>
                    These are the standards/strands already attached to this Unit. To change them, edit the Unit.
                  </Typography>

                  {attachedStdError && (
                    <Alert severity="warning" sx={{ mb: 1.5 }}>
                      {attachedStdError}
                    </Alert>
                  )}

                  {!attachedStdLoading && grouped.length > 0 && (
                    <Stack spacing={1.25}>
                      {grouped.map((g) => (
                        <Box
                          key={g.standard_code}
                          sx={{
                            p: 1.25,
                            borderRadius: 2,
                            border: "1px solid rgba(226,232,240,0.9)",
                            backgroundColor: "#fff",
                          }}
                        >
                          <Stack
                            direction="row"
                            spacing={1}
                            alignItems="center"
                            sx={{ mb: 0.75, flexWrap: "wrap" }}
                          >
                            <Chip
                              size="small"
                              label={g.standard_code}
                              sx={{ borderRadius: 999, fontWeight: 800 }}
                            />
                            <Typography sx={{ fontWeight: 800 }}>
                              {g.standard_title || "Standard"}
                            </Typography>
                          </Stack>

                          {g.strands?.length > 0 ? (
                            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
                              {g.strands.map((s) => (
                                <Chip
                                  key={`${g.standard_code}-${s.strand_code}`}
                                  size="small"
                                  variant="outlined"
                                  label={`${s.strand_code}${s.strand_title ? ` — ${s.strand_title}` : ""}`}
                                  sx={{ borderRadius: 999 }}
                                />
                              ))}
                            </Stack>
                          ) : (
                            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                              No strands attached for this standard.
                            </Typography>
                          )}
                        </Box>
                      ))}
                    </Stack>
                  )}

                  {!attachedStdLoading && !grouped.length && !attachedStdError && (
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                      No standards/strands found.
                    </Typography>
                  )}
                </Paper>

                {/* Description + Dropbox submission */}
                <Paper
                  elevation={0}
                  sx={{
                    p: 2,
                    borderRadius: 3,
                    backgroundColor: "rgba(248,250,252,0.8)",
                    border: "1px solid rgba(226,232,240,0.9)",
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <FactCheckIcon fontSize="small" />
                    <Typography sx={{ fontWeight: 900 }}>Task Description</Typography>
                    <Chip
                      size="small"
                      label="Students will see this"
                      variant="outlined"
                      sx={{ borderRadius: 999, ml: "auto" }}
                    />
                  </Stack>

                  <RichTextEditorLite
                    value={description}
                    onChange={setDescription}
                    placeholder="Explain what students must do, what to submit, and any rules. Use bullets/numbering for steps."
                    disabled={saving}
                    minHeight={170}
                    pasteLinesAsBullets
                  />

                  <FormHelperText sx={{ mt: 0.75 }}>
                    Tip: Use Tab / Shift+Tab to indent/outdent bullet points.
                  </FormHelperText>

                  <Divider sx={{ my: 2 }} />

                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={allowDropboxSubmission}
                        onChange={(e) => setAllowDropboxSubmission(e.target.checked)}
                      />
                    }
                    label="Allow Dropbox submission (students will submit a file)"
                  />
                </Paper>

                {/* Actions */}
                <Stack
                  direction={{ xs: "column", md: "row" }}
                  spacing={1.5}
                  alignItems={{ xs: "stretch", md: "center" }}
                  justifyContent="flex-end"
                >
                  <Button
                    variant="outlined"
                    sx={{ borderRadius: 999 }}
                    onClick={() => navigate("/teacher/units")}
                    disabled={saving}
                  >
                    Cancel
                  </Button>

                  <Button
                    variant="contained"
                    color="success"
                    startIcon={saving ? <CircularProgress size={18} /> : <AddTaskIcon />}
                    sx={{ borderRadius: 999, px: 3 }}
                    onClick={handleSave}
                    disabled={saving || !selectedClassId || !unitId || weightHasError}
                  >
                    {saving ? "Saving…" : "Create Task"}
                  </Button>
                </Stack>
              </Stack>
            </Paper>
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
