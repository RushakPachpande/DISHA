import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Dashboard = {
  group: { id: string; name: string; memberCount: number; capacity: number } | null;
  attendance: { sessionId: string; name: string; status: string; startsAt: string; endsAt: string } | null;
  quiz: {
    id: string;
    name: string;
    startsAt: string;
    endsAt: string;
    durationSeconds: number;
    attempt: { status: string; score: number | null } | null;
  } | null;
  ranks: { individualRank: number | null; groupRank: number | null };
};

export function HomePage() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<Dashboard>('/api/students/me/dashboard'),
  });
  const d = q.data;

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-xl border border-primary/15 bg-card px-5 py-6 shadow-sm">
        <p className="text-xs font-medium tracking-wide text-brand-green uppercase">PGDM Induction</p>
        <h1 className="mt-1 text-2xl font-semibold">Hi, {user?.fullName ?? 'student'}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {d?.group ? `Group ${d.group.name}` : 'Select a group to compete'}
          {d?.ranks.individualRank ? ` · Individual #${d.ranks.individualRank}` : ''}
          {d?.ranks.groupRank ? ` · Group #${d.ranks.groupRank}` : ''}
        </p>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Today's attendance</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm">{d?.attendance?.name ?? 'No session today'}</span>
              <Badge variant={d?.attendance?.status === 'present' ? 'success' : 'outline'}>
                {d?.attendance?.status ?? 'unavailable'}
              </Badge>
            </div>
            {d?.attendance?.status === 'pending' ? (
              <Button variant="success" asChild>
                <Link to="/attendance">Scan QR to mark attendance</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Today's quiz</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {d?.quiz ? (
              <>
                <p className="font-medium">{d.quiz.name}</p>
                <p className="text-sm text-muted-foreground">
                  {new Date(d.quiz.startsAt).toLocaleTimeString()} – {new Date(d.quiz.endsAt).toLocaleTimeString()}
                  {' · '}
                  {Math.round(d.quiz.durationSeconds / 60)} min
                </p>
                <Button variant="success" asChild>
                  <Link to="/quiz">Open quiz</Link>
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No quiz scheduled for today.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Leaderboard</CardTitle>
        </CardHeader>
        <CardContent>
          <Button variant="outline" asChild>
            <Link to="/leaderboard">View rankings</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
