import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, ApiError } from '@/lib/api';

type Student = {
  id: string;
  fullName: string | null;
  email: string;
  phone: string;
  isActive: boolean;
  group: { name: string } | null;
  specialization: { name: string } | null;
};

export function StudentsPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [resetId, setResetId] = useState<string | null>(null);
  const [password, setPassword] = useState('Student@123');
  const groups = useQuery({
    queryKey: ['groups'],
    queryFn: () => api<{ groups: { id: string; name: string }[] }>('/api/groups'),
  });
  const list = useQuery({
    queryKey: ['students', q],
    queryFn: () => api<{ students: Student[]; total: number }>(`/api/students?q=${encodeURIComponent(q)}&pageSize=50`),
  });

  async function patch(id: string, body: Record<string, unknown>) {
    try {
      await api(`/api/students/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      await qc.invalidateQueries({ queryKey: ['students'] });
      toast.success('Updated');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Students</h1>
      <Input placeholder="Search name, email, phone" value={q} onChange={(e) => setQ(e.target.value)} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Group</TableHead>
            <TableHead>Status</TableHead>
            <TableHead></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(list.data?.students ?? []).map((s) => (
            <TableRow key={s.id}>
              <TableCell>{s.fullName ?? '—'}</TableCell>
              <TableCell>{s.email}</TableCell>
              <TableCell>
                <select
                  className="h-9 rounded-md border bg-card px-2 text-sm"
                  defaultValue=""
                  onChange={(e) => e.target.value && void patch(s.id, { groupId: e.target.value })}
                >
                  <option value="">{s.group?.name ?? 'Assign group'}</option>
                  {(groups.data?.groups ?? []).map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </TableCell>
              <TableCell>{s.isActive ? 'Active' : 'Inactive'}</TableCell>
              <TableCell className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void patch(s.id, { isActive: !s.isActive })}>
                  {s.isActive ? 'Deactivate' : 'Activate'}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setResetId(s.id)}>Reset password</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={!!resetId} onOpenChange={(o) => !o && setResetId(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reset password</DialogTitle></DialogHeader>
          <Input value={password} onChange={(e) => setPassword(e.target.value)} />
          <DialogFooter>
            <Button onClick={() => resetId && void patch(resetId, { password }).then(() => setResetId(null))}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
