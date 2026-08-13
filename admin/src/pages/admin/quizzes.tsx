import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { FilterX, Loader2, Pencil, Plus, Power, PowerOff, Search } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { AdminPagination } from '@/components/admin-pagination';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker, TimePicker } from '@/components/ui/date-time-picker';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useDebounce } from '@/hooks/use-debounce';
import { api, ApiError } from '@/lib/api';

type Quiz = {
  id: string;
  name: string;
  status: string;
  scheduledDate: string;
  startsAt: string;
  endsAt: string;
  durationSeconds: number;
  questionShuffle: boolean;
  optionShuffle: boolean;
  scoreVisible: boolean;
  answersVisible: boolean;
  dailyLeaderboardVisible: boolean;
  overallLeaderboardVisible: boolean;
  dailyGroupLeaderboardVisible: boolean;
  overallGroupLeaderboardVisible: boolean;
  _count: { questions: number; attempts: number };
};

type FormState = {
  name: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  questionShuffle: boolean;
  optionShuffle: boolean;
  scoreVisible: boolean;
  answersVisible: boolean;
  dailyLeaderboardVisible: boolean;
  overallLeaderboardVisible: boolean;
  dailyGroupLeaderboardVisible: boolean;
  overallGroupLeaderboardVisible: boolean;
};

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

function combine(dateYmd: string, hm: string) {
  const [y, mo, d] = dateYmd.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  if (![y, mo, d, h, mi].every((n) => Number.isFinite(n))) return null;
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}

function emptyForm(): FormState {
  return {
    name: '',
    scheduledDate: format(new Date(), 'yyyy-MM-dd'),
    startTime: '10:00',
    endTime: '10:15',
    durationMinutes: 15,
    questionShuffle: true,
    optionShuffle: true,
    scoreVisible: false,
    answersVisible: false,
    dailyLeaderboardVisible: true,
    overallLeaderboardVisible: true,
    dailyGroupLeaderboardVisible: true,
    overallGroupLeaderboardVisible: true,
  };
}

function toForm(quiz: Quiz): FormState {
  return {
    name: quiz.name,
    scheduledDate: toDateInput(quiz.scheduledDate),
    startTime: format(new Date(quiz.startsAt), 'HH:mm'),
    endTime: format(new Date(quiz.endsAt), 'HH:mm'),
    durationMinutes: Math.max(1, Math.round(quiz.durationSeconds / 60)),
    questionShuffle: quiz.questionShuffle,
    optionShuffle: quiz.optionShuffle,
    scoreVisible: quiz.scoreVisible,
    answersVisible: quiz.answersVisible,
    dailyLeaderboardVisible: quiz.dailyLeaderboardVisible,
    overallLeaderboardVisible: quiz.overallLeaderboardVisible,
    dailyGroupLeaderboardVisible: quiz.dailyGroupLeaderboardVisible,
    overallGroupLeaderboardVisible: quiz.overallGroupLeaderboardVisible,
  };
}

function formPayload(form: FormState) {
  const startsAt = combine(form.scheduledDate, form.startTime);
  const endsAt = combine(form.scheduledDate, form.endTime);
  if (
    !startsAt ||
    !endsAt ||
    Number.isNaN(startsAt.getTime()) ||
    Number.isNaN(endsAt.getTime())
  ) {
    throw new Error('Enter a scheduled date plus starts at and ends at times');
  }
  const diffMs = endsAt.getTime() - startsAt.getTime();
  if (diffMs < 5 * 60 * 1000) {
    throw new Error('Ends at must be at least 5 minutes after starts at');
  }
  if (diffMs > 8 * 60 * 60 * 1000) {
    throw new Error('Ends at must be within 8 hours of starts at');
  }
  const durationSeconds = Math.round(form.durationMinutes * 60);
  if (durationSeconds < 30 || durationSeconds > 4 * 60 * 60) {
    throw new Error('Duration must be between 30 seconds and 4 hours');
  }
  return {
    name: form.name.trim(),
    scheduledDate: form.scheduledDate,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    durationSeconds,
    questionShuffle: form.questionShuffle,
    optionShuffle: form.optionShuffle,
    scoreVisible: form.scoreVisible,
    answersVisible: form.answersVisible,
    dailyLeaderboardVisible: form.dailyLeaderboardVisible,
    overallLeaderboardVisible: form.overallLeaderboardVisible,
    dailyGroupLeaderboardVisible: form.dailyGroupLeaderboardVisible,
    overallGroupLeaderboardVisible: form.overallGroupLeaderboardVisible,
  };
}

function statusVariant(status: string): 'success' | 'warning' | 'outline' {
  if (status === 'published') return 'success';
  if (status === 'draft') return 'warning';
  return 'outline';
}

export function QuizzesPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 1000).trim();
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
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

  useEffect(() => {
    setPage(1);
  }, [searchQ, statusFilter]);

  const list = useQuery({
    queryKey: ['quizzes'],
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

  const total = filtered.length;
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setOpen(true);
  }

  function openEdit(quiz: Quiz) {
    setEditingId(quiz.id);
    setForm(toForm(quiz));
    setOpen(true);
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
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
        err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Save failed',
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
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setStatusSaving(false);
    }
  }

  const filtersActive = q.length > 0 || statusFilter !== 'all';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Quizzes</h1>
          <p className="text-sm text-muted-foreground">
            Create, schedule, and publish induction quizzes.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="size-4" />
          New quiz
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search quizzes"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40">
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
        {filtersActive ? (
          <Button
            variant="outline"
            size="icon"
            aria-label="Clear filters"
            onClick={() => {
              setQ('');
              setStatusFilter('all');
            }}
          >
            <FilterX className="size-4" />
          </Button>
        ) : null}
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Config</TableHead>
              <TableHead>Window</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={5}>
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              : null}
            {!list.isLoading && pageRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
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
                <TableCell className="font-medium">{quiz.name}</TableCell>
                <TableCell>
                  <Badge variant={statusVariant(quiz.status)}>{quiz.status}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {quiz._count.questions} q · {Math.round(quiz.durationSeconds / 60)}m
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {new Date(quiz.startsAt).toLocaleString()} –{' '}
                  {new Date(quiz.endsAt).toLocaleTimeString()}
                </TableCell>
                <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Edit quiz"
                      onClick={() => openEdit(quiz)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    {quiz.status === 'published' ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Close quiz"
                        onClick={() =>
                          setStatusConfirm({ id: quiz.id, action: 'close', label: quiz.name })
                        }
                      >
                        <PowerOff className="size-4" />
                      </Button>
                    ) : (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={quiz.status === 'closed' ? 'Republish quiz' : 'Publish quiz'}
                        onClick={() =>
                          setStatusConfirm({ id: quiz.id, action: 'publish', label: quiz.name })
                        }
                      >
                        <Power className="size-4" />
                      </Button>
                    )}
                    <Button size="sm" variant="outline" asChild>
                      <Link to={`/admin/quizzes/${quiz.id}`}>Manage</Link>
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

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-[min(100%,36rem)]">
          <SheetHeader>
            <SheetTitle>{editingId ? 'Edit quiz' : 'New quiz'}</SheetTitle>
          </SheetHeader>
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => void onSave(e)}>
            <SheetBody className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="quiz-name">Name</Label>
                <Input
                  id="quiz-name"
                  required
                  minLength={2}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Scheduled date</Label>
                <DatePicker
                  value={parseLocalDate(form.scheduledDate)}
                  onChange={(d) =>
                    setForm({ ...form, scheduledDate: d ? format(d, 'yyyy-MM-dd') : '' })
                  }
                  placeholder="Pick scheduled date"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Starts At</Label>
                  <TimePicker
                    value={parseTime(form.startTime)}
                    onChange={(d) => setForm({ ...form, startTime: d ? format(d, 'HH:mm') : '' })}
                    placeholder="Pick start time"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Ends At</Label>
                  <TimePicker
                    value={parseTime(form.endTime)}
                    onChange={(d) => setForm({ ...form, endTime: d ? format(d, 'HH:mm') : '' })}
                    placeholder="Pick end time"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="quiz-duration">Duration (minutes)</Label>
                <Input
                  id="quiz-duration"
                  type="number"
                  min={1}
                  max={240}
                  required
                  value={form.durationMinutes}
                  onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-3">
                <Label>Shuffle</Label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.questionShuffle}
                    onCheckedChange={(v) => setForm({ ...form, questionShuffle: v === true })}
                  />
                  Shuffle questions
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.optionShuffle}
                    onCheckedChange={(v) => setForm({ ...form, optionShuffle: v === true })}
                  />
                  Shuffle options
                </label>
              </div>
              <div className="space-y-3">
                <Label>Visibility</Label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.scoreVisible}
                    onCheckedChange={(v) => setForm({ ...form, scoreVisible: v === true })}
                  />
                  Show scores to students
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.answersVisible}
                    onCheckedChange={(v) => setForm({ ...form, answersVisible: v === true })}
                  />
                  Show answers after submit
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.dailyLeaderboardVisible}
                    onCheckedChange={(v) =>
                      setForm({ ...form, dailyLeaderboardVisible: v === true })
                    }
                  />
                  Daily leaderboard
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.overallLeaderboardVisible}
                    onCheckedChange={(v) =>
                      setForm({ ...form, overallLeaderboardVisible: v === true })
                    }
                  />
                  Overall leaderboard
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.dailyGroupLeaderboardVisible}
                    onCheckedChange={(v) =>
                      setForm({ ...form, dailyGroupLeaderboardVisible: v === true })
                    }
                  />
                  Daily group leaderboard
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.overallGroupLeaderboardVisible}
                    onCheckedChange={(v) =>
                      setForm({ ...form, overallGroupLeaderboardVisible: v === true })
                    }
                  />
                  Overall group leaderboard
                </label>
              </div>
            </SheetBody>
            <SheetFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                {editingId ? 'Save' : 'Create'}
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
    </div>
  );
}
