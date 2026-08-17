import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth-shell';
import { BrandMark } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useQuery } from '@tanstack/react-query';

function splitLegacyFullName(fullName: string | null | undefined) {
  const tokens = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { firstName: '', lastName: '' };
  if (tokens.length === 1) return { firstName: tokens[0], lastName: '' };
  return { firstName: tokens.slice(0, -1).join(' '), lastName: tokens[tokens.length - 1] ?? '' };
}

export function ProfileSetupPage() {
  const { user, refreshMe } = useAuth();
  const navigate = useNavigate();
  const legacy = splitLegacyFullName(user?.fullName);
  const [firstName, setFirstName] = useState(user?.firstName ?? legacy.firstName);
  const [lastName, setLastName] = useState(user?.lastName ?? legacy.lastName);
  const [specializationId, setSpecializationId] = useState(user?.specializationId ?? '');
  const [busy, setBusy] = useState(false);
  const specs = useQuery({
    queryKey: ['specializations'],
    queryFn: () => api<{ specializations: { id: string; name: string }[] }>('/api/specializations'),
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/students/me', {
        method: 'PUT',
        body: JSON.stringify({ firstName, lastName, specializationId }),
      });
      await refreshMe();
      toast.success('Your profile has been completed successfully.');
      navigate('/');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save profile');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <BrandMark variant="hero" subtitle="Onboarding" />
      <Card className="mt-6">
        <CardHeader>
          <p className="text-xs font-semibold tracking-wide text-brand-green uppercase">Step 1 of 1</p>
          <CardTitle className="font-display text-2xl">Complete your profile</CardTitle>
          <CardDescription>A short form so we can personalise your induction.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <FieldGroup>
              <Field>
                <FieldLabel>Email</FieldLabel>
                <Input value={user?.email ?? ''} disabled />
              </Field>
              <Field>
                <FieldLabel>Phone</FieldLabel>
                <Input value={user?.phone ?? ''} disabled />
              </Field>
              <Field>
                <FieldLabel htmlFor="firstName">First name</FieldLabel>
                <Input
                  id="firstName"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                  autoComplete="given-name"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="lastName">Last name</FieldLabel>
                <Input
                  id="lastName"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                  autoComplete="family-name"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="spec">PGDM specialization</FieldLabel>
                <Select value={specializationId || undefined} onValueChange={setSpecializationId}>
                  <SelectTrigger id="spec">
                    <SelectValue placeholder="Select specialization" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {(specs.data?.specializations ?? []).map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            <Button variant="success" size="lg" type="submit" disabled={busy || !specializationId}>
              {busy ? <Spinner data-icon="inline-start" /> : null}
              {busy ? 'Saving…' : 'Continue'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
