import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { BrandLoading } from '@/components/brand';
import { AuthProvider } from '@/lib/auth';
import { ThemeProvider } from '@/lib/theme';
import { queryClient } from '@/lib/query-client';
import { TooltipProvider } from '@/components/ui/tooltip';

const AdminLoginPage = lazy(() =>
  import('@/pages/admin-login').then((m) => ({ default: m.AdminLoginPage })),
);
const RequireAdmin = lazy(() =>
  import('@/components/require-admin').then((m) => ({ default: m.RequireAdmin })),
);
const AdminLayout = lazy(() =>
  import('@/pages/admin/layout').then((m) => ({ default: m.AdminLayout })),
);
const RoleHomePage = lazy(() =>
  import('@/pages/admin/role-pages').then((m) => ({ default: m.RoleHomePage })),
);
const RoleActivitiesPage = lazy(() =>
  import('@/pages/admin/role-pages').then((m) => ({ default: m.RoleActivitiesPage })),
);
const RoleActivityDetailPage = lazy(() =>
  import('@/pages/admin/role-pages').then((m) => ({ default: m.RoleActivityDetailPage })),
);
const RoleLeaderboardsPage = lazy(() =>
  import('@/pages/admin/role-pages').then((m) => ({ default: m.RoleLeaderboardsPage })),
);
const MentorDailyPage = lazy(() =>
  import('@/pages/admin/mentor-daily').then((m) => ({ default: m.MentorDailyPage })),
);
const DailyDashboardFieldsPage = lazy(() =>
  import('@/pages/admin/daily-dashboard-fields').then((m) => ({ default: m.DailyDashboardFieldsPage })),
);
const DailyDashboardSubmissionsPage = lazy(() =>
  import('@/pages/admin/daily-dashboard-submissions').then((m) => ({ default: m.DailyDashboardSubmissionsPage })),
);
const StudentsPage = lazy(() =>
  import('@/pages/admin/students').then((m) => ({ default: m.StudentsPage })),
);
const GroupsPage = lazy(() =>
  import('@/pages/admin/groups').then((m) => ({ default: m.GroupsPage })),
);
const SpecializationsPage = lazy(() =>
  import('@/pages/admin/specializations').then((m) => ({ default: m.SpecializationsPage })),
);
const CollegesPage = lazy(() =>
  import('@/pages/admin/colleges').then((m) => ({ default: m.CollegesPage })),
);
const AttendancePage = lazy(() =>
  import('@/pages/admin/attendance').then((m) => ({ default: m.AttendancePage })),
);
const AttendanceQrPage = lazy(() =>
  import('@/pages/admin/attendance-qr').then((m) => ({ default: m.AttendanceQrPage })),
);
const AttendanceQrDisplayPage = lazy(() =>
  import('@/pages/admin/attendance-qr-display').then((m) => ({ default: m.AttendanceQrDisplayPage })),
);
const QuizzesPage = lazy(() =>
  import('@/pages/admin/quizzes').then((m) => ({ default: m.QuizzesPage })),
);
const QuizDetailPage = lazy(() =>
  import('@/pages/admin/quiz-detail').then((m) => ({ default: m.QuizDetailPage })),
);
const ReflectionsPage = lazy(() =>
  import('@/pages/admin/reflections').then((m) => ({ default: m.ReflectionsPage })),
);
const ReflectionDetailPage = lazy(() =>
  import('@/pages/admin/reflection-detail').then((m) => ({ default: m.ReflectionDetailPage })),
);
const ChairmanPage = lazy(() =>
  import('@/pages/admin/chairman').then((m) => ({ default: m.ChairmanPage })),
);
const ReportsPage = lazy(() =>
  import('@/pages/admin/reports').then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/admin/settings').then((m) => ({ default: m.SettingsPage })),
);
const AdminsPage = lazy(() =>
  import('@/pages/admin/admins').then((m) => ({ default: m.AdminsPage })),
);
const ProfilePage = lazy(() =>
  import('@/pages/admin/profile').then((m) => ({ default: m.ProfilePage })),
);
const ReattemptPage = lazy(() =>
  import('@/pages/admin/reattempt').then((m) => ({ default: m.ReattemptPage })),
);
const StudentDetailPage = lazy(() =>
  import('@/pages/admin/student-detail').then((m) => ({ default: m.StudentDetailPage })),
);
const DevToolsPage = import.meta.env.DEV
  ? lazy(() => import('@/pages/admin/dev-tools').then((m) => ({ default: m.DevToolsPage })))
  : null;

function Fallback() {
  return <BrandLoading />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
      <TooltipProvider>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<Fallback />}>
            <Routes>
              <Route path="/admin/login" element={<AdminLoginPage />} />
              <Route
                path="/admin/attendance/:id/display"
                element={
                  <RequireAdmin>
                    <AttendanceQrDisplayPage />
                  </RequireAdmin>
                }
              />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<RoleHomePage />} />
                <Route path="students" element={<StudentsPage />} />
                <Route path="students/:id" element={<StudentDetailPage />} />
                <Route path="groups" element={<RequireAdmin><GroupsPage /></RequireAdmin>} />
                <Route path="specializations" element={<RequireAdmin><SpecializationsPage /></RequireAdmin>} />
                <Route path="colleges" element={<RequireAdmin><CollegesPage /></RequireAdmin>} />
                <Route path="attendance" element={<RequireAdmin><AttendancePage /></RequireAdmin>} />
                <Route path="attendance/:id" element={<RequireAdmin><AttendanceQrPage /></RequireAdmin>} />
                <Route path="quizzes" element={<RequireAdmin><QuizzesPage /></RequireAdmin>} />
                <Route path="quizzes/:id" element={<RequireAdmin><QuizDetailPage /></RequireAdmin>} />
                <Route path="reflections" element={<RequireAdmin><ReflectionsPage /></RequireAdmin>} />
                <Route path="reflections/:id" element={<RequireAdmin><ReflectionDetailPage /></RequireAdmin>} />
                <Route path="activities" element={<RoleActivitiesPage />} />
                <Route path="activities/:id" element={<RoleActivityDetailPage />} />
                <Route path="daily-dashboard" element={<MentorDailyPage />} />
                <Route path="daily-dashboard/fields" element={<RequireAdmin><DailyDashboardFieldsPage /></RequireAdmin>} />
                <Route path="daily-dashboard/submissions" element={<RequireAdmin><DailyDashboardSubmissionsPage /></RequireAdmin>} />
                <Route path="chairman" element={<RequireAdmin><ChairmanPage /></RequireAdmin>} />
                <Route path="leaderboards" element={<RoleLeaderboardsPage />} />
                <Route path="reports" element={<RequireAdmin><ReportsPage /></RequireAdmin>} />
                <Route path="settings" element={<RequireAdmin><SettingsPage /></RequireAdmin>} />
                <Route path="admins" element={<RequireAdmin><AdminsPage /></RequireAdmin>} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="reattempt" element={<RequireAdmin><ReattemptPage /></RequireAdmin>} />
                {DevToolsPage ? <Route path="dev-tools" element={<RequireAdmin><DevToolsPage /></RequireAdmin>} /> : null}
              </Route>
              <Route path="/" element={<Navigate to="/admin" replace />} />
              <Route path="*" element={<Navigate to="/admin" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
        <Toaster position="top-right" style={{ zIndex: 200 }} />
      </AuthProvider>
      </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
