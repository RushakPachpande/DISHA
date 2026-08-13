import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';

export function ChairmanPage() {
  const qc = useQueryClient();
  const [firstNameKey, setFirstNameKey] = useState('');
  const [filename, setFilename] = useState('');
  const list = useQuery({
    queryKey: ['chairman-videos'],
    queryFn: () => api<{ videos: { id: string; firstNameKey: string; filename: string }[] }>('/api/chairman/videos'),
  });

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Chairman videos</h1>
      <p className="text-sm text-muted-foreground">Place files in api/media/chairman/ then map first names (e.g. rahul → Rahul.mp4).</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input placeholder="first name key" value={firstNameKey} onChange={(e) => setFirstNameKey(e.target.value)} />
        <Input placeholder="filename.mp4" value={filename} onChange={(e) => setFilename(e.target.value)} />
        <Button
          onClick={async () => {
            await api('/api/chairman/videos', { method: 'POST', body: JSON.stringify({ firstNameKey, filename }) });
            await qc.invalidateQueries({ queryKey: ['chairman-videos'] });
          }}
        >
          Save mapping
        </Button>
      </div>
      <ul className="flex flex-col gap-2">
        {(list.data?.videos ?? []).map((v) => (
          <li key={v.id} className="rounded-lg border bg-card px-3 py-2 text-sm">{v.firstNameKey} → {v.filename}</li>
        ))}
      </ul>
    </div>
  );
}
