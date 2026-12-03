// AppRouter.jsx (FULL FIX INTEGRATION)
// ✅ Fix schooladmin task route mismatch:
// - SchoolAdmin task pages MUST be nested under /schooladmin/*
// - Keep all existing routes intact
// ✅ Uses env: REACT_APP_API_URL (no hardcoded API base)

import React from "react";
import DemoSelector, { DemoHeader } from "../pages/DemoSelector";
import PublicInfo from "../pages/PublicInfo";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
} from "react-router-dom";
import { useAuth } from "react-oidc-context";

// ✅ LANDING PAGE
import LandingPage from "../pages/LandingPage";

// Pages
import Login from "../pages/Login";
import TeacherDashboard from "../pages/teacher/TeacherDashboard";
import GuardianDashboard from "../pages/guardian/GuardianDashboard";
import GuardianTaskReadPage from "../pages/guardian/GuardianTaskReadPage.jsx";
import GuardianStudentProfile from "../pages/guardian/GuardianStudentProfile";

// STUDENT
import StudentDashboard from "../pages/student/StudentDashboard";
import StudentTaskReadPage from "../pages/student/StudentTaskReadPage.jsx";
import StudentReportsPage from "../pages/student/StudentReportsPage.jsx";
import StudentMessagesView from "../pages/student/StudentMessagesView.jsx";

// TEACHER
import TeacherUnitPlanPage from "../pages/teacher/TeacherUnitPlanPage";
import TeacherStudentProfile from "../pages/teacher/TeacherStudentProfile";
import TeacherStudentSearchPage from "../pages/teacher/TeacherStudentSearchPage";
import TeacherTaskCreatePage from "../pages/teacher/TeacherTaskCreatePage.jsx";
import TeacherTaskReadPage from "../pages/teacher/TeacherTaskReadPage.jsx";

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
import SchoolAdminStudentProfile from "../pages/schooladmin/StudentProfile";
// import SchoolAdminCalendar from "../pages/schooladmin/SchoolAdminCalendar";
import SchoolAdminUnitPlanPage from "../pages/schooladmin/SchoolAdminUnitPlanPage";
import SchoolAdminSectionOverview from "../pages/schooladmin/SectionOverview";
import SchoolAdminTaskCreatePage from "../pages/schooladmin/SchoolAdminTaskCreatePage.jsx";
import SchoolAdminReportsPage from "../pages/schooladmin/SchoolAdminReportsPage";
import SchoolAdminGradebookTermView from "../pages/schooladmin/SchoolAdminGradebookTermView.jsx";

// Guards
import RequireSuperAdmin from "../auth/RequireSuperAdmin";
import RequireAppUser from "../auth/RequireAppUser";

// Layout
import SuperAdminLayout from "../layout/SuperAdminLayout";

import { API_BASE } from "../utils/api";

/* ---------------- CALLBACK PAGE ---------------- */
function CallbackPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const didRunRef = React.useRef(false);

  // ✅ Extract token as a stable dependency to satisfy eslint exhaustive-deps
  const idToken = auth.user?.id_token;

  React.useEffect(() => {
    async function finishLogin() {
      // wait until auth resolved
      if (auth.isLoading) return;

      // not authenticated -> let user go to login (avoid loops)
      if (!auth.isAuthenticated) return;

      // token not ready yet
      if (!idToken) return;

      // avoid double-run (React 18 StrictMode dev)
      if (didRunRef.current) return;
      didRunRef.current = true;

      try {
        console.log("[CallbackPage] auth.isAuthenticated =", auth.isAuthenticated);
        console.log("[CallbackPage] token present =", !!idToken);
        console.log("[CallbackPage] API_BASE =", API_BASE);

        const res = await fetch(`${API_BASE}/auth/resolve-user`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${idToken}`,
            "Content-Type": "application/json",
          },
        });

        const data = await res.json();

        if (!res.ok) {
          console.error("[CallbackPage] resolve-user error:", data);
          didRunRef.current = false; // allow retry
          return;
        }

        localStorage.setItem("app_user", JSON.stringify(data));
        if(data.demo_mode)localStorage.setItem("demo_active","1");

        const dashboard = data?.dashboard || "/login";
        console.log("[CallbackPage] dashboard =", dashboard);

        navigate(dashboard, { replace: true });
      } catch (err) {
        console.error("[CallbackPage] error:", err);
        didRunRef.current = false; // allow retry
      }
    }

    finishLogin();
  }, [auth.isLoading, auth.isAuthenticated, idToken, navigate]);

  if (auth.isLoading) return <div>Processing login...</div>;
  if (auth.error) return <div>Error: {auth.error.message}</div>;

  // If you hit /callback without being authenticated, send to login
  if (!auth.isAuthenticated) return <Navigate to="/login" replace />;

  return <div>Finishing login...</div>;
}

/* ---------------- ROUTER ---------------- */
export default function AppRouter() {
  return (
    <BrowserRouter>
      <DemoHeader />
      <Routes>
        {/* Public */}
        <Route path="/demo" element={<DemoSelector />} />
        <Route path="/documentation" element={<PublicInfo page="documentation" />} />
        <Route path="/self-hosting" element={<PublicInfo page="hosting" />} />
        <Route path="/privacy" element={<PublicInfo page="privacy" />} />
        <Route path="/terms" element={<PublicInfo page="terms" />} />
        <Route path="/license" element={<PublicInfo page="license" />} />
        <Route path="/support" element={<PublicInfo page="support" />} />
        <Route path="/" element={<LandingPage />} />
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
          <Route path="users/:userId/profile" element={<UserProfile />} />
        </Route>

        {/* SCHOOLADMIN AREA (nested under /schooladmin/*) */}
        <Route
          path="/schooladmin/*"
          element={
            <RequireAppUser allowedRoles={["SCHOOLADMIN"]}>
              <SchoolAdminRoutes />
            </RequireAppUser>
          }
        />

        {/* TEACHER AREA */}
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
          path="/teacher/tasks/:taskId"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherTaskReadPage />
            </RequireAppUser>
          }
        />

        <Route
          path="/teacher/tasks/new"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherTaskCreatePage />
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

        {/* Teacher Unit Planning */}
        <Route
          path="/teacher/units/:sectionId/new"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherUnitPlanPage mode="create" />
            </RequireAppUser>
          }
        />
        <Route
          path="/teacher/units/:sectionId/:unitId"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherUnitPlanPage mode="edit" />
            </RequireAppUser>
          }
        />

        {/* Teacher Student Profile */}
        <Route
          path="/teacher/students/:studentId"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherStudentProfile />
            </RequireAppUser>
          }
        />

        <Route
          path="/teacher/students/search"
          element={
            <RequireAppUser allowedRoles={["TEACHER"]}>
              <TeacherStudentSearchPage />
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

        <Route
          path="/guardian/students/:studentId/profile"
          element={
            <RequireAppUser allowedRoles={["GUARDIAN"]}>
              <GuardianStudentProfile />
            </RequireAppUser>
          }
        />

        <Route
          path="/guardian/tasks/:taskId"
          element={
            <RequireAppUser allowedRoles={["GUARDIAN"]}>
              <GuardianTaskReadPage />
            </RequireAppUser>
          }
        />

        {/* STUDENT */}
        <Route
          path="/student/dashboard"
          element={
            <RequireAppUser allowedRoles={["STUDENT"]}>
              <StudentDashboard />
            </RequireAppUser>
          }
        />

        <Route
          path="/student/messages"
          element={
            <RequireAppUser allowedRoles={["STUDENT"]}>
              <StudentMessagesView />
            </RequireAppUser>
          }
        />

        <Route
          path="/student/tasks/:taskId"
          element={
            <RequireAppUser allowedRoles={["STUDENT"]}>
              <StudentTaskReadPage />
            </RequireAppUser>
          }
        />

        <Route
          path="/student/reports"
          element={
            <RequireAppUser allowedRoles={["STUDENT"]}>
              <StudentReportsPage />
            </RequireAppUser>
          }
        />

        {/* fallback */}
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

/**
 * SCHOOLADMIN nested routes
 * IMPORTANT: Unit Editor route is /schooladmin/units/:unitId
 * Task pages are nested under /schooladmin/tasks/*
 */
function SchoolAdminRoutes() {
  return (
    <Routes>
      {/* Default -> dashboard */}
      <Route index element={<Navigate to="dashboard" replace />} />
      <Route path="dashboard" element={<SchoolAdminDashboard />} />

      <Route path="users" element={<SchoolAdminUserManagement />} />
      <Route
        path="users/:userId/profile"
        element={<SchoolAdminUserProfile />}
      />

      <Route path="sections" element={<SchoolAdminSectionManagement />} />
      <Route
        path="sections/:sectionId/students"
        element={<SchoolAdminSectionStudents />}
      />
      <Route
        path="sections/:sectionId/overview"
        element={<SchoolAdminSectionOverview />}
      />

      {/* Gradebook */}
      <Route
        path="sections/:sectionId/gradebook"
        element={<SchoolAdminGradebookTermView />}
      />

      <Route path="reports" element={<SchoolAdminReportsPage />} />

      {/* Unit editor */}
      <Route path="units/:unitId" element={<SchoolAdminUnitPlanPage />} />

      {/* ✅ TASK ROUTES (nested correctly under /schooladmin/*) */}
      <Route path="tasks/new" element={<SchoolAdminTaskCreatePage />} />
      <Route path="tasks/:taskId" element={<SchoolAdminTaskCreatePage />} />

      {/* Optional alias if any code still uses /schooladmin/tasks/create */}
      <Route path="tasks/create" element={<SchoolAdminTaskCreatePage />} />

      <Route
        path="students/:studentId/profile"
        element={<SchoolAdminStudentProfile />}
      />
      {
        // <Route path="calendar" element={<SchoolAdminCalendar />} />
      }

      {/* Unknown schooladmin path -> dashboard */}
      <Route path="*" element={<Navigate to="dashboard" replace />} />
    </Routes>
  );
}
