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
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { ResetPasswordDialog } from '@/components/reset-password-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDisplayDateTime } from '@/lib/format-datetime';

type AdminRow = {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'mentor' | 'chairman';
  groupId: string | null;
  groupName: string | null;
  groupCode: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

function formatWhen(value: string | null) {
  if (!value) return 'Never';
  return formatDisplayDateTime(value);
}

export function AdminsPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [statusTarget, setStatusTarget] = useState<AdminRow | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminRow | null>(null);
  const [editTarget, setEditTarget] = useState<AdminRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<AdminRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const list = useQuery({
    queryKey: ['admins'],
    queryFn: () => api<{ admins: AdminRow[] }>('/api/admin/admins'),
  });

  const rows = (list.data?.admins ?? []).filter((a) => a.role === 'admin');
  const adminCount = rows.length;
  const activeAdminCount = useMemo(
    () => (list.data?.admins ?? []).filter((a) => a.role === 'admin' && a.isActive).length,
    [list.data?.admins],
  );

  function openEdit(admin: AdminRow) {
    setEditTarget(admin);
    setEditName(admin.name);
    setEditEmail(admin.email);
    setEditActive(admin.isActive);
    setEditErrors({});
  }

  function resetCreateForm() {
    setName('');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setMustChangePassword(true);
    setErrors({});
  }

  async function createAdmin() {
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Name is required.';
    if (!email.trim()) nextErrors.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (!password) nextErrors.password = 'Password is required.';
    else if (password.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
    if (password !== confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.';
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
          role: 'admin',
          mustChangePassword,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success('Admin created');
      resetCreateForm();
      setCreateOpen(false);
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
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editEmail.trim())) nextErrors.email = 'Enter a valid email address.';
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
        }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success('Admin updated');
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  async function deleteAdmin(password: string) {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/admin/admins/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success('Admin deleted');
      setDeleteTarget(null);
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  async function setActive(admin: AdminRow, isActive: boolean) {
    try {
      await api(`/api/admin/admins/${admin.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success(isActive ? 'Account activated' : 'Account deactivated');
      setStatusTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Administrators"
        description="Create and manage administrator accounts."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            Create admin
          </Button>
        }
      />

      <ResponsiveRecordList
        table={
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last login</TableHead>
                  <TableHead className="w-48">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((a) => {
                  const isSelf = a.id === user?.id;
                  const cannotDeactivate = isSelf || (a.isActive && activeAdminCount <= 1);
                  return (
                    <TableRow
                      key={a.id}
                      className="cursor-pointer"
                      onClick={() => openEdit(a)}
                    >
                      <TableCell className="font-medium">
                        {a.name}
                        {isSelf ? <span className="text-muted-foreground"> (you)</span> : null}
                      </TableCell>
                      <TableCell>{a.email}</TableCell>
                      <TableCell>
                        <Badge variant={a.isActive ? 'success' : 'outline'}>
                          {a.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{formatWhen(a.lastLoginAt)}</TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1">
                          <Button size="icon" variant="outline" aria-label="Edit admin" onClick={() => openEdit(a)}>
                            <Pencil />
                          </Button>
                          {isSelf ? null : (
                            <Button
                              size="icon"
                              variant="outline"
                              aria-label="Reset password"
                              onClick={() => setResetTarget(a)}
                            >
                              <KeyRound />
                            </Button>
                          )}
                          {a.isActive ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={cannotDeactivate}
                              onClick={() => setStatusTarget(a)}
                            >
                              <UserX className="size-4" />
                              Deactivate
                            </Button>
                          ) : (
                            <Button size="sm" variant="secondary" onClick={() => void setActive(a, true)}>
                              <UserCog className="size-4" />
                              Activate
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        }
        cards={
          <div className="flex flex-col gap-3">
            {rows.map((a) => {
              const isSelf = a.id === user?.id;
              const cannotDeactivate = isSelf || (a.isActive && activeAdminCount <= 1);
              return (
                <RecordCard key={a.id} onClick={() => openEdit(a)}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">
                        {a.name}
                        {isSelf ? <span className="text-muted-foreground"> (you)</span> : null}
                      </p>
                      <p className="text-sm text-muted-foreground">{a.email}</p>
                    </div>
                    <Badge variant={a.isActive ? 'success' : 'outline'}>
                      {a.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">Last login: {formatWhen(a.lastLoginAt)}</p>
                  <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button size="icon" variant="outline" aria-label="Edit admin" onClick={() => openEdit(a)}>
                      <Pencil />
                    </Button>
                    {isSelf ? null : (
                      <Button
                        size="icon"
                        variant="outline"
                        aria-label="Reset password"
                        onClick={() => setResetTarget(a)}
                      >
                        <KeyRound />
                      </Button>
                    )}
                    {a.isActive ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={cannotDeactivate}
                        onClick={() => setStatusTarget(a)}
                      >
                        <UserX className="size-4" />
                        Deactivate
                      </Button>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => void setActive(a, true)}>
                        <UserCog className="size-4" />
                        Activate
                      </Button>
                    )}
                  </div>
                </RecordCard>
              );
            })}
          </div>
        }
      />

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (creating) return;
          setCreateOpen(open);
          if (!open) resetCreateForm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create admin</DialogTitle>
          </DialogHeader>
          <fieldset disabled={creating} className="contents">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-name">Name</Label>
              <Input id="admin-name" value={name} onChange={(e) => setName(e.target.value)} disabled={creating} aria-invalid={!!errors.name} />
              {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-email">Email</Label>
              <Input
                id="admin-email"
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
              <Label htmlFor="admin-password">Password</Label>
              <PasswordInput
                id="admin-password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={creating}
                aria-invalid={!!errors.password}
              />
              {errors.password ? <p className="text-sm text-destructive">{errors.password}</p> : null}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-confirm">Confirm password</Label>
              <PasswordInput
                id="admin-confirm"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={creating}
                aria-invalid={!!errors.confirmPassword}
              />
              {errors.confirmPassword ? <p className="text-sm text-destructive">{errors.confirmPassword}</p> : null}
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
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancel
            </Button>
            <Button disabled={creating} onClick={() => void createAdmin()}>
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
            <DialogTitle>Edit admin</DialogTitle>
          </DialogHeader>
          <fieldset disabled={saving} className="contents">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-admin-name">Name</Label>
                <Input
                  id="edit-admin-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  aria-invalid={!!editErrors.name}
                />
                {editErrors.name ? <p className="text-sm text-destructive">{editErrors.name}</p> : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-admin-email">Email</Label>
                <Input
                  id="edit-admin-email"
                  type="email"
                  autoComplete="off"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  aria-invalid={!!editErrors.email}
                />
                {editErrors.email ? <p className="text-sm text-destructive">{editErrors.email}</p> : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Status</Label>
                <Select
                  value={editActive ? 'active' : 'inactive'}
                  onValueChange={(value) => setEditActive(value === 'active')}
                  disabled={editTarget?.id === user?.id}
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
              variant="outline"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={saving || !editTarget || editTarget.id === user?.id || adminCount <= 1}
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
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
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
        kind="admin"
        name={deleteTarget?.name ?? ''}
        email={deleteTarget?.email ?? ''}
        loading={deleting}
        onConfirm={(password) => void deleteAdmin(password)}
      />

      <ResetPasswordDialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
        title={resetTarget ? `Reset password for ${resetTarget.name}` : 'Reset password'}
        description="They will be signed out of existing sessions."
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
        title="Deactivate admin?"
        description={
          statusTarget
            ? `${statusTarget.name} (${statusTarget.email}) will no longer be able to sign in.`
            : 'This admin will no longer be able to sign in.'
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
