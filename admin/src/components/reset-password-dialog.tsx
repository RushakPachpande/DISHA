import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { PasswordInput } from '@/components/password-input';
import { PasswordRequirements } from '@/components/password-requirements';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

export type ResetPasswordPayload = {
  password: string;
  confirmPassword: string;
  mustChangePassword: boolean;
};

export function ResetPasswordDialog({
  open,
  onOpenChange,
  title,
  description,
  saving,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  saving?: boolean;
  onSubmit: (payload: ResetPasswordPayload) => Promise<void> | void;
}) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function reset() {
    setPassword('');
    setConfirmPassword('');
    setMustChangePassword(true);
    setErrors({});
  }

  async function submit() {
    const nextErrors: Record<string, string> = {};
    if (!password) nextErrors.password = 'Password is required.';
    else if (password.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
    if (!confirmPassword) nextErrors.confirmPassword = 'Confirm the password.';
    else if (password !== confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    await onSubmit({ password, confirmPassword, mustChangePassword });
    reset();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <fieldset disabled={saving} className="contents">
          <div className="flex flex-col gap-3">
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reset-password">New password</Label>
              <PasswordInput
                id="reset-password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!errors.password}
              />
              {errors.password ? (
                <p className="text-sm text-destructive">{errors.password}</p>
              ) : null}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reset-confirm">Confirm password</Label>
              <PasswordInput
                id="reset-confirm"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                aria-invalid={!!errors.confirmPassword}
              />
              {errors.confirmPassword ? (
                <p className="text-sm text-destructive">{errors.confirmPassword}</p>
              ) : null}
              <PasswordRequirements password={password} confirmPassword={confirmPassword} />
            </div>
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
          <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={saving} onClick={() => void submit()}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {saving ? 'Resetting…' : 'Reset password'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
