import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Download, Pencil, Plus, QrCode, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  needsProgramTarget,
  ProgramTargetFields,
  programTargetReady,
} from '@/components/program-target-fields';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { SortableHead } from '@/components/sortable-head';
import { TableSelectBar, TableSelectCheckbox, TableSelectPageLabel } from '@/components/table-select-bar';
import { TableSortSelect } from '@/components/table-sort-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker, TimePicker } from '@/components/ui/date-time-picker';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useTableSort } from '@/hooks/use-table-sort';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useProgramScope } from '@/lib/program-scope';
import {
  canExportSession,
  downloadSessionExport,
  EXPORT_DISABLED_HINT,
  sessionExportFilename,
} from '@/lib/session-export';
import { calendarYmd, formatDisplayDate, formatDisplayTimeRange, formatTimeHm, todayYmd } from '@/lib/format-datetime';
import { sortRecords } from '@/lib/sort-records';

type Session = {
  id: string;
  name: string;
  date: string;
  startsAt: string;
  endsAt: string;
  startTime?: string;
  endTime?: string;
  markMode?: 'qr' | 'check_in';
  active: boolean;
  presentCount: number;
  status: 'inactive' | 'active' | 'closed';
};

type FormState = {
  name: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  markMode: 'qr' | 'check_in';
};

type SortKey = 'name' | 'date' | 'window' | 'status' | 'present';

const ATT_SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'date', label: 'Date' },
  { value: 'window', label: 'Window' },
  { value: 'status', label: 'Status' },
  { value: 'present', label: 'Present' },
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

function SessionExportButton({ session }: { session: Session }) {
  const [exporting, setExporting] = useState(false);
  const enabled = canExportSession(session);

  async function download(format: 'xlsx' | 'csv') {
    setExporting(true);
    try {
      await downloadSessionExport(session.id, sessionExportFilename(session), format);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export attendance');
    } finally {
      setExporting(false);
    }
  }

  const trigger = (
    <Button
      size="icon"
      variant="ghost"
      disabled={!enabled || exporting}
      aria-label={`Export ${session.name}`}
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
        <Button variant="ghost" className="w-full justify-start" onClick={() => void download('xlsx')}>
          Excel
        </Button>
        <Button variant="ghost" className="w-full justify-start" onClick={() => void download('csv')}>
          CSV
        </Button>
      </PopoverContent>
    </Popover>
  );
}

const TIME_STEP_MINUTES = 5;
const DEFAULT_DURATION_MINUTES = 30;

function roundToNearestMinutes(date: Date, stepMinutes: number) {
  const ms = stepMinutes * 60 * 1000;
  return new Date(Math.round(date.getTime() / ms) * ms);
}

function clampToSameDay(date: Date, day: Date) {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const end = new Date(day);
  end.setHours(23, 55, 0, 0);
  if (date < start) return start;
  if (date > end) return end;
  return date;
}

function emptyForm(): FormState {
  const now = new Date();
  let start = clampToSameDay(roundToNearestMinutes(now, TIME_STEP_MINUTES), now);
  let end = clampToSameDay(new Date(start.getTime() + DEFAULT_DURATION_MINUTES * 60 * 1000), now);
  if (end <= start) {
    start = new Date(now);
    start.setHours(23, 25, 0, 0);
    end = new Date(now);
    end.setHours(23, 55, 0, 0);
  }
  return {
    name: '',
    scheduledDate: todayYmd(),
    startTime: formatTimeHm(start),
    endTime: formatTimeHm(end),
    markMode: 'qr',
  };
}

function toForm(session: Session): FormState {
  return {
    name: session.name,
    scheduledDate: calendarYmd(session.date) || session.date.slice(0, 10),
    startTime: session.startTime || formatTimeHm(session.startsAt),
    endTime: session.endTime || formatTimeHm(session.endsAt),
    markMode: session.markMode === 'check_in' ? 'check_in' : 'qr',
  };
}

function sessionPayload(form: FormState) {
  return {
    name: form.name.trim(),
    scheduledDate: form.scheduledDate,
    startTime: form.startTime,
    endTime: form.endTime,
    markMode: form.markMode,
  };
}

function statusVariant(status: Session['status']): 'success' | 'warning' | 'outline' {
  if (status === 'active') return 'success';
  if (status === 'inactive') return 'warning';
  return 'outline';
}

function statusLabel(status: Session['status']) {
  if (status === 'active') return 'Active';
  if (status === 'inactive') return 'Inactive';
  return 'Closed';
}

function modeLabel(mode?: Session['markMode']) {
  return mode === 'check_in' ? 'Check-in' : 'QR';
}

function formatSessionDate(value: string) {
  return formatDisplayDate(value) || value;
}

export function AttendancePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { scope } = useProgramScope();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>();
  const list = useQuery({
    queryKey: ['att-admin', scope?.collegeId, scope?.courseId],
    queryFn: () => api<{ sessions: Session[] }>('/api/attendance/admin'),
  });

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setErrors({});
    setOpen(true);
  }

  function openEdit(session: Session) {
    setEditingId(session.id);
    setForm(toForm(session));
    setErrors({});
    setOpen(true);
  }

  function closeForm() {
    setOpen(false);
    setEditingId(null);
  }

  async function persistSession() {
    const payload = sessionPayload(form);
    if (editingId) {
      await api(`/api/attendance/admin/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) });
      await qc.invalidateQueries({ queryKey: ['att-status', editingId] });
      toast.success('Attendance session updated');
      return;
    }
    await api('/api/attendance/admin', { method: 'POST', body: JSON.stringify(payload) });
    toast.success('Attendance session created');
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!editingId && needsProgramTarget(user) && !programTargetReady(scope)) {
      toast.error('Select a college and course before creating a session.');
      return;
    }
    const nextErrors: Record<string, string> = {};
    if (form.name.trim().length < 2) nextErrors.name = 'Enter a session name with at least 2 characters.';
    if (!parseLocalDate(form.scheduledDate)) nextErrors.scheduledDate = 'Select a valid session date.';
    if (!parseTime(form.startTime)) nextErrors.startTime = 'Select a valid start time.';
    if (!parseTime(form.endTime)) nextErrors.endTime = 'Select a valid end time.';
    if (parseTime(form.startTime) && parseTime(form.endTime) && form.endTime <= form.startTime) {
      nextErrors.endTime = 'End time must be after start time.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await persistSession();
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      closeForm();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : editingId ? 'Update failed' : 'Create failed');
    } finally {
      setSaving(false);
    }
  }

  async function onDeleteConfirm(password: string) {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/attendance/admin/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      toast.success('Attendance session deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  async function onBulkDeleteConfirm(password: string) {
    const ids = [...selection.selectedIds];
    setDeleting(true);
    try {
      await Promise.all(
        ids.map((id) =>
          api(`/api/attendance/admin/${id}`, { method: 'DELETE', body: JSON.stringify({ password }) }),
        ),
      );
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      toast.success(`Deleted ${ids.length} session${ids.length === 1 ? '' : 's'}`);
      selection.clear();
      setBulkDeleteOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  const sessions = list.data?.sessions ?? [];
  const rows = useMemo(
    () =>
      sortBy
        ? sortRecords(sessions, sortBy, sortDir, {
            name: (s) => s.name,
            date: (s) => s.date,
            window: (s) => s.startsAt,
            status: (s) => s.status,
            present: (s) => s.presentCount,
          })
        : sessions,
    [sessions, sortBy, sortDir],
  );
  const pageIds = useMemo(() => rows.map((s) => s.id), [rows]);
  const selection = useTableSelection({
    pageIds,
    filterKey: 'attendance',
  });

  return (
    <PageShell>
      <PageHeader
        title="Attendance"
        description="Create sessions, activate QR codes, and monitor present counts."
        actions={
          <div className="flex flex-wrap gap-2">
            <TableSortSelect
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
              onSetSort={setSort}
              onClear={() => setSort('')}
              options={ATT_SORT_OPTIONS}
              className="w-40 md:hidden"
            />
            <Button onClick={openCreate}>
              <Plus />
              Create session
            </Button>
          </div>
        }
      />

      {!list.isPending && sessions.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <QrCode />
            </EmptyMedia>
            <EmptyTitle>No sessions yet</EmptyTitle>
            <EmptyDescription>Create a session with a date and time window, then activate a live QR.</EmptyDescription>
          </EmptyHeader>
          <Button onClick={openCreate}>
            <Plus />
            Create session
          </Button>
        </Empty>
      ) : (
        <>
        <TableSelectBar selection={selection}>
          <Button size="sm" variant="destructive" onClick={() => setBulkDeleteOpen(true)}>
            <Trash2 className="size-4" />
            Delete
          </Button>
        </TableSelectBar>
        <ResponsiveRecordList
          table={
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <TableSelectCheckbox selection={selection} entityLabel="sessions" />
                    </TableHead>
                    <SortableHead label="Name" column="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                    <SortableHead label="Date" column="date" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                    <SortableHead label="Window" column="window" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                    <SortableHead label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <SortableHead label="Present" column="present" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="end" />
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((s) => (
                    <TableRow
                      key={s.id}
                      className="cursor-pointer"
                      onClick={() => navigate(`/admin/attendance/${s.id}`)}
                    >
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selection.selectedIds.has(s.id)}
                          onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                          aria-label={`Select ${s.name}`}
                        />
                      </TableCell>
                      <TableCell align="start" wrap className="font-medium">
                        {s.name}
                      </TableCell>
                      <TableCell align="start">{formatSessionDate(s.date)}</TableCell>
                      <TableCell align="start">
                        {formatDisplayTimeRange(s.startsAt, s.endsAt)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(s.status)}>{statusLabel(s.status)}</Badge>
                        <Badge variant="outline">{modeLabel(s.markMode)}</Badge>
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {s.presentCount}
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex gap-1">
                          <Button size="icon" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => openEdit(s)}>
                            <Pencil />
                          </Button>
                          <SessionExportButton session={s} />
                          <Button size="sm" asChild>
                            <Link to={`/admin/attendance/${s.id}`}>Open session</Link>
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete ${s.name}`}
                            onClick={() => setDeleteTarget(s)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          }
          cards={
            <>
              <TableSelectPageLabel selection={selection} entityLabel="sessions" />
              {rows.map((s) => (
            <RecordCard key={s.id} onClick={() => navigate(`/admin/attendance/${s.id}`)}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selection.selectedIds.has(s.id)}
                      onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                      aria-label={`Select ${s.name}`}
                    />
                  </span>
                  <p className="font-medium">{s.name}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1">
                  <Badge variant={statusVariant(s.status)}>{statusLabel(s.status)}</Badge>
                  <Badge variant="outline">{modeLabel(s.markMode)}</Badge>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {formatSessionDate(s.date)} ·{' '}
                {formatDisplayTimeRange(s.startsAt, s.endsAt)}
              </p>
              <p className="text-xs text-muted-foreground">{s.presentCount} present</p>
              <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                <Button size="sm" asChild>
                  <Link to={`/admin/attendance/${s.id}`}>Open session</Link>
                </Button>
                <SessionExportButton session={s} />
                <Button size="icon" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => openEdit(s)}>
                  <Pencil />
                </Button>
                <Button size="icon" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => setDeleteTarget(s)}>
                  <Trash2 />
                </Button>
              </div>
            </RecordCard>
              ))}
            </>
          }
        />
        </>
      )}

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (saving) return;
          setOpen(next);
          if (!next) setEditingId(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <form onSubmit={(e) => void onSave(e)}>
            <DialogHeader>
              <DialogTitle>{editingId ? 'Edit attendance session' : 'Create attendance session'}</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-4 py-4">
              {!editingId ? <ProgramTargetFields /> : null}
              <div className="flex flex-col gap-2">
                <Label htmlFor="att-name">Name</Label>
                <Input
                  id="att-name"
                  minLength={2}
                  placeholder="Day 1 — Orientation"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  disabled={saving}
                  aria-invalid={!!errors.name}
                />
                {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label>Date</Label>
                <DatePicker
                  value={parseLocalDate(form.scheduledDate)}
                  onChange={(d) => setForm({ ...form, scheduledDate: d ? format(d, 'yyyy-MM-dd') : '' })}
                  placeholder="Pick session date"
                  disabled={saving}
                  aria-invalid={!!errors.scheduledDate}
                />
                {errors.scheduledDate ? <p className="text-sm text-destructive">{errors.scheduledDate}</p> : null}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label>Starts at</Label>
                  <TimePicker
                    value={parseTime(form.startTime)}
                    onChange={(d) => setForm({ ...form, startTime: d ? format(d, 'HH:mm') : '' })}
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
                    onChange={(d) => setForm({ ...form, endTime: d ? format(d, 'HH:mm') : '' })}
                    placeholder="Pick end time"
                    disabled={saving}
                    aria-invalid={!!errors.endTime}
                  />
                  {errors.endTime ? <p className="text-sm text-destructive">{errors.endTime}</p> : null}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label>Student mark method</Label>
                <RadioGroup
                  value={form.markMode}
                  onValueChange={(v) => setForm({ ...form, markMode: v as 'qr' | 'check_in' })}
                  className="gap-2"
                  disabled={saving}
                >
                  <label className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value="qr" id="att-mode-qr" />
                    QR code (projector / scan)
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value="check_in" id="att-mode-checkin" />
                    Location check-in (geo-fence only)
                  </label>
                </RadioGroup>
                <p className="text-xs text-muted-foreground">
                  You can change this later, even after some students have marked. Admin present/absent override always
                  works.
                </p>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeForm} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Spinner data-icon="inline-start" /> : null}
                {saving ? (editingId ? 'Saving…' : 'Creating…') : editingId ? 'Save changes' : 'Create session'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <DeleteUserDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        kind="attendance"
        name={deleteTarget?.name ?? ''}
        loading={deleting}
        onConfirm={(password) => void onDeleteConfirm(password)}
      />

      <DeleteUserDialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleting) setBulkDeleteOpen(false);
        }}
        kind="attendance"
        name={`${selection.selectedCount} selected session${selection.selectedCount === 1 ? '' : 's'}`}
        loading={deleting}
        onConfirm={(password) => void onBulkDeleteConfirm(password)}
      />
    </PageShell>
  );
}
