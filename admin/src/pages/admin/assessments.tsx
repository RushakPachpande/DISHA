import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Hexagon, Plus, Power, PowerOff, Search } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker, TimePicker } from '@/components/ui/date-time-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useDebounce } from '@/hooks/use-debounce';
import { useAuth } from '@/hooks/use-auth';
import { useProgramScope } from '@/hooks/use-program-scope';
import { api, ApiError } from '@/lib/api';
import { combineIstIso, formatDisplayDateTimeRange, todayYmd } from '@/lib/format-datetime';

type Assessment = {
  id: string;
  name: string;
  type: string;
  status: 'draft' | 'published' | 'closed';
  scheduledDate: string;
  startsAt: string;
  endsAt: string;
  durationSeconds: number;
  requireAttendance: boolean;
  resultVisible: boolean;
  _count: { questions: number; attempts: number };
};

type FormState = {
  name: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  requireAttendance: boolean;
  resultVisible: boolean;
  allowPrevious: boolean;
};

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

function emptyForm(): FormState {
  return {
    name: '',
    scheduledDate: todayYmd(),
    startTime: '09:00',
    endTime: '12:00',
    durationMinutes: 20,
    requireAttendance: false,
    resultVisible: true,
    allowPrevious: false,
  };
}

function formPayload(form: FormState) {
  const startsAt = combineIstIso(form.scheduledDate, form.startTime);
  const endsAt = combineIstIso(form.scheduledDate, form.endTime);
  if (!startsAt || !endsAt)
    throw new Error('Enter a scheduled date plus starts at and ends at times');
  return {
    name: form.name.trim(),
    type: 'enneagram',
    scheduledDate: form.scheduledDate,
    startTime: form.startTime,
    endTime: form.endTime,
    startsAt,
    endsAt,
    durationSeconds: Math.round(form.durationMinutes * 60),
    requireAttendance: form.requireAttendance,
    resultVisible: form.resultVisible,
    allowPrevious: form.allowPrevious,
  };
}

function statusBadge(status: Assessment['status']) {
  if (status === 'published') return <Badge variant="success">Published</Badge>;
  if (status === 'closed') return <Badge variant="secondary">Closed</Badge>;
  return <Badge variant="outline">Draft</Badge>;
}

export function AssessmentsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { scope } = useProgramScope();
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const searchQ = useDebounce(q, 1000).trim();
  const list = useQuery({
    queryKey: ['assessments', scope?.collegeId, scope?.courseId],
    queryFn: () => api<{ assessments: Assessment[] }>('/api/assessments'),
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState<{
    id: string;
    action: 'publish' | 'close';
    label: string;
    republish?: boolean;
  } | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const filtered = useMemo(() => {
    const needle = searchQ.toLowerCase();
    return (list.data?.assessments ?? []).filter(
      (row) => !needle || row.name.toLowerCase().includes(needle),
    );
  }, [list.data?.assessments, searchQ]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (form.name.trim().length < 2) nextErrors.name = 'Enter a name with at least 2 characters.';
    if (!parseLocalDate(form.scheduledDate))
      nextErrors.scheduledDate = 'Select a valid scheduled date.';
    if (!parseTime(form.startTime)) nextErrors.startTime = 'Select a valid start time.';
    if (!parseTime(form.endTime)) nextErrors.endTime = 'Select a valid end time.';
    if (form.durationMinutes < 1)
      nextErrors.durationMinutes = 'Duration must be at least 1 minute.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await api('/api/assessments', {
        method: 'POST',
        body: JSON.stringify({ ...formPayload(form), status: 'draft' }),
      });
      toast.success('Assessment created');
      await qc.invalidateQueries({ queryKey: ['assessments'] });
      setOpen(false);
      setForm(emptyForm());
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
      await api(`/api/assessments/${statusConfirm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: statusConfirm.action === 'publish' ? 'published' : 'closed',
        }),
      });
      toast.success(
        statusConfirm.action === 'publish'
          ? statusConfirm.republish
            ? 'Assessment republished'
            : 'Assessment published'
          : 'Assessment closed',
      );
      await qc.invalidateQueries({ queryKey: ['assessments'] });
      setStatusConfirm(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    } finally {
      setStatusSaving(false);
    }
  }

  function rowActions(row: Assessment) {
    if (!isAdmin) return null;
    return (
      <div className="flex flex-wrap gap-2">
        {row.status === 'published' ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setStatusConfirm({ id: row.id, action: 'close', label: row.name })}
          >
            <PowerOff />
            Close
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setStatusConfirm({
                id: row.id,
                action: 'publish',
                label: row.name,
                republish: row.status === 'closed',
              })
            }
          >
            <Power />
            {row.status === 'closed' ? 'Republish' : 'Publish'}
          </Button>
        )}
      </div>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title="Assessments"
        description="Personality and evaluation instruments. No marks or leaderboard impact."
        actions={
          isAdmin ? (
            <Button
              className="w-full sm:w-auto"
              onClick={() => {
                setForm(emptyForm());
                setErrors({});
                setOpen(true);
              }}
            >
              <Plus />
              New assessment
            </Button>
          ) : null
        }
      />

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search assessments"
        />
      </div>

      {list.isPending ? (
        <Skeleton className="h-48" />
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead align="start">Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead align="start">Window</TableHead>
                <TableHead align="end">Questions</TableHead>
                <TableHead align="end">Attempts</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((row) => (
                <TableRow
                  key={row.id}
                  className="cursor-pointer"
                  onClick={() => navigate(`/admin/assessments/${row.id}`)}
                >
                  <TableCell align="start" wrap className="font-medium">
                    {row.name}
                  </TableCell>
                  <TableCell>{statusBadge(row.status)}</TableCell>
                  <TableCell align="start" className="text-sm text-muted-foreground">
                    {formatDisplayDateTimeRange(row.startsAt, row.endsAt)}
                  </TableCell>
                  <TableCell align="end" className="tabular-nums">
                    {row._count.questions}
                  </TableCell>
                  <TableCell align="end" className="tabular-nums">
                    {row._count.attempts}
                  </TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()}>{rowActions(row)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {filtered.length === 0 && !list.isPending ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Hexagon className="size-4" /> No assessments match.
        </p>
      ) : null}

      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!saving) setOpen(next);
        }}
      >
        <SheetContent className="w-[min(100%,36rem)]">
          <form className="flex h-full flex-col" onSubmit={onSave}>
            <SheetHeader>
              <SheetTitle>New assessment</SheetTitle>
            </SheetHeader>
            <fieldset disabled={saving} className="contents">
              <SheetBody className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="name">Name</Label>
                  <Input
                    id="name"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    required
                  />
                  {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Scheduled date</Label>
                  <DatePicker
                    value={parseLocalDate(form.scheduledDate)}
                    onChange={(d) =>
                      setForm((p) => ({ ...p, scheduledDate: d ? format(d, 'yyyy-MM-dd') : '' }))
                    }
                    placeholder="Pick scheduled date"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label>Starts at</Label>
                    <TimePicker
                      value={parseTime(form.startTime)}
                      onChange={(d) =>
                        setForm((p) => ({ ...p, startTime: d ? format(d, 'HH:mm') : '' }))
                      }
                      placeholder="Start"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label>Ends at</Label>
                    <TimePicker
                      value={parseTime(form.endTime)}
                      onChange={(d) =>
                        setForm((p) => ({ ...p, endTime: d ? format(d, 'HH:mm') : '' }))
                      }
                      placeholder="End"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="duration">Overall timer (minutes)</Label>
                  <Input
                    id="duration"
                    type="number"
                    min={1}
                    value={form.durationMinutes}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, durationMinutes: Number(e.target.value) }))
                    }
                  />
                </div>
                <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                  <span>
                    <span className="font-medium">Require attendance</span>
                    <span className="mt-0.5 block text-muted-foreground">
                      Students must check in today before starting.
                    </span>
                  </span>
                  <Switch
                    checked={form.requireAttendance}
                    onCheckedChange={(checked) =>
                      setForm((p) => ({ ...p, requireAttendance: checked }))
                    }
                  />
                </label>
                <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                  <span>
                    <span className="font-medium">Show report to student</span>
                    <span className="mt-0.5 block text-muted-foreground">
                      After submit, the student can see their analysis.
                    </span>
                  </span>
                  <Switch
                    checked={form.resultVisible}
                    onCheckedChange={(checked) =>
                      setForm((p) => ({ ...p, resultVisible: checked }))
                    }
                  />
                </label>
                <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                  <span>
                    <span className="font-medium">Allow previous</span>
                    <span className="mt-0.5 block text-muted-foreground">
                      Students can go back to earlier statements. Off by default.
                    </span>
                  </span>
                  <Switch
                    checked={form.allowPrevious}
                    onCheckedChange={(checked) =>
                      setForm((p) => ({ ...p, allowPrevious: checked }))
                    }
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
        title={
          statusConfirm?.action === 'close'
            ? 'Close assessment?'
            : statusConfirm?.republish
              ? 'Republish assessment?'
              : 'Publish assessment?'
        }
        description={
          statusConfirm?.action === 'close'
            ? `Students will no longer be able to start “${statusConfirm.label}”.`
            : statusConfirm?.republish
              ? `Republish “${statusConfirm.label}” so students can take it again during the scheduled window. Update the window in settings if needed.`
              : `Publish “${statusConfirm?.label}” so students can take it during the scheduled window.`
        }
        confirmLabel={
          statusConfirm?.action === 'close'
            ? 'Close'
            : statusConfirm?.republish
              ? 'Republish'
              : 'Publish'
        }
        variant={statusConfirm?.action === 'close' ? 'warning' : 'default'}
        loading={statusSaving}
        onConfirm={() => void onStatusConfirm()}
      />
    </PageShell>
  );
}
