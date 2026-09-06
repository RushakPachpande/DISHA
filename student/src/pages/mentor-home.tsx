import { Link } from 'react-router';
import { PageShell } from '@/components/page-shell';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, Users } from 'lucide-react';
import { PageError } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { isMentorUser } from '@/lib/types';

type Home = {
  mentor: {
    id: string;
    name: string;
    groupId: string;
    groupName: string | null;
    memberCount: number;
  };
  attendance: { date: string; sessionCount: number; present: number; absent: number };
};

export function MentorHomePage() {
  const { user } = useAuth();
  const mentor = isMentorUser(user) ? user : null;
  const q = useQuery({
    queryKey: ['mentor-home'],
    queryFn: () => api<Home>('/api/mentor/home'),
  });

  if (q.isPending) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  }
  if (q.isError) {
    return (
      <PageError
        message={q.error instanceof Error ? q.error.message : 'Could not load dashboard.'}
      />
    );
  }

  const d = q.data;
  return (
    <PageShell>
      <div>
        <h1 className="font-display text-3xl font-extrabold">
          Welcome, {d?.mentor.name ?? mentor?.name}
        </h1>
        <p className="text-sm text-muted-foreground">
          Group: {d?.mentor.groupName ?? mentor?.groupName ?? 'Unassigned'} ·{' '}
          {d?.mentor.memberCount ?? 0} members
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4" /> Group members
            </CardTitle>
          </CardHeader>
          <CardContent className="font-display text-3xl font-extrabold">
            {d?.mentor.memberCount ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarCheck className="size-4" /> Today&apos;s attendance
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-display text-3xl font-extrabold">
              {d?.attendance.present ?? 0}
              <span className="text-lg font-semibold text-muted-foreground">
                /{(d?.attendance.present ?? 0) + (d?.attendance.absent ?? 0)}
              </span>
            </p>
            <p className="text-sm text-muted-foreground">
              {d?.attendance.sessionCount ?? 0} session
              {(d?.attendance.sessionCount ?? 0) === 1 ? '' : 's'} today
            </p>
          </CardContent>
        </Card>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/mentor/students">View group</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link to="/mentor/progress">View progress</Link>
        </Button>
      </div>
    </PageShell>
  );
}
