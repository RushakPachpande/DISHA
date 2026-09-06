import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { BrandMark } from '@/components/brand';
import { PasswordInput } from '@/components/password-input';
import { PasswordRequirements } from '@/components/password-requirements';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';

export function AdminChangePasswordPage() {
  const { user, changePassword } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const forced = Boolean(user?.mustChangePassword);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!forced && !currentPassword) nextErrors.currentPassword = 'Current password is required.';
    if (!newPassword) nextErrors.newPassword = 'New password is required.';
    else if (newPassword.length < 8)
      nextErrors.newPassword = 'New password must be at least 8 characters.';
    if (!confirmPassword) nextErrors.confirmPassword = 'Confirm your new password.';
    else if (newPassword !== confirmPassword)
      nextErrors.confirmPassword = 'Passwords do not match.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    try {
      await changePassword({
        currentPassword: forced ? undefined : currentPassword,
        newPassword,
        confirmPassword,
      });
      toast.success('Password updated.');
      navigate('/admin');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not update password');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-svh items-center justify-center bg-background p-6">
      <ThemeToggle className="absolute top-3 right-3" />
      <div className="w-full max-w-sm enter-up">
        <BrandMark variant="hero" subtitle="Set a new password" />
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="font-display text-2xl">
              {forced ? 'Choose your password' : 'Change password'}
            </CardTitle>
            <CardDescription>
              {forced
                ? 'Your administrator reset your password. Set a new one to continue.'
                : 'Enter your current password, then choose a new one.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-4" onSubmit={onSubmit}>
              <FieldGroup>
                {forced ? null : (
                  <Field>
                    <FieldLabel>Current password</FieldLabel>
                    <PasswordInput
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      disabled={busy}
                      aria-invalid={Boolean(errors.currentPassword)}
                    />
                    {errors.currentPassword ? (
                      <p className="text-sm text-destructive">{errors.currentPassword}</p>
                    ) : null}
                  </Field>
                )}
                <Field>
                  <FieldLabel>New password</FieldLabel>
                  <PasswordInput
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    disabled={busy}
                    aria-invalid={Boolean(errors.newPassword)}
                  />
                  {errors.newPassword ? (
                    <p className="text-sm text-destructive">{errors.newPassword}</p>
                  ) : null}
                </Field>
                <Field>
                  <FieldLabel>Confirm new password</FieldLabel>
                  <PasswordInput
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={busy}
                    aria-invalid={Boolean(errors.confirmPassword)}
                  />
                  {errors.confirmPassword ? (
                    <p className="text-sm text-destructive">{errors.confirmPassword}</p>
                  ) : null}
                  <PasswordRequirements password={newPassword} confirmPassword={confirmPassword} />
                </Field>
              </FieldGroup>
              <Button type="submit" size="lg" disabled={busy}>
                {busy ? <Spinner data-icon="inline-start" /> : null}
                {busy ? 'Saving…' : 'Save password'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
