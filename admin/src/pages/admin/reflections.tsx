import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Plus, Power, PowerOff } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker, TimePicker } from '@/components/ui/date-time-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { api, ApiError } from '@/lib/api';
import { formatDisplayDateTimeRange } from '@/lib/format-datetime';

type Reflection = {
  id: string;
  title: string;
  status: 'draft' | 'published' | 'closed';
  scheduledDate: string;
  startsAt: string;
  endsAt: string;
  _count: { questions: number; submissions: number };
};

type FormState = {
  title: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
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

function combine(dateYmd: string, hm: string) {
  const [y, mo, d] = dateYmd.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  if (![y, mo, d, h, mi].every((n) => Number.isFinite(n))) return null;
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}

function emptyForm(): FormState {
  return {
    title: '',
    scheduledDate: format(new Date(), 'yyyy-MM-dd'),
    startTime: '16:00',
    endTime: '18:00',
  };
}

function formPayload(form: FormState) {
  const startsAt = combine(form.scheduledDate, form.startTime);
  const endsAt = combine(form.scheduledDate, form.endTime);
  if (!startsAt || !endsAt || Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new Error('Enter a scheduled date plus starts at and ends at times');
  }
  return {
    title: form.title.trim(),
    scheduledDate: form.scheduledDate,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
  };
}

function statusBadge(status: Reflection['status']) {
  if (status === 'published') return <Badge variant="success">Published</Badge>;
  if (status === 'closed') return <Badge variant="secondary">Closed</Badge>;
  return <Badge variant="outline">Draft</Badge>;
}

export function ReflectionsPage() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['reflections'],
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

  async function onSave(e: FormEvent) {
    e.preventDefault();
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

  const rows = q.data?.reflections ?? [];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Reflections"
        description="Daily student feedback forms. No scores."
        actions={
          <Button
            onClick={() => {
              setForm(emptyForm());
              setOpen(true);
            }}
          >
            <Plus />
            New reflection
          </Button>
        }
      />
      {q.isPending ? (
        <Skeleton className="h-64" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Title</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Window</TableHead>
              <TableHead>Questions</TableHead>
              <TableHead>Responses</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  No reflections yet.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium">{row.title}</TableCell>
                  <TableCell>{statusBadge(row.status)}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {formatDisplayDateTimeRange(row.startsAt, row.endsAt)}
                  </TableCell>
                  <TableCell>{row._count.questions}</TableCell>
                  <TableCell>{row._count.submissions}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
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
                      <Button size="sm" variant="outline" asChild>
                        <Link to={`/admin/reflections/${row.id}`}>Manage</Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      )}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <form className="flex h-full flex-col" onSubmit={onSave}>
            <SheetHeader>
              <SheetTitle>New reflection</SheetTitle>
            </SheetHeader>
            <SheetBody className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="title">Title</Label>
                <Input
                  id="title"
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  required
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Scheduled date</Label>
                <DatePicker
                  value={parseLocalDate(form.scheduledDate)}
                  onChange={(d) => setForm((prev) => ({ ...prev, scheduledDate: d ? format(d, 'yyyy-MM-dd') : '' }))}
                  placeholder="Pick scheduled date"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label>Starts at</Label>
                  <TimePicker
                    value={parseTime(form.startTime)}
                    onChange={(d) => setForm((prev) => ({ ...prev, startTime: d ? format(d, 'HH:mm') : '' }))}
                    placeholder="Pick start time"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Ends at</Label>
                  <TimePicker
                    value={parseTime(form.endTime)}
                    onChange={(d) => setForm((prev) => ({ ...prev, endTime: d ? format(d, 'HH:mm') : '' }))}
                    placeholder="Pick end time"
                  />
                </div>
              </div>
            </SheetBody>
            <SheetFooter>
              <Button type="submit" disabled={saving || form.title.trim().length < 2}>
                {saving ? <Spinner data-icon="inline-start" /> : null}
                Create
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
    </div>
  );
}
