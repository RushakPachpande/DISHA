import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  ArrowLeft,
  Download,
  Loader2,
  Pencil,
  Search,
  Trash2,
  Upload,
  FilterX,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-time-picker';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useDebounce } from '@/hooks/use-debounce';
import { api, ApiError } from '@/lib/api';
import { calendarYmd, formatDisplayDate } from '@/lib/format-datetime';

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

type ScoreRow = {
  entityId: string;
  identifier: string;
  displayName: string;
  groupCode?: string | null;
  groupName?: string | null;
  memberCount?: number;
  marks: number | null;
  remarks: string | null;
  scored: boolean;
};

type ImportValid = {
  entityId: string;
  identifier: string;
  displayName: string;
  marks: number;
  remarks: string | null;
};

type ImportPreview = {
  activity: { id: string; name: string; type: string; maxMarks: number };
  validCount: number;
  errorCount: number;
  valid: ImportValid[];
  errors: { row: number; identifier: string; message: string }[];
};

function parseLocalDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function pickFile(accept: string) {
  return new Promise<File | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

async function downloadBlob(path: string, filename: string) {
  const blob = await api<Blob>(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ActivityDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const debouncedQ = useDebounce(q, 250);
  const [scoredFilter, setScoredFilter] = useState<'all' | 'scored' | 'unscored'>('all');
  const [editOpen, setEditOpen] = useState(false);
  const [scoreTarget, setScoreTarget] = useState<ScoreRow | null>(null);
  const [marks, setMarks] = useState('');
  const [remarks, setRemarks] = useState('');
  const [savingScore, setSavingScore] = useState(false);
  const [scoreError, setScoreError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScoreRow | null>(null);
  const [deleteActivityOpen, setDeleteActivityOpen] = useState(false);
  const [deletingActivity, setDeletingActivity] = useState(false);
  const [scoreKind, setScoreKind] = useState<'individual' | 'group'>('individual');
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importing, setImporting] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    description: '',
    maxMarks: 50,
    activityDate: '',
    status: 'draft' as Activity['status'],
    countsForLeaderboard: true,
    visibleToStudents: true,
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [editErrors, setEditErrors] = useState<{
    name?: string;
    maxMarks?: string;
    activityDate?: string;
  }>({});

  const detail = useQuery({
    queryKey: ['activity', id],
    enabled: Boolean(id),
    queryFn: () =>
      api<{ activity: Activity; eligibleCount: number; scoredCount: number }>(
        `/api/activities/${id}`,
      ),
  });

  const scores = useQuery({
    queryKey: ['activity-scores', id, debouncedQ, scoredFilter],
    enabled: Boolean(id),
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedQ) params.set('q', debouncedQ);
      if (scoredFilter !== 'all') params.set('scored', scoredFilter);
      const qs = params.toString();
      return api<{
        type: string;
        maxMarks: number;
        maxIndividualMarks?: number;
        maxGroupMarks?: number;
        rows: ScoreRow[];
        groupRows?: ScoreRow[];
      }>(
        `/api/activities/${id}/scores${qs ? `?${qs}` : ''}`,
      );
    },
  });

  const activity = detail.data?.activity;
  const rows = scores.data?.rows ?? [];
  const groupRows = scores.data?.groupRows ?? [];
  const scoredCount = detail.data?.scoredCount ?? 0;
  const eligibleCount = detail.data?.eligibleCount ?? 0;
  const individualMax = scores.data?.maxIndividualMarks ?? activity?.maxMarks ?? 0;
  const groupMax = scores.data?.maxGroupMarks ?? activity?.maxMarks ?? 0;

  const coverage = useMemo(
    () =>
      `${scoredCount} / ${eligibleCount} ${
        activity?.type === 'both' ? 'records' : activity?.type === 'group' ? 'Groups' : 'Students'
      } scored`,
    [scoredCount, eligibleCount, activity?.type],
  );

  function openEdit() {
    if (!activity) return;
    setEditForm({
      name: activity.name,
      description: activity.description ?? '',
      maxMarks: activity.maxMarks,
      activityDate: calendarYmd(activity.activityDate),
      status: activity.status,
      countsForLeaderboard: activity.countsForLeaderboard,
      visibleToStudents: activity.visibleToStudents,
    });
    setEditErrors({});
    setEditOpen(true);
  }

  async function saveEdit() {
    if (!id) return;
    const nextErrors: typeof editErrors = {};
    if (!editForm.name.trim()) nextErrors.name = 'Activity name is required.';
    if (!Number.isInteger(editForm.maxMarks) || editForm.maxMarks < 1) {
      nextErrors.maxMarks = 'Maximum marks must be a positive whole number.';
    }
    if (!editForm.activityDate) nextErrors.activityDate = 'Activity date is required.';
    setEditErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSavingEdit(true);
    try {
      await api(`/api/activities/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editForm.name.trim(),
          description: editForm.description.trim() || null,
          maxMarks: editForm.maxMarks,
          activityDate: editForm.activityDate,
          status: editForm.status,
          countsForLeaderboard: editForm.countsForLeaderboard,
          visibleToStudents: editForm.visibleToStudents,
        }),
      });
      toast.success('Activity updated');
      setEditOpen(false);
      await qc.invalidateQueries({ queryKey: ['activity', id] });
      await qc.invalidateQueries({ queryKey: ['activities'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSavingEdit(false);
    }
  }

  function openScore(row: ScoreRow, kind: 'individual' | 'group' = 'individual') {
    setScoreKind(kind);
    setScoreTarget(row);
    setMarks(row.marks != null ? String(row.marks) : '');
    setRemarks(row.remarks ?? '');
    setScoreError(null);
  }

  async function saveScore() {
    if (!id || !scoreTarget || !activity) return;
    const max = scoreKind === 'group' ? groupMax : individualMax;
    const value = Number(marks);
    if (!Number.isInteger(value) || value < 0 || value > max) {
      setScoreError(`Marks must be an integer between 0 and ${max}.`);
      return;
    }
    setSavingScore(true);
    try {
      const qs = scoreKind === 'group' ? '?target=group' : '';
      await api(`/api/activities/${id}/scores/${scoreTarget.entityId}${qs}`, {
        method: 'PUT',
        body: JSON.stringify({ marks: value, remarks: remarks.trim() || null }),
      });
      toast.success('Score saved');
      setScoreTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['activity-scores', id] }),
        qc.invalidateQueries({ queryKey: ['activity', id] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save score');
    } finally {
      setSavingScore(false);
    }
  }

  async function confirmDeleteScore() {
    if (!id || !deleteTarget) return;
    try {
      await api(`/api/activities/${id}/scores/${deleteTarget.entityId}`, { method: 'DELETE' });
      toast.success('Score removed');
      setDeleteTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['activity-scores', id] }),
        qc.invalidateQueries({ queryKey: ['activity', id] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not remove score');
    }
  }

  async function deleteActivity(password: string) {
    if (!id || !activity) return;
    setDeletingActivity(true);
    try {
      await api(`/api/activities/${id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      toast.success('Activity deleted');
      setDeleteActivityOpen(false);
      await qc.invalidateQueries({ queryKey: ['activities'] });
      navigate('/admin/activities');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeletingActivity(false);
    }
  }

  async function onImportFile() {
    if (!id) return;
    const file = await pickFile(
      '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv',
    );
    if (!file) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const preview = await api<ImportPreview>(`/api/activities/${id}/import/validate`, {
        method: 'POST',
        body: fd,
      });
      setImportPreview(preview);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Import validation failed');
    } finally {
      setImporting(false);
    }
  }

  async function commitImport() {
    if (!id || !importPreview?.valid.length) return;
    setCommitting(true);
    try {
      const res = await api<{ created: number; updated: number }>(
        `/api/activities/${id}/import/commit`,
        {
          method: 'POST',
          body: JSON.stringify({
            rows: importPreview.valid.map((r) => ({
              entityId: r.entityId,
              marks: r.marks,
              remarks: r.remarks,
            })),
          }),
        },
      );
      toast.success(`Imported: ${res.created} new, ${res.updated} updated`);
      setImportPreview(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['activity-scores', id] }),
        qc.invalidateQueries({ queryKey: ['activity', id] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Import commit failed');
    } finally {
      setCommitting(false);
    }
  }

  if (detail.isPending) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!activity) {
    return (
      <div className="flex flex-col items-center gap-3 py-16">
        <p className="text-muted-foreground">Activity not found.</p>
        <Button asChild variant="outline">
          <Link to="/admin/activities">Back</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/admin/activities">
            <ArrowLeft className="size-4" />
            Activities
          </Link>
        </Button>
      </div>

      <PageHeader
        title={activity.name}
        description={
          activity.type === 'both'
            ? `Individual + Group · Max ${activity.maxIndividualMarks ?? activity.maxMarks} individual / ${activity.maxGroupMarks ?? activity.maxMarks} group · ${formatDisplayDate(activity.activityDate)}`
            : `${activity.type === 'individual' ? 'Individual' : 'Group'} activity · Maximum ${activity.maxMarks} marks · ${formatDisplayDate(activity.activityDate)}`
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={openEdit}>
              <Pencil className="size-4" />
              Edit
            </Button>
            <Button
              variant="outline"
              disabled={importing}
              onClick={() => void onImportFile()}
            >
              {importing ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              Import Marks
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                void downloadBlob(
                  `/api/activities/${id}/export?format=xlsx`,
                  `${activity.name}-scores.xlsx`,
                ).catch((err) =>
                  toast.error(err instanceof ApiError ? err.message : 'Export failed'),
                )
              }
            >
              <Download className="size-4" />
              Excel
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                void downloadBlob(
                  `/api/activities/${id}/export?format=csv`,
                  `${activity.name}-scores.csv`,
                ).catch((err) =>
                  toast.error(err instanceof ApiError ? err.message : 'Export failed'),
                )
              }
            >
              <Download className="size-4" />
              CSV
            </Button>
            <Button
              variant="outline"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setDeleteActivityOpen(true)}
            >
              <Trash2 className="size-4" />
              Delete permanently
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2">
        <Badge variant="outline" className="capitalize">
          {activity.type}
        </Badge>
        <Badge variant={activity.status === 'active' ? 'default' : 'secondary'} className="capitalize">
          {activity.status}
        </Badge>
        {activity.countsForLeaderboard ? <Badge variant="outline">Leaderboard</Badge> : null}
        {activity.visibleToStudents ? <Badge variant="outline">Student visible</Badge> : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{coverage}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void downloadBlob(
                `/api/activities/${id}/template.xlsx`,
                `${activity.name}-template.xlsx`,
              ).catch((err) =>
                toast.error(err instanceof ApiError ? err.message : 'Template download failed'),
              )
            }
          >
            Excel template
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void downloadBlob(
                `/api/activities/${id}/template.csv`,
                `${activity.name}-template.csv`,
              ).catch((err) =>
                toast.error(err instanceof ApiError ? err.message : 'Template download failed'),
              )
            }
          >
            CSV template
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="w-full pl-9"
            placeholder={activity.type === 'group' ? 'Search groups…' : 'Search students…'}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select
          value={scoredFilter}
          onValueChange={(value) => setScoredFilter(value as typeof scoredFilter)}
        >
          <SelectTrigger className="w-full shrink-0 sm:w-44" aria-label="Filter by score status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All records</SelectItem>
            <SelectItem value="scored">Scored</SelectItem>
            <SelectItem value="unscored">Not scored</SelectItem>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0"
          disabled={!q.trim() && scoredFilter === 'all'}
          aria-label="Clear filters"
          title="Clear filters"
          onClick={() => {
            setQ('');
            setScoredFilter('all');
          }}
        >
          <FilterX className="size-4" />
        </Button>
      </div>

      {scores.isPending ? (
        <p className="text-sm text-muted-foreground">Loading scores…</p>
      ) : !rows.length && !groupRows.length ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No matching students or groups.
        </p>
      ) : (
        <>
        {activity.type === 'both' ? <p className="text-sm font-medium">Individual marks</p> : null}
        {rows.length ? (
        <ResponsiveRecordList
          table={
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead align="start">{activity.type === 'group' ? 'Group' : 'Student'}</TableHead>
                    <TableHead align="start">Identifier</TableHead>
                    {activity.type !== 'group' ? <TableHead align="start">Group</TableHead> : null}
                    <TableHead align="end">Marks</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-35">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.entityId}>
                      <TableCell align="start" wrap className="font-medium">
                        {r.displayName}
                      </TableCell>
                      <TableCell align="start" wrap className="text-muted-foreground">
                        {r.identifier}
                      </TableCell>
                      {activity.type !== 'group' ? (
                        <TableCell align="start" wrap>
                          {r.groupName ?? '—'}
                        </TableCell>
                      ) : null}
                      <TableCell align="end" className="tabular-nums">
                        {r.scored ? `${r.marks} / ${individualMax}` : '—'}
                      </TableCell>
                      <TableCell>
                        {r.scored ? (
                          <Badge>Scored</Badge>
                        ) : (
                          <Badge variant="outline">Not scored</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-center gap-1">
                          <Button size="sm" variant="ghost" onClick={() => openScore(r)}>
                            {r.scored ? 'Edit' : 'Enter'}
                          </Button>
                          {r.scored ? (
                            <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(r)}>
                              <Trash2 className="size-4" />
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          }
          cards={rows.map((r) => (
            <RecordCard key={r.entityId}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{r.displayName}</p>
                  <p className="text-sm text-muted-foreground">{r.identifier}</p>
                  {activity.type !== 'group' ? (
                    <p className="text-xs text-muted-foreground">Group: {r.groupName ?? 'Not assigned'}</p>
                  ) : null}
                </div>
                {r.scored ? <Badge>Scored</Badge> : <Badge variant="outline">Not scored</Badge>}
              </div>
              <p className="mt-2 text-sm">
                {r.scored ? `${r.marks} / ${individualMax}` : '—'}
              </p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => openScore(r)}>
                  {r.scored ? 'Edit marks' : 'Enter marks'}
                </Button>
                {r.scored ? (
                  <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(r)}>
                    Remove
                  </Button>
                ) : null}
              </div>
            </RecordCard>
          ))}
        />
        ) : null}
        {activity.type === 'both' && groupRows.length ? (
          <>
            <p className="text-sm font-medium">Group marks</p>
            <ResponsiveRecordList
              table={
                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead align="start">Group</TableHead>
                        <TableHead align="start">Identifier</TableHead>
                        <TableHead align="end">Marks</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="w-35">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {groupRows.map((r) => (
                        <TableRow key={r.entityId}>
                          <TableCell align="start" wrap className="font-medium">
                            {r.displayName}
                          </TableCell>
                          <TableCell align="start" wrap className="text-muted-foreground">
                            {r.identifier}
                          </TableCell>
                          <TableCell align="end" className="tabular-nums">
                            {r.scored ? `${r.marks} / ${groupMax}` : '—'}
                          </TableCell>
                          <TableCell>
                            {r.scored ? <Badge>Scored</Badge> : <Badge variant="outline">Not scored</Badge>}
                          </TableCell>
                          <TableCell>
                            <div className="flex justify-center gap-1">
                              <Button size="sm" variant="ghost" onClick={() => openScore(r, 'group')}>
                                {r.scored ? 'Edit' : 'Enter'}
                              </Button>
                              {r.scored ? (
                                <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(r)}>
                                  <Trash2 className="size-4" />
                                </Button>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              }
              cards={groupRows.map((r) => (
                <RecordCard key={r.entityId}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{r.displayName}</p>
                      <p className="text-sm text-muted-foreground">{r.identifier}</p>
                    </div>
                    {r.scored ? <Badge>Scored</Badge> : <Badge variant="outline">Not scored</Badge>}
                  </div>
                  <p className="mt-2 text-sm">{r.scored ? `${r.marks} / ${groupMax}` : '—'}</p>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => openScore(r, 'group')}>
                      {r.scored ? 'Edit marks' : 'Enter marks'}
                    </Button>
                    {r.scored ? (
                      <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(r)}>
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </RecordCard>
              ))}
            />
          </>
        ) : null}
        </>
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit activity</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <Label>Name</Label>
              <Input
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                aria-invalid={Boolean(editErrors.name)}
                disabled={savingEdit}
              />
              {editErrors.name ? <p className="text-sm text-destructive">{editErrors.name}</p> : null}
            </div>
            <div className="flex flex-col gap-2">
              <Label>Description</Label>
              <Textarea
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                disabled={savingEdit}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-2">
                <Label>Max marks</Label>
                <Input
                  type="number"
                  min={1}
                  value={editForm.maxMarks}
                  onChange={(e) =>
                    setEditForm({ ...editForm, maxMarks: Number(e.target.value) || 0 })
                  }
                  aria-invalid={Boolean(editErrors.maxMarks)}
                  disabled={savingEdit}
                />
                {editErrors.maxMarks ? (
                  <p className="text-sm text-destructive">{editErrors.maxMarks}</p>
                ) : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label>Date</Label>
                <DatePicker
                  value={parseLocalDate(editForm.activityDate)}
                  onChange={(d) =>
                    setEditForm({
                      ...editForm,
                      activityDate: d ? format(d, 'yyyy-MM-dd') : '',
                    })
                  }
                  disabled={savingEdit}
                />
                {editErrors.activityDate ? (
                  <p className="text-sm text-destructive">{editErrors.activityDate}</p>
                ) : null}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label>Status</Label>
              <Select
                value={editForm.status}
                onValueChange={(v) =>
                  setEditForm({ ...editForm, status: v as Activity['status'] })
                }
                disabled={savingEdit}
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
            <div className="flex items-center justify-between rounded-lg border px-3 py-2">
              <span className="text-sm">Include in leaderboard</span>
              <Switch
                checked={editForm.countsForLeaderboard}
                onCheckedChange={(v) => setEditForm({ ...editForm, countsForLeaderboard: v })}
                disabled={savingEdit}
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border px-3 py-2">
              <span className="text-sm">Visible to students</span>
              <Switch
                checked={editForm.visibleToStudents}
                onCheckedChange={(v) => setEditForm({ ...editForm, visibleToStudents: v })}
                disabled={savingEdit}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={savingEdit} onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button disabled={savingEdit} onClick={() => void saveEdit()}>
              {savingEdit ? <Loader2 className="size-4 animate-spin" /> : null}
              {savingEdit ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(scoreTarget)} onOpenChange={(o) => !o && setScoreTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {scoreTarget?.scored ? 'Edit marks' : 'Enter marks'} — {scoreTarget?.displayName}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Current:{' '}
              {scoreTarget?.scored
                ? `${scoreTarget.marks} / ${scoreKind === 'group' ? groupMax : individualMax}`
                : `Not scored (max ${scoreKind === 'group' ? groupMax : individualMax})`}
            </p>
            <div className="flex flex-col gap-2">
              <Label>New marks</Label>
              <Input
                type="number"
                min={0}
                max={activity.maxMarks}
                value={marks}
                onChange={(e) => setMarks(e.target.value)}
                aria-invalid={Boolean(scoreError)}
                disabled={savingScore}
              />
              {scoreError ? <p className="text-sm text-destructive">{scoreError}</p> : null}
            </div>
            <div className="flex flex-col gap-2">
              <Label>Remarks</Label>
              <Textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                rows={2}
                disabled={savingScore}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={savingScore} onClick={() => setScoreTarget(null)}>
              Cancel
            </Button>
            <Button disabled={savingScore} onClick={() => void saveScore()}>
              {savingScore ? <Loader2 className="size-4 animate-spin" /> : null}
              {savingScore ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(importPreview)}
        onOpenChange={(o) => !o && setImportPreview(null)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import preview</DialogTitle>
          </DialogHeader>
          {importPreview ? (
            <div className="flex flex-col gap-3 text-sm">
              <p>
                {importPreview.activity.name} — {importPreview.activity.type} —{' '}
                {importPreview.activity.maxMarks} marks
              </p>
              <p>
                <span className="font-medium text-brand-green">{importPreview.validCount} valid</span>
                {' · '}
                <span className="font-medium text-destructive">{importPreview.errorCount} errors</span>
              </p>
              {importPreview.errors.length > 0 ? (
                <div className="max-h-40 overflow-auto rounded-md border p-2">
                  {importPreview.errors.map((e) => (
                    <p key={`${e.row}-${e.message}`} className="text-destructive">
                      Row {e.row}
                      {e.identifier ? ` (${e.identifier})` : ''}: {e.message}
                    </p>
                  ))}
                </div>
              ) : null}
              {importPreview.valid.length > 0 ? (
                <div className="max-h-48 overflow-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead align="start">Name</TableHead>
                        <TableHead align="end">Marks</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {importPreview.valid.slice(0, 50).map((r) => (
                        <TableRow key={r.entityId}>
                          <TableCell align="start" wrap>
                            {r.displayName}
                          </TableCell>
                          <TableCell align="end" className="tabular-nums">
                            {r.marks}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {importPreview.valid.length > 50 ? (
                    <p className="p-2 text-xs text-muted-foreground">
                      Showing first 50 of {importPreview.valid.length} valid rows
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportPreview(null)}>
              Cancel
            </Button>
            <Button
              disabled={!importPreview?.valid.length || committing}
              onClick={() => void commitImport()}
            >
              {committing ? 'Importing…' : 'Import valid records'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Remove score?"
        description={
          deleteTarget
            ? `Remove the score for ${deleteTarget.displayName}? They will appear as not scored.`
            : ''
        }
        confirmLabel="Remove"
        variant="destructive"
        onConfirm={() => void confirmDeleteScore()}
      />
      <DeleteUserDialog
        open={deleteActivityOpen}
        onOpenChange={(open) => {
          if (!open && !deletingActivity) setDeleteActivityOpen(false);
        }}
        kind="activity"
        name={activity.name}
        loading={deletingActivity}
        onConfirm={(password) => void deleteActivity(password)}
      />
    </div>
  );
}
