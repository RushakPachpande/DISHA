import { useMemo } from 'react';
import { PageShell } from '@/components/page-shell';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, QrCode } from 'lucide-react';
import { Link } from 'react-router';
import { PageBack } from '@/components/page-back';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageEmpty, PageError } from '@/components/page-state';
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

type AttendanceContext = {
  status: 'unavailable' | 'upcoming' | 'pending' | 'present' | 'closed';
  canScan: boolean;
  message: string;
  session: { id: string; name: string; startsAt: string; endsAt: string; active: boolean } | null;
  record: { scannedAt: string } | null;
};

function formatDay(value: string) {
  return formatDisplayDateLong(value);
}

function formatWindow(startsAt: string, endsAt: string) {
  return formatDisplayTimeRange(startsAt, endsAt);
}

function LiveSessionBanner({ session }: { session: NonNullable<AttendanceContext['session']> }) {
  return (
    <Alert variant="warning" className="flex items-start justify-between gap-3">
      <div>
        <AlertTitle>Attendance is open</AlertTitle>
        <AlertDescription>
          {session.name} is active now. Mark your attendance before the window closes.
        </AlertDescription>
      </div>
      <Button size="sm" variant="warning" asChild>
        <Link to="/attendance">
          <QrCode data-icon="inline-start" /> Mark attendance
        </Link>
      </Button>
    </Alert>
  );
}

export function AttendanceHistoryPage() {
  const historyQ = useQuery({
    queryKey: ['attendance-history'],
    queryFn: () => api<{ sessions: HistoryRow[] }>('/api/attendance/history'),
  });
  const contextQ = useQuery({
    queryKey: ['attendance-context'],
    queryFn: () => api<AttendanceContext>('/api/attendance/context'),
  });

  const grouped = useMemo(() => {
    const map = new Map<string, HistoryRow[]>();
    for (const session of historyQ.data?.sessions ?? []) {
      const day = formatDay(session.date);
      const rows = map.get(day) ?? [];
      rows.push(session);
      map.set(day, rows);
    }
    return [...map.entries()];
  }, [historyQ.data?.sessions]);

  const activeSessionId =
    contextQ.data?.status === 'pending' && contextQ.data.canScan ? contextQ.data.session?.id : null;

  const isLoading = historyQ.isPending || contextQ.isPending;
  const error = historyQ.isError ? historyQ.error : contextQ.isError ? contextQ.error : null;

  if (isLoading) {
    return (
      <PageShell>
        <PageBack fallbackTo="/" />
        <Skeleton className="h-16" />
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </PageShell>
    );
  }

  if (error) {
    return (
      <PageShell>
        <PageBack fallbackTo="/" />
        <PageError
          message={error instanceof Error ? error.message : 'Could not load attendance.'}
        />
      </PageShell>
    );
  }

  if (grouped.length === 0) {
    return (
      <PageShell>
        <PageBack fallbackTo="/" />
        <div>
          <h1 className="font-display text-2xl font-bold">My attendance</h1>
          <p className="text-sm text-muted-foreground">
            Sessions that have already started, and whether you were present.
          </p>
        </div>
        {activeSessionId && contextQ.data?.session ? (
          <LiveSessionBanner session={contextQ.data.session} />
        ) : null}
        <PageEmpty
          icon={CalendarCheck}
          title="No sessions yet"
          description="Attendance for opened sessions will appear here."
        />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageBack fallbackTo="/" />
      <div>
        <h1 className="font-display text-2xl font-bold">My attendance</h1>
        <p className="text-sm text-muted-foreground">
          Sessions that have already started, and whether you were present.
        </p>
      </div>
      {activeSessionId && contextQ.data?.session ? (
        <LiveSessionBanner session={contextQ.data.session} />
      ) : null}
      {grouped.map(([day, sessions]) => (
        <Card key={day}>
          <CardHeader>
            <CardTitle>{day}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {sessions.map((session) => {
              const isActive = session.id === activeSessionId;
              return (
                <div key={session.id} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{session.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatWindow(session.startsAt, session.endsAt)}
                    </p>
                    {session.present && session.scannedAt ? (
                      <p className="text-xs text-muted-foreground">
                        Marked at {formatDisplayTime(session.scannedAt)}
                      </p>
                    ) : null}
                    {session.source === 'admin' ? (
                      <p className="text-xs text-muted-foreground">Set by an administrator</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {isActive ? (
                      <Button size="sm" variant="warning" asChild>
                        <Link to="/attendance">
                          <QrCode data-icon="inline-start" /> Mark now
                        </Link>
                      </Button>
                    ) : (
                      <Badge variant={session.present ? 'success' : 'outline'}>
                        {session.present ? 'Present' : 'Absent'}
                      </Badge>
                    )}
                    {session.source === 'admin' ? <Badge variant="outline">Admin</Badge> : null}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ))}
    </PageShell>
  );
}
