import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Mail, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { AuthShell } from '@/components/auth-shell';
import { BrandMark } from '@/components/brand';
import { PasswordInput } from '@/components/password-input';
import { PasswordRequirements } from '@/components/password-requirements';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAuth } from '@/hooks/use-auth';
import { api, ApiError, assetUrl } from '@/lib/api';
import { onboardingPath } from '@/lib/onboarding-path';

type PolicyInfo = {
  enabled: boolean;
  label: string;
  message: string | null;
  url: string | null;
};

type CollegeOption = {
  id: string;
  name: string;
  courses: { id: string; name: string; code: string }[];
};

const DEFAULT_POLICY_LABEL = 'Terms & Conditions';
const LINK_CLASS = 'font-medium text-primary underline-offset-4 hover:underline';

type AgreementPart = { type: 'text' | 'link'; value: string };

function defaultAgreementMessage(label: string) {
  return `I have read and agree to the ${label}`;
}

function partsFromLegacyAnchors(message: string): AgreementPart[] {
  return message.split(/<a>(.*?)<\/a>/gi).map((value, index) => ({
    type: index % 2 === 1 ? 'link' : 'text',
    value,
  }));
}

function partsFromHighlight(text: string, highlight: string): AgreementPart[] {
  const idx = text.toLowerCase().indexOf(highlight.toLowerCase());
  if (idx < 0) {
    return [
      { type: 'text', value: `${text} ` },
      { type: 'link', value: highlight },
    ];
  }
  return [
    { type: 'text', value: text.slice(0, idx) },
    { type: 'link', value: text.slice(idx, idx + highlight.length) },
    { type: 'text', value: text.slice(idx + highlight.length) },
  ];
}

function agreementParts(message: string | null | undefined, label: string): AgreementPart[] {
  const highlight = label.trim() || DEFAULT_POLICY_LABEL;
  const trimmed = message?.trim() ?? '';
  if (trimmed && /<a>.*?<\/a>/i.test(trimmed)) return partsFromLegacyAnchors(trimmed);
  return partsFromHighlight(trimmed || defaultAgreementMessage(highlight), highlight);
}
type FieldKey =
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'password'
  | 'confirmPassword'
  | 'specializationId'
  | 'collegeId'
  | 'courseId'
  | 'medicalChoice'
  | 'medicalCondition'
  | 'emergencyName'
  | 'emergencyPhone'
  | 'emergencyRelationship'
  | 'emergencyRelationshipOther'
  | 'policy';
type FormErrors = Partial<Record<FieldKey, string>>;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\d{10}$/;

function PolicyLink({ href, children }: { href: string | null; children: string }) {
  if (!href) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
      {children}
    </a>
  );
}

function PolicyAgreementLabel({
  message,
  label,
  url,
}: {
  message: string | null | undefined;
  label: string | undefined;
  url: string | null;
}) {
  return (
    <span>
      {agreementParts(message, label ?? '').map((part, index) =>
        part.type === 'link' ? (
          <PolicyLink key={index} href={url}>
            {part.value}
          </PolicyLink>
        ) : (
          part.value
        ),
      )}
    </span>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [collegeId, setCollegeId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [specializationId, setSpecializationId] = useState('');
  const [hasMedicalCondition, setHasMedicalCondition] = useState<'yes' | 'no' | ''>('');
  const [medicalCondition, setMedicalCondition] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [emergencyRelationship, setEmergencyRelationship] = useState('');
  const [emergencyRelationshipOther, setEmergencyRelationshipOther] = useState('');
  const [agreedToPolicy, setAgreedToPolicy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const tooShort = password.length > 0 && password.length < 8;
  const colleges = useQuery({
    queryKey: ['colleges'],
    queryFn: () => api<{ colleges: CollegeOption[] }>('/api/colleges'),
  });
  const collegeOptions = useMemo(() => colleges.data?.colleges ?? [], [colleges.data?.colleges]);
  const courseOptions = useMemo(
    () => collegeOptions.find((c) => c.id === collegeId)?.courses ?? [],
    [collegeOptions, collegeId],
  );
  const specs = useQuery({
    queryKey: ['specializations', courseId],
    queryFn: () =>
      api<{ specializations: { id: string; name: string }[] }>(
        `/api/specializations?courseId=${encodeURIComponent(courseId)}`,
      ),
    enabled: Boolean(courseId),
  });
  const policy = useQuery({
    queryKey: ['registration-policy', courseId],
    queryFn: () =>
      api<PolicyInfo>(`/api/public/registration-policy?courseId=${encodeURIComponent(courseId)}`),
    enabled: Boolean(courseId),
  });
  const specializationOptions = specs.data?.specializations ?? [];
  const specsReady = !courseId || specs.isSuccess || specs.isError;
  const showSpecialization = Boolean(courseId) && specializationOptions.length > 0;
  const policyRequired = Boolean(policy.data?.enabled);
  const policyUrl = assetUrl(policy.data?.url);

  function onCollegeChange(nextCollegeId: string) {
    setCollegeId(nextCollegeId);
    setCourseId('');
    setSpecializationId('');
    setAgreedToPolicy(false);
  }

  function onCourseChange(nextCourseId: string) {
    setCourseId(nextCourseId);
    setSpecializationId('');
    setAgreedToPolicy(false);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: FormErrors = {};
    if (!firstName.trim()) nextErrors.firstName = 'First name is required.';
    if (!lastName.trim()) nextErrors.lastName = 'Last name is required.';
    if (!email.trim()) nextErrors.email = 'Email is required.';
    else if (!emailPattern.test(email.trim())) nextErrors.email = 'Enter a valid email address.';
    const normalizedPhone = phone.replace(/\D/g, '');
    if (!normalizedPhone) nextErrors.phone = 'Mobile number is required.';
    else if (!phonePattern.test(normalizedPhone))
      nextErrors.phone = 'Enter a valid 10-digit mobile number.';
    if (password.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
    if (!confirmPassword) nextErrors.confirmPassword = 'Confirm your password.';
    else if (password !== confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.';
    if (!collegeId) nextErrors.collegeId = 'Select your college.';
    if (!courseId) nextErrors.courseId = 'Select your course.';
    if (showSpecialization && !specializationId) {
      nextErrors.specializationId = 'Select your specialization.';
    }
    if (!hasMedicalCondition) nextErrors.medicalChoice = 'Select Yes or No.';
    if (hasMedicalCondition === 'yes' && !medicalCondition.trim()) {
      nextErrors.medicalCondition = 'Describe your medical condition.';
    }
    if (!emergencyName.trim()) nextErrors.emergencyName = 'Emergency contact name is required.';
    const normalizedEmergencyPhone = emergencyPhone.replace(/\D/g, '');
    if (!normalizedEmergencyPhone)
      nextErrors.emergencyPhone = 'Emergency contact phone is required.';
    else if (!phonePattern.test(normalizedEmergencyPhone)) {
      nextErrors.emergencyPhone = 'Enter a valid 10-digit contact number.';
    }
    if (!emergencyRelationship) {
      nextErrors.emergencyRelationship = 'Select the contact relationship.';
    } else if (emergencyRelationship === 'other' && !emergencyRelationshipOther.trim()) {
      nextErrors.emergencyRelationshipOther = 'Specify the contact relationship.';
    }
    if (policyRequired && !agreedToPolicy) nextErrors.policy = 'You must agree before registering.';
    if (!specsReady) return;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    try {
      const onboarding = await register({
        firstName,
        lastName,
        email,
        phone,
        password,
        confirmPassword,
        collegeId,
        courseId,
        ...(showSpecialization ? { specializationId } : {}),
        hasMedicalCondition: hasMedicalCondition === 'yes',
        medicalCondition: hasMedicalCondition === 'yes' ? medicalCondition.trim() : undefined,
        emergencyContact: {
          name: emergencyName.trim(),
          phone: normalizedEmergencyPhone,
          relationship:
            emergencyRelationship === 'other'
              ? emergencyRelationshipOther.trim()
              : emergencyRelationship,
        },
        agreedToPolicy: policyRequired ? true : undefined,
      });
      toast.success('Your account has been created successfully.');
      navigate(onboardingPath(onboarding.nextStep));
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'Could not create your account. Check the form and try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <BrandMark variant="hero" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="font-display text-2xl">Create your account</CardTitle>
          <CardDescription>Enter your details to register for the induction.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <FieldGroup>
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
              <Field data-invalid={Boolean(errors.email) || undefined}>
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
                    aria-invalid={Boolean(errors.email)}
                    disabled={busy}
                    required
                    autoComplete="email"
                  />
                </InputGroup>
                {errors.email ? <p className="text-sm text-destructive">{errors.email}</p> : null}
              </Field>
              <Field data-invalid={Boolean(errors.phone) || undefined}>
                <FieldLabel htmlFor="phone">Mobile number</FieldLabel>
                <InputGroup>
                  <InputGroupAddon>
                    <Phone />
                  </InputGroupAddon>
                  <InputGroupInput
                    id="phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    aria-invalid={Boolean(errors.phone)}
                    disabled={busy}
                    required
                    placeholder="10-digit mobile"
                    autoComplete="tel"
                  />
                </InputGroup>
                {errors.phone ? <p className="text-sm text-destructive">{errors.phone}</p> : null}
              </Field>
              <Field data-invalid={Boolean(errors.password) || tooShort || undefined}>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  aria-invalid={Boolean(errors.password) || tooShort}
                  disabled={busy}
                />
                {errors.password ? (
                  <p className="text-sm text-destructive">{errors.password}</p>
                ) : null}
              </Field>
              <Field data-invalid={Boolean(errors.confirmPassword) || mismatch || undefined}>
                <FieldLabel htmlFor="confirm">Confirm password</FieldLabel>
                <PasswordInput
                  id="confirm"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  aria-invalid={Boolean(errors.confirmPassword) || mismatch}
                  disabled={busy}
                />
                {errors.confirmPassword ? (
                  <p className="text-sm text-destructive">{errors.confirmPassword}</p>
                ) : null}
                <PasswordRequirements password={password} confirmPassword={confirmPassword} />
              </Field>
              <Field data-invalid={Boolean(errors.collegeId) || undefined}>
                <FieldLabel htmlFor="college">College</FieldLabel>
                <Select
                  value={collegeId || undefined}
                  onValueChange={onCollegeChange}
                  disabled={busy || collegeOptions.length === 0}
                >
                  <SelectTrigger id="college" aria-invalid={Boolean(errors.collegeId)}>
                    <SelectValue placeholder="Select college" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {collegeOptions.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {collegeOptions.length === 0 && !colleges.isPending ? (
                  <p className="text-sm text-muted-foreground">
                    Colleges are not available yet. Please try again after they have been added.
                  </p>
                ) : null}
                {errors.collegeId ? (
                  <p className="text-sm text-destructive">{errors.collegeId}</p>
                ) : null}
              </Field>
              <Field data-invalid={Boolean(errors.courseId) || undefined}>
                <FieldLabel htmlFor="course">Course</FieldLabel>
                <Select
                  value={courseId || undefined}
                  onValueChange={onCourseChange}
                  disabled={busy || !collegeId || courseOptions.length === 0}
                >
                  <SelectTrigger id="course" aria-invalid={Boolean(errors.courseId)}>
                    <SelectValue
                      placeholder={collegeId ? 'Select course' : 'Select a college first'}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {courseOptions.map((course) => (
                        <SelectItem key={course.id} value={course.id}>
                          {course.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {collegeId && courseOptions.length === 0 && !colleges.isPending ? (
                  <p className="text-sm text-muted-foreground">
                    No courses are available for this college yet.
                  </p>
                ) : null}
                {errors.courseId ? (
                  <p className="text-sm text-destructive">{errors.courseId}</p>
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
              <FieldSet className="gap-3" data-invalid={Boolean(errors.medicalChoice) || undefined}>
                <FieldLegend variant="label">Do you have any medical condition?</FieldLegend>
                <ToggleGroup
                  type="single"
                  value={hasMedicalCondition}
                  onValueChange={(value) => {
                    if (value === 'yes' || value === 'no') setHasMedicalCondition(value);
                  }}
                  variant="outline"
                  className="flex w-full"
                  disabled={busy}
                >
                  <ToggleGroupItem value="yes" className="flex-1">
                    Yes
                  </ToggleGroupItem>
                  <ToggleGroupItem value="no" className="flex-1">
                    No
                  </ToggleGroupItem>
                </ToggleGroup>
                {errors.medicalChoice ? (
                  <p className="text-sm text-destructive">{errors.medicalChoice}</p>
                ) : null}
              </FieldSet>
              {hasMedicalCondition === 'yes' ? (
                <Field data-invalid={Boolean(errors.medicalCondition) || undefined}>
                  <FieldLabel htmlFor="medicalCondition">Declare your medical condition</FieldLabel>
                  <Textarea
                    id="medicalCondition"
                    value={medicalCondition}
                    onChange={(e) => setMedicalCondition(e.target.value)}
                    required
                    maxLength={2000}
                    rows={4}
                    aria-invalid={Boolean(errors.medicalCondition)}
                    disabled={busy}
                  />
                  {errors.medicalCondition ? (
                    <p className="text-sm text-destructive">{errors.medicalCondition}</p>
                  ) : null}
                </Field>
              ) : null}
              <FieldSet className="gap-4 rounded-xl border bg-muted/20 p-4">
                <FieldLegend className="font-display text-base font-semibold">
                  Emergency / Local Contact
                </FieldLegend>
                <p className="-mt-2 text-sm text-muted-foreground">
                  Provide someone we can contact locally in an emergency.
                </p>
                <div className="flex flex-col gap-4">
                  <Field data-invalid={Boolean(errors.emergencyName) || undefined}>
                    <FieldLabel htmlFor="emergencyName">Full name</FieldLabel>
                    <Input
                      id="emergencyName"
                      value={emergencyName}
                      onChange={(e) => setEmergencyName(e.target.value)}
                      aria-invalid={Boolean(errors.emergencyName)}
                      disabled={busy}
                      autoComplete="name"
                    />
                    {errors.emergencyName ? (
                      <p className="text-sm text-destructive">{errors.emergencyName}</p>
                    ) : null}
                  </Field>
                  <Field data-invalid={Boolean(errors.emergencyRelationship) || undefined}>
                    <FieldLabel htmlFor="emergencyRelationship">Relationship</FieldLabel>
                    <Select
                      value={emergencyRelationship || undefined}
                      onValueChange={(value) => {
                        setEmergencyRelationship(value);
                        if (value !== 'other') setEmergencyRelationshipOther('');
                      }}
                      disabled={busy}
                    >
                      <SelectTrigger
                        id="emergencyRelationship"
                        aria-invalid={Boolean(errors.emergencyRelationship)}
                      >
                        <SelectValue placeholder="Select relationship" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="parent">Parent</SelectItem>
                        <SelectItem value="guardian">Guardian</SelectItem>
                        <SelectItem value="spouse">Spouse</SelectItem>
                        <SelectItem value="sibling">Sibling</SelectItem>
                        <SelectItem value="friend">Friend</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                    {errors.emergencyRelationship ? (
                      <p className="text-sm text-destructive">{errors.emergencyRelationship}</p>
                    ) : null}
                  </Field>
                  {emergencyRelationship === 'other' ? (
                    <Field data-invalid={Boolean(errors.emergencyRelationshipOther) || undefined}>
                      <FieldLabel htmlFor="emergencyRelationshipOther">
                        Specify relationship
                      </FieldLabel>
                      <Input
                        id="emergencyRelationshipOther"
                        value={emergencyRelationshipOther}
                        onChange={(e) => setEmergencyRelationshipOther(e.target.value)}
                        placeholder="e.g. Uncle, Aunt, Cousin"
                        aria-invalid={Boolean(errors.emergencyRelationshipOther)}
                        disabled={busy}
                        maxLength={80}
                      />
                      {errors.emergencyRelationshipOther ? (
                        <p className="text-sm text-destructive">
                          {errors.emergencyRelationshipOther}
                        </p>
                      ) : null}
                    </Field>
                  ) : null}
                </div>
                <Field data-invalid={Boolean(errors.emergencyPhone) || undefined}>
                  <FieldLabel htmlFor="emergencyPhone">Phone number</FieldLabel>
                  <InputGroup>
                    <InputGroupAddon>
                      <Phone />
                    </InputGroupAddon>
                    <InputGroupInput
                      id="emergencyPhone"
                      value={emergencyPhone}
                      onChange={(e) => setEmergencyPhone(e.target.value)}
                      placeholder="10-digit mobile"
                      autoComplete="tel"
                      inputMode="numeric"
                      aria-invalid={Boolean(errors.emergencyPhone)}
                      disabled={busy}
                    />
                  </InputGroup>
                  {errors.emergencyPhone ? (
                    <p className="text-sm text-destructive">{errors.emergencyPhone}</p>
                  ) : null}
                </Field>
              </FieldSet>
              {policyRequired ? (
                <Field data-invalid={Boolean(errors.policy) || undefined}>
                  <label className="flex items-start gap-3 text-sm leading-snug">
                    <Checkbox
                      id="policy"
                      checked={agreedToPolicy}
                      onCheckedChange={(value) => setAgreedToPolicy(value === true)}
                      className="mt-0.5"
                      aria-invalid={Boolean(errors.policy)}
                      disabled={busy}
                    />
                    <span>
                      <PolicyAgreementLabel
                        message={policy.data?.message}
                        label={policy.data?.label}
                        url={policyUrl}
                      />
                    </span>
                  </label>
                  {errors.policy ? (
                    <p className="text-sm text-destructive">{errors.policy}</p>
                  ) : null}
                </Field>
              ) : null}
            </FieldGroup>
            {mismatch ? <Alert variant="destructive">Passwords do not match.</Alert> : null}
            <Button type="submit" size="lg" disabled={busy || !specsReady}>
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
