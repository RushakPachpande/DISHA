import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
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
      <PageHeader title="Attendance" description="Create sessions and open live QR present mode." />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
        <Button onClick={() => void create()}>Create today's session</Button>
      </div>
      {!list.isPending && (list.data?.sessions ?? []).length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <QrCode />
            </EmptyMedia>
            <EmptyTitle>No sessions yet</EmptyTitle>
            <EmptyDescription>Create today’s session to generate a live QR.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
      <ResponsiveRecordList
        table={
          <div className="overflow-x-auto rounded-lg border">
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
                    <TableCell>
                      {new Date(s.startsAt).toLocaleTimeString()} – {new Date(s.endsAt).toLocaleTimeString()}
                    </TableCell>
                    <TableCell>{s.presentCount}</TableCell>
                    <TableCell>
                      <Button size="sm" asChild>
                        <Link to={`/admin/attendance/${s.id}`}>Live QR</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        }
        cards={(list.data?.sessions ?? []).map((s) => (
          <RecordCard key={s.id}>
            <p className="font-medium">{s.name}</p>
            <p className="text-xs text-muted-foreground">
              {new Date(s.startsAt).toLocaleTimeString()} – {new Date(s.endsAt).toLocaleTimeString()} · {s.presentCount} present
            </p>
            <Button size="sm" asChild>
              <Link to={`/admin/attendance/${s.id}`}>Live QR</Link>
            </Button>
          </RecordCard>
        ))}
      />
      )}
    </div>
  );
}
