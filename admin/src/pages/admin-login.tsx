import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { BrandMark } from '@/components/brand';
import { PasswordInput } from '@/components/password-input';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/hooks/use-auth';
import { ApiError } from '@/lib/api';

export function AdminLoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!email.trim()) nextErrors.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      nextErrors.email = 'Enter a valid email address.';
    if (!password) nextErrors.password = 'Password is required.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    try {
      const next = await login(email, password);
      navigate(next.mustChangePassword ? '/admin/change-password' : '/admin');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="relative hidden flex-col items-center justify-center gap-10 border-r bg-background p-10 lg:flex">
        <BrandMark variant="hero" size="lg" className="items-center text-center" />
        <div className="max-w-md text-center">
          <p className="font-display text-4xl font-extrabold tracking-tight">
            <span className="text-primary">Engage</span>
            <span className="text-muted-foreground"> · </span>
            <span className="text-brand-green">Compete</span>
            <span className="text-muted-foreground"> · </span>
            <span className="text-primary">Learn</span>
          </p>
          <p className="mt-3 text-base text-muted-foreground">
            Operational control for administrators.
          </p>
        </div>
      </div>
      <div className="relative flex items-center justify-center bg-background p-6">
        <ThemeToggle className="absolute top-3 right-3" />
        <div className="w-full max-w-sm enter-up">
          <div className="mb-6 lg:hidden">
            <BrandMark variant="hero" subtitle="Staff portal" />
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="font-display text-2xl">Sign in</CardTitle>
              <CardDescription>Use your administrator or chairman credentials.</CardDescription>
            </CardHeader>
            <CardContent>
              <form className="flex flex-col gap-4" onSubmit={onSubmit}>
                <FieldGroup>
                  <Field>
                    <FieldLabel>Email</FieldLabel>
                    <Input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      disabled={busy}
                      aria-invalid={!!errors.email}
                    />
                    {errors.email ? (
                      <p className="text-sm text-destructive">{errors.email}</p>
                    ) : null}
                  </Field>
                  <Field>
                    <FieldLabel>Password</FieldLabel>
                    <PasswordInput
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      disabled={busy}
                      aria-invalid={!!errors.password}
                    />
                    {errors.password ? (
                      <p className="text-sm text-destructive">{errors.password}</p>
                    ) : null}
                  </Field>
                </FieldGroup>
                <Button type="submit" size="lg" disabled={busy}>
                  {busy ? <Spinner data-icon="inline-start" /> : null}
                  {busy ? 'Signing in…' : 'Sign in'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
