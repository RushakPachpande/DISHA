import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';

type Session = {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  presentCount: number;
};

export function AttendancePage() {
  const qc = useQueryClient();
  const [name, setName] = useState('PGDM Induction attendance');
  const list = useQuery({ queryKey: ['att-admin'], queryFn: () => api<{ sessions: Session[] }>('/api/attendance/admin') });

  async function create() {
    const start = new Date();
    start.setHours(8, 0, 0, 0);
    const end = new Date();
    end.setHours(20, 0, 0, 0);
    try {
      await api('/api/attendance/admin', {
        method: 'POST',
        body: JSON.stringify({
          name,
          date: start.toISOString(),
          startsAt: start.toISOString(),
          endsAt: end.toISOString(),
        }),
      });
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Attendance</h1>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
        <Button onClick={() => void create()}>Create today's session</Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Window</TableHead>
            <TableHead>Present</TableHead>
            <TableHead></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(list.data?.sessions ?? []).map((s) => (
            <TableRow key={s.id}>
              <TableCell>{s.name}</TableCell>
              <TableCell>{new Date(s.startsAt).toLocaleTimeString()} – {new Date(s.endsAt).toLocaleTimeString()}</TableCell>
              <TableCell>{s.presentCount}</TableCell>
              <TableCell>
                <Button size="sm" asChild><Link to={`/admin/attendance/${s.id}`}>Live QR</Link></Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
