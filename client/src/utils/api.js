// client/src/utils/api.js
// Canonical API base URL helper.
// - Uses CRA build-time env: REACT_APP_API_URL
// - Never falls back to localhost
// - If REACT_APP_API_URL is missing, API_BASE becomes "" (relative requests)

export const API_BASE = (process.env.REACT_APP_API_URL || "").replace(/\/$/, "");
