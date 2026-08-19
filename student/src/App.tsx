import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/lib/auth';
import { ThemeProvider } from '@/lib/theme';
import { queryClient } from '@/lib/query-client';
import { GuestOnly, RequireAuth, RequireLeaderboard, RequireOnboarding } from '@/components/guards';
import { BrandLoading } from '@/components/brand';
import { StudentShell } from '@/components/student-shell';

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
const ReflectionListPage = lazy(() =>
  import('@/pages/reflection').then((m) => ({ default: m.ReflectionListPage })),
);
const ReflectionTakePage = lazy(() =>
  import('@/pages/reflection-take').then((m) => ({ default: m.ReflectionTakePage })),
);
const ProfilePage = lazy(() => import('@/pages/profile').then((m) => ({ default: m.ProfilePage })));

function Fallback() {
  return <BrandLoading />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
      <AuthProvider>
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
                    <ProfileSetupPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/onboarding/chairman"
                element={
                  <RequireAuth>
                    <ChairmanPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/onboarding/group"
                element={
                  <RequireAuth>
                    <GroupSelectPage />
                  </RequireAuth>
                }
              />
              <Route
                element={
                  <RequireAuth>
                    <RequireOnboarding>
                      <StudentShell />
                    </RequireOnboarding>
                  </RequireAuth>
                }
              >
                <Route path="/" element={<HomePage />} />
                <Route path="/attendance" element={<AttendancePage />} />
                <Route path="/attendance/history" element={<AttendanceHistoryPage />} />
                <Route path="/scores/history" element={<ScoreHistoryPage />} />
                <Route path="/quiz" element={<QuizListPage />} />
                <Route path="/quiz/:attemptId" element={<QuizTakePage />} />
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
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
        <Toaster position="top-center" />
      </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
