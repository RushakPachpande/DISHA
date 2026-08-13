import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';

type Group = { id: string; code: string; name: string; capacity: number; memberCount: number; full: boolean; active: boolean };

export function GroupsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const list = useQuery({ queryKey: ['groups-all'], queryFn: () => api<{ groups: Group[] }>('/api/groups/all') });

  async function create() {
    try {
      await api('/api/groups', { method: 'POST', body: JSON.stringify({ name }) });
      setName('');
      await qc.invalidateQueries({ queryKey: ['groups-all'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    }
  }

  async function saveCapacity(id: string, capacity: number) {
    try {
      await api(`/api/groups/${id}`, { method: 'PATCH', body: JSON.stringify({ capacity }) });
      await qc.invalidateQueries({ queryKey: ['groups-all'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Groups</h1>
      <div className="flex gap-2">
        <Input placeholder="New group name" value={name} onChange={(e) => setName(e.target.value)} />
        <Button onClick={() => void create()}>Add</Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Code</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Occupancy</TableHead>
            <TableHead>Capacity</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(list.data?.groups ?? []).map((g) => (
            <TableRow key={g.id}>
              <TableCell>{g.code}</TableCell>
              <TableCell>{g.name}</TableCell>
              <TableCell>{g.memberCount} / {g.capacity}{g.full ? ' · Full' : ''}</TableCell>
              <TableCell>
                <Input
                  type="number"
                  className="w-24"
                  defaultValue={g.capacity}
                  onBlur={(e) => void saveCapacity(g.id, Number(e.target.value))}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
