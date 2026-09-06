import { useMemo } from 'react';
import { PageShell } from '@/components/page-shell';
import { useQuery } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import { ClipboardList, PenLine, Target, Trophy, Users } from 'lucide-react';
import { PageBack } from '@/components/page-back';
import { PageEmpty, PageError } from '@/components/page-state';
import { SectionHeader } from '@/components/section-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDisplayDate, formatDisplayDateTime } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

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

function entryWhen(entry: HistoryEntry) {
  if (entry.kind === 'quiz') {
    return entry.recordedAt
      ? `Submitted ${formatDisplayDateTime(entry.recordedAt)}`
      : `Started ${formatDisplayDateTime(entry.occurredAt)}`;
  }
  if (entry.kind === 'reflection') {
    return `Completed ${formatDisplayDateTime(entry.recordedAt)}`;
  }
  return `Recorded ${formatDisplayDateTime(entry.recordedAt)}`;
}

function HistoryEntryRow({ entry }: { entry: HistoryEntry }) {
  const meta = kindMeta(entry.kind);
  const Icon = meta.icon;
  return (
    <div className="flex items-start justify-between gap-3 border-b pb-3 last:border-0 last:pb-0">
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
          {formatDisplayDate(entry.activityDate ?? entry.occurredAt)} · {entryWhen(entry)}
        </p>
        {entry.remarks ? (
          <p className="mt-1 text-xs text-muted-foreground">Note: {entry.remarks}</p>
        ) : null}
        {entry.kind === 'group_activity' ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Group activity marks count for your group total only — not your individual score.
          </p>
        ) : null}
      </div>
      <p className="shrink-0 text-sm font-semibold tabular-nums">{scoreLabel(entry)}</p>
    </div>
  );
}

function TotalTile({
  icon: Icon,
  label,
  value,
  emphasis = false,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  emphasis?: boolean;
}) {
  return (
    <div
      className={cn(
        'lift-card hover-glow min-w-0 rounded-xl border px-3 py-3 backdrop-blur-sm',
        emphasis
          ? 'border-brand-green/35 bg-brand-green/10'
          : 'bg-card/80',
      )}
    >
      <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        <Icon className="size-3.5 shrink-0" />
        {label}
      </p>
      <p
        className={cn(
          'font-display mt-1 text-2xl font-extrabold tabular-nums sm:text-3xl',
          emphasis ? 'text-brand-green' : 'text-foreground',
        )}
      >
        {value}
      </p>
    </div>
  );
}

function VisibleTotals({
  quizPoints,
  activityPoints,
  reflectionPoints,
  total,
}: {
  quizPoints: number;
  activityPoints: number;
  reflectionPoints: number;
  total: number;
}) {
  return (
    <Card className="hero-mesh overflow-hidden border-primary/15">
      <CardHeader>
        <p className="font-display text-xs font-extrabold tracking-[0.16em] text-brand-green uppercase">
          Scorecard
        </p>
        <SectionHeader
          title="Visible totals"
          description="Only marks that are currently visible to you"
          icon={Trophy}
        />
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <TotalTile icon={ClipboardList} label="Quiz" value={quizPoints} />
        <TotalTile icon={Target} label="Activities" value={activityPoints} />
        <TotalTile icon={PenLine} label="Reflections" value={reflectionPoints} />
        <TotalTile icon={Trophy} label="Total" value={total} emphasis />
      </CardContent>
    </Card>
  );
}

function HistorySection({
  title,
  icon,
  description,
  entries,
}: {
  title: string;
  icon: LucideIcon;
  description?: string;
  entries: HistoryEntry[];
}) {
  if (entries.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <SectionHeader title={title} description={description} icon={icon} />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {entries.map((entry) => (
          <HistoryEntryRow key={entry.id} entry={entry} />
        ))}
      </CardContent>
    </Card>
  );
}

export function ScoreHistoryPage() {
  const q = useQuery({
    queryKey: ['history'],
    queryFn: () => api<HistoryResponse>('/api/students/me/history'),
  });

  const entries = useMemo(() => q.data?.entries ?? [], [q.data?.entries]);
  const summary = q.data?.summary;
  const quizzes = useMemo(() => entries.filter((e) => e.kind === 'quiz'), [entries]);
  const individualActivities = useMemo(
    () => entries.filter((e) => e.kind === 'individual_activity'),
    [entries],
  );
  const groupActivities = useMemo(
    () => entries.filter((e) => e.kind === 'group_activity'),
    [entries],
  );
  const reflections = useMemo(() => entries.filter((e) => e.kind === 'reflection'), [entries]);

  if (q.isPending) {
    return (
      <PageShell>
        <PageBack fallbackTo="/" />
        <Skeleton className="h-16" />
        <Skeleton className="h-28" />
        <Skeleton className="h-40" />
      </PageShell>
    );
  }

  if (q.isError) {
    return (
      <PageShell>
        <PageBack fallbackTo="/" />
        <PageError
          message={q.error instanceof Error ? q.error.message : 'Could not load score history.'}
        />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageBack fallbackTo="/" />

      <div>
        <h1 className="font-display text-2xl font-bold">Score history</h1>
        <p className="text-sm text-muted-foreground">
          Transparent record of quiz, activity, and reflection marks. Hidden scores stay off until
          admins turn visibility on.
        </p>
      </div>

      {summary ? (
        <VisibleTotals
          quizPoints={summary.quizPoints}
          activityPoints={summary.activityPoints}
          reflectionPoints={summary.reflectionPoints ?? 0}
          total={summary.total}
        />
      ) : null}

      {entries.length === 0 ? (
        <PageEmpty
          icon={Trophy}
          title="No score history yet"
          description="Quiz attempts, activity marks, and reflection points will appear here."
        />
      ) : (
        <>
          <HistorySection
            title="Quizzes"
            icon={ClipboardList}
            description="BrainPulse attempts and marks"
            entries={quizzes}
          />
          <HistorySection
            title="Individual activity"
            icon={Target}
            description="Marks recorded for you only"
            entries={individualActivities}
          />
          <HistorySection
            title="Group activity"
            icon={Users}
            description="Marks that count for your group total"
            entries={groupActivities}
          />
          <HistorySection
            title="Reflections"
            icon={PenLine}
            description="Completed reflection points"
            entries={reflections}
          />
        </>
      )}
    </PageShell>
  );
}
