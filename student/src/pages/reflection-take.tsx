import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { PageError } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';
import { formatDisplayQuizWindow } from '@/lib/format-datetime';

type Question = {
  id: string;
  text: string;
  orderIndex: number;
  required: boolean;
  answer: string;
};

type ReflectionDetail = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  window: 'upcoming' | 'live' | 'ended';
  submitted: boolean;
  submittedAt: string | null;
  questions: Question[];
};

export function ReflectionTakePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ['reflection', id],
    enabled: Boolean(id),
    queryFn: () => api<{ reflection: ReflectionDetail }>(`/api/reflections/${id}`),
  });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const reflection = q.data?.reflection;

  useEffect(() => {
    if (!reflection) return;
    setAnswers(Object.fromEntries(reflection.questions.map((question) => [question.id, question.answer ?? ''])));
  }, [reflection]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!id || !reflection) return;
    const missing = reflection.questions.filter((question) => question.required && !answers[question.id]?.trim());
    if (missing.length) {
      toast.error('Answer all required questions');
      return;
    }
    setBusy(true);
    try {
      await api(`/api/reflections/${id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: reflection.questions.map((question) => ({
            questionId: question.id,
            text: answers[question.id] ?? '',
          })),
        }),
      });
      toast.success('Reflection submitted');
      navigate('/reflection');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not submit reflection');
    } finally {
      setBusy(false);
    }
  }

  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError || !reflection) {
    return <PageError message={q.error instanceof Error ? q.error.message : 'Could not load this reflection.'} />;
  }

  const readOnly = reflection.submitted || reflection.window !== 'live';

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
        <p className="text-sm text-muted-foreground">{formatDisplayQuizWindow(reflection.startsAt, reflection.endsAt)}</p>
      </div>

      {reflection.window === 'upcoming' ? (
        <p className="text-sm text-muted-foreground">This reflection is not open yet.</p>
      ) : reflection.questions.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {reflection.window === 'ended' ? 'This reflection has ended.' : 'No questions are available.'}
        </p>
      ) : (
        <form className="flex flex-col gap-5" onSubmit={onSubmit}>
          {reflection.questions.map((question, index) => (
            <Field key={question.id}>
              <FieldLabel htmlFor={question.id}>
                {index + 1}. {question.text}
                {question.required ? <span className="text-destructive"> *</span> : null}
              </FieldLabel>
              <Textarea
                id={question.id}
                value={answers[question.id] ?? ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))}
                rows={4}
                maxLength={4000}
                required={question.required && !readOnly}
                readOnly={readOnly}
                disabled={readOnly}
              />
            </Field>
          ))}
          {readOnly ? (
            <p className="text-sm text-muted-foreground">
              {reflection.submitted ? 'You have already submitted this reflection.' : 'This reflection is no longer open.'}
            </p>
          ) : (
            <Button type="submit" size="lg" disabled={busy}>
              {busy ? <Spinner data-icon="inline-start" /> : null}
              Submit reflection
            </Button>
          )}
        </form>
      )}
    </div>
  );
}
