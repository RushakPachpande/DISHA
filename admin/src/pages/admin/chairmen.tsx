import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Loader2, Pencil, Plus, UserCog, UserX } from 'lucide-react';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDateTime } from '@/lib/format-datetime';

type ChairmanRow = {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'mentor' | 'chairman';
  isActive: boolean;
  lastLoginAt: string | null;
};

function formatWhen(value: string | null) {
  if (!value) return 'Never';
  return formatDisplayDateTime(value);
}

export function ChairmenPage() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [statusTarget, setStatusTarget] = useState<ChairmanRow | null>(null);
  const [resetTarget, setResetTarget] = useState<ChairmanRow | null>(null);
  const [editTarget, setEditTarget] = useState<ChairmanRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<ChairmanRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const list = useQuery({
    queryKey: ['admins'],
    queryFn: () => api<{ admins: ChairmanRow[] }>('/api/admin/admins'),
  });
  const rows = (list.data?.admins ?? []).filter((row) => row.role === 'chairman');

  function openEdit(row: ChairmanRow) {
    setEditTarget(row);
    setEditName(row.name);
    setEditEmail(row.email);
    setEditActive(row.isActive);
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

  async function createChairman() {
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
          role: 'chairman',
          mustChangePassword,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success('Chairman created');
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
      toast.success('Chairman updated');
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  async function deleteChairman(adminPassword: string) {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/admin/admins/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password: adminPassword }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success('Chairman deleted');
      setDeleteTarget(null);
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  async function setActive(row: ChairmanRow, isActive: boolean) {
    try {
      await api(`/api/admin/admins/${row.id}`, {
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
        title="Chairman"
        description="Create chairman accounts. They sign in on this portal and can only open Dashboard, Leaderboards, and Reports."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            Create chairman
          </Button>
        }
      />

      <ResponsiveRecordList
        table={
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead align="start">Name</TableHead>
                  <TableHead align="start">Email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead align="start">Last login</TableHead>
                  <TableHead className="w-48">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id} className="cursor-pointer" onClick={() => openEdit(row)}>
                    <TableCell align="start" wrap className="font-medium">
                      {row.name}
                    </TableCell>
                    <TableCell align="start" wrap>
                      {row.email}
                    </TableCell>
                    <TableCell>
                      <Badge variant={row.isActive ? 'success' : 'outline'}>
                        {row.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell align="start" className="text-muted-foreground">
                      {formatWhen(row.lastLoginAt)}
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="outline" aria-label="Edit chairman" onClick={() => openEdit(row)}>
                          <Pencil />
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          aria-label="Reset password"
                          onClick={() => setResetTarget(row)}
                        >
                          <KeyRound />
                        </Button>
                        {row.isActive ? (
                          <Button size="sm" variant="outline" onClick={() => setStatusTarget(row)}>
                            <UserX className="size-4" />
                            Deactivate
                          </Button>
                        ) : (
                          <Button size="sm" variant="secondary" onClick={() => void setActive(row, true)}>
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
          </div>
        }
        cards={
          <div className="flex flex-col gap-3">
            {rows.map((row) => (
              <RecordCard key={row.id} onClick={() => openEdit(row)}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{row.name}</p>
                    <p className="text-sm text-muted-foreground">{row.email}</p>
                  </div>
                  <Badge variant={row.isActive ? 'success' : 'outline'}>{row.isActive ? 'Active' : 'Inactive'}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">Last login: {formatWhen(row.lastLoginAt)}</p>
                <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                  <Button size="icon" variant="outline" aria-label="Edit chairman" onClick={() => openEdit(row)}>
                    <Pencil />
                  </Button>
                  <Button size="icon" variant="outline" aria-label="Reset password" onClick={() => setResetTarget(row)}>
                    <KeyRound />
                  </Button>
                  {row.isActive ? (
                    <Button size="sm" variant="outline" onClick={() => setStatusTarget(row)}>
                      <UserX className="size-4" />
                      Deactivate
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => void setActive(row, true)}>
                      <UserCog className="size-4" />
                      Activate
                    </Button>
                  )}
                </div>
              </RecordCard>
            ))}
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
            <DialogTitle>Create chairman</DialogTitle>
          </DialogHeader>
          <fieldset disabled={creating} className="contents">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="chairman-name">Name</Label>
                <Input
                  id="chairman-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={!!errors.name}
                />
                {errors.name ? <p className="text-sm text-destructive">{errors.name}</p> : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="chairman-email">Email</Label>
                <Input
                  id="chairman-email"
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={!!errors.email}
                />
                {errors.email ? <p className="text-sm text-destructive">{errors.email}</p> : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="chairman-password">Password</Label>
                <PasswordInput
                  id="chairman-password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={!!errors.password}
                />
                {errors.password ? <p className="text-sm text-destructive">{errors.password}</p> : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="chairman-confirm">Confirm password</Label>
                <PasswordInput
                  id="chairman-confirm"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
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
            <Button disabled={creating} onClick={() => void createChairman()}>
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
            <DialogTitle>Edit chairman</DialogTitle>
          </DialogHeader>
          <fieldset disabled={saving} className="contents">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-chairman-name">Name</Label>
                <Input
                  id="edit-chairman-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  aria-invalid={!!editErrors.name}
                />
                {editErrors.name ? <p className="text-sm text-destructive">{editErrors.name}</p> : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-chairman-email">Email</Label>
                <Input
                  id="edit-chairman-email"
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  aria-invalid={!!editErrors.email}
                />
                {editErrors.email ? <p className="text-sm text-destructive">{editErrors.email}</p> : null}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={editActive} onCheckedChange={(checked) => setEditActive(checked === true)} />
                Active
              </label>
            </div>
          </fieldset>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(editTarget)} disabled={saving}>
              Delete
            </Button>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={saving}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void saveEdit()}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(statusTarget)}
        onOpenChange={(open) => {
          if (!open) setStatusTarget(null);
        }}
        title="Deactivate this chairman?"
        description="They will be signed out and cannot sign in until the account is activated again."
        confirmLabel="Deactivate"
        variant="warning"
        onConfirm={() => {
          if (statusTarget) void setActive(statusTarget, false);
        }}
      />
      <ResetPasswordDialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
        title={resetTarget ? `Reset password for ${resetTarget.name}` : 'Reset password'}
        description="They will be signed out of existing sessions and must use this portal to sign in."
        onSubmit={async (payload) => {
          if (!resetTarget) return;
          await api(`/api/admin/admins/${resetTarget.id}/password`, {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          toast.success('Password reset');
          setResetTarget(null);
        }}
      />
      <DeleteUserDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (deleting) return;
          if (!open) setDeleteTarget(null);
        }}
        kind="admin"
        name={deleteTarget?.name ?? ''}
        email={deleteTarget?.email ?? ''}
        loading={deleting}
        onConfirm={(adminPassword) => void deleteChairman(adminPassword)}
      />
    </PageShell>
  );
}
