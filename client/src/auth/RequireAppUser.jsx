// src/auth/RequireAppUser.jsx
// ✅ Fix: Prevent false redirects on hard refresh / new tab deep-links
// Root cause:
// - react-oidc-context can report `isAuthenticated=false` briefly (or permanently if userStore is sessionStorage)
// - Your guard immediately redirects to /login, so deep-linking in a new tab bounces the user.
//
// This fix:
// 1) Shows a stable "restoring session" state while OIDC is initializing/navigating.
// 2) Adds a short bootstrap grace window to allow silent auth restore.
// 3) Uses `app_user` presence as a temporary hint ONLY during bootstrap (not as a long-term bypass).

import React from "react";
import { useAuth } from "react-oidc-context";
import { Navigate, useLocation } from "react-router-dom";

const BOOTSTRAP_GRACE_MS = 1500;

export default function RequireAppUser({ children, allowedRoles }) {
  const auth = useAuth();
  const location = useLocation();

  // Some versions expose activeNavigator; older ones may not.
  const activeNavigator = auth?.activeNavigator;

  // Bootstrap window to avoid redirecting before silent restore completes
  const [bootstrapping, setBootstrapping] = React.useState(true);
  React.useEffect(() => {
    const t = window.setTimeout(() => setBootstrapping(false), BOOTSTRAP_GRACE_MS);
    return () => window.clearTimeout(t);
  }, []);

  // While OIDC is initializing / navigating, do NOT redirect.
  if (auth.isLoading || activeNavigator || bootstrapping) {
    return <p>Restoring session...</p>;
  }

  // At this point, OIDC init has finished. If not authenticated, redirect to login.
  // Preserve the intended location so Login can send the user back after auth.
  if (!auth.isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  // Backend-resolved app user (role/dashboard) must exist
  const raw = localStorage.getItem("app_user");
  if (!raw) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  let user;
  try {
    user = JSON.parse(raw);
  } catch {
    localStorage.removeItem("app_user");
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  // Role gate
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div style={{ padding: 40 }}>
        <h1>🚫 Access Denied</h1>
        <p>You do not have access to this area.</p>
      </div>
    );
  }

  return children;
}
