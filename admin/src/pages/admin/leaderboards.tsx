import { useQuery } from '@tanstack/react-query';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';

type Board = { pending: boolean; rows: { rank: number; fullName?: string; groupName?: string; score: number }[] };

function Rows({ data }: { data?: Board }) {
  if (!data) return <p>Loading…</p>;
  if (data.pending) return <p className="text-sm text-muted-foreground">Pending — waiting for active attempts.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Rank</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>Score</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.rows.map((r, i) => (
          <TableRow key={i}>
            <TableCell>{r.rank}</TableCell>
            <TableCell>{r.fullName ?? r.groupName}</TableCell>
            <TableCell>{r.score}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function LeaderboardsPage() {
  const di = useQuery({ queryKey: ['adi'], queryFn: () => api<Board>('/api/leaderboards/daily/individual') });
  const dg = useQuery({ queryKey: ['adg'], queryFn: () => api<Board>('/api/leaderboards/daily/group') });
  const oi = useQuery({ queryKey: ['aoi'], queryFn: () => api<Board>('/api/leaderboards/overall/individual') });
  const og = useQuery({ queryKey: ['aog'], queryFn: () => api<Board>('/api/leaderboards/overall/group') });
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Leaderboards</h1>
      <Tabs defaultValue="di">
        <TabsList>
          <TabsTrigger value="di">Daily individual</TabsTrigger>
          <TabsTrigger value="dg">Daily group</TabsTrigger>
          <TabsTrigger value="oi">Overall individual</TabsTrigger>
          <TabsTrigger value="og">Overall group</TabsTrigger>
        </TabsList>
        <TabsContent value="di"><Rows data={di.data} /></TabsContent>
        <TabsContent value="dg"><Rows data={dg.data} /></TabsContent>
        <TabsContent value="oi"><Rows data={oi.data} /></TabsContent>
        <TabsContent value="og"><Rows data={og.data} /></TabsContent>
      </Tabs>
    </div>
  );
}
