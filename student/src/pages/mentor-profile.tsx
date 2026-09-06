import { useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { useNavigate } from 'react-router';
import { LogOut } from 'lucide-react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PasswordInput } from '@/components/password-input';
import { PasswordRequirements } from '@/components/password-requirements';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { useAuth } from '@/hooks/use-auth';
import { isMentorUser } from '@/lib/types';
import { toast } from 'sonner';
import { ApiError } from '@/lib/api';

export function MentorProfilePage() {
  const { user, logout, changePassword } = useAuth();
  const mentor = isMentorUser(user) ? user : null;
  const navigate = useNavigate();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function onChangePassword() {
    if (newPassword.length < 8 || newPassword !== confirmPassword || !currentPassword) {
      toast.error('Check the password fields and try again.');
      return;
    }
    setBusy(true);
    try {
      await changePassword({ currentPassword, newPassword, confirmPassword });
      toast.success('Password updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not update password');
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell>
      <Card>
        <CardHeader>
          <CardTitle className="font-display text-2xl">{mentor?.name}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {mentor?.group?.name ?? mentor?.groupName ?? 'No group'}
          </p>
        </CardHeader>
        <CardContent className="text-sm">
          <p>{mentor?.email}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <FieldGroup>
            <Field>
              <FieldLabel>Current password</FieldLabel>
              <PasswordInput
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>New password</FieldLabel>
              <PasswordInput value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel>Confirm new password</FieldLabel>
              <PasswordInput
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
              <PasswordRequirements password={newPassword} confirmPassword={confirmPassword} />
            </Field>
          </FieldGroup>
          <Button size="lg" onClick={() => void onChangePassword()} disabled={busy}>
            {busy ? 'Saving…' : 'Update password'}
          </Button>
        </CardContent>
      </Card>
      <Button variant="outline" onClick={() => setLogoutOpen(true)}>
        <LogOut data-icon="inline-start" />
        Logout
      </Button>
      <ConfirmDialog
        open={logoutOpen}
        onOpenChange={setLogoutOpen}
        title="Sign out?"
        description="You will need to sign in again to continue."
        confirmLabel="Sign out"
        variant="warning"
        onConfirm={async () => {
          await logout();
          navigate('/login');
        }}
      />
    </PageShell>
  );
}
