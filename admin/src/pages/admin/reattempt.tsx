import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FormatExportButtons } from '@/components/format-export-menu';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api, ApiError } from '@/lib/api';
import { downloadReportExport } from '@/lib/reports-export';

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
      toast.success('Re-attempt granted. Previous attempt removed; score and leaderboards updated.');
      await qc.invalidateQueries({ queryKey: ['quizzes'] });
      setConfirmOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Grant re-attempt"
        description="Removes the student's previous attempt for that quiz (score and leaderboard as if they never took it), then lets them take it again."
        actions={
          <FormatExportButtons
            onExport={(format) => downloadReportExport('reattempts', format, 'reattempt-grant-log')}
          />
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Student and quiz</CardTitle>
          <CardDescription>
            Choose who can re-attempt which quiz. Their old attempt is deleted immediately; rankings update when they submit again.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup className="gap-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel>Student</FieldLabel>
                <Select value={studentId || undefined} onValueChange={setStudentId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select student" />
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
              </Field>
              <Field>
                <FieldLabel>Quiz</FieldLabel>
                <Select value={quizId || undefined} onValueChange={setQuizId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select quiz" />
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
              </Field>
              <Field className="md:col-span-2">
                <FieldLabel>Note (optional)</FieldLabel>
                <Input placeholder="Reason for granting a re-attempt" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </div>
          </FieldGroup>
        </CardContent>
        <CardFooter>
          <Button className="w-full sm:w-auto" disabled={!studentId || !quizId} onClick={() => setConfirmOpen(true)}>
            Grant re-attempt
          </Button>
        </CardFooter>
      </Card>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Grant a re-attempt?"
        description="This permanently deletes the student's attempt(s) for this quiz. Their score for it is removed and leaderboards recalculate as if they never attempted. They can then take the quiz again."
        confirmLabel="Grant re-attempt"
        variant="warning"
        onConfirm={() => void grant()}
      />
    </div>
  );
}
