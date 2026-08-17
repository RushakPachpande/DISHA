import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ArrowLeft, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePicker, TimePicker } from '@/components/ui/date-time-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDateTimeRange } from '@/lib/format-datetime';

type ReviewStatus = 'auto_passed' | 'pending_review' | 'approved' | 'rejected';

type Question = {
  id: string;
  text: string;
  expectedAnswer: string;
  orderIndex: number;
  required: boolean;
};

type Reflection = {
  id: string;
  title: string;
  status: 'draft' | 'published' | 'closed';
  scheduledDate: string;
  startsAt: string;
  endsAt: string;
  questions: Question[];
  _count: { questions: number; submissions: number };
};

type AnswerRow = {
  id: string;
  questionId: string;
  text: string;
  matchScore: number | null;
  reviewStatus: ReviewStatus;
  reviewNotes: string | null;
};

type ResponseRow = {
  id: string;
  submittedAt: string;
  completedAt: string | null;
  student: { id: string; fullName: string | null; email: string };
  answers: AnswerRow[];
};

function reviewBadge(status: ReviewStatus) {
  if (status === 'auto_passed') return { label: 'Auto-pass', variant: 'success' as const };
  if (status === 'pending_review') return { label: 'Pending', variant: 'warning' as const };
  if (status === 'approved') return { label: 'Approved', variant: 'success' as const };
  return { label: 'Rejected', variant: 'outline' as const };
}

function toDateInput(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return format(d, 'yyyy-MM-dd');
}

function parseLocalDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return null;
}

function parseTime(value: string): Date | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date();
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d;
}

function combine(dateYmd: string, hm: string) {
  const [y, mo, d] = dateYmd.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  if (![y, mo, d, h, mi].every((n) => Number.isFinite(n))) return null;
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}

async function downloadExport(id: string, title: string, formatType: 'xlsx' | 'csv') {
  const blob = await api<Blob>(`/api/reflections/admin/${id}/export?format=${formatType}`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `reflection-${title}.${formatType}`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReflectionDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['reflection', id],
    enabled: Boolean(id),
    queryFn: () => api<{ reflection: Reflection }>(`/api/reflections/${id}`),
  });
  const responses = useQuery({
    queryKey: ['reflection-responses', id],
    enabled: Boolean(id),
    queryFn: () => api<{ reflection: { questions: Question[]; submissions: ResponseRow[] } }>(
      `/api/reflections/admin/${id}/responses`,
    ),
  });

  const reflection = q.data?.reflection;
  const [title, setTitle] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [questionText, setQuestionText] = useState('');
  const [expectedAnswer, setExpectedAnswer] = useState('');
  const [questionRequired, setQuestionRequired] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  useEffect(() => {
    if (!reflection) return;
    setTitle(reflection.title);
    setScheduledDate(toDateInput(reflection.scheduledDate));
    setStartTime(format(new Date(reflection.startsAt), 'HH:mm'));
    setEndTime(format(new Date(reflection.endsAt), 'HH:mm'));
  }, [reflection]);

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    const startsAt = combine(scheduledDate, startTime);
    const endsAt = combine(scheduledDate, endTime);
    if (!startsAt || !endsAt) {
      toast.error('Enter a scheduled date plus starts at and ends at times');
      return;
    }
    setSaving(true);
    try {
      await api(`/api/reflections/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: title.trim(),
          scheduledDate,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
        }),
      });
      await qc.invalidateQueries({ queryKey: ['reflection', id] });
      toast.success('Reflection updated');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function addQuestion(e: FormEvent) {
    e.preventDefault();
    if (!id || !questionText.trim() || !expectedAnswer.trim()) return;
    setAdding(true);
    try {
      const payload = {
        text: questionText.trim(),
        expectedAnswer: expectedAnswer.trim(),
        required: questionRequired,
      };
      if (editingId) {
        await api(`/api/reflections/${id}/questions/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast.success('Question updated');
      } else {
        await api(`/api/reflections/${id}/questions`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success('Question added');
      }
      setQuestionText('');
      setExpectedAnswer('');
      setQuestionRequired(true);
      setEditingId(null);
      await qc.invalidateQueries({ queryKey: ['reflection', id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save question');
    } finally {
      setAdding(false);
    }
  }

  async function reviewAnswer(answerId: string, decision: 'approved' | 'rejected') {
    if (!id) return;
    setReviewingId(answerId);
    try {
      await api(`/api/reflections/admin/${id}/answers/${answerId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      toast.success(decision === 'approved' ? 'Answer approved' : 'Answer rejected');
      await qc.invalidateQueries({ queryKey: ['reflection-responses', id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Review failed');
    } finally {
      setReviewingId(null);
    }
  }

  async function removeQuestion() {
    if (!id || !deleteId) return;
    try {
      await api(`/api/reflections/${id}/questions/${deleteId}`, { method: 'DELETE' });
      toast.success('Question deleted');
      setDeleteId(null);
      await qc.invalidateQueries({ queryKey: ['reflection', id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    }
  }

  if (q.isPending) return <Skeleton className="h-96" />;
  if (!reflection) return <p className="text-sm text-muted-foreground">Reflection not found.</p>;

  const submissions = responses.data?.reflection.submissions ?? [];
  const questions = reflection.questions;
  const pendingReviews = submissions.flatMap((row) =>
    row.answers
      .filter((answer) => answer.reviewStatus === 'pending_review')
      .map((answer) => ({
        answer,
        student: row.student,
        question: questions.find((q) => q.id === answer.questionId),
      })),
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={reflection.title}
        description={formatDisplayDateTimeRange(reflection.startsAt, reflection.endsAt)}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" asChild>
              <Link to="/admin/reflections">
                <ArrowLeft />
                Back
              </Link>
            </Button>
            <Button
              variant="outline"
              disabled={exporting || submissions.length === 0}
              onClick={async () => {
                setExporting(true);
                try {
                  await downloadExport(reflection.id, reflection.title, 'xlsx');
                } catch (err) {
                  toast.error(err instanceof ApiError ? err.message : 'Export failed');
                } finally {
                  setExporting(false);
                }
              }}
            >
              {exporting ? <Spinner data-icon="inline-start" /> : <Download />}
              Export
            </Button>
          </div>
        }
      />

      <div className="flex items-center gap-2">
        <Badge variant={reflection.status === 'published' ? 'success' : reflection.status === 'closed' ? 'secondary' : 'outline'}>
          {reflection.status}
        </Badge>
        <span className="text-sm text-muted-foreground">
          {reflection._count.questions} questions · {reflection._count.submissions} responses
        </span>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Schedule</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={saveDetails}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="title">Title</Label>
              <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-2">
                <Label>Scheduled date</Label>
                <DatePicker
                  value={parseLocalDate(scheduledDate)}
                  onChange={(d) => setScheduledDate(d ? format(d, 'yyyy-MM-dd') : '')}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Starts at</Label>
                <TimePicker
                  value={parseTime(startTime)}
                  onChange={(d) => setStartTime(d ? format(d, 'HH:mm') : '')}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Ends at</Label>
                <TimePicker
                  value={parseTime(endTime)}
                  onChange={(d) => setEndTime(d ? format(d, 'HH:mm') : '')}
                />
              </div>
            </div>
            <Button type="submit" disabled={saving} className="w-fit">
              {saving ? <Spinner data-icon="inline-start" /> : null}
              Save schedule
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Questions</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form className="flex flex-col gap-3" onSubmit={addQuestion}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="question-text">Question</Label>
              <Textarea
                id="question-text"
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="What did you learn today?"
                rows={3}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="expected-answer">Expected answer</Label>
              <Textarea
                id="expected-answer"
                value={expectedAnswer}
                onChange={(e) => setExpectedAnswer(e.target.value)}
                placeholder="Key points the student should cover"
                rows={3}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={questionRequired} onCheckedChange={setQuestionRequired} />
                Required
              </label>
              <Button type="submit" disabled={adding || !questionText.trim() || !expectedAnswer.trim()}>
                {adding ? <Spinner data-icon="inline-start" /> : editingId ? <Pencil /> : <Plus />}
                {editingId ? 'Update question' : 'Add question'}
              </Button>
            </div>
          </form>
          {questions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Add questions before publishing.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {questions.map((question, index) => (
                <li key={question.id} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                  <div>
                    <p className="text-sm font-medium">
                      {index + 1}. {question.text}
                    </p>
                    <p className="text-xs text-muted-foreground">{question.required ? 'Required' : 'Optional'}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Expected: {(question.expectedAnswer ?? '').trim() ? question.expectedAnswer.slice(0, 120) : '—'}
                      {(question.expectedAnswer ?? '').length > 120 ? '…' : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Edit question"
                      onClick={() => {
                        setEditingId(question.id);
                        setQuestionText(question.text);
                        setExpectedAnswer(question.expectedAnswer);
                        setQuestionRequired(question.required);
                      }}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Delete question"
                      onClick={() => setDeleteId(question.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {pendingReviews.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Pending review</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {pendingReviews.map((item) => (
              <div key={item.answer.id} className="flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{item.student.fullName ?? 'Student'}</p>
                    <p className="text-xs text-muted-foreground">{item.student.email}</p>
                  </div>
                  <Badge variant="warning">
                    {item.answer.matchScore != null ? `${Math.round(item.answer.matchScore)}%` : 'No score'}
                  </Badge>
                </div>
                <p className="text-sm">{item.question?.text ?? 'Question'}</p>
                <p className="text-sm text-muted-foreground">Student: {item.answer.text || '—'}</p>
                <p className="text-xs text-muted-foreground">Expected: {item.question?.expectedAnswer || '—'}</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={reviewingId === item.answer.id}
                    onClick={() => void reviewAnswer(item.answer.id, 'approved')}
                  >
                    {reviewingId === item.answer.id ? <Spinner data-icon="inline-start" /> : null}
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={reviewingId === item.answer.id}
                    onClick={() => void reviewAnswer(item.answer.id, 'rejected')}
                  >
                    Reject
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Responses</CardTitle>
        </CardHeader>
        <CardContent>
          {responses.isPending ? (
            <Skeleton className="h-40" />
          ) : submissions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No student responses yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Submitted</TableHead>
                  {questions.map((question, i) => (
                    <TableHead key={question.id}>Q{i + 1}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {submissions.map((row) => {
                  const byQuestion = Object.fromEntries(row.answers.map((a) => [a.questionId, a]));
                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="font-medium">{row.student.fullName ?? 'Student'}</div>
                        <div className="text-xs text-muted-foreground">{row.student.email}</div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {format(new Date(row.submittedAt), 'dd MMM yyyy HH:mm')}
                      </TableCell>
                      {questions.map((question) => {
                        const answer = byQuestion[question.id];
                        if (!answer) {
                          return (
                            <TableCell key={question.id} className="max-w-56 align-top text-sm">
                              —
                            </TableCell>
                          );
                        }
                        const badge = reviewBadge(answer.reviewStatus);
                        return (
                          <TableCell key={question.id} className="max-w-56 align-top text-sm">
                            <p>{answer.text || '—'}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              <Badge variant={badge.variant} title={answer.matchScore != null ? `${Math.round(answer.matchScore)}% match` : 'No score'}>
                                {badge.label}
                              </Badge>
                              {answer.matchScore != null ? (
                                <span className="text-xs text-muted-foreground">{Math.round(answer.matchScore)}%</span>
                              ) : null}
                            </div>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(next) => {
          if (!next) setDeleteId(null);
        }}
        title="Delete question?"
        description="Existing student answers for this question will also be removed."
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => void removeQuestion()}
      />
    </div>
  );
}
