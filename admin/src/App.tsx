import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { BrandLoading } from '@/components/brand';
import { GlobalLoadingOverlay } from '@/components/global-loading-overlay';
import { AuthProvider } from '@/lib/auth';
import { ThemeProvider } from '@/lib/theme';
import { queryClient } from '@/lib/query-client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SocketProvider } from '@/components/socket-provider';
// Side-effect: bind localStorage program scope to api() before any display/projector route fetches.
import { ProgramScopeProvider } from '@/lib/program-scope';

const AdminLoginPage = lazy(() =>
  import('@/pages/admin-login').then((m) => ({ default: m.AdminLoginPage })),
);
const RequireAdmin = lazy(() =>
  import('@/components/require-admin').then((m) => ({ default: m.RequireAdmin })),
);
const AdminLayout = lazy(() =>
  import('@/pages/admin/layout').then((m) => ({ default: m.AdminLayout })),
);
const AdminDashboardPage = lazy(() =>
  import('@/pages/admin/dashboard').then((m) => ({ default: m.AdminDashboardPage })),
);
const ActivitiesPage = lazy(() =>
  import('@/pages/admin/activities').then((m) => ({ default: m.ActivitiesPage })),
);
const ActivityDetailPage = lazy(() =>
  import('@/pages/admin/activity-detail').then((m) => ({ default: m.ActivityDetailPage })),
);
const LeaderboardsPage = lazy(() =>
  import('@/pages/admin/leaderboards').then((m) => ({ default: m.LeaderboardsPage })),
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
  import('@/pages/admin/attendance-qr-display').then((m) => ({
    default: m.AttendanceQrDisplayPage,
  })),
);
const LeaderboardDisplayPage = lazy(() =>
  import('@/pages/admin/leaderboard-display').then((m) => ({ default: m.LeaderboardDisplayPage })),
);
const QuizzesPage = lazy(() =>
  import('@/pages/admin/quizzes').then((m) => ({ default: m.QuizzesPage })),
);
const QuizDetailPage = lazy(() =>
  import('@/pages/admin/quiz-detail').then((m) => ({ default: m.QuizDetailPage })),
);
const AssessmentsPage = lazy(() =>
  import('@/pages/admin/assessments').then((m) => ({ default: m.AssessmentsPage })),
);
const AssessmentDetailPage = lazy(() =>
  import('@/pages/admin/assessment-detail').then((m) => ({ default: m.AssessmentDetailPage })),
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
const ReportsGroupMatrixPage = lazy(() =>
  import('@/pages/admin/reports-group-matrix').then((m) => ({ default: m.ReportsGroupMatrixPage })),
);
const ReportsGroupDetailPage = lazy(() =>
  import('@/pages/admin/reports-group-detail').then((m) => ({ default: m.ReportsGroupDetailPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/admin/settings').then((m) => ({ default: m.SettingsPage })),
);
const AdminsPage = lazy(() =>
  import('@/pages/admin/admins').then((m) => ({ default: m.AdminsPage })),
);
const MentorsPage = lazy(() =>
  import('@/pages/admin/mentors').then((m) => ({ default: m.MentorsPage })),
);
const ChairmenPage = lazy(() =>
  import('@/pages/admin/chairmen').then((m) => ({ default: m.ChairmenPage })),
);
const ProfilePage = lazy(() =>
  import('@/pages/admin/profile').then((m) => ({ default: m.ProfilePage })),
);
const ChangePasswordPage = lazy(() =>
  import('@/pages/admin-change-password').then((m) => ({ default: m.AdminChangePasswordPage })),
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
            <SocketProvider>
              <BrowserRouter>
                <Suspense fallback={<Fallback />}>
                  <Routes>
                    <Route path="/admin/login" element={<AdminLoginPage />} />
                    <Route
                      path="/admin/change-password"
                      element={
                        <RequireAdmin allowPasswordChange>
                          <ChangePasswordPage />
                        </RequireAdmin>
                      }
                    />
                    <Route
                      path="/admin/attendance/:id/display"
                      element={
                        <RequireAdmin adminOnly>
                          <ProgramScopeProvider>
                            <AttendanceQrDisplayPage />
                          </ProgramScopeProvider>
                        </RequireAdmin>
                      }
                    />
                    <Route
                      path="/admin/leaderboards/display"
                      element={
                        <RequireAdmin adminOnly>
                          <ProgramScopeProvider>
                            <LeaderboardDisplayPage />
                          </ProgramScopeProvider>
                        </RequireAdmin>
                      }
                    />
                    <Route
                      path="/admin"
                      element={
                        <RequireAdmin>
                          <AdminLayout />
                        </RequireAdmin>
                      }
                    >
                      <Route index element={<AdminDashboardPage />} />
                      <Route path="students" element={<StudentsPage />} />
                      <Route path="students/:id" element={<StudentDetailPage />} />
                      <Route path="groups" element={<GroupsPage />} />
                      <Route path="specializations" element={<SpecializationsPage />} />
                      <Route
                        path="colleges"
                        element={
                          <RequireAdmin superAdminOnly>
                            <CollegesPage />
                          </RequireAdmin>
                        }
                      />
                      <Route path="attendance" element={<AttendancePage />} />
                      <Route path="attendance/:id" element={<AttendanceQrPage />} />
                      <Route path="quizzes" element={<QuizzesPage />} />
                      <Route path="quizzes/:id" element={<QuizDetailPage />} />
                      <Route path="reflections" element={<ReflectionsPage />} />
                      <Route path="reflections/:id" element={<ReflectionDetailPage />} />
                      <Route path="assessments" element={<AssessmentsPage />} />
                      <Route path="assessments/:id" element={<AssessmentDetailPage />} />
                      <Route path="activities" element={<ActivitiesPage />} />
                      <Route path="activities/:id" element={<ActivityDetailPage />} />
                      <Route path="chairman" element={<ChairmanPage />} />
                      <Route path="leaderboards" element={<LeaderboardsPage />} />
                      <Route
                        path="reports/group-matrix/:groupId"
                        element={<ReportsGroupDetailPage />}
                      />
                      <Route path="reports/group-matrix" element={<ReportsGroupMatrixPage />} />
                      <Route path="reports" element={<ReportsPage />} />
                      <Route path="settings" element={<SettingsPage />} />
                      <Route
                        path="admins"
                        element={
                          <RequireAdmin superAdminOnly>
                            <AdminsPage />
                          </RequireAdmin>
                        }
                      />
                      <Route path="mentors" element={<MentorsPage />} />
                      <Route
                        path="chairmen"
                        element={
                          <RequireAdmin superAdminOnly>
                            <ChairmenPage />
                          </RequireAdmin>
                        }
                      />
                      <Route path="profile" element={<ProfilePage />} />
                      <Route path="reattempt" element={<ReattemptPage />} />
                      {DevToolsPage ? <Route path="dev-tools" element={<DevToolsPage />} /> : null}
                    </Route>
                    <Route path="/" element={<Navigate to="/admin" replace />} />
                    <Route path="*" element={<Navigate to="/admin" replace />} />
                  </Routes>
                </Suspense>
              </BrowserRouter>
              <GlobalLoadingOverlay />
              <Toaster position="top-right" style={{ zIndex: 200 }} />
            </SocketProvider>
          </AuthProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
