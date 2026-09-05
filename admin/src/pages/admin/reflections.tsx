import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { FilterX, Plus, Power, PowerOff, Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  needsProgramTarget,
  ProgramTargetFields,
  programTargetReady,
} from '@/components/program-target-fields';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FormatExportMenu } from '@/components/format-export-menu';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { SortableHead } from '@/components/sortable-head';
import { TableSortSelect } from '@/components/table-sort-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker, TimePicker } from '@/components/ui/date-time-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/use-debounce';
import { useTableSort } from '@/hooks/use-table-sort';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useProgramScope } from '@/lib/program-scope';
import { combineIstIso, formatDisplayDateTimeRange, todayYmd } from '@/lib/format-datetime';
import { downloadApiBlob, exportFilenameSlug } from '@/lib/reports-export';
import { sortRecords } from '@/lib/sort-records';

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
  _count: { questions: number; submissions: number };
};

type FormState = {
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  evaluationEnabled: boolean;
};

type SortKey = 'title' | 'status' | 'window' | 'questions' | 'responses';

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'title', label: 'Title' },
  { value: 'status', label: 'Status' },
  { value: 'window', label: 'Window' },
  { value: 'questions', label: 'Questions' },
  { value: 'responses', label: 'Responses' },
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
    title: '',
    scheduledDate: todayYmd(),
    startTime: '16:00',
    endTime: '18:00',
    evaluationEnabled: true,
  };
}

function formPayload(form: FormState) {
  const startsAt = combineIstIso(form.scheduledDate, form.startTime);
  const endsAt = combineIstIso(form.scheduledDate, form.endTime);
  if (!startsAt || !endsAt) {
    throw new Error('Enter a scheduled date plus starts at and ends at times');
  }
  return {
    title: form.title.trim(),
    scheduledDate: form.scheduledDate,
    startTime: form.startTime,
    endTime: form.endTime,
    startsAt,
    endsAt,
    evaluationEnabled: form.evaluationEnabled,
  };
}

function statusBadge(status: Reflection['status']) {
  if (status === 'published') return <Badge variant="success">Published</Badge>;
  if (status === 'closed') return <Badge variant="secondary">Closed</Badge>;
  return <Badge variant="outline">Draft</Badge>;
}

export function ReflectionsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { scope } = useProgramScope();
  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 250).trim();
  const [statusFilter, setStatusFilter] = useState('all');
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>('window');
  const list = useQuery({
    queryKey: ['reflections', scope?.collegeId, scope?.courseId],
    queryFn: () => api<{ reflections: Reflection[] }>('/api/reflections'),
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState<{
    id: string;
    action: 'publish' | 'close';
    label: string;
  } | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const filtered = useMemo(() => {
    let rows = list.data?.reflections ?? [];
    const needle = searchQ.toLowerCase();
    if (needle) {
      rows = rows.filter((row) => row.title.toLowerCase().includes(needle));
    }
    if (statusFilter !== 'all') {
      rows = rows.filter((row) => row.status === statusFilter);
    }
    return rows;
  }, [list.data?.reflections, searchQ, statusFilter]);

  const rows = useMemo(
    () =>
      sortRecords(filtered, sortBy || 'window', sortDir, {
        title: (row) => row.title,
        status: (row) => row.status,
        window: (row) => row.startsAt,
        questions: (row) => row._count.questions,
        responses: (row) => row._count.submissions,
      }),
    [filtered, sortBy, sortDir],
  );

  const filtersActive = q.length > 0 || statusFilter !== 'all';

  function rowActions(row: Reflection) {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {row.status === 'published' ? (
          <Button
            size="icon"
            variant="ghost"
            aria-label="Close reflection"
            onClick={() => setStatusConfirm({ id: row.id, action: 'close', label: row.title })}
          >
            <PowerOff />
          </Button>
        ) : (
          <Button
            size="icon"
            variant="ghost"
            aria-label={row.status === 'closed' ? 'Republish reflection' : 'Publish reflection'}
            onClick={() => setStatusConfirm({ id: row.id, action: 'publish', label: row.title })}
          >
            <Power />
          </Button>
        )}
        <Button className="min-w-24" size="sm" variant="outline" asChild>
          <Link to={`/admin/reflections/${row.id}`}>Manage</Link>
        </Button>
        <FormatExportMenu
          ariaLabel={`Export ${row.title}`}
          disabled={row._count.submissions < 1}
          disabledHint="Export after at least one student has submitted."
          onExport={(format) =>
            downloadApiBlob(
              `/api/reflections/admin/${row.id}/export?format=${format}`,
              `reflection-${exportFilenameSlug(row.title, 'reflection')}.${format}`,
            )
          }
        />
      </div>
    );
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (needsProgramTarget(user) && !programTargetReady(scope)) {
      toast.error('Select a college and course before creating a reflection.');
      return;
    }
    const nextErrors: Record<string, string> = {};
    if (form.title.trim().length < 2) nextErrors.title = 'Enter a title with at least 2 characters.';
    if (!parseLocalDate(form.scheduledDate)) nextErrors.scheduledDate = 'Select a valid scheduled date.';
    if (!parseTime(form.startTime)) nextErrors.startTime = 'Select a valid start time.';
    if (!parseTime(form.endTime)) nextErrors.endTime = 'Select a valid end time.';
    if (parseTime(form.startTime) && parseTime(form.endTime) && form.endTime <= form.startTime) {
      nextErrors.endTime = 'End time must be after start time.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await api('/api/reflections', {
        method: 'POST',
        body: JSON.stringify({ ...formPayload(form), status: 'draft' }),
      });
      toast.success('Reflection created');
      await qc.invalidateQueries({ queryKey: ['reflections'] });
      setOpen(false);
      setForm(emptyForm());
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function onStatusConfirm() {
    if (!statusConfirm) return;
    setStatusSaving(true);
    try {
      await api(`/api/reflections/${statusConfirm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: statusConfirm.action === 'publish' ? 'published' : 'closed' }),
      });
      toast.success(statusConfirm.action === 'publish' ? 'Reflection published' : 'Reflection closed');
      await qc.invalidateQueries({ queryKey: ['reflections'] });
      setStatusConfirm(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setStatusSaving(false);
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Reflections"
        description="Daily student feedback forms. No scores."
        actions={
          <Button
            className="w-full sm:w-auto"
            onClick={() => {
              setForm(emptyForm());
              setErrors({});
              setOpen(true);
            }}
          >
            <Plus />
            New reflection
          </Button>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="w-full pl-9"
            placeholder="Search reflections"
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
          options={SORT_OPTIONS}
          defaultLabel="Window"
          className="w-full sm:w-44 md:hidden"
        />
      </div>

      {list.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-28 md:h-64" />
          <Skeleton className="h-28 md:hidden" />
        </div>
      ) : (
        <ResponsiveRecordList
          table={
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortableHead label="Title" column="title" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                    <SortableHead label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <SortableHead label="Window" column="window" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                    <SortableHead
                      label="Questions"
                      column="questions"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="end"
                    />
                    <SortableHead
                      label="Responses"
                      column="responses"
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSort={onSort}
                      align="end"
                    />
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-muted-foreground">
                        {list.isError ? 'Could not load reflections.' : 'No reflections match these filters.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    rows.map((row) => (
                      <TableRow
                        key={row.id}
                        className="cursor-pointer"
                        onClick={() => navigate(`/admin/reflections/${row.id}`)}
                      >
                        <TableCell align="start" wrap className="font-medium">
                          {row.title}
                        </TableCell>
                        <TableCell>{statusBadge(row.status)}</TableCell>
                        <TableCell align="start" className="text-sm text-muted-foreground">
                          {formatDisplayDateTimeRange(row.startsAt, row.endsAt)}
                        </TableCell>
                        <TableCell align="end" className="tabular-nums">
                          {row._count.questions}
                        </TableCell>
                        <TableCell align="end" className="tabular-nums">
                          {row._count.submissions}
                        </TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>{rowActions(row)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          }
          cards={
            rows.length === 0 ? (
              <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                {list.isError ? 'Could not load reflections.' : 'No reflections match these filters.'}
              </p>
            ) : (
              rows.map((row) => (
                <RecordCard key={row.id} onClick={() => navigate(`/admin/reflections/${row.id}`)}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium leading-snug">{row.title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {formatDisplayDateTimeRange(row.startsAt, row.endsAt)}
                      </p>
                    </div>
                    {statusBadge(row.status)}
                  </div>
                  <div className="flex gap-4 text-sm">
                    <span>
                      <span className="text-muted-foreground">Questions</span>{' '}
                      <span className="font-medium tabular-nums">{row._count.questions}</span>
                    </span>
                    <span>
                      <span className="text-muted-foreground">Responses</span>{' '}
                      <span className="font-medium tabular-nums">{row._count.submissions}</span>
                    </span>
                  </div>
                  <div onClick={(e) => e.stopPropagation()}>{rowActions(row)}</div>
                </RecordCard>
              ))
            )
          }
        />
      )}

      <Sheet open={open} onOpenChange={(next) => { if (!saving) setOpen(next); }}>
        <SheetContent className="w-[min(100%,36rem)]">
          <form className="flex h-full flex-col" onSubmit={onSave}>
            <SheetHeader>
              <SheetTitle>New reflection</SheetTitle>
            </SheetHeader>
            <fieldset disabled={saving} className="contents">
            <SheetBody className="flex flex-col gap-4">
              <ProgramTargetFields />
              <div className="flex flex-col gap-2">
                <Label htmlFor="title">Title</Label>
                <Input
                  id="title"
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  required
                  disabled={saving}
                  aria-invalid={!!errors.title}
                />
                {errors.title ? <p className="text-sm text-destructive">{errors.title}</p> : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label>Scheduled date</Label>
                <DatePicker
                  value={parseLocalDate(form.scheduledDate)}
                  onChange={(d) => setForm((prev) => ({ ...prev, scheduledDate: d ? format(d, 'yyyy-MM-dd') : '' }))}
                  placeholder="Pick scheduled date"
                  disabled={saving}
                  aria-invalid={!!errors.scheduledDate}
                />
                {errors.scheduledDate ? <p className="text-sm text-destructive">{errors.scheduledDate}</p> : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label>Starts at</Label>
                  <TimePicker
                    value={parseTime(form.startTime)}
                    onChange={(d) => setForm((prev) => ({ ...prev, startTime: d ? format(d, 'HH:mm') : '' }))}
                    placeholder="Pick start time"
                    disabled={saving}
                    aria-invalid={!!errors.startTime}
                  />
                  {errors.startTime ? <p className="text-sm text-destructive">{errors.startTime}</p> : null}
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Ends at</Label>
                  <TimePicker
                    value={parseTime(form.endTime)}
                    onChange={(d) => setForm((prev) => ({ ...prev, endTime: d ? format(d, 'HH:mm') : '' }))}
                    placeholder="Pick end time"
                    disabled={saving}
                    aria-invalid={!!errors.endTime}
                  />
                  {errors.endTime ? <p className="text-sm text-destructive">{errors.endTime}</p> : null}
                </div>
              </div>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                <span>
                  <span className="font-medium">Evaluate answers</span>
                  <span className="mt-0.5 block text-muted-foreground">
                    When off, expected answers are optional and submissions are accepted without AI review.
                  </span>
                </span>
                <Switch
                  checked={form.evaluationEnabled}
                  onCheckedChange={(checked) =>
                    setForm((prev) => ({ ...prev, evaluationEnabled: checked }))
                  }
                  disabled={saving}
                />
              </label>
            </SheetBody>
            </fieldset>
            <SheetFooter>
              <Button type="submit" disabled={saving}>
                {saving ? <Spinner data-icon="inline-start" /> : null}
                {saving ? 'Creating…' : 'Create'}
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
        title={statusConfirm?.action === 'close' ? 'Close reflection?' : 'Publish reflection?'}
        description={
          statusConfirm?.action === 'close'
            ? `Students will no longer be able to submit “${statusConfirm.label}”.`
            : `Publish “${statusConfirm?.label}” so students can see it during the scheduled window.`
        }
        confirmLabel={statusConfirm?.action === 'close' ? 'Close' : 'Publish'}
        variant={statusConfirm?.action === 'close' ? 'warning' : 'default'}
        loading={statusSaving}
        onConfirm={() => void onStatusConfirm()}
      />
    </PageShell>
  );
}
