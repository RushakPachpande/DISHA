import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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

export function ReflectionTakePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['reflection', id],
    enabled: Boolean(id),
    queryFn: () => api<{ reflection: ReflectionDetail }>(`/api/reflections/${id}`),
  });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const reflection = q.data?.reflection;
  const unanswered = reflection?.questions.filter((question) => !question.submitted) ?? [];
  const current = unanswered[0];
  const readOnly = Boolean(reflection && (reflection.completed || reflection.window !== 'live'));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!id || !reflection || !current) return;
    if (current.required && !draft.trim()) {
      toast.error('Answer this required question');
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ completed: boolean }>(`/api/reflections/${id}/questions/${current.id}/answer`, {
        method: 'POST',
        body: JSON.stringify({ text: draft }),
      });
      setDraft('');
      await qc.invalidateQueries({ queryKey: ['reflection', id] });
      await qc.invalidateQueries({ queryKey: ['reflections-active'] });
      if (result.completed) {
        toast.success('Reflection submitted');
        navigate('/reflection');
        return;
      }
      toast.success('Answer submitted');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not submit answer');
    } finally {
      setBusy(false);
    }
  }

  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError || !reflection) {
    return <PageError message={q.error instanceof Error ? q.error.message : 'Could not load this reflection.'} />;
  }

  const currentIndex = current ? reflection.questions.findIndex((question) => question.id === current.id) : -1;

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
      ) : readOnly ? (
        <div className="flex flex-col gap-5">
          {reflection.questions.map((question, index) => (
            <Field key={question.id}>
              <FieldLabel>
                {index + 1}. {question.text}
              </FieldLabel>
              <Textarea value={question.answer} rows={4} readOnly disabled />
            </Field>
          ))}
          <p className="text-sm text-muted-foreground">
            {reflection.completed ? 'You have already submitted this reflection.' : 'This reflection is no longer open.'}
          </p>
        </div>
      ) : current ? (
        <form className="flex flex-col gap-5" onSubmit={onSubmit}>
          <p className="text-sm text-muted-foreground">
            Question {currentIndex + 1} of {reflection.questions.length}
          </p>
          <Field>
            <FieldLabel htmlFor={current.id}>
              {current.text}
              {current.required ? <span className="text-destructive"> *</span> : null}
            </FieldLabel>
            <Textarea
              id={current.id}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={6}
              maxLength={4000}
              required={current.required}
            />
          </Field>
          <Button type="submit" size="lg" disabled={busy}>
            {busy ? <Spinner data-icon="inline-start" /> : null}
            Submit answer
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">You have already submitted this reflection.</p>
      )}
    </div>
  );
}
