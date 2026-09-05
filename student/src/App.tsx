import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/lib/auth';
import { ThemeProvider } from '@/lib/theme';
import { queryClient } from '@/lib/query-client';
import {
  GuestOnly,
  RequireAuth,
  RequireLeaderboard,
  RequireMentor,
  RequireOnboarding,
  RequireOnboardingStep,
  RequireStudent,
} from '@/components/guards';
import { BrandLoading } from '@/components/brand';
import { GlobalLoadingOverlay } from '@/components/global-loading-overlay';
import { StudentShell } from '@/components/student-shell';
import { MentorShell } from '@/components/mentor-shell';
import { WebViewGate } from '@/components/webview-roadblock';
import { SocketProvider } from '@/components/socket-provider';

const LoginPage = lazy(() => import('@/pages/login').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() =>
  import('@/pages/register').then((m) => ({ default: m.RegisterPage })),
);
const ProfileSetupPage = lazy(() =>
  import('@/pages/profile-setup').then((m) => ({ default: m.ProfileSetupPage })),
);
const ChairmanPage = lazy(() =>
  import('@/pages/chairman').then((m) => ({ default: m.ChairmanPage })),
);
const GroupSelectPage = lazy(() =>
  import('@/pages/group-select').then((m) => ({ default: m.GroupSelectPage })),
);
const HomePage = lazy(() => import('@/pages/home').then((m) => ({ default: m.HomePage })));
const AttendancePage = lazy(() =>
  import('@/pages/attendance').then((m) => ({ default: m.AttendancePage })),
);
const AttendanceHistoryPage = lazy(() =>
  import('@/pages/attendance-history').then((m) => ({ default: m.AttendanceHistoryPage })),
);
const ScoreHistoryPage = lazy(() =>
  import('@/pages/score-history').then((m) => ({ default: m.ScoreHistoryPage })),
);
const QuizListPage = lazy(() =>
  import('@/pages/quiz-list').then((m) => ({ default: m.QuizListPage })),
);
const QuizTakePage = lazy(() =>
  import('@/pages/quiz-take').then((m) => ({ default: m.QuizTakePage })),
);
const LeaderboardPage = lazy(() =>
  import('@/pages/leaderboard').then((m) => ({ default: m.LeaderboardPage })),
);
const AssessmentListPage = lazy(() =>
  import('@/pages/assessment-list').then((m) => ({ default: m.AssessmentListPage })),
);
const AssessmentTakePage = lazy(() =>
  import('@/pages/assessment-take').then((m) => ({ default: m.AssessmentTakePage })),
);
const ReflectionListPage = lazy(() =>
  import('@/pages/reflection').then((m) => ({ default: m.ReflectionListPage })),
);
const ReflectionTakePage = lazy(() =>
  import('@/pages/reflection-take').then((m) => ({ default: m.ReflectionTakePage })),
);
const ProfilePage = lazy(() => import('@/pages/profile').then((m) => ({ default: m.ProfilePage })));
const ChangePasswordPage = lazy(() =>
  import('@/pages/change-password').then((m) => ({ default: m.ChangePasswordPage })),
);
const MentorHomePage = lazy(() =>
  import('@/pages/mentor-home').then((m) => ({ default: m.MentorHomePage })),
);
const MentorStudentsPage = lazy(() =>
  import('@/pages/mentor-students').then((m) => ({ default: m.MentorStudentsPage })),
);
const MentorProgressPage = lazy(() =>
  import('@/pages/mentor-progress').then((m) => ({ default: m.MentorProgressPage })),
);
const MentorProfilePage = lazy(() =>
  import('@/pages/mentor-profile').then((m) => ({ default: m.MentorProfilePage })),
);

function Fallback() {
  return <BrandLoading />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <WebViewGate>
          <AuthProvider>
            <SocketProvider>
              <BrowserRouter>
                <Suspense fallback={<Fallback />}>
                  <Routes>
                    <Route
                      path="/login"
                      element={
                        <GuestOnly>
                          <LoginPage />
                        </GuestOnly>
                      }
                    />
                    <Route
                      path="/register"
                      element={
                        <GuestOnly>
                          <RegisterPage />
                        </GuestOnly>
                      }
                    />
                    <Route
                      path="/onboarding/profile"
                      element={
                        <RequireAuth>
                          <RequireStudent>
                            <RequireOnboardingStep step="profile">
                              <ProfileSetupPage />
                            </RequireOnboardingStep>
                          </RequireStudent>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/onboarding/chairman"
                      element={
                        <RequireAuth>
                          <RequireStudent>
                            <RequireOnboardingStep step="chairman">
                              <ChairmanPage />
                            </RequireOnboardingStep>
                          </RequireStudent>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/onboarding/group"
                      element={
                        <RequireAuth>
                          <RequireStudent>
                            <RequireOnboardingStep step="group">
                              <GroupSelectPage />
                            </RequireOnboardingStep>
                          </RequireStudent>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/change-password"
                      element={
                        <RequireAuth>
                          <ChangePasswordPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      element={
                        <RequireAuth>
                          <RequireStudent>
                            <RequireOnboarding>
                              <StudentShell />
                            </RequireOnboarding>
                          </RequireStudent>
                        </RequireAuth>
                      }
                    >
                      <Route path="/" element={<HomePage />} />
                      <Route path="/attendance" element={<AttendancePage />} />
                      <Route path="/attendance/history" element={<AttendanceHistoryPage />} />
                      <Route path="/scores/history" element={<ScoreHistoryPage />} />
                      <Route path="/quiz" element={<QuizListPage />} />
                      <Route path="/quiz/:attemptId" element={<QuizTakePage />} />
                      <Route path="/assessment" element={<AssessmentListPage />} />
                      <Route path="/assessment/:attemptId" element={<AssessmentTakePage />} />
                      <Route path="/reflection" element={<ReflectionListPage />} />
                      <Route path="/reflection/:id" element={<ReflectionTakePage />} />
                      <Route
                        path="/leaderboard"
                        element={
                          <RequireLeaderboard>
                            <LeaderboardPage />
                          </RequireLeaderboard>
                        }
                      />
                      <Route path="/profile" element={<ProfilePage />} />
                    </Route>
                    <Route
                      path="/mentor/change-password"
                      element={
                        <RequireAuth>
                          <RequireMentor>
                            <ChangePasswordPage />
                          </RequireMentor>
                        </RequireAuth>
                      }
                    />
                    <Route
                      element={
                        <RequireAuth>
                          <RequireMentor>
                            <MentorShell />
                          </RequireMentor>
                        </RequireAuth>
                      }
                    >
                      <Route path="/mentor" element={<MentorHomePage />} />
                      <Route path="/mentor/students" element={<MentorStudentsPage />} />
                      <Route path="/mentor/progress" element={<MentorProgressPage />} />
                      <Route
                        path="/mentor/leaderboard"
                        element={
                          <RequireLeaderboard>
                            <LeaderboardPage />
                          </RequireLeaderboard>
                        }
                      />
                      <Route path="/mentor/profile" element={<MentorProfilePage />} />
                    </Route>
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </BrowserRouter>
              <GlobalLoadingOverlay />
              <Toaster position="top-center" />
            </SocketProvider>
          </AuthProvider>
        </WebViewGate>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
