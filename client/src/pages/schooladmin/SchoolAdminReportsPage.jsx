// /client/src/pages/schooladmin/SchoolAdminReportsPage.jsx
import React from "react";
import { useAuth } from "react-oidc-context";
import { useNavigate } from "react-router-dom";

import {
  Box,
  Paper,
  Typography,
  Stack,
  Button,
  Stepper,
  Step,
  StepLabel,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  TextField,
  Divider,
  CircularProgress,
  Alert,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";

import SchoolAdminSidebar from "../../components/SchoolAdminSidebar";
import SchoolAdminTopBar from "../../components/SchoolAdminTopBar";

import RichTextEditorLite from "../../components/RichTextEditorLite";

// ✅ Keep consistent with the rest of the app
const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

function getBearerToken(auth) {
  const token = auth?.user?.id_token || auth?.user?.access_token;
  return token ? `Bearer ${token}` : "";
}

async function fetchJson(url, { method = "GET", token = "", body } = {}) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (token) headers.Authorization = token;

  console.log("🟦 [fetchJson] REQUEST", {
    method,
    url,
    hasToken: !!token,
    body,
  });

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();

  console.log("🟦 [fetchJson] RESPONSE", {
    url,
    status: res.status,
    statusText: res.statusText,
    text,
  });

  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const msg = data?.error || data?.detail || res.statusText || "Request failed";
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

const STEPS = ["Scope & term", "Principal newsletter", "Preview & generate"];

const REPORT_TYPES = [
  { label: "Mid Term 1", value: "MIDTERM1" },
  { label: "Mid Term 2", value: "MIDTERM2" },
  { label: "Full Term", value: "FULLTERM" },
];

const SCOPES = [
  { label: "Whole school", value: "WHOLE_SCHOOL" },
  { label: "Grade level", value: "YEAR_LEVEL" },
];

const YEAR_LEVELS = [
  "Year 1",
  "Year 2",
  "Year 3",
  "Year 4",
  "Year 5",
  "Year 6",
  "Year 7",
  "Year 8",
  "Year 9",
  "Year 10",
  "Year 11",
  "Year 12",
];

export default function SchoolAdminReportsPage() {
  const auth = useAuth();
  const navigate = useNavigate();

  const [activeView, setActiveView] = React.useState("reports");
  const [mobileOpen, setMobileOpen] = React.useState(false);

  // basic responsive flag (matches other schooladmin pages style)
  const [isMdUp, setIsMdUp] = React.useState(window.innerWidth >= 900);
  React.useEffect(() => {
    const onResize = () => setIsMdUp(window.innerWidth >= 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const token = React.useMemo(() => getBearerToken(auth), [auth]);

  const appUser = React.useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("app_user") || "null");
    } catch {
      return null;
    }
  }, []);

  const fullName = appUser?.full_name || appUser?.fullName || "School Admin";
  const school =
    appUser?.tenant_name || appUser?.school_name || appUser?.tenant || "School";

  const [step, setStep] = React.useState(0);

  const [scope, setScope] = React.useState("WHOLE_SCHOOL");
  const [yearLevel, setYearLevel] = React.useState("");
  const [academicYear, setAcademicYear] = React.useState("");
  const [termNumber, setTermNumber] = React.useState(1);
  const [reportType, setReportType] = React.useState("FULLTERM");
  const [principalCommentHtml, setPrincipalCommentHtml] = React.useState("");

  // Convert the rich HTML from RichTextEditorLite to plain text that PDFKit can render.
  // ✅ Keeps existing PDF styling the same (PDF still draws plain text), while allowing
  // admins to author bullet points / headings in the editor.

  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewError, setPreviewError] = React.useState("");
  const [previewData, setPreviewData] = React.useState(null);

  const [generateLoading, setGenerateLoading] = React.useState(false);
  const [generateError, setGenerateError] = React.useState("");
  const [generateResult, setGenerateResult] = React.useState(null);
  const [downloadLinks, setDownloadLinks] = React.useState([]);
  const [downloadLinksError, setDownloadLinksError] = React.useState("");

  // Console/progress modal (for "real-time" feel)
  const [progressOpen, setProgressOpen] = React.useState(false);
  const [progressTitle, setProgressTitle] = React.useState("Generating…");
  const [progressLogs, setProgressLogs] = React.useState([]);

  const pushProgressLog = React.useCallback((line) => {
    setProgressLogs((prev) => [
      ...prev,
      { t: new Date().toLocaleTimeString(), line: String(line || "") },
    ]);
  }, []);

  // PDF preview modal
  const [previewPdfOpen, setPreviewPdfOpen] = React.useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = React.useState("");
  const [previewPdfMeta, setPreviewPdfMeta] = React.useState(null);

  // avatar/topbar props (kept simple; consistent with the "dumb" topbar signature)
  const fileInputRef = React.useRef(null);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);

  const avatarUrl =
    appUser?.avatar_url ||
    appUser?.avatarUrl ||
    auth?.user?.profile?.picture ||
    "";

  const onLogout = () => {
    try {
      localStorage.removeItem("app_user");
    } catch {}
    navigate("/login", { replace: true });
  };

  const onAvatarClick = () => {
    if (uploadingAvatar) return;
    if (fileInputRef.current) fileInputRef.current.click();
  };

  const onAvatarSelected = async (e) => {
    // You already have avatar upload elsewhere; this page keeps behavior minimal.
    setUploadingAvatar(false);
    e.target.value = "";
  };

  const canGoNextScope =
    !!academicYear &&
    !!termNumber &&
    !!reportType &&
    (scope !== "YEAR_LEVEL" || !!yearLevel);

  const handleNext = () => {
    if (step === 0 && !canGoNextScope) return;
    if (step < STEPS.length - 1) setStep((s) => s + 1);
  };

  const handleBack = () => {
    if (step > 0) setStep((s) => s - 1);
  };

  const resetPreviewAndResult = () => {
    setPreviewError("");
    setPreviewData(null);
    setGenerateError("");
    setGenerateResult(null);
    setDownloadLinks([]);
    setDownloadLinksError("");
    setPreviewPdfOpen(false);
    setPreviewPdfUrl("");
    setPreviewPdfMeta(null);
    setProgressOpen(false);
    setProgressLogs([]);
  };

  React.useEffect(() => {
    // if user changes scope/term settings, reset preview/result so it doesn't lie
    resetPreviewAndResult();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, yearLevel, academicYear, termNumber, reportType]);

  const handlePreview = async () => {
    setPreviewError("");
    setPreviewData(null);

    setPreviewLoading(true);
    try {
      const body = {
        scope,
        yearLevel: scope === "YEAR_LEVEL" ? yearLevel : null,
        academicYear,
        termNumber: Number(termNumber),
        reportType,
        // Send the exact editor HTML to the backend.
        principalComment: principalCommentHtml,
      };

      // 1) Try real PDF preview if backend supports it
      try {
        const data = await fetchJson(
          `${API_BASE}/schooladmin/reports/preview-pdf`,
          { method: "POST", token, body }
        );

        setPreviewData(data);
        if (data?.url) {
          setPreviewPdfUrl(data.url);
          setPreviewPdfMeta({
            sample_student: data.sample_student,
            expires_in_seconds: data.expires_in_seconds,
          });
          setPreviewPdfOpen(true);
        }
        return;
      } catch (e) {
        const msg = String(e?.message || "");
        // If endpoint doesn't exist, we fall back to JSON preview
        if (!msg.toLowerCase().includes("not found")) throw e;
      }

      // 2) JSON preview fallback (existing backend behavior)
      const data2 = await fetchJson(`${API_BASE}/schooladmin/reports/generate`, {
        method: "POST",
        token,
        body: { ...body, preview: true },
      });

      setPreviewData(data2);

      // Show the JSON in the console modal (so admin still sees something)
      setProgressLogs([]);
      setProgressTitle("Preview (JSON sample)");
      setProgressOpen(true);
      pushProgressLog("Backend does not support /preview-pdf yet.");
      pushProgressLog("Showing JSON sample preview instead.");
      pushProgressLog(JSON.stringify(data2?.sample?.[0] || data2, null, 2));
    } catch (err) {
      setPreviewError(err.message || "Preview failed");
      console.error("[SchoolAdminReportsPage] preview error:", err);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleGenerate = async () => {
    setGenerateError("");
    setGenerateResult(null);
    let success = false;
    setDownloadLinks([]);
    setDownloadLinksError("");

    setGenerateLoading(true);
    setProgressLogs([]);
    setProgressTitle("Generating reports");
    setProgressOpen(true);

    const body = {
      scope,
      yearLevel: scope === "YEAR_LEVEL" ? yearLevel : null,
      academicYear,
      termNumber: Number(termNumber),
      reportType,
      principalCommentHtml: principalCommentHtml,
      principalComment: principalCommentHtml,
      preview: false,
    };

    try {
      pushProgressLog("Validating selection…");
      pushProgressLog(
        `Scope=${scope}, YearLevel=${scope === "YEAR_LEVEL" ? yearLevel : "—"}, AcademicYear=${academicYear}, Term=${termNumber}, Type=${reportType}`
      );
      pushProgressLog("Starting generation…");

      const data = await fetchJson(`${API_BASE}/schooladmin/reports/generate`, {
        method: "POST",
        token,
        body,
      });

      setGenerateResult(data);
      pushProgressLog(`Generated ${data?.count || 0} report(s).`);

      // Build quick download links (first 5) using signed-url endpoint (if report_id is present)
      try {
        const list = Array.isArray(data?.generated) ? data.generated : [];
        const first = list.slice(0, 5).filter((x) => x?.report_id);

        if (!first.length) {
          pushProgressLog("No report_id returned for quick downloads.");
          return;
        }

        pushProgressLog("Fetching signed download links (first 5)…");
        const urls = await Promise.all(
          first.map(async (r) => {
            const signed = await fetchJson(
              `${API_BASE}/schooladmin/reports/${r.report_id}/signed-url`,
              { method: "GET", token }
            );
            return {
              report_id: r.report_id,
              student_id: r.student_id,
              url: signed?.url || "",
            };
          })
        );

        const okUrls = urls.filter((u) => !!u.url);
        setDownloadLinks(okUrls);
        pushProgressLog(`Ready: ${okUrls.length} quick download link(s).`);
      } catch (e) {
        console.error("[SchoolAdminReportsPage] signed-url error:", e);
        setDownloadLinksError(e?.message || "Failed to fetch download links");
        pushProgressLog(`Warning: ${e?.message || "Failed to fetch signed urls"}`);
      }
      pushProgressLog("✅ Done.");
      success = true;

    } catch (err) {
      setGenerateError(err.message || "Generation failed");
      console.error("[SchoolAdminReportsPage] generate error:", err);
      pushProgressLog(`ERROR: ${err.message || "Generation failed"}`);
    } finally {
      setGenerateLoading(false);
      if (success) {
        // Auto-close the progress modal shortly after a successful generation
        setTimeout(() => setProgressOpen(false), 600);
      }
    }
  };

  const content = (
    <Box sx={{ p: { xs: 2, md: 3 } }}>
      <Paper sx={{ p: { xs: 2, md: 3 }, borderRadius: 3 }}>
        <Stack spacing={1}>
          <Typography variant="h5" fontWeight={700}>
            Academic Reports
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Generate ManageBac-style term reports for active students. You can
            preview a sample before generating.
          </Typography>
        </Stack>

        <Box sx={{ mt: 3 }}>
          <Stepper activeStep={step} alternativeLabel>
            {STEPS.map((label) => (
              <Step key={label}>
                <StepLabel>{label}</StepLabel>
              </Step>
            ))}
          </Stepper>
        </Box>

        <Divider sx={{ my: 3 }} />

        {/* STEP 0 */}
        {step === 0 && (
          <Stack spacing={2}>
            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <FormControl fullWidth>
                <InputLabel id="scope-label">Scope</InputLabel>
                <Select
                  labelId="scope-label"
                  value={scope}
                  label="Scope"
                  onChange={(e) => setScope(e.target.value)}
                >
                  {SCOPES.map((s) => (
                    <MenuItem key={s.value} value={s.value}>
                      {s.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              {scope === "YEAR_LEVEL" && (
                <FormControl fullWidth>
                  <InputLabel id="yearlevel-label">Grade level</InputLabel>
                  <Select
                    labelId="yearlevel-label"
                    value={yearLevel}
                    label="Grade level"
                    onChange={(e) => setYearLevel(e.target.value)}
                  >
                    {YEAR_LEVELS.map((y) => (
                      <MenuItem key={y} value={y}>
                        {y}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            </Stack>

            <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
              <TextField
                fullWidth
                label="Academic Year"
                placeholder="e.g. 2025/2026"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
              />

              <FormControl fullWidth>
                <InputLabel id="term-label">Term</InputLabel>
                <Select
                  labelId="term-label"
                  value={termNumber}
                  label="Term"
                  onChange={(e) => setTermNumber(e.target.value)}
                >
                  <MenuItem value={1}>Term 1</MenuItem>
                  <MenuItem value={2}>Term 2</MenuItem>
                  <MenuItem value={3}>Term 3</MenuItem>
                </Select>
              </FormControl>

              <FormControl fullWidth>
                <InputLabel id="rtype-label">Report type</InputLabel>
                <Select
                  labelId="rtype-label"
                  value={reportType}
                  label="Report type"
                  onChange={(e) => setReportType(e.target.value)}
                >
                  {REPORT_TYPES.map((r) => (
                    <MenuItem key={r.value} value={r.value}>
                      {r.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Stack>

            {!canGoNextScope && (
              <Alert severity="info">
                Please choose scope and fill the required fields (Academic Year,
                Term, Report Type
                {scope === "YEAR_LEVEL" ? ", Grade level" : ""}).
              </Alert>
            )}
          </Stack>
        )}

        {/* STEP 1 */}
        {step === 1 && (
          <Stack spacing={2}>
            <Alert severity="info">
              This text becomes page 2 of every report (Principal's
              newsletter/letter). You’ll still be able to preview before
              generating.
            </Alert>

            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                Principal newsletter
              </Typography>

              <RichTextEditorLite
                value={principalCommentHtml}
                onChange={setPrincipalCommentHtml}
                placeholder="Write the principal's letter here..."
                minHeight={220}
              />
            </Box>

            <Typography variant="caption" color="text.secondary">
              Tip: keep it professional, supportive, and term-specific.
            </Typography>
          </Stack>
        )}

        {/* STEP 2 */}
        {step === 2 && (
          <Stack spacing={2}>
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
              <Stack
                direction={{ xs: "column", md: "row" }}
                spacing={1}
                alignItems={{ xs: "stretch", md: "center" }}
              >
                <Typography
                  variant="subtitle1"
                  fontWeight={700}
                  sx={{ flexGrow: 1 }}
                >
                  Selection
                </Typography>

                <Stack direction="row" spacing={1} flexWrap="wrap">
                  <Chip
                    label={
                      scope === "WHOLE_SCHOOL"
                        ? "Whole school"
                        : `Grade level: ${yearLevel}`
                    }
                  />
                  <Chip label={`Academic Year: ${academicYear || "—"}`} />
                  <Chip label={`Term ${Number(termNumber)}`} />
                  <Chip label={reportType} />
                </Stack>
              </Stack>
            </Paper>

            {previewError && <Alert severity="error">{previewError}</Alert>}
            {generateError && <Alert severity="error">{generateError}</Alert>}

            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <Button
                variant="contained"
                onClick={handlePreview}
                disabled={previewLoading || generateLoading || !canGoNextScope}
              >
                {previewLoading ? (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={18} color="inherit" />
                    <span>Previewing…</span>
                  </Stack>
                ) : (
                  "Preview sample"
                )}
              </Button>

              <Button
                variant="contained"
                color="success"
                onClick={handleGenerate}
                disabled={generateLoading || previewLoading || !canGoNextScope}
              >
                {generateLoading ? (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={18} color="inherit" />
                    <span>Generating…</span>
                  </Stack>
                ) : (
                  "Generate reports"
                )}
              </Button>
            </Stack>

            {previewData?.mode === "preview" && (
              <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                <Stack spacing={1}>
                  <Typography variant="subtitle1" fontWeight={700}>
                    Preview (sample)
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Showing sample data for the first{" "}
                    {previewData?.sample?.length || 0} student(s) out of{" "}
                    {previewData?.count || 0}.
                  </Typography>

                  {(previewData?.sample || []).map((r) => (
                    <Paper
                      key={r.student.student_id}
                      variant="outlined"
                      sx={{ p: 2, borderRadius: 2 }}
                    >
                      <Typography fontWeight={700}>
                        {r.student.student_name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Student No: {r.student.student_no || "—"} • Year:{" "}
                        {r.student.year_level || "—"}
                      </Typography>

                      <Divider sx={{ my: 1.5 }} />

                      <Stack spacing={1}>
                        {(r.subjects || []).map((s, idx) => (
                          <Box key={`${s.section_id}-${idx}`}>
                            <Typography variant="body2" fontWeight={600}>
                              {s.class_name} ({s.section_code}) — Term Grade:{" "}
                              {s.term_percent === null ||
                              s.term_percent === undefined
                                ? "—"
                                : `${s.term_percent}%`}
                            </Typography>
                            <Typography
                              variant="caption"
                              color="text.secondary"
                            >
                              Teacher comment:{" "}
                              {s.teacher_comment ? "Yes" : "No"}
                            </Typography>
                          </Box>
                        ))}
                      </Stack>
                    </Paper>
                  ))}
                </Stack>
              </Paper>
            )}

            {generateResult?.mode === "generated" && (
              <Stack spacing={1}>
                <Alert severity="success">
                  Generated {generateResult?.count || 0} report(s) successfully.
                </Alert>

                {downloadLinksError ? (
                  <Alert severity="warning">{downloadLinksError}</Alert>
                ) : null}

                {downloadLinks?.length ? (
                  <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                    <Stack spacing={1}>
                      <Typography variant="subtitle2" fontWeight={700}>
                        Quick downloads (first {downloadLinks.length})
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        These links open the generated PDF in a new tab.
                      </Typography>

                      <Stack
                        direction="row"
                        spacing={1}
                        flexWrap="wrap"
                        useFlexGap
                      >
                        {downloadLinks.map((d) => (
                          <Button
                            key={d.report_id}
                            size="small"
                            variant="outlined"
                            onClick={() =>
                              window.open(
                                d.url,
                                "_blank",
                                "noopener,noreferrer"
                              )
                            }
                          >
                            Download ({String(d.student_id).slice(0, 6)}…)
                          </Button>
                        ))}
                      </Stack>
                    </Stack>
                  </Paper>
                ) : (
                  <Typography variant="caption" color="text.secondary">
                    No download links yet (backend must return report_id in
                    generated[]).
                  </Typography>
                )}
              </Stack>
            )}
          </Stack>
        )}

        <Divider sx={{ my: 3 }} />

        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
        >
          <Button
            onClick={handleBack}
            disabled={step === 0 || previewLoading || generateLoading}
          >
            Back
          </Button>

          <Stack direction="row" spacing={2}>
            {step < STEPS.length - 1 ? (
              <Button
                variant="contained"
                onClick={handleNext}
                disabled={
                  (step === 0 && !canGoNextScope) ||
                  previewLoading ||
                  generateLoading
                }
              >
                Next
              </Button>
            ) : (
              <Button
                variant="outlined"
                onClick={() => setStep(0)}
                disabled={previewLoading || generateLoading}
              >
                Start over
              </Button>
            )}
          </Stack>
        </Stack>
      </Paper>

      {/* Progress/console modal */}
      <Dialog open={progressOpen} onClose={() => setProgressOpen(false)} fullWidth maxWidth="md">
        <DialogTitle sx={{ pr: 6 }}>
          {progressTitle}
          <IconButton
            aria-label="close"
            onClick={() => setProgressOpen(false)}
            sx={{ position: "absolute", right: 8, top: 8 }}
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ fontFamily: "monospace" }}>
          <Box
            sx={{
              bgcolor: "grey.100",
              borderRadius: 2,
              p: 2,
              maxHeight: 320,
              overflow: "auto",
              whiteSpace: "pre-wrap",
              fontSize: 12.5,
              lineHeight: 1.45,
            }}
          >
            {progressLogs.length ? (
              progressLogs.map((l, idx) => (
                <div key={idx}>
                  [{l.t}] {l.line}
                </div>
              ))
            ) : (
              <div>…</div>
            )}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setProgressOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* PDF preview modal */}
      <Dialog open={previewPdfOpen} onClose={() => setPreviewPdfOpen(false)} fullWidth maxWidth="lg">
        <DialogTitle sx={{ pr: 6 }}>
          PDF Preview
          <IconButton
            aria-label="close"
            onClick={() => setPreviewPdfOpen(false)}
            sx={{ position: "absolute", right: 8, top: 8 }}
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1}>
            <Typography variant="body2" color="text.secondary">
              {previewPdfMeta?.sample_student?.student_name
                ? `Sample student: ${previewPdfMeta.sample_student.student_name}`
                : ""}
            </Typography>

            {previewPdfUrl ? (
              <Box sx={{ width: "100%", height: "75vh", borderRadius: 2, overflow: "hidden", border: "1px solid", borderColor: "divider" }}>
                <iframe
                  title="Report preview"
                  src={previewPdfUrl}
                  style={{ width: "100%", height: "100%", border: "none" }}
                />
              </Box>
            ) : (
              <Alert severity="warning">No preview URL returned.</Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            variant="outlined"
            onClick={() => previewPdfUrl && window.open(previewPdfUrl, "_blank", "noopener,noreferrer")}
            disabled={!previewPdfUrl}
          >
            Open in new tab
          </Button>
          <Button onClick={() => setPreviewPdfOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );

  return (
    <Box sx={{ display: "flex" }}>
      <SchoolAdminTopBar
        isMdUp={isMdUp}
        onOpenMobileNav={() => setMobileOpen(true)}
        fullName={fullName}
        school={school}
        avatarUrl={avatarUrl}
        uploadingAvatar={uploadingAvatar}
        fileInputRef={fileInputRef}
        onAvatarSelected={onAvatarSelected}
        onAvatarClick={onAvatarClick}
        onLogout={onLogout}
      />

      <SchoolAdminSidebar
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
        activeView={activeView}
        onViewChange={(v) => {
          setActiveView(v);
          if (v === "reports") navigate("/schooladmin/reports");
          if (v === "dashboard") navigate("/schooladmin/dashboard");
          if (v === "users") navigate("/schooladmin/users");
          if (v === "sections") navigate("/schooladmin/sections");
        }}
      />

      {/* Content area: account for fixed top bar */}
      <Box component="main" sx={{ flexGrow: 1, pt: { xs: 8, md: 9 }, width: "100%" }}>
        {content}
      </Box>
    </Box>
  );
}
