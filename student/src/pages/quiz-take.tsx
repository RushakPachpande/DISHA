import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { api, ApiError, assetUrl } from '@/lib/api';
import { cn } from '@/lib/utils';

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

function timerTone(remainingMs: number | null) {
  if (remainingMs == null) {
    return { className: 'border-border bg-card', pulse: false };
  }
  if (remainingMs <= 2 * 60_000) {
    return {
      className: 'border-destructive bg-destructive/10 text-destructive',
      pulse: true,
    };
  }
  if (remainingMs <= 5 * 60_000) {
    return {
      className: 'border-warning bg-warning-muted text-warning-muted-foreground',
      pulse: true,
    };
  }
  return { className: 'border-border bg-card', pulse: false };
}

export function QuizTakePage() {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [submitOpen, setSubmitOpen] = useState(false);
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
  const tone = timerTone(remainingMs);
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
    try {
      await api(`/api/attempts/${attempt.id}/submit`, { method: 'POST' });
      await refetch();
      setSubmitOpen(false);
      toast.success('Quiz completed');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Submit failed');
    }
  }

  const answered = useMemo(
    () => attempt?.questions.filter((x) => x.selectedOptionIds.length > 0).length ?? 0,
    [attempt],
  );

  if (!attempt) return <p className="text-sm text-muted-foreground">Loading quiz…</p>;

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
          <h1 className="text-xl font-semibold">Quiz completed</h1>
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
                <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold">{pct}%</span>
              </div>
              <p className="text-lg font-medium">
                Score: {attempt.score} / {attempt.maxScore}
              </p>
            </>
          ) : (
            <p className="text-sm">Score visibility is controlled by the administrator.</p>
          )}
          <Button onClick={() => navigate('/quiz')}>Back</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex select-none flex-col gap-4" onCopy={(e) => e.preventDefault()}>
      <div
        className={cn(
          'sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm font-semibold',
          tone.className,
          tone.pulse && 'animate-pulse',
        )}
      >
        <div className="min-w-0">
          <p className="truncate">{attempt.quizName}</p>
          <p className="text-xs font-normal opacity-80">
            Q {index + 1}/{attempt.questions.length} · {answered}/{attempt.questions.length} answered
          </p>
        </div>
        <p className="tabular-nums">{timerLabel}</p>
      </div>
      {question ? (
        <Card>
          <CardContent className="flex flex-col gap-3 pt-6">
            <p className="text-xs text-muted-foreground">
              Question {index + 1} of {attempt.questions.length}
            </p>
            <p className="font-medium">{question.text}</p>
            {question.imagePath ? (
              <img src={assetUrl(question.imagePath) ?? ''} alt="" className="rounded-lg" />
            ) : null}
            <div className="flex flex-col gap-2">
              {question.options.map((o) => {
                const on = question.selectedOptionIds.includes(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => void toggle(o.id)}
                    className={cn(
                      'rounded-lg border px-3 py-3 text-left text-sm',
                      on ? 'border-brand-green bg-brand-green/10' : 'hover:border-primary/30',
                    )}
                  >
                    {o.imagePath ? (
                      <img
                        src={assetUrl(o.imagePath) ?? ''}
                        alt=""
                        className="mb-2 max-h-32 rounded object-contain"
                      />
                    ) : null}
                    {o.text}
                  </button>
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
        confirmLabel="Submit quiz"
        variant="warning"
        onConfirm={() => void submit()}
      />
    </div>
  );
}
