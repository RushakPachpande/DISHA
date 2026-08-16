import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { FilterX, Pencil, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { SortableHead } from '@/components/sortable-head';
import { TableSortSelect } from '@/components/table-sort-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useDebounce } from '@/hooks/use-debounce';
import { useTableSort } from '@/hooks/use-table-sort';
import { api, ApiError } from '@/lib/api';
import { sortRecords } from '@/lib/sort-records';

type Activity = {
  id: string;
  name: string;
  description: string | null;
  type: 'individual' | 'group';
  maxMarks: number;
  activityDate: string;
  status: 'draft' | 'active' | 'completed';
  countsForLeaderboard: boolean;
  visibleToStudents: boolean;
  scoreCount?: number;
};

type FormState = {
  name: string;
  description: string;
  type: 'individual' | 'group';
  maxMarks: number;
  activityDate: string;
  status: 'draft' | 'active' | 'completed';
  countsForLeaderboard: boolean;
  visibleToStudents: boolean;
};

type SortKey = 'name' | 'date' | 'type' | 'status' | 'scores' | 'maxMarks';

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
    activityDate: format(new Date(), 'yyyy-MM-dd'),
    status: 'draft',
    countsForLeaderboard: true,
    visibleToStudents: true,
  };
}

function toDateInput(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return format(d, 'yyyy-MM-dd');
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
    activityDate: toDateInput(a.activityDate),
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
  const [q, setQ] = useState('');
  const debouncedQ = useDebounce(q, 250);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>('date');

  const list = useQuery({
    queryKey: ['activities', debouncedQ, typeFilter, statusFilter],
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

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setSheetOpen(true);
  }

  function openEdit(a: Activity) {
    setEditing(a);
    setForm(toForm(a));
    setSheetOpen(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.activityDate || form.maxMarks < 1) {
      toast.error('Name, date, and max marks are required');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        type: form.type,
        maxMarks: form.maxMarks,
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
    <div className="flex flex-col gap-4">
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

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-50 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search activities…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-35">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="individual">Individual</SelectItem>
            <SelectItem value="group">Group</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-35">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="draft">Draft</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
          </SelectContent>
        </Select>
        {(typeFilter !== 'all' || statusFilter !== 'all' || q) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQ('');
              setTypeFilter('all');
              setStatusFilter('all');
            }}
          >
            <FilterX className="size-4" />
            Clear
          </Button>
        )}
        <TableSortSelect
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={onSort}
          onClear={() => setSort('')}
          options={SORT_OPTIONS}
        />
      </div>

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
                    <SortableHead label="Activity" column="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <SortableHead label="Type" column="type" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <SortableHead label="Max" column="maxMarks" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <SortableHead label="Date" column="date" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <SortableHead label="Scores" column="scores" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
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
                      <TableCell className="font-medium">{a.name}</TableCell>
                      <TableCell className="capitalize">{a.type}</TableCell>
                      <TableCell>{a.maxMarks}</TableCell>
                      <TableCell>{toDateInput(a.activityDate)}</TableCell>
                      <TableCell>{a.scoreCount ?? 0}</TableCell>
                      <TableCell>{statusBadge(a.status)}</TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Button size="sm" variant="ghost" onClick={() => openEdit(a)}>
                          <Pencil className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          }
          cards={rows.map((a) => (
            <RecordCard key={a.id}>
              <button
                type="button"
                className="w-full text-left"
                onClick={() => navigate(`/admin/activities/${a.id}`)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{a.name}</p>
                    <p className="text-sm text-muted-foreground capitalize">
                      {a.type} · {a.maxMarks} marks · {toDateInput(a.activityDate)}
                    </p>
                  </div>
                  {statusBadge(a.status)}
                </div>
              </button>
              <div className="mt-2 flex items-center justify-between text-sm">
                <span>{a.scoreCount ?? 0} scored</span>
                <Button size="sm" variant="outline" onClick={() => openEdit(a)}>
                  Edit
                </Button>
              </div>
            </RecordCard>
          ))}
        />
      )}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="sm:max-w-md">
          <form onSubmit={(e) => void onSubmit(e)} className="flex h-full flex-col">
            <SheetHeader>
              <SheetTitle>{editing ? 'Edit activity' : 'Create activity'}</SheetTitle>
            </SheetHeader>
            <SheetBody className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label>Activity name</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Description</Label>
                <Textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={3}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Type</Label>
                <Select
                  value={form.type}
                  onValueChange={(v) => setForm({ ...form, type: v as FormState['type'] })}
                  disabled={Boolean(editing && (editing.scoreCount ?? 0) > 0)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="individual">Individual</SelectItem>
                    <SelectItem value="group">Group</SelectItem>
                  </SelectContent>
                </Select>
                {editing && (editing.scoreCount ?? 0) > 0 ? (
                  <p className="text-xs text-muted-foreground">Type is locked while scores exist.</p>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-2">
                  <Label>Maximum marks</Label>
                  <Input
                    type="number"
                    min={1}
                    value={form.maxMarks}
                    onChange={(e) => setForm({ ...form, maxMarks: Number(e.target.value) || 0 })}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Activity date</Label>
                  <DatePicker
                    value={parseLocalDate(form.activityDate)}
                    onChange={(d) =>
                      setForm({ ...form, activityDate: d ? format(d, 'yyyy-MM-dd') : '' })
                    }
                  />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label>Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => setForm({ ...form, status: v as FormState['status'] })}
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
                />
              </div>
            </SheetBody>
            <SheetFooter>
              <Button type="button" variant="outline" onClick={() => setSheetOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Create'}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}
