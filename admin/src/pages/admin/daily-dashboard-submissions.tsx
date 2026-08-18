import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';

type Submission = {
  id: string;
  date: string;
  status: string;
  group: { name: string; code: string };
  mentor: { name: string };
  responses: { fieldId: string; label: string; value: string }[];
};

export function DailyDashboardSubmissionsPage() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['mentor-dash-submissions'],
    queryFn: () => api<{ submissions: Submission[] }>('/api/mentor/admin/submissions'),
  });

  async function reopen(id: string) {
    try {
      await api(`/api/mentor/admin/submissions/${id}/reopen`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['mentor-dash-submissions'] });
      toast.success('Submission reopened');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Reopen failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Daily mentor submissions" description="All group daily dashboards. Reopen a locked day if a mentor needs to correct it." />
      {(list.data?.submissions ?? []).map((s) => (
        <Card key={s.id}>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">
              {s.group.name} · {formatDisplayDate(s.date)}
            </CardTitle>
            <div className="flex items-center gap-2">
              <Badge variant={s.status === 'submitted' ? 'success' : 'outline'}>{s.status}</Badge>
              {s.status === 'submitted' ? (
                <Button size="sm" variant="outline" onClick={() => void reopen(s.id)}>
                  Reopen
                </Button>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            <p className="text-muted-foreground">Mentor: {s.mentor.name}</p>
            {s.responses.map((r) => (
              <p key={r.fieldId}>
                <span className="font-medium">{r.label}: </span>
                {r.value}
              </p>
            ))}
          </CardContent>
        </Card>
      ))}
      {list.data?.submissions?.length === 0 ? (
        <p className="text-sm text-muted-foreground">No submissions yet.</p>
      ) : null}
    </div>
  );
}
