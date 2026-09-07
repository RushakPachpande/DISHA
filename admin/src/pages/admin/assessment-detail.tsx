import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  ArrowLeft,
  Download,
  FilterX,
  Plus,
  Power,
  PowerOff,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { EnneagramReport, type EnneagramResult } from '@/components/enneagram-report';
import { PageHeader } from '@/components/page-header';
import { TableSelectBar, TableSelectCheckbox } from '@/components/table-select-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker, TimePicker } from '@/components/ui/date-time-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useDebounce } from '@/hooks/use-debounce';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useAuth } from '@/hooks/use-auth';
import { api, ApiError } from '@/lib/api';
import {
  calendarYmd,
  combineIstIso,
  formatDisplayDate,
  formatDisplayDateTimeRange,
  formatTimeHm,
} from '@/lib/format-datetime';
import { downloadApiBlob } from '@/lib/reports-export';

type Question = {
  id: string;
  text: string;
  setKey: string;
  questionNo: number;
  orderIndex: number;
  active: boolean;
};

type Assessment = {
  id: string;
  name: string;
  type: string;
  status: 'draft' | 'published' | 'closed';
  scheduledDate: string;
  startsAt: string;
  endsAt: string;
  startTime?: string;
  endTime?: string;
  durationSeconds: number;
  requireAttendance: boolean;
  resultVisible: boolean;
  allowPrevious: boolean;
  questions: Question[];
  _count: { questions: number; attempts: number };
};

type ResultRow = {
  id: string;
  status: string;
  complete: boolean;
  startedAt: string;
  submittedAt: string | null;
  student: { id: string; fullName: string | null; email: string; groupName: string | null };
  answeredCount: number;
  result: EnneagramResult | null;
};

type ReattemptMode = 'continue' | 'restart';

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

function attemptStatusBadge(row: ResultRow) {
  if (row.status === 'in_progress') return <Badge variant="outline">In progress</Badge>;
  if (row.complete) return <Badge variant="success">Complete</Badge>;
  return <Badge variant="secondary">Incomplete</Badge>;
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

export function AssessmentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: ['assessment', id],
    queryFn: () => api<{ assessment: Assessment }>(`/api/assessments/${id}`),
    enabled: Boolean(id),
  });
  const results = useQuery({
    queryKey: ['assessment-results', id],
    queryFn: () => api<{ attempts: ResultRow[] }>(`/api/assessments/${id}/results`),
    enabled: Boolean(id),
  });
  const a = detail.data?.assessment;
  const [qForm, setQForm] = useState({ text: '', setKey: 'SET I', questionNo: 1 });
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    kind: 'success' | 'error';
    title: string;
    summary: string;
    issues: string[];
    imported?: number;
  } | null>(null);
  const [report, setReport] = useState<{
    attemptId: string;
    name: string;
    analyzedAt?: string;
    result: EnneagramResult;
  } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteAttemptRow, setDeleteAttemptRow] = useState<ResultRow | null>(null);
  const [deletingAttempt, setDeletingAttempt] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [name, setName] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [requireAttendance, setRequireAttendance] = useState(false);
  const [resultVisible, setResultVisible] = useState(true);
  const [allowPrevious, setAllowPrevious] = useState(false);
  const [statementQ, setStatementQ] = useState('');
  const [resultQ, setResultQ] = useState('');
  const statementSearch = useDebounce(statementQ, 1000).trim().toLowerCase();
  const resultSearch = useDebounce(resultQ, 1000).trim().toLowerCase();
  const [deleteStatements, setDeleteStatements] = useState<'selected' | 'all' | null>(null);
  const [deletingStatements, setDeletingStatements] = useState(false);
  const [reattempt, setReattempt] = useState<{
    mode: ReattemptMode;
    scope: 'one' | 'selected' | 'all';
    studentId?: string;
  } | null>(null);
  const [reattempting, setReattempting] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState<'publish' | 'close' | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);

  useEffect(() => {
    if (!a) return;
    setName(a.name);
    setScheduledDate(calendarYmd(a.scheduledDate));
    setStartTime(a.startTime ?? formatTimeHm(a.startsAt));
    setEndTime(a.endTime ?? formatTimeHm(a.endsAt));
    setDurationMinutes(Math.max(1, Math.round(a.durationSeconds / 60)));
    setRequireAttendance(a.requireAttendance);
    setResultVisible(a.resultVisible);
    setAllowPrevious(Boolean(a.allowPrevious));
  }, [a]);

  const filteredQuestions = useMemo(() => {
    const rows = a?.questions ?? [];
    if (!statementSearch) return rows;
    return rows.filter(
      (row) =>
        row.setKey.toLowerCase().includes(statementSearch) ||
        String(row.questionNo).includes(statementSearch) ||
        row.text.toLowerCase().includes(statementSearch),
    );
  }, [a?.questions, statementSearch]);

  const filteredAttempts = useMemo(() => {
    const rows = results.data?.attempts ?? [];
    if (!resultSearch) return rows;
    return rows.filter((row) => {
      const name = (row.student.fullName ?? '').toLowerCase();
      const email = row.student.email.toLowerCase();
      const group = (row.student.groupName ?? '').toLowerCase();
      return (
        name.includes(resultSearch) || email.includes(resultSearch) || group.includes(resultSearch)
      );
    });
  }, [results.data?.attempts, resultSearch]);

  const questionIds = useMemo(() => filteredQuestions.map((row) => row.id), [filteredQuestions]);
  const allQuestionIds = useMemo(() => (a?.questions ?? []).map((row) => row.id), [a?.questions]);
  const questionSelection = useTableSelection({
    pageIds: questionIds,
    allIds: allQuestionIds,
    filterKey: statementSearch,
    pageKey: 'statements',
  });

  const attemptIds = useMemo(() => filteredAttempts.map((row) => row.id), [filteredAttempts]);
  const allAttemptIds = useMemo(
    () => (results.data?.attempts ?? []).map((row) => row.id),
    [results.data?.attempts],
  );
  const attemptSelection = useTableSelection({
    pageIds: attemptIds,
    allIds: allAttemptIds,
    filterKey: resultSearch,
    pageKey: 'results',
  });

  const selectedAttempts = useMemo(
    () => (results.data?.attempts ?? []).filter((row) => attemptSelection.selectedIds.has(row.id)),
    [results.data?.attempts, attemptSelection.selectedIds],
  );
  const selectedHasIncomplete = selectedAttempts.some((row) => !row.complete);

  async function addQuestion(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    setAdding(true);
    try {
      await api(`/api/assessments/${id}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          text: qForm.text.trim(),
          setKey: qForm.setKey,
          questionNo: Number(qForm.questionNo),
        }),
      });
      toast.success('Statement added');
      setQForm((prev) => ({ ...prev, text: '', questionNo: prev.questionNo + 1 }));
      await qc.invalidateQueries({ queryKey: ['assessment', id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not add statement');
    } finally {
      setAdding(false);
    }
  }

  async function importFile() {
    if (!id) return;
    const file = await pickFile('.xlsx,.csv');
    if (!file) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{ imported: number }>(`/api/assessments/${id}/import`, {
        method: 'POST',
        body: fd,
      });
      setImportResult({
        kind: 'success',
        title: 'Import complete',
        summary: `Added ${res.imported} statement${res.imported === 1 ? '' : 's'} to this assessment.`,
        issues: [],
        imported: res.imported,
      });
      await qc.invalidateQueries({ queryKey: ['assessment', id] });
    } catch (err) {
      const data =
        err instanceof ApiError && err.data && typeof err.data === 'object'
          ? (err.data as { issues?: unknown; error?: unknown })
          : null;
      const issues = Array.isArray(data?.issues)
        ? data.issues.filter((item): item is string => typeof item === 'string')
        : [];
      setImportResult({
        kind: 'error',
        title: 'Could not import the file. Check the format and try again.',
        summary:
          err instanceof ApiError
            ? err.message
            : 'Could not import statements. Check the file and try again.',
        issues,
        imported: 0,
      });
    } finally {
      setImporting(false);
    }
  }

  async function confirmDeleteStatements() {
    if (!id || !deleteStatements) return;
    setDeletingStatements(true);
    try {
      const body =
        deleteStatements === 'all'
          ? { all: true as const }
          : { ids: [...questionSelection.selectedIds] };
      const res = await api<{ deleted: number }>(`/api/assessments/${id}/questions/bulk-delete`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      toast.success(`Deleted ${res.deleted} statement${res.deleted === 1 ? '' : 's'}`);
      questionSelection.clear();
      setDeleteStatements(null);
      await qc.invalidateQueries({ queryKey: ['assessment', id] });
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not delete. Refresh the page and try again.',
      );
    } finally {
      setDeletingStatements(false);
    }
  }

  async function confirmReattempt() {
    if (!id || !reattempt) return;
    setReattempting(true);
    try {
      const body =
        reattempt.scope === 'all'
          ? { mode: reattempt.mode, all: true as const }
          : reattempt.scope === 'one'
            ? { mode: reattempt.mode, studentId: reattempt.studentId }
            : {
                mode: reattempt.mode,
                studentIds: selectedAttempts.map((row) => row.student.id),
              };
      const res = await api<{ continued: number; restarted: number; skipped: number }>(
        `/api/assessments/${id}/reset`,
        { method: 'POST', body: JSON.stringify(body) },
      );
      const parts = [
        res.continued ? `${res.continued} continued` : null,
        res.restarted ? `${res.restarted} started over` : null,
        res.skipped ? `${res.skipped} skipped (already complete)` : null,
      ].filter(Boolean);
      toast.success(parts.join(' · ') || 'Re-attempt granted');
      attemptSelection.clear();
      setReattempt(null);
      await qc.invalidateQueries({ queryKey: ['assessment-results', id] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Re-attempt failed');
    } finally {
      setReattempting(false);
    }
  }

  async function deleteAttempt(password: string) {
    if (!id || !deleteAttemptRow) return;
    setDeletingAttempt(true);
    try {
      await api(`/api/assessments/${id}/attempts/${deleteAttemptRow.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      toast.success('Attempt deleted');
      if (report?.attemptId === deleteAttemptRow.id) {
        setReport(null);
      }
      attemptSelection.toggleOne(deleteAttemptRow.id, false);
      setDeleteAttemptRow(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['assessment-results', id] }),
        qc.invalidateQueries({ queryKey: ['assessment', id] }),
      ]);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not delete. Refresh the page and try again.',
      );
    } finally {
      setDeletingAttempt(false);
    }
  }

  async function saveSettings(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    const startsAt = combineIstIso(scheduledDate, startTime);
    const endsAt = combineIstIso(scheduledDate, endTime);
    if (!startsAt || !endsAt) {
      toast.error('Enter a valid window');
      return;
    }
    setSavingSettings(true);
    try {
      await api(`/api/assessments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          scheduledDate,
          startTime,
          endTime,
          startsAt,
          endsAt,
          durationSeconds: Math.round(durationMinutes * 60),
          requireAttendance,
          resultVisible,
          allowPrevious,
        }),
      });
      toast.success('Settings saved');
      await qc.invalidateQueries({ queryKey: ['assessment', id] });
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not save. Check the form and try again.',
      );
    } finally {
      setSavingSettings(false);
    }
  }

  async function onStatusConfirm() {
    if (!id || !statusConfirm || !a) return;
    setStatusSaving(true);
    try {
      await api(`/api/assessments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: statusConfirm === 'publish' ? 'published' : 'closed' }),
      });
      toast.success(
        statusConfirm === 'publish'
          ? a.status === 'closed'
            ? 'Assessment republished'
            : 'Assessment published'
          : 'Assessment closed',
      );
      setStatusConfirm(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['assessment', id] }),
        qc.invalidateQueries({ queryKey: ['assessments'] }),
      ]);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    } finally {
      setStatusSaving(false);
    }
  }

  if (detail.isPending || !a) return <Skeleton className="h-64" />;

  const questionCount = a.questions.length;

  function openReport(row: ResultRow) {
    if (!row.result) return;
    setReport({
      attemptId: row.id,
      name: row.student.fullName ?? row.student.email,
      analyzedAt: row.submittedAt ? formatDisplayDate(row.submittedAt) : undefined,
      result: row.result,
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" className="w-fit" asChild>
          <Link to="/admin/assessments">
            <ArrowLeft /> Back
          </Link>
        </Button>
        {isAdmin ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => void importFile()} disabled={importing}>
              <Upload />
              {importing ? 'Importing…' : 'Import Excel'}
            </Button>
            <Button
              variant="outline"
              disabled={a.questions.length === 0}
              onClick={() =>
                void downloadApiBlob(
                  `/api/assessments/${id}/questions/export.xlsx`,
                  `${a.name.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'assessment'}-questions.xlsx`,
                ).catch((err) =>
                  toast.error(err instanceof ApiError ? err.message : 'Could not export questions'),
                )
              }
            >
              <Download />
              Export questions
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                void downloadApiBlob(
                  `/api/assessments/${id}/questions/sample.xlsx`,
                  'assessment-questions-sample.xlsx',
                )
              }
            >
              Sample template
            </Button>
            <Button
              variant="destructive"
              onClick={() => setDeleteStatements('all')}
              disabled={a.questions.length === 0}
            >
              <Trash2 />
              Delete all
            </Button>
          </div>
        ) : null}
      </div>
      <PageHeader
        title={a.name}
        description={`${a.type} · ${formatDisplayDateTimeRange(a.startsAt, a.endsAt)} · ${Math.round(a.durationSeconds / 60)} min`}
        titleAddon={
          <Badge
            variant={
              a.status === 'published' ? 'success' : a.status === 'closed' ? 'secondary' : 'outline'
            }
          >
            {a.status}
          </Badge>
        }
        actions={
          isAdmin ? (
            <div className="flex flex-wrap items-center gap-2">
              {a.status === 'published' ? (
                <Button variant="outline" onClick={() => setStatusConfirm('close')}>
                  <PowerOff className="size-4" />
                  Close
                </Button>
              ) : (
                <Button variant="outline" onClick={() => setStatusConfirm('publish')}>
                  <Power className="size-4" />
                  {a.status === 'closed' ? 'Republish' : 'Publish'}
                </Button>
              )}
            </div>
          ) : null
        }
      />

      <Tabs defaultValue="questions">
        <TabsList>
          <TabsTrigger value="questions">Statements</TabsTrigger>
          <TabsTrigger value="results">Results</TabsTrigger>
          {isAdmin ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="questions" className="flex flex-col gap-4">
          {isAdmin ? (
            <form className="flex flex-col gap-3 rounded-lg border p-4" onSubmit={addQuestion}>
              <div className="flex flex-col gap-2">
                <Label>Statement</Label>
                <Textarea
                  value={qForm.text}
                  onChange={(e) => setQForm((p) => ({ ...p, text: e.target.value }))}
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <div className="flex flex-col gap-2">
                  <Label>Set</Label>
                  <Input
                    value={qForm.setKey}
                    onChange={(e) => setQForm((p) => ({ ...p, setKey: e.target.value }))}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>No.</Label>
                  <Input
                    type="number"
                    min={1}
                    max={9}
                    value={qForm.questionNo}
                    onChange={(e) =>
                      setQForm((p) => ({ ...p, questionNo: Number(e.target.value) }))
                    }
                  />
                </div>
                <div className="flex items-end">
                  <Button className="w-full md:w-auto" type="submit" disabled={adding}>
                    <Plus />
                    Add
                  </Button>
                </div>
              </div>
            </form>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="w-full pl-9"
                value={statementQ}
                onChange={(e) => setStatementQ(e.target.value)}
                placeholder="Search statements"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0"
              disabled={!statementQ}
              aria-label="Clear filters"
              title="Clear filters"
              onClick={() => setStatementQ('')}
            >
              <FilterX className="size-4" />
            </Button>
          </div>
          {isAdmin ? (
            <TableSelectBar selection={questionSelection}>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setDeleteStatements('selected')}
              >
                <Trash2 className="size-4" />
                Delete selected
              </Button>
            </TableSelectBar>
          ) : null}
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  {isAdmin ? (
                    <TableHead className="w-10">
                      <TableSelectCheckbox selection={questionSelection} entityLabel="statements" />
                    </TableHead>
                  ) : null}
                  <TableHead align="start">Set</TableHead>
                  <TableHead align="end">No.</TableHead>
                  <TableHead align="start">Statement</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredQuestions.map((row) => (
                  <TableRow key={row.id}>
                    {isAdmin ? (
                      <TableCell>
                        <Checkbox
                          checked={questionSelection.selectedIds.has(row.id)}
                          onCheckedChange={(checked) =>
                            questionSelection.toggleOne(row.id, checked === true)
                          }
                          aria-label={`Select ${row.setKey} ${row.questionNo}`}
                        />
                      </TableCell>
                    ) : null}
                    <TableCell align="start" className="font-medium">
                      {row.setKey}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {row.questionNo}
                    </TableCell>
                    <TableCell align="start" wrap>
                      {row.text}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="results" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="w-full pl-9"
                value={resultQ}
                onChange={(e) => setResultQ(e.target.value)}
                placeholder="Search students"
              />
            </div>
            {isAdmin ? (
              <Button
                variant="outline"
                className="shrink-0"
                onClick={() => setReattempt({ mode: 'restart', scope: 'all' })}
                disabled={(results.data?.attempts ?? []).length === 0}
              >
                Re-attempt all
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0"
              disabled={!resultQ}
              aria-label="Clear filters"
              title="Clear filters"
              onClick={() => setResultQ('')}
            >
              <FilterX className="size-4" />
            </Button>
          </div>
          {isAdmin ? (
            <TableSelectBar selection={attemptSelection}>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setReattempt({
                    mode: selectedHasIncomplete ? 'continue' : 'restart',
                    scope: 'selected',
                  })
                }
              >
                Re-attempt selected
              </Button>
            </TableSelectBar>
          ) : null}
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  {isAdmin ? (
                    <TableHead className="w-10">
                      <TableSelectCheckbox selection={attemptSelection} entityLabel="attempts" />
                    </TableHead>
                  ) : null}
                  <TableHead align="start">Student</TableHead>
                  <TableHead align="start">Group</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead align="end">Answered</TableHead>
                  {isAdmin ? <TableHead /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAttempts.map((row) => (
                  <TableRow
                    key={row.id}
                    className={row.result ? 'cursor-pointer' : undefined}
                    onClick={row.result ? () => openReport(row) : undefined}
                  >
                    {isAdmin ? (
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={attemptSelection.selectedIds.has(row.id)}
                          onCheckedChange={(checked) =>
                            attemptSelection.toggleOne(row.id, checked === true)
                          }
                          aria-label={`Select ${row.student.fullName ?? row.student.email}`}
                        />
                      </TableCell>
                    ) : null}
                    <TableCell align="start" wrap className="font-medium">
                      {row.student.fullName ?? row.student.email}
                    </TableCell>
                    <TableCell align="start" wrap className="text-primary">
                      {row.student.groupName ?? '—'}
                    </TableCell>
                    <TableCell>{attemptStatusBadge(row)}</TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {row.answeredCount}/{questionCount}
                    </TableCell>
                    {isAdmin ? (
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-row-reverse flex-wrap justify-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setReattempt({
                                mode: row.complete ? 'restart' : 'continue',
                                scope: 'one',
                                studentId: row.student.id,
                              })
                            }
                          >
                            Re-attempt
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => setDeleteAttemptRow(row)}
                            aria-label={`Delete attempt for ${row.student.fullName ?? row.student.email}`}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {isAdmin ? (
          <TabsContent value="settings">
            <form className="flex max-w-xl flex-col gap-4" onSubmit={saveSettings}>
              <div className="flex flex-col gap-2">
                <Label>Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Scheduled date</Label>
                <DatePicker
                  value={parseLocalDate(scheduledDate)}
                  onChange={(d) => setScheduledDate(d ? format(d, 'yyyy-MM-dd') : '')}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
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
              <div className="flex flex-col gap-2">
                <Label>Overall timer (minutes)</Label>
                <Input
                  type="number"
                  min={1}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                />
              </div>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <span>Require attendance</span>
                <Switch checked={requireAttendance} onCheckedChange={setRequireAttendance} />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <span>Show report to student</span>
                <Switch checked={resultVisible} onCheckedChange={setResultVisible} />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <span>
                  <span className="block">Allow previous</span>
                  <span className="text-muted-foreground">
                    Students can go back to earlier statements.
                  </span>
                </span>
                <Switch checked={allowPrevious} onCheckedChange={setAllowPrevious} />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={savingSettings}>
                  {savingSettings ? 'Saving…' : 'Save settings'}
                </Button>
                <Button type="button" variant="destructive" onClick={() => setDeleteOpen(true)}>
                  Delete
                </Button>
              </div>
            </form>
          </TabsContent>
        ) : null}
      </Tabs>

      <Dialog
        open={Boolean(report)}
        onOpenChange={(open) => {
          if (!open) setReport(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Personality report</DialogTitle>
          </DialogHeader>
          {report ? (
            <EnneagramReport
              name={report.name}
              analyzedAt={report.analyzedAt}
              result={report.result}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(reattempt)}
        onOpenChange={(open) => {
          if (!open && !reattempting) setReattempt(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Grant a re-attempt?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Continue keeps saved answers and gives a new timer. Start over wipes answers. Complete
            attempts can only start over.
          </p>
          <RadioGroup
            value={reattempt?.mode}
            onValueChange={(value) =>
              setReattempt((prev) => (prev ? { ...prev, mode: value as ReattemptMode } : prev))
            }
            className="gap-3"
          >
            <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
              <RadioGroupItem
                value="continue"
                disabled={
                  reattempt?.scope === 'one'
                    ? !filteredAttempts.find(
                        (row) => row.student.id === reattempt.studentId && !row.complete,
                      )
                    : reattempt?.scope === 'selected'
                      ? !selectedHasIncomplete
                      : !(results.data?.attempts ?? []).some((row) => !row.complete)
                }
              />
              <span>
                <span className="font-medium">Continue from where they left</span>
                <span className="mt-0.5 block text-muted-foreground">
                  Incomplete attempts only. Saved Yes/No answers stay.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
              <RadioGroupItem value="restart" />
              <span>
                <span className="font-medium">Start over</span>
                <span className="mt-0.5 block text-muted-foreground">
                  Clears answers and the report, then a fresh timer.
                </span>
              </span>
            </label>
          </RadioGroup>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReattempt(null)} disabled={reattempting}>
              Cancel
            </Button>
            <Button onClick={() => void confirmReattempt()} disabled={reattempting}>
              {reattempting ? 'Granting…' : 'Grant re-attempt'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!importResult} onOpenChange={(next) => !next && setImportResult(null)}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-lg">
          {importResult ? (
            <>
              <DialogHeader>
                <DialogTitle>{importResult.title}</DialogTitle>
                <DialogDescription className="text-left">{importResult.summary}</DialogDescription>
              </DialogHeader>
              {importResult.imported != null ? (
                <p className="text-sm text-muted-foreground">
                  {importResult.imported} imported
                  {importResult.issues.length
                    ? ` · ${importResult.issues.length} issue${importResult.issues.length === 1 ? '' : 's'}`
                    : ''}
                </p>
              ) : null}
              {importResult.issues.length > 0 ? (
                <ul className="max-h-60 list-none space-y-2 overflow-y-auto rounded-lg border bg-muted/40 p-3 text-sm">
                  {importResult.issues.map((issue, index) => (
                    <li key={`${index}-${issue.slice(0, 32)}`} className="flex gap-2">
                      <span className="shrink-0 text-muted-foreground">{index + 1}.</span>
                      <span className="min-w-0 wrap-break-word">{issue}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <DialogFooter>
                <Button onClick={() => setImportResult(null)}>Close</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteStatements)}
        onOpenChange={(open) => {
          if (!open) setDeleteStatements(null);
        }}
        title={
          deleteStatements === 'all' ? 'Delete all statements?' : 'Delete selected statements?'
        }
        description="Saved answers for these statements will also be removed."
        confirmLabel="Delete"
        variant="destructive"
        loading={deletingStatements}
        onConfirm={() => void confirmDeleteStatements()}
      />

      <DeleteUserDialog
        open={Boolean(deleteAttemptRow)}
        onOpenChange={(open) => {
          if (!open && !deletingAttempt) setDeleteAttemptRow(null);
        }}
        kind="assessmentAttempt"
        name={deleteAttemptRow?.student.fullName ?? deleteAttemptRow?.student.email ?? 'Student'}
        email={deleteAttemptRow?.student.email}
        loading={deletingAttempt}
        onConfirm={(password) => void deleteAttempt(password)}
      />

      <DeleteUserDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        kind="assessment"
        name={a.name}
        onConfirm={async (password) => {
          await api(`/api/assessments/${id}`, {
            method: 'DELETE',
            body: JSON.stringify({ password }),
          });
          toast.success('Assessment deleted');
          navigate('/admin/assessments');
        }}
      />

      <ConfirmDialog
        open={!!statusConfirm}
        onOpenChange={(next) => {
          if (!next) setStatusConfirm(null);
        }}
        title={
          statusConfirm === 'close'
            ? 'Close assessment?'
            : a.status === 'closed'
              ? 'Republish assessment?'
              : 'Publish assessment?'
        }
        description={
          statusConfirm === 'close'
            ? `Students will no longer be able to start “${a.name}”.`
            : a.status === 'closed'
              ? `Republish “${a.name}” so students can take it again during the scheduled window. Update the window in settings if needed.`
              : `Publish “${a.name}” so students can take it during the scheduled window.`
        }
        confirmLabel={
          statusConfirm === 'close' ? 'Close' : a.status === 'closed' ? 'Republish' : 'Publish'
        }
        variant={statusConfirm === 'close' ? 'warning' : 'default'}
        loading={statusSaving}
        onConfirm={() => void onStatusConfirm()}
      />
    </div>
  );
}
