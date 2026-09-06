import { useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Compass, Hexagon, Play, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { ActionCard } from '@/components/action-cards';
import { BrandBanner, BrandEmptyState } from '@/components/brand-arena';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageError } from '@/components/page-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDateTime, formatDisplayQuizWindow } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

type AssessmentRow = {
  id: string;
  name: string;
  type: string;
  startsAt: string;
  endsAt: string;
  durationSeconds: number;
  requireAttendance: boolean;
  resultVisible: boolean;
  window: 'upcoming' | 'live' | 'ended';
  questionCount: number;
  attempt: { id: string; status: string; submittedAt: string | null; complete?: boolean } | null;
};

function minutesFrom(seconds: number) {
  return Math.round(seconds / 60);
}

function windowBadge(row: AssessmentRow) {
  if (row.window === 'live') return { label: 'Live now', variant: 'success' as const };
  if (row.window === 'upcoming') return { label: 'Upcoming', variant: 'default' as const };
  return { label: 'Ended', variant: 'secondary' as const };
}

function cardAccent(row: AssessmentRow) {
  const inProgress = row.attempt?.status === 'in_progress';
  if (inProgress) return 'warning' as const;
  if (row.window === 'live') return 'success' as const;
  return 'muted' as const;
}

function AssessmentMeta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
      <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-0.5 truncate text-sm font-medium">{value}</p>
    </div>
  );
}

function AssessmentFooter({
  row,
  onStart,
  onResume,
}: {
  row: AssessmentRow;
  onStart: (row: AssessmentRow) => void;
  onResume: (row: AssessmentRow) => void;
}) {
  const inProgress = row.attempt?.status === 'in_progress';
  const completed = Boolean(row.attempt && !inProgress);
  const completeReport = Boolean(completed && row.attempt?.complete);
  const live = row.window === 'live';
  const showStart = live && !completed && !inProgress;

  if (completed) {
    return (
      <Button className="w-full sm:w-auto" variant="outline" size="lg" onClick={() => onStart(row)}>
        {completeReport ? 'View report' : 'Incomplete'}
      </Button>
    );
  }
  if (inProgress) {
    return (
      <Button
        className="w-full sm:w-auto"
        variant="success"
        size="lg"
        onClick={() => onResume(row)}
      >
        Resume
      </Button>
    );
  }
  if (showStart) {
    return (
      <Button className="w-full sm:w-auto" variant="success" size="lg" onClick={() => onStart(row)}>
        Start
      </Button>
    );
  }
  return (
    <p className="w-full text-sm text-muted-foreground">
      {row.window === 'upcoming'
        ? `Opens ${formatDisplayDateTime(row.startsAt)}`
        : 'This assessment has ended'}
    </p>
  );
}

export function AssessmentListPage() {
  const navigate = useNavigate();
  const [prestart, setPrestart] = useState<AssessmentRow | null>(null);
  const [starting, setStarting] = useState(false);
  const [attendanceBlock, setAttendanceBlock] = useState(false);
  const q = useQuery({
    queryKey: ['assessments-active'],
    queryFn: () =>
      api<{ assessments: AssessmentRow[]; attendanceMarkedToday: boolean }>(
        '/api/assessments/active',
      ),
  });
  const attendanceMarkedToday = q.data?.attendanceMarkedToday ?? false;

  function requestStart(row: AssessmentRow) {
    if (row.attempt?.status === 'in_progress') {
      navigate(`/assessment/${row.attempt.id}`);
      return;
    }
    if (row.attempt && row.attempt.status !== 'in_progress') {
      navigate(`/assessment/${row.attempt.id}`);
      return;
    }
    if (row.requireAttendance && !attendanceMarkedToday) {
      setAttendanceBlock(true);
      return;
    }
    setPrestart(row);
  }

  async function start(row: AssessmentRow) {
    try {
      if (row.attempt?.status === 'in_progress') {
        navigate(`/assessment/${row.attempt.id}`);
        return;
      }
      if (row.requireAttendance && !attendanceMarkedToday) {
        setPrestart(null);
        setAttendanceBlock(true);
        return;
      }
      setStarting(true);
      const res = await api<{ attempt: { id: string } }>(`/api/assessments/${row.id}/start`, {
        method: 'POST',
      });
      setPrestart(null);
      navigate(`/assessment/${res.attempt.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ATTENDANCE_REQUIRED') {
        setPrestart(null);
        setAttendanceBlock(true);
        return;
      }
      toast.error(err instanceof ApiError ? err.message : 'Could not start assessment');
    } finally {
      setStarting(false);
    }
  }

  if (q.isPending) {
    return (
      <PageShell>
        <Skeleton className="h-16" />
        <Skeleton className="h-14" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      </PageShell>
    );
  }
  if (q.isError) {
    return (
      <PageError
        message={q.error instanceof Error ? q.error.message : 'Could not load assessments.'}
      />
    );
  }

  const rows = q.data?.assessments ?? [];
  if (rows.length === 0) {
    return (
      <PageShell>
        <BrandEmptyState
          kicker="Self-discovery"
          title="No assessments yet"
          description="When a profile assessment is published, it will appear here. Answer honestly — there are no right or wrong answers."
          icons={[Hexagon, Compass, Sparkles]}
        />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div>
        <p className="font-display text-xs font-extrabold tracking-[0.16em] text-brand-green uppercase">
          Self-discovery
        </p>
        <h1 className="font-display mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">
          Assessments
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Answer honestly. There are no right or wrong answers.
        </p>
      </div>
      <BrandBanner
        kicker="Profile insights"
        title="Understand how you think and work."
        icons={[Hexagon, Compass, Sparkles]}
      />
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((row) => {
          const inProgress = row.attempt?.status === 'in_progress';
          const completed = Boolean(row.attempt && !inProgress);
          const live = row.window === 'live';
          const badge = windowBadge(row);
          return (
            <ActionCard
              key={row.id}
              accent={cardAccent(row)}
              icon={completed ? <CheckCircle2 /> : live || inProgress ? <Play /> : <Clock />}
              title={row.name}
              description={`${row.questionCount} statements · ${minutesFrom(row.durationSeconds)} minutes`}
              badge={
                <Badge
                  variant={badge.variant}
                  className={cn('shrink-0', live && 'live-pulse')}
                >
                  {badge.label}
                </Badge>
              }
              footer={
                <AssessmentFooter
                  row={row}
                  onStart={requestStart}
                  onResume={(next) => void start(next)}
                />
              }
            >
              <div className="grid grid-cols-2 gap-2">
                <AssessmentMeta
                  label="Window"
                  value={formatDisplayQuizWindow(row.startsAt, row.endsAt)}
                />
                <AssessmentMeta
                  label="Attendance"
                  value={row.requireAttendance ? 'Required first' : 'Not required'}
                />
              </div>
            </ActionCard>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(prestart)}
        onOpenChange={(open) => {
          if (!open && !starting) setPrestart(null);
        }}
        title="Start this assessment?"
        description={
          prestart
            ? `You will have ${minutesFrom(prestart.durationSeconds)} minutes. Answers save as you go. Submit before time runs out.`
            : null
        }
        confirmLabel="Start"
        loading={starting}
        onConfirm={() => {
          if (prestart) void start(prestart);
        }}
      />
      <ConfirmDialog
        open={attendanceBlock}
        onOpenChange={setAttendanceBlock}
        title="Attendance required"
        description="Mark today's attendance before starting this assessment."
        confirmLabel="Mark attendance"
        variant="warning"
        onConfirm={() => {
          setAttendanceBlock(false);
          navigate('/attendance');
        }}
      />
    </PageShell>
  );
}
