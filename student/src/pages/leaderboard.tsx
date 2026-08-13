import { useQuery } from '@tanstack/react-query';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Board = { pending: boolean; reason?: string; quizName?: string; rows: Record<string, unknown>[] };

function BoardTable({ board, kind }: { board?: Board; kind: 'individual' | 'group' }) {
  if (!board) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (board.pending) {
    return (
      <p className="text-sm text-muted-foreground">
        Leaderboard is pending{board.reason === 'active_attempts' ? ' — waiting for active attempts to finish.' : '.'}
      </p>
    );
  }
  return (
    <Card>
      <CardContent className="pt-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Rank</TableHead>
              <TableHead>{kind === 'individual' ? 'Student' : 'Group'}</TableHead>
              <TableHead>Score</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {board.rows.map((r) => (
              <TableRow key={String(r.studentId ?? r.groupId)}>
                <TableCell>{String(r.rank)}</TableCell>
                <TableCell>{String(r.fullName ?? r.groupName)}</TableCell>
                <TableCell>{String(r.score)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function LeaderboardPage() {
  const { user } = useAuth();
  const dailyInd = useQuery({ queryKey: ['lb', 'di'], queryFn: () => api<Board>('/api/leaderboards/daily/individual') });
  const dailyGrp = useQuery({ queryKey: ['lb', 'dg'], queryFn: () => api<Board>('/api/leaderboards/daily/group') });
  const overallInd = useQuery({ queryKey: ['lb', 'oi'], queryFn: () => api<Board>('/api/leaderboards/overall/individual') });
  const overallGrp = useQuery({ queryKey: ['lb', 'og'], queryFn: () => api<Board>('/api/leaderboards/overall/group') });

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{user?.group?.name ? `Your group: ${user.group.name}` : ''}</p>
      <Tabs defaultValue="daily-ind">
        <TabsList className="grid w-full grid-cols-2 md:grid-cols-4">
          <TabsTrigger value="daily-ind">Daily</TabsTrigger>
          <TabsTrigger value="daily-grp">Daily group</TabsTrigger>
          <TabsTrigger value="all-ind">Overall</TabsTrigger>
          <TabsTrigger value="all-grp">Overall group</TabsTrigger>
        </TabsList>
        <TabsContent value="daily-ind"><BoardTable board={dailyInd.data} kind="individual" /></TabsContent>
        <TabsContent value="daily-grp"><BoardTable board={dailyGrp.data} kind="group" /></TabsContent>
        <TabsContent value="all-ind"><BoardTable board={overallInd.data} kind="individual" /></TabsContent>
        <TabsContent value="all-grp"><BoardTable board={overallGrp.data} kind="group" /></TabsContent>
      </Tabs>
    </div>
  );
}
