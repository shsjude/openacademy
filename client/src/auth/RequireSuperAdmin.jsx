// src/auth/RequireSuperAdmin.jsx
// ✅ Fix: Prevent false redirects on hard refresh / new tab deep-links (same root cause as RequireAppUser)

import React from "react";
import { useAuth } from "react-oidc-context";
import { Navigate, useLocation } from "react-router-dom";

const BOOTSTRAP_GRACE_MS = 1500;

export default function RequireSuperAdmin({ children }) {
  const auth = useAuth();
  const location = useLocation();

  const activeNavigator = auth?.activeNavigator;

  const [bootstrapping, setBootstrapping] = React.useState(true);
  React.useEffect(() => {
    const t = window.setTimeout(() => setBootstrapping(false), BOOTSTRAP_GRACE_MS);
    return () => window.clearTimeout(t);
  }, []);

  // Still restoring Cognito/OIDC session → don't redirect yet
  if (auth.isLoading || activeNavigator || bootstrapping) {
    return <p>Restoring session...</p>;
  }

  // Not logged in at all → go to login (preserve return path)
  if (!auth.isAuthenticated) {
    console.log("[RequireSuperAdmin] Not authenticated (OIDC). Redirecting to /login.");
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  // Get backend-resolved role from localStorage
  const stored = localStorage.getItem("app_user");
  if (!stored) {
    console.log("[RequireSuperAdmin] app_user missing in localStorage. Redirecting to /login.");
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  let user = null;
  try {
    user = JSON.parse(stored);
  } catch (e) {
    console.log("[RequireSuperAdmin] Failed to parse app_user JSON. Redirecting to /login.");
    localStorage.removeItem("app_user");
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (user.demo_mode) return <Navigate to="/demo" replace />;

  // Final role check
  if (user.role !== "SUPERADMIN") {
    console.log("[RequireSuperAdmin] User role is", user.role, "but SUPERADMIN required.");
    return (
      <div style={{ padding: 40 }}>
        <h1>🚫 Access Denied</h1>
        <p>You are not a Super Admin.</p>
      </div>
    );
  }

  return children;
}
