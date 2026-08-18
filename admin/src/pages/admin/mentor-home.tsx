import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, NotebookPen, Target, Trophy, Users } from 'lucide-react';
import { KpiCard } from '@/components/kpi-card';
import { PageHeader } from '@/components/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDisplayDate } from '@/lib/format-datetime';

type Home = {
  mentor: { id: string; name: string; groupId: string; groupName: string | null; memberCount: number };
  evaluations: { pending: number; completed: number; upcoming: number };
  activities: {
    id: string;
    name: string;
    type: string;
    activityDate: string;
    status: string;
    evaluationStatus: string;
  }[];
  dailyDashboard: { date: string; status: string };
};

export function MentorHomePage() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ['mentor-home'],
    queryFn: () => api<Home>('/api/mentor/home'),
  });
  const d = q.data;

  if (q.isPending) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    );
  }
  if (q.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{q.error instanceof Error ? q.error.message : 'Could not load dashboard.'}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="enter-up flex flex-col gap-4">
      <PageHeader
        title={`Welcome, ${d?.mentor.name ?? user?.name ?? 'Mentor'}`}
        description={`Group: ${d?.mentor.groupName ?? 'Unassigned'} · ${d?.mentor.memberCount ?? 0} members`}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Pending evaluations"
          value={d?.evaluations.pending ?? '—'}
          icon={Target}
          tone="bg-primary/10 text-primary"
        />
        <KpiCard
          label="Completed evaluations"
          value={d?.evaluations.completed ?? '—'}
          icon={ClipboardList}
          tone="bg-brand-green/15 text-brand-green"
        />
        <KpiCard
          label="Group members"
          value={d?.mentor.memberCount ?? '—'}
          icon={Users}
          tone="bg-primary/10 text-primary"
        />
        <KpiCard
          label="Today's dashboard"
          value={d?.dailyDashboard.status === 'submitted' ? 'Submitted' : d?.dailyDashboard.status === 'draft' ? 'Draft' : 'Not started'}
          hint={d?.dailyDashboard.date}
          icon={NotebookPen}
          tone="bg-secondary text-secondary-foreground"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/admin/activities">Activity evaluation</Link>
        </Button>
        <Button variant="secondary" asChild>
          <Link to="/admin/daily-dashboard">Daily dashboard</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link to="/admin/leaderboards">
            <Trophy className="size-4" />
            Leaderboard
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link to="/admin/students">Students</Link>
        </Button>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Activities</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {(d?.activities ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No assigned activities yet.</p>
          ) : (
            d?.activities.map((a) => (
              <Link
                key={a.id}
                to={`/admin/activities/${a.id}`}
                className="flex items-center justify-between rounded-md border px-3 py-2 text-sm hover:bg-muted/50"
              >
                <span className="font-medium">{a.name}</span>
                <span className="text-muted-foreground">
                  {formatDisplayDate(a.activityDate)} · {a.evaluationStatus}
                </span>
              </Link>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
