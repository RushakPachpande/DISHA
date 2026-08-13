import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, ApiError } from '@/lib/api';

type Quiz = {
  id: string;
  name: string;
  status: string;
  scoreVisible: boolean;
  answersVisible: boolean;
  dailyLeaderboardVisible: boolean;
  overallLeaderboardVisible: boolean;
  dailyGroupLeaderboardVisible: boolean;
  overallGroupLeaderboardVisible: boolean;
  questions: { id: string; text: string; type: string; options: { id: string; text: string; isCorrect: boolean }[] }[];
};

export function QuizDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [opts, setOpts] = useState('Option A\nOption B\nOption C\nOption D');
  const [correct, setCorrect] = useState('A');
  const q = useQuery({
    queryKey: ['quiz', id],
    queryFn: () => api<{ quiz: Quiz }>(`/api/quizzes/${id}`),
  });
  const quiz = q.data?.quiz;

  async function patch(body: Record<string, unknown>) {
    await api(`/api/quizzes/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    await qc.invalidateQueries({ queryKey: ['quiz', id] });
  }

  async function addQuestion() {
    const lines = opts.split('\n').map((s) => s.trim()).filter(Boolean);
    const letters = ['A', 'B', 'C', 'D'];
    const correctSet = correct.toUpperCase().split(/[,+]/).map((s) => s.trim());
    try {
      await api(`/api/quizzes/${id}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          type: correctSet.length > 1 ? 'multiple_mcq' : 'single_mcq',
          text,
          options: lines.map((line, i) => ({ text: line, isCorrect: correctSet.includes(letters[i]!) })),
        }),
      });
      setText('');
      await qc.invalidateQueries({ queryKey: ['quiz', id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not add question');
    }
  }

  async function importSample() {
    await api(`/api/quizzes/${id}/import`, {
      method: 'POST',
      body: JSON.stringify({
        questions: [
          { text: 'What is marketing?', optionA: 'Selling only', optionB: 'Creating customer value', optionC: 'Accounting', optionD: 'Hiring', correct: 'B' },
        ],
      }),
    });
    await qc.invalidateQueries({ queryKey: ['quiz', id] });
  }

  if (!quiz) return <p>Loading…</p>;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{quiz.name}</h1>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void patch({ status: quiz.status === 'published' ? 'draft' : 'published' })}>
          {quiz.status === 'published' ? 'Unpublish' : 'Publish'}
        </Button>
        <Button variant="outline" onClick={() => void patch({ scoreVisible: !quiz.scoreVisible })}>
          Scores {quiz.scoreVisible ? 'on' : 'off'}
        </Button>
        <Button variant="outline" onClick={() => void patch({ answersVisible: !quiz.answersVisible })}>
          Answers {quiz.answersVisible ? 'on' : 'off'}
        </Button>
        <Button variant="outline" onClick={() => void patch({ dailyLeaderboardVisible: !quiz.dailyLeaderboardVisible })}>
          Daily LB {quiz.dailyLeaderboardVisible ? 'on' : 'off'}
        </Button>
      </div>
      <Card>
        <CardHeader><CardTitle>Add question</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Input placeholder="Question text" value={text} onChange={(e) => setText(e.target.value)} />
          <Textarea value={opts} onChange={(e) => setOpts(e.target.value)} />
          <Input placeholder="Correct letters e.g. A or A,C" value={correct} onChange={(e) => setCorrect(e.target.value)} />
          <div className="flex gap-2">
            <Button onClick={() => void addQuestion()}>Add MCQ</Button>
            <Button variant="outline" onClick={() => void importSample()}>Import sample row</Button>
          </div>
        </CardContent>
      </Card>
      <ul className="flex flex-col gap-2">
        {quiz.questions.map((question, i) => (
          <li key={question.id} className="rounded-lg border bg-card p-3">
            <p className="font-medium">{i + 1}. {question.text}</p>
            <p className="text-xs text-muted-foreground">{question.type}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
