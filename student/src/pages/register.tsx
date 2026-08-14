import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Mail, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth-shell';
import { BrandMark } from '@/components/brand';
import { PasswordInput } from '@/components/password-input';
import { PasswordRequirements } from '@/components/password-requirements';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const tooShort = password.length > 0 && password.length < 8;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8 || password !== confirmPassword) return;
    setBusy(true);
    try {
      await register({ email, phone, password, confirmPassword });
      toast.success('Your account has been created successfully.');
      navigate('/onboarding/profile');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <BrandMark variant="hero" subtitle="PGDM Induction" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="font-display text-2xl">Create your account</CardTitle>
          <CardDescription>Use your email and mobile number to register.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <InputGroup>
                  <InputGroupAddon>
                    <Mail />
                  </InputGroupAddon>
                  <InputGroupInput
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </InputGroup>
              </Field>
              <Field>
                <FieldLabel htmlFor="phone">Mobile number</FieldLabel>
                <InputGroup>
                  <InputGroupAddon>
                    <Phone />
                  </InputGroupAddon>
                  <InputGroupInput
                    id="phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                    placeholder="10-digit mobile"
                    autoComplete="tel"
                  />
                </InputGroup>
              </Field>
              <Field data-invalid={tooShort || undefined}>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  aria-invalid={tooShort}
                />
              </Field>
              <Field data-invalid={mismatch || undefined}>
                <FieldLabel htmlFor="confirm">Confirm password</FieldLabel>
                <PasswordInput
                  id="confirm"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  aria-invalid={mismatch}
                />
              </Field>
            </FieldGroup>
            <PasswordRequirements password={password} confirmPassword={confirmPassword} />
            {mismatch ? <Alert variant="destructive">Passwords do not match.</Alert> : null}
            <Button type="submit" size="lg" disabled={busy || password.length < 8 || password !== confirmPassword}>
              {busy ? <Spinner data-icon="inline-start" /> : null}
              {busy ? 'Creating…' : 'Create account'}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Already registered?{' '}
            <Link className="font-medium text-primary" to="/login">
              Login
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
