import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageBack } from '@/components/page-back';
import { QuizOption, QuizProgress, QuizTimer } from '@/components/quiz-kit';
import { optionReviewState } from '@/lib/quiz-utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError, assetUrl } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { isSocketConnected, useSocketEvent } from '@/lib/socket';

type Question = {
  id: string;
  type: string;
  text: string;
  imagePath: string | null;
  options: { id: string; text: string; isCorrect?: boolean }[];
  selectedOptionIds: string[];
  isCorrect?: boolean | null;
};

type Attempt = {
  id: string;
  status: string;
  deadlineAt: string;
  serverNow: string;
  remainingMs: number;
  questions: Question[];
  score: number | null;
  maxScore: number;
  scoreVisible: boolean;
  answersVisible: boolean;
  allowPrevious: boolean;
  quizName: string;
};

function questionStatusLabel(question: Question) {
  if (question.selectedOptionIds.length === 0)
    return { label: 'Unanswered', variant: 'secondary' as const };
  if (question.isCorrect === true) return { label: 'Correct', variant: 'success' as const };
  if (question.isCorrect === false) return { label: 'Incorrect', variant: 'warning' as const };
  return { label: 'Answered', variant: 'default' as const };
}

export function QuizTakePage() {
  const { attemptId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { features } = useAuth();
  const queryClient = useQueryClient();
  const [index, setIndex] = useState(0);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showReview, setShowReview] = useState(() => searchParams.get('review') === '1');
  const [reviewFromSummary, setReviewFromSummary] = useState(false);
  const expiryLock = useRef(false);

  const q = useQuery({
    queryKey: ['attempt', attemptId],
    queryFn: () =>
      api<{ attempt: Attempt }>(`/api/attempts/${attemptId}`, { skipGlobalLoading: true }),
    refetchInterval: () => (isSocketConnected() ? 60_000 : 30_000),
  });
  const attempt = q.data?.attempt;
  const refetch = q.refetch;

  useSocketEvent(
    'attempt:finalized',
    useCallback(
      (payload) => {
        if (payload.attemptId === attemptId) {
          toast.message('Attempt finalized');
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
          if (res.data?.attempt.status === 'in_progress') {
            expiryLock.current = false;
          }
        })
        .catch(() => {
          expiryLock.current = false;
        });
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [attempt?.deadlineAt, attempt?.status, clockOffset, refetch]);

  const attemptStatus = attempt?.status;
  useEffect(() => {
    if (!attemptStatus || attemptStatus === 'in_progress') return;
    void queryClient.invalidateQueries({ queryKey: ['lb'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  }, [attemptStatus, queryClient]);

  useEffect(() => {
    if (!attempt || attempt.status === 'in_progress') return;
    if (searchParams.get('review') === '1' && attempt.answersVisible) {
      setShowReview(true);
    }
  }, [attempt, searchParams]);

  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return;
    const onVis = () => {
      if (document.hidden) toast.warning('Leaving the quiz is monitored.');
    };
    document.addEventListener('visibilitychange', onVis);
    const prevent = (e: Event) => e.preventDefault();
    document.addEventListener('copy', prevent);
    document.addEventListener('cut', prevent);
    document.addEventListener('paste', prevent);
    document.addEventListener('contextmenu', prevent);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('copy', prevent);
      document.removeEventListener('cut', prevent);
      document.removeEventListener('paste', prevent);
      document.removeEventListener('contextmenu', prevent);
    };
  }, [attempt?.status, attempt]);

  const question = attempt?.questions[index];
  const allowPrevious = Boolean(attempt?.allowPrevious);
  const currentAnswered = Boolean(question && question.selectedOptionIds.length > 0);
  const canGoNext = allowPrevious || currentAnswered;
  const timerLabel = useMemo(() => {
    if (remainingMs == null) return '--:--';
    const s = Math.max(0, Math.floor(remainingMs / 1000));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }, [remainingMs]);

  async function toggle(optionId: string) {
    if (!attempt || !question || attempt.status !== 'in_progress') return;
    const multi = question.type === 'multiple_mcq';
    const next = multi
      ? question.selectedOptionIds.includes(optionId)
        ? question.selectedOptionIds.filter((id) => id !== optionId)
        : [...question.selectedOptionIds, optionId]
      : [optionId];
    const previous = attempt;
    queryClient.setQueryData<{ attempt: Attempt }>(['attempt', attemptId], (old) => {
      if (!old) return old;
      return {
        ...old,
        attempt: {
          ...old.attempt,
          questions: old.attempt.questions.map((row) =>
            row.id === question.id ? { ...row, selectedOptionIds: next } : row,
          ),
        },
      };
    });
    try {
      await api(`/api/attempts/${attempt.id}/responses/${question.id}`, {
        method: 'PUT',
        body: JSON.stringify({ selectedOptionIds: next }),
        skipGlobalLoading: true,
      });
    } catch (err) {
      queryClient.setQueryData(['attempt', attemptId], { attempt: previous });
      toast.error(err instanceof ApiError ? err.message : 'Could not save answer');
    }
  }

  async function submit() {
    if (!attempt) return;
    setSubmitting(true);
    try {
      await api(`/api/attempts/${attempt.id}/submit`, { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['lb'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      await refetch();
      setSubmitOpen(false);
      toast.success('Quiz completed');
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

  function openReview() {
    setReviewFromSummary(true);
    setShowReview(true);
    setSearchParams({ review: '1' }, { replace: true });
  }

  function closeReview() {
    setShowReview(false);
    setReviewFromSummary(false);
    setSearchParams({}, { replace: true });
  }

  const answered = useMemo(
    () => attempt?.questions.filter((x) => x.selectedOptionIds.length > 0).length ?? 0,
    [attempt],
  );

  if (q.isPending || !attempt) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (attempt.status !== 'in_progress') {
    if (showReview && attempt.answersVisible) {
      return (
        <div className="mx-auto flex max-w-2xl flex-col gap-4">
          <PageBack fallbackTo="/quiz" />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="font-display text-2xl font-bold">Review answers</h1>
              <p className="text-sm text-muted-foreground">{attempt.quizName}</p>
            </div>
            {reviewFromSummary ? (
              <Button variant="outline" onClick={closeReview}>
                Back to summary
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-brand-green" />
              Correct pick
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-destructive" />
              Wrong pick
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full border-2 border-dashed border-brand-green bg-brand-green/20" />
              Correct answer missed
            </span>
          </div>
          <div className="flex flex-col gap-4">
            {attempt.questions.map((qItem, questionIndex) => {
              const status = questionStatusLabel(qItem);
              return (
                <Card key={qItem.id}>
                  <CardContent className="flex flex-col gap-4 pt-6">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-display text-lg font-semibold">
                        {questionIndex + 1}. {qItem.text}
                      </p>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </div>
                    {qItem.imagePath ? (
                      <img src={assetUrl(qItem.imagePath) ?? ''} alt="" className="rounded-lg" />
                    ) : null}
                    <div className="flex flex-col gap-2">
                      {qItem.options.map((option) => (
                        <QuizOption
                          key={option.id}
                          mode="review"
                          selected={qItem.selectedOptionIds.includes(option.id)}
                          reviewState={optionReviewState(option, qItem.selectedOptionIds)}
                        >
                          {option.text}
                        </QuizOption>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button size="lg" variant="outline" onClick={() => navigate('/quiz')}>
              All quizzes
            </Button>
            <Button size="lg" variant="outline" onClick={() => navigate('/')}>
              Back to Home
            </Button>
          </div>
        </div>
      );
    }

    const pct =
      attempt.scoreVisible && attempt.score != null && attempt.maxScore > 0
        ? Math.round((attempt.score / attempt.maxScore) * 100)
        : null;
    const radius = 36;
    const circ = 2 * Math.PI * radius;
    return (
      <Card className="mx-auto max-w-lg">
        <CardContent className="flex flex-col items-center gap-3 pt-6 text-center">
          <h1 className="font-display text-2xl font-bold">Quiz completed</h1>
          <p className="text-sm text-muted-foreground">
            {attempt.quizName} · {attempt.status.replace('_', ' ')}
          </p>
          {pct != null ? (
            <>
              <div className="relative size-28">
                <svg viewBox="0 0 88 88" className="size-28 -rotate-90">
                  <circle
                    cx="44"
                    cy="44"
                    r={radius}
                    fill="none"
                    className="stroke-muted"
                    strokeWidth="8"
                  />
                  <circle
                    cx="44"
                    cy="44"
                    r={radius}
                    fill="none"
                    className="stroke-brand-green"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={circ - (pct / 100) * circ}
                  />
                </svg>
                <span className="font-display absolute inset-0 flex items-center justify-center text-xl font-extrabold">
                  {pct}%
                </span>
              </div>
              <p className="text-lg font-medium">
                Score: {attempt.score} / {attempt.maxScore}
              </p>
            </>
          ) : (
            <p className="text-sm">
              Your attempt has been recorded. Rankings update as soon as you submit — refresh the
              leaderboard to see your place.
            </p>
          )}
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
            {attempt.answersVisible ? (
              <Button size="lg" onClick={openReview}>
                Review answers
              </Button>
            ) : null}
            <Button size="lg" variant="outline" onClick={() => navigate('/')}>
              Back to Home
            </Button>
            {features.leaderboardEnabled ? (
              <Button
                size="lg"
                variant={attempt.answersVisible ? 'outline' : 'default'}
                onClick={() => navigate('/leaderboard')}
              >
                View leaderboard
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex select-none flex-col gap-4" onCopy={(e) => e.preventDefault()}>
      <div className="sticky top-0 z-10 flex flex-col gap-3 rounded-xl border bg-card/95 px-4 py-3 shadow-card backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate font-medium">{attempt.quizName}</p>
          <QuizTimer label={timerLabel} remainingMs={remainingMs} />
        </div>
        <QuizProgress current={index + 1} total={attempt.questions.length} answered={answered} />
      </div>
      {question ? (
        <Card>
          <CardContent className="flex flex-col gap-4 pt-6">
            <p className="font-display text-xl font-semibold">{question.text}</p>
            {question.imagePath ? (
              <img src={assetUrl(question.imagePath) ?? ''} alt="" className="rounded-lg" />
            ) : null}
            <div className="flex flex-col gap-2">
              {question.options.map((o) => {
                const on = question.selectedOptionIds.includes(o.id);
                return (
                  <QuizOption key={o.id} selected={on} onSelect={() => void toggle(o.id)}>
                    {o.text}
                  </QuizOption>
                );
              })}
            </div>
            <div className="flex justify-between gap-2">
              {allowPrevious ? (
                <Button
                  variant="outline"
                  disabled={index === 0}
                  onClick={() => setIndex((i) => i - 1)}
                >
                  Previous
                </Button>
              ) : (
                <span />
              )}
              {index < attempt.questions.length - 1 ? (
                <Button disabled={!canGoNext} onClick={() => setIndex((i) => i + 1)}>
                  Next
                </Button>
              ) : (
                <Button onClick={() => setSubmitOpen(true)}>Submit</Button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}
      <ConfirmDialog
        open={submitOpen}
        onOpenChange={setSubmitOpen}
        title="Submit quiz?"
        description="You cannot change answers after submitting. Unanswered questions will be scored as incorrect."
        confirmLabel={submitting ? 'Submitting…' : 'Submit quiz'}
        variant="warning"
        loading={submitting}
        onConfirm={() => void submit()}
      />
    </div>
  );
}
