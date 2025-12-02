// src/auth/RequireAppUser.jsx

import React from "react";
import { useAuth } from "react-oidc-context";
import { Navigate } from "react-router-dom";

export default function RequireAppUser({ children, allowedRoles }) {
  const auth = useAuth();

  if (auth.isLoading) return <p>Loading...</p>;
  if (!auth.isAuthenticated) return <Navigate to="/login" replace />;

  const raw = localStorage.getItem("app_user");
  if (!raw) return <Navigate to="/login" replace />;

  const user = JSON.parse(raw);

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
