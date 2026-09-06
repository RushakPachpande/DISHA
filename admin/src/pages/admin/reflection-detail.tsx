import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ArrowLeft, Download, Loader2, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';
import {
  calendarYmd,
  combineIstIso,
  formatDisplayDateTime,
  formatDisplayDateTimeRange,
  formatTimeHm,
} from '@/lib/format-datetime';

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
  evaluationEnabled: boolean;
  maxPoints: number;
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
  points: number | null;
  student: { id: string; fullName: string | null; email: string };
  answers: AnswerRow[];
};

type PointsImportPreview = {
  reflection: { id: string; title: string; maxPoints: number };
  validCount: number;
  errorCount: number;
  valid: { submissionId: string; email: string; displayName: string; points: number }[];
  errors: { row: number; email: string; message: string }[];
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

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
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

async function downloadBlob(path: string, filename: string) {
  const blob = await api<Blob>(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReflectionDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['reflection', id],
    enabled: Boolean(id),
    queryFn: () => api<{ reflection: Reflection }>(`/api/reflections/${id}`),
  });
  const responses = useQuery({
    queryKey: ['reflection-responses', id],
    enabled: Boolean(id),
    queryFn: () =>
      api<{ reflection: { maxPoints: number; questions: Question[]; submissions: ResponseRow[] } }>(
        `/api/reflections/admin/${id}/responses`,
      ),
  });

  const reflection = q.data?.reflection;
  const [title, setTitle] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [evaluationEnabled, setEvaluationEnabled] = useState(true);
  const [maxPoints, setMaxPoints] = useState('100');
  const [saving, setSaving] = useState(false);
  const [questionText, setQuestionText] = useState('');
  const [expectedAnswer, setExpectedAnswer] = useState('');
  const [questionRequired, setQuestionRequired] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [bulkDecision, setBulkDecision] = useState<'approved' | 'rejected' | null>(null);
  const [bulkReviewing, setBulkReviewing] = useState(false);
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [questionErrors, setQuestionErrors] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const [pointsImportPreview, setPointsImportPreview] = useState<PointsImportPreview | null>(null);
  const [committingPoints, setCommittingPoints] = useState(false);
  const [pointDrafts, setPointDrafts] = useState<Record<string, string>>({});
  const [savingPointsId, setSavingPointsId] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<{
    kind: 'success' | 'warning' | 'error';
    title: string;
    summary: string;
    created?: number;
    issues: string[];
  } | null>(null);

  useEffect(() => {
    if (!reflection) return;
    setTitle(reflection.title);
    setScheduledDate(calendarYmd(reflection.scheduledDate));
    setStartTime(reflection.startTime || formatTimeHm(reflection.startsAt));
    setEndTime(reflection.endTime || formatTimeHm(reflection.endsAt));
    setEvaluationEnabled(reflection.evaluationEnabled !== false);
    setMaxPoints(String(reflection.maxPoints ?? 100));
  }, [reflection]);

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    const nextErrors: Record<string, string> = {};
    if (title.trim().length < 2) nextErrors.title = 'Enter a title with at least 2 characters.';
    if (!parseLocalDate(scheduledDate)) nextErrors.scheduledDate = 'Select a valid scheduled date.';
    if (!parseTime(startTime)) nextErrors.startTime = 'Select a valid start time.';
    if (!parseTime(endTime)) nextErrors.endTime = 'Select a valid end time.';
    if (parseTime(startTime) && parseTime(endTime) && endTime <= startTime)
      nextErrors.endTime = 'End time must be after start time.';
    const maxPointsNum = Number(maxPoints);
    if (!Number.isInteger(maxPointsNum) || maxPointsNum < 1)
      nextErrors.maxPoints = 'Max points must be at least 1.';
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
          evaluationEnabled,
          maxPoints: Number(maxPoints),
        }),
      });
      await qc.invalidateQueries({ queryKey: ['reflection', id] });
      toast.success('Reflection updated');
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not save. Check the form and try again.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function addQuestion(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    const nextErrors: Record<string, string> = {};
    if (!questionText.trim()) nextErrors.questionText = 'Question text is required.';
    if (evaluationEnabled && !expectedAnswer.trim())
      nextErrors.expectedAnswer = 'Expected answer is required.';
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

  async function importQuestions(file: File) {
    if (!id) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{ created: number; issues: string[] }>(
        `/api/reflections/${id}/import`,
        {
          method: 'POST',
          body: fd,
        },
      );
      await qc.invalidateQueries({ queryKey: ['reflection', id] });
      const kind = res.created === 0 ? 'error' : res.issues.length ? 'warning' : 'success';
      setImportResult({
        kind,
        title:
          kind === 'success'
            ? 'Import complete'
            : kind === 'warning'
              ? 'Imported with issues'
              : 'Could not import the file. Check the format and try again.',
        summary:
          res.created === 0
            ? 'No questions were created for this reflection.'
            : `Added ${res.created} question${res.created === 1 ? '' : 's'}.`,
        created: res.created,
        issues: res.issues,
      });
    } catch (err) {
      setImportResult({
        kind: 'error',
        title: 'Could not import the file. Check the format and try again.',
        summary: err instanceof ApiError ? err.message : 'Could not import questions',
        issues: [],
      });
    } finally {
      setImporting(false);
    }
  }

  async function onSampleDownload() {
    if (!id) return;
    try {
      const blob = await api<Blob>(`/api/reflections/${id}/questions/sample.xlsx`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'reflection-questions-sample.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not download sample');
    }
  }

  async function onExportQuestions() {
    if (!id) return;
    if (!reflection?.questions.length) {
      toast.error('No questions to export. Use Sample Excel for an empty template.');
      return;
    }
    try {
      const blob = await api<Blob>(`/api/reflections/${id}/questions/export.xlsx`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reflection.title.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'reflection'}-questions.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export questions');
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
      toast.error(
        err instanceof ApiError ? err.message : 'Could not delete. Refresh the page and try again.',
      );
    }
  }

  async function deleteReflection(password: string) {
    if (!id || !reflection) return;
    setDeleting(true);
    try {
      await api(`/api/reflections/${id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      toast.success('Reflection deleted');
      setDeleteOpen(false);
      await qc.invalidateQueries({ queryKey: ['reflections'] });
      navigate('/admin/reflections');
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not delete. Refresh the page and try again.',
      );
    } finally {
      setDeleting(false);
    }
  }

  async function saveSubmissionPoints(submissionId: string) {
    if (!id) return;
    const cap = responses.data?.reflection.maxPoints ?? reflection?.maxPoints ?? 100;
    const raw = pointDrafts[submissionId] ?? '';
    const trimmed = raw.trim();
    const points = trimmed === '' ? null : Number(trimmed);
    if (trimmed !== '' && (!Number.isInteger(points) || points! < 0)) {
      toast.error('Points must be a non-negative whole number');
      return;
    }
    if (points != null && points > cap) {
      toast.error(`Points cannot exceed ${cap}`);
      return;
    }
    setSavingPointsId(submissionId);
    try {
      await api(`/api/reflections/admin/${id}/submissions/${submissionId}/points`, {
        method: 'PATCH',
        body: JSON.stringify({ points }),
      });
      toast.success('Points saved');
      await qc.invalidateQueries({ queryKey: ['reflection-responses', id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save points');
    } finally {
      setSavingPointsId(null);
    }
  }

  async function importPoints(file: File) {
    if (!id) return;
    setImporting(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const preview = await api<PointsImportPreview>(
        `/api/reflections/admin/${id}/points/import/validate`,
        {
          method: 'POST',
          body: form,
        },
      );
      setPointsImportPreview(preview);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Import validation failed');
    } finally {
      setImporting(false);
    }
  }

  async function commitPointsImport() {
    if (!id || !pointsImportPreview?.valid.length) return;
    setCommittingPoints(true);
    try {
      const result = await api<{ updated: number }>(
        `/api/reflections/admin/${id}/points/import/commit`,
        {
          method: 'POST',
          body: JSON.stringify({
            rows: pointsImportPreview.valid.map((row) => ({
              submissionId: row.submissionId,
              points: row.points,
            })),
          }),
        },
      );
      toast.success(`${result.updated} student${result.updated === 1 ? '' : 's'} updated`);
      setPointsImportPreview(null);
      await qc.invalidateQueries({ queryKey: ['reflection-responses', id] });
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'Could not import the file. Check the format and try again.',
      );
    } finally {
      setCommittingPoints(false);
    }
  }

  if (q.isPending) return <Skeleton className="h-96" />;
  if (!reflection) return <p className="text-sm text-muted-foreground">Reflection not found.</p>;

  const submissions = responses.data?.reflection.submissions ?? [];
  const responseMaxPoints = responses.data?.reflection.maxPoints ?? reflection.maxPoints ?? 100;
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
            <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="size-4" />
              Delete permanently
            </Button>
          </div>
        }
      />

      <div className="flex items-center gap-2">
        <Badge
          variant={
            reflection.status === 'published'
              ? 'success'
              : reflection.status === 'closed'
                ? 'secondary'
                : 'outline'
          }
        >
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
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                disabled={saving}
                aria-invalid={!!detailErrors.title}
              />
              {detailErrors.title ? (
                <p className="text-sm text-destructive">{detailErrors.title}</p>
              ) : null}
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
                {detailErrors.scheduledDate ? (
                  <p className="text-sm text-destructive">{detailErrors.scheduledDate}</p>
                ) : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label>Starts at</Label>
                <TimePicker
                  value={parseTime(startTime)}
                  onChange={(d) => setStartTime(d ? format(d, 'HH:mm') : '')}
                  disabled={saving}
                  aria-invalid={!!detailErrors.startTime}
                />
                {detailErrors.startTime ? (
                  <p className="text-sm text-destructive">{detailErrors.startTime}</p>
                ) : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label>Ends at</Label>
                <TimePicker
                  value={parseTime(endTime)}
                  onChange={(d) => setEndTime(d ? format(d, 'HH:mm') : '')}
                  disabled={saving}
                  aria-invalid={!!detailErrors.endTime}
                />
                {detailErrors.endTime ? (
                  <p className="text-sm text-destructive">{detailErrors.endTime}</p>
                ) : null}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="max-points">Max points</Label>
                <Input
                  id="max-points"
                  type="number"
                  min={1}
                  value={maxPoints}
                  onChange={(e) => setMaxPoints(e.target.value)}
                  disabled={saving}
                  aria-invalid={!!detailErrors.maxPoints}
                />
                {detailErrors.maxPoints ? (
                  <p className="text-sm text-destructive">{detailErrors.maxPoints}</p>
                ) : null}
              </div>
            </div>
            <Button type="submit" disabled={saving} className="w-fit">
              {saving ? <Spinner data-icon="inline-start" /> : null}
              {saving ? 'Saving schedule…' : 'Save schedule'}
            </Button>
            <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
              <span>
                <span className="font-medium">Evaluate answers</span>
                <span className="mt-0.5 block text-muted-foreground">
                  When off, expected answers are optional and submissions are accepted without AI
                  review.
                </span>
              </span>
              <Switch
                checked={evaluationEnabled}
                onCheckedChange={setEvaluationEnabled}
                disabled={saving}
              />
            </label>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>Questions</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={importing}
              onClick={() =>
                void pickFile(
                  '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv',
                ).then((file) => {
                  if (file) void importQuestions(file);
                })
              }
            >
              {importing ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Upload className="size-4" />
              )}
              Import
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!questions.length}
              onClick={() => void onExportQuestions()}
            >
              <Download className="size-4" />
              Export questions
            </Button>
            <Button type="button" variant="outline" onClick={() => void onSampleDownload()}>
              <Download className="size-4" />
              Sample Excel
            </Button>
          </div>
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
              {questionErrors.questionText ? (
                <p className="text-sm text-destructive">{questionErrors.questionText}</p>
              ) : null}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="expected-answer">
                Expected answer{evaluationEnabled ? '' : ' (optional)'}
              </Label>
              <Textarea
                id="expected-answer"
                value={expectedAnswer}
                onChange={(e) => setExpectedAnswer(e.target.value)}
                placeholder="Key points the student should cover"
                rows={3}
                disabled={adding}
                aria-invalid={!!questionErrors.expectedAnswer}
              />
              {questionErrors.expectedAnswer ? (
                <p className="text-sm text-destructive">{questionErrors.expectedAnswer}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={questionRequired}
                  onCheckedChange={setQuestionRequired}
                  disabled={adding}
                />
                Required
              </label>
              <Button type="submit" disabled={adding}>
                {adding ? <Spinner data-icon="inline-start" /> : editingId ? <Pencil /> : <Plus />}
                {adding
                  ? editingId
                    ? 'Updating question…'
                    : 'Adding question…'
                  : editingId
                    ? 'Update question'
                    : 'Add question'}
              </Button>
            </div>
          </form>
          {questions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Add questions before publishing.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {questions.map((question, index) => (
                <li
                  key={question.id}
                  className="flex items-start justify-between gap-3 rounded-lg border p-3"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {index + 1}. {question.text}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {question.required ? 'Required' : 'Optional'}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Expected:{' '}
                      {(question.expectedAnswer ?? '').trim()
                        ? question.expectedAnswer.slice(0, 120)
                        : '—'}
                      {(question.expectedAnswer ?? '').length > 120 ? '…' : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-row-reverse justify-end gap-1">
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
                      variant="destructive"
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

      {evaluationEnabled && pendingReviews.length > 0 ? (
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
                    {item.answer.matchScore != null
                      ? `${Math.round(item.answer.matchScore)}%`
                      : 'No score'}
                  </Badge>
                </div>
                <p className="text-sm">{item.question?.text ?? 'Question'}</p>
                <p className="text-sm text-muted-foreground">Student: {item.answer.text || '—'}</p>
                <p className="text-xs text-muted-foreground">
                  Expected: {item.question?.expectedAnswer || '—'}
                </p>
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
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>Responses</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={importing || committingPoints}
              onClick={() =>
                void pickFile(
                  '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv',
                ).then((file) => {
                  if (file) void importPoints(file);
                })
              }
            >
              {importing ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Upload className="size-4" />
              )}
              Import points
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void downloadBlob(
                  `/api/reflections/admin/${id}/points/sample.xlsx`,
                  `reflection-${reflection.title}-points-template.xlsx`,
                )
              }
            >
              <Download className="size-4" />
              Points template
            </Button>
          </div>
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
                  <TableHead align="start">Student</TableHead>
                  <TableHead align="start">Submitted</TableHead>
                  <TableHead align="end">Points</TableHead>
                  {questions.map((question, i) => (
                    <TableHead key={question.id} align="start">
                      Q{i + 1}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {submissions.map((row) => {
                  const byQuestion = Object.fromEntries(row.answers.map((a) => [a.questionId, a]));
                  return (
                    <TableRow key={row.id}>
                      <TableCell align="start" wrap>
                        <div className="font-medium">{row.student.fullName ?? 'Student'}</div>
                        <div className="text-xs text-muted-foreground break-all">
                          {row.student.email}
                        </div>
                      </TableCell>
                      <TableCell
                        align="start"
                        className="whitespace-nowrap text-sm text-muted-foreground"
                      >
                        {formatDisplayDateTime(row.submittedAt)}
                      </TableCell>
                      <TableCell align="end" className="align-top">
                        {row.completedAt ? (
                          <div className="flex min-w-40 flex-col gap-2">
                            <div className="flex items-center justify-end gap-2">
                              <Input
                                type="number"
                                min={0}
                                max={responseMaxPoints}
                                className="h-9 w-20 tabular-nums"
                                value={
                                  pointDrafts[row.id] ??
                                  (row.points != null ? String(row.points) : '')
                                }
                                placeholder="—"
                                onChange={(e) =>
                                  setPointDrafts((prev) => ({ ...prev, [row.id]: e.target.value }))
                                }
                              />
                              <span className="text-xs text-muted-foreground tabular-nums">
                                / {responseMaxPoints}
                              </span>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={savingPointsId === row.id}
                              onClick={() => void saveSubmissionPoints(row.id)}
                            >
                              {savingPointsId === row.id ? (
                                <Spinner data-icon="inline-start" />
                              ) : null}
                              Save
                            </Button>
                            {row.points == null ? (
                              <span className="text-xs text-warning">Pending grading</span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">Incomplete</span>
                        )}
                      </TableCell>
                      {questions.map((question) => {
                        const answer = byQuestion[question.id];
                        if (!answer) {
                          return (
                            <TableCell
                              key={question.id}
                              align="start"
                              wrap
                              className="align-top text-sm"
                            >
                              —
                            </TableCell>
                          );
                        }
                        const badge = reviewBadge(answer.reviewStatus);
                        return (
                          <TableCell
                            key={question.id}
                            align="start"
                            wrap
                            className="align-top text-sm"
                          >
                            <p>{answer.text || '—'}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              <Badge
                                variant={badge.variant}
                                title={
                                  answer.matchScore != null
                                    ? `${Math.round(answer.matchScore)}% match`
                                    : 'No score'
                                }
                              >
                                {badge.label}
                              </Badge>
                              {answer.matchScore != null ? (
                                <span className="tabular-nums text-xs text-muted-foreground">
                                  {Math.round(answer.matchScore)}%
                                </span>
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
      <DeleteUserDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteOpen(false);
        }}
        kind="reflection"
        name={reflection.title}
        loading={deleting}
        onConfirm={(password) => void deleteReflection(password)}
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
      <Dialog
        open={Boolean(pointsImportPreview)}
        onOpenChange={(open) => !open && !committingPoints && setPointsImportPreview(null)}
      >
        <DialogContent className="max-w-2xl">
          {pointsImportPreview ? (
            <>
              <DialogHeader>
                <DialogTitle>Import reflection points</DialogTitle>
                <DialogDescription>
                  {pointsImportPreview.reflection.title} — max{' '}
                  {pointsImportPreview.reflection.maxPoints} points
                </DialogDescription>
              </DialogHeader>
              <p className="text-sm">
                <span className="font-medium text-brand-green">
                  {pointsImportPreview.validCount} valid
                </span>
                {' · '}
                <span className="font-medium text-destructive">
                  {pointsImportPreview.errorCount} errors
                </span>
              </p>
              {pointsImportPreview.errors.length > 0 ? (
                <ul className="max-h-40 list-none space-y-2 overflow-auto rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
                  {pointsImportPreview.errors.map((e) => (
                    <li
                      key={`${e.row}-${e.email}-${e.message.slice(0, 24)}`}
                      className="min-w-0 wrap-break-word"
                    >
                      {e.message}
                    </li>
                  ))}
                </ul>
              ) : null}
              {pointsImportPreview.valid.length > 0 ? (
                <div className="max-h-52 overflow-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead align="start">Student</TableHead>
                        <TableHead align="end">Points</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pointsImportPreview.valid.slice(0, 50).map((row) => (
                        <TableRow key={row.submissionId}>
                          <TableCell align="start" wrap>
                            {row.displayName}
                          </TableCell>
                          <TableCell align="end" className="tabular-nums">
                            {row.points}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : null}
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setPointsImportPreview(null)}
                  disabled={committingPoints}
                >
                  Cancel
                </Button>
                <Button
                  disabled={!pointsImportPreview.valid.length || committingPoints}
                  onClick={() => void commitPointsImport()}
                >
                  {committingPoints ? <Spinner data-icon="inline-start" /> : null}
                  Import {pointsImportPreview.validCount} row
                  {pointsImportPreview.validCount === 1 ? '' : 's'}
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={!!importResult} onOpenChange={(open) => !open && setImportResult(null)}>
        <DialogContent>
          {importResult ? (
            <>
              <DialogHeader>
                <DialogTitle>{importResult.title}</DialogTitle>
                <DialogDescription>{importResult.summary}</DialogDescription>
              </DialogHeader>
              {importResult.created != null ? (
                <p className="text-sm text-muted-foreground">{importResult.created} created</p>
              ) : null}
              {importResult.issues.length > 0 ? (
                <ul className="max-h-60 list-none space-y-2 overflow-auto rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
                  {importResult.issues.map((issue, index) => (
                    <li key={`${index}-${issue.slice(0, 32)}`} className="min-w-0 wrap-break-word">
                      {issue}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
