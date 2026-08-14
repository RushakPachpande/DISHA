import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Percent, UserCheck, Users } from 'lucide-react';
import { KpiCard } from '@/components/kpi-card';
import { OccupancyList } from '@/components/occupancy-list';
import { PageHeader } from '@/components/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';

type Dash = {
  registeredStudents: number;
  profileCompletion: number;
  groups: number;
  occupancy: { id: string; name: string; members: number; capacity: number }[];
  todayAttendance: { present: number; sessionName: string } | null;
  quizParticipation: { quizName: string; started: number; completed: number; completionPct: number; averageScore: number } | null;
  topIndividual: { fullName: string; score: number } | null;
  topGroup: { groupName: string; score: number } | null;
};

export function AdminDashboardPage() {
  const q = useQuery({ queryKey: ['admin-dash'], queryFn: () => api<Dash>('/api/reports/dashboard') });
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
      <PageHeader title="Dashboard" description="Live induction snapshot for today." />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Registered"
          value={d?.registeredStudents ?? '—'}
          hint={`${d?.profileCompletion ?? '—'} profiles complete`}
          icon={Users}
          tone="bg-primary/10 text-primary"
        />
        <KpiCard
          label="Today's present"
          value={d?.todayAttendance?.present ?? '—'}
          hint={d?.todayAttendance?.sessionName ?? 'No session today'}
          icon={UserCheck}
          tone="bg-brand-green/15 text-brand-green"
        />
        <KpiCard
          label="Quiz completion"
          value={d?.quizParticipation ? `${d.quizParticipation.completionPct}%` : '—'}
          hint={d?.quizParticipation?.quizName ?? 'No quiz today'}
          icon={ClipboardList}
          tone="bg-primary/10 text-primary"
        />
        <KpiCard
          label="Average score"
          value={d?.quizParticipation?.averageScore ?? '—'}
          hint={d?.quizParticipation ? `${d.quizParticipation.completed} submitted` : undefined}
          icon={Percent}
          tone="bg-secondary text-secondary-foreground"
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <OccupancyList groups={d?.occupancy ?? []} />
        <Card className="lift-card">
          <CardHeader>
            <CardTitle>Today's quiz</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {d?.quizParticipation ? (
              <>
                <p className="font-display text-xl font-bold">{d.quizParticipation.quizName}</p>
                <p className="text-sm text-muted-foreground">
                  {d.quizParticipation.completed} / {d.quizParticipation.started} completed · avg {d.quizParticipation.averageScore}
                </p>
                <p className="text-xs text-muted-foreground">
                  Top: {d.topIndividual?.fullName ?? '—'} · {d.topGroup?.groupName ?? '—'}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No quiz published for today.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
