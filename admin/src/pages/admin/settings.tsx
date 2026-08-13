import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';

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
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<{ settings: Settings }>('/api/admin/settings') });
  const [form, setForm] = useState<Settings | null>(null);
  useEffect(() => {
    if (q.data) setForm(q.data.settings);
  }, [q.data]);
  if (!form) return <p>Loading…</p>;

  function set<K extends keyof Settings>(key: K, value: Settings[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.chairmanVideoEnabled} onChange={(e) => set('chairmanVideoEnabled', e.target.checked)} />
        Chairman video enabled
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.genericFallbackEnabled} onChange={(e) => set('genericFallbackEnabled', e.target.checked)} />
        Generic video fallback
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.attendanceLocationEnabled} onChange={(e) => set('attendanceLocationEnabled', e.target.checked)} />
        Enforce geofence
      </label>
      <div className="flex flex-col gap-1.5">
        <Label>Campus latitude</Label>
        <Input type="number" value={form.campusLatitude} onChange={(e) => set('campusLatitude', Number(e.target.value))} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Campus longitude</Label>
        <Input type="number" value={form.campusLongitude} onChange={(e) => set('campusLongitude', Number(e.target.value))} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Radius (m)</Label>
        <Input type="number" value={form.geofenceRadiusMeters} onChange={(e) => set('geofenceRadiusMeters', Number(e.target.value))} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Default group capacity</Label>
        <Input type="number" value={form.defaultGroupCapacity} onChange={(e) => set('defaultGroupCapacity', Number(e.target.value))} />
      </div>
      <Button
        onClick={async () => {
          await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(form) });
          await qc.invalidateQueries({ queryKey: ['settings'] });
        }}
      >
        Save
      </Button>
    </div>
  );
}
