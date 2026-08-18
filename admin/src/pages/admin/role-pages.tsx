import { ActivitiesPage } from '@/pages/admin/activities';
import { ActivityDetailPage } from '@/pages/admin/activity-detail';
import { LeaderboardsPage } from '@/pages/admin/leaderboards';
import { MentorActivitiesPage } from '@/pages/admin/mentor-activities';
import { MentorActivityEvalPage } from '@/pages/admin/mentor-activity-eval';
import { MentorLeaderboardPage } from '@/pages/admin/mentor-leaderboard';
import { useAuth } from '@/lib/auth';
import { AdminDashboardPage } from '@/pages/admin/dashboard';
import { MentorHomePage } from '@/pages/admin/mentor-home';

export function RoleHomePage() {
  const { user } = useAuth();
  if (user?.role === 'mentor') return <MentorHomePage />;
  return <AdminDashboardPage />;
}

export function RoleActivitiesPage() {
  const { user } = useAuth();
  if (user?.role === 'mentor') return <MentorActivitiesPage />;
  return <ActivitiesPage />;
}

export function RoleActivityDetailPage() {
  const { user } = useAuth();
  if (user?.role === 'mentor') return <MentorActivityEvalPage />;
  return <ActivityDetailPage />;
}

export function RoleLeaderboardsPage() {
  const { user } = useAuth();
  if (user?.role === 'mentor') return <MentorLeaderboardPage />;
  return <LeaderboardsPage />;
}

