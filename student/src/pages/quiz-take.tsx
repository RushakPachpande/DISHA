import { useEffect, useMemo, useState } from 'react';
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

export function QuizTakePage() {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [submitOpen, setSubmitOpen] = useState(false);

  const q = useQuery({
    queryKey: ['attempt', attemptId],
    queryFn: () => api<{ attempt: Attempt }>(`/api/attempts/${attemptId}`),
    refetchInterval: 30_000,
  });
  const attempt = q.data?.attempt;

  useEffect(() => {
    if (!attempt) return;
    setRemaining(attempt.remainingMs);
    const t = setInterval(() => {
      setRemaining((ms) => Math.max(0, ms - 1000));
    }, 1000);
    return () => clearInterval(t);
  }, [attempt?.deadlineAt, attempt?.remainingMs]);

  useEffect(() => {
    if (remaining === 0 && attempt?.status === 'in_progress') {
      void api(`/api/attempts/${attempt.id}/submit`, { method: 'POST' })
        .then(() => q.refetch())
        .catch(() => undefined);
    }
  }, [remaining, attempt?.id, attempt?.status, q]);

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
  const mm = Math.floor(remaining / 60000);
  const ss = Math.floor((remaining % 60000) / 1000);
  const warn = remaining <= 2 * 60 * 1000;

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
      await q.refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save answer');
    }
  }

  async function submit() {
    if (!attempt) return;
    try {
      await api(`/api/attempts/${attempt.id}/submit`, { method: 'POST' });
      await q.refetch();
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
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 pt-6">
          <h1 className="text-xl font-semibold">Quiz completed</h1>
          <p className="text-sm text-muted-foreground">{attempt.quizName} · {attempt.status.replace('_', ' ')}</p>
          {attempt.scoreVisible && attempt.score != null ? (
            <p className="text-lg font-medium">Score: {attempt.score} / {attempt.maxScore}</p>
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
      <div className={cn('sticky top-0 z-10 rounded-lg border bg-card px-3 py-2 text-sm font-semibold', warn && 'text-destructive')}>
        {mm}:{String(ss).padStart(2, '0')} remaining · {answered}/{attempt.questions.length} answered
      </div>
      {question ? (
        <Card>
          <CardContent className="flex flex-col gap-3 pt-6">
            <p className="text-xs text-muted-foreground">Question {index + 1} of {attempt.questions.length}</p>
            <p className="font-medium">{question.text}</p>
            {question.imagePath ? <img src={assetUrl(question.imagePath) ?? ''} alt="" className="rounded-lg" /> : null}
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
                    {o.text}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-between gap-2">
              <Button variant="outline" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>Previous</Button>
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
