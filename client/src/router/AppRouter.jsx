// client/src/router/AppRouter.jsx
import React from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
} from "react-router-dom";
import { useAuth } from "react-oidc-context";

// Pages
import Login from "../pages/Login";
import TeacherDashboard from "../pages/TeacherDashboard";
import GuardianDashboard from "../pages/guardian/GuardianDashboard";

// SUPERADMIN
import SuperAdminDashboard from "../pages/superadmin/SuperAdminDashboard";
import ManageSchools from "../pages/superadmin/ManageSchools";
import UserManagement from "../pages/superadmin/UserManagement";
import SectionManagement from "../pages/superadmin/SectionManagement";
import SectionStudents from "../pages/superadmin/SectionStudents";
import StudentProfile from "../pages/superadmin/StudentProfile";
import UserProfile from "../pages/superadmin/UserProfile"; // ✅ NEW

// Guards
import RequireSuperAdmin from "../auth/RequireSuperAdmin";
import RequireAppUser from "../auth/RequireAppUser";

// Layout
import SuperAdminLayout from "../layout/SuperAdminLayout";

/* ---------------- CALLBACK PAGE ---------------- */
function CallbackPage() {
  const auth = useAuth();
  const navigate = useNavigate();

  React.useEffect(() => {
    async function finishLogin() {
      if (auth.isLoading || !auth.isAuthenticated) return;

      try {
        const token = auth.user.id_token;

        const res = await fetch("http://localhost:3001/auth/resolve-user", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        });

        const data = await res.json();

        if (!res.ok) {
          console.error("resolve-user error:", data);
          return;
        }

        // Persist app-level user info (role, dashboards, etc.)
        localStorage.setItem("app_user", JSON.stringify(data));

        // Example: "/superadmin/dashboard" or "/teacher/dashboard"
        navigate(data.dashboard, { replace: true });
      } catch (err) {
        console.error("Callback error:", err);
      }
    }

    finishLogin();
  }, [auth.isLoading, auth.isAuthenticated, auth.user, navigate]);

  if (auth.isLoading) return <div>Processing login...</div>;
  if (auth.error) return <div>Error: {auth.error.message}</div>;

  return <div>Finishing login...</div>;
}

/* ---------------- ROUTER ---------------- */
export default function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public */}
        <Route path="/login" element={<Login />} />
        <Route path="/callback" element={<CallbackPage />} />

        {/* SUPERADMIN AREA */}
        <Route
          path="/superadmin/*"
          element={
            <RequireSuperAdmin>
              <SuperAdminLayout />
            </RequireSuperAdmin>
          }
        >
          {/* /superadmin -> dashboard */}
          <Route index element={<SuperAdminDashboard />} />
          <Route path="dashboard" element={<SuperAdminDashboard />} />
          <Route path="schools" element={<ManageSchools />} />
          <Route path="users" element={<UserManagement />} />
          <Route path="sections" element={<SectionManagement />} />
          <Route
            path="sections/:sectionId/students"
            element={<SectionStudents />}
          />
          <Route
            path="students/:studentId/profile"
            element={<StudentProfile />}
          />
          {/* ✅ User profile route used by UserProfile.jsx (e.g. /superadmin/users/:userId/profile?tenantId=...) */}
          <Route
            path="users/:userId/profile"
            element={<UserProfile />}
          />
        </Route>

        {/* TEACHER */}
        <Route
          path="/teacher/dashboard"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherDashboard />
            </RequireAppUser>
          }
        />

        {/* GUARDIAN */}
        <Route
          path="/guardian/dashboard"
          element={
            <RequireAppUser allowedRoles={["GUARDIAN"]}>
              <GuardianDashboard />
            </RequireAppUser>
          }
        />

        {/* fallback */}
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
