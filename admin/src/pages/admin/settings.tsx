import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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

  if (!form) return <p className="text-sm text-muted-foreground">Loading…</p>;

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
      <div>
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="text-sm text-muted-foreground">Campus geofence, group defaults, and chairman video fallback.</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={form.chairmanVideoEnabled}
          onCheckedChange={(checked) => set('chairmanVideoEnabled', checked === true)}
        />
        Chairman video enabled
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={form.genericFallbackEnabled}
          onCheckedChange={(checked) => set('genericFallbackEnabled', checked === true)}
        />
        Generic video fallback
      </label>
      <div className="flex flex-col gap-1.5">
        <Label>Generic video filename</Label>
        <Select
          value={form.genericVideoFilename || undefined}
          onValueChange={(value) => set('genericVideoFilename', value)}
        >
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
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={form.attendanceLocationEnabled}
          onCheckedChange={(checked) => set('attendanceLocationEnabled', checked === true)}
        />
        Enforce geofence
      </label>
      <div className="flex flex-col gap-1.5">
        <Label>Campus latitude</Label>
        <Input type="number" value={form.campusLatitude} onChange={(e) => set('campusLatitude', Number(e.target.value))} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Campus longitude</Label>
        <Input
          type="number"
          value={form.campusLongitude}
          onChange={(e) => set('campusLongitude', Number(e.target.value))}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Radius (m)</Label>
        <Input
          type="number"
          value={form.geofenceRadiusMeters}
          onChange={(e) => set('geofenceRadiusMeters', Number(e.target.value))}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Default group capacity</Label>
        <Input
          type="number"
          value={form.defaultGroupCapacity}
          onChange={(e) => set('defaultGroupCapacity', Number(e.target.value))}
        />
      </div>
      <Button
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
        {saving ? <Loader2 className="size-4 animate-spin" /> : null}
        Save
      </Button>
    </div>
  );
}
