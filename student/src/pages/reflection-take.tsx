import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageError } from '@/components/page-state';
import { QuizProgress } from '@/components/quiz-kit';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { formatDisplayQuizWindow } from '@/lib/format-datetime';
import {
  clearReflectionDrafts,
  loadReflectionDrafts,
  saveReflectionDrafts,
} from '@/lib/reflection-drafts';

type Question = {
  id: string;
  text: string;
  orderIndex: number;
  required: boolean;
  answer: string;
  submitted: boolean;
};

type ReflectionDetail = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  window: 'upcoming' | 'live' | 'ended';
  submitted: boolean;
  completed: boolean;
  submittedAt: string | null;
  answeredQuestionIds: string[];
  questions: Question[];
};

function mergeDrafts(questions: Question[], stored: Record<string, string>) {
  const next: Record<string, string> = {};
  for (const question of questions) {
    if (question.submitted) {
      next[question.id] = question.answer;
    } else {
      next[question.id] = stored[question.id] ?? '';
    }
  }
  return next;
}

export function ReflectionTakePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const studentId = user?.role === 'student' ? user.id : null;
  const q = useQuery({
    queryKey: ['reflection', id],
    enabled: Boolean(id),
    queryFn: () => api<{ reflection: ReflectionDetail }>(`/api/reflections/${id}`),
  });
  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const reflection = q.data?.reflection;
  const readOnly = Boolean(reflection && (reflection.completed || reflection.window !== 'live'));

  useEffect(() => {
    if (!reflection || !studentId || readOnly) return;
    setDrafts(mergeDrafts(reflection.questions, loadReflectionDrafts(studentId, reflection.id)));
    setIndex(0);
    setHydrated(true);
  }, [reflection, studentId, readOnly]);

  useEffect(() => {
    if (!hydrated || !studentId || !reflection || readOnly) return;
    const persistable: Record<string, string> = {};
    for (const question of reflection.questions) {
      if (!question.submitted) persistable[question.id] = drafts[question.id] ?? '';
    }
    saveReflectionDrafts(studentId, reflection.id, persistable);
  }, [drafts, hydrated, studentId, reflection, readOnly]);

  const current = reflection?.questions[index];
  const answeredCount = useMemo(() => {
    if (!reflection) return 0;
    return reflection.questions.filter((question) => {
      const text = question.submitted ? question.answer : (drafts[question.id] ?? '');
      return text.trim().length > 0;
    }).length;
  }, [drafts, reflection]);
  const requiredReady = useMemo(() => {
    if (!reflection) return false;
    return reflection.questions.every((question) => {
      if (!question.required) return true;
      const text = question.submitted ? question.answer : (drafts[question.id] ?? '');
      return text.trim().length > 0;
    });
  }, [drafts, reflection]);

  const currentText = current
    ? current.submitted
      ? current.answer
      : (drafts[current.id] ?? '')
    : '';
  const canAdvance = !current?.required || currentText.trim().length > 0;
  const lastQuestion = Boolean(reflection && index === reflection.questions.length - 1);

  function onChangeDraft(value: string) {
    if (!current || current.submitted) return;
    setDrafts((prev) => ({ ...prev, [current.id]: value }));
  }

  async function onConfirmSubmit() {
    if (!id || !reflection || !studentId) return;
    setBusy(true);
    try {
      await api(`/api/reflections/${id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: reflection.questions.map((question) => ({
            questionId: question.id,
            text: question.submitted ? question.answer : (drafts[question.id] ?? ''),
          })),
        }),
      });
      clearReflectionDrafts(studentId, reflection.id);
      await qc.invalidateQueries({ queryKey: ['reflection', id] });
      await qc.invalidateQueries({ queryKey: ['reflections-active'] });
      toast.success('Reflection submitted');
      setConfirmOpen(false);
      navigate('/reflection');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not submit reflection');
    } finally {
      setBusy(false);
    }
  }

  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError || !reflection) {
    return (
      <PageError
        message={q.error instanceof Error ? q.error.message : 'Could not load this reflection.'}
      />
    );
  }

  return (
    <div className="enter-up mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div>
        <Button variant="ghost" size="sm" asChild className="-ml-2 mb-2">
          <Link to="/reflection">
            <ArrowLeft />
            All reflections
          </Link>
        </Button>
        <h1 className="font-display text-2xl font-bold">{reflection.title}</h1>
        <p className="text-sm text-muted-foreground">
          {formatDisplayQuizWindow(reflection.startsAt, reflection.endsAt)}
        </p>
      </div>

      {reflection.window === 'upcoming' ? (
        <p className="text-sm text-muted-foreground">This reflection is not open yet.</p>
      ) : reflection.questions.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {reflection.window === 'ended'
            ? 'This reflection has ended.'
            : 'No questions are available.'}
        </p>
      ) : readOnly ? (
        <div className="flex flex-col gap-5">
          {reflection.questions.map((question, questionIndex) => (
            <Field key={question.id}>
              <FieldLabel>
                {questionIndex + 1}. {question.text}
              </FieldLabel>
              <Textarea value={question.answer} rows={4} readOnly disabled />
            </Field>
          ))}
          <p className="text-sm text-muted-foreground">
            {reflection.completed
              ? 'You have already submitted this reflection.'
              : 'This reflection is no longer open.'}
          </p>
        </div>
      ) : current ? (
        <div className="flex flex-col gap-5">
          <QuizProgress
            current={index + 1}
            total={reflection.questions.length}
            answered={answeredCount}
          />
          <Field>
            <FieldLabel htmlFor={current.id}>
              {current.text}
              {current.required ? <span className="text-destructive"> *</span> : null}
            </FieldLabel>
            <Textarea
              id={current.id}
              value={currentText}
              onChange={(e) => onChangeDraft(e.target.value)}
              rows={6}
              maxLength={4000}
              required={current.required}
              readOnly={current.submitted}
              disabled={current.submitted}
            />
            {current.submitted ? (
              <p className="text-sm text-muted-foreground">
                This answer was already saved and cannot be changed.
              </p>
            ) : null}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={index === 0}
              onClick={() => setIndex((n) => n - 1)}
            >
              Back
            </Button>
            {lastQuestion ? (
              <Button
                type="button"
                size="lg"
                disabled={!requiredReady || busy}
                onClick={() => setConfirmOpen(true)}
              >
                {busy ? <Spinner data-icon="inline-start" /> : null}
                Submit
              </Button>
            ) : (
              <Button
                type="button"
                size="lg"
                disabled={!canAdvance}
                onClick={() => setIndex((n) => n + 1)}
              >
                Next
              </Button>
            )}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">You have already submitted this reflection.</p>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Submit this reflection?"
        variant="warning"
        confirmLabel="Submit answers"
        loading={busy}
        description={
          <span>
            Submitting is final. You will not be able to edit these answers later. The reflection
            must still be open when you submit — if the time window has closed, your answers will
            not be saved. Make sure every required question is complete before you continue.
          </span>
        }
        onConfirm={onConfirmSubmit}
      />
    </div>
  );
}
