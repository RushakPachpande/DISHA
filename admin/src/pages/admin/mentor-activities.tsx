import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';

type Row = {
  id: string;
  name: string;
  type: string;
  activityDate: string;
  status: string;
  evaluationStatus: string;
  submittedAt: string | null;
};

export function MentorActivitiesPage() {
  const q = useQuery({
    queryKey: ['mentor-activities'],
    queryFn: () => api<{ activities: Row[] }>('/api/mentor/activities'),
  });

  if (q.isPending) return <Skeleton className="h-48" />;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Activity evaluation"
        description="Score only your assigned group. Drafts do not affect the leaderboard until you submit."
      />
      <div className="flex flex-col gap-2">
        {(q.data?.activities ?? []).map((a) => (
          <Link key={a.id} to={`/admin/activities/${a.id}`}>
            <Card className="lift-card hover:bg-muted/30">
              <CardContent className="flex items-center justify-between gap-3 py-4">
                <div>
                  <p className="font-medium">{a.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDisplayDate(a.activityDate)} · {a.type}
                  </p>
                </div>
                <Badge variant={a.evaluationStatus === 'submitted' ? 'success' : 'outline'}>
                  {a.evaluationStatus === 'submitted' ? 'Submitted' : a.evaluationStatus === 'draft' ? 'Draft' : 'Pending'}
                </Badge>
              </CardContent>
            </Card>
          </Link>
        ))}
        {q.data?.activities?.length === 0 ? (
          <p className="text-sm text-muted-foreground">No activities assigned to your group.</p>
        ) : null}
      </div>
    </div>
  );
}
