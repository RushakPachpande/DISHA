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
import { isStudentUser } from '@/lib/types';
import { useQuery } from '@tanstack/react-query';

function splitLegacyFullName(fullName: string | null | undefined) {
  const tokens = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { firstName: '', lastName: '' };
  if (tokens.length === 1) return { firstName: tokens[0], lastName: '' };
  return { firstName: tokens.slice(0, -1).join(' '), lastName: tokens[tokens.length - 1] ?? '' };
}

export function ProfileSetupPage() {
  const { user, refreshMe } = useAuth();
  const student = isStudentUser(user) ? user : null;
  const navigate = useNavigate();
  const legacy = splitLegacyFullName(student?.fullName);
  const [firstName, setFirstName] = useState(student?.firstName ?? legacy.firstName);
  const [lastName, setLastName] = useState(student?.lastName ?? legacy.lastName);
  const [specializationId, setSpecializationId] = useState(student?.specializationId ?? '');
  const [collegeId, setCollegeId] = useState(student?.collegeId ?? '');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{
    firstName?: string;
    lastName?: string;
    specializationId?: string;
    collegeId?: string;
  }>({});
  const specs = useQuery({
    queryKey: ['specializations'],
    queryFn: () => api<{ specializations: { id: string; name: string }[] }>('/api/specializations'),
  });
  const colleges = useQuery({
    queryKey: ['colleges'],
    queryFn: () => api<{ colleges: { id: string; name: string }[] }>('/api/colleges'),
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: typeof errors = {};
    if (!firstName.trim()) nextErrors.firstName = 'First name is required.';
    if (!lastName.trim()) nextErrors.lastName = 'Last name is required.';
    if (!specializationId) nextErrors.specializationId = 'Select your specialization.';
    if (!collegeId) nextErrors.collegeId = 'Select your college.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    try {
      await api('/api/students/me', {
        method: 'PUT',
        body: JSON.stringify({ firstName, lastName, specializationId, collegeId }),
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
              <Field data-invalid={Boolean(errors.firstName) || undefined}>
                <FieldLabel>Email</FieldLabel>
                <Input value={student?.email ?? ''} disabled />
              </Field>
              <Field>
                <FieldLabel>Phone</FieldLabel>
                <Input value={student?.phone ?? ''} disabled />
              </Field>
              <Field>
                <FieldLabel htmlFor="firstName">First name</FieldLabel>
                <Input
                  id="firstName"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  aria-invalid={Boolean(errors.firstName)}
                  disabled={busy}
                  required
                  autoComplete="given-name"
                />
                {errors.firstName ? <p className="text-sm text-destructive">{errors.firstName}</p> : null}
              </Field>
              <Field data-invalid={Boolean(errors.lastName) || undefined}>
                <FieldLabel htmlFor="lastName">Last name</FieldLabel>
                <Input
                  id="lastName"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  aria-invalid={Boolean(errors.lastName)}
                  disabled={busy}
                  required
                  autoComplete="family-name"
                />
                {errors.lastName ? <p className="text-sm text-destructive">{errors.lastName}</p> : null}
              </Field>
              <Field data-invalid={Boolean(errors.specializationId) || undefined}>
                <FieldLabel htmlFor="spec">PGDM specialization</FieldLabel>
                <Select value={specializationId || undefined} onValueChange={setSpecializationId} disabled={busy}>
                  <SelectTrigger id="spec" aria-invalid={Boolean(errors.specializationId)}>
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
                {errors.specializationId ? (
                  <p className="text-sm text-destructive">{errors.specializationId}</p>
                ) : null}
              </Field>
              <Field data-invalid={Boolean(errors.collegeId) || undefined}>
                <FieldLabel htmlFor="college">College</FieldLabel>
                <Select
                  value={collegeId || undefined}
                  onValueChange={setCollegeId}
                  disabled={busy || (colleges.data?.colleges ?? []).length === 0}
                >
                  <SelectTrigger id="college" aria-invalid={Boolean(errors.collegeId)}>
                    <SelectValue placeholder="Select college" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {(colleges.data?.colleges ?? []).map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {(colleges.data?.colleges ?? []).length === 0 && !colleges.isPending ? (
                  <p className="text-sm text-muted-foreground">
                    Colleges are not available yet. Please try again after they have been added.
                  </p>
                ) : null}
                {errors.collegeId ? <p className="text-sm text-destructive">{errors.collegeId}</p> : null}
              </Field>
            </FieldGroup>
            <Button variant="success" size="lg" type="submit" disabled={busy}>
              {busy ? <Spinner data-icon="inline-start" /> : null}
              {busy ? 'Saving…' : 'Continue'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
