// C:\Users\otunb\openacademy\client\src\pages\teacher\useTeacherTasksApi.js
const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:3001";

async function readJsonSafe(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function normalizeError(data, fallback) {
  return (
    data?.error ||
    (typeof data?.raw === "string" ? data.raw : null) ||
    fallback ||
    "Request failed"
  );
}

export async function apiGet(path, authHeaders) {
  const res = await fetch(`${API_BASE}${path}`, { headers: authHeaders || {} });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(normalizeError(data, `GET ${path} failed`));
  return data;
}

export async function apiPost(path, authHeaders, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      ...(authHeaders || {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body ?? {}),
  });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(normalizeError(data, `POST ${path} failed`));
  return data;
}

export async function apiPut(path, authHeaders, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "PUT",
    headers: {
      ...(authHeaders || {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body ?? {}),
  });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(normalizeError(data, `PUT ${path} failed`));
  return data;
}

export async function apiDelete(path, authHeaders) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "DELETE",
    headers: authHeaders || {},
  });
  const data = await readJsonSafe(res);
  if (!res.ok) throw new Error(normalizeError(data, `DELETE ${path} failed`));
  return data;
}
