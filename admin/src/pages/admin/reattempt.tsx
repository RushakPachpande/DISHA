import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FormatExportButtons } from '@/components/format-export-menu';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate, formatDisplayTime } from '@/lib/format-datetime';
import { downloadReportExport } from '@/lib/reports-export';

type Grant = {
  id: string;
  note: string | null;
  grantedAt: string;
  consumedAt: string | null;
  student: {
    id: string;
    fullName: string | null;
    email: string;
    isGhost?: boolean;
    groupName: string | null;
  };
  quiz: { id: string; name: string };
};

function studentLabel(grant: Grant) {
  return grant.student.fullName?.trim() || grant.student.email;
}

function reasonText(note: string | null) {
  const trimmed = note?.trim();
  return trimmed ? trimmed : '—';
}

function GrantStatusBadge({ consumedAt }: { consumedAt: string | null }) {
  if (consumedAt) return <Badge variant="success">Utilized</Badge>;
  return <Badge variant="warning">Not utilized</Badge>;
}

function GrantDateTime({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="whitespace-nowrap">
      {formatDisplayDate(value)}
      <span className="text-muted-foreground"> · {formatDisplayTime(value)}</span>
    </span>
  );
}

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
  const grantsQuery = useQuery({
    queryKey: ['reattempt-grants'],
    queryFn: () => api<{ grants: Grant[] }>('/api/attempts/reattempts'),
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
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['quizzes'] }),
        qc.invalidateQueries({ queryKey: ['reattempt-grants'] }),
      ]);
      setNote('');
      setConfirmOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  }

  const grants = grantsQuery.data?.grants ?? [];

  return (
    <PageShell>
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

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Granted re-attempts</h2>
          <p className="text-sm text-muted-foreground">
            Every grant, including whether the student has used it.
          </p>
        </div>
        {grantsQuery.isPending ? (
          <Skeleton className="h-48" />
        ) : grants.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Inbox />
              </EmptyMedia>
              <EmptyTitle>No re-attempts granted</EmptyTitle>
              <EmptyDescription>Grants will appear here after you grant a re-attempt above.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ResponsiveRecordList
            table={
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start">Student</TableHead>
                      <TableHead align="start" className="hidden lg:table-cell">
                        Group
                      </TableHead>
                      <TableHead align="start">Quiz</TableHead>
                      <TableHead align="start">Granted</TableHead>
                      <TableHead align="start">Reason</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="start">Utilized at</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {grants.map((grant) => (
                      <TableRow key={grant.id}>
                        <TableCell align="start" wrap>
                          <div className="flex flex-col gap-0.5">
                            <span className="flex flex-wrap items-center gap-2 font-medium">
                              {studentLabel(grant)}
                              {grant.student.isGhost ? <Badge variant="warning">Test</Badge> : null}
                            </span>
                            <span className="text-xs text-muted-foreground break-all">{grant.student.email}</span>
                          </div>
                        </TableCell>
                        <TableCell align="start" wrap className="hidden lg:table-cell text-muted-foreground">
                          {grant.student.groupName ?? 'No group'}
                        </TableCell>
                        <TableCell align="start" wrap>
                          {grant.quiz.name}
                        </TableCell>
                        <TableCell align="start">
                          <GrantDateTime value={grant.grantedAt} />
                        </TableCell>
                        <TableCell align="start" wrap title={reasonText(grant.note)}>
                          {reasonText(grant.note)}
                        </TableCell>
                        <TableCell>
                          <GrantStatusBadge consumedAt={grant.consumedAt} />
                        </TableCell>
                        <TableCell align="start">
                          <GrantDateTime value={grant.consumedAt} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            }
            cards={
              <>
                {grants.map((grant) => (
                  <RecordCard key={grant.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-medium">
                          {studentLabel(grant)}
                          {grant.student.isGhost ? <Badge variant="warning">Test</Badge> : null}
                        </p>
                        <p className="text-xs text-muted-foreground">{grant.student.email}</p>
                      </div>
                      <GrantStatusBadge consumedAt={grant.consumedAt} />
                    </div>
                    <p className="text-sm">{grant.quiz.name}</p>
                    <p className="text-sm text-muted-foreground">{grant.student.groupName ?? 'No group'}</p>
                    <p className="text-sm text-muted-foreground">
                      Granted {formatDisplayDate(grant.grantedAt)} · {formatDisplayTime(grant.grantedAt)}
                    </p>
                    <p className="text-sm">
                      <span className="text-muted-foreground">Reason · </span>
                      {reasonText(grant.note)}
                    </p>
                    {grant.consumedAt ? (
                      <p className="text-sm text-muted-foreground">
                        Utilized {formatDisplayDate(grant.consumedAt)} · {formatDisplayTime(grant.consumedAt)}
                      </p>
                    ) : null}
                  </RecordCard>
                ))}
              </>
            }
          />
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Grant a re-attempt?"
        description="This permanently deletes the student's attempt(s) for this quiz. Their score for it is removed and leaderboards recalculate as if they never attempted. They can then take the quiz again."
        confirmLabel="Grant re-attempt"
        variant="warning"
        onConfirm={() => void grant()}
      />
    </PageShell>
  );
}
