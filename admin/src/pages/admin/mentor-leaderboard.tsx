import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

type Kind = 'individual' | 'group';
type Period = 'daily' | 'overall';

type IndividualRow = {
  studentId: string;
  fullName: string;
  groupId: string | null;
  groupName: string | null;
  score: number;
  quizPoints?: number;
  activityPoints?: number;
  rank: number;
};

type GroupRow = {
  groupId: string;
  groupName: string;
  memberCount: number;
  score: number;
  memberPoints?: number;
  activityPoints?: number;
  rank: number;
};

type Board = { pending: boolean; reason?: string; quizName?: string; quizCount?: number; rows: IndividualRow[] | GroupRow[] };

type History = {
  summary: { quizPoints: number; activityPoints: number; total: number };
  attempts: { quizName: string; score: number | null; maxScore: number }[];
  activities: { name: string; marks: number; maxMarks: number }[];
  groupActivities?: { name: string; marks: number; maxMarks: number }[];
};

function isForbidden(err: unknown) {
  return err instanceof ApiError && err.status === 403;
}

function isOwn(row: IndividualRow | GroupRow, groupId: string | null | undefined) {
  if (!groupId) return false;
  if ('studentId' in row) return row.groupId === groupId;
  return row.groupId === groupId;
}

export function MentorLeaderboardPage() {
  const { user } = useAuth();
  const groupId = user?.groupId ?? null;
  const [kind, setKind] = useState<Kind>('group');
  const [period, setPeriod] = useState<Period>('daily');
  const [target, setTarget] = useState<{ type: Kind; id: string; name: string } | null>(null);

  const dailyPath = kind === 'individual' ? '/api/leaderboards/daily/individual' : '/api/leaderboards/daily/group';
  const overallPath = kind === 'individual' ? '/api/leaderboards/overall/individual' : '/api/leaderboards/overall/group';
  const daily = useQuery({
    queryKey: ['lb', 'daily', kind],
    queryFn: () => api<Board>(dailyPath),
    retry: (count, err) => !isForbidden(err) && count < 1,
  });
  const overall = useQuery({
    queryKey: ['lb', 'overall', kind],
    queryFn: () => api<Board>(overallPath),
    retry: (count, err) => !isForbidden(err) && count < 1,
  });
  const history = useQuery({
    queryKey: ['mentor-score-history', target?.type, target?.id],
    queryFn: () =>
      target?.type === 'group'
        ? api<History>(`/api/groups/${target.id}/history`)
        : api<History>(`/api/students/${target?.id}/history`),
    enabled: Boolean(target),
  });

  const overallVisible = !isForbidden(overall.error);
  useEffect(() => {
    if (!overallVisible && period === 'overall') setPeriod('daily');
  }, [overallVisible, period]);

  const boardQuery = period === 'daily' ? daily : overall;
  const rows = useMemo(() => (boardQuery.data?.rows ?? []) as (IndividualRow | GroupRow)[], [boardQuery.data]);

  function onRow(row: IndividualRow | GroupRow) {
    if (!isOwn(row, groupId)) {
      toast.info('You can only view detailed scores for your assigned group.');
      return;
    }
    if ('studentId' in row) setTarget({ type: 'individual', id: row.studentId, name: row.fullName });
    else setTarget({ type: 'group', id: row.groupId, name: row.groupName });
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Leaderboard"
        description={user?.groupName ? `Your group: ${user.groupName}. Full board is visible; detailed scores are limited to your group.` : 'Full board is visible; detailed scores are limited to your group.'}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={kind} onValueChange={(v) => setKind(v as Kind)}>
          <TabsList>
            <TabsTrigger value="individual">Individual</TabsTrigger>
            <TabsTrigger value="group">Group</TabsTrigger>
          </TabsList>
        </Tabs>
        <Tabs value={period} onValueChange={(v) => setPeriod(v as Period)}>
          <TabsList>
            <TabsTrigger value="daily">Today</TabsTrigger>
            {overallVisible ? <TabsTrigger value="overall">Overall</TabsTrigger> : null}
          </TabsList>
        </Tabs>
      </div>
      {boardQuery.isPending ? (
        <Skeleton className="h-64" />
      ) : boardQuery.isError ? (
        <Alert variant={isForbidden(boardQuery.error) ? 'warning' : 'destructive'}>
          <AlertDescription>
            {isForbidden(boardQuery.error)
              ? 'This leaderboard is not visible yet.'
              : boardQuery.error instanceof Error
                ? boardQuery.error.message
                : 'Could not load the leaderboard.'}
          </AlertDescription>
        </Alert>
      ) : boardQuery.data?.pending ? (
        <Alert>
          <AlertDescription>No quiz is available for today’s board yet.</AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardContent className="pt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Rank</TableHead>
                  <TableHead>{kind === 'individual' ? 'Student' : 'Group'}</TableHead>
                  {kind === 'individual' ? <TableHead>Group</TableHead> : <TableHead>Members</TableHead>}
                  <TableHead className="text-right">Score</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const own = isOwn(row, groupId);
                  const name = 'fullName' in row ? row.fullName : row.groupName;
                  return (
                    <TableRow
                      key={'studentId' in row ? row.studentId : row.groupId}
                      className={cn(own && 'bg-primary/8 cursor-pointer', !own && 'cursor-default')}
                      onClick={() => onRow(row)}
                    >
                      <TableCell className="font-semibold">{row.rank}</TableCell>
                      <TableCell className="font-medium">{name}</TableCell>
                      <TableCell>
                        {'fullName' in row ? row.groupName ?? '—' : row.memberCount}
                      </TableCell>
                      <TableCell className="text-right">{row.score}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Dialog open={Boolean(target)} onOpenChange={(open) => !open && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{target?.name}</DialogTitle>
            <DialogDescription>Score breakdown for your group.</DialogDescription>
          </DialogHeader>
          {history.isPending ? (
            <Skeleton className="h-32" />
          ) : history.isError ? (
            <p className="text-sm text-destructive">
              {history.error instanceof Error ? history.error.message : 'Could not load scores.'}
            </p>
          ) : (
            <div className="flex flex-col gap-2 text-sm">
              <p>
                Total {history.data?.summary.total ?? 0} · Quiz {history.data?.summary.quizPoints ?? 0} · Activities{' '}
                {history.data?.summary.activityPoints ?? 0}
              </p>
              {(history.data?.attempts ?? []).slice(0, 8).map((a) => (
                <p key={a.quizName} className="text-muted-foreground">
                  {a.quizName}: {a.score ?? '—'} / {a.maxScore}
                </p>
              ))}
              {(history.data?.activities ?? []).slice(0, 8).map((a) => (
                <p key={a.name} className="text-muted-foreground">
                  {a.name}: {a.marks} / {a.maxMarks}
                </p>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
