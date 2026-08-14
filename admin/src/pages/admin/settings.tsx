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
import { api, ApiError } from '@/lib/api';

type Settings = {
  chairmanVideoEnabled: boolean;
  genericFallbackEnabled: boolean;
  genericVideoFilename: string;
  defaultGroupCapacity: number;
  attendanceLocationEnabled: boolean;
  campusLatitude: number;
  campusLongitude: number;
  geofenceRadiusMeters: number;
};

export function SettingsPage() {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<{ settings: Settings }>('/api/admin/settings') });
  const files = useQuery({
    queryKey: ['chairman-files'],
    queryFn: () => api<{ files: string[] }>('/api/chairman/files'),
  });
  const [form, setForm] = useState<Settings | null>(null);
  useEffect(() => {
    if (q.data) setForm(q.data.settings);
  }, [q.data]);

  if (!form) return <Skeleton className="h-64 max-w-xl" />;

  function set<K extends keyof Settings>(key: K, value: Settings[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  const videoFiles = files.data?.files ?? [];
  const genericOptions =
    form.genericVideoFilename && !videoFiles.includes(form.genericVideoFilename)
      ? [form.genericVideoFilename, ...videoFiles]
      : videoFiles;

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <PageHeader title="Settings" description="Campus geofence, group defaults, and chairman video fallback." />
      <Card>
        <CardHeader>
          <CardTitle>Video</CardTitle>
          <CardDescription>Chairman welcome playback.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <label className="flex items-center justify-between gap-3 text-sm">
            Chairman video enabled
            <Switch checked={form.chairmanVideoEnabled} onCheckedChange={(v) => set('chairmanVideoEnabled', v)} />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm">
            Generic video fallback
            <Switch checked={form.genericFallbackEnabled} onCheckedChange={(v) => set('genericFallbackEnabled', v)} />
          </label>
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
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Campus</CardTitle>
          <CardDescription>Geofence used when students scan attendance.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <label className="flex items-center justify-between gap-3 text-sm">
              Enforce geofence
              <Switch checked={form.attendanceLocationEnabled} onCheckedChange={(v) => set('attendanceLocationEnabled', v)} />
            </label>
            <Field>
              <FieldLabel>Campus latitude</FieldLabel>
              <Input type="number" value={form.campusLatitude} onChange={(e) => set('campusLatitude', Number(e.target.value))} />
            </Field>
            <Field>
              <FieldLabel>Campus longitude</FieldLabel>
              <Input type="number" value={form.campusLongitude} onChange={(e) => set('campusLongitude', Number(e.target.value))} />
            </Field>
            <Field>
              <FieldLabel>Radius (m)</FieldLabel>
              <Input type="number" value={form.geofenceRadiusMeters} onChange={(e) => set('geofenceRadiusMeters', Number(e.target.value))} />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Groups</CardTitle>
        </CardHeader>
        <CardContent>
          <Field>
            <FieldLabel>Default group capacity</FieldLabel>
            <Input type="number" value={form.defaultGroupCapacity} onChange={(e) => set('defaultGroupCapacity', Number(e.target.value))} />
          </Field>
        </CardContent>
      </Card>
      <Button
        size="lg"
        disabled={saving}
        onClick={async () => {
          setSaving(true);
          try {
            await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(form) });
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
