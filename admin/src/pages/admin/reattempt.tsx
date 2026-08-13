import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function grant() {
    try {
      await api('/api/attempts/reattempt', {
        method: 'POST',
        body: JSON.stringify({ studentId, quizId, note }),
      });
      toast.success('Re-attempt granted. Previous score is no longer authoritative.');
      await qc.invalidateQueries({ queryKey: ['quizzes'] });
      setConfirmOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  }

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Grant re-attempt</h1>
      <Select value={studentId || undefined} onValueChange={setStudentId}>
        <SelectTrigger>
          <SelectValue placeholder="Student" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {(students.data?.students ?? []).map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.fullName ?? s.email}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Select value={quizId || undefined} onValueChange={setQuizId}>
        <SelectTrigger>
          <SelectValue placeholder="Quiz" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {(quizzes.data?.quizzes ?? []).map((q) => (
              <SelectItem key={q.id} value={q.id}>
                {q.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button disabled={!studentId || !quizId} onClick={() => setConfirmOpen(true)}>
        Grant re-attempt
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Grant a re-attempt?"
        description="The student's previous score for this quiz will no longer be authoritative. They will be able to take the quiz again."
        confirmLabel="Grant re-attempt"
        variant="warning"
        onConfirm={() => void grant()}
      />
    </div>
  );
}
