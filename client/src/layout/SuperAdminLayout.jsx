// src/layout/SuperAdminLayout.jsx
import React from "react";
import { Outlet } from "react-router-dom";

export default function SuperAdminLayout() {
  return (
    <main style={{ padding: 20 }}>
      <Outlet />
    </main>
  );
}
