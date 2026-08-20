import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck } from 'lucide-react';
import { PageEmpty, PageError } from '@/components/page-state';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import {
  formatDisplayDateLong,
  formatDisplayTime,
  formatDisplayTimeRange,
} from '@/lib/format-datetime';

type HistoryRow = {
  id: string;
  name: string;
  date: string;
  startsAt: string;
  endsAt: string;
  present: boolean;
  source?: 'qr' | 'admin' | null;
  scannedAt: string | null;
};

function formatDay(value: string) {
  return formatDisplayDateLong(value);
}

function formatWindow(startsAt: string, endsAt: string) {
  return formatDisplayTimeRange(startsAt, endsAt);
}

export function AttendanceHistoryPage() {
  const q = useQuery({
    queryKey: ['attendance-history'],
    queryFn: () => api<{ sessions: HistoryRow[] }>('/api/attendance/history'),
  });

  const grouped = useMemo(() => {
    const map = new Map<string, HistoryRow[]>();
    for (const session of q.data?.sessions ?? []) {
      const day = formatDay(session.date);
      const rows = map.get(day) ?? [];
      rows.push(session);
      map.set(day, rows);
    }
    return [...map.entries()];
  }, [q.data?.sessions]);

  if (q.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
    );
  }

  if (q.isError) {
    return (
      <PageError message={q.error instanceof Error ? q.error.message : 'Could not load attendance.'} />
    );
  }

  if (grouped.length === 0) {
    return (
      <div className="enter-up flex flex-col gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">My attendance</h1>
          <p className="text-sm text-muted-foreground">Sessions that have already started, and whether you were present.</p>
        </div>
        <PageEmpty
          icon={CalendarCheck}
          title="No sessions yet"
          description="Attendance for opened sessions will appear here."
        />
      </div>
    );
  }

  return (
    <div className="enter-up flex flex-col gap-4">
      <div>
        <h1 className="font-display text-2xl font-bold">My attendance</h1>
        <p className="text-sm text-muted-foreground">Sessions that have already started, and whether you were present.</p>
      </div>
      {grouped.map(([day, sessions]) => (
        <Card key={day}>
          <CardHeader>
            <CardTitle>{day}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {sessions.map((session) => (
              <div key={session.id} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{session.name}</p>
                  <p className="text-xs text-muted-foreground">{formatWindow(session.startsAt, session.endsAt)}</p>
                  {session.present && session.scannedAt ? (
                    <p className="text-xs text-muted-foreground">Marked at {formatDisplayTime(session.scannedAt)}</p>
                  ) : null}
                  {session.source === 'admin' ? (
                    <p className="text-xs text-muted-foreground">Set by an administrator</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Badge variant={session.present ? 'success' : 'outline'}>
                    {session.present ? 'Present' : 'Absent'}
                  </Badge>
                  {session.source === 'admin' ? <Badge variant="outline">Admin</Badge> : null}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
