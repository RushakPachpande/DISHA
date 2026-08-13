import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';

export function SpecializationsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const list = useQuery({
    queryKey: ['specs-all'],
    queryFn: () => api<{ specializations: { id: string; name: string; active: boolean }[] }>('/api/specializations/all'),
  });

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Specializations</h1>
      <div className="flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
        <Button
          onClick={async () => {
            await api('/api/specializations', { method: 'POST', body: JSON.stringify({ name }) });
            setName('');
            await qc.invalidateQueries({ queryKey: ['specs-all'] });
          }}
        >
          Add
        </Button>
      </div>
      <ul className="flex flex-col gap-2">
        {(list.data?.specializations ?? []).map((s) => (
          <li key={s.id} className="flex items-center justify-between rounded-lg border bg-card px-3 py-2">
            <span>{s.name}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await api(`/api/specializations/${s.id}`, { method: 'PATCH', body: JSON.stringify({ name: s.name, active: !s.active }) });
                await qc.invalidateQueries({ queryKey: ['specs-all'] });
              }}
            >
              {s.active ? 'Deactivate' : 'Activate'}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
