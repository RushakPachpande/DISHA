import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { FormatExportButtons } from '@/components/format-export-menu';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { BentoGrid, BentoCell } from '@/components/bento-grid';
import { StatRing } from '@/components/stat-ring';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useProgramScope } from '@/hooks/use-program-scope';
import { api, ApiError } from '@/lib/api';
import { downloadReportExport } from '@/lib/reports-export';

const UNASSIGNED = '__unassigned__';

type GroupMember = {
  id: string;
  fullName: string | null;
  email: string;
};

type GroupMentor = {
  id: string;
  name: string;
  email: string;
};

type Group = {
  id: string;
  code: string;
  name: string;
  capacity: number;
  memberCount: number;
  full: boolean;
  active: boolean;
  students: GroupMember[];
  mentor: GroupMentor | null;
};

export function GroupsPage() {
  const qc = useQueryClient();
  const { scope } = useProgramScope();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<Group | null>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editCapacity, setEditCapacity] = useState(8);
  const [editActive, setEditActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Group | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Group | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [membersGroupId, setMembersGroupId] = useState<string | null>(null);
  const [movingStudentId, setMovingStudentId] = useState<string | null>(null);
  const [moveReset, setMoveReset] = useState(0);
  const [createError, setCreateError] = useState('');
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});

  const list = useQuery({
    queryKey: ['groups-all', scope?.collegeId, scope?.courseId],
    queryFn: () => api<{ groups: Group[] }>('/api/groups/all'),
  });

  const groups = list.data?.groups ?? [];
  const membersGroup = groups.find((g) => g.id === membersGroupId) ?? null;
  const moveTargets = groups.filter((g) => g.active && g.id !== membersGroupId);

  async function create() {
    if (!name.trim()) {
      setCreateError('Group name is required.');
      return;
    }
    setCreateError('');
    setCreating(true);
    try {
      await api('/api/groups', { method: 'POST', body: JSON.stringify({ name }) });
      setName('');
      await qc.invalidateQueries({ queryKey: ['groups-all'] });
      toast.success('Group created');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit(active = editActive) {
    if (!editTarget) return;
    const nextErrors: Record<string, string> = {};
    if (!editName.trim()) nextErrors.name = 'Group name is required.';
    if (!editCode.trim()) nextErrors.code = 'Group code is required.';
    if (!Number.isInteger(editCapacity) || editCapacity < 1)
      nextErrors.capacity = 'Capacity must be a positive whole number.';
    setEditErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await api(`/api/groups/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          code: editCode.trim(),
          capacity: editCapacity,
          active,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['groups-all'] });
      toast.success('Group updated');
      setEditTarget(null);
      setDeactivateTarget(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    } finally {
      setSaving(false);
    }
  }

  function openEdit(g: Group) {
    setEditTarget(g);
    setEditName(g.name);
    setEditCode(g.code);
    setEditCapacity(g.capacity);
    setEditActive(g.active);
    setEditErrors({});
  }

  async function invalidateGroups() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['groups-all'] }),
      qc.invalidateQueries({ queryKey: ['groups'] }),
      qc.invalidateQueries({ queryKey: ['students'] }),
      qc.invalidateQueries({ queryKey: ['admins'] }),
    ]);
  }

  async function deleteGroup(password: string) {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/groups/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      await invalidateGroups();
      toast.success('Group deleted');
      if (membersGroupId === deleteTarget.id) setMembersGroupId(null);
      setDeleteTarget(null);
      setEditTarget(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not delete. Refresh the page and try again.',
      );
    } finally {
      setDeleting(false);
    }
  }

  async function moveStudent(studentId: string, targetGroupId: string) {
    setMovingStudentId(studentId);
    try {
      await api(`/api/students/${studentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ groupId: targetGroupId === UNASSIGNED ? null : targetGroupId }),
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['groups-all'] }),
        qc.invalidateQueries({ queryKey: ['students'] }),
      ]);
      toast.success(targetGroupId === UNASSIGNED ? 'Student unassigned' : 'Student moved');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Move failed');
      setMoveReset((n) => n + 1);
    } finally {
      setMovingStudentId(null);
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Groups"
        description="Create groups, view members, and move students between groups. Deleting a group unassigns its students and mentor."
        actions={
          <FormatExportButtons
            onExport={(format) => downloadReportExport('groups', format, 'group-roster')}
          />
        }
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="flex flex-1 flex-col gap-1.5">
          <Input
            placeholder="New group name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={creating}
            aria-invalid={!!createError}
          />
          {createError ? <p className="text-sm text-destructive">{createError}</p> : null}
        </div>
        <Button disabled={creating} onClick={() => void create()}>
          {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          {creating ? 'Adding…' : 'Add'}
        </Button>
      </div>
      <BentoGrid className="sm:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => {
          const pct = g.capacity > 0 ? Math.round((g.memberCount / g.capacity) * 100) : 0;
          return (
            <BentoCell key={g.id}>
              <Card
                className="lift-card hover-glow h-full cursor-pointer"
                tabIndex={0}
                aria-label={`View members of ${g.name}`}
                onClick={() => setMembersGroupId(g.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setMembersGroupId(g.id);
                  }
                }}
              >
                <CardHeader className="flex flex-row items-start justify-between gap-2">
                  <div>
                    <CardTitle>{g.name}</CardTitle>
                    <p className="text-xs text-muted-foreground">{g.code}</p>
                  </div>
                  <Badge variant={g.active ? 'success' : 'outline'}>
                    {g.full ? 'Full' : g.active ? 'Open' : 'Inactive'}
                  </Badge>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm">
                      {g.memberCount} / {g.capacity}
                    </p>
                    <StatRing value={pct} size="sm" tone={g.full ? 'warning' : 'success'} />
                  </div>
                  <Progress value={pct} />
                  <p className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">Mentor:</span>{' '}
                    {g.mentor?.name ?? 'Unassigned'}
                  </p>
                  <div className="flex min-w-0 flex-row-reverse flex-wrap items-center justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEdit(g);
                      }}
                    >
                      <Pencil /> Edit
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="destructive"
                      className="shrink-0"
                      aria-label={`Delete ${g.name}`}
                      title="Delete"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(g);
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </BentoCell>
          );
        })}
      </BentoGrid>

      <Dialog
        open={!!membersGroupId}
        onOpenChange={(open) => {
          if (!open) setMembersGroupId(null);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{membersGroup?.name ?? 'Group members'}</DialogTitle>
            <DialogDescription>
              {membersGroup
                ? `${membersGroup.memberCount} / ${membersGroup.capacity} members`
                : 'Students in this group'}
            </DialogDescription>
          </DialogHeader>
          {membersGroup && membersGroup.students.length === 0 ? (
            <Empty className="border py-8 md:p-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Users />
                </EmptyMedia>
                <EmptyTitle>No students yet</EmptyTitle>
                <EmptyDescription>Students who join this group will appear here.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex max-h-[min(24rem,60vh)] flex-col gap-2 overflow-y-auto">
              {(membersGroup?.students ?? []).map((student) => {
                const displayName = student.fullName?.trim() || student.email;
                const busy = movingStudentId === student.id;
                return (
                  <li
                    key={student.id}
                    className="flex items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{displayName}</p>
                      {student.fullName?.trim() ? (
                        <p className="truncate text-xs text-muted-foreground">{student.email}</p>
                      ) : null}
                    </div>
                    <Select
                      key={`${student.id}-${moveReset}`}
                      disabled={busy}
                      onValueChange={(value) => void moveStudent(student.id, value)}
                    >
                      <SelectTrigger
                        className="w-40 shrink-0"
                        aria-label={`Move ${displayName} to another group`}
                      >
                        {busy ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <SelectValue placeholder="Move to…" />
                        )}
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                          {moveTargets.map((g) => (
                            <SelectItem key={g.id} value={g.id}>
                              {g.name}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </li>
                );
              })}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!editTarget}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) setEditTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit group</DialogTitle>
          </DialogHeader>
          <fieldset disabled={saving} className="contents">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="group-name">Name</Label>
                <Input
                  id="group-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={saving}
                  aria-invalid={!!editErrors.name}
                />
                {editErrors.name ? (
                  <p className="text-sm text-destructive">{editErrors.name}</p>
                ) : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="group-code">Code</Label>
                <Input
                  id="group-code"
                  value={editCode}
                  onChange={(e) => setEditCode(e.target.value)}
                  disabled={saving}
                  aria-invalid={!!editErrors.code}
                />
                {editErrors.code ? (
                  <p className="text-sm text-destructive">{editErrors.code}</p>
                ) : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Mentor</Label>
                <Input
                  readOnly
                  value={editTarget?.mentor?.name ?? 'Unassigned'}
                  className="bg-muted/50"
                />
                <p className="text-xs text-muted-foreground">Assign mentors on the Mentors page.</p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="group-capacity">Capacity</Label>
                <Input
                  id="group-capacity"
                  type="number"
                  min={1}
                  value={editCapacity}
                  onChange={(e) => setEditCapacity(Number(e.target.value))}
                  disabled={saving}
                  aria-invalid={!!editErrors.capacity}
                />
                {editErrors.capacity ? (
                  <p className="text-sm text-destructive">{editErrors.capacity}</p>
                ) : null}
              </div>
              <label className="flex items-center justify-between gap-3 text-sm">
                Active
                <Switch checked={editActive} onCheckedChange={setEditActive} disabled={saving} />
              </label>
            </div>
          </fieldset>
          <DialogFooter className="sm:justify-between">
            <Button
              variant="destructive"
              disabled={saving || !editTarget}
              onClick={() => {
                if (editTarget) setDeleteTarget(editTarget);
              }}
            >
              <Trash2 className="size-4" />
              Delete permanently
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setEditTarget(null)} disabled={saving}>
                Cancel
              </Button>
              <Button
                disabled={saving}
                onClick={() => {
                  if (editTarget?.active && !editActive) {
                    setDeactivateTarget(editTarget);
                    return;
                  }
                  void saveEdit();
                }}
              >
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Pencil className="size-4" />
                )}
                {saving ? 'Saving changes…' : 'Save changes'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deactivateTarget}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
        title="Deactivate group"
        description={`${deactivateTarget?.name ?? 'This group'} will no longer be available for new selections.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => void saveEdit(false)}
      />

      <DeleteUserDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        kind="group"
        name={deleteTarget ? `${deleteTarget.name} (${deleteTarget.code})` : ''}
        loading={deleting}
        onConfirm={(password) => void deleteGroup(password)}
      />
    </PageShell>
  );
}
