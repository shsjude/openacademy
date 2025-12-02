// src/auth/RequireSuperAdmin.jsx
import React from "react";
import { useAuth } from "react-oidc-context";
import { Navigate } from "react-router-dom";

export default function RequireSuperAdmin({ children }) {
  const auth = useAuth();

  // Still loading Cognito session
  if (auth.isLoading) return <p>Loading...</p>;

  // Not logged in at all → go to login
  if (!auth.isAuthenticated) {
    console.log("[RequireSuperAdmin] Not authenticated (OIDC). Redirecting to /login.");
    return <Navigate to="/login" replace />;
  }

  // Get backend-resolved role from localStorage
  const stored = localStorage.getItem("app_user");
  if (!stored) {
    console.log("[RequireSuperAdmin] app_user missing in localStorage. Redirecting to /login.");
    return <Navigate to="/login" replace />;
  }

  let user = null;
  try {
    user = JSON.parse(stored);
  } catch (e) {
    console.log("[RequireSuperAdmin] Failed to parse app_user JSON. Redirecting to /login.");
    return <Navigate to="/login" replace />;
  }

  // Final role check
  if (user.role !== "SUPERADMIN") {
    console.log(
      "[RequireSuperAdmin] User role is",
      user.role,
      "but SUPERADMIN required."
    );
    return (
      <div style={{ padding: 40 }}>
        <h1>🚫 Access Denied</h1>
        <p>You are not a Super Admin.</p>
      </div>
    );
  }

  // ✅ All good → render children (layout + nested routes)
  return children;
}
