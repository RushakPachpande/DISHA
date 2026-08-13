import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, ApiError } from '@/lib/api';

type QuizRow = {
  id: string;
  name: string;
  startsAt: string;
  startCutoffAt: string;
  durationSeconds: number;
  window: 'upcoming' | 'live' | 'ended';
  questionCount: number;
  attempt: { id: string; status: string; score: number | null } | null;
};

export function QuizListPage() {
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ['quizzes-active'],
    queryFn: () => api<{ quizzes: QuizRow[] }>('/api/quizzes/active'),
  });

  async function start(quiz: QuizRow) {
    try {
      if (quiz.attempt?.status === 'in_progress') {
        navigate(`/quiz/${quiz.attempt.id}`);
        return;
      }
      const res = await api<{ attempt: { id: string } }>(`/api/attempts/start/${quiz.id}`, { method: 'POST' });
      navigate(`/quiz/${res.attempt.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not start quiz');
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {(q.data?.quizzes ?? []).map((quiz) => (
        <Card key={quiz.id}>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2">
              <span>{quiz.name}</span>
              <Badge variant={quiz.window === 'live' ? 'success' : 'outline'}>{quiz.window}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              {new Date(quiz.startsAt).toLocaleString()} – {new Date(quiz.startCutoffAt).toLocaleTimeString()}
              {' · '}{Math.round(quiz.durationSeconds / 60)} min · {quiz.questionCount} questions
            </p>
            {quiz.attempt && quiz.attempt.status !== 'in_progress' ? (
              <p className="text-sm">Completed · {quiz.attempt.status.replace('_', ' ')}</p>
            ) : (
              <Button onClick={() => void start(quiz)}>
                {quiz.attempt?.status === 'in_progress' ? 'Resume' : 'Participate now'}
              </Button>
            )}
          </CardContent>
        </Card>
      ))}
      {(q.data?.quizzes ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No quizzes available.</p>
      ) : null}
    </div>
  );
}
