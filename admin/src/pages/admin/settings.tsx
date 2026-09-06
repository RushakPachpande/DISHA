import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Pencil, Plus, ShieldOff, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError, assetUrl } from '@/lib/api';
import { adminLocationErrorMessage, requestAdminLocationFix } from '@/lib/admin-geolocation';
import { useAuth } from '@/hooks/use-auth';
import { isSuperAdmin } from '@/lib/auth-utils';
import { useProgramScope } from '@/hooks/use-program-scope';
import { cn } from '@/lib/utils';

type PolicySourceType = 'FILE' | 'URL';

type CampusLocation = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  sortOrder: number;
};

type Settings = {
  genericFallbackEnabled: boolean;
  genericVideoFilename: string;
  defaultGroupCapacity: number;
  attendanceLocationEnabled: boolean;
  campusLatitude: number;
  campusLongitude: number;
  geofenceRadiusMeters: number;
  registrationPolicyEnabled: boolean;
  registrationPolicyFilename: string | null;
  registrationPolicyLabel: string;
  registrationPolicyMessage: string | null;
  registrationPolicySourceType: PolicySourceType;
  registrationPolicySourceUrl: string | null;
  studentLeaderboardEnabled: boolean;
  studentIndividualLeaderboardEnabled: boolean;
  studentIndividualTodayEnabled: boolean;
  studentIndividualOverallEnabled: boolean;
  studentGroupLeaderboardEnabled: boolean;
  studentGroupTodayEnabled: boolean;
  studentGroupOverallEnabled: boolean;
  nonAdminLoginsFrozen: boolean;
  multiDeviceMaster: boolean;
  multiDeviceStudent: boolean;
  multiDeviceMentor: boolean;
  multiDeviceAdmin: boolean;
  inductionStartDate: string | null;
  inductionEndDate: string | null;
};

const DEFAULT_POLICY_LABEL = 'Terms & Conditions';
const DEFAULT_POLICY_MESSAGE = 'I have read and agree to the Terms & Conditions';
const POLICY_LINK_CLASS = 'font-medium text-primary underline-offset-4 hover:underline';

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

function PolicyPreviewLabel({
  message,
  label,
  href,
}: {
  message: string | null;
  label: string;
  href: string | null;
}) {
  return (
    <span>
      {agreementParts(message, label).map((part, index) =>
        part.type === 'link' ? (
          href ? (
            <a
              key={index}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className={POLICY_LINK_CLASS}
            >
              {part.value}
            </a>
          ) : (
            <span key={index} className={POLICY_LINK_CLASS}>
              {part.value}
            </span>
          )
        ) : (
          <span key={index}>{part.value}</span>
        ),
      )}
    </span>
  );
}

function policyDocumentHref(form: SettingsForm) {
  if (form.registrationPolicySourceType === 'URL') {
    const raw = form.registrationPolicySourceUrl?.trim() ?? '';
    return raw.startsWith('http://') || raw.startsWith('https://') ? raw : null;
  }
  if (!form.registrationPolicyFilename) return null;
  return assetUrl(`/api/public/policies/${encodeURIComponent(form.registrationPolicyFilename)}`);
}

function policySourceReady(form: SettingsForm) {
  if (form.registrationPolicySourceType === 'URL') {
    return Boolean(form.registrationPolicySourceUrl?.trim());
  }
  return Boolean(form.registrationPolicyFilename);
}

function isHttpUrl(raw: string) {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

type SettingsForm = Omit<Settings, 'campusLatitude' | 'campusLongitude'> & {
  campusLatitude: string;
  campusLongitude: string;
};

function toForm(settings: Settings): SettingsForm {
  return {
    ...settings,
    campusLatitude: String(settings.campusLatitude),
    campusLongitude: String(settings.campusLongitude),
    registrationPolicyLabel: settings.registrationPolicyLabel || DEFAULT_POLICY_LABEL,
    registrationPolicySourceType: settings.registrationPolicySourceType ?? 'FILE',
    registrationPolicySourceUrl: settings.registrationPolicySourceUrl ?? null,
    studentLeaderboardEnabled: settings.studentLeaderboardEnabled ?? true,
    studentIndividualLeaderboardEnabled: settings.studentIndividualLeaderboardEnabled ?? true,
    studentIndividualTodayEnabled: settings.studentIndividualTodayEnabled ?? true,
    studentIndividualOverallEnabled: settings.studentIndividualOverallEnabled ?? true,
    studentGroupLeaderboardEnabled: settings.studentGroupLeaderboardEnabled ?? true,
    studentGroupTodayEnabled: settings.studentGroupTodayEnabled ?? true,
    studentGroupOverallEnabled: settings.studentGroupOverallEnabled ?? true,
    nonAdminLoginsFrozen: settings.nonAdminLoginsFrozen ?? false,
    multiDeviceMaster: settings.multiDeviceMaster ?? false,
    multiDeviceStudent: settings.multiDeviceStudent ?? false,
    multiDeviceMentor: settings.multiDeviceMentor ?? false,
    multiDeviceAdmin: settings.multiDeviceAdmin ?? false,
    inductionStartDate: settings.inductionStartDate ?? null,
    inductionEndDate: settings.inductionEndDate ?? null,
  };
}

export function SettingsPage() {
  const qc = useQueryClient();
  const { user, replaceAccessToken } = useAuth();
  const { scope, scopeLabel } = useProgramScope();
  const superAdmin = isSuperAdmin(user?.role);
  const [saving, setSaving] = useState(false);
  const [uploadingPolicy, setUploadingPolicy] = useState(false);
  const [signOutTarget, setSignOutTarget] = useState<'student' | 'mentor' | 'admin' | 'all' | null>(
    null,
  );
  const [freezeLogins, setFreezeLogins] = useState(false);
  const [signOutPassword, setSignOutPassword] = useState('');
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [presetId, setPresetId] = useState<string>('');
  const [presetEditor, setPresetEditor] = useState<{
    id?: string;
    name: string;
    latitude: string;
    longitude: string;
  } | null>(null);
  const [presetSaving, setPresetSaving] = useState(false);
  const [presetDeleteId, setPresetDeleteId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['settings', scope?.collegeId, scope?.courseId],
    queryFn: () => api<{ settings: Settings }>('/api/admin/settings'),
    enabled: Boolean(scope?.courseId),
  });
  const locationsQ = useQuery({
    queryKey: ['campus-locations'],
    queryFn: () => api<{ locations: CampusLocation[] }>('/api/admin/campus-locations'),
  });
  const [form, setForm] = useState<SettingsForm | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  useEffect(() => {
    setForm(null);
    setSavedSnapshot(null);
    setPresetId('');
  }, [scope?.courseId]);
  useEffect(() => {
    if (q.data) {
      const next = toForm(q.data.settings);
      setForm(next);
      setSavedSnapshot(JSON.stringify(next));
    }
  }, [q.data]);

  const dirty = useMemo(() => {
    if (!form || savedSnapshot == null) return false;
    return JSON.stringify(form) !== savedSnapshot;
  }, [form, savedSnapshot]);

  const locations = locationsQ.data?.locations ?? [];

  if (!form) {
    return (
      <PageShell>
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      </PageShell>
    );
  }

  function set<K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function fillCurrentLocation(target: 'settings' | 'preset') {
    setLocating(true);
    try {
      const result = await requestAdminLocationFix();
      if (result.status !== 'granted') {
        toast.error(adminLocationErrorMessage(result.status));
        return;
      }
      const lat = String(result.position.latitude);
      const lng = String(result.position.longitude);
      if (target === 'settings') {
        set('campusLatitude', lat);
        set('campusLongitude', lng);
        setPresetId('');
        toast.success('Current coordinates filled');
      } else if (presetEditor) {
        setPresetEditor({ ...presetEditor, latitude: lat, longitude: lng });
        toast.success('Current coordinates filled');
      }
    } finally {
      setLocating(false);
    }
  }

  async function savePreset() {
    if (!presetEditor) return;
    const latitude = Number(presetEditor.latitude.trim());
    const longitude = Number(presetEditor.longitude.trim());
    if (!presetEditor.name.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      toast.error('Enter a name and valid coordinates');
      return;
    }
    setPresetSaving(true);
    try {
      if (presetEditor.id) {
        await api(`/api/admin/campus-locations/${presetEditor.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: presetEditor.name.trim(), latitude, longitude }),
        });
        toast.success('Location updated');
      } else {
        await api('/api/admin/campus-locations', {
          method: 'POST',
          body: JSON.stringify({ name: presetEditor.name.trim(), latitude, longitude }),
        });
        toast.success('Location added');
      }
      setPresetEditor(null);
      await qc.invalidateQueries({ queryKey: ['campus-locations'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save location');
    } finally {
      setPresetSaving(false);
    }
  }

  async function deletePreset() {
    if (!presetDeleteId) return;
    setPresetSaving(true);
    try {
      await api(`/api/admin/campus-locations/${presetDeleteId}`, { method: 'DELETE' });
      toast.success('Location deleted');
      setPresetDeleteId(null);
      await qc.invalidateQueries({ queryKey: ['campus-locations'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete location');
    } finally {
      setPresetSaving(false);
    }
  }

  async function saveSettings() {
    if (!form) return;
    setSaving(true);
    try {
      const campusLatitude = Number(form.campusLatitude.trim());
      const campusLongitude = Number(form.campusLongitude.trim());
      if (!Number.isFinite(campusLatitude) || !Number.isFinite(campusLongitude)) {
        toast.error('Enter valid campus latitude and longitude');
        return;
      }
      const policyUrl = form.registrationPolicySourceUrl?.trim() ?? '';
      if (form.registrationPolicySourceType === 'URL' && policyUrl && !isHttpUrl(policyUrl)) {
        toast.error('Enter a valid http or https URL');
        return;
      }
      if (!form.registrationPolicyLabel.trim()) {
        toast.error('Enter highlight text for Terms & Conditions');
        return;
      }
      const start = form.inductionStartDate || null;
      const end = form.inductionEndDate || null;
      if ((start && !end) || (!start && end)) {
        toast.error('Set both induction start and end dates, or clear both');
        return;
      }
      if (start && end && start > end) {
        toast.error('Induction start date must be on or before the end date');
        return;
      }
      const nextForm: SettingsForm = {
        ...form,
        campusLatitude: String(campusLatitude),
        campusLongitude: String(campusLongitude),
        registrationPolicyLabel: form.registrationPolicyLabel.trim(),
        registrationPolicySourceUrl: policyUrl || null,
        inductionStartDate: start,
        inductionEndDate: end,
      };
      const saved = await api<{ settings: Settings; signedOutRoles?: string[] }>(
        '/api/admin/settings',
        {
          method: 'PUT',
          body: JSON.stringify({
            ...form,
            campusLatitude,
            campusLongitude,
            registrationPolicyLabel: nextForm.registrationPolicyLabel,
            registrationPolicySourceUrl: nextForm.registrationPolicySourceUrl,
            inductionStartDate: start,
            inductionEndDate: end,
          }),
        },
      );
      setForm(nextForm);
      setSavedSnapshot(JSON.stringify(nextForm));
      await qc.invalidateQueries({ queryKey: ['settings'] });
      await qc.invalidateQueries({ queryKey: ['program-window'] });
      toast.success('Settings saved');
      if (saved.signedOutRoles && saved.signedOutRoles.length > 0) {
        toast.message(
          `Session policy changed — signed out: ${saved.signedOutRoles.join(', ')} for this course.`,
        );
      }
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not save. Check the form and try again.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageShell className={cn(dirty && 'pb-24')}>
        <PageHeader
          title="Settings"
          description={
            scopeLabel
              ? `Course settings for ${scopeLabel}. Induction dates, campus geofence, group defaults, student leaderboard, and terms and conditions apply to this course only.`
              : 'Induction dates, campus geofence, group defaults, student leaderboard, and terms and conditions for the selected course.'
          }
        />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Card className="md:col-span-2 xl:col-span-3">
            <CardHeader>
              <CardTitle>Induction period</CardTitle>
              <CardDescription>
                Locks custom date filters on Dashboard and Reports to this range. Leave both blank
                to allow the last 92 days.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup className="gap-4 sm:flex-row">
                <Field className="sm:max-w-xs">
                  <FieldLabel htmlFor="induction-start">Start date</FieldLabel>
                  <Input
                    id="induction-start"
                    type="date"
                    value={form.inductionStartDate ?? ''}
                    onChange={(e) => set('inductionStartDate', e.target.value || null)}
                  />
                </Field>
                <Field className="sm:max-w-xs">
                  <FieldLabel htmlFor="induction-end">End date</FieldLabel>
                  <Input
                    id="induction-end"
                    type="date"
                    value={form.inductionEndDate ?? ''}
                    onChange={(e) => set('inductionEndDate', e.target.value || null)}
                  />
                </Field>
              </FieldGroup>
            </CardContent>
          </Card>
          <Card className="md:col-span-2 xl:col-span-3">
            <CardHeader>
              <CardTitle>Sessions</CardTitle>
              <CardDescription>
                Program-scoped session policy for {scopeLabel ?? 'this course'}. Both the master
                toggle and a role toggle must be ON for that role to allow multi-device logins.
                Saving session toggles or freeze signs out affected roles. Super admins and chairmen
                are not included in program sign-out.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <Field orientation="horizontal" className="items-start sm:items-center">
                <div className="min-w-0 flex-1">
                  <FieldLabel>Non-admin logins frozen</FieldLabel>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Students and mentors for this course cannot sign in while this is on. Save
                    settings to apply (signs students out).
                  </p>
                </div>
                <Switch
                  checked={form.nonAdminLoginsFrozen}
                  onCheckedChange={(value) => set('nonAdminLoginsFrozen', value)}
                />
              </Field>
              <div className="flex flex-col gap-4 border-t pt-4">
                <p className="text-sm text-muted-foreground">
                  Multi-device: both master and the role toggle must be ON. When OFF, a new login
                  ends that user’s other sessions.
                </p>
                <Field orientation="horizontal" className="items-start sm:items-center">
                  <div className="min-w-0 flex-1">
                    <FieldLabel>Master: allow multi-device sessions</FieldLabel>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Gate for all roles below. Save signs out students, mentors, and course admins
                      for this course.
                    </p>
                  </div>
                  <Switch
                    checked={form.multiDeviceMaster}
                    onCheckedChange={(value) => set('multiDeviceMaster', value)}
                  />
                </Field>
                <Field orientation="horizontal" className="items-start sm:items-center">
                  <div className="min-w-0 flex-1">
                    <FieldLabel>Students can use multiple devices</FieldLabel>
                  </div>
                  <Switch
                    checked={form.multiDeviceStudent}
                    onCheckedChange={(value) => set('multiDeviceStudent', value)}
                    disabled={!form.multiDeviceMaster}
                  />
                </Field>
                <Field orientation="horizontal" className="items-start sm:items-center">
                  <div className="min-w-0 flex-1">
                    <FieldLabel>Mentors can use multiple devices</FieldLabel>
                  </div>
                  <Switch
                    checked={form.multiDeviceMentor}
                    onCheckedChange={(value) => set('multiDeviceMentor', value)}
                    disabled={!form.multiDeviceMaster}
                  />
                </Field>
                <Field orientation="horizontal" className="items-start sm:items-center">
                  <div className="min-w-0 flex-1">
                    <FieldLabel>Course admins can use multiple devices</FieldLabel>
                  </div>
                  <Switch
                    checked={form.multiDeviceAdmin}
                    onCheckedChange={(value) => set('multiDeviceAdmin', value)}
                    disabled={!form.multiDeviceMaster}
                  />
                </Field>
              </div>
              <div className="flex flex-col gap-3 border-t pt-4">
                <div className="min-w-0">
                  <p className="font-medium">Sign out by role</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Ends all sessions for that role in this course only
                    {scopeLabel ? ` (${scopeLabel})` : ''}. Requires your admin password.
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {(
                    [
                      { role: 'student' as const, label: 'Sign out students' },
                      { role: 'mentor' as const, label: 'Sign out mentors' },
                      { role: 'admin' as const, label: 'Sign out course admins' },
                      { role: 'all' as const, label: 'Sign out all in this course' },
                    ] as const
                  ).map((item) => (
                    <Button
                      key={item.role}
                      type="button"
                      variant="destructive"
                      className="h-11 w-full shrink-0 sm:h-9 sm:w-auto"
                      onClick={() => {
                        setFreezeLogins(form.nonAdminLoginsFrozen);
                        setSignOutPassword('');
                        setSignOutTarget(item.role);
                      }}
                    >
                      <ShieldOff className="size-4" />
                      {item.label}
                    </Button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Campus</CardTitle>
              <CardDescription>
                Geofence for this course only. Set coordinates for where this course’s induction
                runs; other courses keep their own campus location. When locations match, set the
                same coordinates on each course.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup className="gap-4">
                <Field orientation="horizontal">
                  <FieldLabel>Enforce geofence</FieldLabel>
                  <Switch
                    checked={form.attendanceLocationEnabled}
                    onCheckedChange={(v) => set('attendanceLocationEnabled', v)}
                  />
                </Field>
                <Field>
                  <FieldLabel>Choose location</FieldLabel>
                  <Select
                    value={presetId || undefined}
                    onValueChange={(id) => {
                      setPresetId(id);
                      const loc = locations.find((l) => l.id === id);
                      if (!loc) return;
                      set('campusLatitude', String(loc.latitude));
                      set('campusLongitude', String(loc.longitude));
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Choose location…" />
                    </SelectTrigger>
                    <SelectContent>
                      {locations.map((loc) => (
                        <SelectItem key={loc.id} value={loc.id}>
                          {loc.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>Campus latitude</FieldLabel>
                    <Input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={form.campusLatitude}
                      onChange={(e) => {
                        setPresetId('');
                        set('campusLatitude', e.target.value);
                      }}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Campus longitude</FieldLabel>
                    <Input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={form.campusLongitude}
                      onChange={(e) => {
                        setPresetId('');
                        set('campusLongitude', e.target.value);
                      }}
                    />
                  </Field>
                  <Field className="sm:col-span-2">
                    <FieldLabel>Radius (m)</FieldLabel>
                    <Input
                      type="number"
                      value={form.geofenceRadiusMeters}
                      onChange={(e) => set('geofenceRadiusMeters', Number(e.target.value))}
                    />
                  </Field>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={locating}
                  onClick={() => void fillCurrentLocation('settings')}
                >
                  {locating ? <Spinner className="size-4" /> : <MapPin className="size-4" />}
                  Use current location
                </Button>
              </FieldGroup>
            </CardContent>
          </Card>
          {superAdmin ? (
            <Card>
              <CardHeader>
                <CardTitle>Campus location presets</CardTitle>
                <CardDescription>
                  Global catalog for all courses. Course admins can pick a preset on the Campus card
                  above.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  {locations.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No presets yet.</p>
                  ) : (
                    locations.map((loc) => (
                      <div
                        key={loc.id}
                        className="flex items-start justify-between gap-3 rounded-lg border border-border/70 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{loc.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {loc.latitude}, {loc.longitude}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-row-reverse justify-end gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            aria-label={`Edit ${loc.name}`}
                            onClick={() =>
                              setPresetEditor({
                                id: loc.id,
                                name: loc.name,
                                latitude: String(loc.latitude),
                                longitude: String(loc.longitude),
                              })
                            }
                          >
                            <Pencil className="size-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="destructive"
                            aria-label={`Delete ${loc.name}`}
                            onClick={() => setPresetDeleteId(loc.id)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                {presetEditor ? (
                  <FieldGroup className="gap-3 rounded-lg border border-border/70 p-3">
                    <Field>
                      <FieldLabel>Name</FieldLabel>
                      <Input
                        value={presetEditor.name}
                        onChange={(e) => setPresetEditor({ ...presetEditor, name: e.target.value })}
                        placeholder="e.g. Main campus"
                      />
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field>
                        <FieldLabel>Latitude</FieldLabel>
                        <Input
                          value={presetEditor.latitude}
                          onChange={(e) =>
                            setPresetEditor({ ...presetEditor, latitude: e.target.value })
                          }
                          inputMode="decimal"
                        />
                      </Field>
                      <Field>
                        <FieldLabel>Longitude</FieldLabel>
                        <Input
                          value={presetEditor.longitude}
                          onChange={(e) =>
                            setPresetEditor({ ...presetEditor, longitude: e.target.value })
                          }
                          inputMode="decimal"
                        />
                      </Field>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={locating}
                        onClick={() => void fillCurrentLocation('preset')}
                      >
                        {locating ? <Spinner className="size-4" /> : <MapPin className="size-4" />}
                        Use current location
                      </Button>
                      <Button
                        type="button"
                        disabled={presetSaving}
                        onClick={() => void savePreset()}
                      >
                        {presetSaving ? <Spinner className="size-4" /> : null}
                        {presetEditor.id ? 'Save' : 'Add'}
                      </Button>
                      <Button type="button" variant="ghost" onClick={() => setPresetEditor(null)}>
                        Cancel
                      </Button>
                    </div>
                  </FieldGroup>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPresetEditor({ name: '', latitude: '', longitude: '' })}
                  >
                    <Plus className="size-4" />
                    Add location
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : null}
          <Card className="md:col-span-2 xl:col-span-1">
            <CardHeader>
              <CardTitle>Groups</CardTitle>
              <CardDescription>Default capacity for newly created groups.</CardDescription>
            </CardHeader>
            <CardContent>
              <Field>
                <FieldLabel>Default group capacity</FieldLabel>
                <Input
                  type="number"
                  value={form.defaultGroupCapacity}
                  onChange={(e) => set('defaultGroupCapacity', Number(e.target.value))}
                />
              </Field>
            </CardContent>
          </Card>
          <Card className="md:col-span-2 xl:col-span-1">
            <CardHeader>
              <CardTitle>Student portal leaderboard</CardTitle>
              <CardDescription>
                Controls the Ranks page and Group board in the student app. Admin leaderboards are
                unchanged.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup className="gap-4">
                <Field orientation="horizontal">
                  <FieldLabel>Show Ranks page</FieldLabel>
                  <Switch
                    checked={form.studentLeaderboardEnabled}
                    onCheckedChange={(v) => set('studentLeaderboardEnabled', v)}
                  />
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel>Show Individual Leaderboard</FieldLabel>
                  <Switch
                    checked={form.studentIndividualLeaderboardEnabled}
                    disabled={!form.studentLeaderboardEnabled}
                    onCheckedChange={(v) => {
                      set('studentIndividualLeaderboardEnabled', v);
                      if (!v) {
                        set('studentIndividualTodayEnabled', false);
                        set('studentIndividualOverallEnabled', false);
                      } else if (
                        !form.studentIndividualTodayEnabled &&
                        !form.studentIndividualOverallEnabled
                      ) {
                        set('studentIndividualTodayEnabled', true);
                        set('studentIndividualOverallEnabled', true);
                      }
                    }}
                  />
                </Field>
                <Field orientation="horizontal" className="pl-4">
                  <FieldLabel>Show Today in Individual</FieldLabel>
                  <Switch
                    checked={form.studentIndividualTodayEnabled}
                    disabled={
                      !form.studentLeaderboardEnabled || !form.studentIndividualLeaderboardEnabled
                    }
                    onCheckedChange={(v) => {
                      set('studentIndividualTodayEnabled', v);
                      if (!v && !form.studentIndividualOverallEnabled) {
                        set('studentIndividualLeaderboardEnabled', false);
                      }
                    }}
                  />
                </Field>
                <Field orientation="horizontal" className="pl-4">
                  <FieldLabel>Show Overall in Individual</FieldLabel>
                  <Switch
                    checked={form.studentIndividualOverallEnabled}
                    disabled={
                      !form.studentLeaderboardEnabled || !form.studentIndividualLeaderboardEnabled
                    }
                    onCheckedChange={(v) => {
                      set('studentIndividualOverallEnabled', v);
                      if (!v && !form.studentIndividualTodayEnabled) {
                        set('studentIndividualLeaderboardEnabled', false);
                      }
                    }}
                  />
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel>Show Group Leaderboard</FieldLabel>
                  <Switch
                    checked={form.studentGroupLeaderboardEnabled}
                    disabled={!form.studentLeaderboardEnabled}
                    onCheckedChange={(v) => {
                      set('studentGroupLeaderboardEnabled', v);
                      if (!v) {
                        set('studentGroupTodayEnabled', false);
                        set('studentGroupOverallEnabled', false);
                      } else if (
                        !form.studentGroupTodayEnabled &&
                        !form.studentGroupOverallEnabled
                      ) {
                        set('studentGroupTodayEnabled', true);
                        set('studentGroupOverallEnabled', true);
                      }
                    }}
                  />
                </Field>
                <Field orientation="horizontal" className="pl-4">
                  <FieldLabel>Show Today in Group</FieldLabel>
                  <Switch
                    checked={form.studentGroupTodayEnabled}
                    disabled={
                      !form.studentLeaderboardEnabled || !form.studentGroupLeaderboardEnabled
                    }
                    onCheckedChange={(v) => {
                      set('studentGroupTodayEnabled', v);
                      if (!v && !form.studentGroupOverallEnabled) {
                        set('studentGroupLeaderboardEnabled', false);
                      }
                    }}
                  />
                </Field>
                <Field orientation="horizontal" className="pl-4">
                  <FieldLabel>Show Overall in Group</FieldLabel>
                  <Switch
                    checked={form.studentGroupOverallEnabled}
                    disabled={
                      !form.studentLeaderboardEnabled || !form.studentGroupLeaderboardEnabled
                    }
                    onCheckedChange={(v) => {
                      set('studentGroupOverallEnabled', v);
                      if (!v && !form.studentGroupTodayEnabled) {
                        set('studentGroupLeaderboardEnabled', false);
                      }
                    }}
                  />
                </Field>
              </FieldGroup>
            </CardContent>
          </Card>
          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle>Terms & Conditions</CardTitle>
              <CardDescription>Students must agree before creating an account.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup className="gap-4">
                <Field orientation="horizontal">
                  <FieldLabel>Require agreement</FieldLabel>
                  <Switch
                    checked={form.registrationPolicyEnabled}
                    onCheckedChange={(v) => set('registrationPolicyEnabled', v)}
                  />
                </Field>
                <Field>
                  <FieldLabel>Agreement text</FieldLabel>
                  <Textarea
                    value={form.registrationPolicyMessage ?? ''}
                    onChange={(e) => set('registrationPolicyMessage', e.target.value || null)}
                    placeholder={DEFAULT_POLICY_MESSAGE}
                    rows={3}
                  />
                  <p className="text-sm text-muted-foreground">
                    Leave blank for the default sentence.
                  </p>
                </Field>
                <Field>
                  <FieldLabel>Highlight text</FieldLabel>
                  <Input
                    value={form.registrationPolicyLabel}
                    onChange={(e) => set('registrationPolicyLabel', e.target.value)}
                    placeholder={DEFAULT_POLICY_LABEL}
                  />
                  <p className="text-sm text-muted-foreground">
                    These words become the clickable link. They should appear in the agreement text.
                  </p>
                </Field>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-2 text-xs font-medium text-muted-foreground">Student preview</p>
                  <label className="flex items-start gap-3 text-sm leading-snug">
                    <Checkbox checked className="pointer-events-none mt-0.5" tabIndex={-1} />
                    <PolicyPreviewLabel
                      message={form.registrationPolicyMessage}
                      label={form.registrationPolicyLabel}
                      href={policyDocumentHref(form)}
                    />
                  </label>
                </div>
                <Field>
                  <FieldLabel>Document source</FieldLabel>
                  <RadioGroup
                    className="flex flex-row gap-4"
                    value={form.registrationPolicySourceType}
                    onValueChange={(value) =>
                      set('registrationPolicySourceType', value as PolicySourceType)
                    }
                  >
                    <label className="flex items-center gap-2 text-sm">
                      <RadioGroupItem value="FILE" id="policy-src-file" />
                      Upload PDF
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <RadioGroupItem value="URL" id="policy-src-url" />
                      External link
                    </label>
                  </RadioGroup>
                </Field>
                {form.registrationPolicySourceType === 'FILE' ? (
                  <Field>
                    <FieldLabel>Policy PDF</FieldLabel>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        type="file"
                        accept="application/pdf,.pdf"
                        disabled={uploadingPolicy}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setUploadingPolicy(true);
                          try {
                            const body = new FormData();
                            body.append('file', file);
                            const res = await api<{ settings: Settings; filename: string }>(
                              '/api/admin/settings/policy',
                              { method: 'POST', body },
                            );
                            setForm((prev) => {
                              if (!prev) return prev;
                              const next = {
                                ...prev,
                                registrationPolicyFilename: res.settings.registrationPolicyFilename,
                                registrationPolicySourceType:
                                  res.settings.registrationPolicySourceType,
                              };
                              setSavedSnapshot(JSON.stringify(next));
                              return next;
                            });
                            await qc.invalidateQueries({ queryKey: ['settings'] });
                            toast.success('Policy PDF uploaded');
                          } catch (err) {
                            toast.error(
                              err instanceof ApiError
                                ? err.message
                                : 'Could not upload the file. Check the file type and size, then try again.',
                            );
                          } finally {
                            setUploadingPolicy(false);
                          }
                        }}
                      />
                      {uploadingPolicy ? <Spinner /> : null}
                    </div>
                    {form.registrationPolicyFilename ? (
                      <p className="text-sm text-muted-foreground">
                        Current file:{' '}
                        <a
                          href={
                            assetUrl(
                              `/api/public/policies/${encodeURIComponent(form.registrationPolicyFilename)}`,
                            ) ?? '#'
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className={POLICY_LINK_CLASS}
                        >
                          {form.registrationPolicyFilename}
                        </a>
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground">No PDF uploaded yet.</p>
                    )}
                  </Field>
                ) : (
                  <Field>
                    <FieldLabel>Document URL</FieldLabel>
                    <Input
                      type="url"
                      inputMode="url"
                      autoComplete="off"
                      placeholder="https://example.com/terms.pdf"
                      value={form.registrationPolicySourceUrl ?? ''}
                      onChange={(e) => set('registrationPolicySourceUrl', e.target.value || null)}
                    />
                    {policyDocumentHref(form) ? (
                      <p className="text-sm text-muted-foreground">
                        <a
                          href={policyDocumentHref(form) ?? '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={POLICY_LINK_CLASS}
                        >
                          Open link
                        </a>
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Paste an http or https link to the terms document.
                      </p>
                    )}
                  </Field>
                )}
                {form.registrationPolicyEnabled && !policySourceReady(form) ? (
                  <p className="text-sm text-destructive">
                    Agreement is required, but no document is attached yet. Students will see the
                    checkbox without a clickable link.
                  </p>
                ) : null}
              </FieldGroup>
            </CardContent>
          </Card>
        </div>
        <ConfirmDialog
          open={Boolean(presetDeleteId)}
          onOpenChange={(open) => {
            if (!open) setPresetDeleteId(null);
          }}
          title="Delete campus location?"
          variant="destructive"
          confirmLabel="Delete"
          loading={presetSaving}
          description="Courses that already used these coordinates keep their saved lat/lng. Only the preset list entry is removed."
          onConfirm={() => void deletePreset()}
        />
        <ConfirmDialog
          open={Boolean(signOutTarget)}
          onOpenChange={(open) => {
            if (!open) {
              setSignOutTarget(null);
              setSignOutPassword('');
              setFreezeLogins(false);
            }
          }}
          title={
            signOutTarget === 'all'
              ? scopeLabel
                ? `Sign out everyone in ${scopeLabel}?`
                : 'Sign out everyone in this course?'
              : signOutTarget === 'student'
                ? 'Sign out all students?'
                : signOutTarget === 'mentor'
                  ? 'Sign out all mentors?'
                  : 'Sign out all course admins?'
          }
          variant="destructive"
          confirmLabel={
            signOutTarget === 'all'
              ? 'Sign out all'
              : signOutTarget === 'student'
                ? 'Sign out students'
                : signOutTarget === 'mentor'
                  ? 'Sign out mentors'
                  : 'Sign out course admins'
          }
          loading={signOutBusy}
          requirePassword
          passwordLabel="Your admin password"
          passwordPlaceholder="Enter your admin password"
          password={signOutPassword}
          onPasswordChange={setSignOutPassword}
          description={
            <span className="flex flex-col gap-3">
              <span>
                {signOutTarget === 'all'
                  ? 'Ends sessions for students, mentors, and course admins in this program. Your other devices are signed out too — only this device stays active. Super admins and chairmen are not affected.'
                  : signOutTarget === 'student'
                    ? 'Ends all student sessions for this course only. Mentors and admins stay signed in.'
                    : signOutTarget === 'mentor'
                      ? 'Ends all mentor sessions for this course only. Students and admins stay signed in.'
                      : 'Ends sessions for other course admins assigned to this course. You stay signed in. Super admins and chairmen are not affected.'}
              </span>
              {signOutTarget === 'all' ? (
                <label className="flex items-start gap-2 text-sm font-normal text-current">
                  <Checkbox
                    checked={freezeLogins}
                    onCheckedChange={(checked) => setFreezeLogins(checked === true)}
                    className="mt-0.5"
                  />
                  <span>
                    Also freeze further logins for this course. Students and mentors cannot sign in
                    until an admin turns the freeze off on this page. Administrators can always sign
                    in.
                  </span>
                </label>
              ) : null}
            </span>
          }
          onConfirm={async () => {
            if (!signOutPassword.trim() || !signOutTarget) return;
            setSignOutBusy(true);
            try {
              const data = await api<{
                ok: boolean;
                freezeLogins: boolean;
                role: string;
                token?: string;
              }>('/api/admin/emergency/sign-out-role', {
                method: 'POST',
                body: JSON.stringify({
                  role: signOutTarget,
                  password: signOutPassword,
                  ...(signOutTarget === 'all' ? { freezeLogins } : {}),
                }),
              });
              if (data.token) replaceAccessToken(data.token);
              const labels: Record<string, string> = {
                student: 'Students were signed out for this course.',
                mentor: 'Mentors were signed out for this course.',
                admin: 'Other course admins were signed out for this course.',
                all: freezeLogins
                  ? 'Everyone else in this course was signed out (including your other devices). Non-admin logins are frozen.'
                  : 'Everyone else in this course was signed out, including your other devices.',
              };
              toast.success(labels[signOutTarget] ?? 'Signed out.');
              setSignOutTarget(null);
              setSignOutPassword('');
              setFreezeLogins(false);
              if (data.freezeLogins) {
                setForm((prev) => {
                  if (!prev) return prev;
                  const next = { ...prev, nonAdminLoginsFrozen: true };
                  setSavedSnapshot(JSON.stringify(next));
                  return next;
                });
                await qc.invalidateQueries({ queryKey: ['settings'] });
              }
            } catch (err) {
              toast.error(err instanceof ApiError ? err.message : 'Could not sign out');
            } finally {
              setSignOutBusy(false);
            }
          }}
        />
      </PageShell>
      {dirty
        ? createPortal(
            <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <div className="pointer-events-auto flex w-full max-w-lg items-center justify-between gap-3 rounded-xl border bg-background/95 px-4 py-3 shadow-lg backdrop-blur supports-backdrop-filter:bg-background/80">
                <p className="text-sm text-muted-foreground">Unsaved changes</p>
                <Button size="lg" disabled={saving} onClick={() => void saveSettings()}>
                  {saving ? <Spinner data-icon="inline-start" /> : null}
                  Save changes
                </Button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
