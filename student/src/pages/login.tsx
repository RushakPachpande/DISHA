import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Mail } from 'lucide-react';

declare global {
  interface Window {
    PasswordCredential?: new (init: { id: string; password: string; name?: string }) => Credential;
  }
}
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth-shell';
import { BrandMark } from '@/components/brand';
import { PasswordInput } from '@/components/password-input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { onboardingPath } from '@/lib/onboarding-path';

async function offerSavePassword(email: string, password: string) {
  try {
    if (!window.isSecureContext || typeof window.PasswordCredential !== 'function') return;
    await navigator.credentials.store(
      new window.PasswordCredential({ id: email, password, name: email }),
    );
  } catch {
    // Browser declined or this origin is still untrusted.
  }
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: typeof errors = {};
    if (!email.trim()) nextErrors.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!password) nextErrors.password = 'Password is required.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    try {
      const { user, onboarding } = await login(email, password);
      void offerSavePassword(email.trim(), password);
      if (user.mustChangePassword) {
        navigate(user.role === 'mentor' ? '/mentor/change-password' : '/change-password');
        return;
      }
      if (user.role === 'mentor') {
        navigate('/mentor');
        return;
      }
      navigate(onboardingPath(onboarding?.nextStep ?? 'dashboard'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <BrandMark variant="hero" subtitle="Engage · Compete · Learn" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="font-display text-2xl">Welcome back</CardTitle>
          <CardDescription>Sign in to continue your induction journey.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" method="post" action="/login" onSubmit={onSubmit}>
            <FieldGroup>
              <Field data-invalid={Boolean(errors.email) || undefined}>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <InputGroup>
                  <InputGroupAddon>
                    <Mail />
                  </InputGroupAddon>
                  <InputGroupInput
                    id="email"
                    name="username"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={Boolean(errors.email)}
                    disabled={busy}
                    required
                    autoComplete="username"
                  />
                </InputGroup>
                {errors.email ? <p className="text-sm text-destructive">{errors.email}</p> : null}
              </Field>
              <Field data-invalid={Boolean(errors.password) || undefined}>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <PasswordInput
                  id="password"
                  name="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(errors.password)}
                  disabled={busy}
                  required
                  autoComplete="current-password"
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
          <p className="mt-4 text-center text-sm text-muted-foreground">
            New to the induction?{' '}
            <Link className="font-medium text-primary" to="/register">
              Create account
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
