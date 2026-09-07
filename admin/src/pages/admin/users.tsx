import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Loader2, Pencil, Plus, Trash2, UserCog, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { PasswordInput } from '@/components/password-input';
import { PasswordRequirements } from '@/components/password-requirements';
import { ResetPasswordDialog } from '@/components/reset-password-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { useProgramFilter } from '@/hooks/use-program-filter';
import { isMutatingAdminRole, isSuperAdmin } from '@/lib/auth-utils';
import { formatDisplayDateTime } from '@/lib/format-datetime';

type UserRow = {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'mentor' | 'chairman' | 'super_admin' | 'hod';
  groupId: string | null;
  groupName: string | null;
  groupCode: string | null;
  courseId: string | null;
  collegeId: string | null;
  courseName: string | null;
  collegeName: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

type CollegeOption = {
  id: string;
  name: string;
  active: boolean;
  courses: { id: string; name: string; code: string; active: boolean }[];
};

type GroupOption = { id: string; name: string; code: string; courseId?: string | null };

function formatWhen(value: string | null) {
  if (!value) return 'Never';
  return formatDisplayDateTime(value);
}

function matchesProgramFilter(
  row: UserRow,
  filter: { collegeIds: string[]; courseIds: string[] } | null,
  applyFilter: boolean,
) {
  if (!applyFilter || !filter?.courseIds.length) return true;
  if (!row.courseId || !filter.courseIds.includes(row.courseId)) return false;
  if (filter.collegeIds.length && row.collegeId && !filter.collegeIds.includes(row.collegeId)) {
    return false;
  }
  return true;
}

export function UsersPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { filter, filterReady } = useProgramFilter();
  const canMutate = isMutatingAdminRole(user?.role);
  const showHod = isSuperAdmin(user?.role);
  const applyProgramFilter = showHod;

  const [createKind, setCreateKind] = useState<'mentor' | 'hod' | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [groupId, setGroupId] = useState('');
  const [createCollegeId, setCreateCollegeId] = useState('');
  const [createCourseId, setCreateCourseId] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [statusTarget, setStatusTarget] = useState<UserRow | null>(null);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [editTarget, setEditTarget] = useState<UserRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editGroupId, setEditGroupId] = useState('');
  const [editCollegeId, setEditCollegeId] = useState('');
  const [editCourseId, setEditCourseId] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const filterKey = applyProgramFilter
    ? `${[...(filter?.collegeIds ?? [])].sort().join(',')}|${[...(filter?.courseIds ?? [])].sort().join(',')}`
    : 'locked';

  const list = useQuery({
    queryKey: ['admins'],
    queryFn: () => api<{ admins: UserRow[] }>('/api/admin/admins'),
  });
  const groups = useQuery({
    queryKey: ['groups-all', filterKey],
    queryFn: () => api<{ groups: GroupOption[] }>('/api/groups/all'),
    enabled: canMutate && (!applyProgramFilter || filterReady),
  });
  const collegesQuery = useQuery({
    queryKey: ['colleges-scope'],
    queryFn: () => api<{ colleges: CollegeOption[] }>('/api/colleges/all'),
    enabled: showHod,
  });
  const colleges = collegesQuery.data?.colleges ?? [];
  const createCourses =
    colleges.find((c) => c.id === createCollegeId)?.courses.filter((c) => c.active) ?? [];

  const allRows = useMemo(() => list.data?.admins ?? [], [list.data?.admins]);
  const mentors = useMemo(() => {
    const rows = allRows.filter((a) => a.role === 'mentor');
    return applyProgramFilter ? rows.filter((r) => matchesProgramFilter(r, filter, true)) : rows;
  }, [allRows, applyProgramFilter, filter]);
  const hods = useMemo(() => {
    if (!showHod) return [];
    const rows = allRows.filter((a) => a.role === 'hod');
    return rows.filter((r) => matchesProgramFilter(r, filter, applyProgramFilter));
  }, [allRows, showHod, applyProgramFilter, filter]);

  const assignedGroupIds = useMemo(
    () => new Set(mentors.filter((a) => a.groupId).map((a) => a.groupId as string)),
    [mentors],
  );
  const freeGroups = useMemo(
    () => (groups.data?.groups ?? []).filter((g) => !assignedGroupIds.has(g.id)),
    [groups.data?.groups, assignedGroupIds],
  );
  const editGroupOptions = useMemo(() => {
    if (!editTarget || editTarget.role !== 'mentor') return freeGroups;
    const mentorCourseId = editTarget.courseId;
    return (groups.data?.groups ?? []).filter((g) => {
      if (assignedGroupIds.has(g.id) && g.id !== editTarget.groupId) return false;
      if (mentorCourseId && g.courseId && g.courseId !== mentorCourseId) return false;
      return true;
    });
  }, [editTarget, freeGroups, groups.data?.groups, assignedGroupIds]);

  function programLabel(a: UserRow) {
    if (a.collegeName && a.courseName) return `${a.collegeName} · ${a.courseName}`;
    return 'Unassigned';
  }

  function openCreate(kind: 'mentor' | 'hod') {
    resetCreateForm();
    if (kind === 'hod' && filter?.courseIds.length === 1 && filter.collegeIds.length === 1) {
      setCreateCollegeId(filter.collegeIds[0]!);
      setCreateCourseId(filter.courseIds[0]!);
    }
    setCreateKind(kind);
  }

  function openEdit(row: UserRow) {
    setEditTarget(row);
    setEditName(row.name);
    setEditEmail(row.email);
    setEditGroupId(row.groupId ?? '');
    setEditCollegeId(row.collegeId ?? '');
    setEditCourseId(row.courseId ?? '');
    setEditActive(row.isActive);
    setEditErrors({});
  }

  function resetCreateForm() {
    setName('');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setGroupId('');
    setCreateCollegeId('');
    setCreateCourseId('');
    setMustChangePassword(true);
    setErrors({});
  }

  async function createUser() {
    if (!createKind) return;
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Name is required.';
    if (!email.trim()) nextErrors.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      nextErrors.email = 'Enter a valid email address.';
    if (!password) nextErrors.password = 'Password is required.';
    else if (password.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
    if (password !== confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.';
    if (createKind === 'mentor' && !groupId) nextErrors.groupId = 'Assign a group.';
    if (createKind === 'hod' && !createCourseId)
      nextErrors.courseId = 'Assign a college and course.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setCreating(true);
    try {
      await api('/api/admin/admins', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
          confirmPassword,
          role: createKind,
          ...(createKind === 'mentor' ? { groupId } : {}),
          ...(createKind === 'hod' ? { courseId: createCourseId } : {}),
          mustChangePassword,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success(createKind === 'hod' ? 'HOD created' : 'Mentor created');
      resetCreateForm();
      setCreateKind(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit() {
    if (!editTarget) return;
    const nextErrors: Record<string, string> = {};
    if (!editName.trim()) nextErrors.name = 'Name is required.';
    if (!editEmail.trim()) nextErrors.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editEmail.trim()))
      nextErrors.email = 'Enter a valid email address.';
    if (editTarget.role === 'mentor' && !editGroupId) nextErrors.groupId = 'Assign a group.';
    if (editTarget.role === 'hod' && !editCourseId) nextErrors.courseId = 'Course is required.';
    setEditErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await api(`/api/admin/admins/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          email: editEmail.trim(),
          isActive: editActive,
          ...(editTarget.role === 'mentor' ? { groupId: editGroupId } : {}),
          ...(editTarget.role === 'hod' ? { courseId: editCourseId } : {}),
        }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success(editTarget.role === 'hod' ? 'HOD updated' : 'Mentor updated');
      setEditTarget(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteUser(passwordValue: string) {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/admin/admins/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password: passwordValue }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success(deleteTarget.role === 'hod' ? 'HOD deleted' : 'Mentor deleted');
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

  async function assignGroup(row: UserRow, nextGroupId: string) {
    try {
      await api(`/api/admin/admins/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ groupId: nextGroupId }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success('Group reassigned');
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    }
  }

  async function setActive(row: UserRow, isActive: boolean) {
    try {
      await api(`/api/admin/admins/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success(isActive ? 'Account activated' : 'Account deactivated');
      setStatusTarget(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update. Refresh the page and try again.',
      );
    }
  }

  function mentorFreeGroupsFor(row: UserRow) {
    const mentorCourseId = row.courseId;
    return freeGroups.filter(
      (g) => !mentorCourseId || !g.courseId || g.courseId === mentorCourseId,
    );
  }

  function renderMentorTable() {
    if (mentors.length === 0) {
      return <p className="px-4 py-6 text-sm text-muted-foreground">No mentors in this program.</p>;
    }
    return (
      <Table stickyFirst minWidth="min-w-[36rem]">
        <TableHeader>
          <TableRow>
            <TableHead align="start">Name</TableHead>
            <TableHead align="start">Email</TableHead>
            <TableHead align="start">Group</TableHead>
            <TableHead>Status</TableHead>
            <TableHead align="start">Last login</TableHead>
            {canMutate ? <TableHead className="w-48">Actions</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {mentors.map((a) => (
            <TableRow
              key={a.id}
              className={canMutate ? 'cursor-pointer' : undefined}
              onClick={canMutate ? () => openEdit(a) : undefined}
            >
              <TableCell align="start" wrap className="font-medium">
                {a.name}
              </TableCell>
              <TableCell align="start" wrap>
                {a.email}
              </TableCell>
              <TableCell align="start" wrap onClick={(e) => e.stopPropagation()}>
                {canMutate ? (
                  <Select
                    value={a.groupId ?? ''}
                    onValueChange={(value) => void assignGroup(a, value)}
                  >
                    <SelectTrigger className="w-44">
                      <SelectValue placeholder="Assign group" />
                    </SelectTrigger>
                    <SelectContent>
                      {a.groupId ? <SelectItem value={a.groupId}>{a.groupName}</SelectItem> : null}
                      {mentorFreeGroupsFor(a).map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.code} · {g.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span>{a.groupName ?? '—'}</span>
                )}
              </TableCell>
              <TableCell>
                <Badge variant={a.isActive ? 'success' : 'outline'}>
                  {a.isActive ? 'Active' : 'Inactive'}
                </Badge>
              </TableCell>
              <TableCell align="start" className="text-muted-foreground">
                {formatWhen(a.lastLoginAt)}
              </TableCell>
              {canMutate ? (
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="Edit mentor"
                      onClick={() => openEdit(a)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="Reset password"
                      onClick={() => setResetTarget(a)}
                    >
                      <KeyRound />
                    </Button>
                    {a.isActive ? (
                      <Button variant="outline" onClick={() => setStatusTarget(a)}>
                        <UserX className="size-4" />
                        Deactivate
                      </Button>
                    ) : (
                      <Button variant="secondary" onClick={() => void setActive(a, true)}>
                        <UserCog className="size-4" />
                        Activate
                      </Button>
                    )}
                  </div>
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  function renderHodTable() {
    if (hods.length === 0) {
      return <p className="px-4 py-6 text-sm text-muted-foreground">No HODs in this program.</p>;
    }
    return (
      <Table stickyFirst minWidth="min-w-[40rem]">
        <TableHeader>
          <TableRow>
            <TableHead align="start">Name</TableHead>
            <TableHead align="start">Email</TableHead>
            <TableHead align="start">College / Course</TableHead>
            <TableHead>Status</TableHead>
            <TableHead align="start">Last login</TableHead>
            <TableHead className="w-48">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {hods.map((a) => (
            <TableRow key={a.id} className="cursor-pointer" onClick={() => openEdit(a)}>
              <TableCell align="start" wrap className="font-medium">
                {a.name}
              </TableCell>
              <TableCell align="start" wrap>
                {a.email}
              </TableCell>
              <TableCell align="start" wrap className="text-muted-foreground">
                {programLabel(a)}
              </TableCell>
              <TableCell>
                <Badge variant={a.isActive ? 'success' : 'outline'}>
                  {a.isActive ? 'Active' : 'Inactive'}
                </Badge>
              </TableCell>
              <TableCell align="start" className="text-muted-foreground">
                {formatWhen(a.lastLoginAt)}
              </TableCell>
              <TableCell onClick={(e) => e.stopPropagation()}>
                <div className="flex justify-end gap-1">
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label="Edit HOD"
                    onClick={() => openEdit(a)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label="Reset password"
                    onClick={() => setResetTarget(a)}
                  >
                    <KeyRound />
                  </Button>
                  {a.isActive ? (
                    <Button variant="outline" onClick={() => setStatusTarget(a)}>
                      <UserX className="size-4" />
                      Deactivate
                    </Button>
                  ) : (
                    <Button variant="secondary" onClick={() => void setActive(a, true)}>
                      <UserCog className="size-4" />
                      Activate
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title="Users"
        description={
          showHod
            ? 'Manage HODs and mentors for the selected program. Mentors sign in on the student portal.'
            : canMutate
              ? 'Create mentors and assign each one to a student group. Mentors sign in on the student portal.'
              : 'View mentors assigned to student groups in this course.'
        }
      />

      <div className="flex flex-col gap-6">
        {showHod ? (
          <section className="overflow-hidden rounded-lg border">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
              <div>
                <h2 className="text-sm font-semibold">HOD</h2>
                <p className="text-xs text-muted-foreground">
                  Read-only access locked to one college–course.
                </p>
              </div>
              {canMutate ? (
                <Button size="sm" onClick={() => openCreate('hod')}>
                  <Plus className="size-4" />
                  Create HOD
                </Button>
              ) : null}
            </div>
            {renderHodTable()}
          </section>
        ) : null}

        <section className="overflow-hidden rounded-lg border">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
            <div>
              <h2 className="text-sm font-semibold">Mentors</h2>
              <p className="text-xs text-muted-foreground">
                One mentor per group, limited to groups in their course.
              </p>
            </div>
            {canMutate ? (
              <Button size="sm" onClick={() => openCreate('mentor')}>
                <Plus className="size-4" />
                Create mentor
              </Button>
            ) : null}
          </div>
          {renderMentorTable()}
        </section>
      </div>

      <Dialog
        open={createKind !== null}
        onOpenChange={(open) => {
          if (creating) return;
          if (!open) {
            setCreateKind(null);
            resetCreateForm();
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{createKind === 'hod' ? 'Create HOD' : 'Create mentor'}</DialogTitle>
          </DialogHeader>
          <fieldset disabled={creating} className="contents">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="user-name">Name</Label>
                <Input
                  id="user-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={creating}
                  aria-invalid={!!errors.name}
                />
                {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
              </div>
              {createKind === 'mentor' ? (
                <div className="flex flex-col gap-1.5">
                  <Label>Group</Label>
                  <Select value={groupId} onValueChange={setGroupId}>
                    <SelectTrigger aria-invalid={!!errors.groupId}>
                      <SelectValue placeholder="Select group" />
                    </SelectTrigger>
                    <SelectContent>
                      {freeGroups.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.code} · {g.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.groupId ? (
                    <p className="text-sm text-destructive">{errors.groupId}</p>
                  ) : null}
                </div>
              ) : null}
              {createKind === 'hod' ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label>College</Label>
                    <Select
                      value={createCollegeId || undefined}
                      onValueChange={(v) => {
                        setCreateCollegeId(v);
                        const college = colleges.find((c) => c.id === v);
                        const first = college?.courses.find((c) => c.active);
                        setCreateCourseId(first?.id ?? '');
                      }}
                    >
                      <SelectTrigger aria-invalid={!!errors.courseId}>
                        <SelectValue placeholder="Select college" />
                      </SelectTrigger>
                      <SelectContent>
                        {colleges
                          .filter((c) => c.active)
                          .map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Course</Label>
                    <Select
                      value={createCourseId || undefined}
                      onValueChange={setCreateCourseId}
                      disabled={!createCollegeId}
                    >
                      <SelectTrigger aria-invalid={!!errors.courseId}>
                        <SelectValue placeholder="Select course" />
                      </SelectTrigger>
                      <SelectContent>
                        {createCourses.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {errors.courseId ? (
                      <p className="text-sm text-destructive">{errors.courseId}</p>
                    ) : null}
                  </div>
                </>
              ) : null}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="user-email">Email</Label>
                <Input
                  id="user-email"
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={creating}
                  aria-invalid={!!errors.email}
                />
                {errors.email ? <p className="text-sm text-destructive">{errors.email}</p> : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="user-password">Password</Label>
                <PasswordInput
                  id="user-password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={creating}
                  aria-invalid={!!errors.password}
                />
                {errors.password ? (
                  <p className="text-sm text-destructive">{errors.password}</p>
                ) : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="user-confirm">Confirm password</Label>
                <PasswordInput
                  id="user-confirm"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={creating}
                  aria-invalid={!!errors.confirmPassword}
                />
                {errors.confirmPassword ? (
                  <p className="text-sm text-destructive">{errors.confirmPassword}</p>
                ) : null}
              </div>
              <PasswordRequirements password={password} confirmPassword={confirmPassword} />
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={mustChangePassword}
                  onCheckedChange={(checked) => setMustChangePassword(checked === true)}
                />
                Require password change at next login
              </label>
            </div>
          </fieldset>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setCreateKind(null);
                resetCreateForm();
              }}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button disabled={creating} onClick={() => void createUser()}>
              {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              {creating ? 'Creating…' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) setEditTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editTarget?.role === 'hod' ? 'Edit HOD' : 'Edit mentor'}</DialogTitle>
          </DialogHeader>
          <fieldset disabled={saving} className="contents">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-user-name">Name</Label>
                <Input
                  id="edit-user-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  aria-invalid={!!editErrors.name}
                />
                {editErrors.name ? (
                  <p className="text-sm text-destructive">{editErrors.name}</p>
                ) : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-user-email">Email</Label>
                <Input
                  id="edit-user-email"
                  type="email"
                  autoComplete="off"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  aria-invalid={!!editErrors.email}
                />
                {editErrors.email ? (
                  <p className="text-sm text-destructive">{editErrors.email}</p>
                ) : null}
              </div>
              {editTarget?.role === 'mentor' ? (
                <div className="flex flex-col gap-1.5">
                  <Label>Group</Label>
                  <Select value={editGroupId} onValueChange={setEditGroupId}>
                    <SelectTrigger aria-invalid={!!editErrors.groupId}>
                      <SelectValue placeholder="Select group" />
                    </SelectTrigger>
                    <SelectContent>
                      {editGroupOptions.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.code} · {g.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {editErrors.groupId ? (
                    <p className="text-sm text-destructive">{editErrors.groupId}</p>
                  ) : null}
                </div>
              ) : null}
              {editTarget?.role === 'hod' ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label>College</Label>
                    <Select
                      value={editCollegeId || undefined}
                      onValueChange={(v) => {
                        setEditCollegeId(v);
                        const college = colleges.find((c) => c.id === v);
                        const first = college?.courses.find((c) => c.active);
                        setEditCourseId(first?.id ?? '');
                      }}
                    >
                      <SelectTrigger aria-invalid={!!editErrors.courseId}>
                        <SelectValue placeholder="Select college" />
                      </SelectTrigger>
                      <SelectContent>
                        {colleges
                          .filter((c) => c.active)
                          .map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Course</Label>
                    <Select
                      value={editCourseId || undefined}
                      onValueChange={setEditCourseId}
                      disabled={!editCollegeId}
                    >
                      <SelectTrigger aria-invalid={!!editErrors.courseId}>
                        <SelectValue placeholder="Select course" />
                      </SelectTrigger>
                      <SelectContent>
                        {(
                          colleges
                            .find((c) => c.id === editCollegeId)
                            ?.courses.filter((c) => c.active) ?? []
                        ).map((course) => (
                          <SelectItem key={course.id} value={course.id}>
                            {course.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {editErrors.courseId ? (
                      <p className="text-sm text-destructive">{editErrors.courseId}</p>
                    ) : null}
                  </div>
                </>
              ) : null}
              <div className="flex flex-col gap-1.5">
                <Label>Status</Label>
                <Select
                  value={editActive ? 'active' : 'inactive'}
                  onValueChange={(value) => setEditActive(value === 'active')}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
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
              <Button disabled={saving} onClick={() => void saveEdit()}>
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Pencil className="size-4" />
                )}
                Save
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DeleteUserDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        kind={deleteTarget?.role === 'hod' ? 'admin' : 'mentor'}
        name={deleteTarget?.name ?? ''}
        email={deleteTarget?.email ?? ''}
        loading={deleting}
        onConfirm={(passwordValue) => void deleteUser(passwordValue)}
      />

      <ResetPasswordDialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
        title={resetTarget ? `Reset password for ${resetTarget.name}` : 'Reset password'}
        description={
          resetTarget?.role === 'hod'
            ? 'They will be signed out of existing sessions.'
            : 'They will be signed out of existing sessions and must use the student portal to sign in.'
        }
        saving={resetting}
        onSubmit={async (payload) => {
          if (!resetTarget) return;
          setResetting(true);
          try {
            await api(`/api/admin/admins/${resetTarget.id}/password`, {
              method: 'POST',
              body: JSON.stringify(payload),
            });
            toast.success('Password reset');
            setResetTarget(null);
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : 'Reset failed');
          } finally {
            setResetting(false);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        onOpenChange={(open) => {
          if (!open) setStatusTarget(null);
        }}
        title={statusTarget?.role === 'hod' ? 'Deactivate HOD?' : 'Deactivate mentor?'}
        description={
          statusTarget
            ? `${statusTarget.name} (${statusTarget.email}) will no longer be able to sign in.`
            : 'This account will no longer be able to sign in.'
        }
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => {
          if (statusTarget) void setActive(statusTarget, false);
        }}
      />
    </PageShell>
  );
}
