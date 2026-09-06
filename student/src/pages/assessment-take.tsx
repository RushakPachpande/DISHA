import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { EnneagramReport, type EnneagramResult } from '@/components/enneagram-report';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { QuizOption, QuizProgress, QuizTimer } from '@/components/quiz-kit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';
import { isSocketConnected, useSocketEvent } from '@/lib/socket';

type Question = {
  id: string;
  text: string;
  setKey: string;
  questionNo: number;
  answeredYes: boolean | null;
};

type Attempt = {
  id: string;
  status: string;
  complete: boolean;
  allowPrevious: boolean;
  deadlineAt: string;
  submittedAt: string | null;
  serverNow: string;
  remainingMs: number;
  assessmentName: string;
  studentName: string;
  resultVisible: boolean;
  result: EnneagramResult | null;
  questions: Question[];
};

export function AssessmentTakePage() {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [index, setIndex] = useState(0);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const expiryLock = useRef(false);
  const jumped = useRef(false);

  const q = useQuery({
    queryKey: ['assessment-attempt', attemptId],
    queryFn: () =>
      api<{ attempt: Attempt }>(`/api/assessments/attempts/${attemptId}`, {
        skipGlobalLoading: true,
      }),
    refetchInterval: () => (isSocketConnected() ? 60_000 : 30_000),
  });
  const attempt = q.data?.attempt;
  const refetch = q.refetch;

  useSocketEvent(
    'attempt:finalized',
    useCallback(
      (payload) => {
        if (payload.attemptId === attemptId) {
          toast.message('Assessment finalized');
          void refetch();
        }
      },
      [attemptId, refetch],
    ),
    Boolean(attemptId),
  );

  useEffect(() => {
    if (!attempt?.serverNow) return;
    setClockOffset(new Date(attempt.serverNow).getTime() - Date.now());
  }, [attempt?.serverNow]);

  useEffect(() => {
    if (!attempt || jumped.current || attempt.status !== 'in_progress') return;
    const firstUnanswered = attempt.questions.findIndex((row) => row.answeredYes == null);
    if (firstUnanswered >= 0) setIndex(firstUnanswered);
    jumped.current = true;
  }, [attempt]);

  useEffect(() => {
    if (!attempt?.deadlineAt || attempt.status !== 'in_progress') {
      setRemainingMs(null);
      return;
    }
    const tick = () => {
      const left = new Date(attempt.deadlineAt).getTime() - (Date.now() + clockOffset);
      setRemainingMs(left);
      if (left > 0 || expiryLock.current) return;
      expiryLock.current = true;
      void refetch()
        .then((res) => {
          if (res.data?.attempt.status === 'in_progress') expiryLock.current = false;
        })
        .catch(() => {
          expiryLock.current = false;
        });
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [attempt?.deadlineAt, attempt?.status, clockOffset, refetch]);

  const question = attempt?.questions[index];
  const timerLabel = useMemo(() => {
    if (remainingMs == null) return '--:--';
    const s = Math.max(0, Math.floor(remainingMs / 1000));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }, [remainingMs]);

  async function answer(answeredYes: boolean) {
    if (!attempt || !question || attempt.status !== 'in_progress') return;
    const previous = attempt;
    queryClient.setQueryData<{ attempt: Attempt }>(['assessment-attempt', attemptId], (old) => {
      if (!old) return old;
      return {
        ...old,
        attempt: {
          ...old.attempt,
          questions: old.attempt.questions.map((row) =>
            row.id === question.id ? { ...row, answeredYes } : row,
          ),
        },
      };
    });
    try {
      await api(`/api/assessments/attempts/${attempt.id}/responses/${question.id}`, {
        method: 'PUT',
        body: JSON.stringify({ answeredYes }),
        skipGlobalLoading: true,
      });
    } catch (err) {
      queryClient.setQueryData(['assessment-attempt', attemptId], { attempt: previous });
      toast.error(err instanceof ApiError ? err.message : 'Could not save answer');
    }
  }

  async function submit() {
    if (!attempt) return;
    setSubmitting(true);
    try {
      await api(`/api/assessments/attempts/${attempt.id}/submit`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['assessments-active'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      await refetch();
      setSubmitOpen(false);
      toast.success('Assessment submitted');
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'Could not submit. Check your answers and try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const answered = useMemo(
    () => attempt?.questions.filter((row) => row.answeredYes != null).length ?? 0,
    [attempt],
  );
  const allAnswered = Boolean(attempt && answered === attempt.questions.length);
  const currentAnswered = question?.answeredYes != null;
  const allowPrevious = Boolean(attempt?.allowPrevious);
  const canGoNext = allowPrevious || currentAnswered;

  if (q.isPending || !attempt) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (attempt.status !== 'in_progress') {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        {attempt.result ? (
          <EnneagramReport
            name={attempt.studentName}
            analyzedAt={attempt.submittedAt ? formatDisplayDate(attempt.submittedAt) : undefined}
            result={attempt.result}
          />
        ) : (
          <Card>
            <CardContent className="flex flex-col gap-3 pt-6">
              <h1 className="font-display text-2xl font-bold">
                {attempt.complete ? 'Assessment submitted' : 'Time ran out'}
              </h1>
              <p className="text-sm text-muted-foreground">
                {attempt.complete
                  ? `${attempt.assessmentName} is complete. Your report is not visible yet.`
                  : `You answered ${answered} of ${attempt.questions.length} statements. A report is created only when every statement is answered. Ask an admin for a re-attempt to continue or start over.`}
              </p>
            </CardContent>
          </Card>
        )}
        <Button variant="outline" onClick={() => navigate('/assessment')}>
          Back to assessments
        </Button>
      </div>
    );
  }

  const lastQuestion = index >= attempt.questions.length - 1;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-xl font-bold">{attempt.assessmentName}</h1>
        <QuizTimer label={timerLabel} remainingMs={remainingMs} />
      </div>
      <QuizProgress current={index + 1} total={attempt.questions.length} answered={answered} />
      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">{question?.setKey}</Badge>
            <Badge variant="outline">No. {question?.questionNo}</Badge>
          </div>
          <p className="text-lg font-medium">{question?.text}</p>
          <div className="flex flex-col gap-2">
            <QuizOption
              selected={question?.answeredYes === true}
              onSelect={() => void answer(true)}
            >
              Yes
            </QuizOption>
            <QuizOption
              selected={question?.answeredYes === false}
              onSelect={() => void answer(false)}
            >
              No
            </QuizOption>
          </div>
        </CardContent>
      </Card>
      <div className="flex items-center justify-between gap-2">
        {allowPrevious ? (
          <Button
            variant="outline"
            disabled={index === 0}
            onClick={() => setIndex((n) => Math.max(0, n - 1))}
          >
            Previous
          </Button>
        ) : (
          <span />
        )}
        {lastQuestion ? (
          <Button disabled={!allAnswered} onClick={() => setSubmitOpen(true)}>
            Submit
          </Button>
        ) : (
          <Button disabled={!canGoNext} onClick={() => setIndex((n) => n + 1)}>
            Next
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={submitOpen}
        onOpenChange={setSubmitOpen}
        title="Submit assessment?"
        description={`${answered} of ${attempt.questions.length} statements answered. You cannot change answers after submitting.`}
        confirmLabel="Submit"
        loading={submitting}
        onConfirm={() => void submit()}
      />
    </div>
  );
}
