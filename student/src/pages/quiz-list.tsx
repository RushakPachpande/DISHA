import { useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Flame, Play, Swords, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { ActionCard } from '@/components/action-cards';
import { BrandBanner, BrandEmptyState } from '@/components/brand-arena';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageError } from '@/components/page-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDateTime, formatDisplayQuizWindow } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

type QuizRow = {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  durationSeconds: number;
  requireAttendance: boolean;
  allowPrevious: boolean;
  answersVisible: boolean;
  window: 'upcoming' | 'live' | 'ended';
  questionCount: number;
  attempt: { id: string; status: string; score: number | null } | null;
  reattemptAvailable?: boolean;
};

function formatQuizWindow(startsAt: string, endsAt: string) {
  return formatDisplayQuizWindow(startsAt, endsAt);
}

function formatQuizStart(startsAt: string) {
  return formatDisplayDateTime(startsAt).replace(' - ', ' | ');
}

export function QuizListPage() {
  const navigate = useNavigate();
  const [prestart, setPrestart] = useState<QuizRow | null>(null);
  const [starting, setStarting] = useState(false);
  const [attendanceBlock, setAttendanceBlock] = useState(false);
  const q = useQuery({
    queryKey: ['quizzes-active'],
    queryFn: () =>
      api<{ quizzes: QuizRow[]; attendanceMarkedToday: boolean }>('/api/quizzes/active'),
  });

  const attendanceMarkedToday = q.data?.attendanceMarkedToday ?? false;

  function requestStart(quiz: QuizRow) {
    if (quiz.attempt?.status === 'in_progress') {
      navigate(`/quiz/${quiz.attempt.id}`);
      return;
    }
    if (quiz.requireAttendance && !attendanceMarkedToday) {
      setAttendanceBlock(true);
      return;
    }
    setPrestart(quiz);
  }

  async function start(quiz: QuizRow) {
    try {
      if (quiz.attempt?.status === 'in_progress') {
        navigate(`/quiz/${quiz.attempt.id}`);
        return;
      }
      if (quiz.requireAttendance && !attendanceMarkedToday) {
        setPrestart(null);
        setAttendanceBlock(true);
        return;
      }
      setStarting(true);
      const res = await api<{ attempt: { id: string } }>(`/api/attempts/start/${quiz.id}`, {
        method: 'POST',
      });
      setPrestart(null);
      navigate(`/quiz/${res.attempt.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ATTENDANCE_REQUIRED') {
        setPrestart(null);
        setAttendanceBlock(true);
        return;
      }
      toast.error(err instanceof ApiError ? err.message : 'Could not start quiz');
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
      <PageError message={q.error instanceof Error ? q.error.message : 'Could not load quizzes.'} />
    );
  }

  const quizzes = q.data?.quizzes ?? [];

  if (quizzes.length === 0) {
    return (
      <BrandEmptyState
        kicker="Arena ready"
        title="Your next challenge is coming"
        description="No quiz is scheduled right now. Stay sharp and return when the next BrainPulse goes live."
        icons={[Trophy, Swords, Flame]}
      />
    );
  }

  return (
    <PageShell>
      <div>
        <h1 className="font-display text-2xl font-bold">Quizzes</h1>
        <p className="text-sm text-muted-foreground">Pick a challenge to start or resume.</p>
      </div>
      <BrandBanner
        kicker="BrainPulses"
        title="Compete. Climb. Conquer."
        icons={[Trophy, Swords, Flame]}
      />

      <div className="grid gap-4 md:grid-cols-2">
        {quizzes.map((quiz) => {
          const inProgress = quiz.attempt?.status === 'in_progress';
          const canRetake = Boolean(quiz.reattemptAvailable) && !inProgress;
          const completed = quiz.attempt && !inProgress && !canRetake;
          const live = quiz.window === 'live';
          const showStart = canRetake || (live && !completed && !inProgress);

          return (
            <ActionCard
              key={quiz.id}
              icon={
                completed ? (
                  <CheckCircle2 />
                ) : live || inProgress || canRetake ? (
                  <Play />
                ) : (
                  <Clock />
                )
              }
              title={quiz.name}
              description={`${quiz.questionCount} questions · ${Math.round(quiz.durationSeconds / 60)} minutes`}
              badge={
                <Badge
                  variant={
                    canRetake
                      ? 'warning'
                      : live
                        ? 'success'
                        : quiz.window === 'upcoming'
                          ? 'default'
                          : 'secondary'
                  }
                  className={cn('shrink-0', live && !canRetake && 'live-pulse')}
                >
                  {canRetake
                    ? 'Re-attempt available'
                    : live
                      ? 'Live now'
                      : quiz.window === 'upcoming'
                        ? 'Upcoming'
                        : 'Ended'}
                </Badge>
              }
              footer={
                completed ? (
                  quiz.answersVisible ? (
                    <Button
                      className="w-full sm:w-auto"
                      variant="outline"
                      size="lg"
                      onClick={() => navigate(`/quiz/${quiz.attempt!.id}?review=1`)}
                    >
                      Review answers
                    </Button>
                  ) : (
                    <p className="w-full text-sm text-muted-foreground">
                      Completed · {quiz.attempt!.status.replace('_', ' ')}
                    </p>
                  )
                ) : inProgress ? (
                  <Button
                    className="w-full sm:w-auto"
                    variant="success"
                    size="lg"
                    onClick={() => void start(quiz)}
                  >
                    Resume
                  </Button>
                ) : showStart ? (
                  <Button
                    className="w-full sm:w-auto"
                    variant="success"
                    size="lg"
                    onClick={() => requestStart(quiz)}
                  >
                    {canRetake ? 'Retake quiz' : 'Start quiz'}
                  </Button>
                ) : quiz.window === 'upcoming' ? (
                  <p className="w-full text-sm text-muted-foreground">
                    Starts at {formatQuizStart(quiz.startsAt)}
                  </p>
                ) : (
                  <p className="w-full text-sm text-muted-foreground">This quiz has ended.</p>
                )
              }
            >
              <p className="text-sm text-muted-foreground">
                {formatQuizWindow(quiz.startsAt, quiz.endsAt)}
              </p>
            </ActionCard>
          );
        })}
      </div>

      <Dialog
        open={!!prestart}
        onOpenChange={(open) => {
          if (!open) setPrestart(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{prestart?.name}</DialogTitle>
            <DialogDescription>
              {prestart?.questionCount} questions ·{' '}
              {prestart ? Math.round(prestart.durationSeconds / 60) : 0} minutes
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 text-sm">
            <p className="font-medium">Rules</p>
            <ul className="flex flex-col gap-1 text-muted-foreground">
              <li>One attempt</li>
              <li>Questions may appear in random order</li>
              <li>Options may appear in random order</li>
              <li>Timer starts when you begin</li>
              <li>Closing the app does not stop the timer</li>
              <li>Your answers are saved automatically</li>
              {prestart && !prestart.allowPrevious ? (
                <li>
                  Once you move to the next question, your answer is final and you cannot return to
                  earlier questions.
                </li>
              ) : null}
            </ul>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPrestart(null)}>
              Go back
            </Button>
            <Button
              variant="success"
              disabled={!prestart || starting}
              onClick={() => prestart && void start(prestart)}
            >
              {starting ? <Spinner data-icon="inline-start" /> : null}
              Start quiz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={attendanceBlock}
        onOpenChange={setAttendanceBlock}
        title="Attendance required"
        description="You must mark today's attendance before starting the quiz. Scan the QR displayed in the hall, then return here."
        confirmLabel="Mark attendance"
        cancelLabel="Close"
        variant="warning"
        onConfirm={() => {
          setAttendanceBlock(false);
          navigate('/attendance');
        }}
      />
    </PageShell>
  );
}
