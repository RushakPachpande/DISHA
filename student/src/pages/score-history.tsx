import { useMemo } from 'react';
import { PageShell } from '@/components/page-shell';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ClipboardList, PenLine, Target, Trophy, Users } from 'lucide-react';
import { PageEmpty, PageError } from '@/components/page-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDisplayDate, formatDisplayDateTime } from '@/lib/format-datetime';

type HistoryEntry = {
  id: string;
  kind: 'quiz' | 'individual_activity' | 'group_activity' | 'reflection';
  title: string;
  marks: number | null;
  maxMarks: number | null;
  scoreHidden: boolean;
  countsForLeaderboard: boolean;
  status: string | null;
  occurredAt: string;
  recordedAt: string;
  activityDate: string | null;
  groupName: string | null;
  remarks?: string | null;
};

type HistoryResponse = {
  summary: {
    quizPoints: number;
    activityPoints: number;
    reflectionPoints?: number;
    total: number;
  };
  entries: HistoryEntry[];
};

function kindMeta(kind: HistoryEntry['kind']) {
  if (kind === 'quiz') {
    return { label: 'Quiz', icon: ClipboardList, tone: 'default' as const };
  }
  if (kind === 'group_activity') {
    return { label: 'Group activity', icon: Users, tone: 'secondary' as const };
  }
  if (kind === 'reflection') {
    return { label: 'Reflection', icon: PenLine, tone: 'secondary' as const };
  }
  return { label: 'Activity', icon: Target, tone: 'outline' as const };
}

function scoreLabel(entry: HistoryEntry) {
  if (entry.scoreHidden) return 'Hidden';
  if (entry.marks == null || entry.maxMarks == null) return entry.status ?? '—';
  return `${entry.marks} / ${entry.maxMarks}`;
}

export function ScoreHistoryPage() {
  const q = useQuery({
    queryKey: ['history'],
    queryFn: () => api<HistoryResponse>('/api/students/me/history'),
  });

  const entries = useMemo(() => q.data?.entries ?? [], [q.data?.entries]);
  const summary = q.data?.summary;

  const grouped = useMemo(() => {
    const map = new Map<string, HistoryEntry[]>();
    for (const entry of entries) {
      const daySource = entry.activityDate ?? entry.occurredAt;
      const day = formatDisplayDate(daySource) || 'Unknown date';
      const rows = map.get(day) ?? [];
      rows.push(entry);
      map.set(day, rows);
    }
    return [...map.entries()];
  }, [entries]);

  if (q.isPending) {
    return (
      <PageShell>
        <Skeleton className="h-16" />
        <Skeleton className="h-28" />
        <Skeleton className="h-40" />
      </PageShell>
    );
  }

  if (q.isError) {
    return (
      <PageError
        message={q.error instanceof Error ? q.error.message : 'Could not load score history.'}
      />
    );
  }

  return (
    <PageShell>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/">
            <ArrowLeft className="size-4" />
            Home
          </Link>
        </Button>
      </div>

      <div>
        <h1 className="font-display text-2xl font-bold">Score history</h1>
        <p className="text-sm text-muted-foreground">
          Transparent record of quiz, activity, and reflection marks. Hidden scores stay off until
          admins turn visibility on.
        </p>
      </div>

      {summary ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Trophy className="size-4 text-brand-green" />
              Visible totals
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Quiz</p>
              <p className="font-display text-xl font-bold tabular-nums">{summary.quizPoints}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Activities</p>
              <p className="font-display text-xl font-bold tabular-nums">
                {summary.activityPoints}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Reflections</p>
              <p className="font-display text-xl font-bold tabular-nums">
                {summary.reflectionPoints ?? 0}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Total</p>
              <p className="font-display text-xl font-bold tabular-nums text-brand-green">
                {summary.total}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {grouped.length === 0 ? (
        <PageEmpty
          icon={Trophy}
          title="No score history yet"
          description="Quiz attempts, activity marks, and reflection points will appear here."
        />
      ) : (
        grouped.map(([day, dayEntries]) => (
          <Card key={day}>
            <CardHeader>
              <CardTitle>{day}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {dayEntries.map((entry) => {
                const meta = kindMeta(entry.kind);
                const Icon = meta.icon;
                return (
                  <div
                    key={entry.id}
                    className="flex items-start justify-between gap-3 border-b pb-3 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <Badge variant={meta.tone} className="gap-1">
                          <Icon className="size-3" />
                          {meta.label}
                        </Badge>
                        {!entry.countsForLeaderboard && entry.kind !== 'quiz' ? (
                          <Badge variant="outline">Not in leaderboard</Badge>
                        ) : null}
                        {entry.scoreHidden ? <Badge variant="outline">Score hidden</Badge> : null}
                      </div>
                      <p className="font-medium">{entry.title}</p>
                      {entry.groupName ? (
                        <p className="text-xs text-muted-foreground">Group: {entry.groupName}</p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {entry.kind === 'quiz'
                          ? entry.recordedAt
                            ? `Submitted ${formatDisplayDateTime(entry.recordedAt)}`
                            : `Started ${formatDisplayDateTime(entry.occurredAt)}`
                          : entry.kind === 'reflection'
                            ? `Completed ${formatDisplayDateTime(entry.recordedAt)}`
                            : `Recorded ${formatDisplayDateTime(entry.recordedAt)}`}
                      </p>
                      {entry.remarks ? (
                        <p className="mt-1 text-xs text-muted-foreground">Note: {entry.remarks}</p>
                      ) : null}
                      {entry.kind === 'group_activity' ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Group activity marks count for your group total only — not your individual
                          score.
                        </p>
                      ) : null}
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums">
                      {scoreLabel(entry)}
                    </p>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ))
      )}
    </PageShell>
  );
}
