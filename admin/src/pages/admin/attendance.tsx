import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Plus, QrCode, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';

type Session = {
  id: string;
  name: string;
  date: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  presentCount: number;
  status: 'inactive' | 'active' | 'closed';
};

type FormState = {
  name: string;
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

function emptyForm(): FormState {
  return {
    name: '',
    scheduledDate: format(new Date(), 'yyyy-MM-dd'),
    startTime: '09:00',
    endTime: '10:00',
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

function formatSessionDate(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : format(d, 'dd MMM yyyy');
}

export function AttendancePage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const list = useQuery({
    queryKey: ['att-admin'],
    queryFn: () => api<{ sessions: Session[] }>('/api/attendance/admin'),
  });

  function openCreate() {
    setForm(emptyForm());
    setOpen(true);
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (form.name.trim().length < 2) {
      toast.error('Enter a session name (at least 2 characters).');
      return;
    }
    setSaving(true);
    try {
      await api('/api/attendance/admin', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          scheduledDate: form.scheduledDate,
          startTime: form.startTime,
          endTime: form.endTime,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      toast.success('Attendance session created');
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setSaving(false);
    }
  }

  async function onDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/attendance/admin/${deleteTarget.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      toast.success('Attendance session deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  const sessions = list.data?.sessions ?? [];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Attendance"
        description="Create sessions, activate QR codes, and monitor present counts."
        actions={
          <Button onClick={openCreate}>
            <Plus />
            Create session
          </Button>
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
        <ResponsiveRecordList
          table={
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Window</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Present</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sessions.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium">{s.name}</TableCell>
                      <TableCell>{formatSessionDate(s.date)}</TableCell>
                      <TableCell>
                        {new Date(s.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} –{' '}
                        {new Date(s.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(s.status)}>{statusLabel(s.status)}</Badge>
                      </TableCell>
                      <TableCell>{s.presentCount}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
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
          cards={sessions.map((s) => (
            <RecordCard key={s.id}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{s.name}</p>
                <Badge variant={statusVariant(s.status)}>{statusLabel(s.status)}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {formatSessionDate(s.date)} ·{' '}
                {new Date(s.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} –{' '}
                {new Date(s.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
              <p className="text-xs text-muted-foreground">{s.presentCount} present</p>
              <div className="flex gap-2">
                <Button size="sm" asChild>
                  <Link to={`/admin/attendance/${s.id}`}>Open session</Link>
                </Button>
                <Button size="icon" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => setDeleteTarget(s)}>
                  <Trash2 />
                </Button>
              </div>
            </RecordCard>
          ))}
        />
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={(e) => void onCreate(e)}>
            <DialogHeader>
              <DialogTitle>Create attendance session</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-4 py-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="att-name">Name</Label>
                <Input
                  id="att-name"
                  minLength={2}
                  placeholder="Day 1 — Orientation"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Date</Label>
                <DatePicker
                  value={parseLocalDate(form.scheduledDate)}
                  onChange={(d) => setForm({ ...form, scheduledDate: d ? format(d, 'yyyy-MM-dd') : '' })}
                  placeholder="Pick session date"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label>Starts at</Label>
                  <TimePicker
                    value={parseTime(form.startTime)}
                    onChange={(d) => setForm({ ...form, startTime: d ? format(d, 'HH:mm') : '' })}
                    placeholder="Pick start time"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Ends at</Label>
                  <TimePicker
                    value={parseTime(form.endTime)}
                    onChange={(d) => setForm({ ...form, endTime: d ? format(d, 'HH:mm') : '' })}
                    placeholder="Pick end time"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Spinner data-icon="inline-start" /> : null}
                {saving ? 'Creating…' : 'Create session'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete attendance session?"
        description={
          deleteTarget ? (
            <>
              Permanently delete <span className="font-medium">{deleteTarget.name}</span>? This removes the session
              and all {deleteTarget.presentCount} attendance record{deleteTarget.presentCount === 1 ? '' : 's'}. This
              cannot be undone.
            </>
          ) : null
        }
        confirmLabel="Delete session"
        variant="destructive"
        loading={deleting}
        onConfirm={() => void onDeleteConfirm()}
      />
    </div>
  );
}
