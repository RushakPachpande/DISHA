import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  const cards = [
    { label: 'Registered', value: d?.registeredStudents ?? '—' },
    { label: 'Profiles complete', value: d?.profileCompletion ?? '—' },
    { label: 'Groups', value: d?.groups ?? '—' },
    { label: "Today's present", value: d?.todayAttendance?.present ?? '—' },
    { label: 'Quiz completion %', value: d?.quizParticipation?.completionPct ?? '—' },
    { label: 'Average score', value: d?.quizParticipation?.averageScore ?? '—' },
  ];
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.label}>
            <CardHeader>
              <CardTitle className="text-sm text-muted-foreground">{c.label}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{c.value}</CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Top individual</CardTitle></CardHeader>
          <CardContent>{d?.topIndividual ? `${d.topIndividual.fullName} · ${d.topIndividual.score}` : '—'}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Top group</CardTitle></CardHeader>
          <CardContent>{d?.topGroup ? `${d.topGroup.groupName} · ${d.topGroup.score}` : '—'}</CardContent>
        </Card>
      </div>
    </div>
  );
}
