//C:\Users\otunb\openacademy\client\src\pages\teacher\useTeacherUnits.jsx
import React from "react";

const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null) return;
    const s = String(v);
    if (!s.length) return;
    sp.set(k, s);
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

async function readJsonSafe(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function apiRequest(path, { method = "GET", headers = {}, body } = {}) {
  const res = await fetch(`${API_BASE}${path}`, { method, headers, body });
  const data = await readJsonSafe(res);

  if (!res.ok) {
    const msg =
      (data && (data.error || data.message)) ||
      `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function tryMany(candidates = []) {
  let lastErr = null;
  for (const fn of candidates) {
    try {
      const { path, options } = fn();
      // eslint-disable-next-line no-await-in-loop
      return await apiRequest(path, options);
    } catch (e) {
      lastErr = e;
      if (e?.status !== 404 && e?.status !== 405) throw e;
    }
  }
  throw lastErr || new Error("Request failed");
}

function isCambridgeLikeCurriculum(curriculum_name) {
  const cn = String(curriculum_name || "").trim().toLowerCase();
  if (!cn) return false;
  return /(cambridge|igcse|cie|o\s*level|as\s*level|a\s*level)/i.test(cn);
}

/**
 * ✅ IMPORTANT FIX:
 * Only normalize numeric codes (e.g. "0580") into "MATH-0580"
 * for Cambridge/IGCSE-like curricula.
 *
 * This prevents non-Cambridge subjects (eg NERDC Math / PYP) from
 * being accidentally rewritten and matching the wrong catalog rows.
 */
function normalizeSubjectCode(subject_code, subject_name, curriculum_name) {
  if (!subject_code) return subject_code;

  const sc = String(subject_code).trim();

  // already looks like "MATH-0580"
  if (/[A-Za-z]+-\d{3,6}/.test(sc)) return sc.toUpperCase();

  // only apply numeric rewrite for Cambridge-like curricula
  if (!isCambridgeLikeCurriculum(curriculum_name)) return sc;

  // numeric-only (e.g. 0580) => try extract from subject_name
  if (/^\d{3,6}$/.test(sc) && subject_name) {
    const name = String(subject_name);
    const m = name.match(/\b([A-Za-z]+-\d{3,6})\b/);
    if (m?.[1]) return m[1].toUpperCase();
  }

  return sc;
}

export function useTeacherUnits({ authHeaders } = {}) {
  const headers = React.useMemo(() => {
    const base = { Accept: "application/json" };
    if (authHeaders && typeof authHeaders === "object") {
      Object.assign(base, authHeaders);
    }
    return base;
  }, [authHeaders]);

  const jsonHeaders = React.useMemo(() => {
    return { ...headers, "Content-Type": "application/json" };
  }, [headers]);

  const fetchCatalogStandards = React.useCallback(
    async ({
      school_subject_id,
      subject_id,
      subject_code,
      subject_name,
      curriculum_name,
      level,
      q,
      year_level,
      include_strands,
    } = {}) => {
      if (!headers?.Authorization) throw new Error("Not authenticated");

      const normalizedSubjectCode = normalizeSubjectCode(
        subject_code,
        subject_name,
        curriculum_name
      );

      const params = {
        ...(school_subject_id ? { school_subject_id } : {}),
        ...(subject_id ? { subject_id } : {}),
        ...(normalizedSubjectCode
          ? { subject_code: normalizedSubjectCode }
          : {}),
        ...(subject_name ? { subject_name } : {}),
        ...(curriculum_name ? { curriculum_name } : {}),
        ...(level ? { level } : {}),
        ...(q ? { q } : {}),
        ...(year_level !== undefined && year_level !== null
          ? { year_level }
          : {}),
        ...(include_strands ? { include_strands } : {}),
      };

      return apiRequest(`/teacher/catalog/standards${buildQuery(params)}`, {
        method: "GET",
        headers,
      });
    },
    [headers]
  );

  const fetchCatalogStrands = React.useCallback(
    async ({ standard_code } = {}) => {
      if (!headers?.Authorization) throw new Error("Not authenticated");
      if (!standard_code) return { items: [] };

      return apiRequest(
        `/teacher/catalog/strands${buildQuery({ standard_code })}`,
        {
          method: "GET",
          headers,
        }
      );
    },
    [headers]
  );

  const listUnitsForClass = React.useCallback(
    async (sectionId) => {
      if (!headers?.Authorization) throw new Error("Not authenticated");
      if (!sectionId) return { units: [] };

      return apiRequest(
        `/teacher/classes/${encodeURIComponent(sectionId)}/units`,
        {
          method: "GET",
          headers,
        }
      );
    },
    [headers]
  );

  const fetchUnitDetail = React.useCallback(
    async (unitId) => {
      if (!headers?.Authorization) throw new Error("Not authenticated");
      if (!unitId) throw new Error("Missing unitId");

      const data = await tryMany([
        () => ({
          path: `/teacher/units/${encodeURIComponent(unitId)}`,
          options: { method: "GET", headers },
        }),
        () => ({
          path: `/teacher/units/${encodeURIComponent(unitId)}/detail`,
          options: { method: "GET", headers },
        }),
        () => ({
          path: `/teacher/classes/units/${encodeURIComponent(unitId)}`,
          options: { method: "GET", headers },
        }),
      ]);

      if (data?.unit) return data;

      if (data?.item && !data?.unit) {
        return {
          unit: data.item,
          standards: data.standards || data.links || data.unit_standards || [],
        };
      }

      if (data && typeof data === "object") {
        return {
          unit: data.unit || data,
          standards: data.standards || data.links || data.unit_standards || [],
        };
      }

      return { unit: {}, standards: [] };
    },
    [headers]
  );

  const createUnitPlan = React.useCallback(
    async ({ sectionId, payload } = {}) => {
      if (!headers?.Authorization) throw new Error("Not authenticated");
      if (!sectionId) throw new Error("Missing sectionId");

      const body = JSON.stringify(payload || {});

      return tryMany([
        () => ({
          path: `/teacher/classes/${encodeURIComponent(sectionId)}/units`,
          options: { method: "POST", headers: jsonHeaders, body },
        }),
        () => ({
          path: `/teacher/units`,
          options: {
            method: "POST",
            headers: jsonHeaders,
            body: JSON.stringify({ section_id: sectionId, ...(payload || {}) }),
          },
        }),
      ]);
    },
    [headers, jsonHeaders]
  );

  const updateUnitPlan = React.useCallback(
    async ({ unitId, payload } = {}) => {
      if (!headers?.Authorization) throw new Error("Not authenticated");
      if (!unitId) throw new Error("Missing unitId");

      const body = JSON.stringify(payload || {});

      return tryMany([
        () => ({
          path: `/teacher/units/${encodeURIComponent(unitId)}`,
          options: { method: "PUT", headers: jsonHeaders, body },
        }),
        () => ({
          path: `/teacher/units/${encodeURIComponent(unitId)}`,
          options: { method: "PATCH", headers: jsonHeaders, body },
        }),
      ]);
    },
    [headers, jsonHeaders]
  );

  const deleteUnitPlan = React.useCallback(
    async (unitId) => {
      if (!headers?.Authorization) throw new Error("Not authenticated");
      if (!unitId) throw new Error("Missing unitId");

      return tryMany([
        () => ({
          path: `/teacher/units/${encodeURIComponent(unitId)}`,
          options: { method: "DELETE", headers },
        }),
      ]);
    },
    [headers]
  );

  return {
    fetchCatalogStandards,
    fetchCatalogStrands,

    listUnitsForClass,
    fetchUnitDetail,
    createUnitPlan,
    updateUnitPlan,
    deleteUnitPlan,
  };
}

export default useTeacherUnits;
