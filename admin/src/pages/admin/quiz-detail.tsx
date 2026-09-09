import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FilterX,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { AdminPagination } from '@/components/admin-pagination';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { SortableHead } from '@/components/sortable-head';
import { TableSelectBar, TableSelectCheckbox } from '@/components/table-select-bar';
import { TableSortSelect } from '@/components/table-sort-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useDebounce } from '@/hooks/use-debounce';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useTableSort } from '@/hooks/use-table-sort';
import { QuizReviewOption } from '@/components/quiz-review';
import { optionReviewState } from '@/lib/quiz-review-utils';
import { api, ApiError, assetUrl } from '@/lib/api';
import {
  canExportQuiz,
  downloadQuizExport,
  EXPORT_DISABLED_HINT,
  quizExportFilename,
} from '@/lib/quiz-export';
import {
  calendarYmd,
  combineIstIso,
  formatDisplayDateTime,
  formatDisplayDateTimeRange,
  formatTimeHm,
} from '@/lib/format-datetime';
import { sortRecords } from '@/lib/sort-records';
import { randomId } from '@/lib/utils';

type QuestionSortKey = 'text' | 'type' | 'status';

const QUESTION_SORT_OPTIONS: { value: QuestionSortKey; label: string }[] = [
  { value: 'text', label: 'Question' },
  { value: 'type', label: 'Type' },
  { value: 'status', label: 'Status' },
];

const QUESTION_TYPES = [
  { value: 'single_mcq', label: 'Single choice' },
  { value: 'multiple_mcq', label: 'Multiple choice' },
] as const;

type QuestionType = (typeof QUESTION_TYPES)[number]['value'];

type Option = {
  id: string;
  text: string;
  isCorrect: boolean;
  orderIndex: number;
};

type Question = {
  id: string;
  quizId?: string;
  type: QuestionType | string;
  text: string;
  imagePath: string | null;
  active: boolean;
  options: Option[];
};

type Quiz = {
  id: string;
  name: string;
  status: string;
  scheduledDate: string;
  startsAt: string;
  endsAt: string;
  startTime?: string;
  endTime?: string;
  durationSeconds: number;
  requireAttendance: boolean;
  requireGeofence: boolean;
  allowPrevious: boolean;
  questionShuffle: boolean;
  optionShuffle: boolean;
  scoreVisible: boolean;
  answersVisible: boolean;
  dailyLeaderboardVisible: boolean;
  overallLeaderboardVisible: boolean;
  dailyGroupLeaderboardVisible: boolean;
  overallGroupLeaderboardVisible: boolean;
  countsForGroupLeaderboard: boolean;
  questions: Question[];
  _count: { attempts: number; reattemptGrants: number };
};

type QuizAttemptRow = {
  id: string;
  status: string;
  score: number;
  maxScore: number;
  startedAt: string;
  submittedAt: string | null;
  disqualified: boolean;
  disqualifiedAt: string | null;
  disqualifiedNote: string | null;
  student: {
    id: string;
    fullName: string | null;
    email: string;
    groupName: string | null;
  };
};

type QuizResponsesPayload = {
  quiz: { id: string; name: string; status: string; scheduledDate: string };
  attempts: QuizAttemptRow[];
};

type AdminAttemptReview = {
  id: string;
  quizName: string;
  status: string;
  score: number | null;
  maxScore: number;
  questions: {
    id: string;
    text: string;
    imagePath: string | null;
    isCorrect?: boolean | null;
    selectedOptionIds: string[];
    options: { id: string; text: string; isCorrect?: boolean }[];
  }[];
};

type ReattemptMode = 'continue' | 'restart';

type QuizReattemptGrant = {
  id: string;
  mode: string;
  note: string | null;
  grantedAt: string;
  consumedAt: string | null;
  student: {
    id: string;
    fullName: string | null;
    email: string;
    groupName: string | null;
  };
};

type OptionRow = { id: string; text: string; correct: boolean };

type QuestionForm = {
  text: string;
  type: QuestionType;
  options: OptionRow[];
  imagePath: string;
  active: boolean;
};

type QuizForm = {
  name: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  requireAttendance: boolean;
  requireGeofence: boolean;
  allowPrevious: boolean;
  questionShuffle: boolean;
  optionShuffle: boolean;
  scoreVisible: boolean;
  answersVisible: boolean;
  dailyLeaderboardVisible: boolean;
  overallLeaderboardVisible: boolean;
  dailyGroupLeaderboardVisible: boolean;
  overallGroupLeaderboardVisible: boolean;
  countsForGroupLeaderboard: boolean;
};

type ImportResult = {
  kind: 'success' | 'warning' | 'error';
  title: string;
  summary: string;
  issues: string[];
  created?: number;
  skippedWrongQuiz?: number;
};

function parseLocalDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseTime(value: string): Date | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date();
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d;
}

function statusVariant(status: string): 'success' | 'warning' | 'outline' {
  if (status === 'published') return 'success';
  if (status === 'draft') return 'warning';
  return 'outline';
}

function attemptStatusLabel(status: string) {
  if (status === 'in_progress') return 'In progress';
  if (status === 'auto_submitted') return 'Auto-submitted';
  if (status === 'submitted') return 'Submitted';
  return status.replaceAll('_', ' ');
}

function attemptStatusVariant(status: string): 'success' | 'warning' | 'outline' {
  if (status === 'in_progress') return 'warning';
  if (status === 'submitted' || status === 'auto_submitted') return 'success';
  return 'outline';
}

function canReviewAttempt(status: string) {
  return status === 'submitted' || status === 'auto_submitted';
}

function reviewQuestionStatus(question: AdminAttemptReview['questions'][number]) {
  if (question.selectedOptionIds.length === 0) {
    return { label: 'Unanswered', variant: 'outline' as const };
  }
  if (question.isCorrect === true) return { label: 'Correct', variant: 'success' as const };
  if (question.isCorrect === false) return { label: 'Incorrect', variant: 'warning' as const };
  return { label: 'Answered', variant: 'outline' as const };
}

function questionTypeLabel(type: string) {
  return QUESTION_TYPES.find((t) => t.value === type)?.label ?? type;
}

function newOption(partial?: Partial<OptionRow>): OptionRow {
  return { id: randomId(), text: '', correct: false, ...partial };
}

function defaultOptions(): OptionRow[] {
  return [newOption({ correct: true }), newOption(), newOption(), newOption()];
}

function emptyQuestionForm(type: QuestionType = 'single_mcq'): QuestionForm {
  return { text: '', type, options: defaultOptions(), imagePath: '', active: true };
}

function mapOptionsOnTypeChange(prev: QuestionForm, nextType: QuestionType): QuestionForm {
  const preserved = [...(prev.options.length ? prev.options : defaultOptions())];
  while (preserved.length < 4) preserved.push(newOption());
  if (nextType === 'multiple_mcq') {
    return { ...prev, type: nextType, options: preserved };
  }
  const firstCorrect = preserved.findIndex((o) => o.correct);
  return {
    ...prev,
    type: nextType,
    options: preserved.map((o, i) => ({
      ...o,
      correct: i === (firstCorrect >= 0 ? firstCorrect : 0),
    })),
  };
}

function toQuizForm(quiz: Quiz): QuizForm {
  return {
    name: quiz.name,
    scheduledDate: calendarYmd(quiz.scheduledDate),
    startTime: quiz.startTime || formatTimeHm(quiz.startsAt),
    endTime: quiz.endTime || formatTimeHm(quiz.endsAt),
    durationMinutes: Math.max(1, Math.round(quiz.durationSeconds / 60)),
    requireAttendance: quiz.requireAttendance,
    requireGeofence: quiz.requireGeofence,
    allowPrevious: quiz.allowPrevious,
    questionShuffle: quiz.questionShuffle,
    optionShuffle: quiz.optionShuffle,
    scoreVisible: quiz.scoreVisible,
    answersVisible: quiz.answersVisible,
    dailyLeaderboardVisible: quiz.dailyLeaderboardVisible,
    overallLeaderboardVisible: quiz.overallLeaderboardVisible,
    dailyGroupLeaderboardVisible: quiz.dailyGroupLeaderboardVisible,
    overallGroupLeaderboardVisible: quiz.overallGroupLeaderboardVisible,
    countsForGroupLeaderboard: quiz.countsForGroupLeaderboard ?? true,
  };
}

function quizPayload(form: QuizForm) {
  const startsAt = combineIstIso(form.scheduledDate, form.startTime);
  const endsAt = combineIstIso(form.scheduledDate, form.endTime);
  if (!startsAt || !endsAt) {
    throw new Error('Enter a scheduled date plus starts at and ends at times');
  }
  const diffMs = new Date(endsAt).getTime() - new Date(startsAt).getTime();
  if (diffMs < 5 * 60 * 1000) {
    throw new Error('Ends at must be at least 5 minutes after starts at');
  }
  const durationSeconds = Math.round(form.durationMinutes * 60);
  if (durationSeconds < 30 || durationSeconds > 4 * 60 * 60) {
    throw new Error('Duration must be between 30 seconds and 4 hours');
  }
  return {
    name: form.name.trim(),
    scheduledDate: form.scheduledDate,
    startTime: form.startTime,
    endTime: form.endTime,
    startsAt,
    endsAt,
    durationSeconds,
    requireAttendance: form.requireAttendance,
    requireGeofence: form.requireGeofence,
    allowPrevious: form.allowPrevious,
    questionShuffle: form.questionShuffle,
    optionShuffle: form.optionShuffle,
    scoreVisible: form.scoreVisible,
    answersVisible: form.answersVisible,
    dailyLeaderboardVisible: form.dailyLeaderboardVisible,
    overallLeaderboardVisible: form.overallLeaderboardVisible,
    dailyGroupLeaderboardVisible: form.dailyGroupLeaderboardVisible,
    overallGroupLeaderboardVisible: form.overallGroupLeaderboardVisible,
    countsForGroupLeaderboard: form.countsForGroupLeaderboard,
  };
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

export function QuizDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const qc = useQueryClient();
  const activeTab =
    searchParams.get('tab') === 'responses'
      ? 'responses'
      : searchParams.get('tab') === 'reattempts'
        ? 'reattempts'
        : 'questions';
  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 1000).trim();
  const [responseQ, setResponseQ] = useState('');
  const responseSearch = useDebounce(responseQ, 300).trim().toLowerCase();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { sortBy, sortDir, onSort, setSort } = useTableSort<QuestionSortKey>();
  const [questionOpen, setQuestionOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionForm, setQuestionForm] = useState<QuestionForm>(emptyQuestionForm);
  const [questionSaving, setQuestionSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Question | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkActiveOpen, setBulkActiveOpen] = useState(false);
  const [bulkInactiveOpen, setBulkInactiveOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [sampleConfirmOpen, setSampleConfirmOpen] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [quizForm, setQuizForm] = useState<QuizForm | null>(null);
  const [quizSaving, setQuizSaving] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState<'publish' | 'close' | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const [disqualifyTarget, setDisqualifyTarget] = useState<{
    disqualified: boolean;
    scope: 'one' | 'selected' | 'all';
    attemptId?: string;
    studentLabel?: string;
  } | null>(null);
  const [disqualifyNote, setDisqualifyNote] = useState('');
  const [disqualifySaving, setDisqualifySaving] = useState(false);
  const [disqualifyConfirmOpen, setDisqualifyConfirmOpen] = useState(false);
  const [deleteQuizOpen, setDeleteQuizOpen] = useState(false);
  const [deletingQuiz, setDeletingQuiz] = useState(false);
  const [questionErrors, setQuestionErrors] = useState<Record<string, string>>({});
  const [quizErrors, setQuizErrors] = useState<Record<string, string>>({});
  const [reattempt, setReattempt] = useState<{
    mode: ReattemptMode;
    scope: 'one' | 'selected' | 'all';
    studentId?: string;
  } | null>(null);
  const [reattemptNote, setReattemptNote] = useState('');
  const [reattempting, setReattempting] = useState(false);
  const [reattemptConfirmOpen, setReattemptConfirmOpen] = useState(false);
  const [deleteAttemptsTarget, setDeleteAttemptsTarget] = useState<{
    scope: 'one' | 'selected' | 'all';
    attemptId?: string;
    studentLabel?: string;
  } | null>(null);
  const [deletingAttempts, setDeletingAttempts] = useState(false);
  const [reviewAttemptId, setReviewAttemptId] = useState<string | null>(null);
  const [reviewStudentLabel, setReviewStudentLabel] = useState('');
  const isDevAdmin = import.meta.env.DEV;

  useEffect(() => {
    setPage(1);
  }, [searchQ, sortBy, sortDir]);

  const quizQuery = useQuery({
    queryKey: ['quiz', id],
    queryFn: () => api<{ quiz: Quiz }>(`/api/quizzes/${id}`),
    enabled: !!id,
  });
  const quiz = quizQuery.data?.quiz;

  const responsesQuery = useQuery({
    queryKey: ['quiz-responses', id],
    queryFn: () => api<QuizResponsesPayload>(`/api/quizzes/admin/${id}/responses`),
    enabled: !!id && activeTab === 'responses',
  });
  const grantsQuery = useQuery({
    queryKey: ['quiz-reattempts', id],
    queryFn: () => api<{ grants: QuizReattemptGrant[] }>(`/api/quizzes/admin/${id}/reattempts`),
    enabled: !!id && activeTab === 'reattempts',
  });

  const reviewQuery = useQuery({
    queryKey: ['quiz-attempt-review', id, reviewAttemptId],
    queryFn: () =>
      api<{ attempt: AdminAttemptReview }>(`/api/quizzes/admin/${id}/attempts/${reviewAttemptId}`),
    enabled: !!id && !!reviewAttemptId,
  });

  const filteredAttempts = useMemo(() => {
    const rows = responsesQuery.data?.attempts ?? [];
    if (!responseSearch) return rows;
    return rows.filter((attempt) => {
      const name = (attempt.student.fullName ?? '').toLowerCase();
      const email = attempt.student.email.toLowerCase();
      const group = (attempt.student.groupName ?? '').toLowerCase();
      return (
        name.includes(responseSearch) ||
        email.includes(responseSearch) ||
        group.includes(responseSearch)
      );
    });
  }, [responsesQuery.data?.attempts, responseSearch]);

  const attemptPageIds = useMemo(() => filteredAttempts.map((row) => row.id), [filteredAttempts]);
  const allAttemptIds = useMemo(
    () => (responsesQuery.data?.attempts ?? []).map((row) => row.id),
    [responsesQuery.data?.attempts],
  );
  const attemptSelection = useTableSelection({
    pageIds: attemptPageIds,
    allIds: allAttemptIds,
    filterKey: responseSearch,
    pageKey: 'responses',
  });
  const selectedAttempts = useMemo(
    () =>
      (responsesQuery.data?.attempts ?? []).filter((row) =>
        attemptSelection.selectedIds.has(row.id),
      ),
    [responsesQuery.data?.attempts, attemptSelection.selectedIds],
  );
  const selectedHasIncomplete = selectedAttempts.some((row) => row.status === 'in_progress');
  const selectedHasQualified = selectedAttempts.some((row) => !row.disqualified);
  const selectedHasDisqualified = selectedAttempts.some((row) => row.disqualified);
  const hasReattemptGrants = (quiz?._count.reattemptGrants ?? 0) > 0;

  useEffect(() => {
    if (activeTab === 'reattempts' && quiz && !hasReattemptGrants) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('tab');
          return next;
        },
        { replace: true },
      );
    }
  }, [activeTab, quiz, hasReattemptGrants, setSearchParams]);

  function setActiveTab(value: string) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === 'responses' || value === 'reattempts') next.set('tab', value);
        else next.delete('tab');
        return next;
      },
      { replace: true },
    );
  }

  async function confirmReattempt() {
    if (!id || !reattempt) return;
    const note = reattemptNote.trim();
    if (!note) {
      toast.error('Enter a note before confirming');
      return;
    }
    setReattempting(true);
    try {
      const body =
        reattempt.scope === 'all'
          ? { mode: reattempt.mode, all: true as const, note }
          : reattempt.scope === 'one'
            ? {
                mode: reattempt.mode,
                studentId: reattempt.studentId,
                note,
              }
            : {
                mode: reattempt.mode,
                studentIds: selectedAttempts.map((row) => row.student.id),
                note,
              };
      const res = await api<{ continued: number; restarted: number; skipped: number }>(
        `/api/quizzes/admin/${id}/reattempt`,
        { method: 'POST', body: JSON.stringify(body) },
      );
      const parts = [
        res.continued ? `${res.continued} continued` : null,
        res.restarted ? `${res.restarted} started over` : null,
        res.skipped ? `${res.skipped} skipped (already complete)` : null,
      ].filter(Boolean);
      toast.success(parts.join(' · ') || 'Re-attempt granted');
      attemptSelection.clear();
      setReattemptConfirmOpen(false);
      setReattempt(null);
      setReattemptNote('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['quiz-responses', id] }),
        qc.invalidateQueries({ queryKey: ['quiz-reattempts', id] }),
        qc.invalidateQueries({ queryKey: ['quiz', id] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Re-attempt failed');
    } finally {
      setReattempting(false);
    }
  }

  function requestReattemptConfirm() {
    if (!reattemptNote.trim()) {
      toast.error('A note is required');
      return;
    }
    setReattemptConfirmOpen(true);
  }

  async function onConfirmDisqualify() {
    if (!id || !disqualifyTarget) return;
    const note = disqualifyNote.trim();
    if (!note) {
      toast.error('Enter a note before confirming');
      return;
    }
    setDisqualifySaving(true);
    try {
      const body =
        disqualifyTarget.scope === 'all'
          ? {
              disqualified: disqualifyTarget.disqualified,
              all: true as const,
              note,
            }
          : disqualifyTarget.scope === 'one'
            ? {
                disqualified: disqualifyTarget.disqualified,
                attemptId: disqualifyTarget.attemptId,
                note,
              }
            : {
                disqualified: disqualifyTarget.disqualified,
                attemptIds: selectedAttempts
                  .filter((row) => row.disqualified !== disqualifyTarget.disqualified)
                  .map((row) => row.id),
                note,
              };
      if (
        disqualifyTarget.scope === 'selected' &&
        (!('attemptIds' in body) || !body.attemptIds?.length)
      ) {
        toast.error(
          disqualifyTarget.disqualified
            ? 'No selected attempts to disqualify'
            : 'No selected attempts to re-qualify',
        );
        return;
      }
      const res = await api<{ updated: number; skipped: number }>(
        `/api/quizzes/admin/${id}/disqualify`,
        { method: 'POST', body: JSON.stringify(body) },
      );
      const action = disqualifyTarget.disqualified ? 'Disqualified' : 'Re-qualified';
      const parts = [
        res.updated ? `${res.updated} ${action.toLowerCase()}` : null,
        res.skipped ? `${res.skipped} skipped` : null,
      ].filter(Boolean);
      toast.success(parts.join(' · ') || action);
      attemptSelection.clear();
      setDisqualifyConfirmOpen(false);
      setDisqualifyTarget(null);
      setDisqualifyNote('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['quiz-responses', id] }),
        qc.invalidateQueries({ queryKey: ['quiz', id] }),
        qc.invalidateQueries({ queryKey: ['student'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not update disqualification');
    } finally {
      setDisqualifySaving(false);
    }
  }

  function requestDisqualifyConfirm() {
    if (!disqualifyNote.trim()) {
      toast.error('A note is required');
      return;
    }
    setDisqualifyConfirmOpen(true);
  }

  async function onConfirmDeleteAttempts() {
    if (!id || !deleteAttemptsTarget) return;
    setDeletingAttempts(true);
    try {
      const body =
        deleteAttemptsTarget.scope === 'all'
          ? { all: true as const }
          : deleteAttemptsTarget.scope === 'one'
            ? { attemptId: deleteAttemptsTarget.attemptId }
            : { attemptIds: [...attemptSelection.selectedIds] };
      if (
        deleteAttemptsTarget.scope === 'selected' &&
        (!('attemptIds' in body) || !body.attemptIds?.length)
      ) {
        toast.error('No selected attempts to delete');
        return;
      }
      const res = await api<{
        deleted: { attempts: number; grants: number };
        studentCount: number;
      }>(`/api/quizzes/admin/${id}/attempts/delete`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      toast.success(
        `Deleted ${res.deleted.attempts} attempt${res.deleted.attempts === 1 ? '' : 's'} for ${res.studentCount} student${res.studentCount === 1 ? '' : 's'}`,
      );
      attemptSelection.clear();
      setDeleteAttemptsTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['quiz-responses', id] }),
        qc.invalidateQueries({ queryKey: ['quiz-reattempts', id] }),
        qc.invalidateQueries({ queryKey: ['quiz', id] }),
        qc.invalidateQueries({ queryKey: ['student'] }),
        qc.invalidateQueries({ queryKey: ['quizzes'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete attempts');
    } finally {
      setDeletingAttempts(false);
    }
  }

  const filtered = useMemo(() => {
    const rows = (quiz?.questions ?? []).filter(
      (question) => !question.quizId || !id || question.quizId === id,
    );
    if (!searchQ) return rows;
    const needle = searchQ.toLowerCase();
    return rows.filter(
      (question) =>
        question.text.toLowerCase().includes(needle) ||
        question.type.toLowerCase().includes(needle),
    );
  }, [quiz?.questions, searchQ, id]);

  const sorted = useMemo(
    () =>
      sortBy
        ? sortRecords(filtered, sortBy, sortDir, {
            text: (question) => question.text,
            type: (question) => questionTypeLabel(question.type),
            status: (question) => question.active,
          })
        : filtered,
    [filtered, sortBy, sortDir],
  );
  const total = sorted.length;
  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);
  const pageIds = useMemo(() => pageRows.map((question) => question.id), [pageRows]);
  const allIds = useMemo(() => sorted.map((question) => question.id), [sorted]);
  const selection = useTableSelection({
    pageIds,
    allIds,
    filterKey: searchQ,
    pageKey: `${page}|${pageSize}`,
  });
  const multiCorrect = questionForm.type === 'multiple_mcq';

  async function invalidate() {
    await qc.invalidateQueries({ queryKey: ['quiz', id] });
    await qc.invalidateQueries({ queryKey: ['quizzes'] });
  }

  function openCreateQuestion() {
    setEditingQuestionId(null);
    setQuestionForm(emptyQuestionForm());
    setQuestionErrors({});
    setQuestionOpen(true);
  }

  function openEditQuestion(question: Question) {
    const options = [...question.options]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((o) => ({
        id: o.id,
        text: o.text,
        correct: o.isCorrect,
      }));
    setEditingQuestionId(question.id);
    setQuestionForm({
      text: question.text,
      type: (question.type === 'multiple_mcq' ? 'multiple_mcq' : 'single_mcq') as QuestionType,
      options: options.length >= 2 ? options : defaultOptions(),
      imagePath: question.imagePath ?? '',
      active: question.active,
    });
    setQuestionErrors({});
    setQuestionOpen(true);
  }

  function setSingleCorrect(index: number) {
    setQuestionForm((f) => ({
      ...f,
      options: f.options.map((o, i) => ({ ...o, correct: i === index })),
    }));
  }

  function toggleMultiCorrect(index: number) {
    setQuestionForm((f) => ({
      ...f,
      options: f.options.map((o, i) => (i === index ? { ...o, correct: !o.correct } : o)),
    }));
  }

  async function uploadImage(): Promise<string | null> {
    const file = await pickFile('image/*');
    if (!file) return null;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{ path: string }>('/api/quizzes/upload-image', {
        method: 'POST',
        body: fd,
      });
      return res.path;
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'Could not upload the file. Check the file type and size, then try again.',
      );
      return null;
    } finally {
      setUploading(false);
    }
  }

  async function onSaveQuestion(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    const filled = questionForm.options.filter((o) => o.text.trim());
    const nextErrors: Record<string, string> = {};
    if (!questionForm.text.trim()) nextErrors.text = 'Question text is required.';
    if (filled.length < 2) nextErrors.options = 'Add at least two answer options.';
    else if (!filled.some((o) => o.correct))
      nextErrors.options = 'Select at least one correct answer.';
    setQuestionErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setQuestionSaving(true);
    try {
      const body = {
        type: questionForm.type,
        text: questionForm.text.trim(),
        imagePath: questionForm.imagePath.trim() || null,
        active: questionForm.active,
        options: filled.map((o) => ({
          text: o.text.trim(),
          isCorrect: o.correct,
        })),
      };
      if (editingQuestionId) {
        await api(`/api/quizzes/${id}/questions/${editingQuestionId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        toast.success('Question updated');
      } else {
        await api(`/api/quizzes/${id}/questions`, { method: 'POST', body: JSON.stringify(body) });
        toast.success('Question added');
      }
      await invalidate();
      setQuestionOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save question');
    } finally {
      setQuestionSaving(false);
    }
  }

  async function onDeleteQuestion() {
    if (!id || !deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/quizzes/${id}/questions/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Question deleted');
      setDeleteTarget(null);
      await invalidate();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not delete. Refresh the page and try again.',
      );
    } finally {
      setDeleting(false);
    }
  }

  async function bulkSetQuestionActive(active: boolean) {
    if (!id) return;
    const ids = [...selection.selectedIds];
    try {
      await Promise.all(
        ids.map((questionId) =>
          api(`/api/quizzes/${id}/questions/${questionId}`, {
            method: 'PATCH',
            body: JSON.stringify({ active }),
          }),
        ),
      );
      await invalidate();
      toast.success(
        active
          ? `Activated ${ids.length} question${ids.length === 1 ? '' : 's'}`
          : `Deactivated ${ids.length} question${ids.length === 1 ? '' : 's'}`,
      );
      selection.clear();
      setBulkActiveOpen(false);
      setBulkInactiveOpen(false);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    }
  }

  async function importQuestions(file: File) {
    if (!id) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{
        created: number;
        issues: string[];
        skippedWrongQuiz?: number;
        quizName?: string;
      }>(`/api/quizzes/${id}/import`, {
        method: 'POST',
        body: fd,
      });
      await invalidate();
      const skipped = res.skippedWrongQuiz ?? 0;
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
            ? skipped > 0
              ? `No questions added. ${skipped} row${skipped === 1 ? '' : 's'} named a different quiz.`
              : 'No questions were created for this quiz.'
            : skipped > 0
              ? `Added ${res.created} to this quiz; ${skipped} row${skipped === 1 ? '' : 's'} skipped (different quiz).`
              : `Added ${res.created} question${res.created === 1 ? '' : 's'} to this quiz only.`,
        issues: res.issues,
        created: res.created,
        skippedWrongQuiz: skipped,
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

  async function onImport() {
    const file = await pickFile(
      '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv',
    );
    if (!file) return;
    await importQuestions(file);
  }

  async function onSampleDownload() {
    if (!id) return;
    try {
      const blob = await api<Blob>(`/api/quizzes/${id}/questions/sample.xlsx`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'quiz-questions-sample.xlsx';
      a.click();
      URL.revokeObjectURL(url);
      setSampleConfirmOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not download sample');
    }
  }

  async function onExportQuestions() {
    if (!id) return;
    if (!quiz?.questions.length) {
      toast.error('No questions to export. Use Sample Excel for an empty template.');
      return;
    }
    try {
      const blob = await api<Blob>(`/api/quizzes/${id}/questions/export.xlsx`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${quiz.name.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'quiz'}-questions.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export questions');
    }
  }

  function openQuizEdit() {
    if (!quiz) return;
    setQuizForm(toQuizForm(quiz));
    setQuizErrors({});
    setQuizOpen(true);
  }

  async function onSaveQuiz(e: FormEvent) {
    e.preventDefault();
    if (!id || !quizForm) return;
    const nextErrors: Record<string, string> = {};
    if (quizForm.name.trim().length < 2)
      nextErrors.name = 'Enter a quiz name with at least 2 characters.';
    if (!parseLocalDate(quizForm.scheduledDate))
      nextErrors.scheduledDate = 'Select a valid scheduled date.';
    if (!parseTime(quizForm.startTime)) nextErrors.startTime = 'Select a valid start time.';
    if (!parseTime(quizForm.endTime)) nextErrors.endTime = 'Select a valid end time.';
    if (
      parseTime(quizForm.startTime) &&
      parseTime(quizForm.endTime) &&
      quizForm.endTime <= quizForm.startTime
    )
      nextErrors.endTime = 'End time must be after start time.';
    if (!Number.isFinite(quizForm.durationMinutes) || quizForm.durationMinutes < 1)
      nextErrors.durationMinutes = 'Duration must be a positive number.';
    setQuizErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setQuizSaving(true);
    try {
      await api(`/api/quizzes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(quizPayload(quizForm)),
      });
      await invalidate();
      toast.success('Quiz updated');
      setQuizOpen(false);
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not save. Check the form and try again.',
      );
    } finally {
      setQuizSaving(false);
    }
  }

  async function onStatusConfirm() {
    if (!id || !statusConfirm) return;
    setStatusSaving(true);
    try {
      await api(`/api/quizzes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: statusConfirm === 'publish' ? 'published' : 'closed' }),
      });
      await invalidate();
      toast.success(statusConfirm === 'publish' ? 'Quiz published' : 'Quiz closed');
      setStatusConfirm(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    } finally {
      setStatusSaving(false);
    }
  }

  async function exportQuiz(format: 'xlsx' | 'csv') {
    if (!quiz) return;
    setExporting(format);
    try {
      await downloadQuizExport(quiz.id, quizExportFilename(quiz), format);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export quiz results');
    } finally {
      setExporting(null);
    }
  }

  async function deleteQuiz(password: string) {
    if (!id || !quiz) return;
    setDeletingQuiz(true);
    try {
      await api(`/api/quizzes/${id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      toast.success('Quiz deleted');
      setDeleteQuizOpen(false);
      await qc.invalidateQueries({ queryKey: ['quizzes'] });
      navigate('/admin/quizzes');
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not delete. Refresh the page and try again.',
      );
    } finally {
      setDeletingQuiz(false);
    }
  }

  if (quizQuery.isLoading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (!quiz) {
    return <p className="text-sm text-muted-foreground">Quiz not found.</p>;
  }

  const previewUrl = assetUrl(questionForm.imagePath);

  return (
    <div className="flex flex-col gap-4">
      <Button variant="ghost" size="sm" className="w-fit text-muted-foreground" asChild>
        <Link to="/admin/quizzes">
          <ArrowLeft />
          Back to quizzes
        </Link>
      </Button>
      <PageHeader
        title={quiz.name}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={statusVariant(quiz.status)}>{quiz.status}</Badge>
            {quiz.status === 'published' ? (
              <Button variant="outline" onClick={() => setStatusConfirm('close')}>
                <PowerOff className="size-4" />
                Close
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setStatusConfirm('publish')}>
                <Power className="size-4" />
                {quiz.status === 'closed' ? 'Republish' : 'Publish'}
              </Button>
            )}
            {canExportQuiz(quiz) ? (
              <>
                <Button
                  variant="outline"
                  disabled={exporting !== null}
                  onClick={() => void exportQuiz('xlsx')}
                >
                  {exporting === 'xlsx' ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Download data-icon="inline-start" />
                  )}
                  Excel
                </Button>
                <Button
                  variant="outline"
                  disabled={exporting !== null}
                  onClick={() => void exportQuiz('csv')}
                >
                  {exporting === 'csv' ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Download data-icon="inline-start" />
                  )}
                  CSV
                </Button>
              </>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex flex-wrap gap-2">
                    <Button variant="outline" disabled>
                      <Download data-icon="inline-start" />
                      Excel
                    </Button>
                    <Button variant="outline" disabled>
                      <Download data-icon="inline-start" />
                      CSV
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{EXPORT_DISABLED_HINT}</TooltipContent>
              </Tooltip>
            )}
            <Button variant="destructive" onClick={() => setDeleteQuizOpen(true)}>
              <Trash2 className="size-4" />
              Delete permanently
            </Button>
          </div>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="questions">Questions</TabsTrigger>
          <TabsTrigger value="responses">Responses ({quiz._count.attempts})</TabsTrigger>
          {hasReattemptGrants ? <TabsTrigger value="reattempts">Re-attempts</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="questions" className="flex flex-col gap-4">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <CardTitle>Overview</CardTitle>
              <Button size="sm" variant="outline" onClick={openQuizEdit}>
                <Pencil className="size-4" />
                Edit
              </Button>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
              <p>
                <span className="text-muted-foreground">Window · </span>
                {formatDisplayDateTimeRange(quiz.startsAt, quiz.endsAt)}
              </p>
              <p>
                <span className="text-muted-foreground">Duration · </span>
                {Math.round(quiz.durationSeconds / 60)} min
              </p>
              <p>
                <span className="text-muted-foreground">Shuffle · </span>
                {[quiz.questionShuffle ? 'questions' : null, quiz.optionShuffle ? 'options' : null]
                  .filter(Boolean)
                  .join(', ') || 'off'}
              </p>
              <p>
                <span className="text-muted-foreground">Visibility · </span>
                {[
                  quiz.scoreVisible ? 'scores' : null,
                  quiz.answersVisible ? 'answers' : null,
                  quiz.dailyLeaderboardVisible ? 'daily LB' : null,
                ]
                  .filter(Boolean)
                  .join(', ') || 'hidden'}
              </p>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Questions</h2>
              <p className="text-sm text-muted-foreground">{quiz.questions.length} in this quiz</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                className="border-dashed"
                disabled={importing}
                title="Import or drop .xlsx / .csv here"
                onClick={() => void onImport()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files[0];
                  if (file) void importQuestions(file);
                }}
              >
                {importing ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Upload className="size-4" />
                )}
                Import
              </Button>
              <Button
                variant="outline"
                disabled={!quiz.questions.length}
                onClick={() => void onExportQuestions()}
              >
                <Download className="size-4" />
                Export questions
              </Button>
              <Button variant="outline" onClick={() => setSampleConfirmOpen(true)}>
                Sample Excel
              </Button>
              <Button onClick={openCreateQuestion}>
                <Plus className="size-4" />
                Add question
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="w-full pl-9"
                placeholder="Search questions"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0"
              disabled={!q}
              aria-label="Clear filters"
              title="Clear filters"
              onClick={() => setQ('')}
            >
              <FilterX className="size-4" />
            </Button>
            <TableSortSelect
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
              onSetSort={setSort}
              onClear={() => setSort('')}
              options={QUESTION_SORT_OPTIONS}
            />
          </div>

          <TableSelectBar selection={selection}>
            <Button size="sm" variant="secondary" onClick={() => setBulkActiveOpen(true)}>
              <Power className="size-4" />
              Activate
            </Button>
            <Button size="sm" variant="outline" onClick={() => setBulkInactiveOpen(true)}>
              <PowerOff className="size-4" />
              Deactivate
            </Button>
          </TableSelectBar>

          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <TableSelectCheckbox selection={selection} entityLabel="questions" />
                  </TableHead>
                  <SortableHead
                    label="Question"
                    column="text"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSort}
                    align="start"
                  />
                  <SortableHead
                    label="Type"
                    column="type"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSort}
                  />
                  <SortableHead
                    label="Status"
                    column="status"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSort}
                  />
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      {quiz.questions.length === 0
                        ? 'No questions yet.'
                        : 'No questions match this search.'}
                    </TableCell>
                  </TableRow>
                ) : null}
                {pageRows.map((question) => (
                  <TableRow key={question.id}>
                    <TableCell>
                      <Checkbox
                        checked={selection.selectedIds.has(question.id)}
                        onCheckedChange={(checked) =>
                          selection.toggleOne(question.id, checked === true)
                        }
                        aria-label={`Select ${question.text}`}
                      />
                    </TableCell>
                    <TableCell align="start" wrap>
                      <p className="line-clamp-2 font-medium">{question.text}</p>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{questionTypeLabel(question.type)}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={question.active ? 'success' : 'outline'}>
                        {question.active ? 'active' : 'inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-row-reverse justify-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Edit question"
                          onClick={() => openEditQuestion(question)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="destructive"
                          aria-label="Delete question"
                          onClick={() => setDeleteTarget(question)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <AdminPagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </TabsContent>

        <TabsContent value="responses" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="w-full pl-9"
                placeholder="Search students"
                value={responseQ}
                onChange={(e) => setResponseQ(e.target.value)}
              />
            </div>
            <Button
              variant="outline"
              className="shrink-0"
              onClick={() => {
                setReattemptNote('');
                setReattempt({ mode: 'restart', scope: 'all' });
              }}
              disabled={(responsesQuery.data?.attempts ?? []).length === 0}
            >
              Re-attempt all
            </Button>
            <Button
              variant="outline"
              className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => {
                setDisqualifyNote('');
                setDisqualifyTarget({ disqualified: true, scope: 'all' });
              }}
              disabled={!(responsesQuery.data?.attempts ?? []).some((row) => !row.disqualified)}
            >
              Disqualify all
            </Button>
            <Button
              variant="outline"
              className="shrink-0"
              onClick={() => {
                setDisqualifyNote('');
                setDisqualifyTarget({ disqualified: false, scope: 'all' });
              }}
              disabled={!(responsesQuery.data?.attempts ?? []).some((row) => row.disqualified)}
            >
              Re-qualify all
            </Button>
            {isDevAdmin ? (
              <Button
                variant="outline"
                className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setDeleteAttemptsTarget({ scope: 'all' })}
                disabled={(responsesQuery.data?.attempts ?? []).length === 0}
              >
                Delete all (dev)
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0"
              disabled={!responseQ}
              aria-label="Clear filters"
              title="Clear filters"
              onClick={() => setResponseQ('')}
            >
              <FilterX className="size-4" />
            </Button>
          </div>

          <TableSelectBar selection={attemptSelection}>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setReattemptNote('');
                setReattempt({
                  mode: selectedHasIncomplete ? 'continue' : 'restart',
                  scope: 'selected',
                });
              }}
            >
              Re-attempt selected
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={!selectedHasQualified}
              onClick={() => {
                setDisqualifyNote('');
                setDisqualifyTarget({ disqualified: true, scope: 'selected' });
              }}
            >
              Disqualify selected
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!selectedHasDisqualified}
              onClick={() => {
                setDisqualifyNote('');
                setDisqualifyTarget({ disqualified: false, scope: 'selected' });
              }}
            >
              Re-qualify selected
            </Button>
            {isDevAdmin ? (
              <Button
                size="sm"
                variant="outline"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setDeleteAttemptsTarget({ scope: 'selected' })}
              >
                Delete selected (dev)
              </Button>
            ) : null}
          </TableSelectBar>

          {responsesQuery.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : responsesQuery.isError ? (
            <p className="text-sm text-destructive">Could not load responses.</p>
          ) : (
            <div className="overflow-hidden rounded-lg border">
              <Table stickyFirst minWidth="min-w-[40rem]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <TableSelectCheckbox selection={attemptSelection} entityLabel="attempts" />
                    </TableHead>
                    <TableHead align="start">Student</TableHead>
                    <TableHead align="start">Group</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead align="end">Score</TableHead>
                    <TableHead align="start">Submitted</TableHead>
                    <TableHead>Flag</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredAttempts.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={8}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        {(responsesQuery.data?.attempts.length ?? 0) === 0
                          ? 'No responses yet.'
                          : 'No responses match this search.'}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {filteredAttempts.map((attempt) => (
                    <TableRow
                      key={attempt.id}
                      className={canReviewAttempt(attempt.status) ? 'cursor-pointer' : undefined}
                      onClick={() => {
                        if (!canReviewAttempt(attempt.status)) return;
                        setReviewStudentLabel(attempt.student.fullName || attempt.student.email);
                        setReviewAttemptId(attempt.id);
                      }}
                    >
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={attemptSelection.selectedIds.has(attempt.id)}
                          onCheckedChange={(checked) =>
                            attemptSelection.toggleOne(attempt.id, checked === true)
                          }
                          aria-label={`Select ${attempt.student.fullName ?? attempt.student.email}`}
                        />
                      </TableCell>
                      <TableCell align="start" wrap>
                        <div className="font-medium">
                          {attempt.student.fullName || attempt.student.email}
                        </div>
                        {attempt.student.fullName ? (
                          <div className="text-xs text-muted-foreground break-all">
                            {attempt.student.email}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell align="start" wrap>
                        {attempt.student.groupName ?? '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant={attemptStatusVariant(attempt.status)}>
                          {attemptStatusLabel(attempt.status)}
                        </Badge>
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {attempt.status === 'in_progress'
                          ? '—'
                          : `${attempt.score}/${attempt.maxScore}`}
                      </TableCell>
                      <TableCell align="start">
                        {attempt.status !== 'in_progress' && attempt.submittedAt
                          ? formatDisplayDateTime(attempt.submittedAt)
                          : '—'}
                      </TableCell>
                      <TableCell>
                        {attempt.disqualified ? (
                          <div className="flex flex-col items-center gap-1">
                            <Badge variant="warning">Disqualified</Badge>
                            {attempt.disqualifiedNote?.trim() ? (
                              <span className="max-w-48 text-xs text-muted-foreground wrap-break-word">
                                {attempt.disqualifiedNote}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReattemptNote('');
                              setReattempt({
                                mode: attempt.status === 'in_progress' ? 'continue' : 'restart',
                                scope: 'one',
                                studentId: attempt.student.id,
                              });
                            }}
                          >
                            Re-attempt
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className={
                              attempt.disqualified
                                ? undefined
                                : 'text-destructive hover:bg-destructive/10 hover:text-destructive'
                            }
                            onClick={() => {
                              setDisqualifyNote('');
                              setDisqualifyTarget({
                                disqualified: !attempt.disqualified,
                                scope: 'one',
                                attemptId: attempt.id,
                                studentLabel: attempt.student.fullName || attempt.student.email,
                              });
                            }}
                          >
                            {attempt.disqualified ? 'Re-qualify' : 'Disqualify'}
                          </Button>
                          {isDevAdmin ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                              onClick={() =>
                                setDeleteAttemptsTarget({
                                  scope: 'one',
                                  attemptId: attempt.id,
                                  studentLabel: attempt.student.fullName || attempt.student.email,
                                })
                              }
                            >
                              Delete (dev)
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {hasReattemptGrants ? (
          <TabsContent value="reattempts" className="flex flex-col gap-4">
            {grantsQuery.isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : grantsQuery.isError ? (
              <p className="text-sm text-destructive">Could not load re-attempts.</p>
            ) : (
              <div className="overflow-hidden rounded-lg border">
                <Table stickyFirst minWidth="min-w-[36rem]">
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start">Student</TableHead>
                      <TableHead align="start">Group</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead align="start">Note</TableHead>
                      <TableHead align="start">Granted</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(grantsQuery.data?.grants ?? []).length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="py-8 text-center text-sm text-muted-foreground"
                        >
                          No re-attempts granted yet.
                        </TableCell>
                      </TableRow>
                    ) : null}
                    {(grantsQuery.data?.grants ?? []).map((grant) => (
                      <TableRow key={grant.id}>
                        <TableCell align="start" wrap>
                          <div className="font-medium">
                            {grant.student.fullName || grant.student.email}
                          </div>
                          {grant.student.fullName ? (
                            <div className="text-xs text-muted-foreground break-all">
                              {grant.student.email}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell align="start" wrap>
                          {grant.student.groupName ?? '—'}
                        </TableCell>
                        <TableCell>
                          <Badge variant={grant.mode === 'continue' ? 'warning' : 'secondary'}>
                            {grant.mode === 'continue' ? 'Continue' : 'Start over'}
                          </Badge>
                        </TableCell>
                        <TableCell align="start" wrap>
                          {grant.note?.trim() ? grant.note : '—'}
                        </TableCell>
                        <TableCell align="start">
                          {formatDisplayDateTime(grant.grantedAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>
        ) : null}
      </Tabs>

      <Sheet
        open={!!reviewAttemptId}
        onOpenChange={(open) => {
          if (!open) {
            setReviewAttemptId(null);
            setReviewStudentLabel('');
          }
        }}
      >
        <SheetContent className="w-[min(100%,40rem)] sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>
              {reviewStudentLabel ? `Answers · ${reviewStudentLabel}` : 'Student answers'}
            </SheetTitle>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-4">
            {reviewQuery.isLoading ? (
              <div className="flex justify-center py-12">
                <Spinner />
              </div>
            ) : reviewQuery.isError ? (
              <p className="text-sm text-destructive">Could not load answers for this attempt.</p>
            ) : reviewQuery.data?.attempt ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <span>{reviewQuery.data.attempt.quizName}</span>
                  {reviewQuery.data.attempt.score != null ? (
                    <Badge variant="outline">
                      Score {reviewQuery.data.attempt.score}/{reviewQuery.data.attempt.maxScore}
                    </Badge>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-brand-green" />
                    Correct pick
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-destructive" />
                    Wrong pick
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full border-2 border-dashed border-brand-green bg-brand-green/20" />
                    Correct answer missed
                  </span>
                </div>
                <div className="flex flex-col gap-4">
                  {reviewQuery.data.attempt.questions.map((qItem, questionIndex) => {
                    const status = reviewQuestionStatus(qItem);
                    return (
                      <Card key={qItem.id}>
                        <CardContent className="flex flex-col gap-4 pt-6">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="font-display text-base font-semibold">
                              {questionIndex + 1}. {qItem.text}
                            </p>
                            <Badge variant={status.variant}>{status.label}</Badge>
                          </div>
                          {qItem.imagePath ? (
                            <img
                              src={assetUrl(qItem.imagePath) ?? ''}
                              alt=""
                              className="max-h-64 rounded-lg object-contain"
                            />
                          ) : null}
                          <div className="flex flex-col gap-2">
                            {qItem.options.map((option) => (
                              <QuizReviewOption
                                key={option.id}
                                reviewState={optionReviewState(option, qItem.selectedOptionIds)}
                              >
                                {option.text}
                              </QuizReviewOption>
                            ))}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </>
            ) : null}
          </SheetBody>
        </SheetContent>
      </Sheet>

      <Sheet
        open={questionOpen}
        onOpenChange={(next) => {
          if (!questionSaving) setQuestionOpen(next);
        }}
      >
        <SheetContent className="w-[min(100%,36rem)]">
          <SheetHeader>
            <SheetTitle>{editingQuestionId ? 'Edit question' : 'Add question'}</SheetTitle>
          </SheetHeader>
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => void onSaveQuestion(e)}>
            <fieldset disabled={questionSaving} className="contents">
              <SheetBody className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label>Question text</Label>
                  <Textarea
                    required
                    value={questionForm.text}
                    onChange={(e) => setQuestionForm({ ...questionForm, text: e.target.value })}
                    disabled={questionSaving}
                    aria-invalid={!!questionErrors.text}
                  />
                  {questionErrors.text ? (
                    <p className="text-sm text-destructive">{questionErrors.text}</p>
                  ) : null}
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Type</Label>
                  <Select
                    disabled={questionSaving}
                    value={questionForm.type}
                    onValueChange={(v) =>
                      setQuestionForm((f) => mapOptionsOnTypeChange(f, v as QuestionType))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {QUESTION_TYPES.map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Question image (optional)</Label>
                  <Input
                    placeholder="https://… or filename.png (media/questions) or /media/questions/…"
                    value={questionForm.imagePath}
                    onChange={(e) =>
                      setQuestionForm({ ...questionForm, imagePath: e.target.value })
                    }
                    disabled={questionSaving}
                  />
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={uploading}
                      onClick={() => {
                        void uploadImage().then((path) => {
                          if (path) setQuestionForm((f) => ({ ...f, imagePath: path }));
                        });
                      }}
                    >
                      {uploading ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <ImagePlus className="size-4" />
                      )}
                      Upload
                    </Button>
                    {questionForm.imagePath ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => setQuestionForm({ ...questionForm, imagePath: '' })}
                      >
                        <Trash2 className="size-4" />
                        Clear
                      </Button>
                    ) : null}
                  </div>
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="Preview"
                      className="max-h-36 rounded-lg border object-contain"
                    />
                  ) : null}
                </div>
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <Label>Answer options</Label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={questionSaving}
                      onClick={() =>
                        setQuestionForm((f) => ({ ...f, options: [...f.options, newOption()] }))
                      }
                    >
                      <Plus className="size-4" />
                      Add option
                    </Button>
                  </div>
                  <RadioGroup
                    className="flex flex-col gap-2"
                    value={
                      multiCorrect
                        ? undefined
                        : String(
                            Math.max(
                              0,
                              questionForm.options.findIndex((o) => o.correct),
                            ),
                          )
                    }
                    onValueChange={(v) => {
                      if (!multiCorrect) setSingleCorrect(Number(v));
                    }}
                  >
                    {questionForm.options.map((opt, index) => (
                      <div key={opt.id} className="flex flex-col gap-2 rounded-lg border p-3">
                        <div className="flex items-center gap-2">
                          {multiCorrect ? (
                            <Checkbox
                              disabled={questionSaving}
                              checked={opt.correct}
                              onCheckedChange={() => toggleMultiCorrect(index)}
                              aria-label="Mark as correct"
                            />
                          ) : (
                            <RadioGroupItem value={String(index)} aria-label="Mark as correct" />
                          )}
                          <Input
                            value={opt.text}
                            placeholder={`Option ${index + 1}`}
                            onChange={(e) =>
                              setQuestionForm((f) => ({
                                ...f,
                                options: f.options.map((o, i) =>
                                  i === index ? { ...o, text: e.target.value } : o,
                                ),
                              }))
                            }
                            disabled={questionSaving}
                            aria-invalid={!!questionErrors.options}
                          />
                          {questionForm.options.length > 2 ? (
                            <Button
                              type="button"
                              size="icon"
                              variant="destructive"
                              onClick={() =>
                                setQuestionForm((f) => ({
                                  ...f,
                                  options: f.options.filter((_, i) => i !== index),
                                }))
                              }
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </RadioGroup>
                  <p className="text-xs text-muted-foreground">
                    {multiCorrect
                      ? 'Check all correct answers.'
                      : 'Select the radio next to the correct answer.'}
                  </p>
                  {questionErrors.options ? (
                    <p className="text-sm text-destructive">{questionErrors.options}</p>
                  ) : null}
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={questionForm.active}
                    onCheckedChange={(v) =>
                      setQuestionForm({ ...questionForm, active: v === true })
                    }
                    disabled={questionSaving}
                  />
                  Active (included in new attempts)
                </label>
              </SheetBody>
            </fieldset>
            <SheetFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setQuestionOpen(false)}
                disabled={questionSaving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={questionSaving}>
                {questionSaving ? <Loader2 className="size-4 animate-spin" /> : null}
                {questionSaving
                  ? editingQuestionId
                    ? 'Saving…'
                    : 'Creating…'
                  : editingQuestionId
                    ? 'Save'
                    : 'Create'}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      <Sheet
        open={quizOpen}
        onOpenChange={(next) => {
          if (!quizSaving) setQuizOpen(next);
        }}
      >
        <SheetContent className="w-[min(100%,36rem)]">
          <SheetHeader>
            <SheetTitle>Edit quiz</SheetTitle>
          </SheetHeader>
          {quizForm ? (
            <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => void onSaveQuiz(e)}>
              <fieldset disabled={quizSaving} className="contents">
                <SheetBody className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <Label>Name</Label>
                    <Input
                      required
                      minLength={2}
                      value={quizForm.name}
                      onChange={(e) => setQuizForm({ ...quizForm, name: e.target.value })}
                      disabled={quizSaving}
                      aria-invalid={!!quizErrors.name}
                    />
                    {quizErrors.name ? (
                      <p className="text-sm text-destructive">{quizErrors.name}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label>Scheduled date</Label>
                    <DatePicker
                      value={parseLocalDate(quizForm.scheduledDate)}
                      onChange={(d) =>
                        setQuizForm({
                          ...quizForm,
                          scheduledDate: d ? format(d, 'yyyy-MM-dd') : '',
                        })
                      }
                      placeholder="Pick scheduled date"
                      disabled={quizSaving}
                      aria-invalid={!!quizErrors.scheduledDate}
                    />
                    {quizErrors.scheduledDate ? (
                      <p className="text-sm text-destructive">{quizErrors.scheduledDate}</p>
                    ) : null}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <Label>Starts At</Label>
                      <TimePicker
                        value={parseTime(quizForm.startTime)}
                        onChange={(d) =>
                          setQuizForm({ ...quizForm, startTime: d ? format(d, 'HH:mm') : '' })
                        }
                        placeholder="Pick start time"
                        disabled={quizSaving}
                        aria-invalid={!!quizErrors.startTime}
                      />
                      {quizErrors.startTime ? (
                        <p className="text-sm text-destructive">{quizErrors.startTime}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label>Ends At</Label>
                      <TimePicker
                        value={parseTime(quizForm.endTime)}
                        onChange={(d) =>
                          setQuizForm({ ...quizForm, endTime: d ? format(d, 'HH:mm') : '' })
                        }
                        placeholder="Pick end time"
                        disabled={quizSaving}
                        aria-invalid={!!quizErrors.endTime}
                      />
                      {quizErrors.endTime ? (
                        <p className="text-sm text-destructive">{quizErrors.endTime}</p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label>Duration (minutes)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={240}
                      required
                      value={quizForm.durationMinutes}
                      onChange={(e) =>
                        setQuizForm({ ...quizForm, durationMinutes: Number(e.target.value) })
                      }
                      disabled={quizSaving}
                      aria-invalid={!!quizErrors.durationMinutes}
                    />
                    {quizErrors.durationMinutes ? (
                      <p className="text-sm text-destructive">{quizErrors.durationMinutes}</p>
                    ) : null}
                  </div>
                  <label className="flex items-start gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.requireAttendance}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, requireAttendance: v === true })
                      }
                      disabled={quizSaving}
                    />
                    <span className="flex flex-col gap-0.5">
                      <span>Require attendance marking?</span>
                      <span className="text-xs text-muted-foreground">
                        Students must mark today's attendance before starting this quiz.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.requireGeofence}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, requireGeofence: v === true })
                      }
                      disabled={quizSaving}
                    />
                    <span className="flex flex-col gap-0.5">
                      <span>Require campus location?</span>
                      <span className="text-xs text-muted-foreground">
                        Students must be inside the campus geofence to start this quiz.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                    <span>
                      <span className="block">Allow previous</span>
                      <span className="text-muted-foreground">
                        Students can go back to earlier questions.
                      </span>
                    </span>
                    <Switch
                      checked={quizForm.allowPrevious}
                      onCheckedChange={(v) => setQuizForm({ ...quizForm, allowPrevious: v })}
                      disabled={quizSaving}
                    />
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.questionShuffle}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, questionShuffle: v === true })
                      }
                      disabled={quizSaving}
                    />
                    Shuffle questions
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.optionShuffle}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, optionShuffle: v === true })
                      }
                      disabled={quizSaving}
                    />
                    Shuffle options
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.scoreVisible}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, scoreVisible: v === true })
                      }
                    />
                    Show scores to students
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.answersVisible}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, answersVisible: v === true })
                      }
                    />
                    Show answers after submit
                  </label>
                  <p className="text-xs text-muted-foreground">
                    When enabled, students can review submitted vs correct answers after completing
                    the quiz.
                  </p>
                  <label className="flex items-start gap-2 text-sm">
                    <Checkbox
                      className="mt-0.5"
                      checked={quizForm.countsForGroupLeaderboard}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, countsForGroupLeaderboard: v === true })
                      }
                    />
                    <span className="flex flex-col gap-0.5">
                      <span>Count toward group scores</span>
                      <span className="text-xs text-muted-foreground">
                        When off, this quiz still ranks students individually. Marks are not added
                        to daily or overall group totals. You can change this later; group boards
                        update on the next refresh.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.dailyLeaderboardVisible}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, dailyLeaderboardVisible: v === true })
                      }
                    />
                    Daily leaderboard
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.overallLeaderboardVisible}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, overallLeaderboardVisible: v === true })
                      }
                    />
                    Overall leaderboard
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.dailyGroupLeaderboardVisible}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, dailyGroupLeaderboardVisible: v === true })
                      }
                    />
                    Daily group leaderboard
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={quizForm.overallGroupLeaderboardVisible}
                      onCheckedChange={(v) =>
                        setQuizForm({ ...quizForm, overallGroupLeaderboardVisible: v === true })
                      }
                    />
                    Overall group leaderboard
                  </label>
                </SheetBody>
              </fieldset>
              <SheetFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setQuizOpen(false)}
                  disabled={quizSaving}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={quizSaving}>
                  {quizSaving ? <Loader2 className="size-4 animate-spin" /> : null}
                  {quizSaving ? 'Saving…' : 'Save'}
                </Button>
              </SheetFooter>
            </form>
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={!!importResult} onOpenChange={(next) => !next && setImportResult(null)}>
        <DialogContent className="flex max-h-[85vh] flex-col p-0">
          {importResult ? (
            <>
              <DialogHeader className="px-6 pt-6">
                <div className="flex items-start gap-3">
                  {importResult.kind === 'success' ? (
                    <CheckCircle2 className="mt-0.5 size-5 text-brand-green" />
                  ) : importResult.kind === 'warning' ? (
                    <AlertTriangle className="mt-0.5 size-5 text-warning-muted-foreground" />
                  ) : (
                    <AlertCircle className="mt-0.5 size-5 text-destructive" />
                  )}
                  <div className="flex flex-col gap-1">
                    <DialogTitle>{importResult.title}</DialogTitle>
                    <DialogDescription>{importResult.summary}</DialogDescription>
                  </div>
                </div>
                {importResult.created != null ? (
                  <div className="flex flex-wrap gap-2 pl-8">
                    <Badge variant={importResult.kind === 'error' ? 'outline' : 'success'}>
                      {importResult.created} created
                    </Badge>
                    {(importResult.skippedWrongQuiz ?? 0) > 0 ? (
                      <Badge variant="outline">{importResult.skippedWrongQuiz} wrong quiz</Badge>
                    ) : null}
                    {importResult.issues.length > 0 ? (
                      <Badge variant="warning">
                        {importResult.issues.length} issue
                        {importResult.issues.length === 1 ? '' : 's'}
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
              </DialogHeader>
              {importResult.issues.length > 0 ? (
                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
                  <ul className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
                    {importResult.issues.map((issue, index) => (
                      <li key={`${index}-${issue.slice(0, 24)}`} className="flex gap-2">
                        <span className="text-muted-foreground">{index + 1}.</span>
                        <span className="min-w-0 wrap-break-word">{issue}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <DialogFooter className="px-6 pb-6">
                <Button onClick={() => setImportResult(null)}>Close</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        title="Delete question?"
        description="This removes the question from the quiz. Existing attempts keep their saved answers."
        confirmLabel="Delete"
        variant="destructive"
        loading={deleting}
        onConfirm={() => void onDeleteQuestion()}
      />

      <DeleteUserDialog
        open={deleteQuizOpen}
        onOpenChange={(open) => {
          if (!open && !deletingQuiz) setDeleteQuizOpen(false);
        }}
        kind="quiz"
        name={quiz.name}
        loading={deletingQuiz}
        onConfirm={(password) => void deleteQuiz(password)}
      />

      <ConfirmDialog
        open={sampleConfirmOpen}
        onOpenChange={setSampleConfirmOpen}
        title="Download sample Excel?"
        description="Template includes a quiz column stamped with this quiz’s name. Rows whose quiz cell names another quiz are skipped. Columns: quiz, text, type, image, optionA–D, correct. Types: single_mcq, multiple_mcq. Options are text only."
        confirmLabel="Download"
        onConfirm={() => void onSampleDownload()}
      />

      <ConfirmDialog
        open={!!statusConfirm}
        onOpenChange={(next) => {
          if (!next) setStatusConfirm(null);
        }}
        title={statusConfirm === 'close' ? 'Close quiz?' : 'Publish quiz?'}
        description={
          statusConfirm === 'close'
            ? 'Students will no longer be able to start this quiz. In-progress attempts continue until their timer ends.'
            : 'Students will be able to take this quiz during the scheduled window.'
        }
        confirmLabel={statusConfirm === 'close' ? 'Close quiz' : 'Publish'}
        variant={statusConfirm === 'close' ? 'warning' : 'default'}
        loading={statusSaving}
        onConfirm={() => void onStatusConfirm()}
      />

      <ConfirmDialog
        open={bulkActiveOpen}
        onOpenChange={setBulkActiveOpen}
        title="Activate selected questions?"
        description={`${selection.selectedCount} question${selection.selectedCount === 1 ? '' : 's'} will be included in the quiz.`}
        confirmLabel="Activate"
        onConfirm={() => void bulkSetQuestionActive(true)}
      />

      <ConfirmDialog
        open={bulkInactiveOpen}
        onOpenChange={setBulkInactiveOpen}
        title="Deactivate selected questions?"
        description={`${selection.selectedCount} question${selection.selectedCount === 1 ? '' : 's'} will be hidden from the quiz.`}
        confirmLabel="Deactivate"
        variant="warning"
        onConfirm={() => void bulkSetQuestionActive(false)}
      />

      <Dialog
        open={Boolean(reattempt) && !reattemptConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !reattempting) {
            setReattempt(null);
            setReattemptNote('');
            setReattemptConfirmOpen(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Grant a re-attempt?</DialogTitle>
            <DialogDescription>
              Continue keeps saved answers and gives a new timer. Start over wipes answers. Complete
              attempts can only start over.
            </DialogDescription>
          </DialogHeader>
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
                        (row) =>
                          row.student.id === reattempt.studentId && row.status === 'in_progress',
                      )
                    : reattempt?.scope === 'selected'
                      ? !selectedHasIncomplete
                      : !(responsesQuery.data?.attempts ?? []).some(
                          (row) => row.status === 'in_progress',
                        )
                }
              />
              <span>
                <span className="font-medium">Continue from where they left</span>
                <span className="mt-0.5 block text-muted-foreground">
                  In-progress attempts only. Saved answers stay.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
              <RadioGroupItem value="restart" />
              <span>
                <span className="font-medium">Start over</span>
                <span className="mt-0.5 block text-muted-foreground">
                  Clears answers, then a fresh timer.
                </span>
              </span>
            </label>
          </RadioGroup>
          <div className="flex flex-col gap-2">
            <Label htmlFor="quiz-reattempt-note">Note</Label>
            <Textarea
              id="quiz-reattempt-note"
              value={reattemptNote}
              onChange={(e) => setReattemptNote(e.target.value)}
              maxLength={500}
              required
              placeholder="Reason for granting a re-attempt"
              disabled={reattempting}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setReattempt(null);
                setReattemptNote('');
              }}
              disabled={reattempting}
            >
              Cancel
            </Button>
            <Button onClick={requestReattemptConfirm} disabled={reattempting}>
              Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={reattemptConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !reattempting) setReattemptConfirmOpen(false);
        }}
        title="Confirm re-attempt?"
        description={
          reattempt?.mode === 'continue'
            ? 'This will reopen the selected attempt(s) with saved answers and a new timer. This cannot be undone from here. Continue only if you are sure.'
            : 'This will wipe answers for the selected attempt(s) and start a fresh timer. Previous answers for this attempt will be lost. Continue only if you are sure.'
        }
        confirmLabel="Confirm re-attempt"
        cancelLabel="Go back"
        variant="warning"
        loading={reattempting}
        onConfirm={() => void confirmReattempt()}
      />

      <Dialog
        open={Boolean(disqualifyTarget) && !disqualifyConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !disqualifySaving) {
            setDisqualifyTarget(null);
            setDisqualifyNote('');
            setDisqualifyConfirmOpen(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {disqualifyTarget?.disqualified ? 'Disqualify attempts?' : 'Re-qualify attempts?'}
            </DialogTitle>
            <DialogDescription>
              {disqualifyTarget?.disqualified
                ? disqualifyTarget.scope === 'one'
                  ? `${disqualifyTarget.studentLabel}'s score will be excluded from leaderboards and daily scores. The attempt is kept for audit.`
                  : disqualifyTarget.scope === 'all'
                    ? 'All non-disqualified scores will be excluded from leaderboards and daily scores. Attempts are kept for audit.'
                    : 'Selected scores will be excluded from leaderboards and daily scores. Attempts are kept for audit.'
                : disqualifyTarget?.scope === 'one'
                  ? `${disqualifyTarget.studentLabel}'s score will count again in leaderboards and daily scores.`
                  : disqualifyTarget?.scope === 'all'
                    ? 'All disqualified scores will count again in leaderboards and daily scores.'
                    : 'Selected scores will count again in leaderboards and daily scores.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="quiz-disqualify-note">Note</Label>
            <Textarea
              id="quiz-disqualify-note"
              value={disqualifyNote}
              onChange={(e) => setDisqualifyNote(e.target.value)}
              maxLength={500}
              required
              placeholder={
                disqualifyTarget?.disqualified
                  ? 'Reason for disqualification'
                  : 'Reason for re-qualification'
              }
              disabled={disqualifySaving}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDisqualifyTarget(null);
                setDisqualifyNote('');
              }}
              disabled={disqualifySaving}
            >
              Cancel
            </Button>
            <Button
              variant={disqualifyTarget?.disqualified ? 'destructive' : 'default'}
              onClick={requestDisqualifyConfirm}
              disabled={disqualifySaving}
            >
              Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={disqualifyConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !disqualifySaving) setDisqualifyConfirmOpen(false);
        }}
        title={
          disqualifyTarget?.disqualified ? 'Confirm disqualification?' : 'Confirm re-qualification?'
        }
        description={
          disqualifyTarget?.disqualified
            ? 'Disqualified scores are removed from leaderboards and daily scores. This action is logged with your note. Continue only if you are sure.'
            : 'Re-qualified scores will count again in leaderboards and daily scores. This action is logged with your note. Continue only if you are sure.'
        }
        confirmLabel={disqualifyTarget?.disqualified ? 'Confirm disqualify' : 'Confirm re-qualify'}
        cancelLabel="Go back"
        variant={disqualifyTarget?.disqualified ? 'destructive' : 'warning'}
        loading={disqualifySaving}
        onConfirm={() => void onConfirmDisqualify()}
      />

      <ConfirmDialog
        open={Boolean(deleteAttemptsTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingAttempts) setDeleteAttemptsTarget(null);
        }}
        title="Delete quiz attempts? (dev only)"
        description={
          deleteAttemptsTarget?.scope === 'one'
            ? `${deleteAttemptsTarget.studentLabel}'s attempt for this quiz will be permanently removed (including answers and re-attempt grants). It will look as if they never started.`
            : deleteAttemptsTarget?.scope === 'all'
              ? 'All attempts for this quiz will be permanently removed (including answers and re-attempt grants). Students will look as if they never started.'
              : 'Selected attempts will be permanently removed (including answers and re-attempt grants). Those students will look as if they never started.'
        }
        confirmLabel="Delete permanently"
        variant="destructive"
        loading={deletingAttempts}
        onConfirm={() => void onConfirmDeleteAttempts()}
      />
    </div>
  );
}
