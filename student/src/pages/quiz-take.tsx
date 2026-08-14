import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { QuizOption, QuizProgress, QuizTimer } from '@/components/quiz-kit';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError, assetUrl } from '@/lib/api';

type Question = {
  id: string;
  type: string;
  text: string;
  imagePath: string | null;
  options: { id: string; text: string; imagePath: string | null }[];
  selectedOptionIds: string[];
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
  quizName: string;
};

export function QuizTakePage() {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [index, setIndex] = useState(0);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const expiryLock = useRef(false);

  const q = useQuery({
    queryKey: ['attempt', attemptId],
    queryFn: () => api<{ attempt: Attempt }>(`/api/attempts/${attemptId}`),
    refetchInterval: 30_000,
  });
  const attempt = q.data?.attempt;
  const refetch = q.refetch;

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
  }, []);

  const question = attempt?.questions[index];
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
    try {
      await api(`/api/attempts/${attempt.id}/responses/${question.id}`, {
        method: 'PUT',
        body: JSON.stringify({ selectedOptionIds: next }),
      });
      await refetch();
    } catch (err) {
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
      toast.error(err instanceof ApiError ? err.message : 'Submit failed');
    } finally {
      setSubmitting(false);
    }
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
                  <circle cx="44" cy="44" r={radius} fill="none" className="stroke-muted" strokeWidth="8" />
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
              Your attempt has been recorded. Rankings update as soon as you submit — refresh the leaderboard to see
              your place.
            </p>
          )}
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
            <Button size="lg" variant="outline" onClick={() => navigate('/')}>
              Back to Home
            </Button>
            <Button size="lg" onClick={() => navigate('/leaderboard')}>
              View leaderboard
            </Button>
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
                    {o.imagePath ? (
                      <img
                        src={assetUrl(o.imagePath) ?? ''}
                        alt=""
                        className="mb-2 max-h-32 rounded object-contain"
                      />
                    ) : null}
                    {o.text}
                  </QuizOption>
                );
              })}
            </div>
            <div className="flex justify-between gap-2">
              <Button variant="outline" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
                Previous
              </Button>
              {index < attempt.questions.length - 1 ? (
                <Button onClick={() => setIndex((i) => i + 1)}>Next</Button>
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
