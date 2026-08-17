import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError, assetUrl } from '@/lib/api';

type Settings = {
  chairmanVideoEnabled: boolean;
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
};

type SettingsForm = Omit<Settings, 'campusLatitude' | 'campusLongitude'> & {
  campusLatitude: string;
  campusLongitude: string;
};

function toForm(settings: Settings): SettingsForm {
  return {
    ...settings,
    campusLatitude: String(settings.campusLatitude),
    campusLongitude: String(settings.campusLongitude),
  };
}

export function SettingsPage() {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [uploadingPolicy, setUploadingPolicy] = useState(false);
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<{ settings: Settings }>('/api/admin/settings') });
  const files = useQuery({
    queryKey: ['chairman-files'],
    queryFn: () => api<{ files: string[] }>('/api/chairman/files'),
  });
  const [form, setForm] = useState<SettingsForm | null>(null);
  useEffect(() => {
    if (q.data) setForm(toForm(q.data.settings));
  }, [q.data]);

  if (!form) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      </div>
    );
  }

  function set<K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  const videoFiles = files.data?.files ?? [];
  const genericOptions =
    form.genericVideoFilename && !videoFiles.includes(form.genericVideoFilename)
      ? [form.genericVideoFilename, ...videoFiles]
      : videoFiles;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Settings" description="Campus geofence, group defaults, registration policy, and chairman video fallback." />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Video</CardTitle>
            <CardDescription>Chairman welcome playback.</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup className="gap-4">
              <Field orientation="horizontal">
                <FieldLabel>Chairman video enabled</FieldLabel>
                <Switch checked={form.chairmanVideoEnabled} onCheckedChange={(v) => set('chairmanVideoEnabled', v)} />
              </Field>
              <Field orientation="horizontal">
                <FieldLabel>Generic video fallback</FieldLabel>
                <Switch checked={form.genericFallbackEnabled} onCheckedChange={(v) => set('genericFallbackEnabled', v)} />
              </Field>
              <Field>
                <FieldLabel>Generic video filename</FieldLabel>
                <Select value={form.genericVideoFilename || undefined} onValueChange={(value) => set('genericVideoFilename', value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select fallback video" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {genericOptions.map((file) => (
                        <SelectItem key={file} value={file}>
                          {file}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Campus</CardTitle>
            <CardDescription>Geofence used when students scan attendance.</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup className="gap-4">
              <Field orientation="horizontal">
                <FieldLabel>Enforce geofence</FieldLabel>
                <Switch checked={form.attendanceLocationEnabled} onCheckedChange={(v) => set('attendanceLocationEnabled', v)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Campus latitude</FieldLabel>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={form.campusLatitude}
                    onChange={(e) => set('campusLatitude', e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel>Campus longitude</FieldLabel>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={form.campusLongitude}
                    onChange={(e) => set('campusLongitude', e.target.value)}
                  />
                </Field>
                <Field className="sm:col-span-2">
                  <FieldLabel>Radius (m)</FieldLabel>
                  <Input type="number" value={form.geofenceRadiusMeters} onChange={(e) => set('geofenceRadiusMeters', Number(e.target.value))} />
                </Field>
              </div>
            </FieldGroup>
          </CardContent>
        </Card>
        <Card className="md:col-span-2 xl:col-span-1">
          <CardHeader>
            <CardTitle>Groups</CardTitle>
            <CardDescription>Default capacity for newly created groups.</CardDescription>
          </CardHeader>
          <CardContent>
            <Field>
              <FieldLabel>Default group capacity</FieldLabel>
              <Input type="number" value={form.defaultGroupCapacity} onChange={(e) => set('defaultGroupCapacity', Number(e.target.value))} />
            </Field>
          </CardContent>
        </Card>
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Registration policy</CardTitle>
            <CardDescription>Students must agree to this PDF before creating an account.</CardDescription>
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
                <FieldLabel>Agreement message (optional)</FieldLabel>
                <Textarea
                  value={form.registrationPolicyMessage ?? ''}
                  onChange={(e) => set('registrationPolicyMessage', e.target.value || null)}
                  placeholder="I agree that I have read and understood the <a>Terms & Conditions</a>"
                  rows={3}
                />
                <p className="text-sm text-muted-foreground">
                  Leave blank for the default text. Wrap the PDF link text in {'<a>…</a>'}.
                </p>
              </Field>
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
                        setForm((prev) =>
                          prev ? { ...prev, registrationPolicyFilename: res.settings.registrationPolicyFilename } : prev,
                        );
                        await qc.invalidateQueries({ queryKey: ['settings'] });
                        toast.success('Policy PDF uploaded');
                      } catch (err) {
                        toast.error(err instanceof ApiError ? err.message : 'Upload failed');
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
                      href={assetUrl(`/api/public/policies/${encodeURIComponent(form.registrationPolicyFilename)}`) ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-primary underline-offset-4 hover:underline"
                    >
                      {form.registrationPolicyFilename}
                    </a>
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">No PDF uploaded yet.</p>
                )}
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>
      </div>
      <Button
        size="lg"
        className="w-full sm:w-auto"
        disabled={saving}
        onClick={async () => {
          setSaving(true);
          try {
            const campusLatitude = Number(form.campusLatitude.trim());
            const campusLongitude = Number(form.campusLongitude.trim());
            if (!Number.isFinite(campusLatitude) || !Number.isFinite(campusLongitude)) {
              toast.error('Enter valid campus latitude and longitude');
              return;
            }
            await api('/api/admin/settings', {
              method: 'PUT',
              body: JSON.stringify({ ...form, campusLatitude, campusLongitude }),
            });
            await qc.invalidateQueries({ queryKey: ['settings'] });
            toast.success('Settings saved');
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : 'Save failed');
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? <Spinner data-icon="inline-start" /> : null}
        Save
      </Button>
    </div>
  );
}
