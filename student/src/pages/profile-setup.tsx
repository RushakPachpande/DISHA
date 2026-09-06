import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth-shell';
import { BrandMark } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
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
  const [collegeId] = useState(student?.collegeId ?? '');
  const courseId = student?.courseId ?? '';
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{
    firstName?: string;
    lastName?: string;
    specializationId?: string;
  }>({});
  const specs = useQuery({
    queryKey: ['specializations', courseId],
    queryFn: () =>
      api<{ specializations: { id: string; name: string }[] }>(
        `/api/specializations?courseId=${encodeURIComponent(courseId)}`,
      ),
    enabled: Boolean(courseId),
  });
  const specializationOptions = specs.data?.specializations ?? [];
  const showSpecialization = Boolean(courseId) && specializationOptions.length > 0;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: typeof errors = {};
    if (!firstName.trim()) nextErrors.firstName = 'First name is required.';
    if (!lastName.trim()) nextErrors.lastName = 'Last name is required.';
    if (showSpecialization && !specializationId) {
      nextErrors.specializationId = 'Select your specialization.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    if (!collegeId) {
      toast.error('Your program is not configured. Please contact support.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/students/me', {
        method: 'PUT',
        body: JSON.stringify({
          firstName,
          lastName,
          collegeId,
          ...(showSpecialization ? { specializationId } : {}),
        }),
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
          <p className="text-xs font-semibold tracking-wide text-brand-green uppercase">
            Step 1 of 1
          </p>
          <CardTitle className="font-display text-2xl">Complete your profile</CardTitle>
          <CardDescription>A short form so we can personalise your induction.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <FieldGroup>
              <Field>
                <FieldLabel>Email</FieldLabel>
                <Input value={student?.email ?? ''} disabled />
              </Field>
              <Field>
                <FieldLabel>Phone</FieldLabel>
                <Input value={student?.phone ?? ''} disabled />
              </Field>
              <Field>
                <FieldLabel>College</FieldLabel>
                <Input value={student?.college?.name ?? ''} disabled />
              </Field>
              <Field>
                <FieldLabel>Course</FieldLabel>
                <Input value={student?.course?.name ?? ''} disabled />
              </Field>
              <Field data-invalid={Boolean(errors.firstName) || undefined}>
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
                {errors.firstName ? (
                  <p className="text-sm text-destructive">{errors.firstName}</p>
                ) : null}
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
                {errors.lastName ? (
                  <p className="text-sm text-destructive">{errors.lastName}</p>
                ) : null}
              </Field>
              {showSpecialization ? (
                <Field data-invalid={Boolean(errors.specializationId) || undefined}>
                  <FieldLabel htmlFor="spec">Specialization</FieldLabel>
                  <Select
                    value={specializationId || undefined}
                    onValueChange={setSpecializationId}
                    disabled={busy}
                  >
                    <SelectTrigger id="spec" aria-invalid={Boolean(errors.specializationId)}>
                      <SelectValue placeholder="Select specialization" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {specializationOptions.map((s) => (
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
              ) : null}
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
