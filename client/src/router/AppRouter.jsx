//C:\Users\otunb\openacademy\client\src\router\AppRouter.jsx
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
import TeacherDashboard from "../pages/teacher/TeacherDashboard";
import GuardianDashboard from "../pages/guardian/GuardianDashboard";

// SUPERADMIN
import SuperAdminDashboard from "../pages/superadmin/SuperAdminDashboard";
import ManageSchools from "../pages/superadmin/ManageSchools";
import UserManagement from "../pages/superadmin/UserManagement";
import SectionManagement from "../pages/superadmin/SectionManagement";
import SectionStudents from "../pages/superadmin/SectionStudents";
import StudentProfile from "../pages/superadmin/StudentProfile";
import UserProfile from "../pages/superadmin/UserProfile";

// SCHOOLADMIN
import SchoolAdminDashboard from "../pages/schooladmin/SchoolAdminDashboard";
import SchoolAdminUserManagement from "../pages/schooladmin/UserManagement";
import SchoolAdminUserProfile from "../pages/schooladmin/UserProfile";
import SchoolAdminSectionManagement from "../pages/schooladmin/SectionManagement";
import SchoolAdminSectionStudents from "../pages/schooladmin/SectionStudents";
import SchoolAdminStudentProfile from "../pages/schooladmin/StudentProfile"; // 👈 NEW
import SchoolAdminCalendar from "../pages/schooladmin/SchoolAdminCalendar"; // 👈 NEW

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

        // Persist app-level user info (role, tenant, dashboard, etc.)
        localStorage.setItem("app_user", JSON.stringify(data));

        // Example values: "/superadmin/dashboard", "/schooladmin/dashboard", "/teacher/dashboard", etc.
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

        {/* SUPERADMIN AREA (multi-page, using layout + nested routes) */}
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
          {/* User profile route used by UserProfile.jsx (e.g. /superadmin/users/:userId/profile?tenantId=...) */}
          <Route path="users/:userId/profile" element={<UserProfile />} />
        </Route>

        {/* SCHOOLADMIN AREA */}
        {/* Optional: redirect /schooladmin -> /schooladmin/dashboard */}
        <Route
          path="/schooladmin"
          element={
            <RequireAppUser allowedRoles={["SCHOOLADMIN"]}>
              <Navigate to="/schooladmin/dashboard" replace />
            </RequireAppUser>
          }
        />

        <Route
          path="/schooladmin/dashboard"
          element={
            <RequireAppUser allowedRoles={["SCHOOLADMIN"]}>
              <SchoolAdminDashboard />
            </RequireAppUser>
          }
        />

        <Route
          path="/schooladmin/users"
          element={
            <RequireAppUser allowedRoles={["SCHOOLADMIN"]}>
              <SchoolAdminUserManagement />
            </RequireAppUser>
          }
        />

        <Route
          path="/schooladmin/users/:userId/profile"
          element={
            <RequireAppUser allowedRoles={["SCHOOLADMIN"]}>
              <SchoolAdminUserProfile />
            </RequireAppUser>
          }
        />

        {/* SCHOOLADMIN SECTIONS */}
        <Route
          path="/schooladmin/sections"
          element={
            <RequireAppUser allowedRoles={["SCHOOLADMIN"]}>
              <SchoolAdminSectionManagement />
            </RequireAppUser>
          }
        />

        <Route
          path="/schooladmin/sections/:sectionId/students"
          element={
            <RequireAppUser allowedRoles={["SCHOOLADMIN"]}>
              <SchoolAdminSectionStudents />
            </RequireAppUser>
          }
        />

        {/* 👇 NEW SCHOOLADMIN STUDENT PROFILE ROUTE */}
        <Route
          path="/schooladmin/students/:studentId/profile"
          element={
            <RequireAppUser allowedRoles={["SCHOOLADMIN"]}>
              <SchoolAdminStudentProfile />
            </RequireAppUser>
          }
        />

        {/* 👇 NEW SCHOOLADMIN CALENDAR ROUTE */}
        <Route
          path="/schooladmin/calendar"
          element={
            <RequireAppUser allowedRoles={["SCHOOLADMIN"]}>
              <SchoolAdminCalendar />
            </RequireAppUser>
          }
        />

        {/* TEACHER AREA WITH SEPARATE ROUTES PER VIEW */}
        <Route
          path="/teacher/dashboard"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherDashboard />
            </RequireAppUser>
          }
        />

        <Route
          path="/teacher/classes"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherDashboard initialView="classes" />
            </RequireAppUser>
          }
        />

        <Route
          path="/teacher/timetable"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherDashboard initialView="timetable" />
            </RequireAppUser>
          }
        />

        <Route
          path="/teacher/attendance"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherDashboard initialView="attendance" />
            </RequireAppUser>
          }
        />

        <Route
          path="/teacher/units"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherDashboard initialView="units" />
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
