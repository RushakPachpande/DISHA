import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';

export function ReattemptPage() {
  const qc = useQueryClient();
  const students = useQuery({
    queryKey: ['students', ''],
    queryFn: () => api<{ students: { id: string; fullName: string | null; email: string }[] }>('/api/students?pageSize=100'),
  });
  const quizzes = useQuery({
    queryKey: ['quizzes'],
    queryFn: () => api<{ quizzes: { id: string; name: string }[] }>('/api/quizzes'),
  });
  const [studentId, setStudentId] = useState('');
  const [quizId, setQuizId] = useState('');
  const [note, setNote] = useState('');

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Grant re-attempt</h1>
      <select className="h-10 rounded-lg border bg-card px-3" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
        <option value="">Student</option>
        {(students.data?.students ?? []).map((s) => (
          <option key={s.id} value={s.id}>{s.fullName ?? s.email}</option>
        ))}
      </select>
      <select className="h-10 rounded-lg border bg-card px-3" value={quizId} onChange={(e) => setQuizId(e.target.value)}>
        <option value="">Quiz</option>
        {(quizzes.data?.quizzes ?? []).map((q) => (
          <option key={q.id} value={q.id}>{q.name}</option>
        ))}
      </select>
      <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button
        onClick={async () => {
          try {
            await api('/api/attempts/reattempt', {
              method: 'POST',
              body: JSON.stringify({ studentId, quizId, note }),
            });
            toast.success('Re-attempt granted. Previous score is no longer authoritative.');
            await qc.invalidateQueries({ queryKey: ['quizzes'] });
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : 'Failed');
          }
        }}
      >
        Grant re-attempt
      </Button>
    </div>
  );
}
