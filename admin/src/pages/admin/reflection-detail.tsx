import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FormatExportButtons } from '@/components/format-export-menu';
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
import { calendarYmd, combineIstIso, formatDisplayDateTime, formatDisplayDateTimeRange, formatTimeHm } from '@/lib/format-datetime';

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
  startTime?: string;
  endTime?: string;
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
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [bulkDecision, setBulkDecision] = useState<'approved' | 'rejected' | null>(null);
  const [bulkReviewing, setBulkReviewing] = useState(false);
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [questionErrors, setQuestionErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!reflection) return;
    setTitle(reflection.title);
    setScheduledDate(calendarYmd(reflection.scheduledDate));
    setStartTime(reflection.startTime || formatTimeHm(reflection.startsAt));
    setEndTime(reflection.endTime || formatTimeHm(reflection.endsAt));
  }, [reflection]);

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    const nextErrors: Record<string, string> = {};
    if (title.trim().length < 2) nextErrors.title = 'Enter a title with at least 2 characters.';
    if (!parseLocalDate(scheduledDate)) nextErrors.scheduledDate = 'Select a valid scheduled date.';
    if (!parseTime(startTime)) nextErrors.startTime = 'Select a valid start time.';
    if (!parseTime(endTime)) nextErrors.endTime = 'Select a valid end time.';
    if (parseTime(startTime) && parseTime(endTime) && endTime <= startTime) nextErrors.endTime = 'End time must be after start time.';
    setDetailErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    const startsAt = combineIstIso(scheduledDate, startTime);
    const endsAt = combineIstIso(scheduledDate, endTime);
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
          startTime,
          endTime,
          startsAt,
          endsAt,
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
    if (!id) return;
    const nextErrors: Record<string, string> = {};
    if (!questionText.trim()) nextErrors.questionText = 'Question text is required.';
    if (!expectedAnswer.trim()) nextErrors.expectedAnswer = 'Expected answer is required.';
    setQuestionErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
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

  async function reviewAllAnswers() {
    if (!id || !bulkDecision) return;
    setBulkReviewing(true);
    try {
      const result = await api<{ updated: number }>(`/api/reflections/admin/${id}/reviews/bulk`, {
        method: 'POST',
        body: JSON.stringify({ decision: bulkDecision }),
      });
      toast.success(
        `${result.updated} pending ${result.updated === 1 ? 'answer' : 'answers'} ${
          bulkDecision === 'approved' ? 'approved' : 'rejected'
        }`,
      );
      setBulkDecision(null);
      await qc.invalidateQueries({ queryKey: ['reflection-responses', id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Bulk review failed');
    } finally {
      setBulkReviewing(false);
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
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link to="/admin/reflections">
                <ArrowLeft />
                Back
              </Link>
            </Button>
            <FormatExportButtons
              disabled={submissions.length === 0}
              onExport={(formatType) => downloadExport(reflection.id, reflection.title, formatType)}
            />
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
              <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} required disabled={saving} aria-invalid={!!detailErrors.title} />
              {detailErrors.title ? <p className="text-sm text-destructive">{detailErrors.title}</p> : null}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-2">
                <Label>Scheduled date</Label>
                <DatePicker
                  value={parseLocalDate(scheduledDate)}
                  onChange={(d) => setScheduledDate(d ? format(d, 'yyyy-MM-dd') : '')}
                  disabled={saving}
                  aria-invalid={!!detailErrors.scheduledDate}
                />
                {detailErrors.scheduledDate ? <p className="text-sm text-destructive">{detailErrors.scheduledDate}</p> : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label>Starts at</Label>
                <TimePicker
                  value={parseTime(startTime)}
                  onChange={(d) => setStartTime(d ? format(d, 'HH:mm') : '')}
                  disabled={saving}
                  aria-invalid={!!detailErrors.startTime}
                />
                {detailErrors.startTime ? <p className="text-sm text-destructive">{detailErrors.startTime}</p> : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label>Ends at</Label>
                <TimePicker
                  value={parseTime(endTime)}
                  onChange={(d) => setEndTime(d ? format(d, 'HH:mm') : '')}
                  disabled={saving}
                  aria-invalid={!!detailErrors.endTime}
                />
                {detailErrors.endTime ? <p className="text-sm text-destructive">{detailErrors.endTime}</p> : null}
              </div>
            </div>
            <Button type="submit" disabled={saving} className="w-fit">
              {saving ? <Spinner data-icon="inline-start" /> : null}
              {saving ? 'Saving schedule…' : 'Save schedule'}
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
                disabled={adding}
                aria-invalid={!!questionErrors.questionText}
              />
              {questionErrors.questionText ? <p className="text-sm text-destructive">{questionErrors.questionText}</p> : null}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="expected-answer">Expected answer</Label>
              <Textarea
                id="expected-answer"
                value={expectedAnswer}
                onChange={(e) => setExpectedAnswer(e.target.value)}
                placeholder="Key points the student should cover"
                rows={3}
                disabled={adding}
                aria-invalid={!!questionErrors.expectedAnswer}
              />
              {questionErrors.expectedAnswer ? <p className="text-sm text-destructive">{questionErrors.expectedAnswer}</p> : null}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={questionRequired} onCheckedChange={setQuestionRequired} disabled={adding} />
                Required
              </label>
              <Button type="submit" disabled={adding}>
                {adding ? <Spinner data-icon="inline-start" /> : editingId ? <Pencil /> : <Plus />}
                {adding ? (editingId ? 'Updating question…' : 'Adding question…') : editingId ? 'Update question' : 'Add question'}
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
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <CardTitle>Pending review</CardTitle>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={bulkReviewing || reviewingId !== null}
                onClick={() => setBulkDecision('approved')}
              >
                Approve all
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={bulkReviewing || reviewingId !== null}
                onClick={() => setBulkDecision('rejected')}
              >
                Reject all
              </Button>
            </div>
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
                    disabled={bulkReviewing || reviewingId === item.answer.id}
                    onClick={() => void reviewAnswer(item.answer.id, 'approved')}
                  >
                    {reviewingId === item.answer.id ? <Spinner data-icon="inline-start" /> : null}
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={bulkReviewing || reviewingId === item.answer.id}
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
                        {formatDisplayDateTime(row.submittedAt)}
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
      <ConfirmDialog
        open={bulkDecision !== null}
        onOpenChange={(open) => {
          if (!open && !bulkReviewing) setBulkDecision(null);
        }}
        title={`${bulkDecision === 'approved' ? 'Approve' : 'Reject'} all pending answers?`}
        description={`${pendingReviews.length} pending ${
          pendingReviews.length === 1 ? 'answer' : 'answers'
        } will be ${bulkDecision === 'approved' ? 'approved' : 'rejected'}. Auto-passed and already reviewed answers will not change.`}
        confirmLabel={bulkDecision === 'approved' ? 'Approve all' : 'Reject all'}
        variant={bulkDecision === 'rejected' ? 'destructive' : 'default'}
        loading={bulkReviewing}
        onConfirm={() => void reviewAllAnswers()}
      />
    </div>
  );
}
