import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FilterX, Pencil, Plus, Power, PowerOff, Search } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { AdminPagination } from '@/components/admin-pagination';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { SortableHead } from '@/components/sortable-head';
import { TableSelectBar, TableSelectCheckbox } from '@/components/table-select-bar';
import { TableSortSelect } from '@/components/table-sort-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DatePicker, TimePicker } from '@/components/ui/date-time-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useDebounce } from '@/hooks/use-debounce';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useTableSort } from '@/hooks/use-table-sort';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { ProgramTargetFields } from '@/components/program-target-fields';
import { needsProgramTarget, programTargetReady } from '@/lib/program-target-utils';
import {
  canExportQuiz,
  downloadQuizExport,
  EXPORT_DISABLED_HINT,
  quizExportFilename,
} from '@/lib/quiz-export';
import { useProgramScope } from '@/hooks/use-program-scope';
import {
  calendarYmd,
  combineIstIso,
  formatDisplayDateTimeRange,
  formatTimeHm,
  todayYmd,
} from '@/lib/format-datetime';
import { sortRecords } from '@/lib/sort-records';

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
  _count: { questions: number; attempts: number };
};

type FormState = {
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

type SortKey = 'name' | 'status' | 'config' | 'window';

const QUIZ_SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'status', label: 'Status' },
  { value: 'config', label: 'Questions' },
  { value: 'window', label: 'Window' },
];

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

function emptyForm(): FormState {
  return {
    name: '',
    scheduledDate: todayYmd(),
    startTime: '10:00',
    endTime: '10:15',
    durationMinutes: 15,
    requireAttendance: true,
    requireGeofence: false,
    allowPrevious: false,
    questionShuffle: true,
    optionShuffle: true,
    scoreVisible: false,
    answersVisible: false,
    dailyLeaderboardVisible: true,
    overallLeaderboardVisible: true,
    dailyGroupLeaderboardVisible: true,
    overallGroupLeaderboardVisible: true,
    countsForGroupLeaderboard: true,
  };
}

function toForm(quiz: Quiz): FormState {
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

function formPayload(form: FormState) {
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

function QuizExportButton({ quiz }: { quiz: Quiz }) {
  const [exporting, setExporting] = useState(false);
  const enabled = canExportQuiz(quiz);

  async function download(format: 'xlsx' | 'csv') {
    setExporting(true);
    try {
      await downloadQuizExport(quiz.id, quizExportFilename(quiz), format);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export quiz results');
    } finally {
      setExporting(false);
    }
  }

  const trigger = (
    <Button
      size="icon"
      variant="outline"
      disabled={!enabled || exporting}
      aria-label={`Export ${quiz.name}`}
    >
      {exporting ? <Spinner /> : <Download />}
    </Button>
  );

  if (!enabled) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">{trigger}</span>
        </TooltipTrigger>
        <TooltipContent>{EXPORT_DISABLED_HINT}</TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Popover>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-40 p-1" align="end">
        <Button
          variant="ghost"
          className="w-full justify-start"
          onClick={() => void download('xlsx')}
        >
          Excel
        </Button>
        <Button
          variant="ghost"
          className="w-full justify-start"
          onClick={() => void download('csv')}
        >
          CSV
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function statusVariant(status: string): 'success' | 'warning' | 'outline' {
  if (status === 'published') return 'success';
  if (status === 'draft') return 'warning';
  return 'outline';
}

function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="flex flex-col gap-0.5">
        <span>{label}</span>
        {description ? <span className="text-xs text-muted-foreground">{description}</span> : null}
      </span>
      <Switch checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
    </label>
  );
}

export function QuizzesPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { scope } = useProgramScope();
  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 1000).trim();
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState<{
    id: string;
    action: 'publish' | 'close';
    label: string;
  } | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [bulkStatus, setBulkStatus] = useState<'publish' | 'close' | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setPage(1);
  }, [searchQ, statusFilter, sortBy, sortDir]);

  const list = useQuery({
    queryKey: ['quizzes', scope?.collegeId, scope?.courseId],
    queryFn: () => api<{ quizzes: Quiz[] }>('/api/quizzes'),
    placeholderData: keepPreviousData,
  });

  const filtered = useMemo(() => {
    let rows = list.data?.quizzes ?? [];
    const needle = searchQ.toLowerCase();
    if (needle) {
      rows = rows.filter((quiz) => quiz.name.toLowerCase().includes(needle));
    }
    if (statusFilter !== 'all') {
      rows = rows.filter((quiz) => quiz.status === statusFilter);
    }
    return rows;
  }, [list.data?.quizzes, searchQ, statusFilter]);

  const sorted = useMemo(
    () =>
      sortBy
        ? sortRecords(filtered, sortBy, sortDir, {
            name: (quiz) => quiz.name,
            status: (quiz) => quiz.status,
            config: (quiz) => quiz._count.questions,
            window: (quiz) => quiz.startsAt,
          })
        : filtered,
    [filtered, sortBy, sortDir],
  );
  const total = sorted.length;
  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);
  const pageIds = useMemo(() => pageRows.map((quiz) => quiz.id), [pageRows]);
  const allIds = useMemo(() => sorted.map((quiz) => quiz.id), [sorted]);
  const selection = useTableSelection({
    pageIds,
    allIds,
    filterKey: `${searchQ}|${statusFilter}`,
    pageKey: `${page}|${pageSize}`,
  });

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setErrors({});
    setOpen(true);
  }

  function openEdit(quiz: Quiz) {
    setEditingId(quiz.id);
    setForm(toForm(quiz));
    setErrors({});
    setOpen(true);
  }

  function quizRowActions(quiz: Quiz) {
    return (
      <div className="flex justify-end gap-1">
        <Button size="icon" variant="outline" aria-label="Edit quiz" onClick={() => openEdit(quiz)}>
          <Pencil />
        </Button>
        {quiz.status === 'published' ? (
          <Button
            size="icon"
            variant="outline"
            aria-label="Close quiz"
            onClick={() => setStatusConfirm({ id: quiz.id, action: 'close', label: quiz.name })}
          >
            <PowerOff />
          </Button>
        ) : (
          <Button
            size="icon"
            variant="outline"
            aria-label={quiz.status === 'closed' ? 'Republish quiz' : 'Publish quiz'}
            onClick={() => setStatusConfirm({ id: quiz.id, action: 'publish', label: quiz.name })}
          >
            <Power />
          </Button>
        )}
        <QuizExportButton quiz={quiz} />
        <Button variant="outline" asChild>
          <Link to={`/admin/quizzes/${quiz.id}?tab=responses`}>Responses</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link to={`/admin/quizzes/${quiz.id}`}>Manage</Link>
        </Button>
      </div>
    );
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!editingId && needsProgramTarget(user) && !programTargetReady(scope)) {
      toast.error('Select a college and course before creating a quiz.');
      return;
    }
    const nextErrors: Record<string, string> = {};
    if (form.name.trim().length < 2)
      nextErrors.name = 'Enter a quiz name with at least 2 characters.';
    if (!parseLocalDate(form.scheduledDate))
      nextErrors.scheduledDate = 'Select a valid scheduled date.';
    if (!parseTime(form.startTime)) nextErrors.startTime = 'Select a valid start time.';
    if (!parseTime(form.endTime)) nextErrors.endTime = 'Select a valid end time.';
    if (parseTime(form.startTime) && parseTime(form.endTime) && form.endTime <= form.startTime)
      nextErrors.endTime = 'End time must be after start time.';
    if (!Number.isFinite(form.durationMinutes) || form.durationMinutes < 1)
      nextErrors.durationMinutes = 'Duration must be a positive number.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      const body = formPayload(form);
      if (editingId) {
        await api(`/api/quizzes/${editingId}`, { method: 'PATCH', body: JSON.stringify(body) });
        toast.success('Quiz updated');
      } else {
        await api('/api/quizzes', {
          method: 'POST',
          body: JSON.stringify({ ...body, status: 'draft' }),
        });
        toast.success('Quiz created');
      }
      await qc.invalidateQueries({ queryKey: ['quizzes'] });
      setOpen(false);
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not save. Check the form and try again.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function onStatusConfirm() {
    if (!statusConfirm) return;
    setStatusSaving(true);
    try {
      await api(`/api/quizzes/${statusConfirm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: statusConfirm.action === 'publish' ? 'published' : 'closed',
        }),
      });
      await qc.invalidateQueries({ queryKey: ['quizzes'] });
      toast.success(statusConfirm.action === 'publish' ? 'Quiz published' : 'Quiz closed');
      setStatusConfirm(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    } finally {
      setStatusSaving(false);
    }
  }

  async function onBulkStatusConfirm() {
    if (!bulkStatus) return;
    setStatusSaving(true);
    try {
      const ids = [...selection.selectedIds];
      await Promise.all(
        ids.map((id) =>
          api(`/api/quizzes/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: bulkStatus === 'publish' ? 'published' : 'closed' }),
          }),
        ),
      );
      await qc.invalidateQueries({ queryKey: ['quizzes'] });
      toast.success(
        bulkStatus === 'publish'
          ? `Published ${ids.length} quiz${ids.length === 1 ? '' : 'zes'}`
          : `Closed ${ids.length} quiz${ids.length === 1 ? '' : 'zes'}`,
      );
      selection.clear();
      setBulkStatus(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    } finally {
      setStatusSaving(false);
    }
  }

  const filtersActive = q.length > 0 || statusFilter !== 'all';

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Quizzes"
        description="Create, schedule, and publish induction quizzes."
        actions={
          <Button onClick={openCreate}>
            <Plus />
            New quiz
          </Button>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="w-full pl-9"
            placeholder="Search quizzes"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full shrink-0 sm:w-40">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="draft">Draft</SelectItem>
              <SelectItem value="published">Published</SelectItem>
              <SelectItem value="closed">Closed</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0"
          disabled={!filtersActive}
          aria-label="Clear filters"
          title="Clear filters"
          onClick={() => {
            setQ('');
            setStatusFilter('all');
          }}
        >
          <FilterX className="size-4" />
        </Button>
        <TableSortSelect
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={onSort}
          onSetSort={setSort}
          onClear={() => setSort('')}
          options={QUIZ_SORT_OPTIONS}
        />
      </div>

      <TableSelectBar selection={selection}>
        <Button size="sm" variant="secondary" onClick={() => setBulkStatus('publish')}>
          <Power className="size-4" />
          Publish
        </Button>
        <Button size="sm" variant="outline" onClick={() => setBulkStatus('close')}>
          <PowerOff className="size-4" />
          Close
        </Button>
      </TableSelectBar>

      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <TableSelectCheckbox selection={selection} entityLabel="quizzes" />
              </TableHead>
              <SortableHead
                label="Name"
                column="name"
                sortBy={sortBy}
                sortDir={sortDir}
                onSort={onSort}
                align="start"
              />
              <SortableHead
                label="Status"
                column="status"
                sortBy={sortBy}
                sortDir={sortDir}
                onSort={onSort}
              />
              <SortableHead
                label="Config"
                column="config"
                sortBy={sortBy}
                sortDir={sortDir}
                onSort={onSort}
                align="end"
              />
              <SortableHead
                label="Window"
                column="window"
                sortBy={sortBy}
                sortDir={sortDir}
                onSort={onSort}
                align="start"
              />
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6}>
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              : null}
            {!list.isLoading && pageRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                  {list.isError ? 'Could not load quizzes.' : 'No quizzes match these filters.'}
                </TableCell>
              </TableRow>
            ) : null}
            {pageRows.map((quiz) => (
              <TableRow
                key={quiz.id}
                className="cursor-pointer"
                onClick={() => navigate(`/admin/quizzes/${quiz.id}`)}
              >
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    checked={selection.selectedIds.has(quiz.id)}
                    onCheckedChange={(checked) => selection.toggleOne(quiz.id, checked === true)}
                    aria-label={`Select ${quiz.name}`}
                  />
                </TableCell>
                <TableCell align="start" wrap className="font-medium">
                  {quiz.name}
                </TableCell>
                <TableCell>
                  <Badge variant={statusVariant(quiz.status)}>{quiz.status}</Badge>
                </TableCell>
                <TableCell align="end" className="tabular-nums text-muted-foreground">
                  {quiz._count.questions} q · {Math.round(quiz.durationSeconds / 60)}m
                </TableCell>
                <TableCell align="start" className="text-muted-foreground">
                  {formatDisplayDateTimeRange(quiz.startsAt, quiz.endsAt)}
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>{quizRowActions(quiz)}</TableCell>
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

      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!saving) setOpen(next);
        }}
      >
        <SheetContent className="w-[min(100%,36rem)]">
          <SheetHeader>
            <SheetTitle>{editingId ? 'Edit quiz' : 'New quiz'}</SheetTitle>
          </SheetHeader>
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => void onSave(e)}>
            <fieldset disabled={saving} className="contents">
              <SheetBody className="flex flex-col gap-4">
                <Tabs defaultValue="details">
                  <TabsList>
                    <TabsTrigger value="details">Details</TabsTrigger>
                    <TabsTrigger value="rules">Rules</TabsTrigger>
                    <TabsTrigger value="visibility">Visibility</TabsTrigger>
                    <TabsTrigger value="preview">Preview</TabsTrigger>
                  </TabsList>
                  <TabsContent value="details" className="flex flex-col gap-4">
                    {!editingId ? <ProgramTargetFields /> : null}
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="quiz-name">Name</Label>
                      <Input
                        id="quiz-name"
                        minLength={2}
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        disabled={saving}
                        aria-invalid={!!errors.name}
                      />
                      {errors.name ? (
                        <p className="text-sm text-destructive">{errors.name}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label>Scheduled date</Label>
                      <DatePicker
                        value={parseLocalDate(form.scheduledDate)}
                        onChange={(d) =>
                          setForm({ ...form, scheduledDate: d ? format(d, 'yyyy-MM-dd') : '' })
                        }
                        placeholder="Pick scheduled date"
                        disabled={saving}
                        aria-invalid={!!errors.scheduledDate}
                      />
                      {errors.scheduledDate ? (
                        <p className="text-sm text-destructive">{errors.scheduledDate}</p>
                      ) : null}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-2">
                        <Label>Starts At</Label>
                        <TimePicker
                          value={parseTime(form.startTime)}
                          onChange={(d) =>
                            setForm({ ...form, startTime: d ? format(d, 'HH:mm') : '' })
                          }
                          placeholder="Pick start time"
                          disabled={saving}
                          aria-invalid={!!errors.startTime}
                        />
                        {errors.startTime ? (
                          <p className="text-sm text-destructive">{errors.startTime}</p>
                        ) : null}
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label>Ends At</Label>
                        <TimePicker
                          value={parseTime(form.endTime)}
                          onChange={(d) =>
                            setForm({ ...form, endTime: d ? format(d, 'HH:mm') : '' })
                          }
                          placeholder="Pick end time"
                          disabled={saving}
                          aria-invalid={!!errors.endTime}
                        />
                        {errors.endTime ? (
                          <p className="text-sm text-destructive">{errors.endTime}</p>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="quiz-duration">Duration (minutes)</Label>
                      <Input
                        id="quiz-duration"
                        type="number"
                        min={1}
                        max={240}
                        value={form.durationMinutes}
                        onChange={(e) =>
                          setForm({ ...form, durationMinutes: Number(e.target.value) })
                        }
                        disabled={saving}
                        aria-invalid={!!errors.durationMinutes}
                      />
                      {errors.durationMinutes ? (
                        <p className="text-sm text-destructive">{errors.durationMinutes}</p>
                      ) : null}
                    </div>
                  </TabsContent>
                  <TabsContent value="rules" className="flex flex-col gap-3">
                    <SwitchRow
                      label="Require attendance marking?"
                      description="Students must mark today's attendance before starting this quiz."
                      checked={form.requireAttendance}
                      onCheckedChange={(v) => setForm({ ...form, requireAttendance: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Require campus location?"
                      description="Students must be inside the campus geofence to start this quiz."
                      checked={form.requireGeofence}
                      onCheckedChange={(v) => setForm({ ...form, requireGeofence: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Allow previous"
                      description="Students can go back to earlier questions."
                      checked={form.allowPrevious}
                      onCheckedChange={(v) => setForm({ ...form, allowPrevious: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Shuffle questions"
                      checked={form.questionShuffle}
                      onCheckedChange={(v) => setForm({ ...form, questionShuffle: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Shuffle options"
                      checked={form.optionShuffle}
                      onCheckedChange={(v) => setForm({ ...form, optionShuffle: v })}
                      disabled={saving}
                    />
                  </TabsContent>
                  <TabsContent value="visibility" className="flex flex-col gap-3">
                    <SwitchRow
                      label="Show scores to students"
                      checked={form.scoreVisible}
                      onCheckedChange={(v) => setForm({ ...form, scoreVisible: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Show answers after submit"
                      checked={form.answersVisible}
                      onCheckedChange={(v) => setForm({ ...form, answersVisible: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Count toward group scores"
                      description="When off, this quiz still ranks students individually. Marks are not added to daily or overall group totals. You can change this later; group boards update on the next refresh."
                      checked={form.countsForGroupLeaderboard}
                      onCheckedChange={(v) => setForm({ ...form, countsForGroupLeaderboard: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Daily leaderboard"
                      checked={form.dailyLeaderboardVisible}
                      onCheckedChange={(v) => setForm({ ...form, dailyLeaderboardVisible: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Overall leaderboard"
                      checked={form.overallLeaderboardVisible}
                      onCheckedChange={(v) => setForm({ ...form, overallLeaderboardVisible: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Daily group leaderboard"
                      checked={form.dailyGroupLeaderboardVisible}
                      onCheckedChange={(v) => setForm({ ...form, dailyGroupLeaderboardVisible: v })}
                      disabled={saving}
                    />
                    <SwitchRow
                      label="Overall group leaderboard"
                      checked={form.overallGroupLeaderboardVisible}
                      onCheckedChange={(v) =>
                        setForm({ ...form, overallGroupLeaderboardVisible: v })
                      }
                      disabled={saving}
                    />
                  </TabsContent>
                  <TabsContent value="preview" className="flex flex-col gap-2 text-sm">
                    <p>
                      <span className="text-muted-foreground">Name · </span>
                      {form.name || '—'}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Window · </span>
                      {form.scheduledDate || '—'} {form.startTime || '—'}–{form.endTime || '—'}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Duration · </span>
                      {form.durationMinutes} min
                    </p>
                    <p>
                      <span className="text-muted-foreground">Shuffle · </span>
                      {[
                        form.questionShuffle ? 'questions' : null,
                        form.optionShuffle ? 'options' : null,
                      ]
                        .filter(Boolean)
                        .join(', ') || 'off'}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Attendance · </span>
                      {form.requireAttendance ? 'required before attempt' : 'not required'}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Campus location · </span>
                      {form.requireGeofence ? 'required to start' : 'not required'}
                    </p>
                    <p>
                      <span className="text-muted-foreground">Visibility · </span>
                      {[
                        form.scoreVisible ? 'scores' : null,
                        form.answersVisible ? 'answers' : null,
                        form.dailyLeaderboardVisible ? 'daily LB' : null,
                        form.overallLeaderboardVisible ? 'overall LB' : null,
                        form.countsForGroupLeaderboard ? 'counts for groups' : null,
                      ]
                        .filter(Boolean)
                        .join(', ') || 'hidden'}
                    </p>
                  </TabsContent>
                </Tabs>
              </SheetBody>
            </fieldset>
            <SheetFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Spinner data-icon="inline-start" /> : null}
                {saving ? (editingId ? 'Saving…' : 'Creating…') : editingId ? 'Save' : 'Create'}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={!!statusConfirm}
        onOpenChange={(next) => {
          if (!next) setStatusConfirm(null);
        }}
        title={
          statusConfirm?.action === 'close' ? 'Close quiz?' : statusConfirm ? 'Publish quiz?' : ''
        }
        description={
          statusConfirm?.action === 'close'
            ? `Students will no longer be able to start “${statusConfirm.label}”. In-progress attempts continue until their timer ends.`
            : statusConfirm
              ? `Students will be able to take “${statusConfirm.label}” during the scheduled window.`
              : ''
        }
        confirmLabel={statusConfirm?.action === 'close' ? 'Close quiz' : 'Publish'}
        variant={statusConfirm?.action === 'close' ? 'warning' : 'default'}
        loading={statusSaving}
        onConfirm={() => void onStatusConfirm()}
      />

      <ConfirmDialog
        open={!!bulkStatus}
        onOpenChange={(next) => {
          if (!next) setBulkStatus(null);
        }}
        title={bulkStatus === 'close' ? 'Close selected quizzes?' : 'Publish selected quizzes?'}
        description={
          bulkStatus === 'close'
            ? `${selection.selectedCount} quiz${selection.selectedCount === 1 ? '' : 'zes'} will no longer accept new attempts. In-progress attempts continue until their timer ends.`
            : `${selection.selectedCount} quiz${selection.selectedCount === 1 ? '' : 'zes'} will be available during their scheduled windows.`
        }
        confirmLabel={bulkStatus === 'close' ? 'Close quizzes' : 'Publish'}
        variant={bulkStatus === 'close' ? 'warning' : 'default'}
        loading={statusSaving}
        onConfirm={() => void onBulkStatusConfirm()}
      />
    </div>
  );
}
