import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { FilterX, Pencil, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  needsProgramTarget,
  ProgramTargetFields,
  programTargetReady,
} from '@/components/program-target-fields';
import { FormatExportMenu } from '@/components/format-export-menu';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { SortableHead } from '@/components/sortable-head';
import { TableSortSelect } from '@/components/table-sort-select';
import {
  TableSelectBar,
  TableSelectCheckbox,
  TableSelectPageLabel,
} from '@/components/table-select-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-time-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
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
import { Switch } from '@/components/ui/switch';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useDebounce } from '@/hooks/use-debounce';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useTableSort } from '@/hooks/use-table-sort';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useProgramScope } from '@/lib/program-scope';
import { calendarYmd, formatDisplayDate, todayYmd } from '@/lib/format-datetime';
import { downloadApiBlob, exportFilenameSlug } from '@/lib/reports-export';
import { sortRecords } from '@/lib/sort-records';

type Activity = {
  id: string;
  name: string;
  description: string | null;
  type: 'individual' | 'group' | 'both';
  maxMarks: number;
  maxIndividualMarks?: number | null;
  maxGroupMarks?: number | null;
  activityDate: string;
  status: 'draft' | 'active' | 'completed';
  countsForLeaderboard: boolean;
  visibleToStudents: boolean;
  scoreCount?: number;
};

type FormState = {
  name: string;
  description: string;
  type: 'individual' | 'group' | 'both';
  maxMarks: number;
  maxGroupMarks: number;
  activityDate: string;
  status: 'draft' | 'active' | 'completed';
  countsForLeaderboard: boolean;
  visibleToStudents: boolean;
};

type SortKey = 'name' | 'date' | 'type' | 'status' | 'scores' | 'maxMarks';
type FormErrors = Partial<Record<'name' | 'maxMarks' | 'maxGroupMarks' | 'activityDate', string>>;

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'date', label: 'Date' },
  { value: 'name', label: 'Name' },
  { value: 'type', label: 'Type' },
  { value: 'status', label: 'Status' },
  { value: 'scores', label: 'Scores' },
  { value: 'maxMarks', label: 'Max marks' },
];

function emptyForm(): FormState {
  return {
    name: '',
    description: '',
    type: 'individual',
    maxMarks: 50,
    maxGroupMarks: 50,
    activityDate: todayYmd(),
    status: 'draft',
    countsForLeaderboard: true,
    visibleToStudents: true,
  };
}

function parseLocalDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function toForm(a: Activity): FormState {
  return {
    name: a.name,
    description: a.description ?? '',
    type: a.type,
    maxMarks: a.maxMarks,
    maxGroupMarks: a.maxGroupMarks ?? a.maxMarks,
    activityDate: calendarYmd(a.activityDate),
    status: a.status,
    countsForLeaderboard: a.countsForLeaderboard,
    visibleToStudents: a.visibleToStudents,
  };
}

function statusBadge(status: Activity['status']) {
  if (status === 'active') return <Badge>Active</Badge>;
  if (status === 'completed') return <Badge variant="secondary">Completed</Badge>;
  return <Badge variant="outline">Draft</Badge>;
}

export function ActivitiesPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { scope } = useProgramScope();
  const [q, setQ] = useState('');
  const debouncedQ = useDebounce(q, 250);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>('date');

  const list = useQuery({
    queryKey: ['activities', scope?.collegeId, scope?.courseId, debouncedQ, typeFilter, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedQ) params.set('q', debouncedQ);
      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      const qs = params.toString();
      return api<{ activities: Activity[] }>(`/api/activities${qs ? `?${qs}` : ''}`);
    },
  });

  const rows = useMemo(
    () =>
      sortRecords(list.data?.activities ?? [], sortBy || 'date', sortDir, {
        name: (a) => a.name,
        date: (a) => a.activityDate,
        type: (a) => a.type,
        status: (a) => a.status,
        scores: (a) => a.scoreCount ?? 0,
        maxMarks: (a) => a.maxMarks,
      }),
    [list.data?.activities, sortBy, sortDir],
  );
  const selection = useTableSelection({
    pageIds: rows.map((row) => row.id),
    allIds: rows.map((row) => row.id),
    filterKey: `${debouncedQ}|${typeFilter}|${statusFilter}`,
  });

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setErrors({});
    setSheetOpen(true);
  }

  function openEdit(a: Activity) {
    setEditing(a);
    setForm(toForm(a));
    setErrors({});
    setSheetOpen(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editing && needsProgramTarget(user) && !programTargetReady(scope)) {
      toast.error('Select a college and course before creating an activity.');
      return;
    }
    const nextErrors: FormErrors = {};
    if (!form.name.trim()) nextErrors.name = 'Activity name is required.';
    if (!form.activityDate) nextErrors.activityDate = 'Activity date is required.';
    if (!Number.isInteger(form.maxMarks) || form.maxMarks < 1) {
      nextErrors.maxMarks = 'Maximum marks must be a positive whole number.';
    }
    if (form.type === 'both' && (!Number.isInteger(form.maxGroupMarks) || form.maxGroupMarks < 1)) {
      nextErrors.maxGroupMarks = 'Maximum group marks must be a positive whole number.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        type: form.type,
        maxMarks: form.maxMarks,
        maxIndividualMarks: form.type === 'group' ? null : form.maxMarks,
        maxGroupMarks: form.type === 'individual' ? null : form.type === 'both' ? form.maxGroupMarks : form.maxMarks,
        activityDate: form.activityDate,
        status: form.status,
        countsForLeaderboard: form.countsForLeaderboard,
        visibleToStudents: form.visibleToStudents,
      };
      if (editing) {
        await api(`/api/activities/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast.success('Activity updated');
      } else {
        const res = await api<{ activity: Activity }>('/api/activities', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success('Activity created');
        setSheetOpen(false);
        await qc.invalidateQueries({ queryKey: ['activities'] });
        navigate(`/admin/activities/${res.activity.id}`);
        return;
      }
      setSheetOpen(false);
      await qc.invalidateQueries({ queryKey: ['activities'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Activities"
        description="Record marks for externally conducted individual and group activities."
        actions={
          <Button onClick={openCreate}>
            <Plus className="size-4" />
            Create Activity
          </Button>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="w-full pl-9"
            placeholder="Search activities…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-full shrink-0 sm:w-40">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="individual">Individual</SelectItem>
            <SelectItem value="group">Group</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full shrink-0 sm:w-40">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="draft">Draft</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0"
          disabled={typeFilter === 'all' && statusFilter === 'all' && !q}
          aria-label="Clear filters"
          title="Clear filters"
          onClick={() => {
            setQ('');
            setTypeFilter('all');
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
        />
      </div>

      <TableSelectBar selection={selection} />

      {list.isPending ? (
        <p className="text-sm text-muted-foreground">Loading activities…</p>
      ) : !rows.length ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No activities yet. Create an activity to start recording marks.
        </p>
      ) : (
        <ResponsiveRecordList
          table={
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <TableSelectCheckbox selection={selection} entityLabel="activities" />
                    </TableHead>
                    <SortableHead label="Activity" column="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                    <SortableHead label="Type" column="type" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                    <SortableHead label="Max" column="maxMarks" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="end" />
                    <SortableHead label="Date" column="date" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                    <SortableHead label="Scores" column="scores" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="end" />
                    <SortableHead label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <TableHead className="w-25">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((a) => (
                    <TableRow
                      key={a.id}
                      className="cursor-pointer"
                      onClick={() => navigate(`/admin/activities/${a.id}`)}
                    >
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selection.selectedIds.has(a.id)}
                          onCheckedChange={(checked) => selection.toggleOne(a.id, checked === true)}
                          aria-label={`Select ${a.name}`}
                        />
                      </TableCell>
                      <TableCell align="start" wrap className="font-medium">
                        {a.name}
                      </TableCell>
                      <TableCell align="start" wrap className="capitalize">
                        {a.type}
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {a.maxMarks}
                      </TableCell>
                      <TableCell align="start">{formatDisplayDate(a.activityDate)}</TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {a.scoreCount ?? 0}
                      </TableCell>
                      <TableCell>{statusBadge(a.status)}</TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center">
                          <FormatExportMenu
                            ariaLabel={`Export ${a.name}`}
                            onExport={(format) =>
                              downloadApiBlob(
                                `/api/activities/${a.id}/export?format=${format}`,
                                `${exportFilenameSlug(a.name, 'activity')}-scores.${format}`,
                              )
                            }
                          />
                          <Button size="sm" variant="ghost" onClick={() => openEdit(a)}>
                            <Pencil className="size-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          }
          cards={[
            <TableSelectPageLabel key="select-page" selection={selection} entityLabel="activities" />,
            ...rows.map((a) => (
            <RecordCard key={a.id}>
              <label className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
                <Checkbox
                  checked={selection.selectedIds.has(a.id)}
                  onCheckedChange={(checked) => selection.toggleOne(a.id, checked === true)}
                  aria-label={`Select ${a.name}`}
                />
                Select
              </label>
              <button
                type="button"
                className="w-full text-left"
                onClick={() => navigate(`/admin/activities/${a.id}`)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{a.name}</p>
                    <p className="text-sm text-muted-foreground capitalize">
                      {a.type} · {a.maxMarks} marks · {formatDisplayDate(a.activityDate)}
                    </p>
                  </div>
                  {statusBadge(a.status)}
                </div>
              </button>
              <div className="mt-2 flex items-center justify-between text-sm">
                <span>{a.scoreCount ?? 0} scored</span>
                <div className="flex items-center gap-1">
                  <FormatExportMenu
                    ariaLabel={`Export ${a.name}`}
                    onExport={(format) =>
                      downloadApiBlob(
                        `/api/activities/${a.id}/export?format=${format}`,
                        `${exportFilenameSlug(a.name, 'activity')}-scores.${format}`,
                      )
                    }
                  />
                  <Button size="sm" variant="outline" onClick={() => openEdit(a)}>
                    Edit
                  </Button>
                </div>
              </div>
            </RecordCard>
          ))]}
        />
      )}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="sm:max-w-md">
          <form onSubmit={(e) => void onSubmit(e)} className="flex h-full flex-col">
            <SheetHeader>
              <SheetTitle>{editing ? 'Edit activity' : 'Create activity'}</SheetTitle>
            </SheetHeader>
            <SheetBody className="flex flex-col gap-4">
              {!editing ? <ProgramTargetFields /> : null}
              <div className="flex flex-col gap-2">
                <Label>Activity name</Label>
                <Input
                  value={form.name}
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    if (errors.name) setErrors({ ...errors, name: undefined });
                  }}
                  aria-invalid={Boolean(errors.name)}
                  disabled={saving}
                  required
                />
                {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label>Description</Label>
                <Textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={3}
                  disabled={saving}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Type</Label>
                <Select
                  value={form.type}
                  onValueChange={(v) => setForm({ ...form, type: v as FormState['type'] })}
                  disabled={saving || Boolean(editing && (editing.scoreCount ?? 0) > 0)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="individual">Individual</SelectItem>
                    <SelectItem value="group">Group</SelectItem>
                    <SelectItem value="both">Individual + Group</SelectItem>
                  </SelectContent>
                </Select>
                {editing && (editing.scoreCount ?? 0) > 0 ? (
                  <p className="text-xs text-muted-foreground">Type is locked while scores exist.</p>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-2">
                  <Label>{form.type === 'both' ? 'Maximum individual marks' : 'Maximum marks'}</Label>
                  <Input
                    type="number"
                    min={1}
                    value={form.maxMarks}
                    onChange={(e) => setForm({ ...form, maxMarks: Number(e.target.value) || 0 })}
                    aria-invalid={Boolean(errors.maxMarks)}
                    disabled={saving}
                  />
                  {errors.maxMarks ? <p className="text-sm text-destructive">{errors.maxMarks}</p> : null}
                </div>
                {form.type === 'both' ? (
                  <div className="flex flex-col gap-2">
                    <Label>Maximum group marks</Label>
                    <Input
                      type="number"
                      min={1}
                      value={form.maxGroupMarks}
                      onChange={(e) => setForm({ ...form, maxGroupMarks: Number(e.target.value) || 0 })}
                      aria-invalid={Boolean(errors.maxGroupMarks)}
                      disabled={saving}
                    />
                    {errors.maxGroupMarks ? <p className="text-sm text-destructive">{errors.maxGroupMarks}</p> : null}
                  </div>
                ) : null}
                <div className="flex flex-col gap-2">
                  <Label>Activity date</Label>
                  <DatePicker
                    value={parseLocalDate(form.activityDate)}
                    onChange={(d) =>
                      setForm({ ...form, activityDate: d ? format(d, 'yyyy-MM-dd') : '' })
                    }
                    disabled={saving}
                  />
                  {errors.activityDate ? <p className="text-sm text-destructive">{errors.activityDate}</p> : null}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label>Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => setForm({ ...form, status: v as FormState['status'] })}
                  disabled={saving}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="draft">Draft</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                <div>
                  <p className="text-sm font-medium">Include in leaderboard</p>
                  <p className="text-xs text-muted-foreground">Counts toward overall totals</p>
                </div>
                <Switch
                  checked={form.countsForLeaderboard}
                  onCheckedChange={(v) => setForm({ ...form, countsForLeaderboard: v })}
                  disabled={saving}
                />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                <div>
                  <p className="text-sm font-medium">Visible to students</p>
                  <p className="text-xs text-muted-foreground">Show individual activity scores</p>
                </div>
                <Switch
                  checked={form.visibleToStudents}
                  onCheckedChange={(v) => setForm({ ...form, visibleToStudents: v })}
                  disabled={saving}
                />
              </div>
            </SheetBody>
            <SheetFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setSheetOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Spinner /> : null}
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Create'}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
    </PageShell>
  );
}
