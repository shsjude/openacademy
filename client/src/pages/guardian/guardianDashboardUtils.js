// client/src/pages/guardian/guardianDashboardUtils.js

export function getSearchParam(search, key) {
  try {
    const qp = new URLSearchParams(search || "");
    return qp.get(key) || "";
  } catch {
    return "";
  }
}

export function safeJsonParse(str) {
  try {
    return JSON.parse(str);
  } catch {
    return null;
  }
}

/**
 * Best-effort section restore (per-student):
 * 1) explicit URL section_id
 * 2) guardian_selected_section_id_{studentId}
 * 3) guardian_last_workspace_{studentId} (JSON { view, section_id })
 * 4) guardian_last_class_url_{studentId} (URL with section_id)
 */
export function getStoredSectionForStudent({ search, studentId }) {
  const urlSection =
    getSearchParam(search, "section_id") || getSearchParam(search, "sectionId");
  if (urlSection) return String(urlSection);

  const sid = String(studentId || "").trim();
  if (!sid) return "";

  // Direct per-student selection
  try {
    const saved = localStorage.getItem(`guardian_selected_section_id_${sid}`);
    if (saved) return String(saved);
  } catch {}

  // Last workspace json
  try {
    const raw = localStorage.getItem(`guardian_last_workspace_${sid}`);
    const parsed = safeJsonParse(raw);
    if (parsed && parsed.section_id) return String(parsed.section_id);
  } catch {}

  // Last class workspace url
  try {
    const lastUrl = localStorage.getItem(`guardian_last_class_url_${sid}`) || "";
    if (lastUrl) {
      const qs = lastUrl.includes("?") ? lastUrl.split("?")[1] : "";
      const sec =
        getSearchParam(qs, "section_id") || getSearchParam(qs, "sectionId");
      if (sec) return String(sec);
    }
  } catch {}

  return "";
}

export function extractSectionIdFromTimetableItem(item) {
  if (!item || typeof item !== "object") return "";
  return (
    item.section_id ||
    item.sectionId ||
    item.section?.section_id ||
    item.section?.id ||
    item.section ||
    ""
  );
}

export function getUnitPlanPdfUrl(unitPlanPdf) {
  if (!unitPlanPdf) return "";

  // Strings can be absolute signed URLs or relative proxy URLs
  if (typeof unitPlanPdf === "string") return unitPlanPdf;

  if (typeof unitPlanPdf === "object") {
    // Accept common wrappers (different backend shapes)
    const nested =
      unitPlanPdf.pdf ||
      unitPlanPdf.unit_plan_pdf ||
      unitPlanPdf.unitPlanPdf ||
      unitPlanPdf.latest_pdf ||
      unitPlanPdf.latestPdf ||
      null;

    if (nested) {
      const resolved = getUnitPlanPdfUrl(nested);
      if (resolved) return resolved;
    }

    return (
      unitPlanPdf.proxy_url ||
      unitPlanPdf.proxyUrl ||
      unitPlanPdf.url ||
      unitPlanPdf.pdf_url ||
      unitPlanPdf.signed_url ||
      unitPlanPdf.signedUrl ||
      unitPlanPdf.href ||
      ""
    );
  }

  return "";
}
