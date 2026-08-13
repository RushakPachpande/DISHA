import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Layers, Percent, Trophy, UserCheck, Users } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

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

function Kpi({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: typeof Users;
  tone: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm text-muted-foreground">{label}</CardTitle>
        <span className={cn('flex size-9 items-center justify-center rounded-lg', tone)}>
          <Icon className="size-4" />
        </span>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold">{value}</p>
        {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

export function AdminDashboardPage() {
  const q = useQuery({ queryKey: ['admin-dash'], queryFn: () => api<Dash>('/api/reports/dashboard') });
  const d = q.data;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Live induction snapshot for today.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi
          label="Registered"
          value={d?.registeredStudents ?? '—'}
          hint={`${d?.profileCompletion ?? '—'} profiles complete`}
          icon={Users}
          tone="bg-primary/10 text-primary"
        />
        <Kpi
          label="Today's present"
          value={d?.todayAttendance?.present ?? '—'}
          hint={d?.todayAttendance?.sessionName ?? 'No session today'}
          icon={UserCheck}
          tone="bg-brand-green/15 text-brand-green"
        />
        <Kpi
          label="Quiz completion"
          value={d?.quizParticipation ? `${d.quizParticipation.completionPct}%` : '—'}
          hint={d?.quizParticipation?.quizName ?? 'No quiz today'}
          icon={ClipboardList}
          tone="bg-primary/10 text-primary"
        />
        <Kpi
          label="Average score"
          value={d?.quizParticipation?.averageScore ?? '—'}
          hint={d?.quizParticipation ? `${d.quizParticipation.completed} submitted` : undefined}
          icon={Percent}
          tone="bg-secondary text-secondary-foreground"
        />
        <Kpi
          label="Top individual"
          value={d?.topIndividual?.fullName ?? '—'}
          hint={d?.topIndividual ? `${d.topIndividual.score} pts` : undefined}
          icon={Trophy}
          tone="bg-warning-muted text-warning-muted-foreground"
        />
        <Kpi
          label="Top group"
          value={d?.topGroup?.groupName ?? '—'}
          hint={d?.topGroup ? `${d.topGroup.score} pts` : `${d?.groups ?? '—'} groups`}
          icon={Layers}
          tone="bg-brand-green/15 text-brand-green"
        />
      </div>
    </div>
  );
}
