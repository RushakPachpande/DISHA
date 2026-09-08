import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  ClipboardList,
  Download,
  HelpCircle,
  PenLine,
  Trophy,
  UserMinus,
  UserPlus,
  UserCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { FilterTimeline } from '@/components/filter-timeline';
import type { TimelineValue } from '@/lib/filter-timeline-types';
import { timelineLabel, todayRange } from '@/lib/filter-timeline-utils';
import { DaywisePerformanceTrend } from '@/components/daywise-performance-trend';
import { GroupPerformanceHeatmap } from '@/components/group-performance-heatmap';
import { KpiCard, type KpiTrend } from '@/components/kpi-card';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { BentoGrid, BentoCell } from '@/components/bento-grid';
import { RankBadge } from '@/components/rank-badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { useProgramFilter } from '@/hooks/use-program-filter';
import { programFilterQueryKey } from '@/lib/program-filter-utils';
import { filterDateBounds, useProgramWindow } from '@/lib/program-window';
import { downloadReportExport } from '@/lib/reports-export';
import { formatDisplayDate } from '@/lib/format-datetime';
import { isSocketConnected } from '@/lib/socket';

type MetricTrend = {
  value: number | null;
  delta: number | null;
  direction: 'up' | 'down' | 'flat' | null;
};

type Dash = {
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  groupId: string | null;
  kpis: {
    totalStudents: number;
    newRegistrations: number;
    present: MetricTrend;
    absent: MetricTrend;
    attendancePct: MetricTrend;
    quizParticipation: { value: number | null; completed: number | null; total: number };
    avgQuizScore: MetricTrend;
    activitiesCompleted: MetricTrend & { scored: number | null; eligible: number | null };
    reflectionsSubmitted: MetricTrend & { eligible: number | null };
  };
  groupLeaderboard: {
    rank: number;
    groupId: string;
    groupName: string;
    members: number;
    total: number;
    score: number;
    percentage: number | null;
  }[];
  individualLeaderboard: {
    rank: number;
    studentId: string;
    fullName: string;
    groupName: string | null;
    total: number;
    score: number;
    percentage: number | null;
  }[];
};

type GroupOption = { id: string; name: string };

function dashQuery(from: string, to: string, groupId: string) {
  const params = new URLSearchParams({ from, to });
  if (groupId) params.set('groupId', groupId);
  return `/api/reports/dashboard?${params}`;
}

function displayValue(value: number | null, suffix = '') {
  return value == null ? '—' : `${value}${suffix}`;
}

function toTrend(metric: MetricTrend, suffix?: string): KpiTrend | null {
  if (metric.delta == null || metric.direction == null || metric.direction === 'flat') return null;
  return { delta: metric.delta, direction: metric.direction, suffix };
}

export function AdminDashboardPage() {
  const [timeline, setTimeline] = useState<TimelineValue>(todayRange);
  const [groupId, setGroupId] = useState('');
  const [exporting, setExporting] = useState(false);
  const { filter } = useProgramFilter();
  const filterKey = programFilterQueryKey(filter);
  const windowQ = useProgramWindow();
  const bounds = filterDateBounds(windowQ.data);
  const reportsReady = windowQ.isSuccess && bounds.hasReportableDays;

  const groupsQuery = useQuery({
    queryKey: ['dashboard-groups', filterKey],
    queryFn: () => api<{ groups: GroupOption[] }>('/api/groups/'),
    enabled: Boolean(filter?.courseIds.length),
  });

  const q = useQuery({
    queryKey: ['admin-dash', filterKey, timeline.from, timeline.to, groupId],
    queryFn: () =>
      api<Dash>(dashQuery(timeline.from, timeline.to, groupId), { skipGlobalLoading: true }),
    enabled: reportsReady,
    refetchInterval: reportsReady ? () => (isSocketConnected() ? 60_000 : 30_000) : false,
  });

  const d = q.data;
  const groups = groupsQuery.data?.groups ?? [];

  async function exportReport() {
    if (!reportsReady) {
      toast.error(
        windowQ.data?.start
          ? `Program starts on ${formatDisplayDate(windowQ.data.start)}`
          : 'No reportable days yet',
      );
      return;
    }
    setExporting(true);
    try {
      await downloadReportExport('dashboard', 'xlsx', 'dashboard', {
        from: timeline.from,
        to: timeline.to,
        groupId: groupId || undefined,
      });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export report');
    } finally {
      setExporting(false);
    }
  }

  const filters = (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <FilterTimeline value={timeline} onApply={setTimeline} />
      <Select
        value={groupId || 'all'}
        onValueChange={(value) => setGroupId(value === 'all' ? '' : value)}
      >
        <SelectTrigger className="sm:w-44">
          <SelectValue placeholder="All Groups" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="all">All Groups</SelectItem>
            {groups.map((group) => (
              <SelectItem key={group.id} value={group.id}>
                {group.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Button
        onClick={() => void exportReport()}
        disabled={exporting || q.isPending || !reportsReady}
      >
        <Download />
        Export Report
      </Button>
    </div>
  );

  const kpis = d?.kpis;
  const quiz = kpis?.quizParticipation;
  const registrationHint = timelineLabel(timeline);

  return (
    <PageShell>
      <PageHeader title="Dashboard" description="Management reports." actions={filters} />

      {windowQ.isSuccess && !bounds.hasReportableDays ? (
        <Alert>
          <AlertDescription>
            {windowQ.data?.start
              ? `This program starts on ${formatDisplayDate(windowQ.data.start)}. Dashboard metrics will be available from that day.`
              : 'No reportable days in the current program window.'}
          </AlertDescription>
        </Alert>
      ) : null}

      {reportsReady && q.isPending && !d ? (
        <BentoGrid className="sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <BentoCell key={i}>
              <Skeleton className="h-28" />
            </BentoCell>
          ))}
        </BentoGrid>
      ) : null}

      {q.isError && !d ? (
        <Alert variant="destructive">
          <AlertDescription>
            {q.error instanceof Error ? q.error.message : 'Could not load dashboard.'}
          </AlertDescription>
        </Alert>
      ) : null}

      {d ? (
        <>
          <BentoGrid className="sm:grid-cols-2 xl:grid-cols-5">
            <KpiCard
              label="Total Students"
              value={kpis?.totalStudents ?? '—'}
              hint={d?.displayTo ? `Registered as of ${d.displayTo}` : 'Registered in program'}
              icon={Users}
              tone="bg-info/15 text-info"
            />
            <KpiCard
              label="New Registration"
              value={kpis?.newRegistrations ?? '—'}
              hint={registrationHint}
              icon={UserPlus}
              tone="bg-primary/10 text-primary"
            />
            <KpiCard
              label="Present"
              value={displayValue(kpis?.present.value ?? null)}
              icon={UserCheck}
              tone="bg-brand-green/15 text-brand-green"
              trend={kpis ? toTrend(kpis.present) : null}
            />
            <KpiCard
              label="Absent"
              value={displayValue(kpis?.absent.value ?? null)}
              icon={UserMinus}
              tone="bg-destructive/10 text-destructive"
              trend={kpis ? toTrend(kpis.absent) : null}
              invertTrend
            />
            <KpiCard
              label="Attendance %"
              value={displayValue(kpis?.attendancePct.value ?? null, '%')}
              icon={BarChart3}
              tone="bg-warning-muted text-warning-muted-foreground"
              trend={kpis ? toTrend(kpis.attendancePct, '%') : null}
            />
          </BentoGrid>

          <BentoGrid className="sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Quiz Participation"
              value={displayValue(quiz?.value ?? null, '%')}
              hint={
                quiz?.completed == null ? undefined : `${quiz.completed} / ${quiz.total} Present`
              }
              icon={HelpCircle}
              tone="bg-primary/10 text-primary"
            />
            <KpiCard
              label="Avg Quiz Score"
              value={displayValue(kpis?.avgQuizScore.value ?? null, '%')}
              icon={ClipboardList}
              tone="bg-brand-green/15 text-brand-green"
            />
            <KpiCard
              label="Activities Completed"
              value={displayValue(kpis?.activitiesCompleted.value ?? null, '%')}
              hint={
                kpis?.activitiesCompleted.scored == null ||
                kpis.activitiesCompleted.eligible == null
                  ? undefined
                  : `${kpis.activitiesCompleted.scored} / ${kpis.activitiesCompleted.eligible}`
              }
              icon={Trophy}
              tone="bg-info/15 text-info"
            />
            <KpiCard
              label="Reflections Submitted"
              value={displayValue(kpis?.reflectionsSubmitted.value ?? null)}
              hint={
                kpis?.reflectionsSubmitted.value == null ||
                kpis.reflectionsSubmitted.eligible == null
                  ? undefined
                  : `${kpis.reflectionsSubmitted.value} / ${kpis.reflectionsSubmitted.eligible}`
              }
              icon={PenLine}
              tone="bg-warning-muted text-warning-muted-foreground"
            />
          </BentoGrid>
        </>
      ) : null}

      {d ? (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          <LeaderboardCard
            title="Group Leaderboard"
            asOf={d?.displayTo}
            empty="No group scores yet."
            isEmpty={(d?.groupLeaderboard ?? []).length === 0}
            table={
              <Table stickyFirst minWidth="min-w-[36rem]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Rank</TableHead>
                    <TableHead align="start">Group</TableHead>
                    <TableHead align="end">Members</TableHead>
                    <TableHead align="end">Total</TableHead>
                    <TableHead align="end">Score</TableHead>
                    <TableHead align="end">Percentage</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(d?.groupLeaderboard ?? []).map((row) => (
                    <TableRow key={row.groupId}>
                      <TableCell>
                        <RankBadge rank={row.rank} />
                      </TableCell>
                      <TableCell align="start" wrap className="font-medium">
                        {row.groupName}
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {row.members}
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {row.total}
                      </TableCell>
                      <TableCell align="end" className="font-medium tabular-nums">
                        {row.score}
                      </TableCell>
                      <TableCell align="end" className="font-medium tabular-nums">
                        {row.percentage == null ? '—' : `${row.percentage}%`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            }
          />
          <LeaderboardCard
            title="Individual Leaderboard"
            asOf={d?.displayTo}
            empty="No student scores yet."
            isEmpty={(d?.individualLeaderboard ?? []).length === 0}
            table={
              <Table stickyFirst minWidth="min-w-[36rem]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Rank</TableHead>
                    <TableHead align="start">Student</TableHead>
                    <TableHead align="start">Group</TableHead>
                    <TableHead align="end">Total</TableHead>
                    <TableHead align="end">Score</TableHead>
                    <TableHead align="end">Percentage</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(d?.individualLeaderboard ?? []).map((row) => (
                    <TableRow key={row.studentId}>
                      <TableCell>
                        <RankBadge rank={row.rank} />
                      </TableCell>
                      <TableCell align="start" wrap>
                        <span className="font-medium">{row.fullName}</span>
                      </TableCell>
                      <TableCell align="start" wrap>
                        {row.groupName ?? '—'}
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {row.total}
                      </TableCell>
                      <TableCell align="end" className="font-medium tabular-nums">
                        {row.score}
                      </TableCell>
                      <TableCell align="end" className="font-medium tabular-nums">
                        {row.percentage == null ? '—' : `${row.percentage}%`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            }
          />
        </div>
      ) : null}

      <DaywisePerformanceTrend />

      <GroupPerformanceHeatmap />
    </PageShell>
  );
}

function LeaderboardCard({
  title,
  asOf,
  empty,
  table,
  isEmpty,
}: {
  title: string;
  asOf?: string;
  empty: string;
  table: ReactNode;
  isEmpty: boolean;
}) {
  return (
    <Card className="lift-card hover-glow min-w-0 max-w-full">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="min-w-0">
          <CardTitle>{title}</CardTitle>
          {asOf ? <p className="text-xs text-muted-foreground">As of {asOf}</p> : null}
        </div>
        <Button variant="link" className="h-auto shrink-0 p-0" asChild>
          <Link to="/admin/leaderboards">View All</Link>
        </Button>
      </CardHeader>
      <CardContent className="min-w-0 overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch]">
        {isEmpty ? <p className="text-sm text-muted-foreground">{empty}</p> : table}
      </CardContent>
    </Card>
  );
}
