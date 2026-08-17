import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, UserCog, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { PasswordInput } from '@/components/password-input';
import { PasswordRequirements } from '@/components/password-requirements';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDisplayDateTime } from '@/lib/format-datetime';

type AdminRow = {
  id: string;
  email: string;
  name: string;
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
  const [creating, setCreating] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [statusTarget, setStatusTarget] = useState<AdminRow | null>(null);

  const list = useQuery({
    queryKey: ['admins'],
    queryFn: () => api<{ admins: AdminRow[] }>('/api/admin/admins'),
  });

  const rows = list.data?.admins ?? [];
  const activeCount = useMemo(() => rows.filter((a) => a.isActive).length, [rows]);

  function resetCreateForm() {
    setName('');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setErrors({});
  }

  async function createAdmin() {
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Name is required.';
    if (!email.trim()) nextErrors.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (!password) nextErrors.password = 'Password is required.';
    else if (password.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
    if (!confirmPassword) nextErrors.confirmPassword = 'Confirm the password.';
    else if (password !== confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.';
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

  async function setActive(admin: AdminRow, isActive: boolean) {
    try {
      await api(`/api/admin/admins/${admin.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      });
      await qc.invalidateQueries({ queryKey: ['admins'] });
      toast.success(isActive ? 'Admin activated' : 'Admin deactivated');
      setStatusTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Admins"
        description="Create admin accounts and activate or deactivate them."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            Create admin
          </Button>
        }
      />

      <ResponsiveRecordList
        table={
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last login</TableHead>
                  <TableHead className="w-40" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((a) => {
                  const isSelf = a.id === user?.id;
                  const cannotDeactivate = isSelf || (a.isActive && activeCount <= 1);
                  return (
                    <TableRow key={a.id}>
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
                      <TableCell>
                        <div className="flex justify-end">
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
              const cannotDeactivate = isSelf || (a.isActive && activeCount <= 1);
              return (
                <RecordCard key={a.id}>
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
                  <div className="flex justify-end">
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
    </div>
  );
}
