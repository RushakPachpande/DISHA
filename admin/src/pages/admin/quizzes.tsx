import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';

type Quiz = { id: string; name: string; status: string; startsAt: string; startCutoffAt: string; durationSeconds: number };

export function QuizzesPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('Induction quiz');
  const list = useQuery({ queryKey: ['quizzes'], queryFn: () => api<{ quizzes: Quiz[] }>('/api/quizzes') });

  async function create() {
    const startsAt = new Date();
    const cutoff = new Date(startsAt.getTime() + 2 * 60 * 60 * 1000);
    try {
      await api('/api/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          name,
          scheduledDate: startsAt.toISOString(),
          startsAt: startsAt.toISOString(),
          startCutoffAt: cutoff.toISOString(),
          durationSeconds: 15 * 60,
          status: 'draft',
        }),
      });
      await qc.invalidateQueries({ queryKey: ['quizzes'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Quizzes</h1>
      <div className="flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
        <Button onClick={() => void create()}>Create quiz</Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Window</TableHead>
            <TableHead></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(list.data?.quizzes ?? []).map((q) => (
            <TableRow key={q.id}>
              <TableCell>{q.name}</TableCell>
              <TableCell>{q.status}</TableCell>
              <TableCell>{new Date(q.startsAt).toLocaleString()}</TableCell>
              <TableCell><Button size="sm" asChild><Link to={`/admin/quizzes/${q.id}`}>Manage</Link></Button></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
