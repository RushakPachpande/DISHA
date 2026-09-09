import { useState } from 'react';
import { PageHeader, PageShell } from '@/components/page-shell';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  ListOrdered,
  Play,
  Swords,
  Timer,
  Trophy,
} from 'lucide-react';
import { toast } from 'sonner';
import { ActionCard, ActionCardStat } from '@/components/action-cards';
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
import { requestLocationFix } from '@/lib/attendance-permissions';
import {
  formatDisplayDate,
  formatDisplayDateTime,
  formatDisplayTimeRange,
} from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

type QuizRow = {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  durationSeconds: number;
  requireAttendance: boolean;
  requireGeofence: boolean;
  allowPrevious: boolean;
  answersVisible: boolean;
  window: 'upcoming' | 'live' | 'ended';
  questionCount: number;
  attempt: { id: string; status: string; score: number | null } | null;
  reattemptAvailable?: boolean;
};

function locationFixErrorMessage(status: string) {
  if (status === 'permission-denied') {
    return 'Location permission is required to start this quiz on campus.';
  }
  if (status === 'unsupported') {
    return 'Location is not supported on this device. Use a browser that supports GPS.';
  }
  if (status === 'services-off') {
    return 'Turn on location services, then try again.';
  }
  if (status === 'timeout') {
    return 'Could not get your location in time. Move outdoors or closer to a window and try again.';
  }
  return 'Could not get your location. Try again.';
}

function formatQuizStart(startsAt: string) {
  return formatDisplayDateTime(startsAt).replace(' - ', ' | ');
}

function quizAccent(args: {
  completed: boolean;
  live: boolean;
  inProgress: boolean;
  canRetake: boolean;
}) {
  if (args.inProgress || args.canRetake) return 'warning' as const;
  if (args.live && !args.completed) return 'success' as const;
  return 'muted' as const;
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
  const attendanceContextQ = useQuery({
    queryKey: ['attendance-context'],
    queryFn: () =>
      api<{
        markMode?: 'qr' | 'check_in' | null;
        session?: { markMode?: 'qr' | 'check_in' } | null;
      }>('/api/attendance/context'),
  });

  const attendanceMarkedToday = q.data?.attendanceMarkedToday ?? false;
  const isCheckIn =
    attendanceContextQ.data?.markMode === 'check_in' ||
    attendanceContextQ.data?.session?.markMode === 'check_in';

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
      let body: { latitude: number; longitude: number; accuracy: number } | undefined;
      if (quiz.requireGeofence) {
        const loc = await requestLocationFix();
        if (loc.status !== 'granted') {
          toast.error(locationFixErrorMessage(loc.status));
          return;
        }
        body = {
          latitude: loc.position.latitude,
          longitude: loc.position.longitude,
          accuracy: loc.position.accuracy,
        };
      }
      const res = await api<{ attempt: { id: string } }>(`/api/attempts/start/${quiz.id}`, {
        method: 'POST',
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      setPrestart(null);
      navigate(`/quiz/${res.attempt.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ATTENDANCE_REQUIRED') {
        setPrestart(null);
        setAttendanceBlock(true);
        return;
      }
      if (
        err instanceof ApiError &&
        (err.code === 'OUTSIDE_GEOFENCE' || err.code === 'LOCATION_REQUIRED')
      ) {
        toast.error(err.message);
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
      <PageHeader
        kicker="BrainPulses"
        title="Quizzes"
        description="Pick a challenge to start or resume."
      />
      <BrandBanner
        kicker="Compete"
        title="Climb the ranks. Own the day."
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
              accent={quizAccent({ completed: Boolean(completed), live, inProgress, canRetake })}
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
              <div className="grid grid-cols-2 gap-2">
                <ActionCardStat
                  label="Questions"
                  icon={<ListOrdered />}
                  value={quiz.questionCount}
                />
                <ActionCardStat
                  label="Duration"
                  icon={<Timer />}
                  value={`${Math.round(quiz.durationSeconds / 60)} min`}
                />
                <ActionCardStat
                  label="Date"
                  icon={<Calendar />}
                  value={formatDisplayDate(quiz.startsAt)}
                />
                <ActionCardStat
                  label="Window"
                  icon={<Clock />}
                  value={formatDisplayTimeRange(quiz.startsAt, quiz.endsAt)}
                />
              </div>
              {quiz.requireGeofence && !completed ? (
                <p className="mt-2 text-xs text-muted-foreground">Campus location required</p>
              ) : null}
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
              {prestart?.requireGeofence ? (
                <li>You must be inside the campus area to start. Your location will be checked.</li>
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
        description={
          isCheckIn
            ? "You must mark today's attendance before starting the quiz. Check in at the venue, then return here."
            : "You must mark today's attendance before starting the quiz. Scan the QR displayed in the hall, then return here."
        }
        confirmLabel={isCheckIn ? 'Check in' : 'Scan QR'}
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
