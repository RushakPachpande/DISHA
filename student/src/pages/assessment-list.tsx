import { useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Hexagon, Play } from 'lucide-react';
import { toast } from 'sonner';
import { ActionCard } from '@/components/action-cards';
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
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-44" />
        <Skeleton className="h-44" />
      </div>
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
      <div className="flex flex-col items-center gap-2 py-12 text-center">
        <Hexagon className="size-10 text-muted-foreground" />
        <h1 className="font-display text-2xl font-bold">No assessments yet</h1>
        <p className="text-sm text-muted-foreground">
          When an assessment is published, it will appear here.
        </p>
      </div>
    );
  }

  return (
    <PageShell>
      <div>
        <h1 className="font-display text-2xl font-bold">Assessments</h1>
        <p className="text-sm text-muted-foreground">
          Answer honestly. There are no right or wrong answers.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((row) => {
          const inProgress = row.attempt?.status === 'in_progress';
          const completed = Boolean(row.attempt && !inProgress);
          const completeReport = Boolean(completed && row.attempt?.complete);
          const live = row.window === 'live';
          const showStart = live && !completed && !inProgress;
          return (
            <ActionCard
              key={row.id}
              icon={completed ? <CheckCircle2 /> : live || inProgress ? <Play /> : <Clock />}
              title={row.name}
              description={`${row.questionCount} statements · ${Math.round(row.durationSeconds / 60)} minutes`}
              badge={
                <Badge
                  variant={live ? 'success' : row.window === 'upcoming' ? 'default' : 'secondary'}
                  className={cn('shrink-0', live && 'live-pulse')}
                >
                  {live ? 'Live now' : row.window === 'upcoming' ? 'Upcoming' : 'Ended'}
                </Badge>
              }
              footer={
                completed ? (
                  <Button
                    className="w-full sm:w-auto"
                    variant="outline"
                    size="lg"
                    onClick={() => requestStart(row)}
                  >
                    {completeReport ? 'View report' : 'Incomplete'}
                  </Button>
                ) : inProgress ? (
                  <Button
                    className="w-full sm:w-auto"
                    variant="success"
                    size="lg"
                    onClick={() => void start(row)}
                  >
                    Resume
                  </Button>
                ) : showStart ? (
                  <Button
                    className="w-full sm:w-auto"
                    variant="success"
                    size="lg"
                    onClick={() => requestStart(row)}
                  >
                    Start
                  </Button>
                ) : (
                  <p className="w-full text-sm text-muted-foreground">
                    {row.window === 'upcoming'
                      ? `Opens ${formatDisplayDateTime(row.startsAt)}`
                      : 'This assessment has ended'}
                  </p>
                )
              }
            >
              <p className="text-sm text-muted-foreground">
                {formatDisplayQuizWindow(row.startsAt, row.endsAt)}
              </p>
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
            ? `You will have ${Math.round(prestart.durationSeconds / 60)} minutes. Answers save as you go. Submit before time runs out.`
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
